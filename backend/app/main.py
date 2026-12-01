"""OLIVIA · servidor (FastAPI). API em /api/*; a interface (React + Astryx, já compilada) é servida como arquivos estáticos."""
import os, re, uuid
from contextlib import asynccontextmanager

from fastapi import Body, Depends, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse

from . import acompanhamento, assistente, auth, documentos, imagens, resumo, interno, clientes, db, editais, ficha, financeiro, investidores
from .auth import exige_admin, ip_de, usuario_atual

STATIC = os.environ.get("STATIC_DIR", "/app/static")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


@asynccontextmanager
async def lifespan(app):
    db.aplicar_schema()
    yield


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.include_router(editais.router)   # E1: recebidos, conferência, aprovar e vincular, participações
app.include_router(clientes.router)  # E1: clientes e documentos reutilizáveis
app.include_router(ficha.router)     # E2: ficha da participação
app.include_router(acompanhamento.router)  # E3: visão geral, agenda, kanban, relatórios
app.include_router(investidores.router)    # E4: investidores e aportes
app.include_router(financeiro.router)      # E5: financeiro (só administrador)
app.include_router(assistente.router)      # E6: Pergunte à Olivia (só consulta)
app.include_router(resumo.router)          # resumo para o cliente (página + PDF)
app.include_router(documentos.router)      # documentos para o órgão no Google Docs
app.include_router(imagens.router)         # F2: imagens (logos, fotos, capas)
app.include_router(interno.router)         # E7: rotas só para o n8n (token + nunca pelo Caddy)

CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
       "font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; "
       "base-uri 'self'; form-action 'self'; frame-ancestors 'none'; frame-src 'self' https://docs.google.com")


@app.middleware("http")
async def seguranca(request: Request, call_next):
    """Mesma origem para POST/PUT/PATCH/DELETE e cabeçalho que formulário de outro site não envia (CSRF)."""
    if request.method not in ("GET", "HEAD", "OPTIONS") and request.url.path.startswith("/api/"):
        from urllib.parse import urlparse
        o = request.headers.get("origin")
        if o and urlparse(o).netloc != request.headers.get("host", ""):
            return JSONResponse({"erro": "Origem não permitida."}, status_code=403)
        if request.headers.get("x-requested-with") != "fetch":
            return JSONResponse({"erro": "Requisição inválida."}, status_code=403)
    resp = await call_next(request)
    resp.headers.setdefault("Content-Security-Policy", CSP)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("Referrer-Policy", "same-origin")
    resp.headers.setdefault("X-Frame-Options", "DENY")
    resp.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if request.url.path.startswith("/api/"):
        resp.headers.setdefault("Cache-Control", "no-store")
    return resp


@app.exception_handler(HTTPException)
async def erro_http(request: Request, exc: HTTPException):
    return JSONResponse({"erro": exc.detail}, status_code=exc.status_code)


@app.get("/healthz")
def healthz():
    return {"ok": True}


# ---------- sessão ----------
@app.post("/api/login")
def login(request: Request, body: dict = Body(...)):
    tok, erro = auth.entrar(body.get("email"), body.get("senha"), ip_de(request))
    if erro:
        return JSONResponse({"erro": erro}, status_code=401)
    resp = JSONResponse({"ok": True})
    auth.cookie(resp, tok)
    return resp


@app.post("/api/logout")
def logout(request: Request):
    auth.sair(request.cookies.get(auth.COOKIE))
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(auth.COOKIE, path="/")
    return resp


@app.get("/api/eu")
def eu(u=Depends(usuario_atual)):
    return {**u, "id": str(u["id"]), "sem_senha": auth.SEM_SENHA}


@app.put("/api/eu")
def editar_eu(request: Request, body: dict = Body(...), u=Depends(usuario_atual)):
    nome = str(body.get("nome") or "").strip()[:120]
    if len(nome) < 2:
        return JSONResponse({"erro": "Informe o nome."}, status_code=422)
    with db.conn() as c:
        c.execute("update usuarios set nome=%s, atualizado_em=now() where id=%s", (nome, u["id"]))
        db.historico(c, u["id"], "usuario", u["id"], "perfil_editado", antes={"nome": u["nome"]}, depois={"nome": nome}, ip=ip_de(request))
    return {"ok": True}


@app.post("/api/eu/senha")
def trocar_senha(request: Request, body: dict = Body(...), u=Depends(usuario_atual)):
    with db.conn() as c:
        r = c.execute("select senha_hash from usuarios where id=%s", (u["id"],)).fetchone()
        try:
            auth.ph.verify(r["senha_hash"], body.get("atual") or "")
        except Exception:
            return JSONResponse({"erro": "A senha atual está incorreta."}, status_code=422)
        nova = body.get("nova") or ""
        fraca = auth.senha_fraca(nova, u)
        if fraca:
            return JSONResponse({"erro": fraca}, status_code=422)
        c.execute("update usuarios set senha_hash=%s, atualizado_em=now() where id=%s", (auth.ph.hash(nova), u["id"]))
        tok = auth.hash_token(request.cookies.get(auth.COOKIE))
        c.execute("delete from sessoes where usuario_id=%s and token_hash<>%s", (u["id"], tok))  # derruba as outras sessões
        db.historico(c, u["id"], "usuario", u["id"], "senha_trocada", ip=ip_de(request))
    return {"ok": True}


