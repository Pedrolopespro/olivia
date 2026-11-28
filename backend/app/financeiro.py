"""E5 · Financeiro interno da Olivia (só administrador). PRD §10.

Período principal = mês (AAAA-MM). Cada bloco usa a sua regra de data:
  mensalidades → competência · caixa → data efetiva · licitações → data da disputa · aportes → data do aporte (reversões pela data da reversão).
Mensalidade paga gera UMA entrada no caixa (movimentos_caixa.mensalidade_id é único); corrigir o pagamento atualiza essa entrada.
Aportes de investidores ficam fora do caixa da Olivia.
"""
import calendar, re, uuid
from datetime import date

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from fastapi.responses import JSONResponse

from . import db
from .auth import exige_admin, ip_de

router = APIRouter()
CATEGORIAS = ["Mensalidade", "Outras receitas", "Ferramentas", "Operação", "Pessoal", "Impostos", "Outros"]


def erro(m, s=422):
    return JSONResponse({"erro": m}, status_code=s)


def _data(v, obrig=True):
    if v in (None, ""):
        if obrig:
            raise HTTPException(422, "Informe a data.")
        return None
    try:
        return date.fromisoformat(str(v)[:10])
    except ValueError:
        raise HTTPException(422, "Data inválida.")


def _centavos(v):
    try:
        c = int(round(float(v) * 100))
    except (TypeError, ValueError):
        return None
    return c if 0 < c <= 10_000_000_000 else None


def _mes(m):
    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", m or ""):
        hoje = date.today()
        m = f"{hoje.year:04d}-{hoje.month:02d}"
    a, mm = int(m[:4]), int(m[5:])
    return m, date(a, mm, 1), date(a, mm, calendar.monthrange(a, mm)[1])


def situacao_cobranca(r, hoje=None):
    hoje = hoje or date.today()
    if r["cancelada_em"]:
        return "Cancelado"
    if r["pago_em"]:
        return "Pago"
    return "Vencido" if r["vencimento"] < hoje else "A vencer"


