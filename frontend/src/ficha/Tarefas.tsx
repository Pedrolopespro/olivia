import {useEffect, useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {Badge} from '@astryxdesign/core/Badge';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Selector} from '@astryxdesign/core/Selector';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {api} from '../api';
import {dataHora} from '../comum';

const partes = (iso: string) => {
  const d = new Date(iso);
  return {data: d.toLocaleDateString('en-CA', {timeZone: 'America/Sao_Paulo'}), hora: d.toLocaleTimeString('pt-BR', {timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit'})};
};

export default function Tarefas({pid, f, recarregar}: {pid: string; f: any; recarregar: () => void}) {
  const [dlg, setDlg] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [equipe, setEquipe] = useState<{value: string; label: string}[]>([]);
  useEffect(() => { api('GET', '/api/usuarios/lista').then((r) => setEquipe(r.usuarios.map((u: any) => ({value: u.id, label: u.nome})))).catch(() => null); }, []);
  const agora = new Date();
  const estado = (t: any) => (t.cancelada_em ? 'Cancelada' : t.concluida_em ? 'Concluída' : new Date(t.vence_em) < agora ? 'Atrasada' : 'Aberta');
  const nomeResp = (t: any) => equipe.find((e) => e.value === t.responsavel_id)?.label || t.responsavel_nome || 'Sem responsável';

  const acao = async (url: string, metodo = 'POST', corpo?: any, msg = 'Tarefa atualizada.') => {
    setErro('');
    try { await api(metodo, url, corpo); setDlg(null); setAviso(msg); recarregar(); } catch (e: any) { setErro(e.message); }
  };

  return (
    <VStack gap={4} hAlign="stretch">
      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
        <Heading level={2}>Prazos e tarefas</Heading>
        <Button label="Adicionar tarefa" variant="primary" onClick={() => { setErro(''); setDlg({v: {nome: '', tipo: 'Prazo interno', data: '', hora: '12:00', fonte: '', responsavel_id: ''}}); }} />
      </HStack>
      {aviso && <Banner status="success" title={aviso} container="card" />}
      {erro && !dlg && <Banner status="error" title={erro} container="card" />}
      <Text type="supporting">A abertura da sessão vem do edital. Prazos oficiais vindos da análise chegam marcados “a conferir”. Prazos de pedidos ao órgão aparecem na aba ao lado e na agenda.</Text>
      {f.tarefas.length === 0 && <Text type="supporting">Nenhuma tarefa ainda.</Text>}
      {f.tarefas.map((t: any) => {
        const e = estado(t);
        return (
          <Card key={t.id} padding={4}>
            <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
              <VStack gap={0}>
                <HStack gap={2} vAlign="center"><Text weight="semibold">{t.nome}</Text>
                  <Badge variant={t.tipo === 'Prazo oficial' ? 'purple' : 'neutral'} label={t.tipo} />
                  <Badge variant={e === 'Atrasada' ? 'error' : e === 'Concluída' ? 'success' : 'neutral'} label={e} /></HStack>
                <Text type="supporting">{dataHora(t.vence_em)} · {nomeResp(t)}{t.fonte ? ` · ${t.fonte}` : ''}</Text>
              </VStack>
              <HStack gap={1}>
                {!t.concluida_em && !t.cancelada_em && <Button label="Concluir" size="sm" variant="primary" onClick={() => acao(`/api/tarefas/${t.id}/concluir`)} />}
                {(t.concluida_em || t.cancelada_em) && <Button label="Reabrir" size="sm" onClick={() => acao(`/api/tarefas/${t.id}/reabrir`)} />}
                <Button label="Editar" size="sm" onClick={() => { setErro(''); const x = partes(t.vence_em); setDlg({t, v: {nome: t.nome, tipo: t.tipo, data: x.data, hora: x.hora, fonte: t.fonte || '', responsavel_id: t.responsavel_id || ''}}); }} />
                {!t.concluida_em && !t.cancelada_em && <Button label="Cancelar" size="sm" variant="ghost" onClick={() => acao(`/api/tarefas/${t.id}/cancelar`)} />}
              </HStack>
            </HStack>
          </Card>
        );
      })}
      <Dialog isOpen={dlg !== null} onOpenChange={(a) => { if (!a) setDlg(null); }}>
        <DialogHeader title={dlg?.t ? 'Editar tarefa' : 'Adicionar tarefa'} onOpenChange={(a) => { if (!a) setDlg(null); }} />
        {dlg && (
          <VStack gap={3} padding={6} hAlign="stretch">
            {erro && <Banner status="error" title={erro} container="card" />}
            <TextInput label="Ação ou prazo" value={dlg.v.nome} onChange={(v) => setDlg({...dlg, v: {...dlg.v, nome: v}})} isRequired />
            <Selector label="Tipo" value={dlg.v.tipo} onChange={(v) => setDlg({...dlg, v: {...dlg.v, tipo: v}})}
              options={[{value: 'Prazo interno', label: 'Prazo interno'}, {value: 'Prazo oficial', label: 'Prazo oficial'}]} />
            <Selector label="Responsável" value={dlg.v.responsavel_id} hasClear placeholder="Escolher" options={equipe} onChange={(v) => setDlg({...dlg, v: {...dlg.v, responsavel_id: v || ''}})} />
            <HStack gap={2}>
              <TextInput label="Data (AAAA-MM-DD)" value={dlg.v.data} onChange={(v) => setDlg({...dlg, v: {...dlg.v, data: v}})} isRequired />
              <TextInput label="Hora (Brasília)" value={dlg.v.hora} onChange={(v) => setDlg({...dlg, v: {...dlg.v, hora: v}})} />
            </HStack>
            <TextInput label="Referência (obrigatória quando oficial)" value={dlg.v.fonte} onChange={(v) => setDlg({...dlg, v: {...dlg.v, fonte: v}})} placeholder="Ex.: Edital item 11.1" />
            <HStack gap={2} hAlign="end"><Button label="Cancelar" onClick={() => setDlg(null)} />
              <Button label="Salvar" variant="primary" onClick={() => dlg.t ? acao(`/api/tarefas/${dlg.t.id}`, 'PUT', dlg.v, 'Prazo atualizado.') : acao(`/api/participacoes/${pid}/tarefas`, 'POST', dlg.v, 'Tarefa adicionada.')} /></HStack>
          </VStack>
        )}
      </Dialog>
    </VStack>
  );
}
