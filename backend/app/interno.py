"""E7 · Rotas só para o n8n (nunca pela internet): exigem INTERNO_TOKEN e recusam chamadas que passaram pelo Caddy.

GET  /interno/avisos              → avisos de WhatsApp pendentes (lote pronto para revisão ou com problema)
POST /interno/avisos/confirmar    → marca como enviado (o envio pode falhar e ser repetido sem duplicar o recebimento)
GET  /interno/reprocessar         → lotes que a equipe pediu para reprocessar
POST /interno/reprocessar/confirmar → o robô aceitou: o lote volta para 'Em processamento'
GET  /interno/manha               → agenda do dia para o grupo (sessões, prazos, fila, pendências)
"""
import threading
import hmac, os, uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Body, HTTPException, Request

from . import db
from .editais import sincronizar

router = APIRouter()
BRT = timezone(timedelta(hours=-3))
SITE = os.environ.get("SITE_URL", "https://editais.audeagencia.com.br").rstrip("/")


_LOGOS = threading.Lock()


def _logos_em_segundo_plano():
    """Logo oficial dos órgãos novos (Wikidata), sem atrasar o aviso: roda numa thread, um lote por vez."""
    def rodar():
        try:
            from .logos import buscar_pendentes
            buscar_pendentes()
        except Exception:
            pass
        finally:
            _LOGOS.release()
    if _LOGOS.acquire(blocking=False):
        threading.Thread(target=rodar, daemon=True).start()


def _so_interno(request: Request):
    tok = os.environ.get("INTERNO_TOKEN", "")
    if not tok or not hmac.compare_digest(request.headers.get("authorization", ""), "Bearer " + tok):
        raise HTTPException(404)
    if request.headers.get("x-forwarded-for") or request.headers.get("x-forwarded-host"):
        raise HTTPException(404)


def _dh(d):
    return d.astimezone(BRT).strftime("%d/%m %Hh%M").replace("h00", "h") if d else "a confirmar"


@router.get("/interno/avisos")
def avisos(request: Request):
    _so_interno(request)
    sincronizar()
    _logos_em_segundo_plano()
    out = []
    with db.conn() as c:
        for r in c.execute("select * from recebimentos where excluido_em is null and not arquivado and estado in ('Pronto para revisão','Aguardando correção') "
                           "and aviso_whatsapp in ('Pendente','Reenvio pedido','Falhou') "
                           # trava: não repete o aviso se já foi enviado depois da última mudança do lote (salvo pedido explícito de reenvio)
                           "and (aviso_whatsapp='Reenvio pedido' or not exists (select 1 from historico h where h.entidade='recebimento' "
                           "and h.entidade_id=recebimentos.id::text and h.acao='aviso_whatsapp_enviado' and h.em > recebimentos.atualizado_em)) "
                           "order by atualizado_em").fetchall():
            i = r["identificacao"] or {}
            sess = None
            if i.get("sessao_em"):
                try:
                    sess = datetime.fromisoformat(str(i["sessao_em"]))
                except ValueError:
                    sess = None
            nome = f"{i.get('modalidade') or 'Edital'} {i.get('numero') or ''}".strip()
            if r["estado"] == "Pronto para revisão":
                cli = f"Cliente: {r['cliente_pasta']}\n" if r.get("cliente_pasta") else ""
                texto = (f"📥 *Edital pronto para revisão*\n{cli}{nome} · {i.get('orgao') or 'órgão a confirmar'}\n{i.get('objeto_curto') or i.get('objeto') or ''}\n"
                         f"Sessão: {_dh(sess)}\n\nRevisar e vincular ao cliente: {SITE}/editais/recebidos/{r['id']}?vincular=1")
            else:
                texto = (f"⚠️ *Edital com problema no processamento*\n{nome or (r['arquivos'] or ['lote'])[0]}\nMotivo: {(r['erro'] or 'ver na fila')[:300]}\n\n"
                         f"Abrir: {SITE}/editais/recebidos/{r['id']}")
            out.append({"id": str(r["id"]), "texto": texto})
    return {"avisos": out}


@router.post("/interno/avisos/confirmar")
def avisos_confirmar(request: Request, body: dict = Body(...)):
    _so_interno(request)
    try:
        rid = uuid.UUID(str(body.get("id")))
    except ValueError:
        raise HTTPException(422, "id inválido")
    with db.conn() as c:
        c.execute("update recebimentos set aviso_whatsapp='Enviado' where id=%s", (rid,))
        db.historico(c, None, "recebimento", rid, "aviso_whatsapp_enviado", origem="n8n")
    return {"ok": True}


