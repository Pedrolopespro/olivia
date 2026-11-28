import {useEffect, useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Grid} from '@astryxdesign/core/Grid';
import {Banner} from '@astryxdesign/core/Banner';
import {Spinner} from '@astryxdesign/core/Spinner';
import {api} from '../api';
import {BarraClicavel, data, dataHora, Situacao} from '../comum';
import {BotaoLimao, Hero, Mostrador} from '../visual';

export default function VisaoGeral() {
  const [d, setD] = useState<any>(null);
  const [erro, setErro] = useState('');
  const navegar = useNavigate();
  const carregar = () => api('GET', '/api/visao-geral').then(setD).catch((e) => setErro(e.message));
  useEffect(() => { carregar(); }, []);
  if (erro) return <Banner status="error" title={erro} container="card"><Button label="Tentar de novo" onClick={carregar} /></Banner>;
  if (!d) return <VStack padding={8} hAlign="center"><Spinner label="Carregando" /></VStack>;
  const totalRec = Object.values(d.recebidos as Record<string, number>).reduce((a, b) => a + b, 0);
  const totalAtr = d.atrasadas['Prazo interno'] + d.atrasadas['Prazo oficial'];

  return (
    <VStack gap={5} hAlign="stretch">
      <Hero slot="visao-geral" rotulo="Olivia · operação" titulo="Licitações sob controle," destaque="do edital ao resultado"
        subtitulo="Fila de editais, prazos e serviços prioritários em um só lugar."
        acoes={<><BotaoLimao rotulo="Revisar editais recebidos" aoClicar={() => navegar('/editais?modo=recebidos')} />
          <button type="button" className="olivia-fantasma" onClick={() => navegar('/acompanhamento')}>Ver agenda</button></>}>
        <div className="olivia-hero-num"><strong>{totalRec}</strong><span>editais na fila</span></div>
        <div className="olivia-hero-num"><strong>{d.participacoes_ativas}</strong><span>participações ativas</span></div>
        <div className="olivia-hero-num"><strong>{totalAtr}</strong><span>pendências atrasadas</span></div>
      </Hero>
      <Grid columns={{minWidth: 320}} gap={4}>
        <Mostrador slot="mostrador-analisar" titulo="Editais para analisar" numero={totalRec + d.prontas_para_analise} legenda="Recebidos sem triagem + participações prontas">
          <VStack gap={2} hAlign="stretch">
            <Text type="supporting">Fila de Recebidos (ainda sem triagem)</Text>
            {Object.entries(d.recebidos as Record<string, number>).map(([e, n]) => (
              <BarraClicavel key={e} rotulo={e} valor={n} max={totalRec} aoClicar={() => navegar(`/editais?modo=recebidos&situacao=${encodeURIComponent(e)}`)} />
            ))}
            <Text type="supporting">Participações já vinculadas</Text>
            <BarraClicavel rotulo="Prontas para análise" valor={d.prontas_para_analise} max={d.participacoes_ativas}
              aoClicar={() => navegar(`/editais?situacao=${encodeURIComponent('Pronto para análise')}`)} />
          </VStack>
        </Mostrador>
        <Mostrador slot="mostrador-pendencias" titulo="Pendências atrasadas" numero={totalAtr} legenda="Prazos internos e oficiais vencidos">
          <VStack gap={2} hAlign="stretch">
            <BarraClicavel rotulo="Prazos internos" valor={d.atrasadas['Prazo interno']} max={totalAtr} aoClicar={() => navegar('/pendencias?tipo=Prazo interno')} />
            <BarraClicavel rotulo="Prazos oficiais" valor={d.atrasadas['Prazo oficial']} max={totalAtr} aoClicar={() => navegar('/pendencias?tipo=Prazo oficial')} />
            {d.atrasadas_lista.length ? d.atrasadas_lista.map((a: any) => (
              <HStack key={a.id} hAlign="between" vAlign="center" gap={2} wrap="wrap">
                <VStack gap={0}><Text>{a.nome}</Text><Text type="supporting">{a.rotulo} · venceu {dataHora(a.vence_em)}</Text></VStack>
                <Button label="Abrir" size="sm" onClick={() => navegar(`/editais/p/${a.pid}?aba=${a.aba}`)} />
              </HStack>
            )) : <Text type="supporting">Nenhuma pendência atrasada.</Text>}
          </VStack>
        </Mostrador>
      </Grid>
      <Card padding={5}>
        <VStack gap={3} hAlign="stretch">
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
            <Heading level={2}>Serviços prioritários</Heading>
            <Button label="Ver Kanban" variant="ghost" onClick={() => navegar('/acompanhamento?vista=kanban')} />
          </HStack>
          {d.servicos.length ? (
            <div style={{overflowX: 'auto'}}>
              <table className="olivia-tabela">
                <thead><tr><th>Participação</th><th>Etapa</th><th>Próxima ação</th><th>Responsável</th><th>Prazo</th><th /></tr></thead>
                <tbody>{d.servicos.map((s: any) => (
                  <tr key={s.id}>
                    <td>{s.prioridade ? '★ ' : ''}{s.rotulo}</td><td><Situacao s={s.situacao} /></td><td>{s.proxima_acao}</td>
                    <td>{s.responsavel || '—'}</td><td>{s.prazo ? dataHora(s.prazo) : '—'}</td>
                    <td><Button label="Analisar edital" size="sm" onClick={() => navegar(`/editais/p/${s.id}`)} /></td>
                  </tr>))}</tbody>
              </table>
            </div>
          ) : <Text type="supporting">Nenhuma participação em análise ou aprovada para disputar.</Text>}
        </VStack>
      </Card>
      {d.retornos.length > 0 && (
        <Card padding={5}>
          <VStack gap={2} hAlign="stretch">
            <Heading level={2}>Retornos a investidores</Heading>
            {d.retornos.map((r: any) => (
              <HStack key={r.id} hAlign="between" vAlign="center" gap={2} wrap="wrap">
                <VStack gap={0}><Text>{r.investidor}</Text><Text type="supporting">{r.rotulo} · retorno {data(r.data)}</Text></VStack>
                <Button label="Abrir projeto" size="sm" onClick={() => navegar(`/investidores/projeto/${r.id}`)} />
              </HStack>
            ))}
          </VStack>
        </Card>
      )}
    </VStack>
  );
}