@router.get("/api/financeiro")
def painel(mes: str = "", investidor: str = "", u=Depends(exige_admin)):
    mes, ini, fim = _mes(mes)
    with db.conn() as c:
        cob = c.execute("select m.*, cl.nome cliente from mensalidades m join clientes cl on cl.id=m.cliente_id where m.competencia=%s "
                        "order by cl.nome", (mes,)).fetchall()
        mov = c.execute("select mv.*, cl.nome cliente, m.competencia from movimentos_caixa mv left join mensalidades m on m.id=mv.mensalidade_id "
                        "left join clientes cl on cl.id=m.cliente_id where mv.excluido_em is null and mv.data_efetiva between %s and %s "
                        "order by mv.data_efetiva, mv.criado_em", (ini, fim)).fetchall()
        # inadimplência: cobranças vencidas em aberto de qualquer competência até o fim do período
        atraso = c.execute("select m.*, cl.nome cliente from mensalidades m join clientes cl on cl.id=m.cliente_id where m.cancelada_em is null "
                           "and m.pago_em is null and m.vencimento < least(current_date, %s::date + 1) order by m.vencimento", (fim,)).fetchall()
        # licitações: participações com disputa registrada no período (inclui arquivadas/excluídas: a apuração é preservada)
        lic = c.execute("select p.situacao, count(*) n from participacoes p where p.data_disputa between %s and %s group by p.situacao", (ini, fim)).fetchall()
        filtro, args = "", [ini, fim, ini, fim]
        try:
            if investidor:
                filtro, args = " and x.investidor_id=%s", [ini, fim, ini, fim, uuid.UUID(investidor)]
        except ValueError:
            pass
        apor = c.execute(
            "select x.*, iv.nome investidor, cl.nome cliente, e.numero from investimentos x join investidores iv on iv.id=x.investidor_id "
            "join participacoes p on p.id=x.participacao_id join clientes cl on cl.id=p.cliente_id join editais e on e.id=p.edital_id "
            "where ((x.data_aporte between %s and %s) or (x.data_reversao between %s and %s))" + filtro + " order by coalesce(x.data_reversao, x.data_aporte)", args).fetchall()
        investidores = c.execute("select id, nome from investidores where excluido_em is null order by nome").fetchall()
    cobrancas = [{"id": str(r["id"]), "cliente_id": str(r["cliente_id"]), "cliente": r["cliente"], "competencia": r["competencia"],
                  "valor_centavos": int(r["valor_centavos"]), "vencimento": r["vencimento"].isoformat(), "pago_em": r["pago_em"].isoformat() if r["pago_em"] else None,
                  "situacao": situacao_cobranca(r), "motivo_cancelamento": r["motivo_cancelamento"], "versao": r["versao"]} for r in cob]
    movimentos = [{"id": str(r["id"]), "tipo": r["tipo"], "descricao": r["descricao"], "categoria": r["categoria"], "data": r["data_efetiva"].isoformat(),
                   "valor_centavos": int(r["valor_centavos"]), "mensalidade": bool(r["mensalidade_id"]),
                   "origem": f"Mensalidade {r['competencia']} · {r['cliente']}" if r["mensalidade_id"] else r["descricao"]} for r in mov]
    entradas = sum(m["valor_centavos"] for m in movimentos if m["tipo"] == "Entrada")
    saidas = sum(m["valor_centavos"] for m in movimentos if m["tipo"] == "Saída")
    sit = {r["situacao"]: r["n"] for r in lic}
    ganhas, perdidas, aguardando = sit.get("Ganho", 0), sit.get("Perdido", 0), sit.get("Disputado", 0)
    linhas_aportes = []
    for x in apor:
        rot = f"{x['numero']} · {x['cliente']}"
        if x["data_aporte"] and ini <= x["data_aporte"] <= fim and x["situacao"] in ("Aporte confirmado", "Revertido"):
            linhas_aportes.append({"data": x["data_aporte"].isoformat(), "investidor": x["investidor"], "rotulo": rot, "tipo": "Aporte", "valor_centavos": int(x["valor_centavos"])})
        if x["data_reversao"] and ini <= x["data_reversao"] <= fim:
            linhas_aportes.append({"data": x["data_reversao"].isoformat(), "investidor": x["investidor"], "rotulo": rot, "tipo": "Reversão",
                                   "valor_centavos": -int(x["valor_centavos"]), "motivo": x["motivo"]})
    linhas_aportes.sort(key=lambda r: r["data"])
    return {
        "mes": mes, "categorias": CATEGORIAS,
        "caixa": {"entradas": entradas, "saidas": saidas, "saldo": entradas - saidas, "movimentos": movimentos},
        "mensalidades": {"itens": cobrancas, "contagem": {s: sum(1 for x in cobrancas if x["situacao"] == s) for s in ("Pago", "Vencido", "A vencer", "Cancelado")}},
        "inadimplencia": {"cobrancas": len(atraso), "valor_centavos": sum(int(r["valor_centavos"]) for r in atraso),
                          "clientes": len({r["cliente_id"] for r in atraso}),
                          "itens": [{"cliente": r["cliente"], "competencia": r["competencia"], "vencimento": r["vencimento"].isoformat(),
                                     "valor_centavos": int(r["valor_centavos"])} for r in atraso]},
        "licitacoes": {"participadas": ganhas + perdidas + aguardando, "ganhas": ganhas, "perdidas": perdidas, "aguardando": aguardando},
        "aportes": {"linhas": linhas_aportes, "confirmado": sum(r["valor_centavos"] for r in linhas_aportes if r["tipo"] == "Aporte"),
                    "revertido": -sum(r["valor_centavos"] for r in linhas_aportes if r["tipo"] == "Reversão"),
                    "liquido": sum(r["valor_centavos"] for r in linhas_aportes)},
        "investidores": [{"id": str(i["id"]), "nome": i["nome"]} for i in investidores],
    }


