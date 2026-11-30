import {useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {Badge} from '@astryxdesign/core/Badge';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Selector} from '@astryxdesign/core/Selector';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {api} from '../api';
import {BRL, data, Situacao} from '../comum';
import {Secao} from './Blocos';
import Calculadora from './Calculadora';

const POS = ['Disputado', 'Ganho', 'Perdido'];
const hoje = () => new Date().toLocaleDateString('en-CA', {timeZone: 'America/Sao_Paulo'});

/** Formulário de mudança de situação: o mesmo usado na Análise e no Kanban (E3). */
export function MudarSituacao({pid, p, situacoes, aoFechar, aoSalvar, origem = 'analise'}: any) {
  const [f, setF] = useState({situacao: p.situacao, data_disputa: p.data_disputa || '', data_resultado: p.data_resultado || '', motivo: ''});
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const pede = {
    disputa: POS.includes(f.situacao), resultado: ['Ganho', 'Perdido'].includes(f.situacao),
    motivo: f.situacao === 'Não vai disputar' || ['Ganho', 'Perdido'].includes(f.situacao) || (POS.includes(p.situacao) && f.situacao !== p.situacao),
  };
  return (
    <Dialog isOpen onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogHeader title="Mudar situação da participação" subtitle={`${p.numero} · ${p.cliente}`} onOpenChange={(a) => { if (!a) aoFechar(); }} />
      <VStack gap={3} padding={6} hAlign="stretch">
        {erro && <Banner status="error" title={erro} container="card" />}
        <Selector label="Situação" value={f.situacao} options={situacoes.map((s: string) => ({value: s, label: s}))} onChange={(v) => setF({...f, situacao: v})} />
        {pede.disputa && <TextInput label="Data da disputa (AAAA-MM-DD)" value={f.data_disputa} onChange={(v) => setF({...f, data_disputa: v})} placeholder={hoje()} />}
        {pede.resultado && <TextInput label="Data do resultado (AAAA-MM-DD)" value={f.data_resultado} onChange={(v) => setF({...f, data_resultado: v})} placeholder={hoje()} />}
        <TextArea label={pede.resultado ? 'Referência do resultado (ata, publicação…)' : 'Motivo ou referência'} value={f.motivo}
          onChange={(v) => setF({...f, motivo: v})} isRequired={pede.motivo}
          description={POS.includes(p.situacao) && f.situacao !== p.situacao ? 'Correção depois da disputa ou do resultado: o motivo fica no histórico.' : undefined} />
        <HStack gap={2} hAlign="end">
          <Button label="Cancelar" onClick={aoFechar} />
          <Button label="Salvar situação" variant="primary" isLoading={ocupado} onClick={async () => {
            setErro(''); setOcupado(true);
            try { await api('PUT', `/api/participacoes/${pid}/situacao`, {...f, versao: p.versao, origem}); aoSalvar(); }
            catch (e: any) { setErro(e.message); } finally { setOcupado(false); }
          }} />
        </HStack>
      </VStack>
    </Dialog>
  );
}

