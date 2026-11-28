"""E1 · Clientes (empresas atendidas) e documentos reutilizáveis."""
import re, uuid

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from fastapi.responses import JSONResponse

from . import db
from .auth import ip_de, usuario_atual

router = APIRouter()
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
DRIVE_RE = re.compile(r"^https://(drive|docs)\.google\.com/", re.I)


def cnpj_valido(d):
    if len(d) != 14 or len(set(d)) == 1:
        return False
    def dv(base, pesos):
        r = sum(int(x) * p for x, p in zip(base, pesos)) % 11
        return "0" if r < 2 else str(11 - r)
    p1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    d1 = dv(d[:12], p1)
    return d[12:] == d1 + dv(d[:12] + d1, [6] + p1)


def _dados(body):
    nome = str(body.get("nome") or "").strip()[:160]
    if len(nome) < 2:
        return None, ("Informe o nome da empresa.", "nome")
    cnpj = re.sub(r"\D", "", str(body.get("cnpj") or ""))
    if cnpj and not cnpj_valido(cnpj):
        return None, ("CNPJ inválido.", "cnpj")
    email = str(body.get("email") or "").strip().lower()[:200]
    if email and not EMAIL_RE.match(email):
        return None, ("E-mail inválido.", "email")
    resp = body.get("responsavel_id") or None
    if resp:
        try:
            resp = str(uuid.UUID(str(resp)))
        except ValueError:
            return None, ("Responsável inválido.", "responsavel_id")
    from .imagens import url_valida
    logo, ok = url_valida(body.get("logo_url"))
    if not ok:
        return None, ("Imagem inválida.", "logo_url")
    return {"logo_url": logo, "nome": nome, "razao_social": str(body.get("razao_social") or "").strip()[:200] or None, "cnpj": cnpj or None,
            "contato": str(body.get("contato") or "").strip()[:120] or None, "email": email or None,
            "telefone": str(body.get("telefone") or "").strip()[:40] or None, "obs": str(body.get("obs") or "").strip()[:2000] or None,
            "responsavel_id": resp}, None


def _cli_json(r):
    return {"id": str(r["id"]), "nome": r["nome"], "razao_social": r["razao_social"], "cnpj": r["cnpj"], "contato": r["contato"],
            "email": r["email"], "telefone": r["telefone"], "obs": r["obs"], "responsavel_id": str(r["responsavel_id"]) if r["responsavel_id"] else None,
            "responsavel": r.get("responsavel"), "logo_url": r.get("logo_url"), "arquivado": r["arquivado"], "versao": r["versao"],
            "editais_ativos": r.get("editais_ativos", 0), "documentos": r.get("documentos", 0)}


SQL_CLI = ("select c.*, u.nome responsavel, "
           "(select count(*) from participacoes p join editais e on e.id=p.edital_id where p.cliente_id=c.id and p.excluido_em is null "
           " and not p.arquivado and e.excluido_em is null) editais_ativos, "
           "(select count(*) from documentos_cliente d where d.cliente_id=c.id and d.excluido_em is null and d.substituido_por is null) documentos "
           "from clientes c left join usuarios u on u.id=c.responsavel_id where c.excluido_em is null")


@router.get("/api/clientes")
def listar(q: str = "", arquivados: bool = False, u=Depends(usuario_atual)):
    with db.conn() as c:
        rows = c.execute(SQL_CLI + " and c.arquivado=%s order by lower(c.nome)", (arquivados,)).fetchall()
    itens = [_cli_json(r) for r in rows]
    if q:
        from .editais import _bate
        itens = [i for i in itens if _bate(q, f"{i['nome']} {i['razao_social'] or ''} {i['contato'] or ''} {i['cnpj'] or ''}")]
    return {"itens": itens, "total": len(itens)}


