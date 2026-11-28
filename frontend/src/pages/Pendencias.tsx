import {useEffect, useState} from 'react';
import {useNavigate, useSearchParams} from 'react-router-dom';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {Spinner} from '@astryxdesign/core/Spinner';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {BotaoLimao, Hero} from '../visual';
import {api} from '../api';
import {dataHora} from '../comum';

export default function Pendencias() {
  const [qs, setQs] = useSearchParams();
  const tipo = qs.get('tipo') || '';
  const [d, setD] = useState<any>(null);
  const [erro, setErro] = useState('');
  const navegar = useNavigate();
  useEffect(() => { setD(null); api('GET', `/api/pendencias?tipo=${encodeURIComponent(tipo)}`).then(setD).catch((e) => setErro(e.message)); }, [tipo]);
  return (
    <VStack gap={5} hAlign="stretch">
      <HStack><Button label="← Visão geral" variant="ghost" onClick={() => navegar('/')} /></HStack>
      <Hero slot="pendencias" rotulo="Pendências" titulo="Prazos" destaque="atrasados" compacto
        subtitulo="Tudo o que venceu e ainda não foi concluído, do mais antigo ao mais recente." />
      <SegmentedControl label="Tipo" value={tipo || 'todos'} onChange={(v) => setQs(v === 'todos' ? {} : {tipo: v})}>
        <SegmentedControlItem value="todos" label="Todas" />
        <SegmentedControlItem value="Prazo interno" label="Prazos internos" />
        <SegmentedControlItem value="Prazo oficial" label="Prazos oficiais" />
      </SegmentedControl>
      {erro ? <Banner status="error" title={erro} container="card" /> : !d ? <Spinner label="Carregando" /> : d.itens.length === 0 ? (
        <Text type="supporting">Nenhuma pendência atrasada.</Text>
      ) : d.itens.map((a: any) => (
        <Card key={a.id} padding={4}>
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
            <VStack gap={0}>
              <Text weight="semibold">{a.nome}</Text>
              <Text type="supporting">{a.rotulo}</Text>
              <Text type="supporting">{a.tipo} · venceu {dataHora(a.vence_em)} · {a.responsavel || 'sem responsável'}</Text>
            </VStack>
            <Button label={a.aba === 'orgao' ? 'Abrir pedidos e envios' : 'Abrir tarefas'} onClick={() => navegar(`/editais/p/${a.pid}?aba=${a.aba}`)} />
          </HStack>
        </Card>
      ))}
    </VStack>
  );
}
