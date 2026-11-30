"""Análise completa em PDF, no formato de ebook (reportlab, gerado no servidor).

GET /api/participacoes/{pid}/analise.pdf

Capa → sumário → etapas numeradas (visão geral, prazos, valores e lance, análise por tema, riscos e conflitos,
documentação, próximos passos) → fontes. Gráficos: valor por item, riscos por gravidade, checklist por situação,
régua de risco do veredito. Uso interno da equipe: inclui riscos, conflitos e cálculo de lance.
"""
import io, os, re, uuid
from datetime import datetime, timedelta, timezone
from xml.sax.saxutils import escape

from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response
from reportlab.graphics.charts.barcharts import HorizontalBarChart
from reportlab.graphics.charts.piecharts import Pie
from reportlab.graphics.shapes import Circle, Drawing, Polygon, Rect, String
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (BaseDocTemplate, CondPageBreak, Flowable, Frame, KeepTogether, NextPageTemplate, PageBreak,
                                PageTemplate, Paragraph, Spacer, Table, TableStyle)
from reportlab.platypus.tableofcontents import TableOfContents

from . import db
from .auth import ip_de, usuario_atual

router = APIRouter()
BRT = timezone(timedelta(hours=-3))

# ---------- paleta (mesma do sistema) ----------
ESCURO = colors.HexColor("#123528")
VERDE = colors.HexColor("#1f4d3a")
VERDE_MEDIO = colors.HexColor("#3f7a4f")
LIMAO = colors.HexColor("#c6f36b")
BEGE = colors.HexColor("#f4f2eb")
BEGE_ESCURO = colors.HexColor("#e7e2d4")
TEXTO = colors.HexColor("#1d211e")
CINZA = colors.HexColor("#5f5d55")
LINHA = colors.HexColor("#ddd8ca")
ALTO = colors.HexColor("#b8402f")
MEDIO = colors.HexColor("#c98a1b")
BAIXO = colors.HexColor("#3f8f4e")
NIVEL_COR = {"alta": ALTO, "alto": ALTO, "media": MEDIO, "média": MEDIO, "medio": MEDIO, "médio": MEDIO, "baixa": BAIXO, "baixo": BAIXO}
FUNDO_NIVEL = {ALTO: colors.HexColor("#f8e6e2"), MEDIO: colors.HexColor("#faf0dc"), BAIXO: colors.HexColor("#e5f2e6")}

# ---------- fontes (DejaVu: acentos, setas, ≥, ★) ----------
_DIR = "/usr/share/fonts/truetype/dejavu"
if os.path.isfile(f"{_DIR}/DejaVuSans.ttf"):
    pdfmetrics.registerFont(TTFont("Sans", f"{_DIR}/DejaVuSans.ttf"))
    pdfmetrics.registerFont(TTFont("Sans-B", f"{_DIR}/DejaVuSans-Bold.ttf"))
    from reportlab.lib.fonts import addMapping
    # o pacote fonts-dejavu-core não traz itálico: <i> usa a regular
    for b, i, n in ((0, 0, "Sans"), (1, 0, "Sans-B"), (0, 1, "Sans"), (1, 1, "Sans-B")):
        addMapping("Sans", b, i, n)
    F, FB = "Sans", "Sans-B"
else:  # sem as fontes, usa as embutidas (sem setas e estrelas)
    F, FB = "Helvetica", "Helvetica-Bold"

LARG, ALT = A4
MARGEM = 20 * mm
UTIL = LARG - 2 * MARGEM


def E(st, **kw):
    base = dict(fontName=F, fontSize=10, leading=14.5, textColor=TEXTO)
    base.update(kw)
    return ParagraphStyle(st, **base)


S = {
    "corpo": E("corpo"),
    "lead": E("lead", fontSize=12.5, leading=18.5),
    "pequeno": E("pequeno", fontSize=8.5, leading=12, textColor=CINZA),
    "fonte": E("fonte", fontSize=8, leading=11, textColor=VERDE_MEDIO, fontName=F),
    "h2": E("h2", fontName=FB, fontSize=14.5, leading=19, textColor=ESCURO, spaceBefore=10, spaceAfter=6),
    "h3": E("h3", fontName=FB, fontSize=11.5, leading=15, textColor=VERDE, spaceBefore=8, spaceAfter=3),
    "item_t": E("item_t", fontName=FB, fontSize=10, leading=14),
    "celula": E("celula", fontSize=8.6, leading=11.6),
    "celula_b": E("celula_b", fontName=FB, fontSize=8.6, leading=11.6),
    "cab": E("cab", fontName=FB, fontSize=8.2, leading=11, textColor=colors.white),
    "tile_k": E("tile_k", fontSize=7.8, leading=10, textColor=CINZA),
    "tile_v": E("tile_v", fontName=FB, fontSize=13.5, leading=17, textColor=ESCURO),
    "tile_v4": E("tile_v4", fontName=FB, fontSize=11, leading=14, textColor=ESCURO),
    "tile_d": E("tile_d", fontSize=8, leading=11, textColor=CINZA),
    "capa_rot": E("capa_rot", fontName=FB, fontSize=9, leading=12, textColor=LIMAO),
    "capa_t": E("capa_t", fontName=FB, fontSize=27, leading=33, textColor=colors.white),
    "capa_s": E("capa_s", fontSize=12, leading=17, textColor=colors.HexColor("#d7e5dc")),
    "capa_m": E("capa_m", fontSize=9.5, leading=14, textColor=colors.HexColor("#cfe0d5")),
    "toc0": E("toc0", fontName=FB, fontSize=11.5, leading=22, textColor=ESCURO),
}


def esc(v):
    return escape(str(v if v is not None else "")).replace("\n", "<br/>")


