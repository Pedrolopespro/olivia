"""Logo do órgão automático (Wikidata/Wikimedia Commons): cada edital aparece com o logo oficial do órgão.

Ordem da busca: o próprio órgão (logo P154, brasão P94 ou selo P158) → órgão/ente de cima conhecido (ex.: Centro de
Intendência da Marinha → Marinha do Brasil) → município ("Prefeitura de X") → estado ("… do Estado de X", "(GO)")
→ Brasão da República para órgãos federais. Só aceita entidade do Brasil e com nome parecido com o procurado.
SVG nunca é guardado: o Commons entrega a miniatura em PNG. Quem quiser troca pelo botão "Trocar logo".

Roda sozinho a cada poucos minutos (chamado pelo fluxo de avisos do n8n), no máximo alguns órgãos por vez.
"""
import json, os, re, time, unicodedata, urllib.error, urllib.parse, urllib.request, uuid

from . import db
from .imagens import PASTA, _tipo, chave_orgao

UA = {"User-Agent": "OliviaLogos/1.0 (sistema de licitacoes; logo oficial de orgao publico)"}
API = "https://www.wikidata.org/w/api.php?format=json&"
BRASIL = "Q155"
UF = {"ac": "Acre", "al": "Alagoas", "ap": "Amapá", "am": "Amazonas", "ba": "Bahia", "ce": "Ceará", "df": "Distrito Federal", "es": "Espírito Santo",
      "go": "Goiás", "ma": "Maranhão", "mt": "Mato Grosso", "ms": "Mato Grosso do Sul", "mg": "Minas Gerais", "pa": "Pará", "pb": "Paraíba",
      "pr": "Paraná", "pe": "Pernambuco", "pi": "Piauí", "rj": "Rio de Janeiro", "rn": "Rio Grande do Norte", "rs": "Rio Grande do Sul",
      "ro": "Rondônia", "rr": "Roraima", "sc": "Santa Catarina", "sp": "São Paulo", "se": "Sergipe", "to": "Tocantins"}
PAIS = [  # subordinado sem logo próprio → órgão de cima (ordem importa)
    (r"marinha", "Marinha do Brasil"), (r"exercito", "Exército Brasileiro"), (r"aeronautica|forca aerea", "Força Aérea Brasileira"),
    (r"penitenciaria federal", "Secretaria Nacional de Políticas Penais"), (r"receita federal", "Receita Federal do Brasil"),
    (r"embrapa", "Embrapa"), (r"transpetro", "Transpetro"), (r"petrobras", "Petrobras"), (r"instituto federal .*brasilia|\bifb\b", "Instituto Federal de Brasília"),
    (r"universidade de brasilia|\bunb\b|\bfub\b", "Universidade de Brasília"), (r"caixa economica", "Caixa Econômica Federal"),
    (r"banco do brasil", "Banco do Brasil"), (r"correios", "Correios"),
]
FEDERAL = r"federal|nacional|ministerio|presidencia|forcas armadas|da uniao|camara dos deputados|senado federal|\banvisa\b|\banatel\b|\bans\b"


def _sem_acento(s):
    return unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode().lower()


def _get(url, tentativas=4):
    for i in range(tentativas):
        time.sleep(1.2)  # a Wikidata limita o ritmo
        try:
            return json.loads(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=15).read())
        except urllib.error.HTTPError as ex:
            if ex.code == 429 and i < tentativas - 1:
                time.sleep(15 * (i + 1))
                continue
            raise


def _parecido(a, b):
    pal = lambda s: {w[:5] for w in re.findall(r"[a-z0-9]+", _sem_acento(s)) if len(w) > 2 and w not in ("das", "dos", "del", "para")}
    pa, pb = pal(a), pal(b)
    return bool(pa) and len(pa & pb) / len(pa) >= 0.6


