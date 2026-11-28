import {useEffect, useState} from 'react';
import {useNavigate, useSearchParams} from 'react-router-dom';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Grid} from '@astryxdesign/core/Grid';
import {Banner} from '@astryxdesign/core/Banner';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Selector} from '@astryxdesign/core/Selector';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Pagination} from '@astryxdesign/core/Pagination';
import {Table, pixel, proportional} from '@astryxdesign/core/Table';
import {Spinner} from '@astryxdesign/core/Spinner';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {MoreMenu} from '@astryxdesign/core/MoreMenu';
import {Avatar, Hero} from '../visual';
import {api} from '../api';
import {BRL, dataHora, Fato, Situacao, useConfirmar, useEstreito} from '../comum';

const ESTADOS = ['Recebido', 'Em processamento', 'Pronto para revisão', 'Aguardando correção'];

export default function Editais() {
  const [qs, setQs] = useSearchParams();
  const navegar = useNavigate();
  const modo = qs.get('modo') === 'recebidos' ? 'recebidos' : 'participacoes';
  const filtro = {q: qs.get('q') || '', cliente: qs.get('cliente') || '', situacao: qs.get('situacao') || '',
    arquivados: qs.get('arquivados') === '1', pagina: Number(qs.get('pagina') || 1)};
  const [dados, setDados] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [clientes, setClientes] = useState<{value: string; label: string}[]>([]);
  const [aviso, setAviso] = useState('');
  const [busca, setBusca] = useState(filtro.q);
  const {confirmar, caixa} = useConfirmar();

  const mudar = (novo: Record<string, string | number | boolean | null>, manterPagina = false) => {
    const p = new URLSearchParams(qs);
    for (const [k, v] of Object.entries(novo)) {
      if (v === '' || v === null || v === false) p.delete(k); else p.set(k, v === true ? '1' : String(v));
    }
    if (!manterPagina) p.delete('pagina');
    setQs(p);
  };

  const carregar = () => {
    setErro('');
    const p = new URLSearchParams({q: filtro.q, pagina: String(filtro.pagina), arquivados: String(filtro.arquivados)});
    if (modo === 'recebidos') p.set('estado', filtro.situacao);
    else { p.set('situacao', filtro.situacao); p.set('cliente', filtro.cliente); }
    api('GET', `/api/${modo === 'recebidos' ? 'recebidos' : 'participacoes'}?${p}`).then(setDados).catch((e) => setErro(e.message));
  };
  useEffect(() => { setDados(null); carregar(); }, [qs.toString()]);
  useEffect(() => {
    api('GET', '/api/clientes').then((r) => setClientes(r.itens.map((c: any) => ({value: c.id, label: c.nome})))).catch(() => null);
  }, []);
  useEffect(() => {
    const t = setTimeout(() => { if (busca !== filtro.q) mudar({q: busca}); }, 350);
    return () => clearTimeout(t);
  }, [busca]);

  const acao = async (metodo: string, url: string, msg: string, corpo?: any) => {
    await api(metodo, url, corpo);
    setAviso(msg);
    carregar();
  };
  const opcoesSit = (modo === 'recebidos' ? ESTADOS : dados?.situacoes || []).map((s: string) => ({
    value: s, label: `${s}${dados?.contagem?.[s] != null ? ` (${dados.contagem[s]})` : ''}`,
  }));

  return (
    <VStack gap={5} hAlign="stretch">
      <Hero slot="editais" rotulo="Editais" titulo="Do recebido à disputa," destaque="sem perder prazo"
        subtitulo="Revise os editais que chegam do Drive, vincule ao cliente e analise cada participação." />
      <SegmentedControl label="Vista" value={modo} onChange={(v) => setQs(new URLSearchParams(v === 'recebidos' ? {modo: v} : {}))}>
        <SegmentedControlItem value="participacoes" label="Participações" />
        <SegmentedControlItem value="recebidos" label="Recebidos do Drive" />
      </SegmentedControl>
      <HStack gap={3} vAlign="end" wrap="wrap">
        <div style={{flex: '1 1 260px'}}>
          <TextInput label="Buscar edital" type="search" value={busca} onChange={setBusca}
            placeholder={modo === 'recebidos' ? 'Número, órgão ou objeto' : 'Número, órgão, objeto ou cliente'} />
        </div>
        {modo === 'participacoes' && (
          <div style={{minWidth: 200}}>
            <Selector label="Cliente" value={filtro.cliente} hasClear hasSearch placeholder="Todos os clientes"
              onChange={(v) => mudar({cliente: v || ''})} options={clientes} />
          </div>
        )}
        <div style={{minWidth: 220}}>
          <Selector label="Situação" value={filtro.situacao} hasClear placeholder="Todas" onChange={(v) => mudar({situacao: v || ''})} options={opcoesSit} />
        </div>
        <SegmentedControl label="Ativos ou arquivados" value={filtro.arquivados ? 'arq' : 'atv'} onChange={(v) => mudar({arquivados: v === 'arq'})}>
          <SegmentedControlItem value="atv" label="Ativos" />
          <SegmentedControlItem value="arq" label="Arquivados" />
        </SegmentedControl>
        <Button label="Limpar busca" variant="ghost" onClick={() => { setBusca(''); setQs(new URLSearchParams(modo === 'recebidos' ? {modo} : {})); }} />
      </HStack>
      {aviso && <Banner status="success" title={aviso} container="card" />}
      {erro ? (
        <Banner status="error" title={erro} container="card"><Button label="Tentar de novo" onClick={carregar} /></Banner>
      ) : !dados ? (
        <VStack padding={8} hAlign="center"><Spinner label="Carregando" /></VStack>
      ) : modo === 'recebidos' ? (
        <Recebidos dados={dados} navegar={navegar} acao={acao} confirmar={confirmar} />
      ) : (
        <Participacoes dados={dados} navegar={navegar} acao={acao} confirmar={confirmar} filtrado={!!(filtro.q || filtro.cliente || filtro.situacao)} />
      )}
      {dados && dados.total > dados.por_pagina && (
        <Pagination page={filtro.pagina} totalItems={dados.total} pageSize={dados.por_pagina} onChange={(p) => mudar({pagina: p}, true)} />
      )}
      {caixa}
    </VStack>
  );
}