def brl(v):
    if v in (None, ""):
        return "A confirmar"
    try:
        s = f"{float(v):,.2f}"
    except (TypeError, ValueError):
        return str(v)
    return "R$ " + s.replace(",", "X").replace(".", ",").replace("X", ".")


def brl_curto(v):
    v = float(v or 0)
    if v >= 1e6:
        return f"R$ {v / 1e6:.1f} mi".replace(".", ",")
    if v >= 1e3:
        return f"R$ {v / 1e3:.0f} mil"
    return f"R$ {v:.0f}"


def num(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return str(v or "")
    return f"{f:,.0f}".replace(",", ".") if f == int(f) else f"{f:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def data_br(v, hora=True):
    if not v:
        return "A confirmar"
    try:
        d = v if isinstance(v, datetime) else datetime.fromisoformat(str(v))
    except ValueError:
        return str(v)
    if d.tzinfo:
        d = d.astimezone(BRT)
    return d.strftime("%d/%m/%Y às %H:%M") if hora and (d.hour or d.minute) else d.strftime("%d/%m/%Y")


def P(txt, st="corpo"):
    return Paragraph(txt, S[st] if isinstance(st, str) else st)


# ---------- peças visuais ----------
class Etapa(Flowable):
    """Abertura de etapa: faixa verde-escura, número em círculo limão, título e subtítulo. Entra no sumário."""

    def __init__(self, n, titulo, sub=""):
        super().__init__()
        self.n, self.titulo, self.sub = n, titulo, sub
        self.toc = f"{n:02d} · {titulo}"

    def wrap(self, w, h):
        self.w = w
        return w, 78

    def draw(self):
        c = self.canv
        c.setFillColor(ESCURO)
        c.roundRect(0, 0, self.w, 70, 14, stroke=0, fill=1)
        c.saveState()
        p = c.beginPath()
        p.roundRect(0, 0, self.w, 70, 14)
        c.clipPath(p, stroke=0, fill=0)
        c.setFillColor(colors.Color(0.78, 0.95, 0.42, alpha=0.12))
        c.circle(self.w - 30, 70, 60, stroke=0, fill=1)
        c.restoreState()
        c.setFillColor(LIMAO)
        c.circle(42, 35, 22, stroke=0, fill=1)
        c.setFillColor(ESCURO)
        c.setFont(FB, 15)
        c.drawCentredString(42, 30, f"{self.n:02d}")
        c.setFillColor(colors.white)
        c.setFont(FB, 17)
        c.drawString(78, 40, self.titulo)
        if self.sub:
            c.setFillColor(colors.HexColor("#cfe0d5"))
            c.setFont(F, 9)
            c.drawString(78, 23, self.sub[:110])


class Regua(Flowable):
    """Régua de risco (baixo · médio · alto) com marcador no nível do veredito."""

    def __init__(self, risco):
        super().__init__()
        r = (risco or "").lower()
        self.pos = {"baixo": 0, "baixa": 0, "medio": 1, "médio": 1, "media": 1, "média": 1, "alto": 2, "alta": 2}.get(r)

    def wrap(self, w, h):
        self.w = min(w, 300)
        return self.w, 42

    def draw(self):
        c, seg = self.canv, self.w / 3
        for i, (cor, rot) in enumerate(((BAIXO, "Baixo"), (MEDIO, "Médio"), (ALTO, "Alto"))):
            c.setFillColor(cor if self.pos == i else colors.Color(cor.red, cor.green, cor.blue, alpha=0.28))
            c.roundRect(i * seg + 2, 14, seg - 4, 10, 5, stroke=0, fill=1)
            c.setFillColor(TEXTO if self.pos == i else CINZA)
            c.setFont(FB if self.pos == i else F, 8)
            c.drawCentredString(i * seg + seg / 2, 2, rot)
        if self.pos is not None:
            x = self.pos * seg + seg / 2
            c.setFillColor(TEXTO)
            p = c.beginPath()
            p.moveTo(x - 5, 34); p.lineTo(x + 5, 34); p.lineTo(x, 26); p.close()
            c.drawPath(p, stroke=0, fill=1)


def tabela(linhas, larguras, cabecalho=True, zebra=True, alinhar_dir=()):
    t = Table(linhas, colWidths=larguras, repeatRows=1 if cabecalho else 0)
    est = [("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 6), ("RIGHTPADDING", (0, 0), (-1, -1), 6),
           ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5), ("LINEBELOW", (0, 0), (-1, -1), 0.4, LINHA)]
    if cabecalho:
        est += [("BACKGROUND", (0, 0), (-1, 0), VERDE), ("LINEBELOW", (0, 0), (-1, 0), 0, VERDE)]
    if zebra:
        for i in range(1 if cabecalho else 0, len(linhas)):
            if i % 2 == 0:
                est.append(("BACKGROUND", (0, i), (-1, i), colors.HexColor("#faf8f3")))
    for col in alinhar_dir:
        est.append(("ALIGN", (col, 0), (col, -1), "RIGHT"))
    t.setStyle(TableStyle(est))
    return t


def cab(*txts):
    return [P(esc(t), "cab") for t in txts]


def caixa(conteudo, fundo=BEGE, borda=None, largura=UTIL, pad=10):
    t = Table([[conteudo]], colWidths=[largura])
    est = [("BACKGROUND", (0, 0), (-1, -1), fundo), ("ROUNDEDCORNERS", [10, 10, 10, 10]),
           ("LEFTPADDING", (0, 0), (-1, -1), pad + 2), ("RIGHTPADDING", (0, 0), (-1, -1), pad), ("TOPPADDING", (0, 0), (-1, -1), pad),
           ("BOTTOMPADDING", (0, 0), (-1, -1), pad)]
    if borda:
        est.append(("LINEBEFORE", (0, 0), (0, -1), 3.5, borda))
    t.setStyle(TableStyle(est))
    return t


def alerta(texto, nivel="medio", titulo=None):
    cor = NIVEL_COR.get((nivel or "").lower(), MEDIO)
    rot = {ALTO: "Atenção alta", MEDIO: "Atenção", BAIXO: "Observação"}[cor]
    conteudo = [P(f'<font name="{FB}" color="{cor.hexval().replace("0x", "#")}">{esc(titulo or rot)}</font>', "corpo"), P(esc(texto), "corpo")]
    return caixa(conteudo, fundo=FUNDO_NIVEL[cor], borda=cor)


def cartoes(tiles, colunas=2):
    """Indicadores em cartões (k = rótulo, v = valor, d = detalhe)."""
    if not tiles:
        return Spacer(1, 0)
    w = (UTIL - (colunas - 1) * 8) / colunas
    celulas = []
    for t in tiles:
        inner = Table([[P(esc(t.get("k", "")).upper(), "tile_k")], [P(esc(t.get("v", "")), "tile_v" if colunas < 4 else S["tile_v4"])], [P(esc(t.get("d", "")), "tile_d")]],
                      colWidths=[w])
        inner.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), BEGE), ("ROUNDEDCORNERS", [10, 10, 10, 10]),
                                   ("LEFTPADDING", (0, 0), (-1, -1), 12), ("RIGHTPADDING", (0, 0), (-1, -1), 10),
                                   ("TOPPADDING", (0, 0), (0, 0), 10), ("BOTTOMPADDING", (0, -1), (-1, -1), 10),
                                   ("TOPPADDING", (0, 1), (-1, -1), 2), ("BOTTOMPADDING", (0, 0), (-1, -2), 2)]))
        celulas.append(inner)
    linhas = [celulas[i:i + colunas] + [""] * (colunas - len(celulas[i:i + colunas])) for i in range(0, len(celulas), colunas)]
    grade = Table(linhas, colWidths=[w + (8 if i < colunas - 1 else 0) for i in range(colunas)])
    grade.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 8), ("TOPPADDING", (0, 0), (-1, -1), 0),
                               ("BOTTOMPADDING", (0, 0), (-1, -1), 8), ("VALIGN", (0, 0), (-1, -1), "TOP"), ("RIGHTPADDING", (-1, 0), (-1, -1), 0)]))
    return grade


