"""Resumo para o cliente: página própria e PDF com o mesmo HTML (WeasyPrint).

Os 18 campos que o cliente leigo precisa para decidir. Origem dos dados, nesta ordem:
1. saida/resumo_cliente.json do robô (etapa com Opus: consolida os fatos conferidos em linguagem simples);
2. sem ela, os fatos conferidos (fatos_verificados.json), primeiro valor com citação;
3. sem robô (edital importado), os dados cadastrados na Olivia.
Datas, dias restantes, valores e planilha vêm sempre de código.

GET /resumo-cliente/{pid}                 → página (tela)
GET /api/participacoes/{pid}/resumo.pdf   → o mesmo HTML em PDF
GET /api/participacoes/{pid}/resumo       → JSON (Preview da lista de editais)
"""
import html, json, os, re, uuid
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse, Response

from . import db
from .auth import ip_de, usuario_atual
from .editais import IA_JOBS
from .imagens import PASTA as PASTA_IMAGENS, chave_orgao

router = APIRouter()
BRT = timezone(timedelta(hours=-3))
AQUI = os.path.dirname(os.path.abspath(__file__))
FONTES = os.path.join(AQUI, "fontes")
MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]
MAX_ITENS = 40


# ============================================================ dados
def _ler(p, padrao=None):
    try:
        with open(p, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return padrao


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


def brl(v):
    s = f"{float(v):,.2f}"
    return "R$ " + s.replace(",", "X").replace(".", ",").replace("X", ".")


def _qtd(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return str(v or "")
    return f"{f:,.0f}".replace(",", ".") if f == int(f) else f"{f:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def _resposta(valor):
    t = str(valor or "").lower()
    if not t:
        return "nao_informado"
    if re.search(r"facultad|opcional|poderá|faculta", t):
        return "opcional"
    if re.search(r"\b(não|nao|vedad|proibid|dispensad|inexig)", t):
        return "nao"
    return "sim"


def _do_robo(fatos):
    """Ficha mínima direto dos fatos conferidos (sem a etapa com Opus): primeiro valor de cada campo."""
    um, lista = {}, {}
    for f in fatos or []:
        if isinstance(f, dict) and f.get("valor") is not None and f.get("verificado") is not False:
            um.setdefault(f["chave"], f)
            lista.setdefault(f["chave"], []).append(f)

    def fo(k):
        return {"pagina": um[k].get("pagina"), "item": um[k].get("item")} if k in um else None

    def tx(k):
        return str(um[k]["valor"])[:180] if k in um else None

    uf = next((x["valor"].get("uf") for x in lista.get("locais_entrega", []) if isinstance(x["valor"], dict) and x["valor"].get("uf")), None)
    r = {
        "orgao": {"nome": tx("orgao"), "uf": uf},
        "pregao": {"modalidade": tx("modalidade"), "numero": tx("numero"), "uasg": tx("uasg"), "processo": tx("processo")},
        "plataforma": {"nome": tx("plataforma")},
        "objeto": {"titulo": None, "descricao": tx("objeto")},
        "criterio_julgamento": {"texto": tx("criterio_julgamento"), "fonte": fo("criterio_julgamento")},
        "modo_disputa": {"texto": tx("modo_disputa"), "fonte": fo("modo_disputa")},
        "preferencia": {"texto": " · ".join(filter(None, [tx("tratamento_me_epp"), f"margem {tx('margem_preferencia')}" if tx("margem_preferencia") else None])) or None,
                        "fonte": fo("tratamento_me_epp")},
        "recurso": {"texto": tx("prazo_recurso"), "fonte": fo("prazo_recurso")},
        "prazo_entrega": {"texto": tx("prazo_entrega"), "fonte": fo("prazo_entrega")},
    }
    for k, chave in (("subcontratacao", "subcontratacao"), ("amostra", "amostras"), ("vistoria", "vistoria"),
                     ("garantia_proposta", "garantia_proposta"), ("garantia_contrato", "garantia_contrato")):
        r[k] = {"resposta": _resposta(tx(chave)), "texto": tx(chave) or "O edital não menciona.", "fonte": fo(chave)}
    at = [x["valor"] for x in lista.get("atestados", []) if isinstance(x["valor"], dict)]
    det = []
    for a in at[:4]:
        q = f"mínimo {a['quantidade_minima']} {a.get('unidade') or ''}".strip() if a.get("quantidade_minima") else None
        det.append(" · ".join(filter(None, [str(a.get("o_que_comprovar") or ""), q])))
    r["atestado"] = {"resposta": "sim" if at else "nao_informado", "texto": "Exige atestado de capacidade técnica." if at else "O edital não menciona.",
                     "detalhes": det, "fonte": fo("atestados")}
    return r


def carregar(c, pid):
    from .ficha import _job_da_versao, _part
    p = _part(c, pid)
    extra = c.execute("select e.valor_referencia_centavos, e.sigiloso, e.criterio, e.disputa, e.entrega "
                      "from editais e join participacoes p on p.edital_id=e.id where p.id=%s", (pid,)).fetchone() or {}
    logo = c.execute("select logo_url from orgaos_logos where chave=%s", (chave_orgao(p["orgao"]),)).fetchone()
    painel = (c.execute("select dados from edital_versoes where id=%s", (p["versao_id"],)).fetchone() or {}).get("dados") if p["versao_id"] else None
    job = _job_da_versao(c, p["versao_id"]) if p["versao_id"] else None
    pasta = os.path.join(IA_JOBS, job, "saida") if job else None
    rc = _ler(os.path.join(pasta, "resumo_cliente.json")) if pasta else None
    origem = "consolidado" if isinstance(rc, dict) else "fatos" if pasta else "cadastro"
    if not isinstance(rc, dict):
        rc = _do_robo(_ler(os.path.join(pasta, "fatos_verificados.json"), [])) if pasta else {}
    prazos = (_ler(os.path.join(pasta, "prazos.json"), {}) if pasta else None) or (painel or {}).get("prazos") or {}
    planilha = (_ler(os.path.join(pasta, "planilha", "planilha.json"), {}) if pasta else {}) or {}
    hoje = datetime.now(BRT).date()

    def g(k):
        return rc.get(k) if isinstance(rc.get(k), dict) else {}

    # valor (código manda: cadastro do edital > referência da planilha)
    sig = bool(extra.get("sigiloso")) and not extra.get("valor_referencia_centavos")
    total = extra["valor_referencia_centavos"] / 100 if extra.get("valor_referencia_centavos") else planilha.get("valor_referencia")
    meses = ((painel or {}).get("valores") or {}).get("vigencia_meses")
    ide = (painel or {}).get("identificacao") or {}
    srp = str(ide.get("registro_de_precos") or "").lower().startswith("sim") or "registro de preços" in str(p.get("modalidade") or "").lower()
    if srp:
        periodo = f"Lista de preços válida por {meses} meses (registro de preços): o órgão compra conforme precisar" if meses else "Registro de preços: o órgão compra conforme precisar"
    else:
        periodo = f"Para {meses} meses de contrato" if meses and meses > 1 else None
    valor = {"numero": total, "sigiloso": sig, "obs": g("valor_total").get("obs"), "periodo": periodo, "srp": srp}

    # datas (código)
    datas = []
    imp, esc_ = prazos.get("prazo_impugnacao") or {}, prazos.get("prazo_esclarecimento") or {}
    estimada = lambda x: "não encontrado" in str(x.get("regra_no_edital") or "")
    sufixo = lambda x: " (estimado pela Lei 14.133; o edital não informa)" if estimada(x) else ""
    if imp.get("data_limite") and imp.get("data_limite") == esc_.get("data_limite"):
        datas.append({"rotulo": "Impugnação e esclarecimentos", "data": imp["data_limite"], "tipo": "perguntas",
                      "detalhe": "Último dia para perguntar ou contestar o edital" + sufixo(imp)})
    else:
        if esc_.get("data_limite"):
            datas.append({"rotulo": "Pedido de esclarecimento", "data": esc_["data_limite"], "tipo": "perguntas", "detalhe": "Último dia para perguntar ao órgão" + sufixo(esc_)})
        if imp.get("data_limite"):
            datas.append({"rotulo": "Impugnação", "data": imp["data_limite"], "tipo": "perguntas", "detalhe": "Último dia para contestar o edital" + sufixo(imp)})
    sessao = p.get("sessao_em") or prazos.get("sessao_em")
    if sessao:
        s = sessao if isinstance(sessao, datetime) else datetime.fromisoformat(str(sessao))
        s = s.astimezone(BRT) if s.tzinfo else s
        tem_hora = bool(s.hour or s.minute)
        datas.append({"rotulo": "Sessão de disputa", "tipo": "sessao", "data": s.date().isoformat(), "hora": s.strftime("%H:%M") if tem_hora else None,
                      "detalhe": "Disputa ao vivo, horário de Brasília" if tem_hora else "Disputa ao vivo"})
    for d in datas:
        d["dias"] = (_dia(d["data"]) - hoje).days
        d["estado"] = "vencido" if d["dias"] < 0 else "hoje" if d["dias"] == 0 else "urgente" if d["dias"] <= 3 else "ok"
    datas.sort(key=lambda d: d["data"])

    # planilha (código) + especificação simples do robô
    simples = {str(x.get("item")): x for x in rc.get("itens") or [] if isinstance(x, dict)}
    itens = []
    for x in planilha.get("dados") or []:
        if not isinstance(x, dict):
            continue
        s = simples.get(str(x.get("item")), {})
        tot, est = x.get("preco_total"), False
        if tot is None and isinstance(s.get("total_estimado"), (int, float)):
            tot, est = s["total_estimado"], True
        un = re.sub(r"\s*\(.*?\)", "", str(x.get("unidade") or "")).strip()[:18]
        un = un.lower() if un.isupper() or len(un) > 3 else un
        try:
            plural = float(x.get("quantidade")) != 1
        except (TypeError, ValueError):
            plural = False
        if plural and re.fullmatch(r"[a-zà-ú]+[aeiouã]", un):
            un += "s"
        itens.append({"item": str(x.get("item") or ""), "especificacao": s.get("especificacao") or x.get("descricao") or x.get("especificacao") or "",
                      "quantidade": _qtd(x.get("quantidade")) + (f" {un}" if un else ""), "total": tot, "estimado": est})
    if not itens and rc.get("itens"):  # robô sem planilha: usa o que a ficha trouxe
        itens = [{"item": str(x.get("item") or ""), "especificacao": x.get("especificacao") or "", "quantidade": "",
                  "total": x["total_estimado"] if isinstance(x.get("total_estimado"), (int, float)) else None, "estimado": True}
                 for x in rc["itens"] if isinstance(x, dict)]
    n_itens = len(itens)
    if n_itens > MAX_ITENS:  # muitos itens: junta os repetidos (mesmo produto em vários grupos) e mostra os de maior valor
        juntos = {}
        for i in itens:
            k = re.sub(r"\W+", " ", i["especificacao"].lower()).strip()[:90]
            j = juntos.setdefault(k, {**i, "itens": [], "soma": 0.0, "tem_total": False})
            j["itens"].append(i["item"])
            if i["total"]:
                j["soma"] += i["total"]
                j["tem_total"] = True
        itens = []
        for j in juntos.values():
            n = len(j["itens"])
            itens.append({"item": j["itens"][0] if n == 1 else f'{n}×', "especificacao": j["especificacao"] + (f" (itens {', '.join(j['itens'][:4])}{'…' if n > 4 else ''})" if n > 1 else ""),
                          "quantidade": j["quantidade"] if n == 1 else f"em {n} itens", "total": j["soma"] if j["tem_total"] else None, "estimado": j.get("estimado")})
        itens = sorted(itens, key=lambda i: -(i["total"] or 0))[:MAX_ITENS]
    soma = sum(i["total"] for i in itens if i["total"]) if any(i["total"] for i in itens) else None

    org = g("orgao")
    return p, {
        "pid": str(pid), "origem": origem, "hoje": hoje.isoformat(), "cliente": p["cliente"],
        "orgao": {"nome": org.get("nome") or p["orgao"] or "Órgão a confirmar", "sigla": org.get("sigla"), "uf": org.get("uf"), "logo": (logo or {}).get("logo_url")},
        "pregao": {"modalidade": g("pregao").get("modalidade") or p["modalidade"], "numero": g("pregao").get("numero") or p["numero"],
                   "uasg": g("pregao").get("uasg") or p.get("uasg"), "processo": g("pregao").get("processo") or p.get("processo")},
        "plataforma": {"nome": g("plataforma").get("nome"), "endereco": g("plataforma").get("endereco")},
        "objeto": {"titulo": g("objeto").get("titulo") or p.get("objeto_curto") or (painel or {}).get("titulo_curto") or p["objeto"],
                   "descricao": g("objeto").get("descricao") or p["objeto"]},
        "valor": valor,
        "criterio": {**g("criterio_julgamento"), "texto": g("criterio_julgamento").get("texto") or extra.get("criterio")},
        "modo": {**g("modo_disputa"), "texto": g("modo_disputa").get("texto") or extra.get("disputa")},
        "preferencia": g("preferencia"), "recurso": g("recurso"),
        "datas": datas,
        "itens": itens, "itens_total": n_itens, "itens_soma": soma, "itens_obs": rc.get("itens_obs") or planilha.get("observacao"),
        "planilha_parcial": planilha.get("status") == "revisar" or (planilha.get("soma_confere") is False and bool(planilha.get("soma_estimada"))),
        "grupos": [x for x in rc.get("grupos") or [] if isinstance(x, dict)] if len(rc.get("grupos") or []) > 1 else [],
        "alerta_participacao": rc.get("alerta_participacao") if isinstance(rc.get("alerta_participacao"), str) else None,
        "impugnacao_como": (rc.get("impugnacao") or {}).get("como") if isinstance(rc.get("impugnacao"), dict) else None,
        "regras": [{"chave": k, **g(k)} for k in ("subcontratacao", "atestado", "amostra", "vistoria")],
        "garantias": [{"chave": k, **g(k)} for k in ("garantia_proposta", "garantia_contrato")],
        "entrega": {**g("prazo_entrega"), "texto": g("prazo_entrega").get("texto") or extra.get("entrega")},
    }


# ============================================================ HTML (tela e PDF)
def e(v):
    return html.escape(str(v if v is not None else ""))


PERGUNTA = {"subcontratacao": "Pode subcontratar?", "atestado": "Precisa de atestado técnico?", "amostra": "Precisa enviar amostra?",
            "vistoria": "Precisa fazer vistoria?", "garantia_proposta": "Garantia da proposta", "garantia_contrato": "Garantia do contrato"}
SELO = {"sim": ("SIM", "sim"), "nao": ("NÃO", "nao"), "opcional": ("OPCIONAL", "opc"), "parcial": ("EM PARTE", "opc"), "nao_informado": ("NÃO PEDE", "ni")}


def _fonte(fo):
    if not isinstance(fo, dict) or fo.get("pagina") is None:
        return ""
    item = f" · item {e(fo['item'])}" if fo.get("item") else ""
    return f'<div class="fonte">Edital, p. {e(fo["pagina"])}{item}</div>'


def _dias(d):
    if d["estado"] == "vencido":
        return "encerrado"
    return "hoje" if d["dias"] == 0 else "amanhã" if d["dias"] == 1 else f"em {d['dias']} dias"


def _logo_html(f, pdf):
    o = f["orgao"]
    url = o.get("logo")
    if url:
        nome = url.rsplit("/", 1)[-1]
        caminho = os.path.join(PASTA_IMAGENS, nome)
        if not pdf or os.path.isfile(caminho):
            src = f"file://{caminho}" if pdf else url
            return f'<div class="selo-cel"><div class="selo"><img src="{e(src)}" alt="Logo de {e(o["nome"])}"></div></div>'
    sig = o.get("sigla") or "".join(w[0] for w in re.findall(r"[A-ZÁÉÍÓÚ][\wÀ-ú]+", o["nome"] or "")[:3]) or "?"
    tam = " longa" if len(sig) > 4 else ""
    tam = " muito-longa" if len(sig) > 7 else tam
    return f'<div class="selo-cel"><div class="selo sigla{tam}">{e(sig[:10])}</div></div>'


def _cartao_sn(x):
    rot, cls = SELO.get(x.get("resposta") or "nao_informado", SELO["nao_informado"])
    if x.get("resposta") in (None, "nao_informado") and x["chave"] == "subcontratacao":
        rot = "NÃO DIZ"
    det = "".join(f"<li>{e(d)}</li>" for d in x.get("detalhes") or [] if d) if x.get("resposta") == "sim" else ""
    lista = f"<ul>{det}</ul>" if det else ""
    return (f'<div class="sn"><div class="sn-q">{e(PERGUNTA.get(x["chave"], x["chave"]))}</div>'
            f'<span class="resp {cls}">{rot}</span><p>{e(x.get("texto") or "O edital não menciona.")}</p>{lista}{_fonte(x.get("fonte"))}</div>')


def _info(rotulo, x):
    if not x.get("texto"):
        return ""
    exp = f"<p>{e(x['explicacao'])}</p>" if x.get("explicacao") else ""
    return f'<div class="info"><div class="k">{e(rotulo)}</div><div class="v">{e(x["texto"])}</div>{exp}{_fonte(x.get("fonte"))}</div>'


CSS_ARQ = os.path.join(AQUI, "resumo_cliente.css")


def _grade(blocos, colunas, cls, pdf):
    """Na tela, uma grade CSS; no PDF, linhas de tabela com `colunas` blocos (o WeasyPrint erra a altura da grade)."""
    blocos = [b for b in blocos if b]
    if not pdf:
        return f'<div class="{cls} rev">{"".join(blocos)}</div>'
    linhas = []
    for i in range(0, len(blocos), colunas):
        parte = blocos[i:i + colunas]
        parte += ["<div></div>"] * (colunas - len(parte))
        linhas.append(f'<div class="linha-pdf">{"".join(parte)}</div>')
    return "".join(linhas)


def html_resumo(f, pdf=False):
    pid = f["pid"]
    o, pg, v = f["orgao"], f["pregao"], f["valor"]
    with open(CSS_ARQ, encoding="utf-8") as arq:
        css = arq.read().replace("__F__", f"file://{FONTES}" if pdf else "/resumo-cliente/fontes")
    numero = " ".join(filter(None, [pg.get("modalidade"), pg.get("numero")]))
    uasg = f'<abbr title="Código do órgão comprador no sistema de compras">UASG</abbr> {e(pg["uasg"])}' if pg.get("uasg") else None
    sub = " · ".join(filter(None, [e(numero), uasg, e(f["plataforma"].get("nome"))]))
    # avisos que mudam a decisão: aparecem antes de tudo
    alertas = []
    sess = next((d for d in f["datas"] if d.get("tipo") == "sessao"), None)
    if sess and sess["estado"] == "vencido":
        dd = _dia(sess["data"])
        alertas.append(("info", f"A disputa já aconteceu em {dd.day:02d}/{dd.month:02d}. Este resumo fica só como referência."))
    for d in f["datas"]:
        if d.get("tipo") == "perguntas" and d["estado"] in ("hoje", "urgente") and d["dias"] <= 1:
            dd = _dia(d["data"])
            quando = "HOJE" if d["dias"] == 0 else "AMANHÃ"
            como = f" {f['impugnacao_como']}" if f.get("impugnacao_como") else ""
            alertas.append(("urgente", f"O prazo para perguntar ou contestar o edital termina {quando} ({dd.day:02d}/{dd.month:02d}).{como}"))
            break
    if f.get("alerta_participacao"):
        alertas.append(("atencao", f["alerta_participacao"]))
    avisos = "".join(f'<div class="alerta {t}"><b>{"Atenção" if t != "info" else "Para referência"}</b>{e(txt)}</div>' for t, txt in alertas)
    modo = f["modo"].get("texto")
    pref = "Preferência ME/EPP" if re.search(r"ME/EPP|micro", str(f["preferencia"].get("texto") or ""), re.I) else None
    chips = "".join(f"<span>{e(x)}</span>" for x in [f["criterio"].get("texto"), f"Modo {modo.lower()}" if modo else None, pref] if x)
    if v["sigiloso"]:
        grande = "Sigiloso"
    elif v["numero"]:
        grande = f'<span data-contar="{v["numero"]:.2f}">{e(brl(v["numero"]))}</span>'
    else:
        grande = "A confirmar"

    como_html = f'<span class="como">{e(f["impugnacao_como"])}</span>' if f.get("impugnacao_como") else ""
    cards = []
    for d in f["datas"]:
        dd = _dia(d["data"])
        hora = f" · {e(d['hora'])}" if d.get("hora") else ""
        cards.append(f'<div class="data {d["estado"]}"><div class="d">{dd.day:02d}<small>{MESES[dd.month - 1]}</small></div>'
                     f'<div><b>{e(d["rotulo"])}{hora}</b><span>{e(d["detalhe"])}</span>{como_html if d.get("tipo") == "perguntas" else ""}</div>'
                     f'<div class="cd"><span>{e(_dias(d))}</span></div></div>')
    rec = f["recurso"]
    if rec.get("texto") and not re.search(r"não fala|não menciona|não informa", rec["texto"], re.I):
        m = re.search(r"(\d+)\s*(?:\(\w+\)\s*)?dias?\s*úte", rec["texto"])
        num = f'{m.group(1)}<small>dias úteis</small>' if m else '<small>regra</small>'
        cards.append(f'<div class="data recurso"><div class="d">{num}</div><div><b>Prazo para recurso</b>'
                     f'<span>{e(rec.get("explicacao") or rec["texto"])}</span></div></div>')

    tiles = _grade([_info("Critério de julgamento", f["criterio"]), _info("Modo de disputa", f["modo"]), _info("Preferência", f["preferencia"]),
                    _info("Plataforma", {"texto": f["plataforma"].get("nome"), "explicacao": f["plataforma"].get("endereco")})], 4, "tiles", pdf)

    if f["itens"]:
        linhas = []
        for i in f["itens"]:
            est = "<span class=est>estimado</span>" if i["total"] and i.get("estimado") else ""
            tot = e(brl(i["total"])) if i["total"] else "—"
            linhas.append(f'<tr><td>{e(i["item"])}</td><td>{e(i["especificacao"])}</td><td class="num" data-r="Quantidade">{e(i["quantidade"])}</td><td class="num" data-r="Total do item">{tot}{est}</td></tr>')
        if f["itens_soma"] and f["itens_total"] <= MAX_ITENS:
            linhas.append(f'<tr class="total"><td></td><td>Total</td><td></td><td class="num">{e(brl(f["itens_soma"]))}</td></tr>')
        tabela = (f'<div class="tw"><table><thead><tr><th>Item</th><th>Especificação</th><th class="num">Quantidade</th><th class="num">Total do item</th></tr></thead>'
                  f'<tbody>{"".join(linhas)}</tbody></table></div>')
        if f["itens_total"] > MAX_ITENS:
            tabela += f'<div class="nota">Itens repetidos foram juntados; aparecem os de maior valor. Foram lidos {f["itens_total"]} itens da planilha.</div>'
        if f.get("planilha_parcial"):
            tabela += '<div class="nota aviso">A leitura da planilha ficou parcial: confira a lista de itens no edital.</div>'
    else:
        tabela = '<div class="nota">O edital não traz a planilha de itens em formato legível. Confira o anexo de preços.</div>'

    grupos_html = ""
    if f.get("grupos"):
        quem = {True: "Só ME/EPP", "cota": "Cota ME/EPP", False: "Todas"}
        gl = "".join(f'<tr><td>{e(gq.get("numero"))}</td><td>{e(gq.get("nome"))}</td><td class="num" data-r="Quem pode">{quem.get(gq.get("so_me_epp"), "—")}</td>'
                     f'<td class="num" data-r="Valor">{e(brl(gq["valor"])) if gq.get("valor") else "—"}</td></tr>' for gq in f["grupos"])
        grupos_html = (f'<div class="tw rev"><table><thead><tr><th>Grupo</th><th>O que é e onde</th><th class="num">Quem pode disputar</th><th class="num">Valor do grupo</th></tr></thead>'
                       f'<tbody>{gl}</tbody></table></div>')
        if f.get("itens_obs"):
            tabela = f'<div class="resumo"><b class="l">Sobre os itens</b>{e(f["itens_obs"])}</div>' + tabela
        if pdf:
            tabela = '<div class="nota">A lista de itens de cada grupo está na página do resumo e no edital.</div>' + ('<div class="nota aviso">A leitura da planilha ficou parcial: confira a lista de itens no edital.</div>' if f.get("planilha_parcial") else "")
        else:
            tabela = f'<details class="itens"><summary>Ver os itens ({f["itens_total"]})</summary>{tabela}</details>'
    regras = _grade([_cartao_sn(x) for x in f["regras"]], 2, "g2", pdf)
    ent = f["entrega"]
    local = f"<p>{e(ent['local'])}</p>" if ent.get("local") else ""
    entrega_html = (f'<div class="entrega"><div class="sn-q">Prazo de entrega</div><div class="v">{e(ent.get("texto") or "A confirmar no edital")}</div>'
               f'{local}{_fonte(ent.get("fonte"))}</div>')
    garant = _grade([_cartao_sn(x) for x in f["garantias"]] + [entrega_html], 3, "g3", pdf)
    agora = datetime.now(BRT).strftime("%d/%m/%Y às %H:%M")
    nome_curto = o.get("sigla") or o["nome"]
    uf = f" · {e(o['uf'])}" if o.get("uf") else ""
    em_resumo = f'<div class="resumo rev"><b class="l">Em resumo</b>{e(f["itens_obs"])}</div>' if f.get("itens_obs") and not f.get("grupos") else ""
    aviso = "" if f["origem"] == "consolidado" else " Alguns textos vêm direto da leitura automática, sem revisão de linguagem."
    nav = "" if pdf else f"""
<nav class="lado"><div class="marca"><i>O</i>Olivia</div>
 <div class="grp">Entender</div>
 <a href="#visao" style="--c:var(--escuro)"><b></b>Visão geral</a>
 <a href="#datas" style="--c:var(--alerta)"><b></b>Datas</a>
 <a href="#itens" style="--c:var(--medio)"><b></b>Itens</a>
 <div class="grp">Decidir</div>
 <a href="#regras" style="--c:#5fbfa8"><b></b>Regras</a>
 <a href="#garantias" style="--c:#9fd64a"><b></b>Garantias e entrega</a>
 <div class="acoes"><a class="bt limao" href="/api/participacoes/{e(pid)}/resumo.pdf" target="_blank" rel="noopener">Baixar PDF ↓</a>
 <a class="bt leve" href="/editais/p/{e(pid)}">← Voltar ao edital</a></div></nav>"""
    script = "" if pdf else '<script src="/resumo-cliente/resumo.js" defer></script>'
    return f"""<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Resumo · {e(numero)} · {e(nome_curto)}</title><style>{css}</style>{script}</head>
<body class="{"pdf" if pdf else "tela"}"><div class="cab">{e(numero)} · {e(nome_curto)}</div>
<div class="rod">Preparado pela Olivia para {e(f["cliente"])} em {agora} · confira sempre o edital original</div>
<div class="app">{nav}
<main>
<section id="visao">
 <div class="org rev">{_logo_html(f, pdf)}<div><div class="k">Órgão contratante{uf}</div>
  <div class="n">{e(o["nome"])}</div><div class="s">{sub}</div></div></div>
 {avisos}
 <div class="hero">
  <div class="aur rev"><div class="k">Valor total estimado</div><div class="big">{grande}</div>
   <div class="sub">{e(v.get("periodo") or "")}</div>{f'<div class="obs">{e(v["obs"])}</div>' if v.get("obs") and v.get("srp") else ""}<div class="chips">{chips}</div></div>
  <div class="datas rev" id="datas">{"".join(cards)}</div>
 </div>
 <div class="titulo rev"><h1>{e(f["objeto"]["titulo"])}</h1><p>{e(f["objeto"]["descricao"])}</p></div>
 {tiles}
</section>
<section class="s" id="itens"><div class="sh"><div class="ic">1</div><h2>O que estão comprando</h2><div class="tag">{"Grupos" if f.get("grupos") else "Planilha"}</div></div>
 {em_resumo}{grupos_html}<div class="rev">{tabela}</div></section>
<section class="s" id="regras"><div class="sh"><div class="ic">2</div><h2>Regras para participar</h2><div class="tag">Sim ou não</div></div>
 {regras}</section>
<section class="s" id="garantias"><div class="sh"><div class="ic">3</div><h2>Garantias e entrega</h2></div>
 {garant}</section>
<footer>Preparado pela Olivia para {e(f["cliente"])} em {agora}. Este resumo foi feito a partir do edital; em caso de dúvida, vale o texto original.{aviso}</footer>
</main></div></body></html>"""


JS_ARQ = os.path.join(AQUI, "resumo_cliente.js")


# ============================================================ rotas
@router.get("/resumo-cliente/resumo.js")
def resumo_js():
    return FileResponse(JS_ARQ, media_type="text/javascript", headers={"Cache-Control": "no-cache"})


@router.get("/resumo-cliente/fontes/{nome}")
def resumo_fonte(nome: str):
    if not re.fullmatch(r"manrope-latin-\d{3}-normal\.woff", nome):
        raise HTTPException(404, "Não encontrado.")
    return FileResponse(os.path.join(FONTES, nome), media_type="font/woff", headers={"Cache-Control": "public, max-age=31536000, immutable"})


@router.get("/resumo-cliente/{pid}", response_class=HTMLResponse)
def resumo_pagina(pid: uuid.UUID, request: Request):
    try:
        usuario_atual(request)
    except HTTPException as ex:
        if ex.status_code == 401:
            return RedirectResponse(f"/login?volta=/resumo-cliente/{pid}", status_code=303)
        raise
    with db.conn() as c:
        _, f = carregar(c, pid)
    return HTMLResponse(html_resumo(f), headers={"Cache-Control": "no-store"})


@router.get("/api/participacoes/{pid}/resumo")
def resumo_json(pid: uuid.UUID, u=Depends(usuario_atual)):
    with db.conn() as c:
        return carregar(c, pid)[1]


@router.get("/api/participacoes/{pid}/resumo.pdf")
def resumo_pdf(request: Request, pid: uuid.UUID, u=Depends(usuario_atual)):
    from weasyprint import HTML
    with db.conn() as c:
        p, f = carregar(c, pid)
        db.historico(c, u["id"], "participacao", pid, "resumo_pdf_gerado", ip=ip_de(request))
    pdf = HTML(string=html_resumo(f, pdf=True), base_url=AQUI).write_pdf()
    nome = re.sub(r"[^A-Za-z0-9._-]+", "-", f"resumo-{p['numero'] or 'edital'}-{p['cliente']}")[:80].strip("-") + ".pdf"
    return Response(pdf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="{nome}"', "Cache-Control": "no-store"})