export default function Analise({pid, f, recarregar, irPara}: {pid: string; f: any; recarregar: () => void; irPara: (aba: string, alvo?: string) => void}) {
  const p = f.participacao;
  const d = f.dados || {};
  const jul = d.julgamento || {};
  const [mudar, setMudar] = useState(false);
  const [texto, setTexto] = useState(p.analise || '');
  const [msg, setMsg] = useState<{t: 'success' | 'error'; m: string} | null>(null);
  const salvarAnalise = async (considerar = false) => {
    setMsg(null);
    try { await api('PUT', `/api/participacoes/${pid}/analise`, {analise: texto, versao: p.versao, considerar_versao_atual: considerar}); setMsg({t: 'success', m: considerar ? 'A análise agora considera a versão atual do edital.' : 'Análise salva.'}); recarregar(); }
    catch (e: any) { setMsg({t: 'error', m: e.message}); }
  };
  const itens: any[] = d.planilha?.itens || [];
  const ordem: Record<string, number> = {alta: 0, media: 1, baixa: 2};
  const riscos = [...(jul.riscos || [])].sort((a: any, b: any) => (ordem[a.gravidade] ?? 3) - (ordem[b.gravidade] ?? 3));
  const semDados = !d.secoes && !jul.veredito;

  return (
    <VStack gap={5} hAlign="stretch">
      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
        <Text type="supporting">A análise completa também sai em PDF, em formato de ebook: capa, sumário, etapas, gráficos e fontes.</Text>
        <Button label="Baixar análise completa (PDF)" variant="primary" onClick={() => window.open(`/api/participacoes/${pid}/analise.pdf`, '_blank', 'noopener')} />
      </HStack>
      {f.nova_versao && (
        <Banner status="warning" container="card" title={`Republicação disponível: versão ${f.nova_versao.numero}`}
          description={(f.nova_versao.mudancas || []).map((m: any) => `${m.campo} mudou`).join(' · ') || 'Revise as condições e as exigências atingidas.'}>
          <Button label="Revisei: considerar a versão atual" onClick={() => salvarAnalise(true)} />
        </Banner>
      )}
      <Card padding={6}>
        <VStack gap={3} hAlign="stretch">
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
            <Heading level={2}>Análise da participação</Heading>
            <HStack gap={2} vAlign="center"><Situacao s={p.situacao} arquivado={p.arquivado} /><Button label="Mudar situação" variant="primary" onClick={() => setMudar(true)} /></HStack>
          </HStack>
          <Text type="supporting">Versão considerada: {p.versao_considerada ?? '—'} · versão atual do edital: {p.versao_atual}
            {p.data_disputa ? ` · disputa em ${data(p.data_disputa)}` : ''}{p.data_resultado ? ` · resultado em ${data(p.data_resultado)}` : ''}</Text>
          {msg && <Banner status={msg.t} title={msg.m} container="card" />}
          <TextArea label="Avaliação da empresa: capacidade de entrega, documentação, pontos de atenção e decisão" value={texto} onChange={setTexto} />
          <HStack gap={2} wrap="wrap">
            <Button label="Salvar análise" onClick={() => salvarAnalise(false)} />
            <Button label="Ver achados e preparar pedido" onClick={() => irPara('orgao')} />
          </HStack>
        </VStack>
      </Card>

      {semDados && <Banner status="info" container="card" title="Este edital veio do sistema anterior sem a análise estruturada."
        description="Use o botão “Ver análise no sistema anterior” no topo da ficha. Os próximos editais chegam com tudo preenchido." />}

      {jul.veredito && (
        <Card padding={6}>
          <VStack gap={3} hAlign="stretch">
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Heading level={3}>Leitura do robô</Heading>
              <Badge variant={jul.veredito.nivel === 'participar' ? 'success' : jul.veredito.nivel === 'nao_participar' ? 'error' : 'warning'}
                label={{participar: 'Participar', participar_com_cuidado: 'Com cuidado', nao_participar: 'Não participar'}[jul.veredito.nivel as string] || jul.veredito.nivel} />
              <Text type="supporting">risco {jul.veredito.risco}</Text>
            </HStack>
            <Text>{jul.veredito.txt}</Text>
            {(jul.cuidados || []).map((c: any, i: number) => <Text key={i}><b>{c.t}</b> · {c.d}</Text>)}
            <Text type="supporting">É uma sugestão automática. A decisão é da equipe.</Text>
          </VStack>
        </Card>
      )}

      {(d.secoes || []).map((s: any) => <Secao key={s.id} s={s} />)}

      {itens.length > 0 && (
        <Card padding={6}>
          <VStack gap={3} hAlign="stretch">
            <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
              <Heading level={3}>Itens e preços estimados</Heading>
              {f.tem_planilha && <Button label="Baixar planilha (Excel)" onClick={() => window.open(`/api/participacoes/${pid}/planilha.xlsx`, '_blank', 'noopener')} />}
            </HStack>
            <div style={{overflowX: 'auto'}}>
              <table className="olivia-tabela">
                <thead><tr><th>Item</th><th>Descrição</th><th>Un.</th><th className="n">Qtd</th><th className="n">Preço unit.</th><th className="n">Total</th></tr></thead>
                <tbody>{itens.map((i, k) => (
                  <tr key={k}><td>{i.lote ? `${i.lote}/` : ''}{i.item}</td><td>{i.descricao}</td><td>{i.unidade || ''}</td>
                    <td className="n">{i.quantidade ?? ''}</td><td className="n">{typeof i.preco_unitario === 'number' ? BRL(Math.round(i.preco_unitario * 100)) : '—'}</td>
                    <td className="n">{typeof i.preco_total === 'number' ? BRL(Math.round(i.preco_total * 100)) : '—'}</td></tr>))}</tbody>
              </table>
            </div>
          </VStack>
        </Card>
      )}

      {riscos.length > 0 && (
        <Card padding={6}>
          <VStack gap={3} hAlign="stretch">
            <Heading level={3}>Pontos de atenção</Heading>
            {riscos.map((r: any, i: number) => (
              <VStack key={i} gap={0}>
                <HStack gap={2} vAlign="start"><span style={{flexShrink: 0}}><Badge variant={r.gravidade === 'alta' ? 'error' : r.gravidade === 'media' ? 'warning' : 'neutral'}
                  label={({alta: 'Alta', media: 'Média', baixa: 'Baixa'} as any)[r.gravidade] || r.gravidade} /></span><Text>{r.risco}</Text></HStack>
                {r.fonte && <Text type="supporting">{r.fonte}</Text>}
              </VStack>
            ))}
          </VStack>
        </Card>
      )}

      {(jul.conflitos || []).length > 0 && (
        <Banner status="warning" container="card" title={`${jul.conflitos.length} conflito(s) entre documentos viraram achados para triagem`}
          description="Valide ou descarte cada um e monte o pedido de esclarecimento ou a impugnação.">
          <Button label="Abrir pedidos e envios ao órgão" onClick={() => irPara('orgao')} />
        </Banner>
      )}

      {(d.lance || d.valores) && <Calculadora pid={pid} dados={d} inicial={p.calculo} />}

      {f.exigencias.length > 0 && (
        <Card padding={6}>
          <VStack gap={2} hAlign="stretch">
            <Heading level={3}>Exigências identificadas</Heading>
            {f.exigencias.map((x: any) => (
              <HStack key={x.id} gap={2} vAlign="center" hAlign="between" wrap="wrap">
                <VStack gap={0}><Text>{x.nome}</Text><Text type="supporting">{x.referencia}</Text></VStack>
                <HStack gap={2} vAlign="center"><Badge variant={x.situacao === 'Validado' ? 'success' : x.situacao === 'Faltando' ? 'neutral' : 'warning'} label={x.situacao} />
                  <Button label="Ver no checklist" size="sm" variant="ghost" onClick={() => irPara('docs', x.id)} /></HStack>
              </HStack>
            ))}
          </VStack>
        </Card>
      )}

      {jul.parecer && (
        <Card padding={6}>
          <VStack gap={2} hAlign="stretch">
            <Heading level={3}>Parecer do robô</Heading>
            {String(jul.parecer).split(/\n+/).filter(Boolean).map((t: string, i: number) => <Text key={i}>{t}</Text>)}
          </VStack>
        </Card>
      )}
      {(jul.nao_encontrado || []).length > 0 && (
        <Card padding={6}><VStack gap={2}><Heading level={3}>O que não está nos documentos</Heading>{jul.nao_encontrado.map((x: string, i: number) => <Text key={i}>• {x}</Text>)}</VStack></Card>
      )}
      {mudar && <MudarSituacao pid={pid} p={p} situacoes={f.situacoes} aoFechar={() => setMudar(false)} aoSalvar={() => { setMudar(false); recarregar(); }} />}
    </VStack>
  );
}
