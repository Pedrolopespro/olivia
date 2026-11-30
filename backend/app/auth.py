"""Login com e-mail e senha (argon2id), sessão em cookie HttpOnly guardada no banco (só o hash do token)."""
import hashlib, os, secrets
from datetime import datetime, timedelta, timezone

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import Depends, HTTPException, Request

from . import db

COOKIE = "olivia_sessao"
SESSAO_DIAS = 14
ph = PasswordHasher()
HASH_FALSO = ph.hash("x" * 24)  # iguala o tempo quando o e-mail não existe
MAX_FALHAS = 8  # por e-mail ou IP em 15 minutos


def hash_token(t):
    return hashlib.sha256((t or "").encode()).hexdigest()


def ip_de(request: Request):
    return (request.headers.get("x-forwarded-for") or (request.client.host if request.client else "")).split(",")[0].strip()


def bloqueado(c, email, ip):
    r = c.execute("select count(*) n from tentativas_login where not sucesso and em > now() - interval '15 minutes' "
                  "and (lower(email)=lower(%s) or ip=%s)", (email, ip)).fetchone()
    return r["n"] >= MAX_FALHAS


def entrar(email, senha, ip):
    email = (email or "").strip().lower()
    with db.conn() as c:
        if bloqueado(c, email, ip):
            return None, "Muitas tentativas. Aguarde 15 minutos e tente de novo."
        u = c.execute("select * from usuarios where lower(email)=%s and ativo", (email,)).fetchone()
        ok = False
        try:
            ok = ph.verify(u["senha_hash"] if u else HASH_FALSO, senha or "") and u is not None
        except (VerifyMismatchError, InvalidHashError):
            ok = False
        c.execute("insert into tentativas_login (email, ip, sucesso) values (%s,%s,%s)", (email, ip, ok))
        if not ok:
            return None, "E-mail ou senha incorretos."
        if ph.check_needs_rehash(u["senha_hash"]):
            c.execute("update usuarios set senha_hash=%s where id=%s", (ph.hash(senha), u["id"]))
        tok = secrets.token_urlsafe(32)
        c.execute("insert into sessoes (token_hash, usuario_id, expira_em, ip) values (%s,%s,%s,%s)",
                  (hash_token(tok), u["id"], datetime.now(timezone.utc) + timedelta(days=SESSAO_DIAS), ip))
        db.historico(c, u["id"], "usuario", u["id"], "login", ip=ip)
    return tok, None


def sair(tok):
    with db.conn() as c:
        c.execute("delete from sessoes where token_hash=%s", (hash_token(tok),))


# Fase de teste: SEM_SENHA=1 (no docker-compose) entra direto como o primeiro administrador ativo.
# Para voltar a pedir senha, tire a variável do compose e recrie o contêiner.
SEM_SENHA = os.environ.get("SEM_SENHA") == "1"


def usuario_atual(request: Request):
    tok = request.cookies.get(COOKIE)
    u = None
    with db.conn() as c:
        if tok:
            u = c.execute("select u.id, u.nome, u.email, u.perfil, u.foto_url from sessoes s join usuarios u on u.id=s.usuario_id "
                          "where s.token_hash=%s and s.expira_em > now() and u.ativo", (hash_token(tok),)).fetchone()
        if u is None and SEM_SENHA:
            u = c.execute("select id, nome, email, perfil, foto_url from usuarios where ativo and perfil='admin' order by criado_em limit 1").fetchone()
    if not u:
        raise HTTPException(401, "Sessão expirada. Entre de novo.")
    return u


def exige_admin(u=Depends(usuario_atual)):
    if u["perfil"] != "admin":
        raise HTTPException(403, "Acesso só para administradores.")
    return u


def senha_fraca(nova, u):
    if len(nova or "") < 10:
        return "A senha precisa ter pelo menos 10 caracteres."
    if nova.lower() in ((u.get("email") or "").lower(), (u.get("nome") or "").lower()):
        return "A senha não pode ser igual ao nome ou e-mail."
    if len(set(nova)) < 5:
        return "A senha é muito repetitiva."
    return None


def cookie(resp, tok):
    resp.set_cookie(COOKIE, tok, max_age=SESSAO_DIAS * 86400, httponly=True, secure=os.environ.get("COOKIE_INSEGURO") != "1",
                    samesite="lax", path="/")
