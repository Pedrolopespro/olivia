import {useEffect, useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {Badge} from '@astryxdesign/core/Badge';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {TextInput} from '@astryxdesign/core/TextInput';
import {TextArea} from '@astryxdesign/core/TextArea';
import {Selector} from '@astryxdesign/core/Selector';
import {Switch} from '@astryxdesign/core/Switch';
import {MoreMenu} from '@astryxdesign/core/MoreMenu';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {api} from '../api';
import {dataHora, useConfirmar} from '../comum';

const COR: Record<string, any> = {Validado: 'success', Faltando: 'neutral', 'Para conferir': 'info', 'Precisa corrigir': 'warning', 'Não aplicável': 'neutral'};

export default function Documentacao({pid, f, recarregar, alvo, clienteId}: {pid: string; f: any; recarregar: () => void; alvo?: string; clienteId?: string}) {
  const p = f.participacao;
  const [soPend, setSoPend] = useState(false);
  const [dlg, setDlg] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const {confirmar, caixa} = useConfirmar();
  useEffect(() => { if (alvo) setTimeout(() => document.getElementById('exig-' + alvo)?.scrollIntoView({behavior: 'smooth', block: 'center'}), 100); }, [alvo]);

  const aplicaveis = f.exigencias.filter((x: any) => x.situacao !== 'Não aplicável');
  const validadas = aplicaveis.filter((x: any) => x.situacao === 'Validado').length;
  const obrigPend = aplicaveis.filter((x: any) => x.obrigatoria && x.situacao !== 'Validado').length;
  const tarefasAbertas = f.tarefas.filter((t: any) => !t.concluida_em && !t.cancelada_em).length;
  const pronto = p.checklist_revisado && obrigPend === 0 && tarefasAbertas === 0;
  const lista = f.exigencias.filter((x: any) => !soPend || !['Validado', 'Não aplicável'].includes(x.situacao));

  const agir = async (metodo: string, url: string, corpo: any, msg: string) => {
    setErro('');
    try { await api(metodo, url, corpo); } catch (e: any) { setErro(e.message); throw e; }
    setDlg(null); setAviso(msg); recarregar();
  };
  const salvarDlg = async () => {
    try {
      if (dlg.tipo === 'nova') await agir('POST', `/api/participacoes/${pid}/exigencias`, dlg.v, 'Exigência adicionada. Confirme de novo que o checklist está completo.');
      if (dlg.tipo === 'editar') await agir('PUT', `/api/exigencias/${dlg.x.id}`, dlg.v, 'Exigência atualizada.');
      if (dlg.tipo === 'arquivo') await agir('POST', `/api/exigencias/${dlg.x.id}/comprovante`, dlg.v.doc ? {documento_cliente_id: dlg.v.doc} : {nome: dlg.v.nome, url: dlg.v.url}, 'Comprovante vinculado: agora está Para conferir.');
      if (dlg.tipo === 'correcao') await agir('POST', `/api/exigencias/${dlg.x.id}/correcao`, {nota: dlg.v.nota}, 'Correção pedida.');
      if (dlg.tipo === 'na') await agir('POST', `/api/exigencias/${dlg.x.id}/nao-aplicavel`, {nota: dlg.v.nota}, 'Marcada como não aplicável.');
      if (dlg.tipo === 'pasta') await agir('PUT', `/api/participacoes/${pid}/pasta`, {url: dlg.v.url}, 'Pasta vinculada.');
    } catch (e: any) { setErro(e.message); }
  };

  return (
    <VStack gap={4} hAlign="stretch">
      <Card padding={6}>
        <VStack gap={3} hAlign="stretch">
          <Heading level={2}>Checklist de documentação</Heading>
          <Text weight="semibold">{validadas} de {aplicaveis.length} exigências validadas · {!p.checklist_revisado ? 'Checklist a revisar' : pronto ? 'Pronto para envio' : 'Preparação em andamento'}</Text>
          <ProgressBar label="Exigências validadas" isLabelHidden value={validadas} max={aplicaveis.length || 1} variant={pronto ? 'success' : 'accent'} />
          {obrigPend > 0 && <Text type="supporting">{obrigPend} obrigatória(s) pendente(s){tarefasAbertas ? ` · ${tarefasAbertas} tarefa(s) aberta(s)` : ''}</Text>}
          {aviso && <Banner status="success" title={aviso} container="card" />}
          {erro && !dlg && <Banner status="error" title={erro} container="card" />}
          <HStack gap={2} wrap="wrap" vAlign="center">
            {p.pasta_url && <Button label="Abrir pasta no Drive ↗" href={p.pasta_url} />}
            <Button label={p.pasta_url ? 'Alterar pasta' : 'Vincular pasta do Drive'} onClick={() => { setErro(''); setDlg({tipo: 'pasta', v: {url: p.pasta_url || ''}}); }} />
            {clienteId && <Button label="Documentos da empresa" href={`/clientes/${clienteId}`} />}
            <Button label="Adicionar exigência" variant="primary" onClick={() => { setErro(''); setDlg({tipo: 'nova', v: {nome: '', referencia: '', obrigatoria: true}}); }} />
            <Button label={p.checklist_revisado ? 'Reabrir revisão do checklist' : 'Confirmar checklist revisado'}
              onClick={() => agir('POST', `/api/participacoes/${pid}/checklist-revisado`, {revisado: !p.checklist_revisado}, p.checklist_revisado ? 'Revisão reaberta.' : 'Checklist confirmado como completo.')} />
            <Switch label="Só pendências" value={soPend} onChange={setSoPend} />
          </HStack>
        </VStack>
      </Card>
      {lista.length === 0 && <Text type="supporting">{soPend ? 'Nenhuma pendência.' : 'Nenhuma exigência registrada. Adicione as que o edital pede.'}</Text>}
      {lista.map((x: any) => (
        <Card key={x.id} padding={5} variant={alvo === x.id ? 'blue' : 'default'}>
          <div id={'exig-' + x.id}>
            <VStack gap={2} hAlign="stretch">
              <HStack hAlign="between" vAlign="start" gap={2}>
                <VStack gap={0}>
                  <Text weight="semibold">{x.nome}</Text>
                  <Text type="supporting">{x.referencia} · {x.obrigatoria ? 'Obrigatório' : 'Complementar'}{x.origem === 'extracao' ? ' · sugerido pela análise' : ''}</Text>
                </VStack>
                <Badge variant={COR[x.situacao]} label={x.situacao} />
              </HStack>
              <Text>{x.arquivo_nome ? <>Comprovante: {x.arquivo_url ? <a href={x.arquivo_url} target="_blank" rel="noopener noreferrer">{x.arquivo_nome} ↗</a> : x.arquivo_nome}</> : 'Sem arquivo'}</Text>
              {x.nota && <Text type="supporting">Motivo: {x.nota}</Text>}
              {x.situacao === 'Validado' && <Text type="supporting">Validado por {x.conferido_nome || 'equipe'} em {dataHora(x.conferido_em)}</Text>}
              <HStack gap={2} wrap="wrap">
                <Button label={x.arquivo_nome ? 'Trocar arquivo' : 'Vincular arquivo'} size="sm" onClick={() => { setErro(''); setDlg({tipo: 'arquivo', x, v: {doc: '', nome: '', url: ''}}); }} />
                {x.arquivo_url && x.situacao !== 'Validado' && <Button label="Validar" size="sm" variant="primary" onClick={() => agir('POST', `/api/exigencias/${x.id}/validar`, undefined, 'Exigência validada.')} />}
                {x.arquivo_url && <Button label="Pedir correção" size="sm" onClick={() => { setErro(''); setDlg({tipo: 'correcao', x, v: {nota: ''}}); }} />}
                <MoreMenu label="Mais ações" size="sm" items={[
                  {label: 'Editar exigência', onClick: () => { setErro(''); setDlg({tipo: 'editar', x, v: {nome: x.nome, referencia: x.referencia || '', obrigatoria: x.obrigatoria}}); }},
                  ...(x.situacao === 'Não aplicável' || x.situacao === 'Precisa corrigir'
                    ? [{label: 'Reabrir', onClick: () => agir('POST', `/api/exigencias/${x.id}/reabrir`, undefined, 'Exigência reaberta.')}]
                    : [{label: 'Não aplicável', onClick: () => { setErro(''); setDlg({tipo: 'na', x, v: {nota: ''}}); }}]),
                  ...(x.arquivo_nome ? [{label: 'Retirar arquivo', onClick: () => confirmar('Retirar comprovante?', `${x.nome} voltará para Faltando.`, 'Retirar',
                    () => agir('POST', `/api/exigencias/${x.id}/retirar`, undefined, 'Comprovante retirado.'))}] : []),
                  {label: 'Excluir exigência', onClick: () => confirmar('Excluir exigência?', x.nome, 'Excluir', () => agir('DELETE', `/api/exigencias/${x.id}`, undefined, 'Exigência excluída.'))},
                ]} />
              </HStack>
            </VStack>
          </div>
        </Card>
      ))}
      <Dialog isOpen={dlg !== null} onOpenChange={(a) => { if (!a) setDlg(null); }}>
        <DialogHeader title={dlg ? {nova: 'Adicionar exigência', editar: 'Editar exigência', arquivo: 'Vincular comprovante', correcao: 'Pedir correção',
          na: 'Não aplicável', pasta: 'Pasta do Drive da participação'}[dlg.tipo as string] : ''} subtitle={dlg?.x?.nome} onOpenChange={(a) => { if (!a) setDlg(null); }} />
        {dlg && (
          <VStack gap={3} padding={6} hAlign="stretch">
            {erro && <Banner status="error" title={erro} container="card" />}
            {(dlg.tipo === 'nova' || dlg.tipo === 'editar') && (<>
              <TextInput label="Documento exigido" value={dlg.v.nome} onChange={(v) => setDlg({...dlg, v: {...dlg.v, nome: v}})} isRequired />
              <TextInput label="Referência no edital" value={dlg.v.referencia} onChange={(v) => setDlg({...dlg, v: {...dlg.v, referencia: v}})} isRequired placeholder="Ex.: Edital item 8.2" />
              <Selector label="Obrigatoriedade" value={dlg.v.obrigatoria ? 's' : 'n'} onChange={(v) => setDlg({...dlg, v: {...dlg.v, obrigatoria: v === 's'}})}
                options={[{value: 's', label: 'Obrigatório'}, {value: 'n', label: 'Complementar'}]} />
              {dlg.tipo === 'editar' && dlg.x.situacao === 'Validado' && <Text type="supporting">Mudar a exigência devolve o item para conferência.</Text>}
            </>)}
            {dlg.tipo === 'arquivo' && (<>
              <Selector label="Reutilizar documento da empresa" value={dlg.v.doc} hasClear placeholder="Escolher documento"
                options={f.documentos_cliente.map((d: any) => ({value: d.id, label: d.nome}))} onChange={(v) => setDlg({...dlg, v: {...dlg.v, doc: v || ''}})} />
              <Text type="supporting">ou informe um arquivo do Drive:</Text>
              <TextInput label="Nome do arquivo" value={dlg.v.nome} onChange={(v) => setDlg({...dlg, v: {...dlg.v, nome: v}})} isDisabled={!!dlg.v.doc} />
              <TextInput label="Link do arquivo no Drive" type="url" value={dlg.v.url} onChange={(v) => setDlg({...dlg, v: {...dlg.v, url: v}})} isDisabled={!!dlg.v.doc} />
            </>)}
            {(dlg.tipo === 'correcao' || dlg.tipo === 'na') && <TextArea label="Motivo" value={dlg.v.nota} onChange={(v) => setDlg({...dlg, v: {nota: v}})} isRequired />}
            {dlg.tipo === 'pasta' && <TextInput label="Link da pasta" type="url" value={dlg.v.url} onChange={(v) => setDlg({...dlg, v: {url: v}})} description="https://drive.google.com/drive/folders/…" />}
            <HStack gap={2} hAlign="end"><Button label="Cancelar" onClick={() => setDlg(null)} /><Button label="Salvar" variant="primary" onClick={salvarDlg} /></HStack>
          </VStack>
        )}
      </Dialog>
      {caixa}
    </VStack>
  );
}
