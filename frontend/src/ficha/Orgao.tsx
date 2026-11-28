import {useEffect, useRef, useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {Badge} from '@astryxdesign/core/Badge';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {TextInput} from '@astryxdesign/core/TextInput';
import {TextArea} from '@astryxdesign/core/TextArea';
import {Selector} from '@astryxdesign/core/Selector';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {api} from '../api';
import {data, dataHora} from '../comum';

const TRIAGEM = ['Em triagem', 'Validado pela equipe', 'Em documento', 'Descartado'];
const partes = (iso?: string | null) => {
  if (!iso) return {data: '', hora: ''};
  const d = new Date(iso);
  return {data: d.toLocaleDateString('en-CA', {timeZone: 'America/Sao_Paulo'}), hora: d.toLocaleTimeString('pt-BR', {timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit'})};
};

export default function Orgao({pid, f, recarregar}: {pid: string; f: any; recarregar: () => void}) {
  const [sel, setSel] = useState<string[]>([]);
  const [msg, setMsg] = useState<{t: 'success' | 'error' | 'info'; m: string} | null>(null);
  const [achado, setAchado] = useState<any>(null);
  const [doc, setDoc] = useState<any>(null);
  const [previa, setPrevia] = useState<any>(null);
  const [erro, setErro] = useState('');

  const montar = async (tipo?: string) => {
    setMsg(null);
    try {
      const r = await api('POST', `/api/participacoes/${pid}/interacoes`, {tipo: tipo || 'Pedido de esclarecimento', achados: tipo ? [] : sel});
      setSel([]); await recarregar();
      setMsg({t: 'success', m: 'Rascunho criado. Abra para revisar e completar.'});
      abrirDoc(r.id, true);
    } catch (e: any) { setMsg({t: 'error', m: e.message}); }
  };
  const abrirDoc = (id: string, aguardar = false) => setDoc({id, aguardar});

  const salvarAchado = async () => {
    setErro('');
    try {
      if (achado.id) await api('PUT', `/api/achados/${achado.id}`, achado); else await api('POST', `/api/participacoes/${pid}/achados`, achado);
      setAchado(null); recarregar();
    } catch (e: any) { setErro(e.message); }
  };

  return (
    <VStack gap={5} hAlign="stretch">
      <Card padding={6}>
        <VStack gap={3} hAlign="stretch">
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
            <Heading level={2}>Achados da pré-análise</Heading>
            <Button label="Registrar achado" onClick={() => { setErro(''); setAchado({titulo: '', referencias: '', evidencia: '', impacto: 'Médio', encaminhamento: 'Pedido de esclarecimento', pedido: '', triagem: 'Em triagem'}); }} />
          </HStack>
          <Text type="supporting">Compare edital, termo de referência, minuta e planilha. Revise o impacto e selecione os pontos que vão compor cada documento (um tipo por documento).</Text>
          {msg && <Banner status={msg.t} title={msg.m} container="card" />}
          {f.achados.length === 0 && <Text type="supporting">Nenhum achado. Os conflitos que a análise encontrar aparecem aqui automaticamente.</Text>}
          {f.achados.map((a: any) => (
            <Card key={a.id} variant={a.triagem === 'Descartado' ? 'muted' : 'default'} padding={4}>
              <HStack gap={3} vAlign="start">
                {a.triagem !== 'Descartado' ? (
                  <CheckboxInput label={`Selecionar ${a.titulo}`} isLabelHidden value={sel.includes(a.id)}
                    onChange={(v) => setSel(v ? [...sel, a.id] : sel.filter((x) => x !== a.id))} />
                ) : <span style={{width: 20}} />}
                <VStack gap={1} hAlign="stretch" style={{flex: 1}}>
                  <HStack gap={2} wrap="wrap" vAlign="center">
                    <Text weight="semibold">{a.titulo}</Text>
                    <Badge variant={a.impacto === 'Alto' ? 'error' : a.impacto === 'Médio' ? 'warning' : 'neutral'} label={a.impacto} />
                    <Badge variant="neutral" label={a.encaminhamento} />
                    <Badge variant={a.triagem === 'Validado pela equipe' ? 'success' : a.triagem === 'Descartado' ? 'neutral' : 'info'} label={a.triagem} />
                  </HStack>
                  <Text type="supporting">{a.referencias}</Text>
                  <Text>{a.evidencia}</Text>
                  <Text type="supporting">{a.encaminhamento === 'Impugnação' ? 'Pedido de revisão' : 'Pergunta'}: {a.pedido}</Text>
                </VStack>
                <Button label="Editar achado" size="sm" onClick={() => { setErro(''); setAchado({...a}); }} />
              </HStack>
            </Card>
          ))}
          <HStack gap={2} wrap="wrap">
            <Button label={`Montar rascunho com ${sel.length || 'os'} achado(s)`} variant="primary" isDisabled={!sel.length} onClick={() => montar()} />
          </HStack>
        </VStack>
      </Card>

      <Card padding={6}>
        <VStack gap={3} hAlign="stretch">
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
            <Heading level={2}>Documentos para o órgão</Heading>
            <HStack gap={2} wrap="wrap">
              <Button label="Novo rascunho" onClick={() => montar('Pedido de esclarecimento')} />
              <Button label="Preparar envio de documentação" onClick={() => montar('Envio de documentação')} />
            </HStack>
          </HStack>
          {f.interacoes.length === 0 && <Text type="supporting">Nenhum documento ainda.</Text>}
          {f.interacoes.map((x: any) => (
            <Card key={x.id} padding={4} variant="muted">
              <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                <VStack gap={0}>
                  <HStack gap={2} vAlign="center"><Text weight="semibold">{x.tipo}</Text><Badge variant={x.situacao === 'Respondido' ? 'success' : x.situacao === 'Enviado externamente' ? 'blue' : 'neutral'} label={x.situacao} /></HStack>
                  <Text type="supporting">{x.prazo_em ? `Prazo ${dataHora(x.prazo_em)}` : 'Prazo a confirmar'} · {x.canal || 'Canal a confirmar'}{x.protocolo ? ` · protocolo ${x.protocolo}` : ''}</Text>
                  {x.versao_edital !== f.participacao.versao_atual && !x.enviado_em && <Text type="supporting">Revise em relação à versão atual do edital.</Text>}
                </VStack>
                <HStack gap={1}>
                  <Button label="Abrir e editar" size="sm" variant="primary" onClick={() => abrirDoc(x.id)} />
                  <Button label="Prévia / PDF" size="sm" onClick={() => setPrevia(x)} />
                </HStack>
              </HStack>
            </Card>
          ))}
        </VStack>
      </Card>

      <Dialog isOpen={achado !== null} onOpenChange={(a) => { if (!a) setAchado(null); }}>
        <DialogHeader title={achado?.id ? 'Editar achado' : 'Registrar achado'} onOpenChange={(a) => { if (!a) setAchado(null); }} />
        {achado && (
          <VStack gap={3} padding={6} hAlign="stretch">
            {erro && <Banner status="error" title={erro} container="card" />}
            <TextInput label="Título" value={achado.titulo} onChange={(v) => setAchado({...achado, titulo: v})} isRequired />
            <TextInput label="Referências dos documentos" value={achado.referencias} onChange={(v) => setAchado({...achado, referencias: v})} isRequired placeholder="Edital item 6.2 × TR item 4.1" />
            <TextArea label="Evidência e impacto para o cliente" value={achado.evidencia} onChange={(v) => setAchado({...achado, evidencia: v})} isRequired />
            <HStack gap={2}>
              <Selector label="Impacto" value={achado.impacto} options={['Alto', 'Médio', 'Baixo'].map((v) => ({value: v, label: v}))} onChange={(v) => setAchado({...achado, impacto: v})} />
              <Selector label="Encaminhamento" value={achado.encaminhamento} options={['Pedido de esclarecimento', 'Impugnação'].map((v) => ({value: v, label: v}))} onChange={(v) => setAchado({...achado, encaminhamento: v})} />
            </HStack>
            <TextArea label="Pergunta ou pedido de revisão" value={achado.pedido} onChange={(v) => setAchado({...achado, pedido: v})} isRequired />
            <Selector label="Triagem" value={achado.triagem} options={TRIAGEM.map((v) => ({value: v, label: v}))} onChange={(v) => setAchado({...achado, triagem: v})} />
            <HStack gap={2} hAlign="end"><Button label="Cancelar" onClick={() => setAchado(null)} /><Button label="Salvar" variant="primary" onClick={salvarAchado} /></HStack>
          </VStack>
        )}
      </Dialog>

      {doc && <EditarDocumento id={doc.id} f={f} aoFechar={() => setDoc(null)} recarregar={recarregar} />}

      <Dialog isOpen={previa !== null} onOpenChange={(a) => { if (!a) setPrevia(null); }}>
        <DialogHeader title="Prévia para o órgão" onOpenChange={(a) => { if (!a) setPrevia(null); }} />
        {previa && (
          <VStack gap={3} padding={6} hAlign="stretch">
            <div id="olivia-impressao">
              <Heading level={2}>{previa.tipo}</Heading>
              <Text type="supporting">{f.participacao.cliente} · Edital {f.participacao.numero} · versão {previa.versao_edital}</Text>
              <Text>Destinatário · {previa.destinatario || 'A confirmar'}</Text>
              <div className="olivia-pre" style={{marginTop: 12}}>{previa.texto}</div>
              {previa.anexos && <><Heading level={3}>Anexos relacionados</Heading><div className="olivia-pre">{previa.anexos}</div></>}
            </div>
            <Text type="supporting">Confira identificação da empresa, anexos e canal antes de enviar pelo canal oficial.</Text>
            <HStack gap={2} hAlign="end">
              {previa.ia_status === 'ok' && <Button label="Baixar Word da IA" href={`/api/interacoes/${previa.id}/ia.docx`} />}
              <Button label="Salvar como PDF" variant="primary" onClick={() => imprimir()} />
            </HStack>
          </VStack>
        )}
      </Dialog>
    </VStack>
  );
}

function imprimir() {
  const el = document.getElementById('olivia-impressao');
  if (!el) return;
  const w = window.open('', '_blank', 'noopener=no');
  if (!w) { window.print(); return; }
  w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Documento</title><style>body{font:14px/1.6 Georgia,serif;margin:48px;color:#111}h2{font-size:18px}h3{font-size:15px}.olivia-pre{white-space:pre-wrap}</style></head><body>${el.innerHTML}</body></html>`);
  w.document.close();
  w.focus();
  w.print();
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
