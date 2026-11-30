"""Resumo para decisão: a mesma lógica alimenta o painel (JSON) e o PDF curto do cliente.

Raciocínio, nesta ordem: veredito → quanto vale → quando → onde cuidar → riscos → o que pedem → próximo passo.

GET /api/participacoes/{pid}/resumo      → JSON para o painel animado
GET /api/participacoes/{pid}/resumo.pdf  → PDF de 2 páginas para o cliente (sem cálculo de lance nem notas internas)
"""
import io, os, re, uuid
from datetime import date, datetime, timedelta, timezone
from xml.sax.saxutils import escape

from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas as rl_canvas
from reportlab.platypus import Paragraph

from . import db
from .auth import ip_de, usuario_atual

router = APIRouter()
BRT = timezone(timedelta(hours=-3))

NIVEIS = {"participar": "Participar", "participar_com_cuidado": "Participar com cuidado", "nao_participar": "Não participar"}
GRAV = {"alta": "alta", "alto": "alta", "media": "media", "média": "media", "medio": "media", "médio": "media", "baixa": "baixa", "baixo": "baixa"}
DINHEIRO = re.compile(r"(?:R\$\s*)?(\d{1,3}(?:\.\d{3})+,\d{2})")


# ============================================================ lógica
def _dia(v):
    if not v:
        return None
    try:
        d = v if isinstance(v, (datetime, date)) else datetime.fromisoformat(str(v))
    except ValueError:
        return None
    if isinstance(d, datetime):
        return (d.astimezone(BRT) if d.tzinfo else d).date()
    return d


def _estado(dias):
    return "vencido" if dias < 0 else "hoje" if dias == 0 else "urgente" if dias <= 3 else "ok"


def _frase(t, limite=150, primeira=True):
    t = re.sub(r"\s+", " ", str(t or "")).strip().rstrip(";")
    m = re.match(r"(.+?\.)(\s|$)", t) if primeira else None
    t = m.group(1) if m and len(m.group(1)) >= 40 else t
    return t if len(t) <= limite else t[:limite - 1].rsplit(" ", 1)[0] + "…"


def _dinheiro(s):
    return float(s.replace(".", "").replace(",", "."))


def _secao(dados, chave):
    return next((s for s in dados.get("secoes") or [] if isinstance(s, dict) and s.get("id") == chave), None)


def _conta_itens(sec):
    n = 0
    for b in (sec or {}).get("blocos") or []:
        n += len(b.get("itens") or []) if b.get("tipo") == "lista" else len(b.get("linhas") or []) if b.get("tipo") == "tabela" else 0
    return n