def grafico_barras(rotulos, valores, titulo, formato=brl_curto, cor=VERDE):
    """Barras horizontais com o valor no fim de cada barra."""
    if not valores or not any(valores):
        return Spacer(1, 0)
    n = len(valores)
    h = 26 * n + 34
    d = Drawing(UTIL, h)
    d.add(String(0, h - 12, titulo, fontName=FB, fontSize=9.5, fillColor=ESCURO))
    ch = HorizontalBarChart()
    ch.x, ch.y, ch.width, ch.height = 165, 8, UTIL - 240, h - 30
    ch.data = [list(reversed(valores))]
    ch.categoryAxis.categoryNames = [r[:34] + ("…" if len(r) > 34 else "") for r in reversed(rotulos)]
    ch.categoryAxis.labels.fontName, ch.categoryAxis.labels.fontSize = F, 8
    ch.categoryAxis.labels.boxAnchor, ch.categoryAxis.labels.dx = "e", -6
    ch.categoryAxis.strokeColor = LINHA
    ch.categoryAxis.visibleTicks = 0
    ch.valueAxis.visible = 0
    ch.valueAxis.valueMin = 0
    ch.valueAxis.valueMax = max(valores) * 1.02
    ch.bars[0].fillColor, ch.bars[0].strokeColor = cor, None
    ch.barWidth, ch.groupSpacing = 12, 10
    ch.barLabelFormat = formato
    ch.barLabels.fontName, ch.barLabels.fontSize = FB, 8
    ch.barLabels.boxAnchor, ch.barLabels.dx = "w", 5
    ch.barLabels.fillColor = TEXTO
    d.add(ch)
    return d


def grafico_pizza(fatias, titulo):
    """Rosca com legenda: fatias = [(rótulo, valor, cor)]."""
    fatias = [f for f in fatias if f[1]]
    if not fatias:
        return Spacer(1, 0)
    h = 140
    d = Drawing(UTIL, h)
    d.add(String(0, h - 12, titulo, fontName=FB, fontSize=9.5, fillColor=ESCURO))
    pz = Pie()
    pz.x, pz.y, pz.width, pz.height = 10, 6, 108, 108
    pz.data = [f[1] for f in fatias]
    pz.labels = None
    pz.innerRadiusFraction = 0.58
    pz.slices.strokeColor, pz.slices.strokeWidth = colors.white, 2
    for i, f in enumerate(fatias):
        pz.slices[i].fillColor = f[2]
    d.add(pz)
    total = sum(f[1] for f in fatias)
    d.add(String(64, 56, str(total), fontName=FB, fontSize=18, fillColor=ESCURO, textAnchor="middle"))
    d.add(String(64, 44, "no total", fontName=F, fontSize=7.5, fillColor=CINZA, textAnchor="middle"))
    for i, (rot, v, cor) in enumerate(fatias):
        y = h - 38 - i * 20
        d.add(Rect(150, y, 10, 10, fillColor=cor, strokeColor=None, rx=2, ry=2))
        d.add(String(167, y + 1.5, f"{rot}: {v}  ({round(100 * v / total)}%)", fontName=F, fontSize=9, fillColor=TEXTO))
    return d