function Participacoes({dados, navegar, acao, confirmar, filtrado}: any) {
  const [resumo, setResumo] = useState<string | null>(null);
  if (!dados.itens.length) {
    return <EmptyState title={filtrado ? 'Nenhum edital encontrado' : 'Nenhuma participação ainda'}
      description={filtrado ? 'Ajuste a busca ou os filtros.' : 'Vincule um edital recebido a uma empresa em Recebidos do Drive.'}
      actions={!filtrado && <Button label="Ir para Recebidos" href="/editais?modo=recebidos" />} />;
  }
  return (
    <VStack gap={3} hAlign="stretch">
      <Text type="supporting">{dados.total} participação(ões)</Text>
      <Grid columns={{minWidth: 340}} gap={4}>
        {dados.itens.map((p: any) => (
          <Card key={p.id} padding={5}>
            <VStack gap={3} hAlign="stretch">
              <HStack hAlign="between" vAlign="start" gap={2}>
                <div className="olivia-cartao-edital-topo">
                  <Avatar nome={p.orgao || 'Órgão'} url={p.orgao_logo} tamanho={48} quadrado rotulo={`Logo de ${p.orgao}`} />
                  <VStack gap={0}>
                    <Text type="supporting">{p.cliente} · {p.modalidade} {p.numero}</Text>
                    <Heading level={3}>{p.objeto || 'Objeto a confirmar'}</Heading>
                  </VStack>
                </div>
                <MoreMenu label="Ações" alignment="end" items={[
                  {label: p.prioridade ? 'Retirar prioridade' : 'Marcar prioridade', onClick: () => acao('POST', `/api/participacoes/${p.id}/prioridade`, p.prioridade ? 'Prioridade retirada.' : 'Marcado como prioridade.', {prioridade: !p.prioridade})},
                  {label: p.arquivado ? 'Restaurar' : 'Arquivar', onClick: () => p.arquivado
                    ? acao('POST', `/api/participacoes/${p.id}/restaurar`, 'Participação restaurada.')
                    : confirmar('Arquivar participação?', `${p.numero} · ${p.cliente} sai do acompanhamento ativo. Dá para restaurar depois.`, 'Arquivar',
                      () => acao('POST', `/api/participacoes/${p.id}/arquivar`, 'Participação arquivada.'), false)},
                  {label: 'Excluir', onClick: () => confirmar('Excluir participação?',
                    `${p.numero} · ${p.cliente} · ${p.objeto} sai das listas e indicadores. O edital de origem e as participações de outras empresas continuam.`,
                    'Confirmar exclusão', () => acao('DELETE', `/api/participacoes/${p.id}`, 'Participação excluída.'))},
                ]} />
              </HStack>
              <Text type="supporting">{p.orgao}</Text>
              <HStack gap={2} wrap="wrap" vAlign="center">
                <Situacao s={p.situacao} arquivado={p.arquivado} />
                {p.prioridade && <Text type="supporting" weight="semibold">★ Prioridade</Text>}
              </HStack>
              <Text>{dataHora(p.sessao_em)} · {p.sigiloso && !p.valor_referencia_centavos ? 'Valor sigiloso' : BRL(p.valor_referencia_centavos)}</Text>
              {p.exig_total > 0 && <Text type="supporting">{p.exig_validadas} de {p.exig_total} exigências validadas</Text>}
              {resumo === p.id && (
                <VStack gap={1} paddingBlock={2}>
                  <Fato rotulo="Órgão" valor={p.orgao} />
                  <Fato rotulo="Valor de referência" valor={p.sigiloso && !p.valor_referencia_centavos ? 'Sigiloso' : BRL(p.valor_referencia_centavos)} />
                  <Fato rotulo="Abertura da sessão" valor={dataHora(p.sessao_em)} />
                  <Fato rotulo="Critério de julgamento" valor={p.criterio} />
                  <Fato rotulo="Lances" valor={p.disputa} />
                  <Fato rotulo="Entrega ou início" valor={p.entrega} />
                  <HStack paddingBlock={2}><Button label="Análise completa →" size="sm" variant="ghost" onClick={() => navegar(`/editais/p/${p.id}?aba=analise`)} /></HStack>
                </VStack>
              )}
              <HStack gap={2} wrap="wrap">
                <Button label={resumo === p.id ? 'Fechar resumo' : 'Ver resumo'} variant="secondary" aria-expanded={resumo === p.id}
                  onClick={() => setResumo(resumo === p.id ? null : p.id)} />
                <Button label="Analisar edital →" variant="primary" onClick={() => navegar(`/editais/p/${p.id}`)} />
              </HStack>
            </VStack>
          </Card>
        ))}
      </Grid>
    </VStack>
  );
}