@router.get("/api/clientes/{cid}")
def detalhe(cid: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        r = c.execute(SQL_CLI + " and c.id=%s", (cid,)).fetchone()
        if not r:
            raise HTTPException(404, "Cliente não encontrado ou excluído.")
        docs = c.execute("select * from documentos_cliente where cliente_id=%s and excluido_em is null and substituido_por is null "
                         "order by lower(nome)", (cid,)).fetchall()
    out = _cli_json(r)
    out["lista_documentos"] = [{"id": str(d["id"]), "nome": d["nome"], "url": d["url"], "referencia": d["referencia"],
                                "validade": d["validade"].isoformat() if d["validade"] else None} for d in docs]
    return out


@router.post("/api/clientes")
def criar(request: Request, body: dict = Body(...), u=Depends(usuario_atual)):
    d, erro = _dados(body)
    if erro:
        return JSONResponse({"erro": erro[0], "campo": erro[1]}, status_code=422)
    with db.conn() as c:
        if c.execute("select 1 from clientes where lower(nome)=lower(%s) and excluido_em is null", (d["nome"],)).fetchone():
            return JSONResponse({"erro": "Já existe uma empresa com este nome.", "campo": "nome"}, status_code=409)
        if d["cnpj"] and c.execute("select 1 from clientes where cnpj=%s and excluido_em is null", (d["cnpj"],)).fetchone():
            return JSONResponse({"erro": "Já existe uma empresa com este CNPJ.", "campo": "cnpj"}, status_code=409)
        r = c.execute("insert into clientes (logo_url, nome, razao_social, cnpj, contato, email, telefone, obs, responsavel_id) "
                      "values (%(logo_url)s,%(nome)s,%(razao_social)s,%(cnpj)s,%(contato)s,%(email)s,%(telefone)s,%(obs)s,%(responsavel_id)s) returning id", d).fetchone()
        db.historico(c, u["id"], "cliente", r["id"], "cliente_criado", depois=d, ip=ip_de(request))
    return {"ok": True, "id": str(r["id"])}


@router.put("/api/clientes/{cid}")
def editar(request: Request, cid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    d, erro = _dados(body)
    if erro:
        return JSONResponse({"erro": erro[0], "campo": erro[1]}, status_code=422)
    with db.conn() as c:
        atual = c.execute("select * from clientes where id=%s and excluido_em is null for update", (cid,)).fetchone()
        if not atual:
            raise HTTPException(404, "Cliente não encontrado.")
        if body.get("versao") is not None and int(body["versao"]) != atual["versao"]:
            return JSONResponse({"erro": "Outra pessoa alterou este cadastro enquanto você editava. Recarregue para ver a versão atual.",
                                 "conflito": True}, status_code=409)
        if c.execute("select 1 from clientes where lower(nome)=lower(%s) and id<>%s and excluido_em is null", (d["nome"], cid)).fetchone():
            return JSONResponse({"erro": "Já existe uma empresa com este nome.", "campo": "nome"}, status_code=409)
        if d["cnpj"] and c.execute("select 1 from clientes where cnpj=%s and id<>%s and excluido_em is null", (d["cnpj"], cid)).fetchone():
            return JSONResponse({"erro": "Já existe uma empresa com este CNPJ.", "campo": "cnpj"}, status_code=409)
        if "logo_url" not in body:
            d["logo_url"] = atual["logo_url"]
        c.execute("update clientes set nome=%(nome)s, razao_social=%(razao_social)s, cnpj=%(cnpj)s, contato=%(contato)s, email=%(email)s, "
                  "telefone=%(telefone)s, obs=%(obs)s, responsavel_id=%(responsavel_id)s, logo_url=%(logo_url)s, versao=versao+1 where id=%(id)s", {**d, "id": cid})
        db.historico(c, u["id"], "cliente", cid, "cliente_editado", antes={k: atual[k] for k in d if k != "responsavel_id"},
                     depois={k: v for k, v in d.items() if k != "responsavel_id"}, ip=ip_de(request))
    return {"ok": True}


def _simples(cid, u, request, sql, acao):
    with db.conn() as c:
        if not c.execute("select 1 from clientes where id=%s and excluido_em is null", (cid,)).fetchone():
            raise HTTPException(404, "Cliente não encontrado.")
        c.execute(sql, (cid,))
        db.historico(c, u["id"], "cliente", cid, acao, ip=ip_de(request))
    return {"ok": True}


@router.post("/api/clientes/{cid}/arquivar")
def arquivar(request: Request, cid: uuid.UUID, u=Depends(usuario_atual)):
    return _simples(cid, u, request, "update clientes set arquivado=true, versao=versao+1 where id=%s", "cliente_arquivado")


@router.post("/api/clientes/{cid}/restaurar")
def restaurar(request: Request, cid: uuid.UUID, u=Depends(usuario_atual)):
    return _simples(cid, u, request, "update clientes set arquivado=false, versao=versao+1 where id=%s", "cliente_restaurado")


@router.delete("/api/clientes/{cid}")
def excluir(request: Request, cid: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        n = c.execute("select count(*) n from participacoes where cliente_id=%s and excluido_em is null", (cid,)).fetchone()["n"]
    if n:
        return JSONResponse({"erro": f"A empresa tem {n} participação(ões) ativa(s). Arquive a empresa ou resolva as participações antes de excluir.",
                             "participacoes": n}, status_code=409)
    return _simples(cid, u, request, "update clientes set excluido_em=now() where id=%s", "cliente_excluido")


# ---------- documentos reutilizáveis ----------
def _doc_dados(body):
    nome = str(body.get("nome") or "").strip()[:200]
    url = str(body.get("url") or "").strip()[:1000]
    if len(nome) < 2:
        return None, "Informe o nome do documento."
    if not DRIVE_RE.match(url):
        return None, "Informe um link HTTPS do Google Drive."
    val = body.get("validade") or None
    if val and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(val)):
        return None, "Validade inválida."
    return {"nome": nome, "url": url, "referencia": str(body.get("referencia") or "").strip()[:200] or None, "validade": val}, None


@router.post("/api/clientes/{cid}/documentos")
def criar_doc(request: Request, cid: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    d, erro = _doc_dados(body)
    if erro:
        return JSONResponse({"erro": erro}, status_code=422)
    with db.conn() as c:
        if not c.execute("select 1 from clientes where id=%s and excluido_em is null", (cid,)).fetchone():
            raise HTTPException(404, "Cliente não encontrado.")
        r = c.execute("insert into documentos_cliente (cliente_id, nome, url, referencia, validade) values (%s,%s,%s,%s,%s) returning id",
                      (cid, d["nome"], d["url"], d["referencia"], d["validade"])).fetchone()
        db.historico(c, u["id"], "cliente", cid, "documento_adicionado", depois=d, ip=ip_de(request))
    return {"ok": True, "id": str(r["id"])}


@router.put("/api/documentos/{did}")
def editar_doc(request: Request, did: uuid.UUID, body: dict = Body(...), u=Depends(usuario_atual)):
    """Trocar o arquivo cria uma nova versão do documento: exigências já validadas continuam apontando para o arquivo conferido."""
    d, erro = _doc_dados(body)
    if erro:
        return JSONResponse({"erro": erro}, status_code=422)
    with db.conn() as c:
        a = c.execute("select * from documentos_cliente where id=%s and excluido_em is null and substituido_por is null for update", (did,)).fetchone()
        if not a:
            raise HTTPException(404, "Documento não encontrado.")
        if a["url"] != d["url"]:
            n = c.execute("insert into documentos_cliente (cliente_id, nome, url, referencia, validade) values (%s,%s,%s,%s,%s) returning id",
                          (a["cliente_id"], d["nome"], d["url"], d["referencia"], d["validade"])).fetchone()
            c.execute("update documentos_cliente set substituido_por=%s where id=%s", (n["id"], did))
            novo_id = n["id"]
        else:
            c.execute("update documentos_cliente set nome=%s, referencia=%s, validade=%s where id=%s", (d["nome"], d["referencia"], d["validade"], did))
            novo_id = did
        db.historico(c, u["id"], "cliente", a["cliente_id"], "documento_editado", antes={"nome": a["nome"], "url": a["url"]}, depois=d, ip=ip_de(request))
    return {"ok": True, "id": str(novo_id)}


@router.delete("/api/documentos/{did}")
def excluir_doc(request: Request, did: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        a = c.execute("select * from documentos_cliente where id=%s and excluido_em is null", (did,)).fetchone()
        if not a:
            raise HTTPException(404, "Documento não encontrado.")
        c.execute("update documentos_cliente set excluido_em=now() where id=%s", (did,))
        db.historico(c, u["id"], "cliente", a["cliente_id"], "documento_excluido", antes={"nome": a["nome"]}, ip=ip_de(request))
    return {"ok": True}


@router.get("/api/usuarios/lista")
def usuarios_ativos(u=Depends(usuario_atual)):
    """Lista curta para escolher responsável (todos os perfis enxergam nomes da equipe)."""
    with db.conn() as c:
        rows = c.execute("select id, nome from usuarios where ativo order by nome").fetchall()
    return {"usuarios": [{"id": str(r["id"]), "nome": r["nome"]} for r in rows]}
