"""E1 · Recebidos (fila do Drive), conferência do edital/versão, Aprovar e vincular, lista de participações.

Origem dos recebimentos: as análises do robô (worker-ia do sistema de editais), lidas só em leitura de IA_JOBS.
Cada job vira UM recebimento (origem 'robo:<job>' é única: repetir a sincronização não duplica).
"""
import json, os, re, unicodedata, uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from psycopg.types.json import Jsonb

from . import db
from .auth import ip_de, usuario_atual

router = APIRouter()
IA_JOBS = os.environ.get("IA_JOBS_DIR", "/ia_jobs")
JOB_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,80}$")
ESTADOS = ["Recebido", "Em processamento", "Pronto para revisão", "Aguardando correção"]
SITUACOES = ["Pronto para análise", "Em análise", "Aprovado para disputar", "Disputado", "Ganho", "Perdido", "Não vai disputar"]
ESTADO_ROBO = {"fila": "Recebido", "rodando": "Em processamento", "pausado_limite": "Em processamento",
               "rascunho": "Pronto para revisão", "erro": "Aguardando correção", "ok": "Pronto para revisão"}
POR_PAGINA = 20


# ---------------------------------------------------------------- utilidades
def _sem_acento(s):
    return "".join(c for c in unicodedata.normalize("NFKD", str(s or "")) if not unicodedata.combining(c)).lower()


def chave_edital(orgao, modalidade, numero):
    """Chave candidata: órgão + modalidade + número/ano, normalizados (o número sozinho se repete entre órgãos)."""
    o = re.sub(r"[^a-z0-9]+", " ", _sem_acento(orgao)).strip()
    o = re.sub(r"\b(de|da|do|das|dos|e|em)\b", " ", o)
    o = re.sub(r"\s+", " ", o).strip()
    m = _sem_acento(modalidade)
    m = next((v for k, v in [("preg", "pregao"), ("dispensa", "dispensa"), ("concorr", "concorrencia"), ("inexig", "inexigibilidade"),
                             ("cotac", "cotacao"), ("licita", "licitacao"), ("leil", "leilao"), ("credenc", "credenciamento")] if k in m), m.strip())
    nums = re.findall(r"\d+", str(numero or ""))
    n = "/".join(x.lstrip("0") or "0" for x in nums[:2])
    return f"{o}|{m}|{n}"


def centavos(v):
    try:
        return int(round(float(v) * 100))
    except (TypeError, ValueError):
        return None


def _ler(p, padrao=None):
    try:
        with open(p, encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError, PermissionError, NotADirectoryError):
        return padrao


def _ts(s):
    if not s:
        return None
    try:
        return datetime.fromisoformat(str(s))
    except ValueError:
        return None


def identificacao_de(painel):
    """Resumo oficial que a triagem confere, com a fonte de cada campo quando o robô a guardou."""
    if not painel:
        return {}
    ide = painel.get("identificacao") or {}
    val = painel.get("valores") or {}
    lance = painel.get("lance") or {}
    pz = painel.get("prazos") or {}
    entrega = None
    for s in painel.get("secoes") or []:
        if s.get("id") in ("entrega", "execucao"):
            entrega = s.get("resumo")
            break
    return {
        "orgao": ide.get("orgao"), "unidade": ide.get("unidade"), "uasg": ide.get("uasg"), "modalidade": ide.get("modalidade"),
        "numero": ide.get("numero"), "processo": ide.get("processo"), "objeto": ide.get("objeto"), "objeto_curto": painel.get("titulo_curto"),
        "plataforma": ide.get("plataforma"), "criterio": ide.get("criterio_julgamento"),
        "disputa": {"global": "Global", "por_item": "Por item", "por_lote": "Por lote"}.get(lance.get("disputa")),
        "valor_referencia_centavos": centavos(val.get("referencia")), "sigiloso": bool(val.get("sigiloso")),
        "sessao_em": pz.get("sessao_em"), "entrega": entrega, "tipo": painel.get("tipo"),
        "prazo_impugnacao": (pz.get("prazo_impugnacao") or {}).get("data_limite"),
        "prazo_esclarecimento": (pz.get("prazo_esclarecimento") or {}).get("data_limite"),
        "fonte": "extração automática do robô (conferir)",
    }


