import {useEffect, useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Table} from '@astryxdesign/core/Table';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Selector} from '@astryxdesign/core/Selector';
import {Switch} from '@astryxdesign/core/Switch';
import {Spinner} from '@astryxdesign/core/Spinner';
import {BotaoLimao, Hero, ImagensSistema} from '../visual';
import GoogleDocsConfig from './GoogleDocsConfig';
import {api, type Usuario} from '../api';

interface Linha extends Record<string, unknown> {
  id: string; nome: string; email: string; perfil: 'admin' | 'operador'; ativo: boolean;
}
type Form = {id?: string; nome: string; email: string; perfil: string; ativo: boolean; senha: string};
const VAZIO: Form = {nome: '', email: '', perfil: 'operador', ativo: true, senha: ''};

export default function Configuracoes({eu}: {eu: Usuario}) {
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [erroLista, setErroLista] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState('');

  const carregar = () => {
    setErroLista('');
    api<{usuarios: Linha[]}>('GET', '/api/usuarios').then((r) => setLinhas(r.usuarios)).catch((e) => setErroLista(e.message));
  };
  useEffect(carregar, []);

  const salvar = async () => {
    if (!form) return;
    setErro('');
    setSalvando(true);
    try {
      const corpo = {nome: form.nome, email: form.email, perfil: form.perfil, ativo: form.ativo, senha: form.senha || undefined};
      if (form.id) await api('PUT', `/api/usuarios/${form.id}`, corpo);
      else await api('POST', '/api/usuarios', corpo);
      setForm(null);
      setAviso(form.id ? 'Usuário atualizado.' : 'Usuário criado.');
      carregar();
    } catch (e: any) {
      setErro(e.message); // os dados digitados ficam no formulário
    } finally {
      setSalvando(false);
    }
  };

  return (
    <VStack gap={6} hAlign="stretch">
      <Hero slot="configuracoes" rotulo="Administração" titulo="Configurações" compacto
        subtitulo="Usuários com acesso e imagens do sistema."
        acoes={<BotaoLimao rotulo="Adicionar usuário" icone="+" aoClicar={() => { setErro(''); setForm({...VAZIO}); }} />} />
      {aviso && <Banner status="success" title={aviso} container="card" />}
      <Card padding={0} width="100%">
        {erroLista ? (
          <VStack gap={3} padding={4}><Banner status="error" title={erroLista} container="card" /><Button label="Tentar de novo" onClick={carregar} /></VStack>
        ) : !linhas ? (
          <VStack padding={6} hAlign="center"><Spinner label="Carregando usuários" /></VStack>
        ) : (
          <Table<Linha>
            data={linhas}
            idKey="id"
            hasHover
            columns={[
              {key: 'nome', header: 'Nome'},
              {key: 'email', header: 'E-mail'},
              {key: 'perfil', header: 'Acesso', renderCell: (r) => <Badge variant={r.perfil === 'admin' ? 'blue' : 'neutral'} label={r.perfil === 'admin' ? 'Administrador' : 'Operador'} />},
              {key: 'ativo', header: 'Situação', renderCell: (r) => <Badge variant={r.ativo ? 'success' : 'neutral'} label={r.ativo ? 'Ativo' : 'Desativado'} />},
              {key: 'acoes', header: 'Ações', renderCell: (r) => (
                <Button label="Editar" size="sm" onClick={() => { setErro(''); setForm({id: r.id, nome: r.nome, email: r.email, perfil: r.perfil, ativo: r.ativo, senha: ''}); }} />
              )},
            ]}
          />
        )}
      </Card>
      <GoogleDocsConfig />
      <ImagensSistema />
      <Text type="supporting">Administrador gerencia usuários, caixa e cobranças. Operador acompanha editais, clientes e documentos.</Text>

      <Dialog isOpen={form !== null} onOpenChange={(aberto) => { if (!aberto) setForm(null); }}>
        <DialogHeader title={form?.id ? 'Editar usuário' : 'Adicionar usuário'} onOpenChange={(aberto) => { if (!aberto) setForm(null); }} />
        {form && (
          <VStack gap={4} hAlign="stretch" padding={6}>
            {erro && <Banner status="error" title={erro} container="card" />}
            <TextInput label="Nome" value={form.nome} onChange={(v) => setForm({...form, nome: v})} isRequired />
            <TextInput label="E-mail" type="email" value={form.email} onChange={(v) => setForm({...form, email: v})} isRequired />
            <Selector label="Tipo de acesso" value={form.perfil} onChange={(v) => setForm({...form, perfil: v})}
              options={[{value: 'admin', label: 'Administrador'}, {value: 'operador', label: 'Operador'}]} />
            <TextInput label={form.id ? 'Nova senha (deixe em branco para manter)' : 'Senha inicial'} type="password" value={form.senha}
              onChange={(v) => setForm({...form, senha: v})} description="Mínimo de 10 caracteres. Peça para a pessoa trocar no primeiro acesso." />
            {form.id && form.id !== eu.id && (
              <Switch label="Acesso ativo" value={form.ativo} onChange={(v) => setForm({...form, ativo: v})} />
            )}
            <HStack gap={2} hAlign="end">
              <Button label="Cancelar" onClick={() => setForm(null)} />
              <Button label="Salvar" variant="primary" isLoading={salvando} onClick={salvar} />
            </HStack>
          </VStack>
        )}
      </Dialog>
    </VStack>
  );
}
