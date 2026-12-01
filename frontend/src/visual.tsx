import {useEffect, useRef, useState, type ReactNode} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {ErroApi} from './api';

/* ---------- capas (imagens configuráveis por página/mostrador) ---------- */
let capasCache: Record<string, string> | null = null;
let capasPromessa: Promise<Record<string, string>> | null = null;
const ouvintes = new Set<(c: Record<string, string>) => void>();
function buscarCapas() {
  if (!capasPromessa) {
    capasPromessa = fetch('/api/capas', {credentials: 'same-origin'}).then((r) => (r.ok ? r.json() : {capas: {}}))
      .then((j) => { capasCache = j.capas || {}; ouvintes.forEach((f) => f(capasCache!)); return capasCache!; })
      .catch(() => ({}));
  }
  return capasPromessa;
}
export function recarregarCapas() { capasPromessa = null; return buscarCapas(); }
export function useCapas() {
  const [c, setC] = useState<Record<string, string>>(capasCache || {});
  useEffect(() => { ouvintes.add(setC); buscarCapas(); return () => { ouvintes.delete(setC); }; }, []);
  return c;
}

/* ---------- avatar: imagem ou iniciais sobre degradê (cor estável pelo nome) ---------- */
const DEGRADES = [
  ['#1f4d3a', '#4f8a5b'], ['#2f6f73', '#7fb7a4'], ['#3d5a2a', '#9cc56b'], ['#5a4a2a', '#c9a66b'],
  ['#24425c', '#6e9cc0'], ['#4a3657', '#a07fb6'], ['#6b3a2e', '#d08a6a'], ['#2c4a3f', '#c6f36b'],
];
const hash = (s: string) => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); };
export const degradeDe = (s: string) => { const [a, b] = DEGRADES[hash(s || '?') % DEGRADES.length]; return `linear-gradient(135deg, ${a}, ${b})`; };
const iniciais = (nome: string) => {
  const ps = (nome || '?').replace(/[()\-–·,.]/g, ' ').split(/\s+/).filter((p) => p && !/^(de|da|do|das|dos|e)$/i.test(p));
  const sigla = ps.find((p) => /^[A-Z0-9]{2,6}$/.test(p));
  if (sigla) return sigla.slice(0, 3);
  return ((ps[0]?.[0] || '?') + (ps[1]?.[0] || '')).toUpperCase();
};

export function Avatar({nome, url, tamanho = 40, quadrado = false, rotulo}: {nome: string; url?: string | null; tamanho?: number; quadrado?: boolean; rotulo?: string}) {
  const [falhou, setFalhou] = useState(false);
  const estilo = {width: tamanho, height: tamanho, borderRadius: quadrado ? Math.round(tamanho * 0.28) : '50%', fontSize: Math.max(11, Math.round(tamanho * 0.36))};
  // quadrado = logo de órgão/empresa: inteiro, sobre fundo branco (logo largo não pode ser cortado); redondo = foto de pessoa
  if (url && !falhou) return <img className={`olivia-avatar${quadrado ? ' logo' : ''}`} src={url} alt={rotulo || nome} style={estilo} onError={() => setFalhou(true)} />;
  return <span className="olivia-avatar" role="img" aria-label={rotulo || nome} style={{...estilo, background: degradeDe(nome)}}>{iniciais(nome)}</span>;
}

/* ---------- envio de imagem ---------- */
export async function enviarImagem(arquivo: File): Promise<string> {
  if (arquivo.size > 3 * 1024 * 1024) throw new ErroApi('Imagem maior que 3 MB. Reduza o tamanho e tente de novo.', 413);
  if (!/^image\/(png|jpeg|webp)$/.test(arquivo.type)) throw new ErroApi('Formato não aceito. Use PNG, JPG ou WEBP.', 415);
  const r = await fetch('/api/imagens', {method: 'POST', credentials: 'same-origin', headers: {'X-Requested-With': 'fetch', 'Content-Type': arquivo.type}, body: arquivo});
  let j: any = {};
  try { j = await r.json(); } catch { /* sem corpo */ }
  if (!r.ok) throw new ErroApi(j.erro || `Erro ao enviar (${r.status}).`, r.status);
  return j.url;
}