# ---------------------------------------------------------------- sincronização com o robô
def sincronizar():
    """Lê as análises do robô e cria/atualiza recebimentos. Não mexe em decisões da equipe (vínculo, arquivo, 'deixar para depois')."""
    if not os.path.isdir(IA_JOBS):
        return {"lidos": 0, "aviso": "Pasta do robô indisponível"}
    avisos = _ler(os.path.join(IA_JOBS, "_avisos.json"), {}) or {}
    n = 0
    with db.conn() as c:
        # várias análises da MESMA pasta do Drive (ex.: testes, reprocessamentos antigos) viram UM recebimento:
        # vale só a análise mais relevante (rascunho com painel > rascunho > em andamento > erro), a mais recente no empate.
        prioridade = {"rascunho": 0, "rodando": 1, "fila": 1, "pausado_limite": 1, "ok": 2, "erro": 3}
        escolhidos = {}
        for job in sorted(os.listdir(IA_JOBS)):
            d = os.path.join(IA_JOBS, job)
            if job.startswith("_") or not JOB_RE.match(job) or not os.path.isdir(d):
                continue
            est = _ler(os.path.join(d, "estado.json"), {}) or {}
            if est.get("status") not in ESTADO_ROBO:
                continue
            chave_origem = f"drive:{est['drive_pasta_id']}" if est.get("drive_pasta_id") else f"robo:{job}"
            tem_painel = os.path.isfile(os.path.join(d, "saida", "painel.json"))
            nota = (prioridade.get(est["status"], 9) - (0.5 if tem_painel else 0), "" if not est.get("atualizado_em") else est["atualizado_em"])
            atual = escolhidos.get(chave_origem)
            if atual is None or (nota[0], -_ordem_data(nota[1])) < (atual[0][0], -_ordem_data(atual[0][1])):
                escolhidos[chave_origem] = (nota, job, est)
        for _, job, est in escolhidos.values():
            d = os.path.join(IA_JOBS, job)
            painel = _ler(os.path.join(d, "saida", "painel.json"))
            estado = ESTADO_ROBO[est["status"]]
            if estado == "Pronto para revisão" and not painel:
                estado, erro = "Aguardando correção", "A análise terminou sem a ficha estruturada do edital (painel). Reprocessar."
            else:
                erro = est.get("erro") if estado == "Aguardando correção" else None
            arquivos = sorted(os.listdir(os.path.join(d, "originais"))) if os.path.isdir(os.path.join(d, "originais")) else []
            alertas = []
            for doc in _ler(os.path.join(d, "saida", "documentos.json"), []) or []:
                if isinstance(doc, dict) and doc.get("pouco_texto"):
                    alertas.append(f"{doc.get('documento')}: pouco texto extraído (pode ser imagem escaneada).")
            pl = _ler(os.path.join(d, "saida", "planilha", "planilha.json"), {}) or {}
            for p in (pl.get("problemas") or [])[:3]:
                alertas.append(f"Planilha de itens: {p}")
            if painel and (painel.get("conferencia") or {}).get("texto_cortado"):
                alertas.append("Texto muito longo: a leitura automática considerou só o início dos documentos.")
            uso = _ler(os.path.join(d, "saida", "uso.json"), {}) or {}
            custo = round(sum((v or {}).get("custo_equivalente_usd") or 0 for v in uso.values() if isinstance(v, dict)), 4)
            aviso = "Enviado" if any(k.startswith(job + "|") for k in avisos) else ("Pendente" if estado == "Pronto para revisão" else "—")
            pasta = est.get("drive_pasta_id")
            origem = f"drive:{pasta}" if pasta else f"robo:{job}"
            r = c.execute(
                "insert into recebimentos (origem, job, drive_pasta_id, estado, arquivos, alertas, erro, aviso_whatsapp, identificacao, custo_usd, cliente_pasta) "
                "values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) on conflict (origem) do update set "
                "job=excluded.job, estado=excluded.estado, cliente_pasta=coalesce(excluded.cliente_pasta, recebimentos.cliente_pasta), arquivos=excluded.arquivos, alertas=excluded.alertas, erro=excluded.erro, "
                "aviso_whatsapp=case when recebimentos.estado<>excluded.estado and excluded.estado in ('Pronto para revisão','Aguardando correção') then 'Pendente' "
                "else recebimentos.aviso_whatsapp end, "
                "identificacao=excluded.identificacao, custo_usd=excluded.custo_usd, "
                "atualizado_em=case when recebimentos.estado<>excluded.estado or recebimentos.identificacao<>excluded.identificacao then now() else recebimentos.atualizado_em end "
                "returning (xmax = 0) as novo",
                (origem, job, pasta, estado, Jsonb(arquivos), Jsonb(alertas), erro, aviso,
                 Jsonb(identificacao_de(painel)), custo, (est.get("cliente_pasta") or "").strip() or None)).fetchone()
            n += 1
            if r["novo"]:
                db.historico(c, None, "recebimento", origem, "recebido", origem="robo", depois={"estado": estado, "job": job})
    return {"lidos": n}


def _ordem_data(s):
    try:
        return datetime.fromisoformat(str(s)).timestamp()
    except ValueError:
        return 0


def painel_do(job):
    if not job or not JOB_RE.match(job):
        return None
    return _ler(os.path.join(IA_JOBS, job, "saida", "painel.json"))


