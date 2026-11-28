import {useEffect, useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {api} from '../api';
import {BRL} from '../comum';
import {ListaProjetos} from '../pages/Investidor';
import VinculoForm from '../pages/VinculoForm';

/** Mesmo vínculo visto do lado do edital: cada investidor com seu valor; total só com aportes confirmados. */
export default function InvestidoresAba({pid, arquivada}: {pid: string; arquivada: boolean}) {
  const [d, setD] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [novo, setNovo] = useState(false);
  const navegar = useNavigate();
  const carregar = () => api('GET', `/api/participacoes/${pid}/investimentos`).then(setD).catch((e) => setErro(e.message));
  useEffect(() => { carregar(); }, [pid]);
  if (erro) return <Banner status="error" title={erro} container="card" />;
  if (!d) return null;
  const nomeados = d.vinculos.map((v: any) => ({...v, rotulo: v.investidor}));
  return (
    <Card padding={6}>
      <VStack gap={3} hAlign="stretch">
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
          <VStack gap={0}><Heading level={2}>Investidores vinculados</Heading><Text>Total confirmado: <b>{BRL(d.total_confirmado)}</b></Text></VStack>
          {arquivada ? <Text type="supporting">Restaure a participação para vincular um investidor.</Text> : <Button label="Vincular investidor" variant="primary" onClick={() => setNovo(true)} />}
        </HStack>
        <Text type="supporting">Valores em avaliação ficam fora do total confirmado. Aportes de terceiros não entram no caixa da Olivia.</Text>
        <ListaProjetos itens={nomeados} navegar={navegar} vazio="Nenhum investidor vinculado." />
      </VStack>
      {novo && <VinculoForm participacaoId={pid} aoFechar={() => setNovo(false)} aoSalvar={() => { setNovo(false); carregar(); }} />}
    </Card>
  );
}
