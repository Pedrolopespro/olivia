import {useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {TextInput} from '@astryxdesign/core/TextInput';
import {BotaoLimao, Hero} from '../visual';
import {api, type Usuario} from '../api';

export default function MeuPerfil({eu, aoMudar}: {eu: Usuario; aoMudar: () => void}) {
  const [nome, setNome] = useState(eu.nome);
  const [msgNome, setMsgNome] = useState<{t: 'success' | 'error'; m: string} | null>(null);
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [confirma, setConfirma] = useState('');
  const [msgSenha, setMsgSenha] = useState<{t: 'success' | 'error'; m: string} | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const salvarNome = async () => {
    setMsgNome(null);
    try {
      await api('PUT', '/api/eu', {nome});
      setMsgNome({t: 'success', m: 'Nome atualizado.'});
      aoMudar();
    } catch (e: any) {
      setMsgNome({t: 'error', m: e.message});
    }
  };

  const trocarSenha = async () => {
    setMsgSenha(null);
    if (nova !== confirma) {
      setMsgSenha({t: 'error', m: 'A confirmação não é igual à nova senha.'});
      return;
    }
    setOcupado(true);
    try {
      await api('POST', '/api/eu/senha', {atual, nova});
      setAtual(''); setNova(''); setConfirma('');
      setMsgSenha({t: 'success', m: 'Senha trocada. As outras sessões abertas foram encerradas.'});
    } catch (e: any) {
      setMsgSenha({t: 'error', m: e.message});
    } finally {
      setOcupado(false);
    }
  };

  return (
    <VStack gap={6} hAlign="stretch">
      <Hero rotulo="Conta" titulo="Meu perfil" compacto subtitulo={`${eu.nome} · ${eu.email}`} />
      <Card padding={6} width="100%">
        <VStack gap={4} hAlign="stretch">
          <Heading level={2}>Dados</Heading>
          <Text type="supporting">{eu.email} · {eu.perfil === 'admin' ? 'Administrador' : 'Operador'}</Text>
          {msgNome && <Banner status={msgNome.t} title={msgNome.m} container="card" />}
          <TextInput label="Nome" value={nome} onChange={setNome} />
          <HStack hAlign="end"><Button label="Salvar nome" variant="primary" onClick={salvarNome} /></HStack>
        </VStack>
      </Card>
      <Card padding={6} width="100%">
        <VStack gap={4} hAlign="stretch">
          <Heading level={2}>Trocar senha</Heading>
          {msgSenha && <Banner status={msgSenha.t} title={msgSenha.m} container="card" />}
          <TextInput label="Senha atual" type="password" value={atual} onChange={setAtual} autoComplete="current-password" />
          <TextInput label="Nova senha" type="password" value={nova} onChange={setNova} autoComplete="new-password" description="Mínimo de 10 caracteres." />
          <TextInput label="Confirme a nova senha" type="password" value={confirma} onChange={setConfirma} autoComplete="new-password" />
          <HStack hAlign="end"><Button label="Trocar senha" variant="primary" isLoading={ocupado} onClick={trocarSenha} /></HStack>
        </VStack>
      </Card>
    </VStack>
  );
}
