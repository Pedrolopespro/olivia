"""E3 · Visão geral, pendências atrasadas, agenda, Kanban e registro de relatórios.

Tudo lê as mesmas tabelas da ficha: o que muda na ficha muda aqui (PRD §6). Participações arquivadas ou excluídas saem do ativo.
"""
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from psycopg.types.json import Jsonb

from . import db
from .auth import ip_de, usuario_atual
from .editais import ESTADOS, SITUACOES

router = APIRouter()
ENCERRADAS = ("Disputado", "Ganho", "Perdido", "Não vai disputar")
ATIVA = "p.excluido_em is null and not p.arquivado and e.excluido_em is null"


def _iso(d):
    return d.isoformat() if d else None


def _rotulo(r):
    return f"{r['numero'] or ''} · {r['cliente']} · {r['objeto'] or ''}"


@router.get("/api/visao-geral")
def visao_geral(u=Depends(usuario_atual)):
    agora = datetime.now(timezone.utc)
    with db.conn() as c:
        rec = c.execute("select estado, count(*) n from recebimentos where excluido_em is null and not arquivado and edital_id is null group by estado").fetchall()
        prontas = c.execute(f"select count(*) n from participacoes p join editais e on e.id=p.edital_id where {ATIVA} and p.situacao='Pronto para análise'").fetchone()["n"]
        ativas = c.execute(f"select count(*) n from participacoes p join editais e on e.id=p.edital_id where {ATIVA}").fetchone()["n"]
        atrasos = pendencias_atrasadas(c, agora)
        prior = c.execute(
            f"select p.id, p.situacao, p.prioridade, cl.nome cliente, e.numero, coalesce(e.objeto_curto, e.objeto) objeto, e.sessao_em, ur.nome resp_cliente, "
            "(select row_to_json(t) from (select x.nome, x.vence_em, coalesce(ux.nome, x.responsavel_nome) responsavel from tarefas x left join usuarios ux on ux.id=x.responsavel_id "
            "  where x.participacao_id=p.id and x.excluido_em is null and x.concluida_em is null and x.cancelada_em is null order by x.vence_em limit 1) t) tarefa, "
            "(select row_to_json(i) from (select i.tipo, i.prazo_em, i.responsavel from interacoes i where i.participacao_id=p.id and i.excluido_em is null "
            "  and i.enviado_em is null and i.situacao<>'Encerrado' and i.prazo_em is not null order by i.prazo_em limit 1) i) interacao "
            f"from participacoes p join editais e on e.id=p.edital_id join clientes cl on cl.id=p.cliente_id left join usuarios ur on ur.id=cl.responsavel_id "
            f"where {ATIVA} and p.situacao in ('Pronto para análise','Em análise','Aprovado para disputar')").fetchall()
        retornos = c.execute(
            "select i.id, i.proximo_retorno, iv.nome investidor, cl.nome cliente, e.numero, coalesce(e.objeto_curto, e.objeto) objeto from investimentos i "
            "join investidores iv on iv.id=i.investidor_id join participacoes p on p.id=i.participacao_id join editais e on e.id=p.edital_id "
            "join clientes cl on cl.id=p.cliente_id where i.situacao='Em avaliação' and i.proximo_retorno is not null "
            "and i.proximo_retorno <= current_date + 7 and iv.excluido_em is null and p.excluido_em is null order by i.proximo_retorno").fetchall()
    servicos = []
    for r in prior:
        cands = []
        if r["tarefa"]:
            cands.append((r["tarefa"]["vence_em"], r["tarefa"]["nome"], r["tarefa"].get("responsavel")))
        if r["interacao"]:
            cands.append((r["interacao"]["prazo_em"], f"Enviar {r['interacao']['tipo'].lower()}", r["interacao"].get("responsavel")))
        if r["sessao_em"]:
            passou = r["sessao_em"] < agora
            cands.append((r["sessao_em"].isoformat(), "Registrar disputa ou decisão (sessão já aconteceu)" if passou else "Abertura da sessão", None))
        cands = [x for x in cands if x[0]]
        prox = min(cands, key=lambda x: str(x[0])) if cands else (None, "Conferir análise", None)
        servicos.append({"id": str(r["id"]), "rotulo": _rotulo(r), "situacao": r["situacao"], "prioridade": r["prioridade"], "proxima_acao": prox[1],
                         "prazo": str(prox[0]) if prox[0] else None, "responsavel": prox[2] or r["resp_cliente"]})
    servicos.sort(key=lambda s: (not s["prioridade"], s["prazo"] or "9999"))
    return {
        "recebidos": {e: next((x["n"] for x in rec if x["estado"] == e), 0) for e in ESTADOS},
        "prontas_para_analise": prontas, "participacoes_ativas": ativas,
        "atrasadas": {"Prazo interno": sum(1 for a in atrasos if a["tipo"] == "Prazo interno"),
                      "Prazo oficial": sum(1 for a in atrasos if a["tipo"] == "Prazo oficial")},
        "atrasadas_lista": atrasos[:3], "servicos": servicos[:5],
        "retornos": [{"id": str(x["id"]), "data": _iso(x["proximo_retorno"]), "investidor": x["investidor"],
                      "rotulo": f"{x['numero']} · {x['cliente']} · {x['objeto']}"} for x in retornos],
    }


