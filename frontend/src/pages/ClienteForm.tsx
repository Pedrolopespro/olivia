import {useEffect, useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {TextInput} from '@astryxdesign/core/TextInput';
import {TextArea} from '@astryxdesign/core/TextArea';
import {Selector} from '@astryxdesign/core/Selector';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {api} from '../api';
import {CampoImagem} from '../visual';

const CAMPOS = ['logo_url', 'nome', 'razao_social', 'cnpj', 'contato', 'email', 'telefone', 'obs', 'responsavel_id'];

/** Formulário de cliente (novo ou edição). Ao sair com alterações, pergunta se quer descartar. Falha de gravação mantém o que foi digitado. */
export default function ClienteForm({cliente, aoFechar, aoSalvar}: {cliente?: any; aoFechar: () => void; aoSalvar: (id: string) => void}) {
  const inicial = Object.fromEntries(CAMPOS.map((k) => [k, cliente?.[k] || '']));
  const [f, setF] = useState<Record<string, string>>(inicial);
  const [erro, setErro] = useState<{m: string; campo?: string; conflito?: boolean} | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [equipe, setEquipe] = useState<{value: string; label: string}[]>([]);
  useEffect(() => { api('GET', '/api/usuarios/lista').then((r) => setEquipe(r.usuarios.map((u: any) => ({value: u.id, label: u.nome})))).catch(() => null); }, []);
  const alterado = JSON.stringify(f) !== JSON.stringify(inicial);

  const fechar = () => {
    if (alterado && !window.confirm('Há alterações não salvas. Descartar?')) return;
    aoFechar();
  };
  const salvar = async () => {
    setErro(null);
    setOcupado(true);
    try {
      if (cliente) { await api('PUT', `/api/clientes/${cliente.id}`, {...f, versao: cliente.versao}); aoSalvar(cliente.id); }
      else { const r = await api('POST', '/api/clientes', f); aoSalvar(r.id); }
    } catch (e: any) {
      setErro({m: e.message});
    } finally { setOcupado(false); }
  };
  const campo = (k: string, label: string, extra: any = {}) => (
    <TextInput label={label} value={f[k]} onChange={(v) => setF({...f, [k]: v})} {...extra} />
  );

  return (
    <Dialog isOpen onOpenChange={(a) => { if (!a) fechar(); }}>
      <DialogHeader title={cliente ? 'Editar cliente' : 'Adicionar cliente'} onOpenChange={(a) => { if (!a) fechar(); }} />
      <VStack gap={3} padding={6} hAlign="stretch">
        {erro && <Banner status="error" title={erro.m} container="card" />}
        <CampoImagem rotulo="Logo da empresa" nome={f.nome || 'Cliente'} valor={f.logo_url || null} aoMudar={(u) => setF({...f, logo_url: u || ''})} />
        {campo('nome', 'Empresa (nome usado na operação)', {isRequired: true})}
        {campo('razao_social', 'Razão social')}
        {campo('cnpj', 'CNPJ', {description: 'Só números ou com pontuação.'})}
        {campo('contato', 'Pessoa de contato')}
        {campo('email', 'E-mail', {type: 'email'})}
        {campo('telefone', 'Telefone', {type: 'tel'})}
        <Selector label="Responsável na equipe" value={f.responsavel_id} hasClear placeholder="Sem responsável" options={equipe}
          onChange={(v) => setF({...f, responsavel_id: v || ''})} />
        <TextArea label="Observações" value={f.obs} onChange={(v) => setF({...f, obs: v})} />
        <HStack gap={2} hAlign="end">
          <Button label="Cancelar" onClick={fechar} />
          <Button label="Salvar" variant="primary" isLoading={ocupado} onClick={salvar} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
