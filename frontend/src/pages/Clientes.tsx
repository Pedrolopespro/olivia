import {useEffect, useState} from 'react';
import {useNavigate, useSearchParams} from 'react-router-dom';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {Table} from '@astryxdesign/core/Table';
import {TextInput} from '@astryxdesign/core/TextInput';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Spinner} from '@astryxdesign/core/Spinner';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Avatar, BotaoLimao, Hero} from '../visual';
import {api} from '../api';
import ClienteForm from './ClienteForm';
import {useEstreito} from '../comum';

export default function Clientes() {
  const [qs, setQs] = useSearchParams();
  const navegar = useNavigate();
  const q = qs.get('q') || '';
  const arquivados = qs.get('arquivados') === '1';
  const [busca, setBusca] = useState(q);
  const [dados, setDados] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [novo, setNovo] = useState(false);
  const estreito = useEstreito();

  const carregar = () => api('GET', `/api/clientes?${new URLSearchParams({q, arquivados: String(arquivados)})}`).then(setDados).catch((e) => setErro(e.message));
  useEffect(() => { setDados(null); carregar(); }, [q, arquivados]);
  useEffect(() => {
    const t = setTimeout(() => { if (busca !== q) setQs(busca ? {q: busca, ...(arquivados ? {arquivados: '1'} : {})} : (arquivados ? {arquivados: '1'} : {})); }, 300);
    return () => clearTimeout(t);
  }, [busca]);

  return (
    <VStack gap={5} hAlign="stretch">
      <Hero slot="clientes" rotulo="Clientes" titulo="Empresas que" destaque="a Olivia representa"
        subtitulo="Cadastro, documentos reutilizáveis e editais de cada empresa."
        acoes={<BotaoLimao rotulo="Adicionar cliente" icone="+" aoClicar={() => setNovo(true)} />} />
      <HStack gap={3} vAlign="end" wrap="wrap">
        <div style={{flex: '1 1 260px'}}><TextInput label="Buscar cliente" type="search" value={busca} onChange={setBusca} placeholder="Empresa, contato ou CNPJ" /></div>
        <SegmentedControl label="Ativos ou arquivados" value={arquivados ? 'arq' : 'atv'} onChange={(v) => setQs(v === 'arq' ? {arquivados: '1'} : {})}>
          <SegmentedControlItem value="atv" label="Ativos" /><SegmentedControlItem value="arq" label="Arquivados" />
        </SegmentedControl>
      </HStack>
      {erro ? <Banner status="error" title={erro} container="card" /> : !dados ? <VStack padding={8} hAlign="center"><Spinner label="Carregando" /></VStack>
        : !dados.itens.length ? <EmptyState title={q ? 'Nenhum cliente encontrado' : 'Nenhum cliente nesta lista'} description={q ? 'Ajuste a busca.' : 'Cadastre a primeira empresa.'} />
        : estreito ? (
          <VStack gap={3} hAlign="stretch">
            {dados.itens.map((c: any) => (
              <Card key={c.id} padding={4}>
                <VStack gap={2} hAlign="stretch">
                  <HStack gap={2} vAlign="center"><Avatar nome={c.nome} url={c.logo_url} tamanho={36} quadrado /><Text weight="semibold">{c.nome}</Text></HStack>
                  <Text type="supporting">{[c.contato, c.email].filter(Boolean).join(' · ') || 'Contato a cadastrar'}</Text>
                  <HStack gap={2}><Button label={`Editais (${c.editais_ativos})`} size="sm" onClick={() => navegar(`/editais?cliente=${c.id}`)} />
                    <Button label="Abrir perfil" size="sm" variant="primary" onClick={() => navegar(`/clientes/${c.id}`)} /></HStack>
                </VStack>
              </Card>
            ))}
          </VStack>
        ) : (
          <Card padding={0}>
            <Table<any> data={dados.itens} idKey="id" hasHover columns={[
              {key: 'nome', header: 'Empresa', renderCell: (c: any) => <HStack gap={3} vAlign="center"><Avatar nome={c.nome} url={c.logo_url} tamanho={40} quadrado /><VStack gap={0}><Text weight="semibold">{c.nome}</Text>{c.razao_social && <Text type="supporting">{c.razao_social}</Text>}</VStack></HStack>},
              {key: 'contato', header: 'Contato', renderCell: (c: any) => <Text type="supporting">{[c.contato, c.email].filter(Boolean).join(' · ') || 'A cadastrar'}</Text>},
              {key: 'resp', header: 'Responsável', renderCell: (c: any) => <Text type="supporting">{c.responsavel || '—'}</Text>},
              {key: 'editais', header: 'Editais', renderCell: (c: any) => <Button label={`Editais (${c.editais_ativos})`} size="sm" onClick={() => navegar(`/editais?cliente=${c.id}`)} />},
              {key: 'perfil', header: 'Perfil', renderCell: (c: any) => <Button label="Abrir perfil" size="sm" variant="primary" onClick={() => navegar(`/clientes/${c.id}`)} />},
            ]} />
          </Card>
        )}
      <Text type="supporting">{dados ? `${dados.total} cliente(s)` : ''}</Text>
      {novo && <ClienteForm aoFechar={() => setNovo(false)} aoSalvar={(id) => navegar(`/clientes/${id}`)} />}
    </VStack>
  );
}
