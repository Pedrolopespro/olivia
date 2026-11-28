import os
from contextlib import contextmanager

from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool

_pool = None


def pool():
    global _pool
    if _pool is None:
        _pool = ConnectionPool(os.environ["DATABASE_URL"], min_size=1, max_size=10, kwargs={"row_factory": dict_row}, open=True)
    return _pool


@contextmanager
def conn():
    """Uma transação por bloco: commit no fim, rollback em erro (alterações dependentes concluem juntas, PRD §12)."""
    with pool().connection() as c:
        with c.transaction():
            yield c


def aplicar_schema():
    """Migrações versionadas: aplica, em ordem e uma única vez, cada migracoes/NNN_*.sql (registrado em schema_migrations)."""
    pasta = os.path.join(os.path.dirname(__file__), "migracoes")
    with conn() as c:
        c.execute("select pg_advisory_xact_lock(4242)")  # dois processos subindo juntos não aplicam em dobro
        c.execute("create table if not exists schema_migrations (nome text primary key, aplicada_em timestamptz not null default now())")
        feitas = {r["nome"] for r in c.execute("select nome from schema_migrations").fetchall()}
        for nome in sorted(f for f in os.listdir(pasta) if f.endswith(".sql")):
            if nome not in feitas:
                c.execute(open(os.path.join(pasta, nome), encoding="utf-8").read())
                c.execute("insert into schema_migrations (nome) values (%s)", (nome,))


def historico(c, usuario_id, entidade, entidade_id, acao, antes=None, depois=None, ip=None, origem="equipe"):
    c.execute("insert into historico (usuario_id, origem, entidade, entidade_id, acao, antes, depois, ip) values (%s,%s,%s,%s,%s,%s,%s,%s)",
              (usuario_id, origem, entidade, str(entidade_id) if entidade_id else None, acao,
               Jsonb(antes) if antes is not None else None, Jsonb(depois) if depois is not None else None, ip))