function Recebidos({dados, navegar, acao, confirmar}: any) {
  const estreito = useEstreito();
  if (!dados.itens.length) {
    return <EmptyState title="Nenhum recebimento nesta seleção" description="Os editais colocados na pasta do Drive aparecem aqui depois do processamento." />;
  }
  if (estreito) {
    return (
      <VStack gap={3} hAlign="stretch">
        <Text type="supporting">{dados.total} recebimento(s)</Text>
        {dados.itens.map((r: any) => (
          <Card key={r.id} padding={4}>
            <VStack gap={2} hAlign="stretch">
              <Text weight="semibold">{r.identificacao.modalidade || 'Modalidade a confirmar'} {r.identificacao.numero || ''}</Text>
              <Text type="supporting">{r.identificacao.orgao || 'Órgão a confirmar'}</Text>
              <Text>{r.identificacao.objeto_curto || r.identificacao.objeto || r.arquivos?.[0] || ''}</Text>
              <HStack gap={2} wrap="wrap"><Situacao s={r.estado} arquivado={r.arquivado} />
                {r.vinculos?.length ? <Text type="supporting">Vinculado a {r.vinculos.map((v: any) => v.cliente).join(', ')}</Text> : null}</HStack>
              <Text type="supporting">WhatsApp: {r.aviso_whatsapp}</Text>
              <HStack gap={2} wrap="wrap">
                {r.estado === 'Pronto para revisão' && !r.arquivado && <Button label="Vincular ao cliente" variant="primary" onClick={() => navegar(`/editais/recebidos/${r.id}?vincular=1`)} />}
                <Button label="Revisar" onClick={() => navegar(`/editais/recebidos/${r.id}`)} />
              </HStack>
            </VStack>
          </Card>
        ))}
      </VStack>
    );
  }
  return (
    <VStack gap={3} hAlign="stretch">
      <Text type="supporting">{dados.total} recebimento(s)</Text>
      <Card padding={0}>
        <Table<any> data={dados.itens} idKey="id" hasHover verticalAlign="top" columns={[
          {key: 'edital', header: 'Edital', width: proportional(2), renderCell: (r: any) => (
            <VStack gap={0}>
              <Text weight="semibold">{r.identificacao.modalidade || 'Modalidade a confirmar'} {r.identificacao.numero || ''}</Text>
              <Text type="supporting">{r.identificacao.orgao || 'Órgão a confirmar'}</Text>
              <Text type="supporting">{r.identificacao.objeto_curto || r.identificacao.objeto || r.arquivos?.[0] || ''}</Text>
            </VStack>)},
          {key: 'estado', header: 'Situação', renderCell: (r: any) => (
            <VStack gap={1}>
              <Situacao s={r.estado} arquivado={r.arquivado} />
              {r.deixado_para_depois && <Text type="supporting">Deixado para depois</Text>}
              {r.vinculos?.length ? <Text type="supporting">Vinculado a {r.vinculos.map((v: any) => v.cliente).join(', ')}</Text>
                : r.edital_id ? <Text type="supporting">Edital conferido, sem empresa</Text> : null}
            </VStack>)},
          {key: 'aviso', header: 'WhatsApp', renderCell: (r: any) => <Text type="supporting">{r.aviso_whatsapp}</Text>},
          {key: 'acoes', header: 'Ações', width: pixel(300), renderCell: (r: any) => (
            <HStack gap={1}>
              {r.estado === 'Pronto para revisão' && !r.arquivado && <Button label="Vincular ao cliente" size="sm" variant="primary" onClick={() => navegar(`/editais/recebidos/${r.id}?vincular=1`)} />}
              <Button label="Revisar" size="sm" onClick={() => navegar(`/editais/recebidos/${r.id}`)} />
              <MoreMenu label="Ações" size="sm" alignment="end" items={[
                {label: r.arquivado ? 'Restaurar' : 'Arquivar', onClick: () => acao('POST', `/api/recebidos/${r.id}/${r.arquivado ? 'restaurar' : 'arquivar'}`,
                  r.arquivado ? 'Recebimento restaurado.' : 'Recebimento arquivado. As participações já criadas continuam.')},
                {label: 'Excluir', onClick: () => confirmar('Excluir recebimento?', 'O lote sai da fila. O edital compartilhado e seus vínculos permanecem.',
                  'Excluir', () => acao('DELETE', `/api/recebidos/${r.id}`, 'Recebimento excluído.'))},
              ]} />
            </HStack>)},
        ]} />
      </Card>
    </VStack>
  );
}