def linha_tempo(eventos):
    """Eventos em sequência: marcador, rótulo/quando e descrição."""
    if not eventos:
        return Spacer(1, 0)
    linhas = []
    for ev in eventos:
        cor = ALTO if ev.get("vencido") else VERDE
        dot = Drawing(16, 14)
        dot.add(Circle(8, 7, 5, fillColor=cor, strokeColor=colors.white, strokeWidth=1.5))
        q = str(ev.get("quando", ""))
        quando = esc(data_br(q) if re.match(r"^\d{4}-\d{2}-\d{2}", q) else q)
        extra = ' <font color="#b8402f">· vencido</font>' if ev.get("vencido") else ""
        linhas.append([dot, [P(f"<b>{esc(ev.get('rotulo', ''))}</b>", "corpo"), P(quando + extra, "pequeno")], P(esc(ev.get("d", "")), "celula")])
    t = Table(linhas, colWidths=[22, 150, UTIL - 172])
    t.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEAFTER", (0, 0), (0, -1), 1.2, BEGE_ESCURO),
                           ("LEFTPADDING", (0, 0), (0, -1), 0), ("RIGHTPADDING", (0, 0), (0, -1), 3),
                           ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 8)]))
    return t


def lista_itens(itens, numerada=True):
    out = []
    for i, it in enumerate(itens, 1):
        if isinstance(it, str):
            out.append(P(f"• {esc(it)}"))
            continue
        cab_ = f"{i:02d} · " if numerada else ""
        partes = [P(f'<font color="#3f7a4f">{cab_}</font><b>{esc(it.get("t", ""))}</b>', "item_t")]
        if it.get("d"):
            partes.append(P(esc(it["d"])))
        if it.get("trecho"):
            partes.append(P(f'<i>“{esc(it["trecho"])}”</i>{" ✓ trecho conferido" if it.get("verificado") else ""}', "pequeno"))
        if it.get("fonte"):
            partes.append(P(f"Fonte: {esc(it['fonte'])}", "fonte"))
        partes.append(Spacer(1, 6))
        out.append(KeepTogether(partes))
    return out


# ---------- páginas ----------
def _capa(c, doc):
    c.saveState()
    c.setFillColor(ESCURO)
    c.rect(0, 0, LARG, ALT, stroke=0, fill=1)
    c.setFillColor(colors.Color(0.25, 0.48, 0.31, alpha=0.55))
    c.circle(LARG + 20, ALT - 40, 260, stroke=0, fill=1)
    c.setFillColor(colors.Color(0.78, 0.95, 0.42, alpha=0.16))
    c.circle(LARG - 60, ALT - 120, 140, stroke=0, fill=1)
    c.setStrokeColor(colors.Color(1, 1, 1, alpha=0.14))
    c.setLineWidth(1)
    c.circle(LARG - 40, 140, 190, stroke=1, fill=0)
    c.setFillColor(LIMAO)
    c.rect(MARGEM, 58, 46, 4, stroke=0, fill=1)
    c.setFillColor(colors.Color(1, 1, 1, alpha=0.7))
    c.setFont(F, 8.5)
    c.drawString(MARGEM, 42, doc.olivia["rodape_capa"])
    c.restoreState()


def _pagina(c, doc):
    c.saveState()
    c.setFillColor(ESCURO)
    c.rect(0, ALT - 9 * mm, LARG, 9 * mm, stroke=0, fill=1)
    c.setFillColor(LIMAO)
    c.circle(MARGEM + 3, ALT - 4.5 * mm, 2.6, stroke=0, fill=1)
    c.setFillColor(colors.white)
    c.setFont(FB, 8)
    c.drawString(MARGEM + 11, ALT - 5.6 * mm, "OLIVIA · ANÁLISE DO EDITAL")
    c.setFont(F, 8)
    c.drawRightString(LARG - MARGEM, ALT - 5.6 * mm, doc.olivia["cabecalho"])
    c.setStrokeColor(LINHA)
    c.setLineWidth(0.5)
    c.line(MARGEM, 14 * mm, LARG - MARGEM, 14 * mm)
    c.setFillColor(CINZA)
    c.setFont(F, 7.5)
    c.drawString(MARGEM, 9.5 * mm, doc.olivia["rodape"])
    c.setFont(FB, 8.5)
    c.setFillColor(ESCURO)
    c.drawRightString(LARG - MARGEM, 9.5 * mm, str(doc.page))
    c.restoreState()


class Livro(BaseDocTemplate):
    def afterFlowable(self, fl):
        if isinstance(fl, Etapa):
            chave = f"etapa{fl.n}"
            self.canv.bookmarkPage(chave)
            self.canv.addOutlineEntry(fl.toc, chave, 0)
            self.notify("TOCEntry", (0, fl.toc, self.page, chave))


