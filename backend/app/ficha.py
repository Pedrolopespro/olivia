"""E2 · ficha da participação: situação, análise, checklist, tarefas, achados, interações com o órgão, calculadora.

Regras do PRD §4.3, §5 e §5.1 aplicadas aqui (o mesmo endpoint de situação serve a Análise e o Kanban).
Peça redigida por IA: o pedido vai para a pasta de pedidos do robô (Opus, assinatura); o n8n aciona; o texto volta em JSON.
"""
import hashlib, json, os, re, uuid
from datetime import date, datetime

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from psycopg.types.json import Jsonb

from . import db
from .auth import ip_de, usuario_atual
from .editais import IA_JOBS, JOB_RE, SITUACOES, _ler

router = APIRouter()
PEDIDOS = os.environ.get("PEDIDOS_DIR", "/ia_pedidos")
DRIVE_RE = re.compile(r"^https://(drive|docs)\.google\.com/", re.I)
TIPOS_INTER = ["Pedido de esclarecimento", "Impugnação", "Envio de documentação", "Outra solicitação"]
ESTADOS_INTER = ["Rascunho", "Revisado", "Enviado externamente", "Respondido", "Encerrado"]
POS_DISPUTA = ("Disputado", "Ganho", "Perdido")
PECA_TIPO = {"Pedido de esclarecimento": "esclarecimento", "Impugnação": "impugnacao"}


def erro(msg, status=422, **kw):
    return JSONResponse({"erro": msg, **kw}, status_code=status)


def _uuid(v):
    try:
        return uuid.UUID(str(v))
    except (ValueError, TypeError):
        return None


def _data(v):
    if v in (None, ""):
        return None
    try:
        return date.fromisoformat(str(v)[:10])
    except ValueError:
        raise HTTPException(422, "Data inválida.")


def _part(c, pid, lock=False):
    p = c.execute("select p.*, e.versao_atual, e.versao_atual_id, e.numero, e.orgao, e.modalidade, e.objeto, e.objeto_curto, e.uasg, e.processo, "
                  "e.sessao_em, cl.nome cliente from participacoes p join editais e on e.id=p.edital_id join clientes cl on cl.id=p.cliente_id "
                  "where p.id=%s and p.excluido_em is null" + (" for update of p" if lock else ""), (pid,)).fetchone()
    if not p:
        raise HTTPException(404, "Participação não encontrada ou excluída.")
    return p


def _conflito(p, body):
    v = body.get("versao")
    if v is not None and int(v) != p["versao"]:
        return erro("Outra pessoa alterou esta participação enquanto você editava. Recarregue para ver a versão atual.", 409, conflito=True)
    return None


def _job_da_versao(c, versao_id):
    r = c.execute("select r.job from edital_versoes v left join recebimentos r on r.id=v.recebimento_id where v.id=%s", (versao_id,)).fetchone()
    j = (r or {}).get("job")
    return j if j and JOB_RE.match(j) else None


# ---------------------------------------------------------------- leitura da ficha
def _semear_achados(c, p, dados):
    """Na primeira abertura, os conflitos apontados pela análise viram achados 'Em triagem' (a equipe valida ou descarta)."""
    if p["achados_semeados"]:
        return
    imp = {"alta": "Alto", "media": "Médio", "baixa": "Baixo"}
    for x in ((dados or {}).get("julgamento") or {}).get("conflitos") or []:
        if not isinstance(x, dict):
            continue
        fazer = str(x.get("o_que_fazer") or "")
        enc = "Impugnação" if re.search(r"impugn", fazer, re.I) else "Pedido de esclarecimento"
        refs = " × ".join(filter(None, [f"{x.get('documento_a') or ''} · {x.get('item_a') or ''}".strip(" ·"),
                                        f"{x.get('documento_b') or ''} · {x.get('item_b') or ''}".strip(" ·")]))
        desc = str(x.get("descricao") or "")
        c.execute("insert into achados (participacao_id, titulo, referencias, evidencia, impacto, encaminhamento, pedido, origem, versao_edital) "
                  "values (%s,%s,%s,%s,%s,%s,%s,'analise',%s)",
                  (p["id"], (desc[:117] + "…") if len(desc) > 120 else desc, refs or "a conferir", desc, imp.get(x.get("gravidade"), "Médio"), enc,
                   fazer or "Formular a pergunta ou o pedido de revisão.", p["versao_atual"]))
    c.execute("update participacoes set achados_semeados=true where id=%s", (p["id"],))


def _exig_json(x):
    return {k: (str(v) if isinstance(v, uuid.UUID) else v.isoformat() if isinstance(v, (datetime, date)) else v) for k, v in x.items()}