# ---------- usuários (Configurações, só administrador) ----------
def _usuario_json(r):
    return {"id": str(r["id"]), "nome": r["nome"], "email": r["email"], "perfil": r["perfil"], "ativo": r["ativo"]}


@app.get("/api/usuarios")
def listar_usuarios(u=Depends(exige_admin)):
    with db.conn() as c:
        rows = c.execute("select * from usuarios order by ativo desc, nome").fetchall()
    return {"usuarios": [_usuario_json(r) for r in rows]}


def _validar(body, criando):
    nome = str(body.get("nome") or "").strip()[:120]
    email = str(body.get("email") or "").strip().lower()[:200]
    perfil = body.get("perfil")
    if len(nome) < 2:
        return None, "Informe o nome."
    if not EMAIL_RE.match(email):
        return None, "E-mail inválido."
    if perfil not in ("admin", "operador"):
        return None, "Perfil inválido."
    if criando and len(body.get("senha") or "") < 10:
        return None, "A senha inicial precisa ter pelo menos 10 caracteres."
    return {"nome": nome, "email": email, "perfil": perfil}, None


@app.post("/api/usuarios")
def criar_usuario(request: Request, body: dict = Body(...), u=Depends(exige_admin)):
    d, erro = _validar(body, True)
    if erro:
        return JSONResponse({"erro": erro}, status_code=422)
    with db.conn() as c:
        if c.execute("select 1 from usuarios where lower(email)=%s", (d["email"],)).fetchone():
            return JSONResponse({"erro": "Já existe um usuário com este e-mail."}, status_code=409)
        r = c.execute("insert into usuarios (nome, email, senha_hash, perfil) values (%s,%s,%s,%s) returning id",
                      (d["nome"], d["email"], auth.ph.hash(body["senha"]), d["perfil"])).fetchone()
        db.historico(c, u["id"], "usuario", r["id"], "usuario_criado", depois=d, ip=ip_de(request))
    return {"ok": True, "id": str(r["id"])}


@app.put("/api/usuarios/{uid}")
def editar_usuario(request: Request, uid: uuid.UUID, body: dict = Body(...), u=Depends(exige_admin)):
    d, erro = _validar(body, False)
    if erro:
        return JSONResponse({"erro": erro}, status_code=422)
    ativo = bool(body.get("ativo", True))
    with db.conn() as c:
        alvo = c.execute("select * from usuarios where id=%s", (uid,)).fetchone()
        if not alvo:
            raise HTTPException(404, "Usuário não encontrado.")
        if str(uid) == str(u["id"]) and (d["perfil"] != "admin" or not ativo):
            return JSONResponse({"erro": "Você não pode tirar o seu próprio acesso de administrador."}, status_code=422)
        if c.execute("select 1 from usuarios where lower(email)=%s and id<>%s", (d["email"], uid)).fetchone():
            return JSONResponse({"erro": "Já existe um usuário com este e-mail."}, status_code=409)
        c.execute("update usuarios set nome=%s, email=%s, perfil=%s, ativo=%s, atualizado_em=now() where id=%s",
                  (d["nome"], d["email"], d["perfil"], ativo, uid))
        if body.get("senha"):
            if len(body["senha"]) < 10:
                return JSONResponse({"erro": "A senha precisa ter pelo menos 10 caracteres."}, status_code=422)
            c.execute("update usuarios set senha_hash=%s where id=%s", (auth.ph.hash(body["senha"]), uid))
        if not ativo or body.get("senha"):
            c.execute("delete from sessoes where usuario_id=%s", (uid,))
        db.historico(c, u["id"], "usuario", uid, "usuario_editado", antes=_usuario_json(alvo), depois={**d, "ativo": ativo}, ip=ip_de(request))
    return {"ok": True}


# ---------- interface (SPA) ----------
@app.get("/{caminho:path}")
def spa(caminho: str):
    if caminho.startswith("api/"):
        raise HTTPException(404, "Não encontrado.")
    alvo = os.path.realpath(os.path.join(STATIC, caminho))
    if caminho and alvo.startswith(os.path.realpath(STATIC) + os.sep) and os.path.isfile(alvo):
        cache = "public, max-age=31536000, immutable" if caminho.startswith("assets/") else "no-cache"
        return FileResponse(alvo, headers={"Cache-Control": cache})
    return FileResponse(os.path.join(STATIC, "index.html"), headers={"Cache-Control": "no-cache"})
