import {useEffect, useRef, useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {Badge} from '@astryxdesign/core/Badge';
import {TextInput} from '@astryxdesign/core/TextInput';
import {TextArea} from '@astryxdesign/core/TextArea';
import {Selector} from '@astryxdesign/core/Selector';
import {Spinner} from '@astryxdesign/core/Spinner';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {api} from '../api';
import {data, dataHora} from '../comum';

const partes = (iso?: string | null) => {
  if (!iso) return {data: '', hora: ''};
  const d = new Date(iso);
  return {data: d.toLocaleDateString('en-CA', {timeZone: 'America/Sao_Paulo'}), hora: d.toLocaleTimeString('pt-BR', {timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit'})};
};

const DESTINOS: [string, string][] = [['Pedido de esclarecimento', 'Esclarecimento'], ['Impugnação', 'Impugnação'], ['Descartado', 'Descartar']];
const FASE: Record<string, string> = {redigindo: 'O robô está redigindo o texto (1 a 3 minutos)…', criando_google: 'Criando o documento no Google Docs…'};

/** Aba "Pedidos e envios ao órgão": sem formulário. Achados → destino com um clique → documento pronto no Google Docs. */
export default function Orgao({pid, f, recarregar}: {pid: string; f: any; recarregar: () => void}) {
  const [docs, setDocs] = useState<any>(null);
  const [msg, setMsg] = useState<{t: 'success' | 'error' | 'info'; m: string} | null>(null);
  const [registro, setRegistro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string>('');
  const timer = useRef<any>(null);

  const carregarDocs = () => api('GET', `/api/participacoes/${pid}/documentos`).then((r) => {
    setDocs(r);
    clearTimeout(timer.current);
    if (r.documentos.some((d: any) => d.fase === 'redigindo' || d.fase === 'criando_google')) timer.current = setTimeout(carregarDocs, 8000);
  }).catch((e) => setMsg({t: 'error', m: e.message}));
  useEffect(() => { carregarDocs(); return () => clearTimeout(timer.current); }, [pid]);

  const mudarDestino = async (a: any, destino: string) => {
    setOcupado(a.id);
    try { await api('PUT', `/api/achados/${a.id}/destino`, {destino}); await recarregar(); await carregarDocs(); }
    catch (e: any) { setMsg({t: 'error', m: e.message}); } finally { setOcupado(''); }
  };
  const preparar = async (chave: string) => {
    setMsg(null); setOcupado(chave);
    try { await api('POST', `/api/participacoes/${pid}/documentos/${chave}/preparar`); await carregarDocs(); await recarregar(); }
    catch (e: any) { setMsg({t: 'error', m: e.message}); } finally { setOcupado(''); }
  };
  const destinoDe = (a: any) => (a.triagem === 'Descartado' ? 'Descartado' : a.encaminhamento);
  const envios = (f.interacoes || []).filter((x: any) => x.enviado_em || x.situacao === 'Revisado' || x.tipo === 'Envio de documentação' || x.tipo === 'Outra solicitação');

  return (
    <VStack gap={5} hAlign="stretch">
      {msg && <Banner status={msg.t} title={msg.m} container="card" />}
      <Card padding={6}>
        <VStack gap={3} hAlign="stretch">
          <Heading level={2}>Documentos para o órgão</Heading>
          <Text type="supporting">Um documento por tipo, já redigido com os pontos marcados abaixo. Ele fica no Google Docs, compartilhado com edição
            {docs?.google?.compartilhar_com?.length ? ` para ${docs.google.compartilhar_com.join(', ')}` : ''}. Ajuste o texto direto no Google Docs.</Text>
          {docs && !docs.google.configurado && (
            <Banner status="info" container="card" title="Google Docs ainda não está ligado"
              description="Por enquanto o texto aparece aqui e em Word. Um administrador liga o Google em Configurações → Google Docs (uma vez)." />
          )}
          {!docs ? <Spinner label="Carregando documentos" /> : (
            <div className="olivia-docs">
              {docs.documentos.map((d: any) => <CartaoDocumento key={d.chave} d={d} ocupado={ocupado === d.chave} aoPreparar={() => preparar(d.chave)} />)}
            </div>
          )}
        </VStack>
      </Card>

      <Card padding={6}>
        <VStack gap={3} hAlign="stretch">
          <Heading level={2}>Pontos encontrados na pré-análise</Heading>
          <Text type="supporting">Escolha o destino de cada ponto com um clique. Depois, prepare (ou refaça) o documento acima.</Text>
          {f.achados.length === 0 && <Text type="supporting">Nenhum ponto. Os conflitos que a análise encontrar aparecem aqui automaticamente.</Text>}
          {f.achados.map((a: any) => {
            const dest = destinoDe(a);
            return (
              <div key={a.id} className={`olivia-ponto${dest === 'Descartado' ? ' descartado' : ''}`}>
                <div className="olivia-ponto-topo">
                  <b>{a.titulo}</b>
                  <Badge variant={a.impacto === 'Alto' ? 'error' : a.impacto === 'Médio' ? 'warning' : 'neutral'} label={`Impacto ${a.impacto.toLowerCase()}`} />
                </div>
                <p>{a.evidencia}</p>
                <small>{a.referencias}</small>
                <div className="olivia-seg" role="group" aria-label={`Destino de: ${a.titulo}`}>
                  {DESTINOS.map(([v, l]) => (
                    <button key={v} className={dest === v ? 'on' : ''} aria-pressed={dest === v} disabled={ocupado === a.id}
                      onClick={() => dest !== v && mudarDestino(a, v)}>{l}</button>
                  ))}
                </div>
              </div>
            );
          })}
        </VStack>
      </Card>

      <Card padding={6}>
        <VStack gap={3} hAlign="stretch">
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
            <Heading level={2}>Registro de envios</Heading>
            <Button label="Preparar envio de documentação" onClick={async () => {
              try { const r = await api('POST', `/api/participacoes/${pid}/interacoes`, {tipo: 'Envio de documentação', achados: []}); await recarregar(); setRegistro(r.id); }
              catch (e: any) { setMsg({t: 'error', m: e.message}); }
            }} />
          </HStack>
          <Text type="supporting">Depois de mandar um documento ao órgão, registre aqui a data, o protocolo e a resposta.</Text>
          {envios.length === 0 && <Text type="supporting">Nenhum envio registrado.</Text>}
          {envios.map((x: any) => (
            <HStack key={x.id} hAlign="between" vAlign="center" wrap="wrap" gap={2}>
              <VStack gap={0}>
                <HStack gap={2} vAlign="center"><Text weight="semibold">{x.tipo}</Text><Badge variant={x.situacao === 'Respondido' ? 'success' : x.situacao === 'Enviado externamente' ? 'blue' : 'neutral'} label={x.situacao} /></HStack>
                <Text type="supporting">{x.enviado_em ? `Enviado em ${data(x.enviado_em)}` : 'Ainda não enviado'}{x.protocolo ? ` · protocolo ${x.protocolo}` : ''}{x.prazo_em ? ` · prazo ${dataHora(x.prazo_em)}` : ''}</Text>
              </VStack>
              <Button label="Registrar envio ou resposta" size="sm" onClick={() => setRegistro(x.id)} />
            </HStack>
          ))}
          {(docs?.documentos || []).filter((d: any) => d.interacao_id && d.fase === 'pronto').map((d: any) => (
            <HStack key={d.chave} hAlign="between" vAlign="center" wrap="wrap" gap={2}>
              <Text type="supporting">{d.tipo} pronto no Google Docs. Já enviou ao órgão?</Text>
              <Button label="Registrar envio" size="sm" onClick={() => setRegistro(d.interacao_id)} />
            </HStack>
          ))}
        </VStack>
      </Card>
      {registro && f.interacoes.some((i: any) => i.id === registro) && <EditarDocumento id={registro} f={f} aoFechar={() => setRegistro(null)} recarregar={recarregar} />}
    </VStack>
  );
}

function CartaoDocumento({d, ocupado, aoPreparar}: {d: any; ocupado: boolean; aoPreparar: () => void}) {
  const [texto, setTexto] = useState<any>(null);
  useEffect(() => {
    if (d.fase === 'texto_pronto' && d.interacao_id) api('GET', `/api/interacoes/${d.interacao_id}/texto`).then(setTexto).catch(() => setTexto(null));
  }, [d.fase, d.interacao_id]);
  const refazer = () => { if (window.confirm('Fazer um documento novo com os pontos atuais? O documento anterior continua no Google Docs, com as edições feitas lá.')) aoPreparar(); };
  return (
    <section className={`olivia-doc fase-${d.fase}`}>
      <header>
        <div><small>{d.pontos} ponto(s) marcado(s)</small><h3>{d.tipo}</h3></div>
        {d.fase === 'pronto' && (
          <div className="olivia-doc-acoes">
            <a className="olivia-limao" href={d.gdoc_url} target="_blank" rel="noopener">Abrir no Google Docs <i aria-hidden>↗</i></a>
            <a className="olivia-preview-pdf" href={`https://docs.google.com/document/d/${d.gdoc_id}/export?format=pdf`} target="_blank" rel="noopener">Baixar PDF</a>
            <button className="olivia-preview-pdf" onClick={refazer} disabled={ocupado}>Refazer</button>
          </div>
        )}
      </header>
      {d.desatualizado && <Banner status="warning" container="card" title="Os pontos mudaram depois da redação" description="Use Refazer para um documento com os pontos atuais." />}
      {d.fase === 'sem_documento' && (d.pontos > 0
        ? <div className="olivia-doc-vazio"><p>Os {d.pontos} ponto(s) marcados viram um documento pronto, com os itens do edital e a base legal.</p>
            <Button label={ocupado ? 'Enviando ao robô…' : 'Preparar documento'} variant="primary" isDisabled={ocupado} onClick={aoPreparar} /></div>
        : <div className="olivia-doc-vazio"><p>Nenhum ponto marcado para {d.tipo.toLowerCase()}.</p></div>)}
      {FASE[d.fase] && <div className="olivia-doc-vazio"><Spinner label={FASE[d.fase]} /><p>{FASE[d.fase]} Pode sair da página; ele continua.</p></div>}
      {d.fase === 'erro' && <div className="olivia-doc-vazio"><Banner status="error" container="card" title={d.erro || 'Não foi possível preparar o documento.'} />
        <Button label="Tentar de novo" onClick={aoPreparar} isDisabled={ocupado} /></div>}
      {d.fase === 'pronto' && d.gdoc_id && (
        <iframe className="olivia-doc-previa" title={`Prévia: ${d.tipo}`} src={`https://docs.google.com/document/d/${d.gdoc_id}/preview`} />
      )}
      {d.fase === 'texto_pronto' && (
        <div className="olivia-doc-texto">
          {texto?.texto ? <div className="olivia-pre">{texto.texto}</div> : <Spinner label="Carregando o texto" />}
          {texto?.notas?.length > 0 && <Banner status="warning" container="card" title="Para revisar antes de enviar" description={texto.notas.slice(0, 5).join(' · ')} />}
          <div className="olivia-doc-acoes">
            <a className="olivia-preview-pdf" href={`/api/interacoes/${d.interacao_id}/ia.docx`}>Baixar Word</a>
            <button className="olivia-preview-pdf" onClick={refazer} disabled={ocupado}>Refazer</button>
          </div>
        </div>
      )}
    </section>
  );
}

function EditarDocumento({id, f, aoFechar, recarregar}: {id: string; f: any; aoFechar: () => void; recarregar: () => void}) {
  const x = f.interacoes.find((i: any) => i.id === id);
  const [v, setV] = useState<any>(() => {
    const p = partes(x?.prazo_em);
    return {tipo: x.tipo, situacao: x.situacao, responsavel: x.responsavel || '', destinatario: x.destinatario || '', canal: x.canal || '', prazo_data: p.data,
      prazo_hora: p.hora || '23:59', fonte_prazo: x.fonte_prazo || '', texto: x.texto || '', anexos: x.anexos || '', enviado_em: x.enviado_em || '',
      protocolo: x.protocolo || '', comprovante_url: x.comprovante_url || '', resposta_em: x.resposta_em || '', resposta: x.resposta || ''};
  });
  const [erro, setErro] = useState('');
  const [ia, setIa] = useState<any>(x.ia_pedido_id ? {status: x.ia_status || 'pedido'} : null);
  const [instrucao, setInstrucao] = useState('');
  const timer = useRef<any>(null);
  const enviado = !!x.enviado_em;
  const consultar = async () => {
    try {
      const r = await api('GET', `/api/interacoes/${id}/ia`);
      setIa(r);
      if (r.status === 'pedido' || r.status === 'processando') timer.current = setTimeout(consultar, 10000);
    } catch { /* sem pedido */ }
  };
  useEffect(() => { if (x.ia_pedido_id) consultar(); return () => clearTimeout(timer.current); }, []);
  if (!x) return null;
  const salvar = async () => {
    setErro('');
    try { await api('PUT', `/api/interacoes/${id}`, {...v, versao: x.versao}); recarregar(); aoFechar(); } catch (e: any) { setErro(e.message); }
  };
  const campo = (k: string, label: string, extra: any = {}) => <TextInput label={label} value={v[k]} onChange={(t) => setV({...v, [k]: t})} isDisabled={enviado && !['resposta_em', 'situacao'].includes(k)} {...extra} />;
  return (
    <Dialog isOpen onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogHeader title={`${x.tipo} · ${x.situacao}`} subtitle={`${f.participacao.cliente} · Edital ${f.participacao.numero} · versão atual ${f.participacao.versao_atual}`} onOpenChange={(a) => { if (!a) aoFechar(); }} />
      <VStack gap={3} padding={6} hAlign="stretch">
        {erro && <Banner status="error" title={erro} container="card" />}
        {enviado && <Banner status="info" container="card" title="Documento já enviado: o conteúdo fica como registro. Para retificar, crie outro documento." />}
        <Selector label="Situação" value={v.situacao} options={f.estados_interacao.map((s: string) => ({value: s, label: s}))} onChange={(t) => setV({...v, situacao: t})}
          description="Rascunho → Revisado → Enviado externamente → Respondido (ou Encerrado)." />
        {!enviado && <Selector label="Tipo" value={v.tipo} options={f.tipos_interacao.map((s: string) => ({value: s, label: s}))} onChange={(t) => setV({...v, tipo: t})} />}
        {campo('responsavel', 'Responsável')}
        {campo('destinatario', 'Destino no órgão')}
        {campo('canal', 'Canal oficial (portal ou e-mail)')}
        <HStack gap={2}>{campo('prazo_data', 'Prazo oficial (AAAA-MM-DD)')}{campo('prazo_hora', 'Hora')}</HStack>
        {campo('fonte_prazo', 'Fonte do prazo (item, convocação ou aviso)')}
        {['Pedido de esclarecimento', 'Impugnação'].includes(v.tipo) && !enviado && (
          <Card variant="muted" padding={4}>
            <VStack gap={2} hAlign="stretch">
              <Text weight="semibold">Redação com IA (Opus)</Text>
              <Text type="supporting">O robô lê o edital, cita os itens e devolve um rascunho com base legal de uma lista conferida. Sempre revise antes de protocolar.</Text>
              {ia?.status === 'ok' ? (
                <VStack gap={2} hAlign="stretch">
                  <Banner status="success" container="card" title="Rascunho da IA pronto" description={(ia.notas || []).slice(0, 4).join(' · ') || undefined} />
                  <HStack gap={2} wrap="wrap">
                    {ia.texto && <Button label="Usar o texto da IA no documento" variant="primary" onClick={() => setV({...v, texto: ia.texto})} />}
                    <Button label="Baixar Word" href={`/api/interacoes/${id}/ia.docx`} />
                  </HStack>
                  {ia.artigos_fora_da_lista?.length > 0 && <Text type="supporting">Conferir artigos: {ia.artigos_fora_da_lista.join(', ')}</Text>}
                </VStack>
              ) : ia && ['pedido', 'processando'].includes(ia.status) ? (
                <Text>Escrevendo… (1 a 3 minutos; pode fechar e voltar depois)</Text>
              ) : (
                <VStack gap={2} hAlign="stretch">
                  {ia?.status === 'erro' && <Banner status="error" title={`A IA não conseguiu: ${ia.erro || 'erro'}`} container="card" />}
                  <TextInput label="Instrução extra (opcional)" value={instrucao} onChange={setInstrucao} placeholder="Ex.: pedir que aceitem modelo equivalente" />
                  <HStack><Button label="Redigir com IA" onClick={async () => {
                    setErro('');
                    try { await api('POST', `/api/interacoes/${id}/ia`, {instrucao}); setIa({status: 'pedido'}); timer.current = setTimeout(consultar, 15000); } catch (e: any) { setErro(e.message); }
                  }} /></HStack>
                </VStack>
              )}
            </VStack>
          </Card>
        )}
        <TextArea label="Contexto, fundamentos e pedidos" value={v.texto} onChange={(t) => setV({...v, texto: t})} isDisabled={enviado} rows={12} />
        <TextArea label="Pacote de anexos (um por linha)" value={v.anexos} onChange={(t) => setV({...v, anexos: t})} isDisabled={enviado} />
        <HStack gap={2}>{campo('enviado_em', 'Data do envio externo')}{campo('protocolo', 'Protocolo ou referência')}</HStack>
        {campo('comprovante_url', 'Comprovante de envio (link do Drive)')}
        <TextInput label="Data da resposta" value={v.resposta_em} onChange={(t) => setV({...v, resposta_em: t})} />
        <TextArea label="Resposta do órgão e efeito na participação" value={v.resposta} onChange={(t) => setV({...v, resposta: t})} />
        {x.enviado_em && <Text type="supporting">Enviado em {data(x.enviado_em)} (versão {x.versao_edital} do edital).</Text>}
        <HStack gap={2} hAlign="end"><Button label="Cancelar" onClick={aoFechar} /><Button label="Salvar" variant="primary" onClick={salvar} /></HStack>
      </VStack>
    </Dialog>
  );
}
