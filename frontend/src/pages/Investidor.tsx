import {useEffect, useState} from 'react';
import {useNavigate, useParams} from 'react-router-dom';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {Badge} from '@astryxdesign/core/Badge';
import {Spinner} from '@astryxdesign/core/Spinner';
import {Avatar, BotaoLimao, Hero} from '../visual';
import {api} from '../api';
import {BRL, data, useConfirmar} from '../comum';
import {InvestidorForm} from './Investidores';
import VinculoForm from './VinculoForm';

export const CorInv: Record<string, any> = {'Em avaliação': 'info', 'Aporte confirmado': 'success', 'Encerrado': 'neutral', 'Revertido': 'warning'};

export function ListaProjetos({itens, navegar, vazio}: {itens: any[]; navegar: (u: string) => void; vazio: string}) {
  if (!itens.length) return <Text type="supporting">{vazio}</Text>;
  return (
    <VStack gap={2} hAlign="stretch">
      {itens.map((x) => (
        <HStack key={x.id} hAlign="between" vAlign="center" wrap="wrap" gap={2}>
          <VStack gap={0}><Text>{x.rotulo}</Text>
            <Text type="supporting">{BRL(x.valor_centavos)}{x.data_aporte ? ` · aporte em ${data(x.data_aporte)}` : ''}{x.proximo_retorno ? ` · retorno ${data(x.proximo_retorno)}` : ''}</Text></VStack>
          <HStack gap={1} vAlign="center"><Badge variant={CorInv[x.situacao]} label={x.situacao} />
            <Button label="Abrir projeto" size="sm" onClick={() => navegar(`/investidores/projeto/${x.id}`)} />
            <Button label="Analisar edital" size="sm" variant="ghost" onClick={() => navegar(`/editais/p/${x.participacao_id}?aba=investidores`)} /></HStack>
        </HStack>
      ))}
    </VStack>
  );
}

export default function Investidor() {
  const {id} = useParams();
  const navegar = useNavigate();
  const [i, setI] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [editar, setEditar] = useState(false);
  const [vincular, setVincular] = useState(false);
  const {confirmar, caixa} = useConfirmar();
  const carregar = () => api('GET', `/api/investidores/${id}`).then(setI).catch((e) => setErro(e.message));
  useEffect(() => { carregar(); }, [id]);
  if (erro) return <VStack gap={3}><Heading level={1}>Registro indisponível</Heading><Banner status="error" title={erro} container="card" /><HStack><Button label="Abrir carteira" href="/investidores" /></HStack></VStack>;
  if (!i) return <VStack padding={8} hAlign="center"><Spinner label="Carregando" /></VStack>;
  const por = (s: string[]) => i.vinculos.filter((v: any) => s.includes(v.situacao));
  return (
    <VStack gap={5} hAlign="stretch">
      <HStack><Button label="← Carteira" variant="ghost" onClick={() => navegar('/investidores')} /></HStack>
      <Hero slot="investidores" rotulo={i.arquivado ? 'Investidor · arquivado' : 'Investidor'} titulo={i.nome} compacto
        avatar={<Avatar nome={i.nome} url={i.foto_url} tamanho={72} quadrado={i.tipo === 'Pessoa jurídica'} />}
        subtitulo={`${i.tipo}${i.email ? ` · ${i.email}` : ''}${i.telefone ? ` · ${i.telefone}` : ''}`}
        acoes={<BotaoLimao rotulo="Editar investidor" icone="✎" aoClicar={() => setEditar(true)} />} />
      {aviso && <Banner status="success" title={aviso} container="card" />}
      <HStack gap={2} wrap="wrap">
        <Button label="Editar" onClick={() => setEditar(true)} />
        <Button label={i.arquivado ? 'Restaurar' : 'Arquivar'} onClick={() => i.arquivado
          ? api('POST', `/api/investidores/${id}/restaurar`).then(() => { setAviso('Perfil restaurado.'); carregar(); })
          : confirmar('Arquivar investidor?', `${i.nome} sai da carteira ativa. Os aportes e vínculos permanecem no histórico.`, 'Arquivar',
            async () => { await api('POST', `/api/investidores/${id}/arquivar`); setAviso('Investidor arquivado.'); carregar(); }, false)} />
        <Button label="Excluir" variant="ghost" onClick={() => confirmar('Excluir investidor?', `${i.nome} e ${i.em_avaliacao} vínculo(s) em avaliação sairão da operação. Perfis com aporte só podem ser arquivados.`,
          'Excluir', async () => { await api('DELETE', `/api/investidores/${id}`); navegar('/investidores'); })} />
      </HStack>
      <Card padding={6}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
          <VStack gap={0}><Text type="supporting">Total confirmado</Text><Heading level={2}>{BRL(i.total_confirmado)}</Heading></VStack>
          {i.arquivado ? <Text type="supporting">Restaure o perfil para vincular projetos.</Text> : <Button label="Vincular projeto" variant="primary" onClick={() => setVincular(true)} />}
        </HStack>
      </Card>
      <Card padding={6}><VStack gap={3} hAlign="stretch"><Heading level={2}>Projetos em avaliação</Heading><ListaProjetos itens={por(['Em avaliação'])} navegar={navegar} vazio="Nenhum." /></VStack></Card>
      <Card padding={6}><VStack gap={3} hAlign="stretch"><Heading level={2}>Projetos investidos</Heading><ListaProjetos itens={por(['Aporte confirmado'])} navegar={navegar} vazio="Nenhum aporte confirmado." /></VStack></Card>
      {por(['Encerrado', 'Revertido']).length > 0 && <Card padding={6}><VStack gap={3} hAlign="stretch"><Heading level={2}>Encerrados e revertidos</Heading><ListaProjetos itens={por(['Encerrado', 'Revertido'])} navegar={navegar} vazio="" /></VStack></Card>}
      {editar && <InvestidorForm inv={i} aoFechar={() => setEditar(false)} aoSalvar={() => { setEditar(false); setAviso('Cadastro atualizado.'); carregar(); }} />}
      {vincular && <VinculoForm investidorId={i.id} aoFechar={() => setVincular(false)} aoSalvar={(x) => navegar(`/investidores/projeto/${x}`)} />}
      {caixa}
    </VStack>
  );
}
