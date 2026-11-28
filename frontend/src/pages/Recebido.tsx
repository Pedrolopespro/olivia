import {useEffect, useState} from 'react';
import {useNavigate, useParams} from 'react-router-dom';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {Badge} from '@astryxdesign/core/Badge';
import {Selector} from '@astryxdesign/core/Selector';
import {Spinner} from '@astryxdesign/core/Spinner';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {api} from '../api';
import {BRL, dataHora, data, Fato, Situacao, useConfirmar} from '../comum';

export default function Recebido() {
  const {id} = useParams();
  const navegar = useNavigate();
  const [r, setR] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState<{t: 'success' | 'info' | 'error'; m: string} | null>(null);
  const [clientes, setClientes] = useState<{value: string; label: string}[]>([]);
  const [vincular, setVincular] = useState<{etapa: 'escolher' | 'confirmar'; cliente: string} | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const {confirmar, caixa} = useConfirmar();

  const carregar = () => api('GET', `/api/recebidos/${id}`).then(setR).catch((e) => setErro(e.message));
  useEffect(() => {
    carregar();
    api('GET', '/api/clientes').then((x) => setClientes(x.itens.map((c: any) => ({value: c.id, label: c.nome})))).catch(() => null);
  }, [id]);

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
      <VStack gap={1}>
        <Heading level={1}>Revisar edital {ide.numero || ''}</Heading>
        <HStack gap={2} wrap="wrap"><Situacao s={r.estado} arquivado={r.arquivado} />{r.deixado_para_depois && <Badge variant="neutral" label="Deixado para depois" />}</HStack>
      </VStack>
      {aviso && <Banner status={aviso.t} title={aviso.m} container="card" />}

      <Card padding={6}>
        <VStack gap={3} hAlign="stretch">
          <Heading level={2}>Dados da origem</Heading>
          <Text type="supporting">{ide.fonte || 'Sem extração automática'}. Confira com o edital antes de vincular.</Text>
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
          <Heading level={2}>Encaminhamento</Heading>
          {!pronto && r.estado !== 'Pronto para revisão' && (
            <Banner status="info" title={r.estado === 'Aguardando correção' ? 'Corrija os arquivos no Drive e peça o reprocessamento.' : 'O robô ainda está processando este lote.'} container="card" />
          )}
          {pronto && !r.edital_id && (
            <VStack gap={3} hAlign="stretch">
              <Text weight="semibold">1. É um edital novo ou uma nova versão de um edital já registrado?</Text>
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
                      <Button label="Abrir" size="sm" onClick={() => navegar(`/editais/p/${v.participacao_id}`)} />
                    </HStack>
                  ))}
                </VStack>
              )}
              <HStack gap={2} wrap="wrap">
                <Button label={r.vinculos?.length ? 'Vincular a outra empresa' : '2. Selecionar cliente e avançar'} variant="primary"
                  isDisabled={r.arquivado} onClick={() => setVincular({etapa: 'escolher', cliente: ''})} />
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
        <DialogHeader title={vincular?.etapa === 'confirmar' ? 'Confirmar vínculo' : 'Vincular edital a um cliente'} onOpenChange={(a) => { if (!a) setVincular(null); }} />
        {vincular && (
          <VStack gap={4} padding={6} hAlign="stretch">
            <Text>{ide.modalidade} {ide.numero} · {ide.orgao}</Text>
            {vincular.etapa === 'escolher' ? (
              <>
                <Selector label="Cliente" value={vincular.cliente} hasSearch placeholder="Selecionar empresa" options={clientes}
                  onChange={(v) => setVincular({...vincular, cliente: v})} />
                <HStack gap={2} hAlign="end">
                  <Button label="Cancelar" onClick={() => setVincular(null)} />
                  <Button label="Avançar para confirmação" variant="primary" isDisabled={!vincular.cliente} onClick={() => setVincular({...vincular, etapa: 'confirmar'})} />
                </HStack>
              </>
            ) : (
              <>
                <Banner status="info" container="card" title={`${ide.numero} · ${nomeCliente}`}
                  description="A participação fica pronta para análise. A decisão de disputar é feita depois, na análise." />
                <HStack gap={2} hAlign="end">
                  <Button label="Voltar" onClick={() => setVincular({...vincular, etapa: 'escolher'})} />
                  <Button label="Aprovar e vincular" variant="primary" isLoading={ocupado} onClick={async () => {
                    setOcupado(true);
                    try {
                      const x = await api('POST', `/api/recebidos/${id}/vincular`, {cliente_id: vincular.cliente});
                      navegar(`/editais/p/${x.participacao_id}`, {state: {aviso: x.criada ? `Edital vinculado a ${nomeCliente}. A decisão de disputar fica na análise.` : `${nomeCliente} já tinha este edital: abrimos a participação existente.`}});
                    } catch (e: any) { setAviso({t: 'error', m: e.message}); setVincular(null); } finally { setOcupado(false); }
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