def _termos(orgao):
    n = _sem_acento(orgao)
    m = re.search(r"(?:municipio|prefeitura(?: municipal)?) de ([a-z ]+?)(?:\s*[/(-]\s*([a-z]{2}))?\)?\s*$", n)
    if m:
        return [("municipio", m.group(1).strip())]
    out = [("org", re.sub(r"\s*[·(].*$", "", orgao).strip())]
    for rx, pai in PAIS:
        if re.search(rx, n):
            out.append(("org", pai))
    for sig in re.findall(r"\(([A-Za-z]{2,10})\)|\s[-–]\s([A-Za-z]{2,12})\s*$", orgao):
        s = sig[0] or sig[1]
        if s:
            out.append(("org", s))
    m = re.search(r"do estado de ([a-z ]+?)(?:$|\s*[·(-])", n)
    if m:
        out.append(("estado", m.group(1).strip()))
    m = re.search(r"\((%s)\)\s*$" % "|".join(UF), n)
    if m:
        out.append(("estado", UF[m.group(1)]))
    if "distrito federal" in n:
        out.append(("estado", "Distrito Federal"))
    if re.search(FEDERAL, n):
        out.append(("brasil", "Brasil"))
    vistos, final = set(), []
    for t in out:
        if t not in vistos:
            vistos.add(t)
            final.append(t)
    return final


def _arquivo(qid):
    e = _get(API + f"action=wbgetentities&ids={qid}&props=claims|labels&languages=pt|en")["entities"][qid]
    cl = e.get("claims", {})
    paises = {c.get("mainsnak", {}).get("datavalue", {}).get("value", {}).get("id") for c in cl.get("P17", [])}
    if paises and BRASIL not in paises and qid != BRASIL:
        return None  # ex.: "Câmara dos Deputados" da Romênia
    for prop in ("P154", "P94", "P158"):  # logo, brasão, selo
        for c in cl.get(prop, []):
            v = c.get("mainsnak", {}).get("datavalue", {}).get("value")
            if v:
                rot = (e.get("labels", {}).get("pt") or e.get("labels", {}).get("en") or {}).get("value")
                return {"qid": qid, "rotulo": rot, "prop": prop, "arquivo": v}
    return None


def _commons(sigla):
    """Último recurso antes dos brasões: arquivo do Commons chamado "<sigla> logo" (o nome do arquivo precisa ter a sigla)."""
    r = _get("https://commons.wikimedia.org/w/api.php?format=json&action=query&list=search&srnamespace=6&srlimit=8&srsearch="
             + urllib.parse.quote(f"{sigla} logo"))
    for h in r.get("query", {}).get("search", []):
        titulo = h.get("title", "")[5:]  # sem "File:"
        n = _sem_acento(titulo)
        if re.search(r"\b" + re.escape(_sem_acento(sigla)) + r"\b", n) and re.search(r"logo|marca|simbolo", n) and re.search(r"\.(svg|png|jpe?g)$", n):
            return {"qid": "Commons", "rotulo": titulo, "prop": "arquivo", "arquivo": titulo}
    return None


def buscar(orgao):
    """Devolve {qid, rotulo, prop, arquivo, termo} ou None."""
    siglas = [s for s in (m[0] or m[1] for m in re.findall(r"\(([A-Za-z]{2,10})\)|\s[-–]\s([A-Za-z]{2,12})\s*$", orgao)) if s]
    for tipo, t in _termos(orgao):
        if tipo in ("estado", "brasil") and siglas:  # antes de cair no brasão, tenta o logo próprio pela sigla
            for s in siglas:
                a = _commons(s)
                if a:
                    return {**a, "termo": f"Commons: {s}"}
            siglas = []
        if tipo == "brasil":
            a = _arquivo(BRASIL)
            return {**a, "termo": "Brasão da República (órgão federal)"} if a else None
        r = _get(API + "action=wbsearchentities&language=pt&uselang=pt&type=item&limit=6&search=" + urllib.parse.quote(t))
        for c in r.get("search", []):
            desc = _sem_acento(c.get("description") or "")
            if tipo == "municipio" and "munic" not in desc:
                continue
            if tipo == "estado" and not re.match(r"(unidade federativa|estado d[oa] brasil|estado brasileiro|capital federal|distrito federal)", desc):
                continue
            if tipo == "org" and not (_parecido(t, c.get("label") or "") or _parecido(c.get("label") or "", t)
                                      or any(_parecido(t, a) for a in c.get("aliases") or [])):
                continue
            a = _arquivo(c["id"])
            if a:
                return {**a, "termo": t}
    for s_ in siglas:  # não caiu em brasão: ainda tenta o Commons pela sigla
        a = _commons(s_)
        if a:
            return {**a, "termo": f"Commons: {s_}"}
    return None


