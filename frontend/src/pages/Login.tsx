import {useState, type CSSProperties, type FormEvent} from 'react';
import {VStack} from '@astryxdesign/core/Layout';
import {Center} from '@astryxdesign/core/Center';
import {Heading, Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {api} from '../api';

const pagina: CSSProperties = {minHeight: '100%', backgroundColor: 'var(--color-background-body)'};
const coluna: CSSProperties = {width: '100%', maxWidth: 400};

export default function Login({aoEntrar}: {aoEntrar: () => void}) {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');

  const entrar = async (e?: FormEvent) => {
    e?.preventDefault();
    setErro('');
    if (!email || !senha) {
      setErro('Informe e-mail e senha.');
      return;
    }
    setCarregando(true);
    try {
      await api('POST', '/api/login', {email, senha});
      aoEntrar();
    } catch (x: any) {
      setErro(x.message);
    } finally {
      setCarregando(false);
    }
  };

  return (
    <Center axis="both" padding={6} style={pagina}>
      <VStack gap={4} hAlign="center" style={coluna}>
        <VStack gap={2} hAlign="center">
          <img src="/favicon.svg" alt="" width={44} height={44} />
          <Text type="body" weight="bold" size="lg">Olivia</Text>
        </VStack>
        <Card padding={8} width="100%">
          <form onSubmit={entrar}>
            <VStack gap={4} hAlign="stretch">
              <VStack gap={1} hAlign="center">
                <Heading level={1}>Entrar</Heading>
                <Text type="body" color="secondary" size="sm">Gestão de licitações, clientes e investidores</Text>
              </VStack>
              {erro && <Banner status="error" title={erro} container="card" />}
              <TextInput label="E-mail" value={email} onChange={setEmail} type="email" size="lg" autoComplete="username" />
              <TextInput label="Senha" value={senha} onChange={setSenha} type="password" size="lg" autoComplete="current-password" />
              <Button label="Entrar" variant="primary" size="lg" type="submit" isLoading={carregando} />
            </VStack>
          </form>
        </Card>
      </VStack>
    </Center>
  );
}
