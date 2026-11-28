"""F2 · Imagens: envio (PNG, JPEG ou WEBP até 3 MB, conferidos pelo conteúdo, nunca SVG), leitura só para quem está logado,
capas das páginas (só administrador muda) e logo do órgão (vale para todos os editais do mesmo órgão)."""
import os, re, uuid

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse

from . import db
from .auth import exige_admin, ip_de, usuario_atual

router = APIRouter()
PASTA = os.environ.get("IMAGENS_DIR", "/data/imagens")
MAX = 3 * 1024 * 1024
URL_RE = re.compile(r"^/imagens/[0-9a-f-]{36}\.(png|jpg|webp)$")
NOME_RE = re.compile(r"^[0-9a-f-]{36}\.(png|jpg|webp)$")
SLOTS = {"visao-geral": "Visão geral (cabeçalho)", "mostrador-analisar": "Visão geral · Editais para analisar",
         "mostrador-pendencias": "Visão geral · Pendências atrasadas", "editais": "Editais (cabeçalho)",
         "acompanhamento": "Acompanhamento (cabeçalho)", "pendencias": "Pendências (cabeçalho)", "clientes": "Clientes (cabeçalho)",
         "investidores": "Investidores (cabeçalho)", "financeiro": "Financeiro (cabeçalho)", "configuracoes": "Configurações (cabeçalho)"}


def url_valida(v):
    """None/'' apaga; senão precisa ser uma imagem enviada por aqui."""
    if v in (None, ""):
        return None, True
    v = str(v)
    return (v, True) if URL_RE.match(v) else (None, False)


def _tipo(b: bytes):
    if b[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png", "png"
    if b[:3] == b"\xff\xd8\xff":
        return "image/jpeg", "jpg"
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
        return "image/webp", "webp"
    return None, None


@router.post("/api/imagens")
async def enviar(request: Request, u=Depends(usuario_atual)):
    if int(request.headers.get("content-length") or 0) > MAX:
        return JSONResponse({"erro": "Imagem maior que 3 MB. Reduza o tamanho e tente de novo."}, status_code=413)
    corpo = b""
    async for parte in request.stream():
        corpo += parte
        if len(corpo) > MAX:
            return JSONResponse({"erro": "Imagem maior que 3 MB. Reduza o tamanho e tente de novo."}, status_code=413)
    tipo, ext = _tipo(corpo)
    if not tipo:
        return JSONResponse({"erro": "Formato não aceito. Use PNG, JPG ou WEBP."}, status_code=415)
    iid = uuid.uuid4()
    nome = f"{iid}.{ext}"
    os.makedirs(PASTA, exist_ok=True)
    tmp = os.path.join(PASTA, nome + ".tmp")
    with open(tmp, "wb") as f:
        f.write(corpo)
    os.replace(tmp, os.path.join(PASTA, nome))
    with db.conn() as c:
        c.execute("insert into imagens (id, arquivo, tipo, bytes, enviado_por) values (%s,%s,%s,%s,%s)", (iid, nome, tipo, len(corpo), u["id"]))
    return {"ok": True, "url": f"/imagens/{nome}"}


@router.get("/imagens/{nome}")
def ler(nome: str, u=Depends(usuario_atual)):
    if not NOME_RE.match(nome):
        raise HTTPException(404, "Não encontrado.")
    caminho = os.path.join(PASTA, nome)
    if not os.path.isfile(caminho):
        raise HTTPException(404, "Não encontrado.")
    tipo = {"png": "image/png", "jpg": "image/jpeg", "webp": "image/webp"}[nome.rsplit(".", 1)[1]]
    return FileResponse(caminho, media_type=tipo, headers={"Cache-Control": "private, max-age=31536000, immutable"})


@router.get("/api/capas")
def capas(u=Depends(usuario_atual)):
    with db.conn() as c:
        rows = c.execute("select slot, imagem_url from capas where imagem_url is not null").fetchall()
    return {"capas": {r["slot"]: r["imagem_url"] for r in rows}, "slots": SLOTS}


@router.put("/api/capas/{slot}")
def mudar_capa(request: Request, slot: str, body: dict = Body(...), u=Depends(exige_admin)):
    if slot not in SLOTS:
        raise HTTPException(404, "Espaço de imagem não encontrado.")
    url, ok = url_valida(body.get("url"))
    if not ok:
        return JSONResponse({"erro": "Imagem inválida."}, status_code=422)
    with db.conn() as c:
        c.execute("insert into capas (slot, imagem_url) values (%s,%s) on conflict (slot) do update set imagem_url=excluded.imagem_url, atualizado_em=now()",
                  (slot, url))
        db.historico(c, u["id"], "capa", slot, "capa_alterada", depois={"url": url}, ip=ip_de(request))
    return {"ok": True}


def chave_orgao(nome):
    return re.sub(r"\s+", " ", str(nome or "").strip().lower())


@router.put("/api/orgaos/logo")
def logo_orgao(request: Request, body: dict = Body(...), u=Depends(usuario_atual)):
    nome = str(body.get("orgao") or "").strip()[:300]
    if len(nome) < 2:
        return JSONResponse({"erro": "Órgão não informado."}, status_code=422)
    url, ok = url_valida(body.get("url"))
    if not ok:
        return JSONResponse({"erro": "Imagem inválida."}, status_code=422)
    with db.conn() as c:
        c.execute("insert into orgaos_logos (chave, nome, logo_url) values (%s,%s,%s) on conflict (chave) do update set logo_url=excluded.logo_url, "
                  "nome=excluded.nome, atualizado_em=now()", (chave_orgao(nome), nome, url))
        db.historico(c, u["id"], "orgao", chave_orgao(nome)[:200], "logo_orgao_alterado", depois={"url": url}, ip=ip_de(request))
    return {"ok": True}
