import {useEffect, useState, type ReactNode} from 'react';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {Badge} from '@astryxdesign/core/Badge';

export const BRL = (centavos?: number | null) =>
  centavos == null ? 'A confirmar' : (centavos / 100).toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'});

const FUSO = 'America/Sao_Paulo';
export const dataHora = (iso?: string | null) => {
  if (!iso) return 'A confirmar';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'A confirmar';
  const dia = d.toLocaleDateString('pt-BR', {timeZone: FUSO});
  const hora = d.toLocaleTimeString('pt-BR', {timeZone: FUSO, hour: '2-digit', minute: '2-digit'});
  return `${dia} às ${hora} (Brasília)`;
};
export const data = (iso?: string | null) => {
  if (!iso) return 'A confirmar';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? 'A confirmar' : d.toLocaleDateString('pt-BR', {timeZone: FUSO});
};

export const COR_SITUACAO: Record<string, any> = {
  'Pronto para análise': 'info', 'Em análise': 'purple', 'Aprovado para disputar': 'teal', 'Disputado': 'orange',
  'Ganho': 'success', 'Perdido': 'error', 'Não vai disputar': 'neutral',
  'Recebido': 'neutral', 'Em processamento': 'neutral', 'Pronto para revisão': 'success', 'Aguardando correção': 'warning',
};
export const Situacao = ({s, arquivado}: {s: string; arquivado?: boolean}) => (
  <HStack gap={1}>
    {arquivado && <Badge variant="neutral" label="Arquivado" />}
    <Badge variant={COR_SITUACAO[s] || 'neutral'} label={s} />
  </HStack>
);

/** Caixa de confirmação com texto que explica o efeito; o botão diz o que acontece. */
export function useConfirmar() {
  const [estado, setEstado] = useState<{titulo: string; texto: ReactNode; verbo: string; perigo?: boolean; agir: () => Promise<void>} | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const confirmar = (titulo: string, texto: ReactNode, verbo: string, agir: () => Promise<void>, perigo = true) => {
    setErro('');
    setEstado({titulo, texto, verbo, agir, perigo});
  };
  const fechar = () => setEstado(null);
  const caixa = (
    <Dialog isOpen={estado !== null} onOpenChange={(a) => { if (!a) fechar(); }}>
      <DialogHeader title={estado?.titulo} onOpenChange={(a) => { if (!a) fechar(); }} />
      {estado && (
        <VStack gap={4} padding={6} hAlign="stretch">
          {erro && <Banner status="error" title={erro} container="card" />}
          <Text>{estado.texto}</Text>
          <HStack gap={2} hAlign="end">
            <Button label="Cancelar" onClick={fechar} />
            <Button label={estado.verbo} variant={estado.perigo ? 'destructive' : 'primary'} isLoading={ocupado}
              onClick={async () => {
                setOcupado(true);
                try { await estado.agir(); fechar(); } catch (e: any) { setErro(e.message); } finally { setOcupado(false); }
              }} />
          </HStack>
        </VStack>
      )}
    </Dialog>
  );
  return {confirmar, caixa};
}

/** Linha "rótulo · valor" com "A confirmar" para campo ausente e a fonte quando houver. */
export const Fato = ({rotulo, valor, fonte}: {rotulo: string; valor?: ReactNode; fonte?: string}) => (
  <HStack gap={2} vAlign="start" wrap="wrap">
    <Text type="supporting" style={{width: 190, flexShrink: 0}}>{rotulo}</Text>
    <VStack gap={0} style={{flex: '1 1 200px', minWidth: 0}}>
      <Text>{valor == null || valor === '' ? 'A confirmar' : valor}</Text>
      {fonte && <Text type="supporting" size="xsm">{fonte}</Text>}
    </VStack>
  </HStack>
);

/** true em telas estreitas (celular): listas viram cartões em vez de tabela. */
export function useEstreito(px = 760) {
  const consulta = `(max-width: ${px}px)`;
  const [estreito, setEstreito] = useState(() => typeof window !== 'undefined' && window.matchMedia(consulta).matches);
  useEffect(() => {
    const m = window.matchMedia(consulta);
    const f = () => setEstreito(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, [consulta]);
  return estreito;
}

/** Abre uma janela só com o conteúdo e chama a impressão do navegador ("Salvar como PDF"). */
export function imprimirElemento(id: string, titulo = 'Documento', janela?: Window | null) {
  const el = document.getElementById(id);
  if (!el) { janela?.close(); return; }
  const w = janela || window.open('', '_blank');
  if (!w) { window.print(); return; }
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]!));
  w.document.open();
  w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>
body{font:13.5px/1.55 system-ui,-apple-system,Segoe UI,sans-serif;margin:40px;color:#111}h1,h2,h3{margin:14px 0 6px}h1{font-size:22px}h2{font-size:17px}h3{font-size:15px}
table{width:100%;border-collapse:collapse;margin:8px 0}th,td{text-align:left;border-bottom:1px solid #ccc;padding:5px 6px;vertical-align:top}
.olivia-pre{white-space:pre-wrap}.rodape{margin-top:28px;color:#555;font-size:11.5px;border-top:1px solid #ccc;padding-top:8px}</style></head><body>${el.innerHTML}</body></html>`);
  w.document.close();
  w.focus();
  w.print();
}

/** Barra clicável (gráfico simples e acessível): leva ao filtro ou registro de origem. */
export function BarraClicavel({rotulo, valor, max, aoClicar}: {rotulo: string; valor: number; max: number; aoClicar: () => void}) {
  return (
    <button type="button" className="olivia-barra-btn" onClick={aoClicar} aria-label={`${rotulo}: ${valor}`}>
      <span className="r">{rotulo}</span><strong>{valor}</strong>
      <span className="t"><i style={{width: `${max ? (100 * valor) / max : 0}%`}} /></span>
    </button>
  );
}
