"""E4 · Carteira de investidores e vínculos (investimento = par único investidor + participação, PRD §9).

Situações: Em avaliação (valor proposto) · Aporte confirmado (data efetiva) · Encerrado (avaliação encerrada com motivo) ·
Revertido (reversão de aporte confirmado, com data e motivo; o lançamento original fica no histórico).
Um vínculo encerrado ou revertido pode ser reaberto no mesmo registro. Aportes de terceiros ficam fora do caixa da Olivia.
"""
import re, uuid
from datetime import date

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from fastapi.responses import JSONResponse

from . import db
from .auth import ip_de, usuario_atual

router = APIRouter()
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
DRIVE_RE = re.compile(r"^https://(drive|docs)\.google\.com/", re.I)
ATIVOS = ("Em avaliação", "Aporte confirmado")


def erro(m, s=422, **kw):
    return JSONResponse({"erro": m, **kw}, status_code=s)


def _data(v):
    if v in (None, ""):
        return None
    try:
        return date.fromisoformat(str(v)[:10])
    except ValueError:
        raise HTTPException(422, "Data inválida.")


def _centavos(v):
    try:
        c = int(round(float(str(v).replace(".", "").replace(",", ".")) * 100)) if isinstance(v, str) and "," in v else int(round(float(v) * 100))
    except (TypeError, ValueError):
        return None
    return c if 0 < c <= 100_000_000_000 else None


def _hist(c, u, inv_id, acao, request, **kw):
    db.historico(c, u["id"], "investimento", inv_id, acao, depois=kw or None, ip=ip_de(request))


# ---------------------------------------------------------------- investidores
def _inv_dados(body):
    tipo = body.get("tipo")
    if tipo not in ("Pessoa física", "Pessoa jurídica"):
        return None, "Escolha pessoa física ou jurídica."
    nome = str(body.get("nome") or "").strip()[:200]
    if len(nome) < 2:
        return None, "Informe o nome ou a razão social."
    email = str(body.get("email") or "").strip().lower()[:200]
    if email and not EMAIL_RE.match(email):
        return None, "E-mail inválido."
    doc = re.sub(r"\D", "", str(body.get("documento") or "")) or None
    if doc and len(doc) not in (11, 14):
        return None, "CPF ou CNPJ inválido."
    from .imagens import url_valida
    foto, ok = url_valida(body.get("foto_url"))
    if not ok:
        return None, "Imagem inválida."
    return {"foto_url": foto, "tipo": tipo, "nome": nome, "email": email or None, "documento": doc, "telefone": str(body.get("telefone") or "").strip()[:40] or None,
            "obs": str(body.get("obs") or "").strip()[:2000] or None}, None


SQL_INV = ("select iv.*, "
           "coalesce((select sum(valor_centavos) from investimentos x join participacoes p on p.id=x.participacao_id where x.investidor_id=iv.id "
           "and x.situacao='Aporte confirmado'), 0) total_confirmado, "
           "(select count(*) from investimentos x where x.investidor_id=iv.id and x.situacao='Aporte confirmado') projetos_investidos, "
           "(select count(*) from investimentos x where x.investidor_id=iv.id and x.situacao='Em avaliação') em_avaliacao "
           "from investidores iv where iv.excluido_em is null")


def _iv_json(r):
    return {"id": str(r["id"]), "foto_url": r.get("foto_url"), "tipo": r["tipo"], "nome": r["nome"], "documento": r["documento"], "email": r["email"], "telefone": r["telefone"],
            "obs": r["obs"], "arquivado": r["arquivado"], "versao": r["versao"], "total_confirmado": int(r["total_confirmado"]),
            "projetos_investidos": r["projetos_investidos"], "em_avaliacao": r["em_avaliacao"]}


@router.get("/api/investidores")
def listar(q: str = "", arquivados: bool = False, u=Depends(usuario_atual)):
    with db.conn() as c:
        rows = c.execute(SQL_INV + " and iv.arquivado=%s order by lower(iv.nome)", (arquivados,)).fetchall()
    itens = [_iv_json(r) for r in rows]
    if q:
        from .editais import _bate
        itens = [i for i in itens if _bate(q, f"{i['nome']} {i['tipo']} {i['email'] or ''} {i['documento'] or ''}")]
    return {"itens": itens, "total": len(itens)}


