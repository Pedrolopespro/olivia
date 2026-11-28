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
  'Pronto para análise': 'blue', 'Em análise': 'purple', 'Aprovado para disputar': 'teal', 'Disputado': 'orange',
  'Ganho': 'success', 'Perdido': 'error', 'Não vai disputar': 'neutral',
  'Recebido': 'neutral', 'Em processamento': 'info', 'Pronto para revisão': 'success', 'Aguardando correção': 'warning',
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