# ---------- montagem ----------
def montar(p, dados, exig, tarefas, achados, cliente_logo=None):
    ide = dados.get("identificacao") or {}
    jul = dados.get("julgamento") or {}
    numero = p["numero"] or ide.get("numero") or ""
    modalidade = (p["modalidade"] or ide.get("modalidade") or "Edital").capitalize()
    titulo = dados.get("titulo_curto") or p["objeto_curto"] or p["objeto"] or f"Edital {numero}"
    agora = datetime.now(BRT)
    buf = io.BytesIO()
    doc = Livro(buf, pagesize=A4, leftMargin=MARGEM, rightMargin=MARGEM, topMargin=18 * mm, bottomMargin=20 * mm,
                title=f"Análise · {modalidade} {numero}", author="Olivia", subject=titulo, creator="Olivia")
    doc.olivia = {"cabecalho": f"{modalidade} {numero} · {p['cliente']}"[:80],
                  "rodape": f"Gerado em {agora.strftime('%d/%m/%Y %H:%M')} · uso interno · confira sempre o edital original",
                  "rodape_capa": f"Gerado pela Olivia em {agora.strftime('%d/%m/%Y às %H:%M')} · documento interno"}
    capa_frame = Frame(MARGEM, 80, UTIL, ALT - 80 - 40 * mm, id="capa", showBoundary=0)
    frame = Frame(MARGEM, 20 * mm, UTIL, ALT - 20 * mm - 16 * mm, id="corpo")
    doc.addPageTemplates([PageTemplate("capa", [capa_frame], onPage=_capa), PageTemplate("conteudo", [frame], onPage=_pagina)])

    st = []
    # ---- capa ----
    st += [P("OLIVIA · ANÁLISE COMPLETA DO EDITAL", "capa_rot"), Spacer(1, 14), P(esc(titulo), "capa_t"), Spacer(1, 12),
           P(f"{esc(modalidade)} {esc(numero)} · {esc(p['orgao'] or ide.get('orgao') or '')}", "capa_s"), Spacer(1, 26)]
    vered = jul.get("veredito") or {}
    meta = [("Cliente", p["cliente"]), ("Abertura da sessão", data_br(p["sessao_em"])),
            ("Valor de referência", "Sigiloso" if p.get("sigiloso") and not p.get("valor_referencia_centavos") else
             brl((p.get("valor_referencia_centavos") or 0) / 100) if p.get("valor_referencia_centavos") else "A confirmar"),
            ("Situação", p["situacao"]),
            ("Veredito", (vered.get("nivel") or "a avaliar").replace("_", " ").capitalize() + (f" · risco {vered['risco']}" if vered.get("risco") else ""))]
    capa_tab = Table([[P(f'<font color="#c6f36b">{esc(k.upper())}</font>', "capa_m"), P(f"<b>{esc(v)}</b>", "capa_s")] for k, v in meta],
                     colWidths=[120, UTIL - 120])
    capa_tab.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.5, colors.Color(1, 1, 1, alpha=0.18)),
                                  ("TOPPADDING", (0, 0), (-1, -1), 7), ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
                                  ("LEFTPADDING", (0, 0), (-1, -1), 0), ("VALIGN", (0, 0), (-1, -1), "MIDDLE")]))
    st += [capa_tab, NextPageTemplate("conteudo"), PageBreak()]

    if not dados or set(dados.keys()) <= {"legado"}:
        st += [Etapa(1, "Análise não disponível", "Edital importado do sistema anterior"), Spacer(1, 10),
               P("Este edital veio do sistema anterior e não tem a análise estruturada do robô. "
                 "Peça o reprocessamento na tela de Recebidos para gerar a análise completa, ou consulte o link do sistema anterior.", "lead")]
        doc.multiBuild(st)
        return buf.getvalue()

    # ---- sumário ----
    toc = TableOfContents(dotsMinLevel=0)
    toc.levelStyles = [S["toc0"]]
    st += [P("Sumário", "h2"), Spacer(1, 4),
           P("Cada etapa responde a uma pergunta: vale disputar, até quando agir, quanto vale, o que o edital pede, onde estão os riscos "
             "e o que falta fazer.", "pequeno"), Spacer(1, 10), toc, PageBreak()]

    # ---- 1 · visão geral ----
    st += [Etapa(1, "Visão geral", "O que é, quanto vale e se vale disputar"), Spacer(1, 12)]
    if dados.get("lead"):
        st += [P(esc(dados["lead"]), "lead"), Spacer(1, 12)]
    st += [cartoes(dados.get("tiles") or []), Spacer(1, 6)]
    if vered:
        cor = NIVEL_COR.get((vered.get("risco") or "").lower(), MEDIO)
        bloco = [P(f'<font name="{FB}" size="12" color="{cor.hexval().replace("0x", "#")}">Veredito: '
                   f'{esc((vered.get("nivel") or "").replace("_", " ").capitalize())}</font>', "corpo"), Spacer(1, 4),
                 Regua(vered.get("risco")), Spacer(1, 6), P(esc(vered.get("txt", "")))]
        st += [KeepTogether(caixa(bloco, fundo=FUNDO_NIVEL[cor], borda=cor)), Spacer(1, 10)]
    if jul.get("parecer"):
        st += [P("Parecer", "h3"), P(esc(jul["parecer"])), Spacer(1, 6)]
    if jul.get("cuidados"):
        st += [P("Os cuidados que mais pesam", "h3")]
        st += lista_itens(jul["cuidados"])
    tri = dados.get("triagem") or {}
    if tri.get("tipo"):
        st += [Spacer(1, 4), caixa(P(f"<b>Tipo de contratação: {esc(tri['tipo'])}.</b> {esc(tri.get('motivo', ''))}", "celula"))]

    # ---- 2 · prazos ----
    pz = dados.get("prazos") or {}
    st += [PageBreak(), Etapa(2, "Prazos e datas", "Até quando pedir esclarecimento, impugnar e disputar"), Spacer(1, 12)]
    evs = []
    for k, rot in (("prazo_esclarecimento", "Pedido de esclarecimento"), ("prazo_impugnacao", "Impugnação")):
        x = pz.get(k) or {}
        if x:
            evs.append({"rotulo": rot, "quando": f"até {data_br(x.get('data_limite'), False)}", "vencido": x.get("vencido"),
                        "d": f"{x.get('regra_no_edital', '')} (item {x.get('item', '?')}, p. {x.get('pagina', '?')}; {x.get('dias_uteis', '?')} dias úteis)"})
    evs.append({"rotulo": "Abertura da sessão", "quando": data_br(pz.get("sessao_em") or p["sessao_em"]),
                "d": f"{ide.get('plataforma') or ''} · modo {ide.get('modo_disputa') or (dados.get('lance') or {}).get('modo', '') or 'a confirmar'}"})
    if p.get("data_disputa"):
        evs.append({"rotulo": "Disputa registrada", "quando": data_br(p["data_disputa"]), "d": ""})
    st += [linha_tempo(evs)]
    if pz.get("obs"):
        st += [Spacer(1, 4), P(f"Observação: {esc(pz['obs'])}", "pequeno")]
    for s_ in dados.get("secoes") or []:
        for b in s_.get("blocos") or []:
            if b.get("tipo") == "linha_tempo":
                st += [P(esc(b.get("titulo") or "Linha do tempo"), "h3"), linha_tempo(b.get("eventos") or [])]

    # ---- 3 · valores, itens e lance ----
    val, pl, lance = dados.get("valores") or {}, dados.get("planilha") or {}, dados.get("lance") or {}
    st += [PageBreak(), Etapa(3, "Valores, itens e lance", "Quanto vale cada parte e as regras da disputa"), Spacer(1, 12)]
    tiles = [{"k": "Valor de referência", "v": "Sigiloso" if val.get("sigiloso") else brl(val.get("referencia")), "d": "Edital"},
             {"k": "Soma dos itens", "v": brl(val.get("soma_itens") or pl.get("soma_estimada")),
              "d": "Confere com a referência" if pl.get("soma_confere") else "Conferir soma"},
             {"k": "Vigência", "v": f"{val['vigencia_meses']} meses" if val.get("vigencia_meses") else "A confirmar", "d": ""},
             {"k": "Itens", "v": str(len(pl.get("itens") or [])) if isinstance(pl.get("itens"), list) else "—", "d": "na planilha do edital"}]
    st += [cartoes(tiles, 2), Spacer(1, 6)]
    itens = pl.get("itens") if isinstance(pl.get("itens"), list) else []
    if itens:
        st += [grafico_barras([f"Item {i.get('item', '')} {i.get('descricao') or ''}" for i in itens[:14]],
                              [float(i.get("preco_total") or 0) for i in itens[:14]], "Valor estimado por item"), Spacer(1, 10)]
        linhas = [cab("Item", "Descrição", "Qtd.", "Unitário", "Total")]
        for i in itens[:60]:
            linhas.append([P(esc(i.get("item", "")), "celula"), P(esc(i.get("descricao") or i.get("especificacao") or ""), "celula"),
                           P(num(i.get("quantidade")), "celula"), P(brl(i.get("preco_unitario")), "celula"), P(brl(i.get("preco_total")), "celula_b")])
        st += [tabela(linhas, [34, UTIL - 34 - 52 - 74 - 104, 52, 74, 104], alinhar_dir=(2, 3, 4))]
        if len(itens) > 60:
            st += [P(f"Mais {len(itens) - 60} itens na planilha do edital (baixe em Análise completa → Planilha).", "pequeno")]
    srv = dados.get("servico")
    if isinstance(srv, dict) and any(v not in (None, "", []) for v in srv.values()):
        st += [P("Serviço: custos e regras", "h3")]
        nomes = {"bdi": "BDI", "cct": "Convenção coletiva", "postos": "Postos", "repactuacao": "Repactuação", "vigencia_meses": "Vigência (meses)",
                 "planilha_custos": "Planilha de custos"}
        st += [tabela([[P(esc(nomes.get(k, k)), "celula_b"), P(esc(", ".join(map(str, v)) if isinstance(v, list) else v), "celula")]
                       for k, v in srv.items() if v not in (None, "", [])], [130, UTIL - 130], cabecalho=False)]
    if lance:
        iv = lance.get("intervalo_minimo") or {}
        regras = [("Modo de disputa", (lance.get("modo") or "").replace("_", " e ")), ("Disputa", (lance.get("disputa") or "").replace("_", " ")),
                  ("Intervalo mínimo", (brl(iv.get("valor")) if iv.get("tipo") == "brl" else f"{iv.get('valor')}%") + (f" ({iv['fonte']})" if iv.get("fonte") else "") if iv.get("valor") is not None else None),
                  ("Exclusivo ME/EPP", "Sim" if lance.get("exclusivo_me_epp") else "Não"),
                  ("Inexequibilidade", f"abaixo de {lance['inexequibilidade_pct']}% do estimado ({lance.get('inexequibilidade_fonte') or 'edital'})" if lance.get("inexequibilidade_pct") else None),
                  ("Garantia da proposta", f"{lance['garantia_proposta_pct']}%" if lance.get("garantia_proposta_pct") else "Não exigida"),
                  ("Garantia do contrato", f"{lance['garantia_contrato_pct']}%" if lance.get("garantia_contrato_pct") else "Não exigida")]
        st += [P("Regras do lance", "h3"), tabela([[P(esc(k), "celula_b"), P(esc(v), "celula")] for k, v in regras if v], [130, UTIL - 130], cabecalho=False)]
        if lance.get("obs"):
            st += [Spacer(1, 6), caixa(P(esc(lance["obs"]), "celula"))]
    calc = p.get("calculo") or {}
    usados = {k: v for k, v in calc.items() if str(v or "").strip() and k not in ("passoTipo", "base", "qtd")}
    if usados:
        nomes = {"teto": "Teto (R$)", "custo": "Custo (R$)", "imp": "Impostos (%)", "desp": "Despesas (%)", "marg": "Margem (%)", "lance": "Lance planejado (R$)",
                 "ini": "Lance inicial (R$)", "passo": "Passo do lance", "inex": "Limite de inexequibilidade (%)"}
        st += [P("Simulação do lance (calculadora da equipe)", "h3"),
               tabela([[P(esc(nomes.get(k, k)), "celula_b"), P(esc(v) + (" %" if k == "passo" and calc.get("passoTipo") == "pct" else ""), "celula")]
                       for k, v in usados.items()], [180, UTIL - 180], cabecalho=False)]

    # ---- 4 · análise por tema ----
    secoes = dados.get("secoes") or []
    if secoes:
        st += [PageBreak(), Etapa(4, "O que o edital pede", "Tema por tema, com a fonte de cada ponto"), Spacer(1, 10)]
        for k, s_ in enumerate(secoes, 1):
            st += [CondPageBreak(120), P(f'<font color="#3f7a4f">4.{k}</font>  {esc(s_.get("titulo", ""))}', "h2")]
            if s_.get("tag"):
                st += [P(f"Base: {esc(s_['tag'])}", "fonte")]
            if s_.get("resumo"):
                st += [Spacer(1, 4), caixa(P(esc(s_["resumo"]), "corpo")), Spacer(1, 8)]
            for b in s_.get("blocos") or []:
                t = b.get("tipo")
                if t == "lista":
                    st += lista_itens(b.get("itens") or [])
                elif t == "alerta":
                    st += [alerta(b.get("texto", ""), b.get("nivel")), Spacer(1, 8)]
                elif t == "barras":
                    dd = b.get("dados") or []
                    if itens and (b.get("unidade") or "").startswith("R$"):
                        continue  # o mesmo gráfico já está na etapa 3
                    fmt = brl_curto if (b.get("unidade") or "").startswith("R$") else (lambda v: num(v))
                    st += [grafico_barras([x.get("rotulo", "") for x in dd], [float(x.get("valor") or 0) for x in dd], b.get("titulo") or "", fmt), Spacer(1, 8)]
                elif t == "tabela":
                    ls = b.get("linhas") or []
                    if ls:
                        ncol = max(len(r) for r in ls)
                        cabecalho = b.get("colunas") or b.get("cabecalho")
                        corpo = [[P(esc(c_), "celula") for c_ in r] + [""] * (ncol - len(r)) for r in ls]
                        larg = [UTIL / ncol] * ncol
                        if ncol == 4:
                            larg = [36, 105, UTIL - 36 - 105 - 100, 100]
                        st += [tabela(([cab(*cabecalho)] if cabecalho else []) + corpo, larg, cabecalho=bool(cabecalho)), Spacer(1, 8)]
                elif t == "linha_tempo":
                    continue  # já na etapa 2
    # ---- 5 · riscos e conflitos ----
    riscos, confl, nao = jul.get("riscos") or [], jul.get("conflitos") or [], jul.get("nao_encontrado") or []
    st += [PageBreak(), Etapa(5, "Riscos e conflitos", "O que pode eliminar, encarecer ou travar a participação"), Spacer(1, 10)]
    cont = {"alta": 0, "media": 0, "baixa": 0}
    for r in riscos:
        g = (r.get("gravidade") or "media").lower().replace("é", "e")
        cont[g if g in cont else "media"] += 1
    st += [grafico_pizza([("Gravidade alta", cont["alta"], ALTO), ("Gravidade média", cont["media"], MEDIO), ("Gravidade baixa", cont["baixa"], BAIXO)],
                         "Riscos por gravidade"), Spacer(1, 8)]
    ordem = {"alta": 0, "media": 1, "média": 1, "baixa": 2}
    for r in sorted(riscos, key=lambda r: ordem.get((r.get("gravidade") or "").lower(), 1)):
        g = (r.get("gravidade") or "media").lower()
        rot = {"alta": "Risco alto", "media": "Risco médio", "média": "Risco médio", "baixa": "Risco baixo"}.get(g, "Risco")
        st += [KeepTogether([alerta(r.get("risco", ""), g, rot + (f" · {r['fonte']}" if r.get("fonte") else "")), Spacer(1, 6)])]
    if confl:
        st += [CondPageBreak(140), P("Conflitos entre trechos do edital", "h2"),
               P("Pontos em que o edital diz uma coisa num lugar e outra em outro. Bons candidatos a pedido de esclarecimento ou impugnação.", "pequeno"), Spacer(1, 6)]
        linhas = [cab("Trecho A", "Trecho B", "O que não bate")]
        for x in confl:
            linhas.append([P(esc(x.get("item_a", "")), "celula_b"), P(esc(x.get("item_b", "")), "celula"), P(esc(x.get("descricao", "")), "celula")])
        st += [tabela(linhas, [80, 110, UTIL - 190])]
    if nao:
        st += [CondPageBreak(100), P("O que o edital não informa", "h2")]
        st += [P(f"• {esc(x if isinstance(x, str) else x.get('d') or x.get('t') or '')}") for x in nao]
    if achados:
        st += [CondPageBreak(100), P("Achados registrados pela equipe", "h2")]
        linhas = [cab("Achado", "Impacto", "Encaminhamento")]
        for a in achados:
            linhas.append([P(f"<b>{esc(a['titulo'])}</b><br/>{esc(a.get('referencias') or '')}", "celula"), P(esc(a.get("impacto") or ""), "celula"),
                           P(esc(a.get("encaminhamento") or a.get("triagem") or ""), "celula")])
        st += [tabela(linhas, [UTIL - 70 - 150, 70, 150])]

    # ---- 6 · documentação ----
    st += [PageBreak(), Etapa(6, "Documentação e checklist", "O que precisa ser entregue e em que pé está"), Spacer(1, 10)]
    if exig:
        por = {}
        for x in exig:
            por[x["situacao"]] = por.get(x["situacao"], 0) + 1
        cores = {"Validado": BAIXO, "Enviado": VERDE_MEDIO, "Em análise": MEDIO, "Faltando": ALTO, "Não aplicável": colors.HexColor("#9a988f")}
        ordem_s = sorted(por.items(), key=lambda kv: -kv[1])
        st += [grafico_pizza([(k, v, cores.get(k, VERDE)) for k, v in ordem_s], f"Checklist: {len(exig)} exigências por situação"), Spacer(1, 8)]
        linhas = [cab("Exigência", "Referência", "Situação")]
        for x in exig:
            cor = cores.get(x["situacao"], CINZA).hexval().replace("0x", "#")
            linhas.append([P(("<b>Obrigatória.</b> " if x.get("obrigatoria") else "") + esc(x["nome"]), "celula"), P(esc(x.get("referencia") or ""), "celula"),
                           P(f'<font color="{cor}"><b>{esc(x["situacao"])}</b></font>', "celula")])
        st += [tabela(linhas, [UTIL - 110 - 80, 110, 80])]
    else:
        st += [P("Nenhuma exigência cadastrada no checklist desta participação.", "pequeno")]
    if dados.get("declaracoes"):
        st += [CondPageBreak(120), P("Declarações exigidas", "h2")]
        st += lista_itens(dados["declaracoes"])

    # ---- 7 · próximos passos ----
    st += [PageBreak(), Etapa(7, "Próximos passos", "Prazos internos e oficiais ainda abertos"), Spacer(1, 10)]
    abertas = [t for t in tarefas if not t.get("concluida_em") and not t.get("cancelada_em")]
    if abertas:
        agora_utc = datetime.now(timezone.utc)
        linhas = [cab("Tarefa", "Tipo", "Responsável", "Vence")]
        for t in abertas:
            atras = t.get("vence_em") and t["vence_em"] < agora_utc
            linhas.append([P(esc(t["nome"]) + (f'<br/><font color="#3f7a4f" size="7.5">{esc(t["fonte"])}</font>' if t.get("fonte") else ""), "celula"),
                           P(esc(t.get("tipo") or ""), "celula"), P(esc(t.get("responsavel_nome") or "—"), "celula"),
                           P((f'<font color="#b8402f"><b>{data_br(t["vence_em"])} · atrasada</b></font>' if atras else data_br(t.get("vence_em"))), "celula")])
        st += [tabela(linhas, [UTIL - 70 - 90 - 110, 70, 90, 110])]
    else:
        st += [P("Nenhuma tarefa aberta.", "pequeno")]
    feitas = len([t for t in tarefas if t.get("concluida_em")])
    st += [Spacer(1, 10), cartoes([{"k": "Tarefas abertas", "v": str(len(abertas)), "d": ""}, {"k": "Concluídas", "v": str(feitas), "d": ""},
                                   {"k": "Exigências validadas", "v": f"{len([x for x in exig if x['situacao'] == 'Validado'])} de {len(exig)}", "d": ""}], 3)]

    # ---- fontes ----
    st += [Spacer(1, 16), P("De onde vêm estas informações", "h2")]
    docs_ = dados.get("documentos") or []
    conf = dados.get("conferencia") or {}
    linhas = [cab("Documento lido", "Páginas", "Caracteres")] + [[P(esc(d_.get("documento", "")), "celula"), P(num(d_.get("paginas")), "celula"),
                                                                    P(num(d_.get("caracteres")), "celula")] for d_ in docs_]
    if docs_:
        st += [tabela(linhas, [UTIL - 140, 60, 80], alinhar_dir=(1, 2))]
    if conf:
        st += [Spacer(1, 6), P(f"Conferência automática: {conf.get('trechos_ok', 0)} trecho(s) citado(s) conferido(s) no texto original; "
                               f"{conf.get('trechos_nao_achados', 0)} não encontrado(s)."
                               + (" O texto do edital foi cortado na leitura; confira os anexos." if conf.get("texto_cortado") else ""), "pequeno")]
    st += [Spacer(1, 6), P(f"Análise gerada em {data_br(dados.get('gerado_em'))}. A análise é um apoio: a palavra final é sempre o edital publicado "
                           "e seus anexos.", "pequeno")]
    doc.multiBuild(st)
    return buf.getvalue()