# ---------------------------------------------------------------- mensalidades
@router.post("/api/mensalidades")
def criar_mensalidade(request: Request, body: dict = Body(...), u=Depends(exige_admin)):
    try:
        cid = uuid.UUID(str(body.get("cliente_id")))
    except ValueError:
        return erro("Selecione a empresa.")
    comp = str(body.get("competencia") or "")
    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", comp):
        return erro("Competência inválida (AAAA-MM).")
    valor = _centavos(body.get("valor"))
    if not valor:
        return erro("Informe um valor positivo.")
    venc = _data(body.get("vencimento"))
    with db.conn() as c:
        if not c.execute("select 1 from clientes where id=%s and excluido_em is null", (cid,)).fetchone():
            return erro("Empresa não encontrada.", 404)
        if c.execute("select 1 from mensalidades where cliente_id=%s and competencia=%s and cancelada_em is null", (cid, comp)).fetchone():
            return erro("Já existe cobrança para esta empresa e competência.", 409)
        r = c.execute("insert into mensalidades (cliente_id, competencia, valor_centavos, vencimento) values (%s,%s,%s,%s) returning id",
                      (cid, comp, valor, venc)).fetchone()
        db.historico(c, u["id"], "mensalidade", r["id"], "mensalidade_registrada", depois={"competencia": comp, "valor": valor}, ip=ip_de(request))
    return {"ok": True, "id": str(r["id"])}


@router.post("/api/mensalidades/{mid}/pagamento")
def registrar_pagamento(request: Request, mid: uuid.UUID, body: dict = Body(...), u=Depends(exige_admin)):
    """Registra ou corrige o recebimento. A entrada no caixa é única por cobrança: corrigir muda a mesma entrada (com trilha)."""
    pago = _data(body.get("pago_em"))
    if pago > date.today():
        return erro("Use a data efetiva do recebimento (não pode estar no futuro).")
    with db.conn() as c:
        m = c.execute("select m.*, cl.nome cliente from mensalidades m join clientes cl on cl.id=m.cliente_id where m.id=%s for update of m", (mid,)).fetchone()
        if not m:
            raise HTTPException(404, "Cobrança não encontrada.")
        if m["cancelada_em"]:
            return erro("Cobrança cancelada.", 409)
        if body.get("versao") is not None and int(body["versao"]) != m["versao"]:
            return erro("Outra pessoa alterou esta cobrança. Recarregue.", 409)
        c.execute("update mensalidades set pago_em=%s, versao=versao+1 where id=%s", (pago, mid))
        mov = c.execute("select id, data_efetiva from movimentos_caixa where mensalidade_id=%s", (mid,)).fetchone()
        desc = f"Mensalidade {m['competencia']} · {m['cliente']}"
        if mov:
            c.execute("update movimentos_caixa set data_efetiva=%s, valor_centavos=%s, descricao=%s, excluido_em=null, motivo_exclusao=null, versao=versao+1 where id=%s",
                      (pago, m["valor_centavos"], desc, mov["id"]))
            acao, antes = "recebimento_corrigido", {"data": mov["data_efetiva"].isoformat()}
        else:
            c.execute("insert into movimentos_caixa (tipo, descricao, categoria, data_efetiva, valor_centavos, mensalidade_id, criado_por) "
                      "values ('Entrada',%s,'Mensalidade',%s,%s,%s,%s) on conflict (mensalidade_id) do nothing", (desc, pago, m["valor_centavos"], mid, u["id"]))
            acao, antes = "recebimento_registrado", None
        db.historico(c, u["id"], "mensalidade", mid, acao, antes=antes, depois={"data": pago.isoformat()}, ip=ip_de(request))
    return {"ok": True}