@router.get("/api/participacoes/{pid}/ficha")
def ficha(pid: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        p = _part(c, pid)
        v = c.execute("select id, numero, dados, resumo_mudancas from edital_versoes where id=%s", (p["versao_id"],)).fetchone() if p["versao_id"] else None
        dados = (v or {}).get("dados") or {}
        _semear_achados(c, p, dados)
        nova = None
        if p["versao_atual_id"] and p["versao_id"] != p["versao_atual_id"]:
            nv = c.execute("select numero, resumo_mudancas from edital_versoes where id=%s", (p["versao_atual_id"],)).fetchone()
            nova = {"numero": nv["numero"], "mudancas": nv["resumo_mudancas"] or []}
        exig = c.execute("select x.*, u.nome conferido_nome from exigencias x left join usuarios u on u.id=x.conferido_por "
                         "where x.participacao_id=%s and x.excluido_em is null order by x.ordem, x.criado_em", (pid,)).fetchall()
        tarefas = c.execute("select * from tarefas where participacao_id=%s and excluido_em is null order by (concluida_em is not null or cancelada_em is not null), vence_em",
                            (pid,)).fetchall()
        achados = c.execute("select * from achados where participacao_id=%s and excluido_em is null order by case impacto when 'Alto' then 0 when 'Médio' then 1 else 2 end, criado_em",
                            (pid,)).fetchall()
        inter = c.execute("select i.*, coalesce(array_agg(ia.achado_id) filter (where ia.achado_id is not null), '{}') achados "
                          "from interacoes i left join interacao_achados ia on ia.interacao_id=i.id where i.participacao_id=%s and i.excluido_em is null "
                          "group by i.id order by i.criado_em desc", (pid,)).fetchall()
        docs = c.execute("select id, nome, url, referencia, validade from documentos_cliente where cliente_id=%s and excluido_em is null and substituido_por is null "
                         "order by lower(nome)", (p["cliente_id"],)).fetchall()
        job = _job_da_versao(c, p["versao_id"]) if p["versao_id"] else None
    tem_planilha = bool(job and os.path.isfile(os.path.join(IA_JOBS, job, "saida", "planilha", "planilha.xlsx")))
    return {
        "participacao": {k: p[k] for k in ("situacao", "analise", "pasta_url", "checklist_revisado", "prioridade", "motivo", "versao", "arquivado", "cliente",
                                            "numero", "orgao")} | {
            "data_disputa": p["data_disputa"].isoformat() if p["data_disputa"] else None,
            "data_resultado": p["data_resultado"].isoformat() if p["data_resultado"] else None,
            "versao_considerada": v["numero"] if v else None, "versao_atual": p["versao_atual"], "calculo": p["calculo"] or {}},
        "nova_versao": nova, "dados": dados, "tem_planilha": tem_planilha,
        "exigencias": [_exig_json(x) for x in exig], "tarefas": [_exig_json(x) for x in tarefas], "achados": [_exig_json(x) for x in achados],
        "interacoes": [_exig_json({**x, "achados": [str(a) for a in x["achados"]]}) for x in inter],
        "documentos_cliente": [_exig_json(d) for d in docs], "situacoes": SITUACOES, "tipos_interacao": TIPOS_INTER, "estados_interacao": ESTADOS_INTER,
    }


@router.get("/api/participacoes/{pid}/planilha.xlsx")
def planilha(pid: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        p = _part(c, pid)
        job = _job_da_versao(c, p["versao_id"]) if p["versao_id"] else None
    f = os.path.join(IA_JOBS, job, "saida", "planilha", "planilha.xlsx") if job else ""
    if not job or not os.path.isfile(f):
        raise HTTPException(404, "Planilha de itens não disponível.")
    return FileResponse(f, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        filename=f"planilha-{re.sub(r'[^0-9A-Za-z]+', '-', p['numero'] or 'edital')}.xlsx")


# ---------------------------------------------------------------- situação (Análise e Kanban usam o mesmo caminho)
@router.put("/api/participacoes/{pid}/situacao")
def mudar_situacao(request: Request, pid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    nova = body.get("situacao")
    if nova not in SITUACOES:
        return erro("Situação inválida.")
    with db.conn() as c:
        p = _part(c, pid, lock=True)
        if (r := _conflito(p, body)):
            return r
        disputa, resultado = _data(body.get("data_disputa")), _data(body.get("data_resultado"))
        motivo = str(body.get("motivo") or "").strip()[:1000] or None
        if nova in POS_DISPUTA and not disputa:
            return erro("Informe a data em que a empresa disputou.")
        if nova in ("Ganho", "Perdido") and (not resultado or not motivo):
            return erro("Informe a data e a referência do resultado.")
        if nova in ("Ganho", "Perdido") and resultado < disputa:
            return erro("O resultado deve ocorrer a partir da data da disputa.")
        if disputa and disputa > date.today():
            return erro("A disputa só é registrada depois de acontecer.")
        corrigindo = p["situacao"] in POS_DISPUTA and (p["situacao"] != nova or (p["data_disputa"] and disputa != p["data_disputa"]))
        if (nova == "Não vai disputar" or corrigindo) and not motivo:
            return erro("Registre o motivo da decisão ou da correção.")
        if nova == p["situacao"] and disputa == p["data_disputa"] and resultado == p["data_resultado"]:
            return {"ok": True, "sem_mudanca": True}
        c.execute("update participacoes set situacao=%s, data_disputa=%s, data_resultado=%s, motivo=%s, versao=versao+1 where id=%s",
                  (nova, disputa if nova in POS_DISPUTA else None, resultado if nova in ("Ganho", "Perdido") else None,
                   motivo if (nova in ("Ganho", "Perdido", "Não vai disputar") or corrigindo) else p["motivo"], pid))
        db.historico(c, u["id"], "participacao", pid, "correcao_de_etapa" if corrigindo else "situacao_alterada",
                     antes={"situacao": p["situacao"]}, depois={"situacao": nova, "motivo": motivo, "origem_tela": body.get("origem") or "analise"},
                     ip=ip_de(request))
    return {"ok": True}


@router.put("/api/participacoes/{pid}/analise")
def editar_analise(request: Request, pid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    with db.conn() as c:
        p = _part(c, pid, lock=True)
        if (r := _conflito(p, body)):
            return r
        texto = str(body.get("analise") or "")[:20000]
        versao_id = p["versao_atual_id"] if body.get("considerar_versao_atual") else p["versao_id"]
        c.execute("update participacoes set analise=%s, versao_id=%s, versao=versao+1 where id=%s", (texto, versao_id, pid))
        db.historico(c, u["id"], "participacao", pid, "analise_atualizada" + ("_para_versao_atual" if versao_id != p["versao_id"] else ""), ip=ip_de(request))
    return {"ok": True}


@router.put("/api/participacoes/{pid}/calculo")
def salvar_calculo(pid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    """Calculadora de lance: valores digitados pela equipe (compartilhados entre os usuários)."""
    if len(json.dumps(body)) > 20000:
        return erro("Cálculo grande demais.")
    with db.conn() as c:
        _part(c, pid)
        c.execute("update participacoes set calculo=%s where id=%s", (Jsonb(body), pid))
    return {"ok": True}


@router.put("/api/participacoes/{pid}/pasta")
def pasta(request: Request, pid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    url = str(body.get("url") or "").strip()
    if url and not DRIVE_RE.match(url):
        return erro("Informe um link HTTPS do Google Drive.")
    with db.conn() as c:
        _part(c, pid)
        c.execute("update participacoes set pasta_url=%s where id=%s", (url or None, pid))
        db.historico(c, u["id"], "participacao", pid, "pasta_vinculada" if url else "pasta_removida", ip=ip_de(request))
    return {"ok": True}


@router.post("/api/participacoes/{pid}/checklist-revisado")
def checklist_revisado(request: Request, pid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    on = bool(body.get("revisado"))
    with db.conn() as c:
        _part(c, pid)
        c.execute("update participacoes set checklist_revisado=%s where id=%s", (on, pid))
        db.historico(c, u["id"], "participacao", pid, "checklist_revisado" if on else "revisao_do_checklist_reaberta", ip=ip_de(request))
    return {"ok": True}


# ---------------------------------------------------------------- exigências (checklist)
def _exig(c, xid, lock=True):
    x = c.execute("select x.*, p.cliente_id from exigencias x join participacoes p on p.id=x.participacao_id "
                  "where x.id=%s and x.excluido_em is null and p.excluido_em is null" + (" for update of x" if lock else ""), (xid,)).fetchone()
    if not x:
        raise HTTPException(404, "Exigência não encontrada.")
    return x


def _log_x(c, u, x, acao, request, **kw):
    db.historico(c, u["id"], "participacao", x["participacao_id"], acao, depois={"exigencia": x["nome"], **kw}, ip=ip_de(request))


@router.post("/api/participacoes/{pid}/exigencias")
def criar_exigencia(request: Request, pid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    nome, ref = str(body.get("nome") or "").strip()[:200], str(body.get("referencia") or "").strip()[:200]
    if len(nome) < 2 or not ref:
        return erro("Informe o documento exigido e a referência.")
    with db.conn() as c:
        _part(c, pid)
        if c.execute("select 1 from exigencias where participacao_id=%s and lower(nome)=lower(%s) and excluido_em is null", (pid, nome)).fetchone():
            return erro("Já existe uma exigência com este nome nesta participação.", 409)
        ordem = c.execute("select coalesce(max(ordem),0)+1 n from exigencias where participacao_id=%s", (pid,)).fetchone()["n"]
        c.execute("insert into exigencias (participacao_id, nome, referencia, obrigatoria, ordem) values (%s,%s,%s,%s,%s)",
                  (pid, nome, ref, body.get("obrigatoria", True) is not False, ordem))
        c.execute("update participacoes set checklist_revisado=false where id=%s", (pid,))
        db.historico(c, u["id"], "participacao", pid, "exigencia_criada", depois={"exigencia": nome}, ip=ip_de(request))
    return {"ok": True}


@router.put("/api/exigencias/{xid}")
def editar_exigencia(request: Request, xid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    nome, ref = str(body.get("nome") or "").strip()[:200], str(body.get("referencia") or "").strip()[:200]
    obrig = body.get("obrigatoria", True) is not False
    if len(nome) < 2 or not ref:
        return erro("Informe o documento exigido e a referência.")
    with db.conn() as c:
        x = _exig(c, xid)
        mudou = (nome, ref, obrig) != (x["nome"], x["referencia"], x["obrigatoria"])
        volta = mudou and x["situacao"] == "Validado" and x["arquivo_url"]
        c.execute("update exigencias set nome=%s, referencia=%s, obrigatoria=%s, versao=versao+1" +
                  (", situacao='Para conferir', conferido_por=null, conferido_em=null, conferido_url=null" if volta else "") + " where id=%s",
                  (nome, ref, obrig, xid))
        _log_x(c, u, x, "exigencia_editada" + ("_volta_para_conferir" if volta else ""), request, novo_nome=nome)
    return {"ok": True, "voltou_para_conferir": bool(volta)}


@router.post("/api/exigencias/{xid}/comprovante")
def vincular_comprovante(request: Request, xid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    """Reutilizar documento da empresa ou informar nome + link do Drive. Vincular/trocar → Para conferir."""
    with db.conn() as c:
        x = _exig(c, xid)
        did = _uuid(body.get("documento_cliente_id")) if body.get("documento_cliente_id") else None
        if did:
            d = c.execute("select * from documentos_cliente where id=%s and cliente_id=%s and excluido_em is null", (did, x["cliente_id"])).fetchone()
            if not d:
                return erro("Documento da empresa não encontrado.")
            nome, url = d["nome"], d["url"]
        else:
            nome, url = str(body.get("nome") or "").strip()[:200], str(body.get("url") or "").strip()[:1000]
            if not nome or not DRIVE_RE.match(url):
                return erro("Escolha um documento da empresa ou informe nome e link do Drive.")
        c.execute("update exigencias set documento_cliente_id=%s, arquivo_nome=%s, arquivo_url=%s, situacao='Para conferir', nota=null, "
                  "conferido_por=null, conferido_em=null, conferido_url=null, versao=versao+1 where id=%s", (did, nome, url, xid))
        _log_x(c, u, x, "comprovante_vinculado", request, arquivo=nome)
    return {"ok": True}


@router.post("/api/exigencias/{xid}/validar")
def validar(request: Request, xid: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        x = _exig(c, xid)
        if not x["arquivo_url"]:
            return erro("Vincule um comprovante antes de validar.")
        c.execute("update exigencias set situacao='Validado', nota=null, conferido_por=%s, conferido_em=now(), conferido_url=arquivo_url, "
                  "versao=versao+1 where id=%s", (u["id"], xid))
        _log_x(c, u, x, "exigencia_validada", request, arquivo=x["arquivo_nome"])
    return {"ok": True}


def _com_nota(request, xid, u, body, situacao, acao):
    nota = str(body.get("nota") or "").strip()[:1000]
    if not nota:
        return erro("Informe o motivo.")
    with db.conn() as c:
        x = _exig(c, xid)
        c.execute("update exigencias set situacao=%s, nota=%s, conferido_por=null, conferido_em=null, conferido_url=null, versao=versao+1 where id=%s",
                  (situacao, nota, xid))
        _log_x(c, u, x, acao, request, motivo=nota)
    return {"ok": True}


@router.post("/api/exigencias/{xid}/correcao")
def pedir_correcao(request: Request, xid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    return _com_nota(request, xid, u, body, "Precisa corrigir", "correcao_pedida")


@router.post("/api/exigencias/{xid}/nao-aplicavel")
def nao_aplicavel(request: Request, xid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    return _com_nota(request, xid, u, body, "Não aplicável", "marcada_nao_aplicavel")


@router.post("/api/exigencias/{xid}/retirar")
def retirar(request: Request, xid: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        x = _exig(c, xid)
        c.execute("update exigencias set situacao='Faltando', documento_cliente_id=null, arquivo_nome=null, arquivo_url=null, nota=null, "
                  "conferido_por=null, conferido_em=null, conferido_url=null, versao=versao+1 where id=%s", (xid,))
        _log_x(c, u, x, "comprovante_retirado", request)
    return {"ok": True}


@router.post("/api/exigencias/{xid}/reabrir")
def reabrir_na(request: Request, xid: uuid.UUID, u=Depends(usuario_atual)):
    """Tira 'Não aplicável' / 'Precisa corrigir': volta para Faltando ou Para conferir, conforme houver arquivo."""
    with db.conn() as c:
        x = _exig(c, xid)
        c.execute("update exigencias set situacao=%s, nota=null, versao=versao+1 where id=%s", ("Para conferir" if x["arquivo_url"] else "Faltando", xid))
        _log_x(c, u, x, "exigencia_reaberta", request)
    return {"ok": True}


@router.delete("/api/exigencias/{xid}")
def excluir_exigencia(request: Request, xid: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        x = _exig(c, xid)
        c.execute("update exigencias set excluido_em=now() where id=%s", (xid,))
        _log_x(c, u, x, "exigencia_excluida", request)
    return {"ok": True}


# ---------------------------------------------------------------- tarefas e prazos
def _tarefa_dados(body):
    nome = str(body.get("nome") or "").strip()[:200]
    tipo = body.get("tipo")
    if len(nome) < 2:
        return None, "Informe a ação ou prazo."
    if tipo not in ("Prazo interno", "Prazo oficial"):
        return None, "Tipo inválido."
    try:
        vence = datetime.fromisoformat(f"{body.get('data')}T{body.get('hora') or '23:59'}:00-03:00")
    except ValueError:
        return None, "Informe data e hora."
    fonte = str(body.get("fonte") or "").strip()[:300] or None
    if tipo == "Prazo oficial" and not fonte:
        return None, "Informe a referência do prazo oficial (item, convocação ou aviso)."
    resp = _uuid(body.get("responsavel_id")) if body.get("responsavel_id") else None
    return {"nome": nome, "tipo": tipo, "vence_em": vence, "fonte": fonte, "responsavel_id": resp,
            "responsavel_nome": str(body.get("responsavel_nome") or "").strip()[:120] or None}, None


@router.post("/api/participacoes/{pid}/tarefas")
def criar_tarefa(request: Request, pid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    d, e = _tarefa_dados(body)
    if e:
        return erro(e)
    with db.conn() as c:
        _part(c, pid)
        c.execute("insert into tarefas (participacao_id, nome, tipo, vence_em, fonte, responsavel_id, responsavel_nome) values (%s,%s,%s,%s,%s,%s,%s)",
                  (pid, d["nome"], d["tipo"], d["vence_em"], d["fonte"], d["responsavel_id"], d["responsavel_nome"]))
        db.historico(c, u["id"], "participacao", pid, "tarefa_criada", depois={"tarefa": d["nome"]}, ip=ip_de(request))
    return {"ok": True}


def _tarefa(c, tid):
    t = c.execute("select * from tarefas where id=%s and excluido_em is null for update", (tid,)).fetchone()
    if not t:
        raise HTTPException(404, "Tarefa não encontrada.")
    return t


@router.put("/api/tarefas/{tid}")
def editar_tarefa(request: Request, tid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    d, e = _tarefa_dados(body)
    if e:
        return erro(e)
    with db.conn() as c:
        t = _tarefa(c, tid)
        c.execute("update tarefas set nome=%s, tipo=%s, vence_em=%s, fonte=%s, responsavel_id=%s, responsavel_nome=%s, versao=versao+1 where id=%s",
                  (d["nome"], d["tipo"], d["vence_em"], d["fonte"], d["responsavel_id"], d["responsavel_nome"], tid))
        db.historico(c, u["id"], "participacao", t["participacao_id"], "prazo_atualizado", depois={"tarefa": d["nome"]}, ip=ip_de(request))
    return {"ok": True}


@router.post("/api/tarefas/{tid}/{acao}")
def acao_tarefa(request: Request, tid: uuid.UUID, acao: str, u=Depends(usuario_atual)):
    sql = {"concluir": "concluida_em=now(), cancelada_em=null", "reabrir": "concluida_em=null, cancelada_em=null",
           "cancelar": "cancelada_em=now(), concluida_em=null"}.get(acao)
    if not sql:
        raise HTTPException(404)
    with db.conn() as c:
        t = _tarefa(c, tid)
        c.execute(f"update tarefas set {sql}, versao=versao+1 where id=%s", (tid,))
        db.historico(c, u["id"], "participacao", t["participacao_id"], f"tarefa_{acao}", depois={"tarefa": t["nome"]}, ip=ip_de(request))
    return {"ok": True}


# ---------------------------------------------------------------- achados
def _achado_dados(body):
    d = {k: str(body.get(k) or "").strip() for k in ("titulo", "referencias", "evidencia", "pedido")}
    if not all(d.values()):
        return None, "Preencha título, referências, evidência e pergunta ou pedido."
    d["impacto"] = body.get("impacto") if body.get("impacto") in ("Alto", "Médio", "Baixo") else "Médio"
    d["encaminhamento"] = body.get("encaminhamento") if body.get("encaminhamento") in ("Pedido de esclarecimento", "Impugnação") else "Pedido de esclarecimento"
    d["triagem"] = body.get("triagem") if body.get("triagem") in ("Em triagem", "Validado pela equipe", "Em documento", "Descartado") else "Em triagem"
    return d, None


@router.post("/api/participacoes/{pid}/achados")
def criar_achado(request: Request, pid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    d, e = _achado_dados(body)
    if e:
        return erro(e)
    with db.conn() as c:
        p = _part(c, pid)
        c.execute("insert into achados (participacao_id, titulo, referencias, evidencia, impacto, encaminhamento, pedido, triagem, versao_edital) "
                  "values (%s,%s,%s,%s,%s,%s,%s,%s,%s)", (pid, d["titulo"][:300], d["referencias"][:500], d["evidencia"][:3000], d["impacto"],
                                                       d["encaminhamento"], d["pedido"][:3000], d["triagem"], p["versao_atual"]))
        db.historico(c, u["id"], "participacao", pid, "achado_registrado", depois={"achado": d["titulo"][:120]}, ip=ip_de(request))
    return {"ok": True}


@router.put("/api/achados/{aid}")
def editar_achado(request: Request, aid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    d, e = _achado_dados(body)
    if e:
        return erro(e)
    with db.conn() as c:
        a = c.execute("select * from achados where id=%s and excluido_em is null for update", (aid,)).fetchone()
        if not a:
            raise HTTPException(404, "Achado não encontrado.")
        c.execute("update achados set titulo=%s, referencias=%s, evidencia=%s, impacto=%s, encaminhamento=%s, pedido=%s, triagem=%s, versao=versao+1 where id=%s",
                  (d["titulo"][:300], d["referencias"][:500], d["evidencia"][:3000], d["impacto"], d["encaminhamento"], d["pedido"][:3000], d["triagem"], aid))
        db.historico(c, u["id"], "participacao", a["participacao_id"], "achado_revisto", depois={"achado": d["titulo"][:120], "triagem": d["triagem"]}, ip=ip_de(request))
    return {"ok": True}


# ---------------------------------------------------------------- interações com o órgão
def _hash(i):
    campos = [str(i.get(k) or "") for k in ("tipo", "texto", "anexos", "destinatario", "canal", "fonte_prazo")]
    pz = i.get("prazo_em")
    campos.append(str(int(pz.timestamp())) if isinstance(pz, datetime) else "")  # mesmo instante, qualquer fuso
    return hashlib.sha256("\x1f".join(campos).encode()).hexdigest()


def _rascunho(tipo, achados):
    if tipo == "Envio de documentação":
        return "Encaminhamos, em atendimento à convocação, os documentos discriminados no pacote de anexos."
    partes = []
    for a in achados:
        rot = "Pedido de revisão" if tipo == "Impugnação" else "Pergunta"
        partes.append(f"{a['titulo']}\nReferência: {a['referencias']}\nContexto: {a['evidencia']}\n{rot}: {a['pedido']}")
    return "\n\n".join(partes) or "Descreva o ponto, cite a fonte e formule a pergunta ou o pedido."


@router.post("/api/participacoes/{pid}/interacoes")
def criar_interacao(request: Request, pid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    tipo = body.get("tipo")
    ids = [x for x in (_uuid(a) for a in body.get("achados") or []) if x]
    if not ids and tipo not in TIPOS_INTER:
        return erro("Tipo inválido.")
    with db.conn() as c:
        p = _part(c, pid)
        achados = c.execute("select * from achados where id = any(%s) and participacao_id=%s and excluido_em is null and triagem<>'Descartado'",
                            (ids, pid)).fetchall() if ids else []
        if ids and len(achados) != len(ids):
            return erro("Algum achado selecionado não está disponível (descartado ou de outra participação).")
        if achados and len({a["encaminhamento"] for a in achados}) > 1:
            return erro("Selecione achados do mesmo encaminhamento: um documento para esclarecimento e outro para impugnação.")
        if achados:
            tipo = achados[0]["encaminhamento"]
        anexos = ""
        if tipo == "Envio de documentação":
            anexos = "\n".join(f"{x['arquivo_nome']} — {x['nome']}" for x in c.execute(
                "select nome, arquivo_nome from exigencias where participacao_id=%s and excluido_em is null and situacao='Validado' and arquivo_nome is not null "
                "order by ordem", (pid,)).fetchall())
        i = c.execute("insert into interacoes (participacao_id, tipo, versao_edital, destinatario, texto, anexos, criado_por) values (%s,%s,%s,%s,%s,%s,%s) "
                      "returning id", (pid, tipo, p["versao_atual"], p["orgao"], _rascunho(tipo, achados), anexos, u["id"])).fetchone()
        for a in achados:
            c.execute("insert into interacao_achados (interacao_id, achado_id) values (%s,%s)", (i["id"], a["id"]))
            if a["triagem"] != "Descartado":
                c.execute("update achados set triagem='Em documento' where id=%s", (a["id"],))
        db.historico(c, u["id"], "participacao", pid, "interacao_criada", depois={"tipo": tipo, "achados": len(achados)}, ip=ip_de(request))
    return {"ok": True, "id": str(i["id"])}


@router.put("/api/interacoes/{iid}")
def editar_interacao(request: Request, iid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    with db.conn() as c:
        x = c.execute("select i.*, e.versao_atual from interacoes i join participacoes p on p.id=i.participacao_id join editais e on e.id=p.edital_id "
                      "where i.id=%s and i.excluido_em is null for update of i", (iid,)).fetchone()
        if not x:
            raise HTTPException(404, "Interação não encontrada.")
        if body.get("versao") is not None and int(body["versao"]) != x["versao"]:
            return erro("Outra pessoa alterou este documento. Recarregue para ver a versão atual.", 409, conflito=True)
        nova = body.get("situacao")
        if nova not in ESTADOS_INTER:
            return erro("Situação inválida.")
        prazo = None
        if body.get("prazo_data"):
            try:
                prazo = datetime.fromisoformat(f"{body['prazo_data']}T{body.get('prazo_hora') or '23:59'}:00-03:00")
            except ValueError:
                return erro("Prazo inválido.")
        v = {"tipo": body.get("tipo") if body.get("tipo") in TIPOS_INTER else x["tipo"],
             "responsavel": str(body.get("responsavel") or "").strip()[:120] or None, "destinatario": str(body.get("destinatario") or "").strip()[:300] or None,
             "canal": str(body.get("canal") or "").strip()[:300] or None, "prazo_em": prazo, "fonte_prazo": str(body.get("fonte_prazo") or "").strip()[:300] or None,
             "texto": str(body.get("texto") or "")[:50000], "anexos": str(body.get("anexos") or "")[:5000],
             "enviado_em": _data(body.get("enviado_em")), "protocolo": str(body.get("protocolo") or "").strip()[:200] or None,
             "comprovante_url": str(body.get("comprovante_url") or "").strip()[:1000] or None,
             "resposta_em": _data(body.get("resposta_em")), "resposta": str(body.get("resposta") or "").strip()[:10000] or None}
        atual = x["situacao"]
        foi_enviado = x["enviado_em"] is not None
        enviado = nova in ("Enviado externamente", "Respondido") or (nova == "Encerrado" and foi_enviado)
        if not v["texto"].strip():
            return erro("O texto do documento é obrigatório.")
        if foi_enviado and nova in ("Rascunho", "Revisado"):
            return erro("Preserve o histórico do envio. Crie outro documento para preparar uma retificação.")
        if atual != nova and nova != "Encerrado" and abs(ESTADOS_INTER.index(atual) - ESTADOS_INTER.index(nova)) != 1:
            return erro("Registre cada etapa na ordem: rascunho, revisão, envio e resposta.")
        if v["prazo_em"] and not v["fonte_prazo"]:
            return erro("Registre a origem do prazo.")
        if v["comprovante_url"] and not DRIVE_RE.match(v["comprovante_url"]):
            return erro("Informe um link HTTPS do Google Drive para o comprovante.")
        if nova == "Revisado" or enviado:
            if not all([v["destinatario"], v["responsavel"], v["canal"], v["prazo_em"], v["fonte_prazo"]]):
                return erro("Confirme destino, responsável, canal, prazo e fonte antes de concluir a revisão.")
            if v["tipo"] == "Envio de documentação" and not v["anexos"].strip():
                return erro("Informe os documentos do pacote.")
        h = _hash(v)
        mudou_conteudo = h != _hash(x)
        if foi_enviado and mudou_conteudo:
            return erro("O documento enviado fica como registro. Crie outro rascunho para preparar uma retificação.")
        if enviado and atual == "Revisado" and (mudou_conteudo or x["revisado_hash"] != h or x["versao_edital"] != x["versao_atual"]):
            return erro("Salve novamente como Revisado após conferir a versão do edital e o conteúdo; depois registre o envio.")
        if enviado and (not v["enviado_em"] or not v["protocolo"]):
            return erro("Registre data e protocolo ou referência do envio.")
        if nova == "Respondido" and (not v["resposta"] or not v["resposta_em"] or v["resposta_em"] < v["enviado_em"]):
            return erro("Registre a resposta e uma data igual ou posterior à do envio.")
        versao_edital = x["versao_atual"] if (nova == "Revisado" and not foi_enviado) else x["versao_edital"]
        c.execute("update interacoes set tipo=%(tipo)s, situacao=%(sit)s, responsavel=%(responsavel)s, destinatario=%(destinatario)s, canal=%(canal)s, "
                  "prazo_em=%(prazo_em)s, fonte_prazo=%(fonte_prazo)s, texto=%(texto)s, anexos=%(anexos)s, enviado_em=%(enviado_em)s, protocolo=%(protocolo)s, "
                  "comprovante_url=%(comprovante_url)s, resposta_em=%(resposta_em)s, resposta=%(resposta)s, versao_edital=%(ve)s, "
                  "revisado_hash=%(rh)s, versao=versao+1 where id=%(id)s",
                  {**v, "sit": nova, "ve": versao_edital, "rh": h if nova == "Revisado" else x["revisado_hash"], "id": iid})
        db.historico(c, u["id"], "participacao", x["participacao_id"], "interacao_" + re.sub(r"\W+", "_", nova.lower()),
                     depois={"tipo": v["tipo"], "situacao": nova, "protocolo": v["protocolo"]}, ip=ip_de(request))
    return {"ok": True}


# ---------- rascunho redigido por IA (robô de peças: Opus, assinatura) ----------
def _pedido_status(pid_ia):
    return _ler(os.path.join(PEDIDOS, pid_ia + ".status.json"), {}) or {}


@router.post("/api/interacoes/{iid}/ia")
def pedir_ia(request: Request, iid: uuid.UUID, body: dict = Body(default={}), u=Depends(usuario_atual)):
    with db.conn() as c:
        r = enviar_ao_robo(c, iid, u, str(body.get("instrucao") or ""), ip_de(request))
    return r


def enviar_ao_robo(c, iid, u, instrucao="", ip=None):
    """Grava o pedido de redação na pasta do robô (peças). Devolve {"ok"...} ou a resposta de erro."""
    if True:
        x = c.execute("select i.*, p.versao_id, p.cliente_id, e.orgao, e.modalidade, e.numero, e.processo, e.uasg, e.objeto, e.sessao_em "
                      "from interacoes i join participacoes p on p.id=i.participacao_id join editais e on e.id=p.edital_id "
                      "where i.id=%s and i.excluido_em is null for update of i", (iid,)).fetchone()
        if not x:
            raise HTTPException(404, "Interação não encontrada.")
        if x["tipo"] not in PECA_TIPO:
            return erro("A redação por IA está disponível para pedido de esclarecimento e impugnação.")
        if x["enviado_em"]:
            return erro("Documento já enviado: crie outro rascunho para uma retificação.")
        job = _job_da_versao(c, x["versao_id"]) if x["versao_id"] else None
        if not job:
            return erro("Este edital não tem o texto analisado pelo robô (veio do sistema anterior sem os arquivos).")
        achados = c.execute("select a.* from achados a join interacao_achados ia on ia.achado_id=a.id where ia.interacao_id=%s", (iid,)).fetchall()
        empresa = c.execute("select razao_social, nome nome_fantasia, cnpj, contato, email, telefone from clientes where id=%s", (x["cliente_id"],)).fetchone()
        ponto = {"origem": "achados", "titulo": " | ".join(a["titulo"] for a in achados) or "Ver instrução",
                 "descricao": "\n\n".join(f"{a['titulo']}\nReferências: {a['referencias']}\nEvidência: {a['evidencia']}\nPedido: {a['pedido']}" for a in achados),
                 "rascunho_da_equipe": x["texto"]}
        pid_ia = str(uuid.uuid4())
        pedido = {"id": pid_ia, "tipo": PECA_TIPO[x["tipo"]], "job_id": job, "slug": str(iid), "ponto": ponto,
                  "instrucao_extra": instrucao[:800],
                  "edital": {"orgao": x["orgao"], "modalidade": x["modalidade"], "numero": x["numero"], "processo": x["processo"], "uasg": x["uasg"],
                             "objeto": x["objeto"], "sessao_em": x["sessao_em"].isoformat() if x["sessao_em"] else None, "lei_aplicavel": "14.133"},
                  "empresa": dict(empresa) if empresa else None, "pedido_por": u["nome"], "origem_sistema": "olivia",
                  "criado_em": datetime.now().astimezone().isoformat(timespec="seconds")}
        os.makedirs(PEDIDOS, exist_ok=True)
        tmp = os.path.join(PEDIDOS, f".{pid_ia}.tmp")
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(pedido, f, ensure_ascii=False, default=str)
        os.chmod(tmp, 0o644)
        os.replace(tmp, os.path.join(PEDIDOS, pid_ia + ".json"))
        c.execute("update interacoes set ia_pedido_id=%s, ia_status='pedido' where id=%s", (pid_ia, iid))
        db.historico(c, u["id"], "participacao", x["participacao_id"], "redacao_ia_pedida", depois={"tipo": x["tipo"]}, ip=ip)
    return {"ok": True, "aviso": "Pedido enviado ao robô. O rascunho costuma ficar pronto em 1 a 3 minutos."}


def _texto_da_peca(p):
    linhas = [p.get("enderecamento", ""), p.get("referencia", ""), "", p.get("titulo", ""), "", p.get("qualificacao", "")]
    for s in p.get("secoes") or []:
        linhas += ["", str(s.get("titulo") or "")] + [str(x) for x in s.get("paragrafos") or []]
    if p.get("pedidos"):
        linhas += [""] + [str(x) for x in p["pedidos"]]
    linhas += ["", (str(p.get("fecho") or "Nestes termos, pede deferimento.").splitlines() or [""])[0]]
    notas = p.get("observacoes_revisor") or []
    return "\n".join(linhas).strip(), notas


@router.get("/api/interacoes/{iid}/ia")
def status_ia(iid: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        x = c.execute("select i.*, p.versao_id from interacoes i join participacoes p on p.id=i.participacao_id where i.id=%s", (iid,)).fetchone()
        if not x or not x["ia_pedido_id"]:
            raise HTTPException(404, "Nenhum pedido de redação.")
        st = _pedido_status(x["ia_pedido_id"])
        status = st.get("status") or "pedido"
        out = {"status": status, "erro": st.get("erro"), "tem_word": status == "ok"}
        if status == "ok":
            job = _job_da_versao(c, x["versao_id"])
            peca = _ler(os.path.join(IA_JOBS, job, "saida", "pecas", x["ia_pedido_id"] + ".json")) if job else None
            if peca:
                out["texto"], out["notas"] = _texto_da_peca(peca)
                out["artigos_fora_da_lista"] = st.get("artigos_fora_da_lista") or []
        if status != x["ia_status"]:
            c.execute("update interacoes set ia_status=%s where id=%s", (status, iid))
    return out


@router.get("/api/interacoes/{iid}/ia.docx")
def baixar_word(iid: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        x = c.execute("select ia_pedido_id, tipo from interacoes where id=%s", (iid,)).fetchone()
    f = os.path.join(PEDIDOS, "out", f"{(x or {}).get('ia_pedido_id')}.docx")
    if not x or not x["ia_pedido_id"] or not os.path.isfile(f):
        raise HTTPException(404, "Word não disponível.")
    return FileResponse(f, media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                        filename=f"{re.sub(r'[^A-Za-z]+', '-', x['tipo'].lower())}-rascunho.docx")