@router.get("/interno/reprocessar")
def reprocessar_pendentes(request: Request):
    _so_interno(request)
    with db.conn() as c:
        rows = c.execute("select id, job, drive_pasta_id from recebimentos where reprocessar_pedido_em is not null and excluido_em is null "
                         "and not arquivado and job is not null and drive_pasta_id is not null order by reprocessar_pedido_em").fetchall()
    return {"pedidos": [{"id": str(r["id"]), "job_id": r["job"], "drive_pasta_id": r["drive_pasta_id"]} for r in rows]}


@router.post("/interno/reprocessar/confirmar")
def reprocessar_confirmar(request: Request, body: dict = Body(...)):
    _so_interno(request)
    try:
        rid = uuid.UUID(str(body.get("id")))
    except ValueError:
        raise HTTPException(422, "id inválido")
    with db.conn() as c:
        c.execute("update recebimentos set reprocessar_pedido_em=null, estado='Em processamento', erro=null, aviso_whatsapp='Pendente' where id=%s", (rid,))
        db.historico(c, None, "recebimento", rid, "reprocessamento_iniciado", origem="n8n")
    return {"ok": True}


@router.get("/interno/manha")
def manha(request: Request):
    _so_interno(request)
    sincronizar()
    agora = datetime.now(timezone.utc)
    hoje = agora.astimezone(BRT).date()
    ativa = "p.excluido_em is null and not p.arquivado and e.excluido_em is null"
    linhas = []
    with db.conn() as c:
        sess = c.execute(f"select p.id, cl.nome cliente, e.numero, e.modalidade, e.orgao, coalesce(e.objeto_curto, e.objeto) objeto, e.sessao_em "
                         f"from participacoes p join editais e on e.id=p.edital_id join clientes cl on cl.id=p.cliente_id where {ativa} "
                         f"and p.situacao not in ('Disputado','Ganho','Perdido','Não vai disputar') and e.sessao_em >= %s and e.sessao_em < %s order by e.sessao_em",
                         (agora - timedelta(hours=3), agora + timedelta(days=3))).fetchall()
        prazos = c.execute(f"select t.nome, t.tipo, t.vence_em, cl.nome cliente, e.numero, p.id from tarefas t join participacoes p on p.id=t.participacao_id "
                           f"join editais e on e.id=p.edital_id join clientes cl on cl.id=p.cliente_id where {ativa} and t.excluido_em is null "
                           f"and t.concluida_em is null and t.cancelada_em is null and t.vence_em < %s order by t.vence_em", (agora + timedelta(days=3),)).fetchall()
        inter = c.execute(f"select i.tipo, i.prazo_em, cl.nome cliente, e.numero, p.id from interacoes i join participacoes p on p.id=i.participacao_id "
                          f"join editais e on e.id=p.edital_id join clientes cl on cl.id=p.cliente_id where {ativa} and i.excluido_em is null "
                          f"and i.enviado_em is null and i.situacao<>'Encerrado' and i.prazo_em is not null and i.prazo_em < %s order by i.prazo_em",
                          (agora + timedelta(days=3),)).fetchall()
        fila = c.execute("select count(*) n from recebimentos where excluido_em is null and not arquivado and edital_id is null "
                         "and estado='Pronto para revisão'").fetchone()["n"]
    if sess:
        linhas.append("📅 *Sessões até 3 dias*")
        for s in sess:
            d = (s["sessao_em"].astimezone(BRT).date() - hoje).days
            quando = "HOJE" if d == 0 else "amanhã" if d == 1 else f"em {d} dias"
            linhas.append(f"• {quando} {_dh(s['sessao_em'])} — {s['modalidade']} {s['numero']} · {s['cliente']}\n  {s['objeto']}\n  {SITE}/editais/p/{s['id']}")
    venc = [(t["vence_em"], f"• {t['tipo'].lower()}: {t['nome']} — {t['numero']} · {t['cliente']} · {_dh(t['vence_em'])}{' ⚠ ATRASADO' if t['vence_em'] < agora else ''}")
            for t in prazos] + [(i["prazo_em"], f"• prazo oficial: enviar {i['tipo'].lower()} — {i['numero']} · {i['cliente']} · {_dh(i['prazo_em'])}"
                                                 f"{' ⚠ ATRASADO' if i['prazo_em'] < agora else ''}") for i in inter]
    if venc:
        linhas.append("\n⏰ *Prazos vencidos ou que vencem em até 3 dias*")
        linhas += [t for _, t in sorted(venc)][:15]
    if fila:
        linhas.append(f"\n📥 {fila} edital(is) recebido(s) esperando revisão: {SITE}/editais?modo=recebidos")
    if not linhas:
        return {"texto": "", "mensagens": []}
    t = f"☀️ *Olivia · agenda de {hoje.strftime('%d/%m/%Y')}*\n\n" + "\n".join(linhas)
    return {"texto": t, "mensagens": [{"texto": t}]}