# ---------------------------------------------------------------- recebidos: lista e detalhe
def _candidatos(c, ide):
    if not ide.get("numero"):
        return []
    ch = chave_edital(ide.get("orgao"), ide.get("modalidade"), ide.get("numero"))
    exato = c.execute("select id, orgao, modalidade, numero, objeto_curto, objeto, sessao_em, versao_atual from editais "
                      "where chave=%s and excluido_em is null", (ch,)).fetchall()
    if exato:
        return [{**_ed_json(e), "motivo": "mesmo órgão, modalidade e número"} for e in exato]
    num = "/".join(x.lstrip("0") or "0" for x in re.findall(r"\d+", str(ide.get("numero")))[:2])
    if not num:
        return []
    parecidos = c.execute("select id, orgao, modalidade, numero, objeto_curto, objeto, sessao_em, versao_atual, chave from editais "
                          "where excluido_em is null and split_part(chave,'|',3)=%s", (num,)).fetchall()
    meus = _tokens(ide.get("orgao"))
    out = []
    for e in parecidos:
        outros = _tokens(e["orgao"])
        sim = len(meus & outros) / max(1, len(meus | outros))
        motivo = ("provavelmente o mesmo edital: mesmo número e órgão com nome parecido" if sim >= 0.3
                  else "mesmo número, órgão diferente (conferir)")
        out.append({**_ed_json(e), "motivo": motivo, "semelhanca": round(sim, 2)})
    return sorted(out, key=lambda x: -x["semelhanca"])


def _tokens(orgao):
    vazias = {"de", "da", "do", "das", "dos", "e", "em", "estado", "municipal", "secretaria", "ministerio", "federal", "nacional"}
    return {t for t in re.findall(r"[a-z0-9]+", _sem_acento(orgao)) if len(t) > 2 and t not in vazias}


def _ed_json(e):
    return {"id": str(e["id"]), "orgao": e.get("orgao"), "modalidade": e.get("modalidade"), "numero": e.get("numero"),
            "objeto": e.get("objeto_curto") or e.get("objeto"), "sessao_em": e["sessao_em"].isoformat() if e.get("sessao_em") else None,
            "versao_atual": e.get("versao_atual")}


def cliente_da_pasta(clientes, pasta):
    """Cliente cadastrado que corresponde ao nome da pasta do Drive (sem acento, maiúsculas e plural; ex.:
    "ELEGANCE CONFECÇÃO" → "Elegance Confecções", "ÓTICA ANNA" → "ÓTICA ANNA SANTANA"). Só devolve se for único."""
    if not pasta:
        return None
    pal = lambda s: [w[:6] for w in re.findall(r"[a-z0-9]+", _sem_acento(s)) if len(w) > 1 and w not in ("ltda", "me", "epp", "eireli", "sa", "adv")]
    alvo = pal(pasta)
    if not alvo:
        return None
    achados = []
    for cl in clientes:
        nome = pal(cl["nome"])
        if alvo == nome or (all(w in nome for w in alvo)) or (nome and all(w in alvo for w in nome)):
            achados.append(cl)
    return achados[0] if len(achados) == 1 else None


def _rec_json(r, c=None):
    ide = r["identificacao"] or {}
    out = {"id": str(r["id"]), "origem": r["origem"], "estado": r["estado"], "arquivos": r["arquivos"], "alertas": r["alertas"],
           "erro": r["erro"], "aviso_whatsapp": r["aviso_whatsapp"], "identificacao": ide, "edital_id": str(r["edital_id"]) if r["edital_id"] else None,
           "decisao": r["decisao"], "deixado_para_depois": r["deixado_para_depois"], "arquivado": r["arquivado"],
           "atualizado_em": r["atualizado_em"].isoformat(), "criado_em": r["criado_em"].isoformat(), "cliente_pasta": r.get("cliente_pasta")}
    if c is not None and r.get("cliente_pasta"):
        cl = cliente_da_pasta(c.execute("select id, nome from clientes where excluido_em is null").fetchall(), r["cliente_pasta"])
        out["cliente_sugerido"] = {"id": str(cl["id"]), "nome": cl["nome"]} if cl else None
    if c is not None and r["edital_id"]:
        out["vinculos"] = [{"participacao_id": str(x["id"]), "cliente": x["nome"], "situacao": x["situacao"]} for x in c.execute(
            "select p.id, cl.nome, p.situacao from participacoes p join clientes cl on cl.id=p.cliente_id "
            "where p.edital_id=%s and p.excluido_em is null order by cl.nome", (r["edital_id"],)).fetchall()]
    return out


@router.post("/api/recebidos/sincronizar")
def api_sincronizar(u=Depends(usuario_atual)):
    return sincronizar()


@router.get("/api/recebidos")
def listar_recebidos(estado: str = "", q: str = "", arquivados: bool = False, pagina: int = 1, u=Depends(usuario_atual)):
    sincronizar()
    with db.conn() as c:
        rows = c.execute("select * from recebimentos where excluido_em is null and arquivado=%s order by "
                         "(edital_id is not null), deixado_para_depois, case estado when 'Pronto para revisão' then 0 when 'Aguardando correção' then 1 when 'Em processamento' then 2 else 3 end, "
                         "atualizado_em desc", (arquivados,)).fetchall()
        itens = [_rec_json(r, c) for r in rows]
    contagem = {e: sum(1 for i in itens if i["estado"] == e) for e in ESTADOS}
    if estado:
        itens = [i for i in itens if i["estado"] == estado]
    if q:
        itens = [i for i in itens if _bate(q, " ".join(str(i["identificacao"].get(k) or "") for k in ("numero", "orgao", "objeto", "objeto_curto", "modalidade")))]
    total = len(itens)
    pagina = max(1, pagina)
    return {"itens": itens[(pagina - 1) * POR_PAGINA: pagina * POR_PAGINA], "total": total, "pagina": pagina, "por_pagina": POR_PAGINA,
            "contagem": contagem}