@router.get("/api/participacoes/{pid}/analise.pdf")
def analise_pdf(request: Request, pid: uuid.UUID, u=Depends(usuario_atual)):
    from .ficha import _part
    with db.conn() as c:
        p = _part(c, pid)
        extra = c.execute("select e.valor_referencia_centavos, e.sigiloso from editais e join participacoes p on p.edital_id=e.id where p.id=%s", (pid,)).fetchone()
        p = {**p, **(extra or {})}
        v = c.execute("select dados from edital_versoes where id=%s", (p["versao_id"],)).fetchone() if p["versao_id"] else None
        exig = c.execute("select nome, referencia, obrigatoria, situacao from exigencias where participacao_id=%s and excluido_em is null order by ordem, criado_em",
                         (pid,)).fetchall()
        tarefas = c.execute("select nome, tipo, responsavel_nome, vence_em, fonte, concluida_em, cancelada_em from tarefas "
                            "where participacao_id=%s and excluido_em is null order by vence_em", (pid,)).fetchall()
        achados = c.execute("select titulo, referencias, impacto, encaminhamento, triagem from achados where participacao_id=%s and excluido_em is null "
                            "order by case impacto when 'Alto' then 0 when 'Médio' then 1 else 2 end, criado_em", (pid,)).fetchall()
        db.historico(c, u["id"], "participacao", pid, "analise_pdf_gerada", ip=ip_de(request))
    pdf = montar(p, (v or {}).get("dados") or {}, exig, tarefas, achados)
    nome = re.sub(r"[^A-Za-z0-9._-]+", "-", f"analise-{p['numero'] or 'edital'}-{p['cliente']}")[:80].strip("-") + ".pdf"
    return Response(pdf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="{nome}"', "Cache-Control": "no-store"})