def pendencias_atrasadas(c, agora=None):
    agora = agora or datetime.now(timezone.utc)
    out = []
    for r in c.execute(
            f"select t.id, t.nome, t.tipo, t.vence_em, coalesce(u.nome, t.responsavel_nome) responsavel, p.id pid, cl.nome cliente, e.numero, "
            f"coalesce(e.objeto_curto, e.objeto) objeto from tarefas t join participacoes p on p.id=t.participacao_id join editais e on e.id=p.edital_id "
            f"join clientes cl on cl.id=p.cliente_id left join usuarios u on u.id=t.responsavel_id "
            f"where {ATIVA} and t.excluido_em is null and t.concluida_em is null and t.cancelada_em is null and t.vence_em < %s order by t.vence_em", (agora,)).fetchall():
        out.append({"id": str(r["id"]), "pid": str(r["pid"]), "nome": r["nome"], "tipo": r["tipo"], "vence_em": _iso(r["vence_em"]),
                    "responsavel": r["responsavel"], "rotulo": _rotulo(r), "aba": "tarefas"})
    for r in c.execute(
            f"select i.id, i.tipo nome_tipo, i.prazo_em, i.responsavel, p.id pid, cl.nome cliente, e.numero, coalesce(e.objeto_curto, e.objeto) objeto "
            f"from interacoes i join participacoes p on p.id=i.participacao_id join editais e on e.id=p.edital_id join clientes cl on cl.id=p.cliente_id "
            f"where {ATIVA} and i.excluido_em is null and i.enviado_em is null and i.situacao<>'Encerrado' and i.prazo_em < %s order by i.prazo_em", (agora,)).fetchall():
        out.append({"id": str(r["id"]), "pid": str(r["pid"]), "nome": f"Enviar {r['nome_tipo'].lower()}", "tipo": "Prazo oficial", "vence_em": _iso(r["prazo_em"]),
                    "responsavel": r["responsavel"], "rotulo": _rotulo(r), "aba": "orgao"})
    return sorted(out, key=lambda x: x["vence_em"])


@router.get("/api/pendencias")
def pendencias(tipo: str = "", u=Depends(usuario_atual)):
    with db.conn() as c:
        itens = pendencias_atrasadas(c)
    return {"itens": [i for i in itens if not tipo or i["tipo"] == tipo]}