/** Campo de imagem: mostra a atual (ou as iniciais), envia ao escolher o arquivo, permite remover. */
export function CampoImagem({rotulo, nome, valor, aoMudar, quadrado = true, ajuda}: {rotulo: string; nome: string; valor?: string | null; aoMudar: (url: string | null) => void | Promise<void>; quadrado?: boolean; ajuda?: string}) {
  const entrada = useRef<HTMLInputElement>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const escolher = async (f?: File) => {
    if (!f) return;
    setErro(''); setOcupado(true);
    try { await aoMudar(await enviarImagem(f)); } catch (e: any) { setErro(e.message); } finally { setOcupado(false); if (entrada.current) entrada.current.value = ''; }
  };
  return (
    <VStack gap={1}>
      <Text weight="semibold">{rotulo}</Text>
      <HStack gap={3} vAlign="center" wrap="wrap">
        <Avatar nome={nome} url={valor} tamanho={64} quadrado={quadrado} />
        <input ref={entrada} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => escolher(e.target.files?.[0])} />
        <Button label={valor ? 'Trocar imagem' : 'Enviar imagem'} size="sm" isLoading={ocupado} onClick={() => entrada.current?.click()} />
        {valor && <Button label="Remover" size="sm" variant="ghost" onClick={() => aoMudar(null)} />}
      </HStack>
      <Text type="supporting">{erro || ajuda || 'PNG, JPG ou WEBP, até 3 MB. Sem imagem, aparecem as iniciais.'}</Text>
    </VStack>
  );
}

/* ---------- botão verde-limão (ação principal) ---------- */
export function BotaoLimao({rotulo, aoClicar, icone = '↗', tipo = 'button'}: {rotulo: string; aoClicar?: () => void; icone?: ReactNode; tipo?: 'button' | 'submit'}) {
  return (
    <button type={tipo} className="olivia-limao" onClick={aoClicar}>
      <span>{rotulo}</span>{icone && <i aria-hidden="true">{icone}</i>}
    </button>
  );
}

/* ---------- hero / cabeçalho de página ---------- */
export function Hero({slot, rotulo, titulo, destaque, subtitulo, acoes, avatar, compacto, children}: {
  slot?: string; rotulo?: string; titulo: ReactNode; destaque?: string; subtitulo?: ReactNode; acoes?: ReactNode; avatar?: ReactNode; compacto?: boolean; children?: ReactNode;
}) {
  const capas = useCapas();
  const img = slot ? capas[slot] : undefined;
  return (
    <header className={'olivia-hero' + (compacto ? ' compacto' : '') + (img ? ' com-imagem' : '')}
      style={img ? {backgroundImage: `linear-gradient(100deg, rgba(14,40,30,.92) 0%, rgba(20,55,40,.72) 45%, rgba(20,55,40,.15) 100%), url("${img}")`} : undefined}>
      <div className="olivia-hero-conteudo">
        {rotulo && <span className="olivia-hero-rotulo"><b aria-hidden="true" />{rotulo}</span>}
        <div className="olivia-hero-titulo">
          {avatar}
          <h1>{titulo}{destaque && <> <em>{destaque}</em></>}</h1>
        </div>
        {subtitulo && <div className="olivia-hero-sub">{subtitulo}</div>}
        {acoes && <div className="olivia-hero-acoes">{acoes}</div>}
      </div>
      {children && <div className="olivia-hero-lado">{children}</div>}
    </header>
  );
}

const FUNDO_HERO = 'radial-gradient(120% 140% at 100% 0%, rgba(198,243,107,.28) 0%, rgba(198,243,107,0) 45%), linear-gradient(120deg, #0f2e22 0%, #1f4d3a 55%, #3f7a4f 100%)';
const FUNDO_MOSTRADOR: Record<string, string> = {
  'mostrador-analisar': 'radial-gradient(90% 120% at 100% 0%, rgba(198,243,107,.35), rgba(198,243,107,0) 55%), linear-gradient(135deg, #123528, #2e6a48)',
  'mostrador-pendencias': 'radial-gradient(90% 120% at 100% 0%, rgba(255,214,140,.30), rgba(255,214,140,0) 55%), linear-gradient(135deg, #1d4a4c, #3f8a7a)',
};
/** Cartão com faixa de imagem no topo (ou degradê enquanto não há imagem). */
export function Mostrador({slot, titulo, numero, legenda, children}: {slot: string; titulo: string; numero?: ReactNode; legenda?: string; children: ReactNode}) {
  const capas = useCapas();
  const img = capas[slot];
  return (
    <section className="olivia-mostrador">
      <div className="olivia-mostrador-capa" style={{backgroundImage: img ? `linear-gradient(180deg, rgba(14,40,30,.05), rgba(14,40,30,.75)), url("${img}")` : (FUNDO_MOSTRADOR[slot] || degradeDe(slot))}}>
        <span>{titulo}</span>{numero !== undefined && <strong>{numero}</strong>}
        {legenda && <small>{legenda}</small>}
      </div>
      <div className="olivia-mostrador-corpo">{children}</div>
    </section>
  );
}

