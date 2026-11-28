import {useEffect, useRef, useState} from 'react';
import {useLocation, useNavigate} from 'react-router-dom';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {TextInput} from '@astryxdesign/core/TextInput';
import {X} from 'lucide-react';
import {AI_ORB_LABELS, AiOrb, orbStateFor} from './components/ui/ai-orb';
import {api} from './api';

const TIPO: Record<string, {rotulo: string; cor: any}> = {
  registro: {rotulo: 'Registro', cor: 'blue'}, trecho: {rotulo: 'Trecho do edital', cor: 'purple'},
  a_confirmar: {rotulo: 'A confirmar', cor: 'warning'}, ausente: {rotulo: 'Sem registro', cor: 'neutral'},
};

/** Painel "Pergunte à Olivia": não é modal (o menu continua usável), mantém as respostas ao navegar e fecha com Esc. Só consulta. */
export default function Assistente({admin}: {admin: boolean}) {
  const [aberto, setAberto] = useState(false);
  const [pergunta, setPergunta] = useState('');
  const [respostas, setRespostas] = useState<any[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const entrada = useRef<HTMLDivElement>(null);
  const local = useLocation();
  const navegar = useNavigate();
  const pid = /^\/editais\/p\/([0-9a-f-]{36})/.exec(local.pathname)?.[1];

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && aberto) setAberto(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [aberto]);
  useEffect(() => { if (aberto) setTimeout(() => entrada.current?.querySelector('input')?.focus(), 50); }, [aberto]);

  const perguntar = async (q?: string) => {
    const texto = (q ?? pergunta).trim();
    if (texto.length < 3) return;
    setErro(''); setOcupado(true);
    try {
      const [r] = await Promise.all([api('POST', '/api/assistente', {pergunta: texto, participacao_id: pid}), new Promise((ok) => setTimeout(ok, 700))]);
      setRespostas([{pergunta: texto, ...r}, ...respostas].slice(0, 10));
      setPergunta('');
    } catch (e: any) { setErro(e.message); } finally { setOcupado(false); }
  };
  const estadoOrbe = orbStateFor({status: ocupado ? 'submitted' : erro ? 'error' : 'ready', hasDraft: pergunta.trim().length > 0, hasAnswered: respostas.length > 0});
  const sugestoes = [pid ? 'O que falta neste edital?' : 'Próximas sessões', pid ? 'Quais os prazos?' : 'Documentos pendentes da JFOES',
    'Investidores do 278/2026', ...(admin ? ['Mensalidades vencidas'] : [])];

  return (
    <>
      {!aberto && (
        <div className="olivia-assistente">
          <Button label="Pergunte à Olivi.ia" variant="primary" icon={<AiOrb size="sm" state="idle" decorative colorToken="--olivia-limao" settleMs={8000} />} onClick={() => setAberto(true)} />
        </div>
      )}
      {aberto && (
        <section className="olivia-painel-assistente" aria-label="Pergunte à Olivia">
          <Card padding={4} elevation="high" width="100%">
            <VStack gap={3} hAlign="stretch">
              <HStack hAlign="between" vAlign="center">
                <HStack gap={3} vAlign="center">
                  <AiOrb size="lg" state={estadoOrbe} decorative />
                  <VStack gap={0}>
                    <Heading level={2}>Olivi.ia</Heading>
                    <Text type="supporting" aria-live="polite">{AI_ORB_LABELS[estadoOrbe]}</Text>
                  </VStack>
                </HStack>
                <Button label="Fechar" variant="ghost" size="sm" icon={<X size={14} />} onClick={() => setAberto(false)} />
              </HStack>
              <Text type="supporting">Consulta os registros e o texto dos editais. Não altera nada.{pid ? ' Perguntas sem número se referem ao edital aberto.' : ''}</Text>
              <form onSubmit={(e) => { e.preventDefault(); perguntar(); }}>
                <div ref={entrada}>
                  <HStack gap={2} vAlign="end">
                    <div style={{flex: 1}}><TextInput label="Pergunta" value={pergunta} onChange={setPergunta} placeholder="O que falta no 278/2026 da JFOES?" /></div>
                    <Button label="Perguntar" type="submit" variant="primary" isLoading={ocupado} />
                  </HStack>
                </div>
              </form>
              <HStack gap={1} wrap="wrap">{sugestoes.map((s) => <Button key={s} label={s} size="sm" onClick={() => perguntar(s)} />)}</HStack>
              {erro && <Banner status="error" title={erro} container="card" />}
              <div className="olivia-respostas" aria-live="polite">
                {respostas.map((r, i) => (
                  <VStack key={i} gap={2} hAlign="stretch" paddingBlock={2}>
                    <Text weight="semibold">“{r.pergunta}”</Text>
                    {(r.resposta_ia || r.resposta) && <Text>{r.resposta_ia || r.resposta}</Text>}
                    {r.blocos.map((b: any, j: number) => (
                      <Card key={j} variant="muted" padding={3}>
                        <VStack gap={2} hAlign="stretch">
                          <Text weight="semibold">{b.titulo}</Text>
                          {b.itens.map((it: any, k: number) => (
                            <VStack key={k} gap={0}>
                              <HStack gap={2} vAlign="start"><span style={{flexShrink: 0}}><Badge variant={TIPO[it.tipo]?.cor || 'neutral'} label={TIPO[it.tipo]?.rotulo || it.tipo} /></span>
                                <Text>{it.texto}</Text></HStack>
                              {it.fonte && <Text type="supporting">Fonte: {it.fonte}</Text>}
                              {it.link && <HStack><Button label={it.rotulo_link || 'Abrir'} size="sm" variant="ghost" onClick={() => navegar(it.link)} /></HStack>}
                            </VStack>
                          ))}
                          {b.link && <HStack><Button label={b.rotulo_link || 'Abrir'} size="sm" onClick={() => navegar(b.link)} /></HStack>}
                        </VStack>
                      </Card>
                    ))}
                    <Text type="supporting">Informação de {r.em}{r.ia_ligada ? '' : ' · resposta por busca (IA desligada)'}</Text>
                  </VStack>
                ))}
              </div>
            </VStack>
          </Card>
        </section>
      )}
    </>
  );
}
