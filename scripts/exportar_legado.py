"""Roda DENTRO do container app do sistema de editais (só leitura no banco antigo) e imprime JSON com os dados a copiar."""
import json
from app import db

with db.conn() as c:
    clientes = c.execute("select id, nome_fantasia, razao_social, cnpj, contato, email, telefone, obs, oculto from clientes "
                         "where excluido_em is null").fetchall()
    editais = c.execute("select e.id, e.slug, e.orgao, e.unidade, e.uasg, e.numero, e.modalidade, e.plataforma, e.objeto, e.valor_referencia, "
                        "e.orcamento_sigiloso, e.sessao_em, e.oculto, v.gerado_por, v.meta->'card'->>'objeto' as objeto_curto, "
                        "v.painel_json is not null as tem_painel_novo "
                        "from editais e join edital_versoes v on v.id=e.versao_publicada_id where e.excluido_em is null and e.status='publicado'").fetchall()
    vinculos = c.execute("select cliente_id, edital_id, status, obs from cliente_edital").fetchall()


def j(rows):
    return [{k: (str(v) if v is not None and not isinstance(v, (bool, int, float, str)) else v) for k, v in r.items()} for r in rows]


print(json.dumps({"clientes": j(clientes), "editais": j(editais), "vinculos": j(vinculos)}, ensure_ascii=False))