/** Botão (para o hero) que envia o logo do órgão; vale para todos os editais do mesmo órgão. */
export function TrocarLogoOrgao({orgao, temLogo, aoMudar, variante = 'hero'}: {orgao: string; temLogo: boolean; aoMudar: () => void; variante?: 'hero' | 'cartao'}) {
  const entrada = useRef<HTMLInputElement>(null);
  const [estado, setEstado] = useState('');
  const salvar = async (url: string | null) => {
    const r = await fetch('/api/orgaos/logo', {method: 'PUT', credentials: 'same-origin', headers: {'X-Requested-With': 'fetch', 'Content-Type': 'application/json'},
      body: JSON.stringify({orgao, url})});
    if (!r.ok) throw new ErroApi((await r.json().catch(() => ({}))).erro || 'Não foi possível salvar o logo.', r.status);
  };
  const escolher = async (f?: File) => {
    if (!f) return;
    setEstado('Enviando…');
    try { await salvar(await enviarImagem(f)); setEstado(''); aoMudar(); } catch (e: any) { setEstado(e.message); }
    if (entrada.current) entrada.current.value = '';
  };
  return (
    <>
      <input ref={entrada} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => escolher(e.target.files?.[0])} />
      <button type="button" className={variante === 'cartao' ? 'olivia-logo-enviar' : 'olivia-fantasma'} onClick={() => entrada.current?.click()}>{temLogo ? 'Trocar logo do órgão' : 'Enviar logo do órgão'}</button>
      {temLogo && <button type="button" className="olivia-fantasma" onClick={() => salvar(null).then(aoMudar).catch((e) => setEstado(e.message))}>Remover logo</button>}
      {estado && <span style={{fontSize: 13, color: variante === 'cartao' ? 'var(--color-text-secondary)' : 'rgba(255,255,255,.85)'}}>{estado}</span>}
    </>
  );
}

/** Configurações · imagens das páginas e dos mostradores (só administrador). */
export function ImagensSistema() {
  const [slots, setSlots] = useState<Record<string, string>>({});
  const [capas, setCapas] = useState<Record<string, string>>({});
  const [erro, setErro] = useState('');
  const carregar = () => fetch('/api/capas', {credentials: 'same-origin'}).then((r) => r.json()).then((j) => { setSlots(j.slots || {}); setCapas(j.capas || {}); });
  useEffect(() => { carregar(); }, []);
  const mudar = async (slot: string, url: string | null) => {
    setErro('');
    const r = await fetch(`/api/capas/${slot}`, {method: 'PUT', credentials: 'same-origin', headers: {'X-Requested-With': 'fetch', 'Content-Type': 'application/json'}, body: JSON.stringify({url})});
    if (!r.ok) { setErro((await r.json().catch(() => ({}))).erro || 'Não foi possível salvar.'); return; }
    await carregar(); recarregarCapas();
  };
  return (
    <section className="olivia-imagens-sistema">
      <h2>Imagens do sistema</h2>
      <p>Fotos dos cabeçalhos das páginas e dos mostradores da Visão geral. Sem foto, aparece o degradê verde. Prefira imagens largas (1600 × 600 px).</p>
      {erro && <p role="alert" style={{color: 'var(--color-text-error)'}}>{erro}</p>}
      <div className="olivia-imagens-grade">
        {Object.entries(slots).map(([slot, nome]) => (
          <div key={slot} className="olivia-imagem-slot">
            <div className="capa" style={{backgroundImage: capas[slot] ? `url("${capas[slot]}")` : (FUNDO_MOSTRADOR[slot] || FUNDO_HERO)}} />
            <CampoImagemCapa rotulo={nome} temImagem={!!capas[slot]} aoMudar={(u) => mudar(slot, u)} />
          </div>
        ))}
      </div>
    </section>
  );
}

function CampoImagemCapa({rotulo, temImagem, aoMudar}: {rotulo: string; temImagem: boolean; aoMudar: (u: string | null) => Promise<void>}) {
  const entrada = useRef<HTMLInputElement>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const escolher = async (f?: File) => {
    if (!f) return;
    setErro(''); setOcupado(true);
    try { await aoMudar(await enviarImagem(f)); } catch (e: any) { setErro(e.message); } finally { setOcupado(false); if (entrada.current) entrada.current.value = ''; }
  };
  return (
    <VStack gap={1}>
      <Text weight="semibold">{rotulo}</Text>
      <input ref={entrada} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => escolher(e.target.files?.[0])} />
      <HStack gap={2}>
        <Button label={temImagem ? 'Trocar' : 'Enviar foto'} size="sm" isLoading={ocupado} onClick={() => entrada.current?.click()} />
        {temImagem && <Button label="Remover" size="sm" variant="ghost" onClick={() => aoMudar(null)} />}
      </HStack>
      {erro && <Text type="supporting">{erro}</Text>}
    </VStack>
  );
}
