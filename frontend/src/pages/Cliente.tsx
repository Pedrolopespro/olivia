import {useEffect, useState} from 'react';
import {useNavigate, useParams} from 'react-router-dom';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {Badge} from '@astryxdesign/core/Badge';
import {Table} from '@astryxdesign/core/Table';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Spinner} from '@astryxdesign/core/Spinner';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {Avatar, BotaoLimao, Hero} from '../visual';
import {api} from '../api';
import {data, Fato, useConfirmar} from '../comum';
import ClienteForm from './ClienteForm';

const cnpjFmt = (d?: string | null) => (d && d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : d || null);

export default function Cliente() {
  const {id} = useParams();
  const navegar = useNavigate();
  const [c, setC] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [editar, setEditar] = useState(false);
  const [doc, setDoc] = useState<any>(null);
  const [erroDoc, setErroDoc] = useState('');
  const {confirmar, caixa} = useConfirmar();
  const carregar = () => api('GET', `/api/clientes/${id}`).then(setC).catch((e) => setErro(e.message));
  useEffect(() => { carregar(); }, [id]);

  if (erro) return <VStack gap={4}><Heading level={1}>Registro indisponível</Heading><Banner status="error" title={erro} container="card" /><HStack><Button label="Abrir Clientes" href="/clientes" /></HStack></VStack>;
  if (!c) return <VStack padding={8} hAlign="center"><Spinner label="Carregando" /></VStack>;

  const salvarDoc = async () => {
    setErroDoc('');
    try {
      if (doc.id) await api('PUT', `/api/documentos/${doc.id}`, doc); else await api('POST', `/api/clientes/${id}/documentos`, doc);
      setDoc(null); setAviso('Documento salvo.'); carregar();
    } catch (e: any) { setErroDoc(e.message); }
  };

  return (
    <VStack gap={5} hAlign="stretch">
      <HStack><Button label="← Clientes" variant="ghost" onClick={() => navegar('/clientes')} /></HStack>
      <Hero slot="clientes" rotulo={c.arquivado ? 'Cliente · arquivado' : 'Cliente'} titulo={c.nome} compacto
        avatar={<Avatar nome={c.nome} url={c.logo_url} tamanho={72} quadrado />}
        subtitulo={[c.razao_social, cnpjFmt(c.cnpj)].filter(Boolean).join(' · ') || 'Razão social e CNPJ a completar'}
        acoes={<BotaoLimao rotulo="Editar cliente" icone="✎" aoClicar={() => setEditar(true)} />} />
      {aviso && <Banner status="success" title={aviso} container="card" />}
      <Card padding={6}>
        <VStack gap={2} hAlign="stretch">
          <Heading level={2}>Cadastro da empresa</Heading>
          <Fato rotulo="Razão social" valor={c.razao_social} />
          <Fato rotulo="CNPJ" valor={cnpjFmt(c.cnpj)} />
          <Fato rotulo="Contato" valor={[c.contato, c.email, c.telefone].filter(Boolean).join(' · ') || null} />
          <Fato rotulo="Responsável na equipe" valor={c.responsavel} />
          {c.obs && <Fato rotulo="Observações" valor={c.obs} />}
          <HStack gap={2} wrap="wrap" paddingBlock={2}>
            <Button label="Editar cliente" onClick={() => setEditar(true)} />
            <Button label={c.arquivado ? 'Restaurar' : 'Arquivar'} onClick={() => c.arquivado
              ? api('POST', `/api/clientes/${id}/restaurar`).then(() => { setAviso('Cliente restaurado.'); carregar(); })
              : confirmar('Arquivar cliente?', `${c.nome} sai das listas ativas. Editais e histórico ficam guardados.`, 'Arquivar',
                async () => { await api('POST', `/api/clientes/${id}/arquivar`); setAviso('Cliente arquivado.'); carregar(); }, false)} />
            <Button label="Excluir" variant="ghost" onClick={() => confirmar('Excluir cliente?', `${c.nome} sai da operação. Se houver participações ativas, a exclusão é bloqueada.`,
              'Excluir', async () => { await api('DELETE', `/api/clientes/${id}`); navegar('/clientes'); })} />
          </HStack>
        </VStack>
      </Card>
      <Card padding={6}>
        <VStack gap={3} hAlign="stretch">
          <Heading level={2}>Editais da empresa</Heading>
          <HStack gap={2} wrap="wrap">
            <Button label={`Editais (${c.editais_ativos})`} variant="primary" onClick={() => navegar(`/editais?cliente=${c.id}`)} />
            {!c.editais_ativos && <Button label="Ir para Recebidos" onClick={() => navegar('/editais?modo=recebidos')} />}
          </HStack>
        </VStack>
      </Card>
      <Card padding={6}>
        <VStack gap={3} hAlign="stretch">
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
            <Heading level={2}>Documentos reutilizáveis</Heading>
            <Button label="Adicionar documento" variant="primary" onClick={() => { setErroDoc(''); setDoc({nome: '', url: '', referencia: '', validade: ''}); }} />
          </HStack>
          <Text type="supporting">Contrato social, certidões, atestados… Cada exigência de um edital pode apontar para um destes arquivos. Trocar o link cria uma versão nova: o que já foi validado continua apontando para o arquivo conferido.</Text>
          {c.lista_documentos.length ? (
            <Table<any> data={c.lista_documentos} idKey="id" columns={[
              {key: 'nome', header: 'Documento', renderCell: (d: any) => <VStack gap={0}><Text weight="semibold">{d.nome}</Text>{d.referencia && <Text type="supporting">{d.referencia}</Text>}</VStack>},
              {key: 'validade', header: 'Validade', renderCell: (d: any) => <Text type="supporting">{d.validade ? data(d.validade) : '—'}</Text>},
              {key: 'link', header: 'Arquivo', renderCell: (d: any) => d.url ? <Button label="Abrir no Drive ↗" size="sm" variant="ghost" href={d.url} /> : <Text type="supporting">—</Text>},
              {key: 'acoes', header: 'Ações', renderCell: (d: any) => (
                <HStack gap={1}>
                  <Button label="Editar" size="sm" onClick={() => { setErroDoc(''); setDoc({...d, validade: d.validade || '', referencia: d.referencia || ''}); }} />
                  <Button label="Excluir" size="sm" variant="ghost" onClick={() => confirmar('Excluir documento?', d.nome, 'Excluir',
                    async () => { await api('DELETE', `/api/documentos/${d.id}`); carregar(); })} />
                </HStack>)},
            ]} />
          ) : <Text type="supporting">Nenhum documento cadastrado.</Text>}
        </VStack>
      </Card>
      {editar && <ClienteForm cliente={c} aoFechar={() => setEditar(false)} aoSalvar={() => { setEditar(false); setAviso('Cliente atualizado.'); carregar(); }} />}
      <Dialog isOpen={doc !== null} onOpenChange={(a) => { if (!a) setDoc(null); }}>
        <DialogHeader title={doc?.id ? 'Editar documento' : 'Adicionar documento da empresa'} onOpenChange={(a) => { if (!a) setDoc(null); }} />
        {doc && (
          <VStack gap={3} padding={6} hAlign="stretch">
            {erroDoc && <Banner status="error" title={erroDoc} container="card" />}
            <TextInput label="Nome" value={doc.nome} onChange={(v) => setDoc({...doc, nome: v})} isRequired />
            <TextInput label="Link do Drive" type="url" value={doc.url} onChange={(v) => setDoc({...doc, url: v})} isRequired description="https://drive.google.com/…" />
            <TextInput label="Referência (opcional)" value={doc.referencia} onChange={(v) => setDoc({...doc, referencia: v})} description="Ex.: versão de 03/2026, número do atestado" />
            <TextInput label="Validade (opcional, AAAA-MM-DD)" value={doc.validade} onChange={(v) => setDoc({...doc, validade: v})} />
            <HStack gap={2} hAlign="end"><Button label="Cancelar" onClick={() => setDoc(null)} /><Button label="Salvar" variant="primary" onClick={salvarDoc} /></HStack>
          </VStack>
        )}
      </Dialog>
      {caixa}
    </VStack>
  );
}
