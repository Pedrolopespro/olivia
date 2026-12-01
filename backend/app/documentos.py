"""Documentos para o órgão no Google Docs: um documento por tipo (pedido de esclarecimento / impugnação) por participação.

Fluxo (sem formulário na tela):
1. Os achados recebem o destino com um clique (esclarecimento, impugnação ou descartar).
2. "Preparar documento" junta os pontos daquele tipo e pede a redação ao robô de peças
   (Sonnet para esclarecimento, Opus para impugnação; assinatura, sem custo de API).
3. O n8n (fluxo OLIVIA · 4) busca em /interno/docs os textos prontos, chama o Apps Script do Google da equipe
   — que cria o Doc na pasta "Olivia · Documentos / cliente / edital", já compartilhada com edição — e confirma aqui.
4. A tela mostra a prévia do Google Doc, com "Abrir no Google Docs" e "Baixar PDF".
Sem o Google configurado, a tela mostra o texto pronto e o Word.
"""
import hashlib, json, os, re, secrets, urllib.request, uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from fastapi.responses import JSONResponse, PlainTextResponse

from . import db
from .auth import exige_admin, ip_de, usuario_atual
from .editais import IA_JOBS

router = APIRouter()
BRT = timezone(timedelta(hours=-3))
TIPOS = {"esclarecimento": "Pedido de esclarecimento", "impugnacao": "Impugnação"}
DESTINOS = ("Pedido de esclarecimento", "Impugnação", "Descartado")
URL_SCRIPT = re.compile(r"^https://script\.google\.com/macros/s/[A-Za-z0-9_-]{20,200}/exec$")
URL_DOC = re.compile(r"^https://docs\.google\.com/document/d/([A-Za-z0-9_-]{20,100})(/[^\s]*)?$")
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[a-z]{2,}$", re.I)
SCRIPT_ARQ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "apps_script_olivia.gs")


def _erro(msg, status=422):
    return JSONResponse({"erro": msg}, status_code=status)


# ------------------------------------------------------------------ configuração (Google)
def _cfg(c, chave, padrao=None):
    r = c.execute("select valor from configuracoes where chave=%s", (chave,)).fetchone()
    return r["valor"] if r else padrao


def _cfg_set(c, chave, valor):
    c.execute("insert into configuracoes (chave, valor) values (%s,%s) on conflict (chave) do update set valor=excluded.valor, atualizado_em=now()",
              (chave, valor))


def google(c):
    url = _cfg(c, "google_script_url")
    return {"url": url, "token": _cfg(c, "google_token"), "conta": _cfg(c, "google_conta"),
            "compartilhar": [e for e in (_cfg(c, "google_compartilhar", "licitacao.sdv@gmail.com") or "").split(",") if e.strip()],
            "configurado": bool(url and _cfg(c, "google_token"))}


