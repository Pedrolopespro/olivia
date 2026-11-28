import {useEffect, useState} from 'react';
import {useNavigate, useSearchParams} from 'react-router-dom';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Spinner} from '@astryxdesign/core/Spinner';
import {Selector} from '@astryxdesign/core/Selector';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {BotaoLimao, Hero} from '../visual';
import {api} from '../api';
import {BRL, dataHora} from '../comum';
import {MudarSituacao} from '../ficha/Analise';

const FUSO = 'America/Sao_Paulo';
const COR_TIPO: Record<string, any> = {'Abertura da sessão': 'blue', 'Prazo oficial': 'purple', 'Prazo interno': 'neutral'};

export default function Acompanhamento() {
  const [qs, setQs] = useSearchParams();
  const vista = qs.get('vista') === 'kanban' ? 'kanban' : 'agenda';
  const cliente = qs.get('cliente') || '';
  const dias = qs.get('dias') === '30' ? '30' : '7';
  const tipo = qs.get('tipo') || '';
  const [clientes, setClientes] = useState<{value: string; label: string}[]>([]);
  const [d, setD] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [mudar, setMudar] = useState<any>(null);
  const navegar = useNavigate();
  const mudarQs = (k: string, v: string) => { const p = new URLSearchParams(qs); if (v) p.set(k, v); else p.delete(k); setQs(p); };
  const carregar = () => {
    setErro('');
    const url = vista === 'agenda' ? `/api/agenda?${new URLSearchParams({dias, cliente, tipo})}` : `/api/kanban?${new URLSearchParams({cliente})}`;
    api('GET', url).then((r) => setD({...r, _vista: vista})).catch((e) => setErro(e.message));
  };
  useEffect(() => { setD(null); carregar(); }, [qs.toString()]);
  useEffect(() => { api('GET', '/api/clientes').then((r) => setClientes(r.itens.map((c: any) => ({value: c.id, label: c.nome})))).catch(() => null); }, []);

  const hoje = new Date().toLocaleDateString('en-CA', {timeZone: FUSO});
  const grupos: Record<string, any[]> = {};
  if (vista === 'agenda' && d?.eventos) {
    for (const e of d.eventos) {
      const dia = new Date(e.quando).toLocaleDateString('en-CA', {timeZone: FUSO});
      (grupos[dia] ??= []).push(e);
    }
  }
  const tituloDia = (dia: string) => {
    const t = new Date(dia + 'T12:00:00-03:00').toLocaleDateString('pt-BR', {weekday: 'long', day: '2-digit', month: '2-digit', timeZone: FUSO});
    return (dia === hoje ? 'Hoje · ' : '') + t;
  };
  const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', {hour: '2-digit', minute: '2-digit', timeZone: FUSO});

  return (
    <VStack gap={5} hAlign="stretch">
      <Hero slot="acompanhamento" rotulo="Acompanhamento" titulo="Agenda e" destaque="kanban" compacto
        subtitulo="Sessões, prazos oficiais e internos por dia, ou as participações por situação." />
      <SegmentedControl label="Vista" value={vista} onChange={(v) => mudarQs('vista', v === 'kanban' ? 'kanban' : '')}>
        <SegmentedControlItem value="agenda" label="Calendário · Agenda" />
        <SegmentedControlItem value="kanban" label="Kanban" />
      </SegmentedControl>
      <HStack gap={3} wrap="wrap" vAlign="end">
        <div style={{minWidth: 220}}><Selector label="Cliente" value={cliente} hasClear hasSearch placeholder="Todos os clientes" options={clientes} onChange={(v) => mudarQs('cliente', v || '')} /></div>
        {vista === 'agenda' && (<>
          <div style={{minWidth: 200}}><Selector label="Período" value={dias} onChange={(v) => mudarQs('dias', v === '30' ? '30' : '')}
            options={[{value: '7', label: 'Próximos 7 dias'}, {value: '30', label: 'Próximos 30 dias'}]} /></div>
          <div style={{minWidth: 220}}><Selector label="Tipo de evento" value={tipo} hasClear placeholder="Todos" onChange={(v) => mudarQs('tipo', v || '')}
            options={['Abertura da sessão', 'Prazo oficial', 'Prazo interno'].map((x) => ({value: x, label: x}))} /></div>
        </>)}
      </HStack>
      {erro ? <Banner status="error" title={erro} container="card"><Button label="Tentar de novo" onClick={carregar} /></Banner>
        : !d || d._vista !== vista ? <VStack padding={8} hAlign="center"><Spinner label="Carregando" /></VStack>
        : vista === 'agenda' ? (
          Object.keys(grupos).length === 0 ? <Text type="supporting">Nenhum evento neste período.</Text> : (
            <VStack gap={4} hAlign="stretch">
              {Object.keys(grupos).sort().map((dia) => (
                <Card key={dia} padding={5}>
                  <VStack gap={3} hAlign="stretch">
                    <Heading level={2}>{tituloDia(dia)}</Heading>
                    {grupos[dia].map((e, i) => (
                      <HStack key={i} gap={3} vAlign="start" hAlign="between" wrap="wrap">
                        <HStack gap={3} vAlign="start">
                          <Text weight="bold" style={{minWidth: 52}}>{hora(e.quando)}</Text>
                          <VStack gap={0}>
                            <HStack gap={2} vAlign="center" wrap="wrap"><Badge variant={COR_TIPO[e.tipo]} label={e.tipo} /></HStack>
                            <Text>{e.titulo}</Text>
                            {e.detalhe && <Text type="supporting">{e.detalhe}</Text>}
                          </VStack>
                        </HStack>
                        <Button label="Abrir" size="sm" onClick={() => navegar(`/editais/p/${e.pid}${e.aba && e.aba !== 'resumo' ? `?aba=${e.aba}` : ''}`)} />
                      </HStack>
                    ))}
                  </VStack>
                </Card>
              ))}
            </VStack>
          )
        ) : (
          <div className="olivia-kanban" tabIndex={0} aria-label="Kanban por situação">
            {d.colunas.map((col: any) => (
              <Card key={col.situacao} variant="muted" padding={3}>
                <VStack gap={2} hAlign="stretch">
                  <Text weight="bold">{col.situacao} · {col.itens.length}</Text>
                  {col.itens.length === 0 && <Text type="supporting">Sem editais.</Text>}
                  {col.itens.map((p: any) => (
                    <Card key={p.id} padding={3}>
                      <VStack gap={1} hAlign="stretch">
                        <Text type="supporting">{p.cliente} · {p.numero}</Text>
                        <Text weight="semibold">{p.prioridade ? '★ ' : ''}{p.objeto}</Text>
                        <Text type="supporting">{dataHora(p.sessao_em)} · {p.sigiloso && !p.valor_referencia_centavos ? 'sigiloso' : BRL(p.valor_referencia_centavos)}</Text>
                        <HStack gap={1} wrap="wrap">
                          <Button label="Analisar edital" size="sm" variant="primary" onClick={() => navegar(`/editais/p/${p.id}`)} />
                          <Button label="Mudar status" size="sm" onClick={() => setMudar(p)} />
                        </HStack>
                      </VStack>
                    </Card>
                  ))}
                </VStack>
              </Card>
            ))}
          </div>
        )}
      {mudar && <MudarSituacao pid={mudar.id} p={mudar} situacoes={d.situacoes} origem="kanban" aoFechar={() => setMudar(null)} aoSalvar={() => { setMudar(null); carregar(); }} />}
    </VStack>
  );
}