def baixar(arquivo_commons, largura=320):
    url = "https://commons.wikimedia.org/wiki/Special:FilePath/" + urllib.parse.quote(arquivo_commons.replace(" ", "_")) + f"?width={largura}"
    corpo = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30).read(3_000_001)
    if len(corpo) > 3_000_000:
        raise ValueError("imagem grande demais")
    tipo = _tipo(corpo)  # só PNG/JPEG/WEBP pelos bytes; SVG nunca
    if not tipo:
        raise ValueError("formato de imagem não aceito")
    return corpo, tipo


def guardar_logo(c, orgao, achado):
    corpo, (mime, ext) = baixar(achado["arquivo"])
    iid = uuid.uuid4()
    nome = f"{iid}.{ext}"
    os.makedirs(PASTA, exist_ok=True)
    tmp = os.path.join(PASTA, nome + ".tmp")
    with open(tmp, "wb") as f:
        f.write(corpo)
    os.replace(tmp, os.path.join(PASTA, nome))
    c.execute("insert into imagens (id, arquivo, tipo, bytes, enviado_por) values (%s,%s,%s,%s,null)", (iid, nome, mime, len(corpo)))
    url = f"/imagens/{nome}"
    fonte = f"Wikimedia Commons · {achado['arquivo']} ({achado['rotulo']}, {achado['qid']})"
    c.execute("insert into orgaos_logos (chave, nome, logo_url, fonte) values (%s,%s,%s,%s) on conflict (chave) do update set "
              "logo_url=excluded.logo_url, nome=excluded.nome, fonte=excluded.fonte, atualizado_em=now() where orgaos_logos.logo_url is null",
              (chave_orgao(orgao), orgao[:300], url, fonte[:400]))
    db.historico(c, None, "orgao", chave_orgao(orgao)[:200], "logo_orgao_automatico", origem="robo", depois={"url": url, "fonte": fonte})
    return url


def orgaos_sem_logo(c):
    rows = c.execute(
        "select distinct o from (select orgao o from editais where orgao is not null "
        "union select identificacao->>'orgao' from recebimentos where excluido_em is null and not arquivado and identificacao->>'orgao' is not null) x").fetchall()
    tem = {r["chave"] for r in c.execute("select chave from orgaos_logos where logo_url is not null").fetchall()}
    tentados = {r["chave"] for r in c.execute("select chave from orgaos_logo_busca where tentado_em > now() - interval '7 days'").fetchall()}
    return [r["o"] for r in rows if r["o"] and chave_orgao(r["o"]) not in tem and chave_orgao(r["o"]) not in tentados]


def buscar_pendentes(maximo=3, prazo_s=45):
    """Busca e guarda o logo de até `maximo` órgãos sem logo. Cada órgão é tentado no máximo 1 vez por semana."""
    inicio, feitos = time.time(), []
    with db.conn() as c:
        pendentes = orgaos_sem_logo(c)
    for orgao in pendentes[:maximo]:
        if time.time() - inicio > prazo_s:
            break
        try:
            achado = buscar(orgao)
            with db.conn() as c:
                url = guardar_logo(c, orgao, achado) if achado else None
                c.execute("insert into orgaos_logo_busca (chave, tentado_em, resultado) values (%s, now(), %s) on conflict (chave) do update set "
                          "tentado_em=now(), resultado=excluded.resultado", (chave_orgao(orgao), "achado" if url else "nao_achado"))
            feitos.append({"orgao": orgao, "logo": url, "fonte": achado and achado.get("termo")})
        except Exception as ex:
            with db.conn() as c:
                c.execute("insert into orgaos_logo_busca (chave, tentado_em, resultado) values (%s, now(), %s) on conflict (chave) do update set "
                          "tentado_em=now(), resultado=excluded.resultado", (chave_orgao(orgao), f"erro: {str(ex)[:150]}"))
            feitos.append({"orgao": orgao, "erro": str(ex)[:150]})
    return feitos