@router.get("/api/agenda")
def agenda(dias: int = 7, cliente: str = "", tipo: str = "", u=Depends(usuario_atual)):
    dias = 30 if dias > 7 else 7
    inicio = datetime.now(timezone(timedelta(hours=-3))).replace(hour=0, minute=0, second=0, microsecond=0)
    fim = inicio + timedelta(days=dias)
    filtro, args = "", []
    try:
        if cliente:
            filtro, args = " and p.cliente_id=%s", [uuid.UUID(cliente)]
    except ValueError:
        pass
    ev = []
    with db.conn() as c:
        if tipo in ("", "Abertura da sessão"):
            for r in c.execute(f"select p.id pid, p.situacao, cl.nome cliente, e.numero, e.orgao, coalesce(e.objeto_curto, e.objeto) objeto, e.sessao_em, e.plataforma "
                               f"from participacoes p join editais e on e.id=p.edital_id join clientes cl on cl.id=p.cliente_id where {ATIVA} "
                               f"and p.situacao not in ('Disputado','Ganho','Perdido','Não vai disputar') and e.sessao_em >= %s and e.sessao_em < %s{filtro}",
                               [inicio, fim, *args]).fetchall():
                ev.append({"quando": _iso(r["sessao_em"]), "tipo": "Abertura da sessão", "titulo": _rotulo(r), "detalhe": f"{r['orgao']} · {r['plataforma'] or ''}",
                           "pid": str(r["pid"]), "aba": "resumo", "situacao": r["situacao"]})
        if tipo in ("", "Prazo oficial"):
            for r in c.execute(f"select i.tipo itipo, i.prazo_em, i.fonte_prazo, p.id pid, cl.nome cliente, e.numero, coalesce(e.objeto_curto, e.objeto) objeto "
                               f"from interacoes i join participacoes p on p.id=i.participacao_id join editais e on e.id=p.edital_id join clientes cl on cl.id=p.cliente_id "
                               f"where {ATIVA} and i.excluido_em is null and i.enviado_em is null and i.situacao<>'Encerrado' and i.prazo_em >= %s and i.prazo_em < %s{filtro}",
                               [inicio, fim, *args]).fetchall():
                ev.append({"quando": _iso(r["prazo_em"]), "tipo": "Prazo oficial", "titulo": f"{r['itipo']} · {_rotulo(r)}", "detalhe": r["fonte_prazo"],
                           "pid": str(r["pid"]), "aba": "orgao"})
        for r in c.execute(f"select t.nome, t.tipo, t.vence_em, t.fonte, coalesce(u.nome, t.responsavel_nome) resp, p.id pid, cl.nome cliente, e.numero, "
                           f"coalesce(e.objeto_curto, e.objeto) objeto from tarefas t join participacoes p on p.id=t.participacao_id join editais e on e.id=p.edital_id "
                           f"join clientes cl on cl.id=p.cliente_id left join usuarios u on u.id=t.responsavel_id where {ATIVA} and t.excluido_em is null "
                           f"and t.concluida_em is null and t.cancelada_em is null and t.vence_em >= %s and t.vence_em < %s{filtro}", [inicio, fim, *args]).fetchall():
            if tipo in ("", r["tipo"]):
                ev.append({"quando": _iso(r["vence_em"]), "tipo": r["tipo"], "titulo": f"{r['nome']} · {_rotulo(r)}",
                           "detalhe": " · ".join(x for x in (r["resp"], r["fonte"]) if x), "pid": str(r["pid"]), "aba": "tarefas"})
    ev.sort(key=lambda x: x["quando"])
    return {"eventos": ev, "de": inicio.isoformat(), "ate": fim.isoformat()}


@router.get("/api/kanban")
def kanban(cliente: str = "", u=Depends(usuario_atual)):
    from .editais import SQL_PART, _part_json
    sql, args = SQL_PART + " and not p.arquivado", []
    try:
        if cliente:
            sql, args = sql + " and p.cliente_id=%s", [uuid.UUID(cliente)]
    except ValueError:
        pass
    with db.conn() as c:
        rows = c.execute(sql + " order by p.prioridade desc, e.sessao_em nulls last", args).fetchall()
    itens = [{**_part_json(r), "versao": r["versao"], "data_disputa": _iso(r["data_disputa"]), "data_resultado": _iso(r["data_resultado"])} for r in rows]
    return {"colunas": [{"situacao": s, "itens": [i for i in itens if i["situacao"] == s]} for s in SITUACOES], "situacoes": SITUACOES}


@router.post("/api/relatorios")
def registrar_relatorio(request: Request, body: dict = Body(...), u=Depends(usuario_atual)):
    """Registra a exportação (tipo, destinatário, campos, versão das informações). O PDF é gerado pelo navegador."""
    tipo = str(body.get("tipo") or "")[:80]
    if not tipo:
        return JSONResponse({"erro": "Tipo obrigatório."}, status_code=422)
    pid = body.get("participacao_id")
    inv = body.get("investimento_id")
    with db.conn() as c:
        ve = None
        if pid:
            r = c.execute("select e.versao_atual from participacoes p join editais e on e.id=p.edital_id where p.id=%s and p.excluido_em is null", (pid,)).fetchone()
            if not r:
                raise HTTPException(404, "Participação não encontrada.")
            ve = r["versao_atual"]
        rel = c.execute("insert into relatorios (participacao_id, investimento_id, tipo, destinatario, campos, versao_edital, gerado_por) "
                        "values (%s,%s,%s,%s,%s,%s,%s) returning id, gerado_em",
                        (pid, inv, tipo, str(body.get("destinatario") or "")[:200] or None, Jsonb(body.get("campos") or {}), ve, u["id"])).fetchone()
        if pid:
            db.historico(c, u["id"], "participacao", pid, "relatorio_gerado", depois={"tipo": tipo}, ip=ip_de(request))
    return {"ok": True, "id": str(rel["id"]), "gerado_em": rel["gerado_em"].isoformat(), "versao_edital": ve}
