"""Cria (ou atualiza a senha de) um usuário pela linha de comando. A senha vem da variável OLIVIA_SENHA, nunca de argumento,
para não ficar no histórico do shell nem em arquivo.

  OLIVIA_SENHA='...' python -m app.criar_usuario "Nome" email@x.com admin
"""
import os, sys

from . import db
from .auth import ph

if __name__ == "__main__":
    nome, email, perfil = sys.argv[1], sys.argv[2].strip().lower(), sys.argv[3]
    senha = os.environ.get("OLIVIA_SENHA", "")
    if perfil not in ("admin", "operador") or len(senha) < 10:
        sys.exit("perfil inválido ou senha curta")
    db.aplicar_schema()
    with db.conn() as c:
        r = c.execute("select id from usuarios where lower(email)=%s", (email,)).fetchone()
        if r:
            c.execute("update usuarios set nome=%s, perfil=%s, senha_hash=%s, ativo=true where id=%s", (nome, perfil, ph.hash(senha), r["id"]))
            print("atualizado", email)
        else:
            r = c.execute("insert into usuarios (nome, email, senha_hash, perfil) values (%s,%s,%s,%s) returning id",
                          (nome, email, ph.hash(senha), perfil)).fetchone()
            print("criado", email)
        db.historico(c, None, "usuario", r["id"], "usuario_criado_cli", origem="instalacao", depois={"email": email, "perfil": perfil})