@router.post("/api/investidores")
def criar(request: Request, body: dict = Body(...), u=Depends(usuario_atual)):
    d, e = _inv_dados(body)
    if e:
        return erro(e)
    with db.conn() as c:
        if d["documento"] and c.execute("select 1 from investidores where documento=%s and excluido_em is null", (d["documento"],)).fetchone():
            return erro("Já existe um investidor com este CPF/CNPJ.", 409)
        r = c.execute("insert into investidores (foto_url, tipo, nome, documento, email, telefone, obs) values (%(foto_url)s,%(tipo)s,%(nome)s,%(documento)s,%(email)s,%(telefone)s,%(obs)s) "
                      "returning id", d).fetchone()
        db.historico(c, u["id"], "investidor", r["id"], "investidor_criado", depois={"nome": d["nome"]}, ip=ip_de(request))
    return {"ok": True, "id": str(r["id"])}


@router.put("/api/investidores/{iid}")
def editar(request: Request, iid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    d, e = _inv_dados(body)
    if e:
        return erro(e)
    with db.conn() as c:
        a = c.execute("select * from investidores where id=%s and excluido_em is null for update", (iid,)).fetchone()
        if not a:
            raise HTTPException(404, "Investidor não encontrado.")
        if body.get("versao") is not None and int(body["versao"]) != a["versao"]:
            return erro("Outra pessoa alterou este cadastro. Recarregue para ver a versão atual.", 409, conflito=True)
        if d["documento"] and c.execute("select 1 from investidores where documento=%s and id<>%s and excluido_em is null", (d["documento"], iid)).fetchone():
            return erro("Já existe um investidor com este CPF/CNPJ.", 409)
        if "foto_url" not in body:
            d["foto_url"] = a["foto_url"]
        c.execute("update investidores set tipo=%(tipo)s, nome=%(nome)s, documento=%(documento)s, email=%(email)s, telefone=%(telefone)s, obs=%(obs)s, foto_url=%(foto_url)s, "
                  "versao=versao+1 where id=%(id)s", {**d, "id": iid})
        db.historico(c, u["id"], "investidor", iid, "investidor_editado", antes={"nome": a["nome"]}, depois={"nome": d["nome"]}, ip=ip_de(request))
    return {"ok": True}


@router.post("/api/investidores/{iid}/{acao}")
def arquivar_restaurar(request: Request, iid: uuid.UUID, acao: str, u=Depends(usuario_atual)):
    if acao not in ("arquivar", "restaurar"):
        raise HTTPException(404)
    with db.conn() as c:
        if not c.execute("select 1 from investidores where id=%s and excluido_em is null", (iid,)).fetchone():
            raise HTTPException(404, "Investidor não encontrado.")
        c.execute("update investidores set arquivado=%s, versao=versao+1 where id=%s", (acao == "arquivar", iid))
        db.historico(c, u["id"], "investidor", iid, "investidor_" + ("arquivado" if acao == "arquivar" else "restaurado"), ip=ip_de(request))
    return {"ok": True}


@router.delete("/api/investidores/{iid}")
def excluir(request: Request, iid: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        if c.execute("select 1 from investimentos where investidor_id=%s and data_aporte is not null", (iid,)).fetchone():
            return erro("Este perfil tem histórico de aporte. Use Arquivar para retirá-lo da carteira ativa.", 409)
        abertos = c.execute("select id from investimentos where investidor_id=%s and situacao='Em avaliação'", (iid,)).fetchall()
        for x in abertos:
            c.execute("update investimentos set situacao='Encerrado', motivo='Investidor excluído', versao=versao+1 where id=%s", (x["id"],))
            db.historico(c, u["id"], "investimento", x["id"], "avaliacao_encerrada", depois={"motivo": "Investidor excluído"}, ip=ip_de(request))
        c.execute("update investidores set excluido_em=now() where id=%s", (iid,))
        db.historico(c, u["id"], "investidor", iid, "investidor_excluido", depois={"vinculos_encerrados": len(abertos)}, ip=ip_de(request))
    return {"ok": True, "vinculos_encerrados": len(abertos)}


# ---------------------------------------------------------------- vínculos (investimentos)
SQL_VINC = ("select x.*, iv.nome investidor, iv.arquivado inv_arquivado, cl.nome cliente, e.numero, coalesce(e.objeto_curto, e.objeto) objeto, "
            "p.arquivado part_arquivada, p.excluido_em part_excluida, p.situacao part_situacao "
            "from investimentos x join investidores iv on iv.id=x.investidor_id join participacoes p on p.id=x.participacao_id "
            "join editais e on e.id=p.edital_id join clientes cl on cl.id=p.cliente_id where iv.excluido_em is null")


def _vinc_json(r):
    return {"id": str(r["id"]), "investidor_id": str(r["investidor_id"]), "investidor": r["investidor"], "participacao_id": str(r["participacao_id"]),
            "rotulo": f"{r['numero']} · {r['cliente']} · {r['objeto']}", "cliente": r["cliente"], "numero": r["numero"], "objeto": r["objeto"],
            "valor_centavos": int(r["valor_centavos"]), "situacao": r["situacao"], "data_aporte": r["data_aporte"].isoformat() if r["data_aporte"] else None,
            "data_reversao": r["data_reversao"].isoformat() if r["data_reversao"] else None, "motivo": r["motivo"], "material": r["material"],
            "material_url": r["material_url"], "proximo_retorno": r["proximo_retorno"].isoformat() if r["proximo_retorno"] else None,
            "apresentado_em": r["apresentado_em"].isoformat() if r["apresentado_em"] else None, "versao": r["versao"],
            "inv_arquivado": r["inv_arquivado"], "part_inativa": bool(r["part_arquivada"] or r["part_excluida"]), "part_situacao": r["part_situacao"]}


@router.get("/api/investidores/{iid}")
def perfil(iid: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        r = c.execute(SQL_INV + " and iv.id=%s", (iid,)).fetchone()
        if not r:
            raise HTTPException(404, "Investidor não encontrado ou excluído.")
        vinc = c.execute(SQL_VINC + " and x.investidor_id=%s order by x.criado_em desc", (iid,)).fetchall()
    return {**_iv_json(r), "vinculos": [_vinc_json(v) for v in vinc]}


@router.get("/api/participacoes/{pid}/investimentos")
def da_participacao(pid: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        vinc = c.execute(SQL_VINC + " and x.participacao_id=%s order by x.criado_em", (pid,)).fetchall()
    v = [_vinc_json(x) for x in vinc]
    return {"vinculos": v, "total_confirmado": sum(x["valor_centavos"] for x in v if x["situacao"] == "Aporte confirmado")}


@router.get("/api/investimentos/{xid}")
def projeto(xid: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        r = c.execute(SQL_VINC + " and x.id=%s", (xid,)).fetchone()
        if not r:
            raise HTTPException(404, "Projeto não encontrado.")
        hist = c.execute("select h.acao, h.em, h.depois, u.nome from historico h left join usuarios u on u.id=h.usuario_id "
                         "where entidade='investimento' and entidade_id=%s order by em desc", (str(xid),)).fetchall()
    return {**_vinc_json(r), "historico": [{"acao": h["acao"], "em": h["em"].isoformat(), "por": h["nome"] or "sistema", "depois": h["depois"]} for h in hist]}


def _valida_situacao(sit, data_aporte):
    if sit not in ATIVOS:
        return "Situação inválida: use Em avaliação ou Aporte confirmado."
    if sit == "Aporte confirmado" and not data_aporte:
        return "Informe a data efetiva do aporte."
    if data_aporte and data_aporte > date.today():
        return "A data do aporte confirmado não pode estar no futuro."
    return None


@router.post("/api/investimentos")
def vincular(request: Request, body: dict = Body(...), u=Depends(usuario_atual)):
    try:
        iid, pid = uuid.UUID(str(body.get("investidor_id"))), uuid.UUID(str(body.get("participacao_id")))
    except ValueError:
        return erro("Selecione o investidor e a participação.")
    valor = _centavos(body.get("valor"))
    if not valor:
        return erro("Informe um valor positivo em reais.")
    sit, data_ap = body.get("situacao") or "Em avaliação", _data(body.get("data_aporte"))
    if (e := _valida_situacao(sit, data_ap)):
        return erro(e)
    with db.conn() as c:
        iv = c.execute("select arquivado from investidores where id=%s and excluido_em is null", (iid,)).fetchone()
        if not iv or iv["arquivado"]:
            return erro("Investidor não encontrado ou arquivado. Restaure o perfil para vincular projetos.", 409)
        p = c.execute("select arquivado from participacoes where id=%s and excluido_em is null", (pid,)).fetchone()
        if not p or p["arquivado"]:
            return erro("Participação não encontrada ou arquivada. Restaure a participação para vincular.", 409)
        ja = c.execute("select id, situacao from investimentos where investidor_id=%s and participacao_id=%s for update", (iid, pid)).fetchone()
        if ja and ja["situacao"] in ATIVOS:
            return erro("Já existe um vínculo ativo entre este investidor e este edital. Abra o projeto para editar.", 409, investimento_id=str(ja["id"]))
        if ja:  # reabertura do registro encerrado/revertido (o histórico continua no mesmo vínculo)
            c.execute("update investimentos set valor_centavos=%s, situacao=%s, data_aporte=%s, data_reversao=null, motivo=null, versao=versao+1 where id=%s",
                      (valor, sit, data_ap if sit == "Aporte confirmado" else None, ja["id"]))
            _hist(c, u, ja["id"], "vinculo_reaberto", request, valor=valor, situacao=sit)
            return {"ok": True, "id": str(ja["id"]), "reaberto": True}
        r = c.execute("insert into investimentos (investidor_id, participacao_id, valor_centavos, situacao, data_aporte) values (%s,%s,%s,%s,%s) returning id",
                      (iid, pid, valor, sit, data_ap if sit == "Aporte confirmado" else None)).fetchone()
        _hist(c, u, r["id"], "vinculo_criado", request, valor=valor, situacao=sit)
        db.historico(c, u["id"], "participacao", pid, "investidor_vinculado", depois={"investimento": str(r["id"])}, ip=ip_de(request))
    return {"ok": True, "id": str(r["id"])}


def _vinc(c, xid):
    x = c.execute("select x.*, iv.arquivado inv_arq, p.arquivado part_arq, p.excluido_em part_exc from investimentos x join investidores iv on iv.id=x.investidor_id "
                  "join participacoes p on p.id=x.participacao_id where x.id=%s and iv.excluido_em is null for update of x", (xid,)).fetchone()
    if not x:
        raise HTTPException(404, "Projeto não encontrado.")
    return x


@router.put("/api/investimentos/{xid}")
def editar_vinculo(request: Request, xid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    valor = _centavos(body.get("valor"))
    if not valor:
        return erro("Informe um valor positivo em reais.")
    sit, data_ap = body.get("situacao"), _data(body.get("data_aporte"))
    if (e := _valida_situacao(sit, data_ap)):
        return erro(e)
    with db.conn() as c:
        x = _vinc(c, xid)
        if body.get("versao") is not None and int(body["versao"]) != x["versao"]:
            return erro("Outra pessoa alterou este vínculo. Recarregue para ver a versão atual.", 409, conflito=True)
        if x["situacao"] not in ATIVOS:
            return erro("Vínculo encerrado ou revertido: use Vincular de novo para reabrir o registro.", 409)
        if x["inv_arq"] or x["part_arq"] or x["part_exc"]:
            return erro("Restaure o investidor e a participação para editar o vínculo.", 409)
        if x["situacao"] == "Aporte confirmado" and sit != "Aporte confirmado":
            return erro("Use Desvincular para registrar a reversão do aporte confirmado.")
        c.execute("update investimentos set valor_centavos=%s, situacao=%s, data_aporte=%s, versao=versao+1 where id=%s",
                  (valor, sit, data_ap if sit == "Aporte confirmado" else None, xid))
        _hist(c, u, xid, "vinculo_atualizado", request, antes_valor=int(x["valor_centavos"]), valor=valor, antes_situacao=x["situacao"], situacao=sit)
    return {"ok": True}


@router.post("/api/investimentos/{xid}/desvincular")
def desvincular(request: Request, xid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    motivo = str(body.get("motivo") or "").strip()[:1000]
    if not motivo:
        return erro("Informe o motivo.")
    with db.conn() as c:
        x = _vinc(c, xid)
        if x["situacao"] == "Em avaliação":
            c.execute("update investimentos set situacao='Encerrado', motivo=%s, versao=versao+1 where id=%s", (motivo, xid))
            _hist(c, u, xid, "avaliacao_encerrada", request, motivo=motivo)
        elif x["situacao"] == "Aporte confirmado":
            rev = _data(body.get("data_reversao"))
            if not rev:
                return erro("Informe a data da reversão.")
            if rev < x["data_aporte"]:
                return erro("A reversão deve ocorrer a partir da data do aporte.")
            c.execute("update investimentos set situacao='Revertido', data_reversao=%s, motivo=%s, versao=versao+1 where id=%s", (rev, motivo, xid))
            _hist(c, u, xid, "aporte_revertido", request, data=rev.isoformat(), motivo=motivo, valor=int(x["valor_centavos"]))
        else:
            return erro("Este vínculo já está encerrado.", 409)
    return {"ok": True}


@router.put("/api/investimentos/{xid}/material")
def material(request: Request, xid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    url = str(body.get("material_url") or "").strip()[:1000] or None
    if url and not DRIVE_RE.match(url):
        return erro("Informe um link HTTPS do Google Drive.")
    with db.conn() as c:
        _vinc(c, xid)
        c.execute("update investimentos set material=%s, material_url=%s, proximo_retorno=%s, apresentado_em=coalesce(%s, apresentado_em), versao=versao+1 where id=%s",
                  (str(body.get("material") or "")[:20000] or None, url, _data(body.get("proximo_retorno")), _data(body.get("apresentado_em")), xid))
        _hist(c, u, xid, "apresentacao_registrada" if body.get("apresentado_em") else "material_atualizado", request,
              proximo_retorno=body.get("proximo_retorno") or None)
    return {"ok": True}