def calcular(p, dados, exig, tarefas, hoje=None):
    dados = dados or {}
    jul = dados.get("julgamento") or {}
    ide = dados.get("identificacao") or {}
    hoje = hoje or datetime.now(BRT).date()
    val = dados.get("valores") or {}

    # 1. veredito
    v = jul.get("veredito") or {}
    risco = GRAV.get(str(v.get("risco") or "").lower())
    veredito = {"nivel": v.get("nivel"), "rotulo": NIVEIS.get(v.get("nivel"), "Em análise"), "risco": risco, "texto": v.get("txt") or dados.get("lead") or ""}

    # 2. quanto vale
    sig = bool(p.get("sigiloso")) and not p.get("valor_referencia_centavos")
    total = (p["valor_referencia_centavos"] / 100) if p.get("valor_referencia_centavos") else (val.get("referencia") or None)
    meses = int(val.get("vigencia_meses") or (dados.get("servico") or {}).get("vigencia_meses") or 0) or None
    mensal = round(total / meses, 2) if total and meses and meses > 1 else None
    fatias = []
    for s in dados.get("secoes") or []:
        for b in (s or {}).get("blocos") or []:
            if b.get("tipo") == "barras" and str(b.get("unidade") or "").startswith("R$") and not fatias:
                fatias = [{"rotulo": x.get("rotulo"), "valor": float(x.get("valor") or 0)} for x in b.get("dados") or []
                          if x.get("valor") and not re.match(r"\s*(valor\s+)?total", str(x.get("rotulo") or ""), re.I)]
    if not fatias:
        fatias = [{"rotulo": f"Item {x.get('item')}", "valor": float(x["preco_total"])} for x in (dados.get("planilha") or {}).get("itens") or [] if x.get("preco_total")]
    soma = sum(f["valor"] for f in fatias) or 0
    n_itens = len(fatias)
    for f in fatias:
        f["pct"] = round(100 * f["valor"] / soma, 1) if soma else 0
    fatias.sort(key=lambda f: -f["valor"])
    if len(fatias) > 5:  # mais de 5 fatias viram "Outros"
        resto = fatias[4:]
        fatias = fatias[:4] + [{"rotulo": f"Outros {len(resto)} itens", "valor": sum(f["valor"] for f in resto), "pct": round(sum(f["pct"] for f in resto), 1)}]
    referencias = []
    lance = dados.get("lance") or {}
    if total and lance.get("garantia_contrato_pct"):
        base = mensal * 12 if mensal and meses and meses >= 12 else total
        referencias.append({"rotulo": f"Garantia de {lance['garantia_contrato_pct']}%", "valor": round(base * lance["garantia_contrato_pct"] / 100, 2)})
    fin = _secao(dados, "habilitacao_financeira")
    for b in (fin or {}).get("blocos") or []:
        for linha in b.get("linhas") or [] if b.get("tipo") == "tabela" else []:
            nome = str(linha[0] if linha else "")
            achados = [_dinheiro(m) for m in DINHEIRO.findall(" ".join(map(str, linha[1:])))]
            if achados and re.search(r"capital circulante|patrim[oô]nio l[ií]quido|capital social", nome, re.I):
                rot = "Capital de giro exigido" if re.search(r"circulante", nome, re.I) else "Patrimônio líquido exigido" if re.search(r"patrim", nome, re.I) else "Capital social exigido"
                referencias.append({"rotulo": rot, "valor": max(achados), "ate": len(achados) > 1})
    referencias = sorted({r["rotulo"]: r for r in referencias}.values(), key=lambda r: -r["valor"])[:3]
    for r in referencias:
        r["mes"] = int(-(-r["valor"] // mensal)) if mensal else None  # mês em que o faturamento acumulado cobre o valor
    valor = {"total": total, "sigiloso": sig, "meses": meses, "mensal": mensal, "fatias": fatias, "itens": n_itens, "referencias": referencias}

    # 3. quando
    pz = dados.get("prazos") or {}
    eventos = []
    esc_, imp = pz.get("prazo_esclarecimento") or {}, pz.get("prazo_impugnacao") or {}
    if esc_.get("data_limite") and esc_.get("data_limite") == imp.get("data_limite"):
        eventos.append({"rotulo": "Perguntas e impugnação", "quando": esc_["data_limite"], "tipo": "perguntas"})
    else:
        for x, r in ((esc_, "Pedido de esclarecimento"), (imp, "Impugnação")):
            if x.get("data_limite"):
                eventos.append({"rotulo": r, "quando": x["data_limite"], "tipo": "perguntas"})
    sessao = p.get("sessao_em") or pz.get("sessao_em")
    if sessao:
        s = sessao if isinstance(sessao, datetime) else datetime.fromisoformat(str(sessao))
        s = s.astimezone(BRT) if s.tzinfo else s
        eventos.append({"rotulo": "Sessão de disputa", "quando": s.date().isoformat(), "hora": s.strftime("%H:%M") if s.hour or s.minute else None, "tipo": "sessao"})
    for t in tarefas or []:
        if t.get("concluida_em") or t.get("cancelada_em") or not t.get("vence_em") or re.search(r"impugna|esclarec", t.get("nome") or "", re.I):
            continue
        if len([e for e in eventos if e["tipo"] == "tarefa"]) < 2:
            eventos.append({"rotulo": t["nome"], "quando": _dia(t["vence_em"]).isoformat(), "tipo": "tarefa"})
    for e in eventos:
        e["dias"] = (_dia(e["quando"]) - hoje).days
        e["estado"] = _estado(e["dias"])
    eventos.sort(key=lambda e: e["quando"])

    # 4. onde cuidar (no máximo 3)
    cuidados = [{"t": c.get("t") or "", "d": _frase(c.get("d"), 150, False)} for c in (jul.get("cuidados") or [])[:3] if isinstance(c, dict)]

    # 5. riscos
    contagem = {"alta": 0, "media": 0, "baixa": 0}
    lista = []
    for r in jul.get("riscos") or []:
        if isinstance(r, dict):
            g = GRAV.get(str(r.get("gravidade") or "").lower(), "media")
            contagem[g] += 1
            lista.append({"gravidade": g, "texto": _frase(r.get("risco"), 140), "fonte": r.get("fonte")})
    lista.sort(key=lambda r: ["alta", "media", "baixa"].index(r["gravidade"]))
    conflitos = [c for c in jul.get("conflitos") or [] if isinstance(c, dict)]
    riscos = {"contagem": contagem, "total": sum(contagem.values()), "top": lista[:3], "conflitos": len(conflitos),
              "conflitos_altos": sum(1 for c in conflitos if GRAV.get(str(c.get("gravidade")).lower()) == "alta"),
              "duvidas": len(jul.get("nao_encontrado") or [])}

    # 6. o que pedem / prontidão
    ativos = [x for x in exig or [] if x.get("situacao") != "Não aplicável"]
    por = {k: sum(1 for x in ativos if x.get("situacao") == k) for k in ("Validado", "Para conferir", "Precisa corrigir", "Faltando")}
    pedidos = [("Declarações", len(dados.get("declaracoes") or [])), ("Qualificação técnica", _conta_itens(_secao(dados, "habilitacao_tecnica"))),
               ("Econômico-financeira", _conta_itens(fin))]
    prontidao = {"total": len(ativos), "por_situacao": por, "pct": round(100 * por["Validado"] / len(ativos)) if ativos else None,
                 "pedidos": [{"rotulo": r, "qtd": n} for r, n in pedidos if n]}

    # 7. próximo passo (uma ação)
    perg = next((e for e in eventos if e["tipo"] == "perguntas" and e["dias"] >= 0), None)
    sess = next((e for e in eventos if e["tipo"] == "sessao"), None)
    falta = por["Faltando"] + por["Precisa corrigir"]
    quando = lambda e: "hoje" if e["dias"] == 0 else "amanhã" if e["dias"] == 1 else f"até {_dia(e['quando']).strftime('%d/%m')}"
    if perg and (riscos["conflitos_altos"] or riscos["duvidas"]):
        c = next((c for c in conflitos if GRAV.get(str(c.get("gravidade")).lower()) == "alta"), None)
        passo = {"acao": f"Enviar pedido de esclarecimento {quando(perg)}",
                 "detalhe": _frase(c.get("o_que_fazer"), 200) if c else f"Há {riscos['duvidas']} ponto(s) que o edital não define.", "urgente": perg["dias"] <= 1}
    elif veredito["nivel"] == "nao_participar":
        passo = {"acao": "Registrar a decisão de não participar", "detalhe": _frase(veredito["texto"], 200), "urgente": False}
    elif falta and sess and sess["dias"] >= 0:
        passo = {"acao": f"Separar {falta} documento(s) que faltam", "detalhe": f"A sessão é {quando(sess).replace('até ', 'em ')}.", "urgente": sess["dias"] <= 3}
    elif sess and sess["dias"] >= 0:
        passo = {"acao": f"Preparar a proposta para a sessão de {_dia(sess['quando']).strftime('%d/%m')}", "detalhe": "Confira a documentação e o preço final antes da sessão.", "urgente": sess["dias"] <= 3}
    else:
        passo = {"acao": "Registrar o resultado da disputa", "detalhe": "A sessão já passou.", "urgente": False}

    titulo = dados.get("titulo_curto") or p.get("objeto_curto") or p.get("objeto") or f"Edital {p.get('numero') or ''}"
    return {"tem_analise": bool(jul.get("veredito") or dados.get("secoes")), "hoje": hoje.isoformat(), "titulo": titulo,
            "numero": p.get("numero") or ide.get("numero"), "modalidade": p.get("modalidade") or ide.get("modalidade"),
            "orgao": p.get("orgao") or ide.get("orgao"), "cliente": p.get("cliente"), "lead": dados.get("lead") or "",
            "veredito": veredito, "valor": valor, "prazos": eventos, "cuidados": cuidados, "riscos": riscos,
            "prontidao": prontidao, "destaques": [t for t in dados.get("tiles") or [] if isinstance(t, dict)][:4], "proximo_passo": passo}


def _carregar(c, pid):
    from .ficha import _part
    p = _part(c, pid)
    extra = c.execute("select e.valor_referencia_centavos, e.sigiloso from editais e join participacoes p on p.edital_id=e.id where p.id=%s", (pid,)).fetchone()
    p = {**p, **(extra or {})}
    v = c.execute("select dados from edital_versoes where id=%s", (p["versao_id"],)).fetchone() if p["versao_id"] else None
    exig = c.execute("select situacao from exigencias where participacao_id=%s and excluido_em is null", (pid,)).fetchall()
    tarefas = c.execute("select nome, vence_em, concluida_em, cancelada_em from tarefas where participacao_id=%s and excluido_em is null order by vence_em", (pid,)).fetchall()
    return p, calcular(p, (v or {}).get("dados") or {}, exig, tarefas)


@router.get("/api/participacoes/{pid}/resumo")
def resumo_json(pid: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        return _carregar(c, pid)[1]


@router.get("/api/participacoes/{pid}/resumo.pdf")
def resumo_pdf(request: Request, pid: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        p, r = _carregar(c, pid)
        db.historico(c, u["id"], "participacao", pid, "resumo_pdf_gerado", ip=ip_de(request))
    nome = re.sub(r"[^A-Za-z0-9._-]+", "-", f"resumo-{p['numero'] or 'edital'}-{p['cliente']}")[:80].strip("-") + ".pdf"
    return Response(pdf(r), media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="{nome}"', "Cache-Control": "no-store"})


# ============================================================ PDF (2 páginas, canvas)
ESCURO, VERDE, VERDE_M, VERDE_C = (colors.HexColor(h) for h in ("#123528", "#1f4d3a", "#3f7a4f", "#8fb89a"))
LIMAO, BEGE, BEGE_E, TEXTO, CINZA, LINHA = (colors.HexColor(h) for h in ("#c6f36b", "#f4f2eb", "#e7e2d4", "#1d211e", "#5f5d55", "#ddd8ca"))
COR = {"alta": colors.HexColor("#b8402f"), "media": colors.HexColor("#c98a1b"), "baixa": colors.HexColor("#3f8f4e")}
FUNDO = {"alta": colors.HexColor("#f8e6e2"), "media": colors.HexColor("#faf0dc"), "baixa": colors.HexColor("#e5f2e6")}
ROT_G = {"alta": "Alto", "media": "Médio", "baixa": "Baixo"}
FATIAS = [colors.HexColor(h) for h in ("#123528", "#3f7a4f", "#8fb89a", "#c9dccf", "#e7e2d4")]
COR_NIVEL = {"participar": COR["baixa"], "participar_com_cuidado": COR["media"], "nao_participar": COR["alta"]}

_DIR = "/usr/share/fonts/truetype/dejavu"
if os.path.isfile(f"{_DIR}/DejaVuSans.ttf"):
    pdfmetrics.registerFont(TTFont("Sans", f"{_DIR}/DejaVuSans.ttf"))
    pdfmetrics.registerFont(TTFont("Sans-B", f"{_DIR}/DejaVuSans-Bold.ttf"))
    from reportlab.lib.fonts import addMapping
    for b, i, n in ((0, 0, "Sans"), (1, 0, "Sans-B"), (0, 1, "Sans"), (1, 1, "Sans-B")):
        addMapping("Sans", b, i, n)
    F, FB = "Sans", "Sans-B"
else:
    F, FB = "Helvetica", "Helvetica-Bold"

W, H = A4
M = 16 * mm


def _st(**kw):
    base = dict(name="x", fontName=F, fontSize=9.5, leading=13, textColor=TEXTO)
    base.update(kw)
    return ParagraphStyle(**base)


def esc(v):
    return escape(str(v if v is not None else ""))


def brl(v):
    s = f"{float(v):,.2f}"
    return "R$ " + s.replace(",", "X").replace(".", ",").replace("X", ".")


def brl_curto(v):
    v = float(v or 0)
    if v >= 1e6:
        return f"R$ {v / 1e6:.1f} mi".replace(".", ",")
    if v >= 1e3:
        return f"R$ {v / 1e3:.0f} mil"
    return f"R$ {v:.0f}"


def _p(c, texto, x, topo, larg, **st):
    """Parágrafo com o topo em `topo`; devolve a altura usada."""
    par = Paragraph(texto, _st(**st))
    _, h = par.wrap(larg, 1000)
    par.drawOn(c, x, topo - h)
    return h


def _rot(c, txt, x, y, cor=CINZA, tam=7.5):
    c.setFont(FB, tam); c.setFillColor(cor)
    c.drawString(x, y, txt.upper())


def _quando(e):
    d = _dia(e["quando"])
    rel = {"vencido": "encerrado", "hoje": "HOJE", "urgente": f"em {e['dias']} dia{'s' if e['dias'] > 1 else ''}"}.get(e["estado"], f"em {e['dias']} dias")
    return d.strftime("%d/%m") + (f" · {e['hora']}" if e.get("hora") else ""), rel


def _arco(c, cx, cy, r, ini, ext, cor, esp):
    c.setStrokeColor(cor); c.setLineWidth(esp); c.setLineCap(0)
    c.arc(cx - r, cy - r, cx + r, cy + r, ini, ext)


def _medidor(c, cx, cy, r, risco):
    for i, g in enumerate(("baixa", "media", "alta")):
        _arco(c, cx, cy, r, 180 - i * 60 - 1.5, -57, COR[g] if g == risco else colors.HexColor("#d9d4c6"), 9)
    import math
    ang = math.radians({"baixa": 150, "media": 90, "alta": 30}.get(risco, 90))
    c.setStrokeColor(ESCURO); c.setLineWidth(2.4); c.setLineCap(1)
    c.line(cx, cy, cx + (r - 13) * math.cos(ang), cy + (r - 13) * math.sin(ang))
    c.setFillColor(ESCURO); c.circle(cx, cy, 4, stroke=0, fill=1)
    c.setFont(F, 6.5); c.setFillColor(CINZA)
    c.drawCentredString(cx - r, cy - 11, "baixo"); c.drawCentredString(cx + r, cy - 11, "alto")


def _rosca(c, cx, cy, r, valores, cores, esp=13):
    tot = sum(valores) or 1
    ang = 90
    for v, cor in zip(valores, cores):
        ext = 360 * v / tot
        if v:
            _arco(c, cx, cy, r, ang - 1 if len([x for x in valores if x]) > 1 else ang, -(ext - (2 if len([x for x in valores if x]) > 1 else 0)), cor, esp)
        ang -= ext


def _cabecalho(c, r, pagina):
    c.setFillColor(BEGE); c.rect(0, 0, W, H, stroke=0, fill=1)
    c.setFillColor(ESCURO); c.rect(0, H - 14 * mm, W, 14 * mm, stroke=0, fill=1)
    _rot(c, "Olivia · resumo para decisão", M, H - 8.6 * mm, LIMAO, 7.5)
    c.setFont(F, 7.5); c.setFillColor(colors.HexColor("#cfe0d5"))
    c.drawRightString(W - M, H - 8.6 * mm, f"{r['modalidade'] or 'Edital'} {r['numero'] or ''} · {pagina}/2")
    c.setFont(F, 6.8); c.setFillColor(CINZA)
    c.drawString(M, 9 * mm, f"Preparado para {r['cliente'] or 'o cliente'} em {datetime.now(BRT).strftime('%d/%m/%Y às %H:%M')}. "
                            "Resumo feito a partir do edital; confira sempre o texto original.")


def _cartao(c, x, y, w, h, fundo=colors.white, borda=None):
    c.setFillColor(fundo); c.setStrokeColor(borda or fundo); c.setLineWidth(0.8)
    c.roundRect(x, y, w, h, 9, stroke=1 if borda else 0, fill=1)


def pdf(r):
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=A4)
    c.setTitle(f"Resumo · {r['modalidade'] or 'Edital'} {r['numero'] or ''}"); c.setAuthor("Olivia"); c.setSubject(r["titulo"])
    U = W - 2 * M

    # ---------------------------------------------------------------- página 1: a decisão
    _cabecalho(c, r, 1)
    y = H - 14 * mm - 10 * mm
    _rot(c, f"{r['orgao'] or ''}"[:95], M, y, VERDE_M, 7.5)
    y -= 4
    y -= _p(c, esc(r["titulo"]), M, y, U, fontName=FB, fontSize=19, leading=23, textColor=ESCURO) + 8

    if not r["tem_analise"]:
        _p(c, "Este edital ainda não tem a leitura automática. Reprocesse o edital na Olivia para gerar o resumo com gráficos.",
           M, y, U, fontSize=11, leading=16)
        c.showPage(); c.save()
        return buf.getvalue()

    # veredito (esquerda) + valor (direita)
    alt = 64 * mm
    yb = y - alt
    lw = U * 0.52
    _cartao(c, M, yb, lw, alt)
    vd = r["veredito"]
    cor = COR_NIVEL.get(vd["nivel"], VERDE_M)
    _rot(c, "Veredito", M + 12, y - 16)
    c.setFillColor(cor); c.roundRect(M + 12, y - 40, c.stringWidth(vd["rotulo"].upper(), FB, 10.5) + 20, 18, 9, stroke=0, fill=1)
    c.setFillColor(colors.white); c.setFont(FB, 10.5); c.drawString(M + 22, y - 34.5, vd["rotulo"].upper())
    _medidor(c, M + 52, y - 104, 38, vd["risco"])
    c.setFont(FB, 8.5); c.setFillColor(ESCURO); c.drawCentredString(M + 52, y - 128, f"risco {ROT_G.get(vd['risco'], 'a confirmar').lower()}")
    _p(c, esc(_frase(vd["texto"], 230, False)), M + 104, y - 56, lw - 116, fontSize=8.8, leading=12.2)

    rx, rw = M + lw + 10, U - lw - 10
    _cartao(c, rx, yb, rw, alt, ESCURO)
    v = r["valor"]
    _rot(c, "Quanto vale", rx + 12, y - 16, LIMAO)
    c.setFillColor(colors.white)
    if v["sigiloso"] or not v["total"]:
        c.setFont(FB, 26); c.drawString(rx + 12, y - 52, "Sigiloso" if v["sigiloso"] else "A confirmar")
    else:
        c.setFont(FB, 34); c.drawString(rx + 12, y - 56, brl_curto(v["total"]))
        c.setFont(F, 9); c.setFillColor(colors.HexColor("#cfe0d5")); c.drawString(rx + 12, y - 71, brl(v["total"]))
        if v["mensal"]:
            c.setFillColor(LIMAO); c.setFont(FB, 13); c.drawString(rx + 12, y - 96, brl_curto(v["mensal"]) + " por mês")
            c.setFillColor(colors.HexColor("#cfe0d5")); c.setFont(F, 9); c.drawString(rx + 12, y - 110, f"durante {v['meses']} meses de contrato")
        if v["fatias"]:
            f0 = v["fatias"][0]
            _p(c, f"<b>{f0['pct']:.0f}%</b> do valor está em {esc(f0['rotulo'])}.", rx + 12, yb + 30, rw - 24,
               fontSize=8.6, leading=11.5, textColor=colors.HexColor("#e6efe9"))
    y = yb - 12

    # destaques (sem o valor, que já está acima)
    ds = [t for t in r["destaques"] if not re.search(r"valor", str(t.get("k")), re.I)][:3]
    if ds:
        alt = 27 * mm
        cw = (U - 10 * (len(ds) - 1)) / len(ds)
        for i, t in enumerate(ds):
            cx = M + i * (cw + 10)
            _cartao(c, cx, y - alt, cw, alt, BEGE_E)
            _rot(c, str(t.get("k") or "")[:40], cx + 12, y - 15, VERDE_M, 7)
            h = _p(c, esc(t.get("v")), cx + 12, y - 20, cw - 24, fontName=FB, fontSize=12, leading=14.5, textColor=ESCURO)
            _p(c, esc(_frase(t.get("d"), 80, False)), cx + 12, y - 22 - h, cw - 24, fontSize=7.6, leading=10, textColor=CINZA)
        y -= alt + 12

    # linha do tempo
    ev = r["prazos"]
    if ev:
        alt = 30 * mm
        _cartao(c, M, y - alt, U, alt)
        _rot(c, "Quando", M + 12, y - 15)
        x0, x1, ly = M + 80, M + U - 80, y - 46
        c.setStrokeColor(LINHA); c.setLineWidth(2); c.line(x0, ly, x1, ly)
        n = len(ev)
        for i, e in enumerate(ev):
            ex = x0 + (x1 - x0) * (i / (n - 1) if n > 1 else 0.5)
            quente = e["estado"] in ("hoje", "urgente")
            cr = COR["alta"] if quente else CINZA if e["estado"] == "vencido" else VERDE
            if quente:
                c.setFillColor(FUNDO["alta"]); c.circle(ex, ly, 10, stroke=0, fill=1)
            c.setFillColor(cr); c.circle(ex, ly, 5, stroke=0, fill=1)
            d, rel = _quando(e)
            c.setFont(FB, 11); c.setFillColor(ESCURO); c.drawCentredString(ex, ly + 14, d)
            c.setFont(FB if quente else F, 8); c.setFillColor(cr); c.drawCentredString(ex, ly - 19, rel)
            c.setFont(F, 7.8); c.setFillColor(TEXTO); c.drawCentredString(ex, ly - 30, e["rotulo"][:34])
        y -= alt + 12

    # onde cuidar
    cu = r["cuidados"] or [{"t": ROT_G[x["gravidade"]] + " risco", "d": x["texto"]} for x in r["riscos"]["top"]]
    if cu:
        _rot(c, "Onde cuidar", M, y - 6)
        y -= 14
        n = len(cu)
        cw = (U - 10 * (n - 1)) / n
        alt = 42 * mm
        for i, x in enumerate(cu):
            cx = M + i * (cw + 10)
            _cartao(c, cx, y - alt, cw, alt)
            c.setFillColor(LIMAO); c.circle(cx + 20, y - 20, 10, stroke=0, fill=1)
            c.setFillColor(ESCURO); c.setFont(FB, 11); c.drawCentredString(cx + 20, y - 24, str(i + 1))
            h = _p(c, esc(x["t"]), cx + 36, y - 13, cw - 46, fontName=FB, fontSize=10.5, leading=13, textColor=ESCURO)
            _p(c, esc(x["d"]), cx + 12, y - 13 - max(h, 18) - 10, cw - 24, fontSize=8.8, leading=12.2)
        y -= alt + 12

    # próximo passo
    ps = r["proximo_passo"]
    alt = 26 * mm
    _cartao(c, M, y - alt, U, alt, LIMAO)
    _rot(c, "Próximo passo" + (" · urgente" if ps["urgente"] else ""), M + 14, y - 16, ESCURO)
    _p(c, esc(ps["acao"]), M + 14, y - 22, U - 28, fontName=FB, fontSize=15, leading=18, textColor=ESCURO)
    _p(c, esc(ps["detalhe"]), M + 14, y - 44, U - 28, fontSize=8.8, leading=12, textColor=ESCURO)
    c.showPage()

    # ---------------------------------------------------------------- página 2: os números
    _cabecalho(c, r, 2)
    y = H - 14 * mm - 12 * mm
    c.setFont(FB, 17); c.setFillColor(ESCURO); c.drawString(M, y, "Os números do edital")
    y -= 12

    # montanha: faturamento acumulado × exigências de capital
    alt = 78 * mm
    if v["mensal"] and v["meses"]:
        _cartao(c, M, y - alt, U, alt)
        _rot(c, "Faturamento acumulado no contrato", M + 12, y - 16)
        gx, gy, gw, gh = M + 52, y - alt + 24, U - 70, alt - 52
        mx = v["total"] * 1.04
        c.setFont(F, 7); c.setFillColor(CINZA); c.setStrokeColor(LINHA); c.setLineWidth(0.5)
        for k in range(5):
            yy = gy + gh * k / 4
            c.line(gx, yy, gx + gw, yy); c.drawRightString(gx - 5, yy - 2.5, brl_curto(mx * k / 4))
        pts = [(gx + gw * m / v["meses"], gy + gh * (v["mensal"] * m) / mx) for m in range(v["meses"] + 1)]
        pa = c.beginPath(); pa.moveTo(gx, gy)
        for px, py in pts:
            pa.lineTo(px, py)
        pa.lineTo(gx + gw, gy); pa.close()
        c.saveState(); c.clipPath(pa, stroke=0, fill=0)
        c.linearGradient(gx, gy + gh, gx, gy, (VERDE_M, colors.HexColor("#dcebdd")), extend=False)
        c.restoreState()
        c.setStrokeColor(VERDE); c.setLineWidth(2); c.line(pts[0][0], pts[0][1], pts[-1][0], pts[-1][1])
        for ano in range(12, v["meses"] + 1, 12):
            px, py = pts[ano]
            c.setFillColor(colors.white); c.setStrokeColor(VERDE); c.setLineWidth(1.5); c.circle(px, py, 3.5, stroke=1, fill=1)
            c.setFont(FB, 7.5); c.setFillColor(ESCURO); c.drawRightString(px - 6, py + 3, f"ano {ano // 12}: {brl_curto(v['mensal'] * ano)}")
            c.setFont(F, 7); c.setFillColor(CINZA); c.drawCentredString(px, gy - 10, f"mês {ano}")
        lx = M + 12
        for i, ref in enumerate(r["valor"]["referencias"]):
            txt = f"{ref['rotulo']}: {'até ' if ref.get('ate') else ''}{brl_curto(ref['valor'])}" + (f" ≈ {ref['mes']} mes{'es' if ref['mes'] > 1 else ''} de faturamento" if ref.get("mes") else "")
            if i == 0:  # só a exigência maior vira linha no gráfico; as outras ficam na legenda
                yy = gy + gh * ref["valor"] / mx
                c.setStrokeColor(COR["alta"]); c.setLineWidth(1.2); c.setDash(3, 2); c.line(gx, yy, gx + gw, yy); c.setDash()
                c.setFont(FB, 7.8); c.setFillColor(COR["alta"]); c.drawString(gx + gw * 0.40, yy + 4, txt)
            else:
                c.setFont(F, 7.4); c.setFillColor(CINZA); c.drawString(lx, y - alt - 9, txt); lx += c.stringWidth(txt, F, 7.4) + 18
        y -= alt + (22 if len(r["valor"]["referencias"]) > 1 else 12)

    # duas colunas: dinheiro por item | riscos
    alt = 64 * mm
    cw = (U - 10) / 2
    for col in range(2):
        cx = M + col * (cw + 10)
        _cartao(c, cx, y - alt, cw, alt)
        rx_, ry_ = cx + 46, y - 66
        if col == 0:
            _rot(c, "Onde está o dinheiro", cx + 12, y - 16)
            fs = v["fatias"]
            if fs:
                _rosca(c, rx_, ry_, 28, [f["valor"] for f in fs], FATIAS)
                c.setFont(FB, 11); c.setFillColor(ESCURO); c.drawCentredString(rx_, ry_ - 4, f"{v.get('itens') or len(fs)}")
                c.setFont(F, 6.5); c.setFillColor(CINZA); c.drawCentredString(rx_, ry_ - 12, "itens" if (v.get("itens") or len(fs)) > 1 else "item")
                ly = y - 34
                for f, cor in zip(fs, FATIAS):
                    c.setFillColor(cor); c.roundRect(cx + 92, ly - 6, 8, 8, 2, stroke=0, fill=1)
                    h = _p(c, f"<b>{f['pct']:.0f}%</b> · {esc(f['rotulo'])}", cx + 104, ly + 3, cw - 116, fontSize=8, leading=10.5)
                    ly -= max(h, 11) + 5
            else:
                _p(c, "O edital não detalha o valor por item.", cx + 12, y - 30, cw - 24, fontSize=9, textColor=CINZA)
        else:
            rq = r["riscos"]
            _rot(c, "Riscos apontados", cx + 12, y - 16)
            gs = ("alta", "media", "baixa")
            _rosca(c, rx_, ry_, 28, [rq["contagem"][g] for g in gs], [COR[g] for g in gs])
            c.setFont(FB, 15); c.setFillColor(ESCURO); c.drawCentredString(rx_, ry_ - 3, str(rq["total"]))
            c.setFont(F, 6.5); c.setFillColor(CINZA); c.drawCentredString(rx_, ry_ - 12, "riscos")
            ly = y - 36
            for g in gs:
                c.setFillColor(COR[g]); c.roundRect(cx + 92, ly - 1, 8, 8, 2, stroke=0, fill=1)
                c.setFont(F, 8.5); c.setFillColor(TEXTO); c.drawString(cx + 104, ly, f"{rq['contagem'][g]} {ROT_G[g].lower()}{'s' if rq['contagem'][g] != 1 else ''}")
                ly -= 14
            c.setFont(F, 8); c.setFillColor(CINZA)
            c.drawString(cx + 92, ly - 2, f"{rq['conflitos']} conflito(s) no texto · {rq['duvidas']} dúvida(s)")
            yy = y - 112
            for x in rq["top"][:2]:
                c.setFillColor(COR[x["gravidade"]]); c.rect(cx + 12, yy - 22, 3, 22, stroke=0, fill=1)
                h = _p(c, esc(_frase(x["texto"], 110)), cx + 20, yy, cw - 32, fontSize=7.9, leading=10.4)
                yy -= max(h, 22) + 6
    y -= alt + 12

    # o que pedem para habilitar
    pr = r["prontidao"]
    alt = 40 * mm
    _cartao(c, M, y - alt, U, alt)
    if pr["total"]:
        _rot(c, "Documentação pronta", M + 12, y - 16)
        rx_, ry_ = M + 46, y - alt / 2 - 6
        _arco(c, rx_, ry_, 26, 0, 360, BEGE_E, 9)
        if pr["pct"]:
            _arco(c, rx_, ry_, 26, 90, -360 * pr["pct"] / 100, VERDE, 9)
        c.setFont(FB, 13); c.setFillColor(ESCURO); c.drawCentredString(rx_, ry_ - 5, f"{pr['pct']}%")
        bx = M + 96
        lin = [(k, n) for k, n in pr["por_situacao"].items() if n]
    else:
        _rot(c, "O que o edital pede para habilitar", M + 12, y - 16)
        bx = M + 12
        lin = [(x["rotulo"], x["qtd"]) for x in pr["pedidos"]]
    mx = max([n for _, n in lin] or [1])
    by = y - 34
    for k, n in lin:
        c.setFont(F, 8.5); c.setFillColor(TEXTO); c.drawString(bx, by, k)
        bw = (U - (bx - M) - 150) * n / mx
        c.setFillColor(VERDE_C if k != "Validado" else VERDE); c.roundRect(bx + 118, by - 2, max(bw, 4), 9, 3, stroke=0, fill=1)
        c.setFont(FB, 8.5); c.setFillColor(ESCURO); c.drawString(bx + 124 + bw, by, str(n))
        by -= 17
    if not pr["total"]:
        c.setFont(F, 7.5); c.setFillColor(CINZA); c.drawString(M + 12, y - alt + 9, "Quantidade de itens que o edital lista em cada grupo de exigências.")
    c.showPage(); c.save()
    return buf.getvalue()
