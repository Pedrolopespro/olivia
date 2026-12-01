import {useEffect, useState} from 'react';
import {useLocation, useNavigate, useParams, useSearchParams} from 'react-router-dom';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {Spinner} from '@astryxdesign/core/Spinner';
import {TabList, Tab} from '@astryxdesign/core/TabList';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {api} from '../api';
import {Avatar, Hero, TrocarLogoOrgao} from '../visual';
import {BRL, dataHora, Fato, Situacao, useConfirmar} from '../comum';
import Analise from '../ficha/Analise';
import Documentacao from '../ficha/Documentacao';
import Tarefas from '../ficha/Tarefas';
import Orgao from '../ficha/Orgao';
import InvestidoresAba from '../ficha/InvestidoresAba';
import {abrirResumo, baixarResumoPdf} from '../ficha/Preview';

const ABAS = [['resumo', 'Resumo'], ['analise', 'Análise completa'], ['docs', 'Documentação'], ['tarefas', 'Prazos e tarefas'],
  ['orgao', 'Pedidos e envios ao órgão'], ['investidores', 'Investidores vinculados'], ['historico', 'Histórico']];

export default function Participacao() {
  const {id} = useParams();
  const [qs, setQs] = useSearchParams();
  const local = useLocation() as any;
  const navegar = useNavigate();
  const aba = qs.get('aba') || 'resumo';
  const [p, setP] = useState<any>(null);
  const [f, setF] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState<string>(local.state?.aviso || '');
  const {confirmar, caixa} = useConfirmar();

  const carregar = () => Promise.all([api('GET', `/api/participacoes/${id}`), api('GET', `/api/participacoes/${id}/ficha`)])
    .then(([a, b]) => { setP(a); setF(b); }).catch((e) => setErro(e.message));
  const irPara = (novaAba: string, alvo?: string) => setQs(alvo ? {aba: novaAba, alvo} : {aba: novaAba}, {replace: true});
  useEffect(() => { carregar(); }, [id]);

  if (erro) return (
    <VStack gap={4}><Heading level={1}>Registro indisponível</Heading><Banner status="error" title={erro} container="card" />
      <HStack><Button label="Abrir lista de editais" href="/editais" /></HStack></VStack>);
  if (!p) return <VStack padding={8} hAlign="center"><Spinner label="Carregando" /></VStack>;

  const agir = async (metodo: string, url: string, msg: string, corpo?: any) => { await api(metodo, url, corpo); setAviso(msg); carregar(); };
  const voltar = () => (window.history.length > 1 ? navegar(-1) : navegar('/editais'));

  return (
    <VStack gap={5} hAlign="stretch">
      <HStack gap={2}><Button label="← Voltar" variant="ghost" onClick={voltar} /></HStack>
      <Hero rotulo={`${p.cliente} · ${p.modalidade || 'Edital'}`} titulo={`Edital ${p.numero}`} compacto
        avatar={<Avatar nome={p.orgao || 'Órgão'} url={p.orgao_logo} tamanho={76} quadrado rotulo={`Logo de ${p.orgao}`} />}
        subtitulo={<><div style={{fontWeight: 600}}>{p.orgao}</div><div>{p.objeto}</div></>}
        acoes={p.orgao ? <TrocarLogoOrgao orgao={p.orgao} temLogo={!!p.orgao_logo} aoMudar={carregar} /> : undefined}>
        <div className="olivia-hero-num"><strong style={{fontSize: 18}}>{p.situacao}</strong><span>{p.prioridade ? '★ Prioridade' : 'situação atual'}</span></div>
      </Hero>
      {aviso && <Banner status="success" title={aviso} container="card" />}
      {p.versao_considerada && p.versao_atual > p.versao_considerada && (
        <Banner status="warning" container="card" title="Republicação disponível"
          description={`A análise considera a versão ${p.versao_considerada}; a versão atual do edital é ${p.versao_atual}. Revise condições e exigências.`} />
      )}
      <HStack gap={2} wrap="wrap">
        <Button label="Resumo para o cliente" variant="primary" onClick={() => abrirResumo(id!)} />
        <Button label="Baixar resumo em PDF" onClick={() => baixarResumoPdf(id!)} />
        <Button label={p.prioridade ? 'Retirar prioridade' : 'Marcar prioridade'} onClick={() => agir('POST', `/api/participacoes/${id}/prioridade`, p.prioridade ? 'Prioridade retirada.' : 'Marcado como prioridade.', {prioridade: !p.prioridade})} />
        <Button label={p.arquivado ? 'Restaurar' : 'Arquivar'} onClick={() => p.arquivado ? agir('POST', `/api/participacoes/${id}/restaurar`, 'Participação restaurada.')
          : confirmar('Arquivar participação?', `${p.numero} · ${p.cliente} sai do acompanhamento ativo.`, 'Arquivar', () => agir('POST', `/api/participacoes/${id}/arquivar`, 'Participação arquivada.'), false)} />
        <Button label="Excluir" variant="ghost" onClick={() => confirmar('Excluir participação?', `${p.numero} · ${p.cliente} sai das listas e indicadores. O edital de origem e as outras empresas continuam.`,
          'Confirmar exclusão', async () => { await api('DELETE', `/api/participacoes/${id}`); navegar('/editais'); })} />
        {p.link_legado && <Button label="Ver análise no sistema anterior ↗" variant="ghost" href={p.link_legado} />}
      </HStack>
      <TabList value={aba} onChange={(v) => setQs(v === 'resumo' ? {} : {aba: v}, {replace: true})} hasDivider>
        {ABAS.map(([v, l]) => <Tab key={v} value={v} label={l} />)}
      </TabList>
      {aba === 'resumo' ? (
        <VStack gap={5} hAlign="stretch">
        <Card padding={6}>
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
            <VStack gap={1}>
              <Heading level={2}>Resumo para o cliente</Heading>
              <Text type="supporting">Página com o essencial para decidir: valor, datas, itens, regras para participar, garantias e entrega. O PDF tem o mesmo desenho.</Text>
            </VStack>
            <HStack gap={2} wrap="wrap">
              <button className="olivia-limao" onClick={() => abrirResumo(id!)}>Abrir resumo <i aria-hidden>→</i></button>
              <Button label="Baixar PDF" onClick={() => baixarResumoPdf(id!)} />
            </HStack>
          </HStack>
        </Card>
        <details className="olivia-dados-cadastrados" open><summary>Dados cadastrados do edital</summary>
        <Card padding={6}>
          <VStack gap={2} hAlign="stretch">
            <Fato rotulo="Cliente" valor={p.cliente} />
            <Fato rotulo="Órgão" valor={p.orgao} />
            <Fato rotulo="Modalidade e número" valor={`${p.modalidade || ''} ${p.numero || ''}`} />
            <Fato rotulo="Objeto" valor={p.objeto} />
            <Fato rotulo="Valor de referência" valor={p.sigiloso && !p.valor_referencia_centavos ? 'Sigiloso' : BRL(p.valor_referencia_centavos)} />
            <Fato rotulo="Critério de julgamento" valor={p.criterio} />
            <Fato rotulo="Lances" valor={p.disputa} />
            <Fato rotulo="Abertura da sessão" valor={dataHora(p.sessao_em)} />
            <Fato rotulo="Entrega ou início" valor={p.entrega} />
            <Fato rotulo="Versão do edital" valor={`${p.versao_atual}${p.versao_considerada ? ` (análise na versão ${p.versao_considerada})` : ''}`} />
            <Fato rotulo="Checklist" valor={p.exig_total ? `${p.exig_validadas} de ${p.exig_total} exigências validadas` : 'Sem exigências registradas'} />
            <HStack paddingBlock={2}><Button label="Ver análise completa →" variant="primary" onClick={() => setQs({aba: 'analise'}, {replace: true})} /></HStack>
          </VStack>
        </Card>
        </details>
        </VStack>
      ) : aba === 'analise' && f ? (
        <Analise pid={id!} f={f} recarregar={carregar} irPara={irPara} />
      ) : aba === 'docs' && f ? (
        <Documentacao pid={id!} f={f} recarregar={carregar} alvo={qs.get('alvo') || undefined} clienteId={p.cliente_id} />
      ) : aba === 'tarefas' && f ? (
        <Tarefas pid={id!} f={f} recarregar={carregar} />
      ) : aba === 'orgao' && f ? (
        <Orgao pid={id!} f={f} recarregar={carregar} />
      ) : aba === 'historico' ? (
        <Card padding={6}>
          <VStack gap={2}>
            <Heading level={2}>Histórico da participação</Heading>
            {p.historico.length ? p.historico.map((h: any, i: number) => (
              <Text key={i} type="supporting">{dataHora(h.em)} · {h.por} · {h.acao.replace(/_/g, ' ')}</Text>
            )) : <Text type="supporting">Nenhuma alteração registrada.</Text>}
          </VStack>
        </Card>
      ) : (
        <InvestidoresAba pid={id!} arquivada={p.arquivado} />
      )}
      {caixa}
    </VStack>
  );
}
