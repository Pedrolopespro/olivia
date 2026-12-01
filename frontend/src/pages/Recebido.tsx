import {useEffect, useState} from 'react';
import {useNavigate, useParams, useSearchParams} from 'react-router-dom';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {Badge} from '@astryxdesign/core/Badge';
import {Selector} from '@astryxdesign/core/Selector';
import {Spinner} from '@astryxdesign/core/Spinner';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {Avatar, BotaoLimao, Hero} from '../visual';
import {api} from '../api';
import {BRL, dataHora, data, Fato, Situacao, useConfirmar} from '../comum';

export default function Recebido() {
  const {id} = useParams();
  const navegar = useNavigate();
  const [r, setR] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState<{t: 'success' | 'info' | 'error'; m: string} | null>(null);
  const [clientes, setClientes] = useState<{value: string; label: string}[]>([]);
  const [vincular, setVincular] = useState<{etapa: 'identidade' | 'escolher' | 'confirmar'; cliente: string; decisao: string; edital_id: string} | null>(null);
  const [qs, setQs] = useSearchParams();
  const [ocupado, setOcupado] = useState(false);
  const {confirmar, caixa} = useConfirmar();

  const carregar = () => api('GET', `/api/recebidos/${id}`).then(setR).catch((e) => setErro(e.message));
  useEffect(() => {
    carregar();
    api('GET', '/api/clientes').then((x) => setClientes(x.itens.map((c: any) => ({value: c.id, label: c.nome})))).catch(() => null);
  }, [id]);

  const sugestao = (rr: any) => {
    const forte = (rr?.candidatos || []).find((c: any) => /^mesmo órgão|^provavelmente/.test(c.motivo));
    return forte ? {decisao: 'nova_versao', edital_id: forte.id} : {decisao: 'novo_edital', edital_id: ''};
  };
  const abrirVinculo = (rr: any = r) => setVincular({etapa: rr.edital_id ? 'escolher' : 'identidade', cliente: rr.cliente_sugerido?.id || '', ...sugestao(rr)});
  useEffect(() => {
    if (r && qs.get('vincular') === '1' && r.estado === 'Pronto para revisão' && !r.arquivado && !vincular) { abrirVinculo(r); setQs({}, {replace: true}); }
  }, [r]);

  if (erro) return <Banner status="error" title={erro} container="card"><Button label="Abrir Recebidos" href="/editais?modo=recebidos" /></Banner>;
  if (!r) return <VStack padding={8} hAlign="center"><Spinner label="Carregando" /></VStack>;

  const ide = r.identificacao || {};
  const pronto = r.estado === 'Pronto para revisão' && !r.arquivado;
  const voltar = () => (window.history.length > 1 ? navegar(-1) : navegar('/editais?modo=recebidos'));
  const agir = async (metodo: string, url: string, msg: string, corpo?: any) => {
    setAviso(null);
    try { await api(metodo, url, corpo); setAviso({t: 'success', m: msg}); carregar(); } catch (e: any) { setAviso({t: 'error', m: e.message}); }
  };
  const conferir = (decisao: string, edital_id?: string, forcar = false) =>
    agir('POST', `/api/recebidos/${id}/conferir`, decisao === 'novo_edital' ? 'Edital registrado.' : 'Nova versão aplicada ao edital e à agenda.',
      {decisao, edital_id, forcar});
  const nomeCliente = clientes.find((c) => c.value === vincular?.cliente)?.label || '';

  return (
    <VStack gap={5} hAlign="stretch">
      <HStack gap={2}><Button label="← Voltar" variant="ghost" onClick={voltar} /></HStack>
      <Hero rotulo={`Recebido do Drive · ${r.estado}${r.arquivado ? ' · arquivado' : ''}${r.deixado_para_depois ? ' · deixado para depois' : ''}`}
        titulo={`Revisar edital ${ide.numero || ''}`} compacto
        avatar={<Avatar nome={ide.orgao || 'Órgão'} url={r.orgao_logo} tamanho={72} quadrado rotulo={`Logo de ${ide.orgao || 'órgão'}`} />}
        subtitulo={<><div style={{fontWeight: 600}}>{ide.orgao || 'Órgão a confirmar'}</div><div>{ide.objeto_curto || ide.objeto || ''}</div></>}
        acoes={r.estado === 'Pronto para revisão' && !r.arquivado
          ? <BotaoLimao rotulo={r.vinculos?.length ? 'Vincular a outra empresa' : 'Vincular ao cliente'} aoClicar={() => abrirVinculo()} /> : undefined} />
      {aviso && <Banner status={aviso.t} title={aviso.m} container="card" />}

      <Card padding={6}>
        <VStack gap={3} hAlign="stretch">
          <Heading level={2}>Dados da origem</Heading>
          <Text type="supporting">{ide.fonte || 'Sem extração automática'}. Confira com o edital antes de vincular.</Text>
          {r.cliente_pasta && (r.cliente_sugerido
            ? <Text type="supporting">Pasta do cliente no Drive: <b>{r.cliente_pasta}</b> → já vem selecionado como <b>{r.cliente_sugerido.nome}</b> ao vincular.</Text>
            : <Banner status="warning" container="card" title={`Pasta do cliente no Drive: ${r.cliente_pasta}`}
                description="Nenhum cliente cadastrado na Olivia tem esse nome. Cadastre o cliente ou escolha outro ao vincular." />)}
          <Fato rotulo="Órgão" valor={ide.orgao} />
          <Fato rotulo="Modalidade e número" valor={[ide.modalidade, ide.numero].filter(Boolean).join(' ')} />
          <Fato rotulo="Processo · UASG" valor={[ide.processo, ide.uasg].filter(Boolean).join(' · ')} />
          <Fato rotulo="Objeto" valor={ide.objeto_curto || ide.objeto} />
          <Fato rotulo="Valor de referência" valor={ide.sigiloso && !ide.valor_referencia_centavos ? 'Sigiloso' : BRL(ide.valor_referencia_centavos)} />
          <Fato rotulo="Abertura da sessão" valor={dataHora(ide.sessao_em)} />
          <Fato rotulo="Critério de julgamento" valor={ide.criterio} />
          <Fato rotulo="Lances" valor={ide.disputa} />
          <Fato rotulo="Plataforma" valor={ide.plataforma} />
          <Fato rotulo="Impugnação até" valor={ide.prazo_impugnacao ? data(ide.prazo_impugnacao) : null} />
          <Fato rotulo="Tipo" valor={ide.tipo === 'servico' ? 'Serviço' : ide.tipo === 'produto' ? 'Produto' : null} />
          <VStack gap={1}>
            <Text weight="semibold">Arquivos recebidos</Text>
            {r.arquivos.length ? r.arquivos.map((f: string) => <Text key={f} type="supporting">• {f}</Text>) : <Text type="supporting">Nenhum arquivo listado.</Text>}
          </VStack>
          {r.erro && <Banner status="warning" title="Motivo da falha" description={r.erro} container="card" />}
          {r.alertas.length > 0 && <Banner status="warning" title="Pontos para conferir" description={r.alertas.join(' · ')} container="card" />}
          <Text type="supporting">WhatsApp: {r.aviso_whatsapp}</Text>
        </VStack>
      </Card>

      <Card padding={6}>
        <VStack gap={4} hAlign="stretch">
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
            <Heading level={2}>Encaminhamento</Heading>
            {pronto && <Button label={r.vinculos?.length ? 'Vincular a outra empresa' : 'Vincular ao cliente'} variant="primary" onClick={() => abrirVinculo()} />}
          </HStack>
          {!pronto && r.estado !== 'Pronto para revisão' && (
            <Banner status="info" title={r.estado === 'Aguardando correção' ? 'Corrija os arquivos no Drive e peça o reprocessamento.' : 'O robô ainda está processando este lote.'} container="card" />
          )}
          {pronto && !r.edital_id && (
            <VStack gap={3} hAlign="stretch">
              <Text weight="semibold">Antes de vincular, o sistema confere se é um edital novo ou uma nova versão de um já registrado. Você pode decidir aqui ou direto no botão “Vincular ao cliente”.</Text>
              {r.candidatos.length === 0 && <Text type="supporting">Nenhum edital parecido foi encontrado.</Text>}
              {r.candidatos.map((c: any) => (
                <Card key={c.id} variant="muted" padding={4}>
                  <VStack gap={2} hAlign="stretch">
                    <Text weight="semibold">{c.modalidade} {c.numero} · {c.orgao}</Text>
                    <Text type="supporting">{c.objeto} · versão atual {c.versao_atual} · {c.motivo}</Text>
                    {c.mudancas.length > 0 ? (
                      <Banner status="warning" title="O que muda em relação ao registro atual" container="card"
                        description={c.mudancas.map((m: any) => `${m.campo}: ${fmtCampo(m.campo, m.antes)} → ${fmtCampo(m.campo, m.depois)}`).join(' · ')} />
                    ) : <Text type="supporting">Sem diferença em abertura, valor ou objeto.</Text>}
                    <HStack><Button label="Conferir e aplicar como nova versão" variant="primary"
                      onClick={() => confirmar('Aplicar nova versão?', `A abertura e os dados oficiais de ${c.numero} passam a seguir este lote. As participações ligadas a ele serão avisadas para revisar a análise.`,
                        'Aplicar versão', async () => conferir('nova_versao', c.id), false)} /></HStack>
                  </VStack>
                </Card>
              ))}
              <HStack gap={2} wrap="wrap">
                <Button label={r.candidatos.length ? 'Não é nenhum destes: registrar edital novo' : 'Registrar como edital novo'}
                  variant={r.candidatos.length ? 'secondary' : 'primary'}
                  onClick={() => r.candidatos.some((c: any) => c.motivo.startsWith('mesmo órgão'))
                    ? confirmar('Registrar como edital diferente?', 'Já existe um edital com o mesmo órgão, modalidade e número. Só confirme se for outro processo.',
                      'Registrar mesmo assim', async () => conferir('novo_edital', undefined, true))
                    : conferir('novo_edital')} />
              </HStack>
            </VStack>
          )}
          {r.edital_id && (
            <VStack gap={3} hAlign="stretch">
              <Text weight="semibold">{r.decisao === 'nova_versao' ? 'Nova versão aplicada' : 'Edital registrado'}: {r.edital?.modalidade} {r.edital?.numero} · versão {r.edital?.versao_atual}</Text>
              {r.vinculos?.length > 0 && (
                <VStack gap={1}>
                  <Text type="supporting">Já vinculado a:</Text>
                  {r.vinculos.map((v: any) => (
                    <HStack key={v.participacao_id} gap={2} vAlign="center">
                      <Text>{v.cliente}</Text><Situacao s={v.situacao} />
                      <Button label="Analisar edital" size="sm" onClick={() => navegar(`/editais/p/${v.participacao_id}`)} />
                    </HStack>
                  ))}
                </VStack>
              )}
              <HStack gap={2} wrap="wrap">
                <Button label={r.vinculos?.length ? 'Vincular a outra empresa' : 'Vincular ao cliente'} variant="primary"
                  isDisabled={r.arquivado} onClick={() => abrirVinculo()} />
              </HStack>
            </VStack>
          )}
          <HStack gap={2} wrap="wrap">
            {!r.edital_id && pronto && <Button label="Deixar para depois" onClick={() => agir('POST', `/api/recebidos/${id}/depois`, 'O edital continua disponível em Recebidos.').then(() => navegar('/editais?modo=recebidos'))} />}
            {r.estado === 'Aguardando correção' && <Button label="Reprocessar arquivos" variant="primary" onClick={() => agir('POST', `/api/recebidos/${id}/reprocessar`, 'Pedido de reprocessamento registrado.')} />}
            {r.estado === 'Pronto para revisão' && <Button label="Repetir aviso do WhatsApp" onClick={() => agir('POST', `/api/recebidos/${id}/aviso`, 'Aviso pedido de novo. Ele sai na próxima rodada do n8n.')} />}
            <Button label={r.arquivado ? 'Restaurar' : 'Arquivar'} variant="ghost" onClick={() => agir('POST', `/api/recebidos/${id}/${r.arquivado ? 'restaurar' : 'arquivar'}`, r.arquivado ? 'Restaurado.' : 'Arquivado.')} />
            <Button label="Excluir" variant="ghost" onClick={() => confirmar('Excluir recebimento?', 'O lote sai da fila. O edital compartilhado e seus vínculos permanecem.', 'Excluir',
              async () => { await api('DELETE', `/api/recebidos/${id}`); navegar('/editais?modo=recebidos'); })} />
          </HStack>
        </VStack>
      </Card>

      {r.historico?.length > 0 && (
        <Card padding={6}>
          <VStack gap={2}>
            <Heading level={2}>Histórico</Heading>
            {r.historico.map((h: any, i: number) => <Text key={i} type="supporting">{dataHora(h.em)} · {h.por} · {h.acao.replace(/_/g, ' ')}</Text>)}
          </VStack>
        </Card>
      )}

      <Dialog isOpen={vincular !== null} onOpenChange={(a) => { if (!a) setVincular(null); }}>
        <DialogHeader title={vincular?.etapa === 'confirmar' ? 'Confirmar vínculo' : vincular?.etapa === 'identidade' ? 'Vincular ao cliente · 1. Identificar o edital' : 'Vincular ao cliente · escolher a empresa'}
          onOpenChange={(a) => { if (!a) setVincular(null); }} />
        {vincular && (
          <VStack gap={4} padding={6} hAlign="stretch">
            <Text>{ide.modalidade} {ide.numero} · {ide.orgao}</Text>
            {vincular.etapa === 'identidade' && (
              <>
                <Selector label="Este edital é" value={vincular.decisao === 'nova_versao' ? vincular.edital_id : 'novo'}
                  options={[{value: 'novo', label: 'Edital novo (primeira vez no sistema)'},
                    ...r.candidatos.map((c: any) => ({value: c.id, label: `Nova versão de ${c.modalidade} ${c.numero} · ${c.orgao}`, description: c.motivo}))]}
                  onChange={(v) => setVincular({...vincular, decisao: v === 'novo' ? 'novo_edital' : 'nova_versao', edital_id: v === 'novo' ? '' : v})} />
                {vincular.decisao === 'nova_versao' && (() => {
                  const c = r.candidatos.find((x: any) => x.id === vincular.edital_id);
                  return c?.mudancas?.length ? <Banner status="warning" container="card" title="O que muda no edital registrado"
                    description={c.mudancas.map((m: any) => `${m.campo}: ${fmtCampo(m.campo, m.antes)} → ${fmtCampo(m.campo, m.depois)}`).join(' · ')} />
                    : <Text type="supporting">Sem diferença em abertura, valor ou objeto.</Text>;
                })()}
                {vincular.decisao === 'novo_edital' && r.candidatos.some((c: any) => /^mesmo órgão|^provavelmente/.test(c.motivo)) &&
                  <Banner status="warning" container="card" title="Existe um edital muito parecido já registrado. Só escolha “novo” se for outro processo." />}
                <HStack gap={2} hAlign="end">
                  <Button label="Cancelar" onClick={() => setVincular(null)} />
                  <Button label="Avançar: escolher a empresa" variant="primary" onClick={() => setVincular({...vincular, etapa: 'escolher'})} />
                </HStack>
              </>
            )}
            {vincular.etapa === 'escolher' && (
              <>
                <Selector label="Cliente" value={vincular.cliente} hasSearch placeholder="Selecionar empresa" options={clientes}
                  onChange={(v) => setVincular({...vincular, cliente: v})} />
                {clientes.length === 0 && <Text type="supporting">Nenhuma empresa cadastrada. Cadastre em Clientes.</Text>}
                <HStack gap={2} hAlign="end">
                  {!r.edital_id && <Button label="Voltar" onClick={() => setVincular({...vincular, etapa: 'identidade'})} />}
                  <Button label="Cancelar" onClick={() => setVincular(null)} />
                  <Button label="Avançar para confirmação" variant="primary" isDisabled={!vincular.cliente} onClick={() => setVincular({...vincular, etapa: 'confirmar'})} />
                </HStack>
              </>
            )}
            {vincular.etapa === 'confirmar' && (
              <>
                <Banner status="info" container="card" title={`${ide.numero} · ${nomeCliente}`}
                  description={`${!r.edital_id ? (vincular.decisao === 'nova_versao' ? 'Registra como nova versão do edital existente e ' : 'Registra o edital novo e ') : ''}cria a participação pronta para análise. A decisão de disputar é feita depois, na análise.`} />
                <HStack gap={2} hAlign="end">
                  <Button label="Voltar" onClick={() => setVincular({...vincular, etapa: 'escolher'})} />
                  <Button label="Aprovar e vincular" variant="primary" isLoading={ocupado} onClick={async () => {
                    setOcupado(true);
                    try {
                      if (!r.edital_id) {
                        const exato = r.candidatos.some((c: any) => c.motivo.startsWith('mesmo órgão'));
                        await api('POST', `/api/recebidos/${id}/conferir`, {decisao: vincular.decisao, edital_id: vincular.edital_id || undefined,
                          forcar: vincular.decisao === 'novo_edital' && exato});
                      }
                      const x = await api('POST', `/api/recebidos/${id}/vincular`, {cliente_id: vincular.cliente});
                      navegar(`/editais/p/${x.participacao_id}`, {state: {aviso: x.criada ? `Edital vinculado a ${nomeCliente}. A decisão de disputar fica na análise.` : `${nomeCliente} já tinha este edital: abrimos a participação existente.`}});
                    } catch (e: any) { setAviso({t: 'error', m: e.message}); setVincular(null); carregar(); } finally { setOcupado(false); }
                  }} />
                </HStack>
              </>
            )}
          </VStack>
        )}
      </Dialog>
      {caixa}
    </VStack>
  );
}

function fmtCampo(campo: string, v: any) {
  if (campo === 'Valor de referência') return BRL(v);
  if (campo === 'Abertura da sessão') return dataHora(v);
  return String(v ?? '');
}
