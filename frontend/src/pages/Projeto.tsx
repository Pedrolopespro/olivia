import {useEffect, useState} from 'react';
import {useNavigate, useParams} from 'react-router-dom';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {Badge} from '@astryxdesign/core/Badge';
import {Spinner} from '@astryxdesign/core/Spinner';
import {TextInput} from '@astryxdesign/core/TextInput';
import {TextArea} from '@astryxdesign/core/TextArea';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {Hero} from '../visual';
import {api} from '../api';
import {BRL, data, dataHora} from '../comum';
import {CorInv} from './Investidor';
import VinculoForm from './VinculoForm';
import Relatorio from '../ficha/Relatorio';

const hoje = () => new Date().toLocaleDateString('en-CA', {timeZone: 'America/Sao_Paulo'});

export default function Projeto() {
  const {id} = useParams();
  const navegar = useNavigate();
  const [x, setX] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [editar, setEditar] = useState(false);
  const [dlg, setDlg] = useState<any>(null);
  const [erroDlg, setErroDlg] = useState('');
  const [rel, setRel] = useState<any>(null);
  const carregar = () => api('GET', `/api/investimentos/${id}`).then(setX).catch((e) => setErro(e.message));
  useEffect(() => { carregar(); }, [id]);
  if (erro) return <VStack gap={3}><Heading level={1}>Registro indisponível</Heading><Banner status="error" title={erro} container="card" /><HStack><Button label="Abrir carteira" href="/investidores" /></HStack></VStack>;
  if (!x) return <VStack padding={8} hAlign="center"><Spinner label="Carregando" /></VStack>;
  const ativo = ['Em avaliação', 'Aporte confirmado'].includes(x.situacao);

  const salvarDlg = async () => {
    setErroDlg('');
    try {
      if (dlg.tipo === 'desvincular') await api('POST', `/api/investimentos/${id}/desvincular`, dlg.v);
      else await api('PUT', `/api/investimentos/${id}/material`, {material: x.material, material_url: x.material_url, proximo_retorno: x.proximo_retorno, ...dlg.v});
      setDlg(null); setAviso(dlg.tipo === 'desvincular' ? (x.situacao === 'Aporte confirmado' ? 'Reversão registrada.' : 'Avaliação encerrada.') : 'Projeto atualizado.'); carregar();
    } catch (e: any) { setErroDlg(e.message); }
  };
  const abrirRelatorio = async () => {
    const p = await api('GET', `/api/participacoes/${x.participacao_id}`).catch(() => null);
    if (p) setRel(p);
  };

  return (
    <VStack gap={5} hAlign="stretch">
      <HStack><Button label="← Perfil do investidor" variant="ghost" onClick={() => navegar(`/investidores/${x.investidor_id}`)} /></HStack>
      <Hero slot="investidores" rotulo="Projeto de investimento" titulo={x.investidor} compacto subtitulo={x.rotulo} />
      {aviso && <Banner status="success" title={aviso} container="card" />}
      <HStack gap={2} wrap="wrap"><Button label="Analisar edital" onClick={() => navegar(`/editais/p/${x.participacao_id}?aba=investidores`)} /><Button label="Perfil do investidor" onClick={() => navegar(`/investidores/${x.investidor_id}`)} /></HStack>
      <Card padding={6}>
        <VStack gap={3} hAlign="stretch">
          <HStack gap={2} vAlign="center"><Heading level={2}>Aporte</Heading><Badge variant={CorInv[x.situacao]} label={x.situacao} /></HStack>
          <Text>{BRL(x.valor_centavos)}{x.data_aporte ? ` · aporte em ${data(x.data_aporte)}` : ''}{x.data_reversao ? ` · revertido em ${data(x.data_reversao)}` : ''}</Text>
          {x.motivo && <Text type="supporting">Motivo: {x.motivo}</Text>}
          <HStack gap={2} wrap="wrap">
            {ativo && !x.inv_arquivado && !x.part_inativa && <Button label="Editar vínculo" variant="primary" onClick={() => setEditar(true)} />}
            {ativo && <Button label="Desvincular" onClick={() => { setErroDlg(''); setDlg({tipo: 'desvincular', v: {motivo: '', data_reversao: hoje()}}); }} />}
            {!ativo && <Text type="supporting">Vínculo encerrado. Para reabrir, use “Vincular projeto” no perfil do investidor com este mesmo edital.</Text>}
          </HStack>
        </VStack>
      </Card>
      <Card padding={6}>
        <VStack gap={3} hAlign="stretch">
          <Heading level={2}>Material para o investidor</Heading>
          <Text className="olivia-pre">{x.material || 'Inclua resumo, finalidade, orçamento, marcos, condições e riscos.'}</Text>
          {x.material_url && <Text><a href={x.material_url} target="_blank" rel="noopener noreferrer">Anexos no Drive ↗</a></Text>}
          <Text type="supporting">{x.apresentado_em ? `Apresentado em ${data(x.apresentado_em)}` : 'Ainda não apresentado'}{x.proximo_retorno ? ` · próximo retorno ${data(x.proximo_retorno)}` : ''}</Text>
          <HStack gap={2} wrap="wrap">
            <Button label="Editar material" onClick={() => { setErroDlg(''); setDlg({tipo: 'material', v: {material: x.material || '', material_url: x.material_url || '', proximo_retorno: x.proximo_retorno || ''}}); }} />
            <Button label="Prévia para apresentação" onClick={abrirRelatorio} />
            <Button label="Registrar apresentação" onClick={() => { setErroDlg(''); setDlg({tipo: 'apresentacao', v: {apresentado_em: hoje(), proximo_retorno: x.proximo_retorno || ''}}); }} />
          </HStack>
        </VStack>
      </Card>
      {x.historico.length > 0 && (
        <Card padding={6}><VStack gap={2}><Heading level={2}>Histórico do vínculo</Heading>
          {x.historico.map((h: any, k: number) => <Text key={k} type="supporting">{dataHora(h.em)} · {h.por} · {h.acao.replace(/_/g, ' ')}{h.depois?.motivo ? ` · ${h.depois.motivo}` : ''}{h.depois?.valor ? ` · ${BRL(h.depois.valor)}` : ''}</Text>)}
        </VStack></Card>
      )}
      {editar && <VinculoForm existente={x} aoFechar={() => setEditar(false)} aoSalvar={() => { setEditar(false); setAviso('Vínculo atualizado.'); carregar(); }} />}
      <Dialog isOpen={dlg !== null} onOpenChange={(a) => { if (!a) setDlg(null); }}>
        <DialogHeader title={dlg?.tipo === 'desvincular' ? (x.situacao === 'Aporte confirmado' ? 'Reverter aporte confirmado' : 'Desvincular projeto em avaliação')
          : dlg?.tipo === 'material' ? 'Editar material para o investidor' : 'Registrar apresentação'} subtitle={`${x.rotulo} · ${BRL(x.valor_centavos)}`} onOpenChange={(a) => { if (!a) setDlg(null); }} />
        {dlg && (
          <VStack gap={3} padding={6} hAlign="stretch">
            {erroDlg && <Banner status="error" title={erroDlg} container="card" />}
            {dlg.tipo === 'desvincular' && (<>
              {x.situacao === 'Aporte confirmado' && <TextInput label="Data da reversão (AAAA-MM-DD)" value={dlg.v.data_reversao} onChange={(v) => setDlg({...dlg, v: {...dlg.v, data_reversao: v}})} />}
              <TextArea label="Motivo" value={dlg.v.motivo} onChange={(v) => setDlg({...dlg, v: {...dlg.v, motivo: v}})} isRequired />
              {x.situacao === 'Aporte confirmado' && <Text type="supporting">O lançamento original fica no histórico; a reversão aparece separada no Financeiro.</Text>}
            </>)}
            {dlg.tipo === 'material' && (<>
              <TextArea label="Resumo, finalidade, orçamento, marcos, condições e riscos" value={dlg.v.material} onChange={(v) => setDlg({...dlg, v: {...dlg.v, material: v}})} />
              <TextInput label="Link dos anexos no Drive" type="url" value={dlg.v.material_url} onChange={(v) => setDlg({...dlg, v: {...dlg.v, material_url: v}})} />
              <TextInput label="Próximo retorno (AAAA-MM-DD)" value={dlg.v.proximo_retorno} onChange={(v) => setDlg({...dlg, v: {...dlg.v, proximo_retorno: v}})} />
            </>)}
            {dlg.tipo === 'apresentacao' && (<>
              <TextInput label="Apresentado em (AAAA-MM-DD)" value={dlg.v.apresentado_em} onChange={(v) => setDlg({...dlg, v: {...dlg.v, apresentado_em: v}})} />
              <TextInput label="Próximo retorno (AAAA-MM-DD)" value={dlg.v.proximo_retorno} onChange={(v) => setDlg({...dlg, v: {...dlg.v, proximo_retorno: v}})} />
            </>)}
            <HStack gap={2} hAlign="end"><Button label="Cancelar" onClick={() => setDlg(null)} />
              <Button label={dlg.tipo === 'desvincular' ? (x.situacao === 'Aporte confirmado' ? 'Registrar reversão' : 'Desvincular') : 'Salvar'} variant="primary" onClick={salvarDlg} /></HStack>
          </VStack>
        )}
      </Dialog>
      {rel && <Relatorio p={rel} f={null} investimento={x} aoFechar={() => setRel(null)} />}
    </VStack>
  );
}
