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
    sql = open(os.path.join(os.path.dirname(__file__), "schema.sql"), encoding="utf-8").read()
    with conn() as c:
        c.execute(sql)


def historico(c, usuario_id, entidade, entidade_id, acao, antes=None, depois=None, ip=None, origem="equipe"):
    c.execute("insert into historico (usuario_id, origem, entidade, entidade_id, acao, antes, depois, ip) values (%s,%s,%s,%s,%s,%s,%s,%s)",
              (usuario_id, origem, entidade, str(entidade_id) if entidade_id else None, acao,
               Jsonb(antes) if antes is not None else None, Jsonb(depois) if depois is not None else None, ip))
