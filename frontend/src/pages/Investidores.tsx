import {useEffect, useState} from 'react';
import {useNavigate, useSearchParams} from 'react-router-dom';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {Spinner} from '@astryxdesign/core/Spinner';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {TextInput} from '@astryxdesign/core/TextInput';
import {TextArea} from '@astryxdesign/core/TextArea';
import {Selector} from '@astryxdesign/core/Selector';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {Avatar, BotaoLimao, CampoImagem, Hero} from '../visual';
import {api} from '../api';
import {BRL} from '../comum';

export function InvestidorForm({inv, aoFechar, aoSalvar}: {inv?: any; aoFechar: () => void; aoSalvar: (id: string) => void}) {
  const [f, setF] = useState<any>({tipo: inv?.tipo || 'Pessoa física', nome: inv?.nome || '', documento: inv?.documento || '', email: inv?.email || '',
    telefone: inv?.telefone || '', obs: inv?.obs || '', foto_url: inv?.foto_url || null});
  const [erro, setErro] = useState('');
  const salvar = async () => {
    setErro('');
    try {
      if (inv) { await api('PUT', `/api/investidores/${inv.id}`, {...f, versao: inv.versao}); aoSalvar(inv.id); }
      else { const r = await api('POST', '/api/investidores', f); aoSalvar(r.id); }
    } catch (e: any) { setErro(e.message); }
  };
  return (
    <Dialog isOpen onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogHeader title={inv ? 'Editar investidor' : 'Cadastrar investidor'} onOpenChange={(a) => { if (!a) aoFechar(); }} />
      <VStack gap={3} padding={6} hAlign="stretch">
        {erro && <Banner status="error" title={erro} container="card" />}
        <Selector label="Tipo" value={f.tipo} onChange={(v) => setF({...f, tipo: v})} options={[{value: 'Pessoa física', label: 'Pessoa física'}, {value: 'Pessoa jurídica', label: 'Pessoa jurídica'}]} />
        <CampoImagem rotulo="Foto ou logo" nome={f.nome || 'Investidor'} valor={f.foto_url} quadrado={f.tipo === 'Pessoa jurídica'} aoMudar={(u) => setF({...f, foto_url: u})} />
        <TextInput label="Nome ou razão social" value={f.nome} onChange={(v) => setF({...f, nome: v})} isRequired />
        <TextInput label={f.tipo === 'Pessoa física' ? 'CPF (opcional)' : 'CNPJ (opcional)'} value={f.documento} onChange={(v) => setF({...f, documento: v})} />
        <TextInput label="E-mail" type="email" value={f.email} onChange={(v) => setF({...f, email: v})} />
        <TextInput label="Telefone" type="tel" value={f.telefone} onChange={(v) => setF({...f, telefone: v})} />
        <TextArea label="Observações" value={f.obs} onChange={(v) => setF({...f, obs: v})} />
        <HStack gap={2} hAlign="end"><Button label="Cancelar" onClick={aoFechar} /><Button label="Salvar" variant="primary" onClick={salvar} /></HStack>
      </VStack>
    </Dialog>
  );
}

export default function Investidores() {
  const [qs, setQs] = useSearchParams();
  const q = qs.get('q') || '';
  const arquivados = qs.get('arquivados') === '1';
  const [busca, setBusca] = useState(q);
  const [d, setD] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [novo, setNovo] = useState(false);
  const navegar = useNavigate();
  useEffect(() => { setD(null); api('GET', `/api/investidores?${new URLSearchParams({q, arquivados: String(arquivados)})}`).then(setD).catch((e) => setErro(e.message)); }, [q, arquivados]);
  useEffect(() => { const t = setTimeout(() => { if (busca !== q) { const p = new URLSearchParams(qs); if (busca) p.set('q', busca); else p.delete('q'); setQs(p); } }, 300); return () => clearTimeout(t); }, [busca]);
  return (
    <VStack gap={5} hAlign="stretch">
      <Hero slot="investidores" rotulo="Investidores" titulo="Carteira de" destaque="investidores"
        subtitulo="Quem aporta em cada participação, quanto foi confirmado e os próximos retornos."
        acoes={<BotaoLimao rotulo="Cadastrar investidor" icone="+" aoClicar={() => setNovo(true)} />} />
      <HStack gap={3} wrap="wrap" vAlign="end">
        <div style={{flex: '1 1 260px'}}><TextInput label="Buscar investidor" type="search" value={busca} onChange={setBusca} placeholder="Nome, tipo ou e-mail" /></div>
        <SegmentedControl label="Ativos ou arquivados" value={arquivados ? 'arq' : 'atv'} onChange={(v) => { const p = new URLSearchParams(qs); if (v === 'arq') p.set('arquivados', '1'); else p.delete('arquivados'); setQs(p); }}>
          <SegmentedControlItem value="atv" label="Ativos" /><SegmentedControlItem value="arq" label="Arquivados" />
        </SegmentedControl>
      </HStack>
      {erro ? <Banner status="error" title={erro} container="card" /> : !d ? <Spinner label="Carregando" /> : !d.itens.length ? (
        <EmptyState title={q ? 'Nenhum investidor encontrado' : 'Nenhum investidor nesta lista'} description={q ? 'Ajuste a busca.' : 'Cadastre o primeiro investidor.'} />
      ) : (
        <VStack gap={3} hAlign="stretch">
          {d.itens.map((i: any) => (
            <Card key={i.id} padding={4}>
              <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                <HStack gap={3} vAlign="center"><Avatar nome={i.nome} url={i.foto_url} tamanho={44} quadrado={i.tipo === 'Pessoa jurídica'} />
                <VStack gap={0}>
                  <Text weight="semibold">{i.nome}</Text>
                  <Text type="supporting">{i.tipo}{i.email ? ` · ${i.email}` : ''}</Text>
                  <Text type="supporting">{i.projetos_investidos} projeto(s) investido(s) · {i.em_avaliacao} em avaliação</Text>
                </VStack></HStack>
                <HStack gap={3} vAlign="center"><VStack gap={0} hAlign="end"><Text weight="bold">{BRL(i.total_confirmado)}</Text><Text type="supporting">total confirmado</Text></VStack>
                  <Button label="Abrir perfil" variant="primary" onClick={() => navegar(`/investidores/${i.id}`)} /></HStack>
              </HStack>
            </Card>
          ))}
        </VStack>
      )}
      {novo && <InvestidorForm aoFechar={() => setNovo(false)} aoSalvar={(id) => navegar(`/investidores/${id}`)} />}
    </VStack>
  );
}