def _chamar_script(url, payload, timeout=40):
    req = urllib.request.Request(url, data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as r:  # o Apps Script responde com redirecionamento (302) para o resultado
        return json.loads(r.read().decode("utf-8", "replace"))


@router.get("/api/config/google")
def ver_google(u=Depends(exige_admin)):
    with db.conn() as c:
        g = google(c)
    return {"configurado": g["configurado"], "conta": g["conta"], "compartilhar_com": ", ".join(g["compartilhar"]),
            "script_final": (g["url"] or "")[-10:] if g["url"] else None}


@router.get("/api/config/google/script", response_class=PlainTextResponse)
def ver_script(u=Depends(exige_admin)):
    return PlainTextResponse(open(SCRIPT_ARQ, encoding="utf-8").read())


@router.put("/api/config/google")
def salvar_google(request: Request, body: dict = Body(...), u=Depends(exige_admin)):
    url = str(body.get("script_url") or "").strip()
    emails = [e.strip().lower() for e in str(body.get("compartilhar_com") or "").replace(";", ",").split(",") if e.strip()]
    if any(not EMAIL.match(e) for e in emails):
        return _erro("Confira os e-mails para compartilhar (separe por vírgula).")
    with db.conn() as c:
        if url:
            if not URL_SCRIPT.match(url):
                return _erro("Cole o endereço do App da Web do Apps Script (termina em /exec).")
            token = _cfg(c, "google_token") or secrets.token_urlsafe(36)
            try:
                r = _chamar_script(url, {"token": token, "acao": "ping"})
            except Exception as ex:
                return _erro(f"Não consegui falar com o script: {str(ex)[:160]}. Confira se foi implantado como App da Web com acesso para qualquer pessoa.")
            if not r.get("ok"):
                return _erro(f"O script respondeu: {str(r.get('erro'))[:160]}. Se você trocou de script, implante um novo.")
            _cfg_set(c, "google_script_url", url)
            _cfg_set(c, "google_token", token)
            _cfg_set(c, "google_conta", str(r.get("conta") or ""))
        if emails:
            _cfg_set(c, "google_compartilhar", ",".join(emails))
        db.historico(c, u["id"], "configuracao", "google", "google_docs_configurado", depois={"compartilhar_com": emails, "script": bool(url)},
                     ip=ip_de(request))
        g = google(c)
    return {"ok": True, "conta": g["conta"], "configurado": g["configurado"]}


# ------------------------------------------------------------------ achados: destino com um clique
@router.put("/api/achados/{aid}/destino")
def destino(request: Request, aid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    d = body.get("destino")
    if d not in DESTINOS:
        return _erro("Destino inválido.")
    with db.conn() as c:
        a = c.execute("select * from achados where id=%s and excluido_em is null", (aid,)).fetchone()
        if not a:
            raise HTTPException(404, "Achado não encontrado.")
        if d == "Descartado":
            c.execute("update achados set triagem='Descartado' where id=%s", (aid,))
        else:
            c.execute("update achados set encaminhamento=%s, triagem=case when triagem='Descartado' then 'Validado pela equipe' else triagem end where id=%s",
                      (d, aid))
        db.historico(c, u["id"], "participacao", a["participacao_id"], "achado_destino", antes={"encaminhamento": a["encaminhamento"], "triagem": a["triagem"]},
                     depois={"destino": d}, ip=ip_de(request))
    return {"ok": True}


# ------------------------------------------------------------------ documentos
def _pontos(c, pid, tipo):
    return c.execute("select * from achados where participacao_id=%s and excluido_em is null and triagem<>'Descartado' and encaminhamento=%s "
                     "order by case impacto when 'Alto' then 0 when 'Médio' then 1 else 2 end, criado_em, id", (pid, tipo)).fetchall()


def _hash(pontos):
    return hashlib.sha256("|".join(sorted(f"{a['id']}:{a['titulo']}:{a['pedido']}" for a in pontos)).encode()).hexdigest()[:16]


def _doc_atual(c, pid, tipo):
    return c.execute("select * from interacoes where participacao_id=%s and tipo=%s and excluido_em is null and enviado_em is null "
                     "and ia_pedido_id is not null order by criado_em desc limit 1", (pid, tipo)).fetchone()


def _status_ia(x):
    from .ficha import _pedido_status
    if not x or not x["ia_pedido_id"]:
        return None
    return (_pedido_status(x["ia_pedido_id"]) or {}).get("status") or "pedido"


@router.get("/api/participacoes/{pid}/documentos")
def listar(pid: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        g = google(c)
        out = []
        for chave, tipo in TIPOS.items():
            pontos = _pontos(c, pid, tipo)
            x = _doc_atual(c, pid, tipo)
            st_ia = _status_ia(x)
            if not x:
                fase = "sem_documento"
            elif x["gdoc_status"] == "ok" and x["gdoc_url"]:
                fase = "pronto"
            elif st_ia == "erro" or x["gdoc_status"] == "erro":
                fase = "erro"
            elif st_ia != "ok":
                fase = "redigindo"
            else:
                fase = "criando_google" if g["configurado"] else "texto_pronto"
            m = URL_DOC.match(x["gdoc_url"] or "") if x else None
            out.append({"chave": chave, "tipo": tipo, "pontos": len(pontos), "fase": fase, "interacao_id": str(x["id"]) if x else None,
                        "gdoc_id": m.group(1) if m else None, "gdoc_url": x["gdoc_url"] if x else None,
                        "erro": (x["gdoc_erro"] if x and x["gdoc_status"] == "erro" else None),
                        "desatualizado": bool(x and pontos and x["achados_hash"] and x["achados_hash"] != _hash(pontos)),
                        "criado_em": x["criado_em"].isoformat() if x else None})
    return {"documentos": out, "google": {"configurado": g["configurado"], "compartilhar_com": g["compartilhar"]}}


@router.post("/api/participacoes/{pid}/documentos/{chave}/preparar")
def preparar(request: Request, pid: uuid.UUID, chave: str, u=Depends(usuario_atual)):
    from .ficha import _part, enviar_ao_robo
    tipo = TIPOS.get(chave)
    if not tipo:
        raise HTTPException(404, "Tipo de documento inválido.")
    with db.conn() as c:
        p = _part(c, pid)
        pontos = _pontos(c, pid, tipo)
        if not pontos:
            return _erro(f"Nenhum ponto marcado para {tipo.lower()}. Escolha o destino dos achados primeiro.")
        x = _doc_atual(c, pid, tipo)
        if x and x["gdoc_status"] in ("aguardando_texto", "criando") and _status_ia(x) not in ("erro",):
            return _erro("Este documento já está sendo preparado. Aguarde alguns minutos.", 409)
        # sempre um rascunho novo: o Doc anterior continua no Google (e no histórico) com as edições feitas lá
        i = c.execute("insert into interacoes (participacao_id, tipo, versao_edital, destinatario, texto, criado_por) values (%s,%s,%s,%s,'',%s) returning id",
                      (pid, tipo, p["versao_atual"], p["orgao"], u["id"])).fetchone()
        for a in pontos:
            c.execute("insert into interacao_achados (interacao_id, achado_id) values (%s,%s)", (i["id"], a["id"]))
            c.execute("update achados set triagem='Em documento' where id=%s and triagem<>'Descartado'", (a["id"],))
        r = enviar_ao_robo(c, i["id"], u, "", ip_de(request))
        if isinstance(r, JSONResponse):
            raise HTTPException(422, json.loads(r.body).get("erro", "Não foi possível pedir a redação."))
        c.execute("update interacoes set gdoc_status='aguardando_texto', gdoc_erro=null, achados_hash=%s where id=%s", (_hash(pontos), i["id"]))
        if x:  # o anterior sai da tela, mas não é apagado
            c.execute("update interacoes set situacao='Encerrado' where id=%s and situacao='Rascunho'", (x["id"],))
        db.historico(c, u["id"], "participacao", pid, "documento_preparado", depois={"tipo": tipo, "pontos": len(pontos), "anterior": x["gdoc_url"] if x else None},
                     ip=ip_de(request))
    return {"ok": True, "id": str(i["id"])}


@router.get("/api/interacoes/{iid}/texto")
def texto(iid: uuid.UUID, u=Depends(usuario_atual)):
    """Texto pronto da peça (prévia quando o Google ainda não está ligado)."""
    from .ficha import status_ia
    return status_ia(iid, u)


# ------------------------------------------------------------------ interno (n8n)
def _so_interno(request: Request):
    from .interno import _so_interno as so
    so(request)


def _conteudo(c, x, peca):
    emp = c.execute("select cl.nome, cl.razao_social, cl.cnpj from participacoes p join clientes cl on cl.id=p.cliente_id where p.id=%s",
                    (x["participacao_id"],)).fetchone() or {}
    nome = emp.get("razao_social") or emp.get("nome") or "[COMPLETAR: razão social]"
    hoje = datetime.now(BRT)
    meses = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]
    return {"titulo": peca.get("titulo"), "enderecamento": peca.get("enderecamento"), "referencia": peca.get("referencia"),
            "qualificacao": peca.get("qualificacao"), "secoes": peca.get("secoes") or [], "pedidos": peca.get("pedidos") or [],
            "fecho": (str(peca.get("fecho") or "Nestes termos, pede deferimento.").splitlines() or [""])[0],
            "local_data": f"[COMPLETAR: cidade], {hoje.day} de {meses[hoje.month - 1]} de {hoje.year}.",
            "assinatura": ["_______________________________________", nome, f"CNPJ {emp['cnpj']}" if emp.get("cnpj") else "CNPJ [COMPLETAR]",
                           "[COMPLETAR: nome e cargo do representante legal]"],
            "notas_revisor": [str(n) for n in peca.get("observacoes_revisor") or []]}


@router.get("/interno/docs")
def docs_pendentes(request: Request):
    _so_interno(request)
    from .ficha import _job_da_versao, _ler
    out = []
    with db.conn() as c:
        g = google(c)
        if not g["configurado"]:
            return {"docs": [], "aviso": "Google não configurado"}
        rows = c.execute("select i.*, p.versao_id, cl.nome cliente, e.numero, e.orgao, e.modalidade from interacoes i "
                         "join participacoes p on p.id=i.participacao_id join clientes cl on cl.id=p.cliente_id join editais e on e.id=p.edital_id "
                         "where i.excluido_em is null and (i.gdoc_status='aguardando_texto' or (i.gdoc_status='criando' and i.gdoc_em < now() - interval '10 minutes')) "
                         "order by i.criado_em limit 5").fetchall()
        for x in rows:
            st = _status_ia(x)
            if st == "erro":
                c.execute("update interacoes set gdoc_status='erro', gdoc_erro='O robô não conseguiu redigir o texto. Use Refazer.' where id=%s", (x["id"],))
                continue
            if st != "ok":
                continue
            job = _job_da_versao(c, x["versao_id"])
            peca = _ler(os.path.join(IA_JOBS, job, "saida", "pecas", x["ia_pedido_id"] + ".json")) if job else None
            if not isinstance(peca, dict):
                c.execute("update interacoes set gdoc_status='erro', gdoc_erro='Texto do robô não encontrado.' where id=%s", (x["id"],))
                continue
            edital = f"{x['modalidade'] or 'Edital'} {x['numero'] or ''} · {x['orgao'] or ''}".strip()[:90]
            out.append({"id": str(x["id"]), "script_url": g["url"], "payload": {
                "token": g["token"], "acao": "criar", "chave": str(x["id"]), "compartilhar_com": g["compartilhar"],
                "pastas": ["Olivia · Documentos", x["cliente"], edital],
                "titulo": f"{x['tipo']} · {x['numero'] or ''} · {x['cliente']} · rascunho {datetime.now(BRT).strftime('%d-%m %Hh%M')}",
                "documento": _conteudo(c, x, peca)}})
            c.execute("update interacoes set gdoc_status='criando', gdoc_em=now() where id=%s", (x["id"],))
    return {"docs": out}


@router.post("/interno/docs/processar")
def docs_processar(request: Request):
    """Chamado pelo n8n a cada minuto: a própria Olivia fala com o Apps Script (segue o redirecionamento do Google
    e a chave secreta não passa pelo n8n)."""
    _so_interno(request)
    feitos = []
    for item in docs_pendentes(request).get("docs", []):
        try:
            r = _chamar_script(item["script_url"], item["payload"], timeout=120)
        except Exception as ex:
            r = {"ok": False, "erro": f"sem resposta do script: {str(ex)[:150]}"}
        _confirmar(uuid.UUID(item["id"]), r)
        feitos.append({"id": item["id"], "ok": bool(r.get("ok"))})
    return {"processados": feitos}


@router.post("/interno/docs/confirmar")
def docs_confirmar(request: Request, body: dict = Body(...)):
    _so_interno(request)
    try:
        iid = uuid.UUID(str(body.get("id")))
    except ValueError:
        return _erro("id inválido")
    return _confirmar(iid, body.get("resposta") or {})


def _confirmar(iid, r):
    if isinstance(r, str):
        try:
            r = json.loads(r)
        except ValueError:
            r = {"ok": False, "erro": r[:200]}
    with db.conn() as c:
        x = c.execute("select * from interacoes where id=%s", (iid,)).fetchone()
        if not x:
            return _erro("interação não encontrada", 404)
        doc_id = str(r.get("id") or "")
        if not re.fullmatch(r"[A-Za-z0-9_-]{20,100}", doc_id):  # Document.getUrl() do Apps Script vem como .../open?id=
            m = URL_DOC.match(str(r.get("url") or "")) or re.search(r"[?&]id=([A-Za-z0-9_-]{20,100})", str(r.get("url") or ""))
            doc_id = m.group(1) if m else ""
        url = f"https://docs.google.com/document/d/{doc_id}/edit" if doc_id else ""
        if r.get("ok") and doc_id:
            c.execute("update interacoes set gdoc_status='ok', gdoc_id=%s, gdoc_url=%s, gdoc_erro=null, gdoc_em=now() where id=%s",
                      (doc_id, url, iid))
            db.historico(c, None, "participacao", x["participacao_id"], "google_doc_criado", origem="n8n", depois={"tipo": x["tipo"], "url": url})
        else:
            c.execute("update interacoes set gdoc_status='erro', gdoc_erro=%s where id=%s",
                      (f"Google: {str(r.get('erro') or 'resposta inesperada do script')[:200]}", iid))
    return {"ok": True}
