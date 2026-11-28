"""Importação única dos dados do sistema de editais (CÓPIA; o banco antigo não é alterado).

  python -m app.importar_legado /data/legado.json

Idempotente: registra 'legado-editais-v1' em schema_migrations e não repete.
- Clientes → clientes (oculto → arquivado).
- Editais publicados → editais + versão 1. Os analisados pelo robô ficam ligados ao recebimento da mesma pasta do Drive
  (marcado como conferido: 'novo_edital'); os importados do repositório antigo guardam o link do painel antigo.
- Vínculos cliente × edital → participações (com checklist inicial e prazos oficiais quando houver extração).
"""
import json, os, sys

from psycopg.types.json import Jsonb

from . import db
from .editais import JOB_RE, IA_JOBS, _ler, _ts, centavos, chave_edital, identificacao_de, sincronizar, vincular_cliente

MARCA = "legado-editais-v1"
SITUACAO = {"interesse": "Pronto para análise", "vai_participar": "Aprovado para disputar", "proposta_enviada": "Aprovado para disputar",
            "descartado": "Não vai disputar"}
LEGADO_URL = os.environ.get("LEGADO_URL", "https://editais-antigo.audeagencia.com.br")


def main(arquivo):
    d = json.load(open(arquivo, encoding="utf-8"))
    db.aplicar_schema()
    sincronizar()
    with db.conn() as c:
        if c.execute("select 1 from schema_migrations where nome=%s", (MARCA,)).fetchone():
            print("já importado; nada a fazer")
            return
        mapa_cli, mapa_ed = {}, {}
        for x in d["clientes"]:
            cnpj = "".join(ch for ch in (x.get("cnpj") or "") if ch.isdigit()) or None
            if cnpj and len(cnpj) != 14:
                cnpj = None
            r = c.execute("insert into clientes (nome, razao_social, cnpj, contato, email, telefone, obs, arquivado) "
                          "values (%s,%s,%s,%s,%s,%s,%s,%s) returning id",
                          (x["nome_fantasia"], x.get("razao_social"), cnpj, x.get("contato"), (x.get("email") or None),
                           x.get("telefone"), x.get("obs"), bool(x.get("oculto")))).fetchone()
            mapa_cli[x["id"]] = r["id"]
            db.historico(c, None, "cliente", r["id"], "importado_do_sistema_anterior", origem="migracao")
        for x in d["editais"]:
            job = x["gerado_por"][5:] if str(x.get("gerado_por") or "").startswith("robo:") else None
            painel = _ler(os.path.join(IA_JOBS, job, "saida", "painel.json")) if job and JOB_RE.match(job) else None
            ide = identificacao_de(painel) if painel else {}
            # dados aprovados por pessoa no sistema anterior têm precedência sobre a extração
            ide.update({k: v for k, v in {
                "orgao": x.get("orgao"), "unidade": x.get("unidade"), "uasg": x.get("uasg"), "modalidade": x.get("modalidade"),
                "numero": x.get("numero"), "objeto": x.get("objeto"), "objeto_curto": x.get("objeto_curto") or ide.get("objeto_curto"),
                "plataforma": x.get("plataforma") or ide.get("plataforma"),
                "valor_referencia_centavos": centavos(x.get("valor_referencia")) if x.get("valor_referencia") else ide.get("valor_referencia_centavos"),
                "sigiloso": bool(x.get("orcamento_sigiloso")), "sessao_em": x.get("sessao_em") or ide.get("sessao_em")}.items() if v is not None})
            ch = chave_edital(ide.get("orgao"), ide.get("modalidade"), ide.get("numero"))
            e = c.execute(
                "insert into editais (chave, orgao, unidade, uasg, modalidade, numero, processo, objeto, objeto_curto, plataforma, "
                "valor_referencia_centavos, sigiloso, criterio, disputa, entrega, sessao_em, link_legado, arquivado) "
                "values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) returning id",
                (ch, ide.get("orgao"), ide.get("unidade"), ide.get("uasg"), ide.get("modalidade"), ide.get("numero"), ide.get("processo"),
                 ide.get("objeto"), ide.get("objeto_curto"), ide.get("plataforma"), ide.get("valor_referencia_centavos"), bool(ide.get("sigiloso")),
                 ide.get("criterio"), ide.get("disputa"), ide.get("entrega"), _ts(str(ide["sessao_em"]).replace(" ", "T")) if ide.get("sessao_em") else None,
                 f"{LEGADO_URL}/e/{x['slug']}/", bool(x.get("oculto")))).fetchone()
            rec = None
            if job:
                rec = c.execute("select id from recebimentos where job=%s", (job,)).fetchone()
            v = c.execute("insert into edital_versoes (edital_id, numero, recebimento_id, dados, sessao_em, conferida_em) values (%s,1,%s,%s,%s,now()) returning id",
                          (e["id"], rec["id"] if rec else None, Jsonb(painel or {"legado": {"slug": x["slug"]}}), _ts(str(ide.get("sessao_em") or "").replace(" ", "T")))).fetchone()
            c.execute("update editais set versao_atual_id=%s where id=%s", (v["id"], e["id"]))
            if rec:
                c.execute("update recebimentos set edital_id=%s, versao_id=%s, decisao='novo_edital' where id=%s", (e["id"], v["id"], rec["id"]))
            mapa_ed[x["id"]] = e["id"]
            db.historico(c, None, "edital", e["id"], "importado_do_sistema_anterior", origem="migracao", depois={"slug": x["slug"], "job": job})
        for x in d["vinculos"]:
            if x["cliente_id"] in mapa_cli and x["edital_id"] in mapa_ed:
                pid, _ = vincular_cliente(c, mapa_ed[x["edital_id"]], mapa_cli[x["cliente_id"]], None, None, origem="migracao")
                sit = SITUACAO.get(x["status"], "Pronto para análise")
                if sit != "Pronto para análise":
                    c.execute("update participacoes set situacao=%s, motivo=%s where id=%s",
                              (sit, "Migrado do sistema anterior" if sit == "Não vai disputar" else None, pid))
        c.execute("insert into schema_migrations (nome) values (%s)", (MARCA,))
    print(f"importado: {len(mapa_cli)} clientes, {len(mapa_ed)} editais, {len(d['vinculos'])} vínculos")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "/data/legado.json")