def _bate(q, texto):
    t = _sem_acento(texto)
    return all(p in t for p in _sem_acento(q).split())


def _rec(c, rid):
    r = c.execute("select * from recebimentos where id=%s and excluido_em is null", (rid,)).fetchone()
    if not r:
        raise HTTPException(404, "Recebimento não encontrado.")
    return r


@router.get("/api/recebidos/{rid}")
def detalhe_recebido(rid: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        r = _rec(c, rid)
        out = _rec_json(r, c)
        out["candidatos"] = [] if r["edital_id"] else _candidatos(c, r["identificacao"] or {})
        from .imagens import chave_orgao
        lg = c.execute("select logo_url from orgaos_logos where chave=%s", (chave_orgao((r["identificacao"] or {}).get("orgao")),)).fetchone()
        out["orgao_logo"] = lg["logo_url"] if lg else None
        if r["edital_id"]:
            e = c.execute("select * from editais where id=%s", (r["edital_id"],)).fetchone()
            out["edital"] = _ed_json(e)
        for cand in out["candidatos"]:
            atual = c.execute("select sessao_em, valor_referencia_centavos, objeto from editais where id=%s", (cand["id"],)).fetchone()
            cand["mudancas"] = _mudancas(atual, r["identificacao"] or {})
        out["historico"] = [{"acao": h["acao"], "em": h["em"].isoformat(), "por": h["nome"] or h["origem"]} for h in c.execute(
            "select h.*, u.nome from historico h left join usuarios u on u.id=h.usuario_id where entidade='recebimento' and entidade_id in (%s,%s) "
            "order by em desc limit 20", (str(rid), r["origem"])).fetchall()]
    return out


def _mudancas(atual, ide):
    """O que muda entre o edital já registrado e o que chegou (data, valor, objeto): a equipe confere antes de aplicar."""
    m = []
    novo_s = _ts(ide.get("sessao_em"))
    if novo_s and atual["sessao_em"] and abs((novo_s - atual["sessao_em"]).total_seconds()) > 60:
        m.append({"campo": "Abertura da sessão", "antes": atual["sessao_em"].isoformat(), "depois": novo_s.isoformat()})
    v = ide.get("valor_referencia_centavos")
    if v and atual["valor_referencia_centavos"] and v != atual["valor_referencia_centavos"]:
        m.append({"campo": "Valor de referência", "antes": atual["valor_referencia_centavos"], "depois": v})
    if ide.get("objeto") and atual["objeto"] and _sem_acento(ide["objeto"]) != _sem_acento(atual["objeto"]):
        m.append({"campo": "Objeto", "antes": atual["objeto"], "depois": ide["objeto"]})
    return m


def _simples(rid, u, request, sql, acao):
    with db.conn() as c:
        _rec(c, rid)
        c.execute(sql, (rid,))
        db.historico(c, u["id"], "recebimento", rid, acao, ip=ip_de(request))
    return {"ok": True}


@router.post("/api/recebidos/{rid}/depois")
def deixar_para_depois(request: Request, rid: uuid.UUID, u=Depends(usuario_atual)):
    return _simples(rid, u, request, "update recebimentos set deixado_para_depois=true, atualizado_em=now() where id=%s", "deixado_para_depois")


@router.post("/api/recebidos/{rid}/arquivar")
def arquivar_recebido(request: Request, rid: uuid.UUID, u=Depends(usuario_atual)):
    return _simples(rid, u, request, "update recebimentos set arquivado=true, atualizado_em=now() where id=%s", "arquivado")


@router.post("/api/recebidos/{rid}/restaurar")
def restaurar_recebido(request: Request, rid: uuid.UUID, u=Depends(usuario_atual)):
    return _simples(rid, u, request, "update recebimentos set arquivado=false, atualizado_em=now() where id=%s", "restaurado")


@router.delete("/api/recebidos/{rid}")
def excluir_recebido(request: Request, rid: uuid.UUID, u=Depends(usuario_atual)):
    """Tira o lote da fila. O edital compartilhado e as participações já criadas permanecem."""
    return _simples(rid, u, request, "update recebimentos set excluido_em=now(), atualizado_em=now() where id=%s", "excluido")


@router.post("/api/recebidos/{rid}/aviso")
def repetir_aviso(request: Request, rid: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        r = _rec(c, rid)
        if r["estado"] != "Pronto para revisão":
            return JSONResponse({"erro": "O aviso fica disponível quando o lote estiver pronto para revisão."}, status_code=409)
        c.execute("update recebimentos set aviso_whatsapp='Reenvio pedido', atualizado_em=now() where id=%s", (rid,))
        db.historico(c, u["id"], "recebimento", rid, "aviso_repetido", ip=ip_de(request))
    return {"ok": True}


@router.post("/api/recebidos/{rid}/reprocessar")
def reprocessar(request: Request, rid: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        r = _rec(c, rid)
        if r["arquivado"]:
            return JSONResponse({"erro": "Restaure o recebimento para reprocessar."}, status_code=409)
        if not r["job"] or not r["drive_pasta_id"]:
            return JSONResponse({"erro": "Este lote não tem a pasta do Drive registrada; reprocesse pelo n8n do robô."}, status_code=409)
        c.execute("update recebimentos set reprocessar_pedido_em=now() where id=%s", (rid,))
        db.historico(c, u["id"], "recebimento", rid, "reprocessamento_pedido", ip=ip_de(request))
    return {"ok": True, "aviso": "Pedido registrado. Em até 2 minutos o n8n entrega ao robô, que baixa os arquivos de novo e refaz a análise."}


# ---------------------------------------------------------------- conferir edital (novo ou nova versão)
def _criar_edital(c, ide, painel, rec_id, u):
    ch = chave_edital(ide.get("orgao"), ide.get("modalidade"), ide.get("numero"))
    e = c.execute(
        "insert into editais (chave, orgao, unidade, uasg, modalidade, numero, processo, objeto, objeto_curto, plataforma, "
        "valor_referencia_centavos, sigiloso, criterio, disputa, entrega, sessao_em) values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) "
        "returning *",
        (ch, ide.get("orgao"), ide.get("unidade"), ide.get("uasg"), ide.get("modalidade"), ide.get("numero"), ide.get("processo"),
         ide.get("objeto"), ide.get("objeto_curto"), ide.get("plataforma"), ide.get("valor_referencia_centavos"), bool(ide.get("sigiloso")),
         ide.get("criterio"), ide.get("disputa"), ide.get("entrega"), _ts(ide.get("sessao_em")))).fetchone()
    v = c.execute("insert into edital_versoes (edital_id, numero, recebimento_id, dados, sessao_em, conferida_por, conferida_em) "
                  "values (%s,1,%s,%s,%s,%s,now()) returning id", (e["id"], rec_id, Jsonb(painel or {}), _ts(ide.get("sessao_em")), u["id"])).fetchone()
    c.execute("update editais set versao_atual_id=%s where id=%s", (v["id"], e["id"]))
    return e, v


def _nova_versao(c, edital_id, ide, painel, rec_id, u, mudancas):
    e = c.execute("select * from editais where id=%s and excluido_em is null for update", (edital_id,)).fetchone()
    if not e:
        raise HTTPException(404, "Edital não encontrado.")
    num = e["versao_atual"] + 1
    v = c.execute("insert into edital_versoes (edital_id, numero, recebimento_id, dados, sessao_em, resumo_mudancas, conferida_por, conferida_em) "
                  "values (%s,%s,%s,%s,%s,%s,%s,now()) returning id",
                  (edital_id, num, rec_id, Jsonb(painel or {}), _ts(ide.get("sessao_em")), Jsonb(mudancas), u["id"])).fetchone()
    c.execute("update editais set versao_atual=%s, versao_atual_id=%s, sessao_em=coalesce(%s, sessao_em), valor_referencia_centavos=coalesce(%s, valor_referencia_centavos), "
              "objeto=coalesce(%s, objeto), objeto_curto=coalesce(%s, objeto_curto), entrega=coalesce(%s, entrega), atualizado_em=now() where id=%s",
              (num, v["id"], _ts(ide.get("sessao_em")), ide.get("valor_referencia_centavos"), ide.get("objeto"), ide.get("objeto_curto"),
               ide.get("entrega"), edital_id))
    for p in c.execute("select id from participacoes where edital_id=%s and excluido_em is null", (edital_id,)).fetchall():
        db.historico(c, u["id"], "participacao", p["id"], "nova_versao_disponivel", depois={"versao": num, "mudancas": mudancas})
    # prazos oficiais vindos da versão anterior que mudaram: atualiza os ainda abertos
    return e, v


@router.post("/api/recebidos/{rid}/conferir")
def conferir_edital(request: Request, rid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    """Confirma a identidade: 'novo_edital' ou 'nova_versao' de um edital existente. Idempotente."""
    decisao = body.get("decisao")
    if decisao not in ("novo_edital", "nova_versao"):
        return JSONResponse({"erro": "Escolha se é um edital novo ou uma nova versão."}, status_code=422)
    with db.conn() as c:
        r = c.execute("select * from recebimentos where id=%s and excluido_em is null for update", (rid,)).fetchone()
        if not r:
            raise HTTPException(404, "Recebimento não encontrado.")
        if r["edital_id"]:
            return {"ok": True, "edital_id": str(r["edital_id"]), "ja_conferido": True}
        if r["estado"] != "Pronto para revisão" or r["arquivado"]:
            return JSONResponse({"erro": "Só dá para conferir um lote pronto para revisão e ativo."}, status_code=409)
        ide = r["identificacao"] or {}
        painel = painel_do(r["job"])
        if decisao == "novo_edital":
            ch = chave_edital(ide.get("orgao"), ide.get("modalidade"), ide.get("numero"))
            if c.execute("select 1 from editais where chave=%s and excluido_em is null", (ch,)).fetchone() and not body.get("forcar"):
                return JSONResponse({"erro": "Já existe um edital com o mesmo órgão, modalidade e número. Confira se é uma nova versão."}, status_code=409)
            if body.get("forcar"):  # a equipe confirmou que são processos diferentes com a mesma chave
                ide = {**ide, "numero": f"{ide.get('numero')} ({str(rid)[:6]})"}
            e, v = _criar_edital(c, ide, painel, rid, u)
        else:
            try:
                eid = uuid.UUID(str(body.get("edital_id")))
            except ValueError:
                return JSONResponse({"erro": "Escolha o edital existente."}, status_code=422)
            atual = c.execute("select sessao_em, valor_referencia_centavos, objeto from editais where id=%s", (eid,)).fetchone()
            if not atual:
                raise HTTPException(404, "Edital não encontrado.")
            e, v = _nova_versao(c, eid, ide, painel, rid, u, _mudancas(atual, ide))
        c.execute("update recebimentos set edital_id=%s, versao_id=%s, decisao=%s, deixado_para_depois=false, atualizado_em=now() where id=%s",
                  (e["id"], v["id"], decisao, rid))
        db.historico(c, u["id"], "recebimento", rid, "edital_conferido", depois={"decisao": decisao, "edital_id": str(e["id"])}, ip=ip_de(request))
        db.historico(c, u["id"], "edital", e["id"], "nova_versao" if decisao == "nova_versao" else "edital_criado", depois={"recebimento": str(rid)}, ip=ip_de(request))
    return {"ok": True, "edital_id": str(e["id"])}


# ---------------------------------------------------------------- aprovar e vincular
def checklist_inicial(dados):
    """Exigências propostas pela extração: documentos/declarações fora do SICAF + habilitação. A equipe revisa a lista."""
    out, vistos = [], set()
    for d in (dados or {}).get("declaracoes") or []:
        nome = str(d.get("t") or "").strip()
        if nome and _sem_acento(nome) not in vistos:
            vistos.add(_sem_acento(nome))
            out.append({"nome": nome[:200], "referencia": str(d.get("fonte") or "a conferir")[:200], "obrigatoria": True})
    for s in (dados or {}).get("secoes") or []:
        if s.get("id") not in ("habilitacao_tecnica", "habilitacao_financeira"):
            continue
        for b in s.get("blocos") or []:
            for it in (b.get("itens") or []) if b.get("tipo") == "lista" else []:
                nome = str(it.get("t") or "").strip()
                if nome and _sem_acento(nome) not in vistos:
                    vistos.add(_sem_acento(nome))
                    out.append({"nome": nome[:200], "referencia": str(it.get("fonte") or "a conferir")[:200], "obrigatoria": True})
    return out[:60]


def vincular_cliente(c, edital_id, cliente_id, u, ip, origem="equipe"):
    """Cria a participação (edital + cliente) ou devolve a existente, sem duplicar checklist nem prazos."""
    p = c.execute("select id from participacoes where edital_id=%s and cliente_id=%s and excluido_em is null", (edital_id, cliente_id)).fetchone()
    if p:
        return p["id"], False
    e = c.execute("select * from editais where id=%s and excluido_em is null", (edital_id,)).fetchone()
    if not e:
        raise HTTPException(404, "Edital não encontrado.")
    antiga = c.execute("select id from participacoes where edital_id=%s and cliente_id=%s and excluido_em is not null "
                       "order by excluido_em desc limit 1", (edital_id, cliente_id)).fetchone()
    if antiga:  # vínculo excluído antes: restaura o mesmo registro (histórico continua junto)
        c.execute("update participacoes set excluido_em=null, arquivado=false, versao=versao+1 where id=%s", (antiga["id"],))
        db.historico(c, u["id"] if u else None, "participacao", antiga["id"], "restaurada_por_novo_vinculo", origem=origem, ip=ip)
        return antiga["id"], False
    p = c.execute("insert into participacoes (edital_id, cliente_id, versao_id, criado_por) values (%s,%s,%s,%s) "
                  "on conflict do nothing returning id", (edital_id, cliente_id, e["versao_atual_id"], u["id"] if u else None)).fetchone()
    if not p:  # outro clique simultâneo criou primeiro
        p = c.execute("select id from participacoes where edital_id=%s and cliente_id=%s and excluido_em is null", (edital_id, cliente_id)).fetchone()
        return p["id"], False
    v = c.execute("select dados from edital_versoes where edital_id=%s order by numero desc limit 1", (edital_id,)).fetchone()
    dados = (v or {}).get("dados") or {}
    for i, x in enumerate(checklist_inicial(dados)):
        c.execute("insert into exigencias (participacao_id, nome, referencia, obrigatoria, origem, ordem) values (%s,%s,%s,%s,'extracao',%s) "
                  "on conflict do nothing",
                  (p["id"], x["nome"], x["referencia"], x["obrigatoria"], i))
    pz = dados.get("prazos") or {}
    for chave, rot in (("prazo_impugnacao", "Prazo para impugnação"), ("prazo_esclarecimento", "Prazo para pedido de esclarecimento")):
        x = pz.get(chave) or {}
        if x.get("data_limite") and not x.get("vencido"):
            fonte = x.get("regra_no_edital") or "Lei 14.133, art. 164 (padrão)"
            c.execute("insert into tarefas (participacao_id, nome, tipo, vence_em, fonte, origem) values (%s,%s,'Prazo oficial',%s,%s,'extracao')",
                      (p["id"], rot, f"{x['data_limite']}T23:59:00-03:00", f"{fonte} · a conferir"))
    db.historico(c, u["id"] if u else None, "participacao", p["id"], "aprovado_e_vinculado", origem=origem,
                 depois={"edital_id": str(edital_id), "cliente_id": str(cliente_id)}, ip=ip)
    return p["id"], True


@router.post("/api/recebidos/{rid}/vincular")
def aprovar_e_vincular(request: Request, rid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    try:
        cid = uuid.UUID(str(body.get("cliente_id")))
    except ValueError:
        return JSONResponse({"erro": "Selecione a empresa."}, status_code=422)
    with db.conn() as c:
        r = c.execute("select * from recebimentos where id=%s and excluido_em is null for update", (rid,)).fetchone()
        if not r:
            raise HTTPException(404, "Recebimento não encontrado.")
        if not r["edital_id"]:
            return JSONResponse({"erro": "Confira primeiro se é um edital novo ou uma nova versão."}, status_code=409)
        cl = c.execute("select id, nome, arquivado from clientes where id=%s and excluido_em is null", (cid,)).fetchone()
        if not cl:
            return JSONResponse({"erro": "Empresa não encontrada."}, status_code=404)
        if cl["arquivado"]:
            return JSONResponse({"erro": "Esta empresa está arquivada. Restaure o cadastro para vincular."}, status_code=409)
        pid, criada = vincular_cliente(c, r["edital_id"], cid, u, ip_de(request))
        db.historico(c, u["id"], "recebimento", rid, "vinculado", depois={"cliente": cl["nome"], "participacao": str(pid), "nova": criada}, ip=ip_de(request))
    return {"ok": True, "participacao_id": str(pid), "criada": criada}


@router.post("/api/editais/{eid}/vincular")
def vincular_outro_cliente(request: Request, eid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    """Vincular a outro cliente a partir do edital existente (reaproveita versão e extração)."""
    try:
        cid = uuid.UUID(str(body.get("cliente_id")))
    except ValueError:
        return JSONResponse({"erro": "Selecione a empresa."}, status_code=422)
    with db.conn() as c:
        cl = c.execute("select id, arquivado from clientes where id=%s and excluido_em is null", (cid,)).fetchone()
        if not cl or cl["arquivado"]:
            return JSONResponse({"erro": "Empresa não encontrada ou arquivada."}, status_code=409)
        pid, criada = vincular_cliente(c, eid, cid, u, ip_de(request))
    return {"ok": True, "participacao_id": str(pid), "criada": criada}


# ---------------------------------------------------------------- participações (lista de Editais)
def _part_json(r):
    return {"id": str(r["id"]), "edital_id": str(r["edital_id"]), "cliente_id": str(r["cliente_id"]), "cliente": r["cliente"],
            "numero": r["numero"], "modalidade": r["modalidade"], "orgao": r["orgao"], "objeto": r["objeto_curto"] or r["objeto"],
            "valor_referencia_centavos": r["valor_referencia_centavos"], "sigiloso": r["sigiloso"],
            "sessao_em": r["sessao_em"].isoformat() if r["sessao_em"] else None, "situacao": r["situacao"], "arquivado": r["arquivado"],
            "prioridade": r["prioridade"], "criterio": r["criterio"], "disputa": r["disputa"], "entrega": r["entrega"],
            "versao_atual": r["versao_atual"], "versao_considerada": r["versao_considerada"], "link_legado": r.get("link_legado"),
            "exig_total": r.get("exig_total") or 0, "exig_validadas": r.get("exig_validadas") or 0,
            "orgao_logo": r.get("orgao_logo"), "cliente_logo": r.get("cliente_logo")}


SQL_PART = ("select p.*, cl.nome as cliente, cl.logo_url as cliente_logo, ol.logo_url as orgao_logo, e.numero, e.modalidade, e.orgao, e.objeto, e.objeto_curto, e.valor_referencia_centavos, e.sigiloso, "
            "e.sessao_em, e.criterio, e.disputa, e.entrega, e.versao_atual, e.link_legado, vv.numero as versao_considerada, "
            "(select count(*) from exigencias x where x.participacao_id=p.id and x.excluido_em is null and x.situacao<>'Não aplicável') exig_total, "
            "(select count(*) from exigencias x where x.participacao_id=p.id and x.excluido_em is null and x.situacao='Validado') exig_validadas "
            "from participacoes p join clientes cl on cl.id=p.cliente_id join editais e on e.id=p.edital_id "
            "left join edital_versoes vv on vv.id=p.versao_id "
            "left join orgaos_logos ol on ol.chave=regexp_replace(lower(trim(e.orgao)), '\\s+', ' ', 'g') "
            "where p.excluido_em is null and e.excluido_em is null")


@router.get("/api/participacoes")
def listar_participacoes(cliente: str = "", situacao: str = "", q: str = "", arquivados: bool = False, pagina: int = 1, u=Depends(usuario_atual)):
    sql, args = SQL_PART + " and p.arquivado=%s", [arquivados]
    if cliente:
        try:
            args.append(uuid.UUID(cliente))
            sql += " and p.cliente_id=%s"
        except ValueError:
            pass
    with db.conn() as c:
        rows = c.execute(sql + " order by p.prioridade desc, e.sessao_em nulls last", args).fetchall()
    itens = [_part_json(r) for r in rows]
    contagem = {s: sum(1 for i in itens if i["situacao"] == s) for s in SITUACOES}
    if situacao:
        itens = [i for i in itens if i["situacao"] == situacao]
    if q:
        itens = [i for i in itens if _bate(q, f"{i['numero']} {i['orgao']} {i['objeto']} {i['cliente']} {i['modalidade']}")]
    pagina = max(1, pagina)
    return {"itens": itens[(pagina - 1) * POR_PAGINA: pagina * POR_PAGINA], "total": len(itens), "pagina": pagina, "por_pagina": POR_PAGINA,
            "contagem": contagem, "situacoes": SITUACOES}


@router.get("/api/participacoes/{pid}")
def detalhe_participacao(pid: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        r = c.execute(SQL_PART + " and p.id=%s", (pid,)).fetchone()
        if not r:
            raise HTTPException(404, "Participação não encontrada ou excluída.")
        out = _part_json(r)
        out["analise"] = r["analise"]
        out["historico"] = [{"acao": h["acao"], "em": h["em"].isoformat(), "por": h["nome"] or h["origem"], "depois": h["depois"]} for h in c.execute(
            "select h.*, u.nome from historico h left join usuarios u on u.id=h.usuario_id where entidade='participacao' and entidade_id=%s "
            "order by em desc limit 50", (str(pid),)).fetchall()]
    return out


def _part_simples(pid, u, request, sql, acao, args=()):
    with db.conn() as c:
        if not c.execute("select 1 from participacoes where id=%s and excluido_em is null", (pid,)).fetchone():
            raise HTTPException(404, "Participação não encontrada.")
        c.execute(sql, (*args, pid))
        db.historico(c, u["id"], "participacao", pid, acao, ip=ip_de(request))
    return {"ok": True}


@router.post("/api/participacoes/{pid}/arquivar")
def arquivar_part(request: Request, pid: uuid.UUID, u=Depends(usuario_atual)):
    return _part_simples(pid, u, request, "update participacoes set arquivado=true, atualizado_em=now(), versao=versao+1 where id=%s", "arquivada")


@router.post("/api/participacoes/{pid}/restaurar")
def restaurar_part(request: Request, pid: uuid.UUID, u=Depends(usuario_atual)):
    return _part_simples(pid, u, request, "update participacoes set arquivado=false, atualizado_em=now(), versao=versao+1 where id=%s", "restaurada")


@router.post("/api/participacoes/{pid}/prioridade")
def prioridade_part(request: Request, pid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    on = bool(body.get("prioridade"))
    return _part_simples(pid, u, request, "update participacoes set prioridade=%s, atualizado_em=now() where id=%s",
                         "prioridade_marcada" if on else "prioridade_retirada", (on,))


@router.delete("/api/participacoes/{pid}")
def excluir_part(request: Request, pid: uuid.UUID, u=Depends(usuario_atual)):
    """Remove do uso operacional (lógico, com trilha). Edital de origem e participações de outras empresas permanecem.
    Aporte confirmado bloqueia a exclusão (resolver o vínculo na carteira antes); avaliações em aberto são encerradas."""
    with db.conn() as c:
        if c.execute("select 1 from investimentos where participacao_id=%s and situacao='Aporte confirmado'", (pid,)).fetchone():
            return JSONResponse({"erro": "Há aporte confirmado nesta participação. Resolva o vínculo do investidor antes de excluir.",
                                 "bloqueio": "aporte"}, status_code=409)
        for x in c.execute("select id from investimentos where participacao_id=%s and situacao='Em avaliação'", (pid,)).fetchall():
            c.execute("update investimentos set situacao='Encerrado', motivo='Participação excluída', versao=versao+1 where id=%s", (x["id"],))
            db.historico(c, u["id"], "investimento", x["id"], "avaliacao_encerrada", depois={"motivo": "Participação excluída"})
    return _part_simples(pid, u, request, "update participacoes set excluido_em=now(), atualizado_em=now() where id=%s", "excluida")
