/** Configurações → Google Docs: liga a Olivia ao Apps Script da conta Google que guarda os documentos para o órgão. */
import {useEffect, useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {Badge} from '@astryxdesign/core/Badge';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {api} from '../api';

export default function GoogleDocsConfig() {
  const [g, setG] = useState<any>(null);
  const [url, setUrl] = useState('');
  const [emails, setEmails] = useState('');
  const [msg, setMsg] = useState<{t: 'success' | 'error'; m: string} | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [script, setScript] = useState<string | null>(null);
  const carregar = () => api('GET', '/api/config/google').then((r) => { setG(r); setEmails(r.compartilhar_com || ''); }).catch(() => null);
  useEffect(() => { carregar(); }, []);
  const verScript = async () => {
    const r = await fetch('/api/config/google/script', {credentials: 'same-origin'});
    setScript(await r.text());
  };
  const salvar = async () => {
    setMsg(null); setOcupado(true);
    try {
      const r = await api('PUT', '/api/config/google', {script_url: url.trim(), compartilhar_com: emails});
      setMsg({t: 'success', m: r.configurado ? `Conectado${r.conta ? ` à conta ${r.conta}` : ''}. Os próximos documentos já vão para o Google Docs.` : 'Salvo.'});
      setUrl(''); carregar();
    } catch (e: any) { setMsg({t: 'error', m: e.message}); } finally { setOcupado(false); }
  };
  if (!g) return null;
  return (
    <Card padding={6}>
      <VStack gap={3} hAlign="stretch">
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Heading level={2}>Google Docs</Heading>
          <Badge variant={g.configurado ? 'success' : 'neutral'} label={g.configurado ? `Conectado${g.conta ? ` · ${g.conta}` : ''}` : 'Não conectado'} />
        </HStack>
        <Text type="supporting">Os pedidos de esclarecimento e as impugnações são criados no Google Docs, na pasta “Olivia · Documentos”, compartilhada com edição para os e-mails abaixo.</Text>
        {msg && <Banner status={msg.t} title={msg.m} container="card" />}
        {!g.configurado && (
          <ol className="olivia-passos">
            <li>Clique em <b>Ver o script</b> e copie o texto.</li>
            <li>Abra <a href="https://script.google.com" target="_blank" rel="noopener">script.google.com</a> com a conta Google que vai guardar os documentos → <b>Novo projeto</b> → cole e salve.</li>
            <li><b>Implantar → Nova implantação → App da Web</b>. Executar como: <b>Eu</b>. Quem pode acessar: <b>Qualquer pessoa</b>. Autorize o acesso.</li>
            <li>Copie o endereço que termina em <b>/exec</b>, cole abaixo e salve. A Olivia testa a conexão na hora.</li>
          </ol>
        )}
        <TextInput label={g.configurado ? 'Trocar o endereço do Apps Script (opcional)' : 'Endereço do Apps Script (termina em /exec)'} value={url} onChange={setUrl}
          placeholder="https://script.google.com/macros/s/…/exec" />
        <TextInput label="Compartilhar com edição (e-mails separados por vírgula)" value={emails} onChange={setEmails} />
        <HStack gap={2} wrap="wrap">
          <Button label={ocupado ? 'Testando…' : 'Salvar e testar'} variant="primary" isDisabled={ocupado} onClick={salvar} />
          <Button label="Ver o script" onClick={verScript} />
        </HStack>
      </VStack>
      <Dialog isOpen={script !== null} onOpenChange={(a) => { if (!a) setScript(null); }}>
        <DialogHeader title="Script para colar no Apps Script" onOpenChange={(a) => { if (!a) setScript(null); }} />
        <VStack gap={3} padding={6} hAlign="stretch">
          <pre className="olivia-codigo">{script}</pre>
          <HStack gap={2} hAlign="end">
            <Button label="Copiar" variant="primary" onClick={() => navigator.clipboard?.writeText(script || '')} />
            <Button label="Fechar" onClick={() => setScript(null)} />
          </HStack>
        </VStack>
      </Dialog>
    </Card>
  );
}