@router.post("/api/mensalidades/{mid}/cancelar")
def cancelar(request: Request, mid: uuid.UUID, body: dict = Body(default={}), u=Depends(exige_admin)):
    with db.conn() as c:
        m = c.execute("select * from mensalidades where id=%s for update", (mid,)).fetchone()
        if not m:
            raise HTTPException(404, "Cobrança não encontrada.")
        if m["pago_em"]:
            return erro("Cobrança já paga: corrija o recebimento em vez de cancelar.", 409)
        if m["cancelada_em"]:
            return {"ok": True}
        c.execute("update mensalidades set cancelada_em=now(), motivo_cancelamento=%s, versao=versao+1 where id=%s",
                  (str(body.get("motivo") or "").strip()[:500] or None, mid))
        db.historico(c, u["id"], "mensalidade", mid, "cobranca_cancelada", depois={"motivo": body.get("motivo")}, ip=ip_de(request))
    return {"ok": True}


# ---------------------------------------------------------------- movimentos de caixa
@router.post("/api/caixa")
def criar_movimento(request: Request, body: dict = Body(...), u=Depends(exige_admin)):
    tipo = body.get("tipo")
    if tipo not in ("Entrada", "Saída"):
        return erro("Tipo inválido.")
    desc = str(body.get("descricao") or "").strip()[:300]
    if len(desc) < 2:
        return erro("Informe a descrição.")
    valor = _centavos(body.get("valor"))
    if not valor:
        return erro("Informe um valor positivo.")
    dt = _data(body.get("data"))
    if dt > date.today():
        return erro("Use a data efetiva (não pode estar no futuro).")
    cat = body.get("categoria") if body.get("categoria") in CATEGORIAS and body.get("categoria") != "Mensalidade" else "Outros"
    with db.conn() as c:
        # possível duplicado: mesmo tipo, valor, data e descrição → pede confirmação antes de alterar os totais
        if not body.get("confirmar_duplicado") and c.execute(
                "select 1 from movimentos_caixa where excluido_em is null and tipo=%s and valor_centavos=%s and data_efetiva=%s and lower(descricao)=lower(%s)",
                (tipo, valor, dt, desc)).fetchone():
            return JSONResponse({"erro": "Já existe um lançamento igual (tipo, valor, data e descrição). Confirme se é outro lançamento.", "duplicado": True}, status_code=409)
        r = c.execute("insert into movimentos_caixa (tipo, descricao, categoria, data_efetiva, valor_centavos, criado_por) values (%s,%s,%s,%s,%s,%s) returning id",
                      (tipo, desc, cat, dt, valor, u["id"])).fetchone()
        db.historico(c, u["id"], "caixa", r["id"], "movimento_registrado", depois={"tipo": tipo, "valor": valor, "data": dt.isoformat()}, ip=ip_de(request))
    return {"ok": True, "id": str(r["id"])}


@router.delete("/api/caixa/{mid}")
def excluir_movimento(request: Request, mid: uuid.UUID, body: dict = Body(default={}), u=Depends(exige_admin)):
    motivo = str(body.get("motivo") or "").strip()[:500]
    if not motivo:
        return erro("Informe o motivo da exclusão do lançamento.")
    with db.conn() as c:
        m = c.execute("select * from movimentos_caixa where id=%s and excluido_em is null for update", (mid,)).fetchone()
        if not m:
            raise HTTPException(404, "Lançamento não encontrado.")
        if m["mensalidade_id"]:
            return erro("Entrada de mensalidade: corrija pelo pagamento da cobrança.", 409)
        c.execute("update movimentos_caixa set excluido_em=now(), motivo_exclusao=%s where id=%s", (motivo, mid))
        db.historico(c, u["id"], "caixa", mid, "movimento_excluido", antes={"valor": int(m["valor_centavos"]), "descricao": m["descricao"]},
                     depois={"motivo": motivo}, ip=ip_de(request))
    return {"ok": True}
