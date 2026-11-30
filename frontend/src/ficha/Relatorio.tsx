import {useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {Selector} from '@astryxdesign/core/Selector';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {api} from '../api';
import {BRL, data, dataHora, imprimirElemento} from '../comum';

const TIPOS = ['Resumo do edital', 'Relatório de acompanhamento', 'Apresentação da oportunidade'];

/** Relatório para o CLIENTE: só dados do edital e da participação dele. Notas internas, outros clientes,
 * dados financeiros da Olivia e contatos de investidores ficam fora (PRD §8). A prévia é exatamente o que vai para o PDF. */
export default function Relatorio({p, f, aoFechar, investimento}: {p: any; f: any; aoFechar: () => void; investimento?: any}) {
  const tipos = investimento ? ['Apresentação para investidor'] : TIPOS;
  const [tipo, setTipo] = useState(tipos[0]);
  const [docs, setDocs] = useState(false);
  const [erro, setErro] = useState('');
  const [registro, setRegistro] = useState<any>(null);
  const d = f?.dados || {};
  const emRevisao = p.versao_considerada && p.versao_atual > p.versao_considerada;
  const tarefasAbertas = (f?.tarefas || []).filter((t: any) => !t.concluida_em && !t.cancelada_em);
  const linha = (rot: string, v: any) => <tr><th style={{width: 210}}>{rot}</th><td>{v == null || v === '' ? 'A confirmar' : v}</td></tr>;
  const valor = p.sigiloso && !p.valor_referencia_centavos ? 'Sigiloso' : BRL(p.valor_referencia_centavos);

  const gerar = async () => {
    setErro('');
    const janela = window.open('', '_blank');  // aberta no clique: o navegador não bloqueia como pop-up
    janela?.document.write('<p style="font:14px system-ui;margin:40px">Preparando o relatório…</p>');
    try {
      const r = await api('POST', '/api/relatorios', {participacao_id: investimento ? undefined : p.id, investimento_id: investimento?.id, tipo,
        destinatario: investimento ? investimento.investidor : p.cliente, campos: {documentacao: docs}});
      setRegistro(r);
      setTimeout(() => imprimirElemento('olivia-relatorio', `${tipo} · ${p.numero}`, janela), 50);
    } catch (e: any) { janela?.close(); setErro(e.message); }
  };

  return (
    <Dialog isOpen onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogHeader title="Gerar PDF / relatório" subtitle={`${p.numero} · ${investimento ? investimento.investidor : p.cliente}`} onOpenChange={(a) => { if (!a) aoFechar(); }} />
      <VStack gap={3} padding={6} hAlign="stretch">
        {erro && <Banner status="error" title={erro} container="card" />}
        <Selector label="Tipo de documento" value={tipo} options={tipos.map((t) => ({value: t, label: t}))} onChange={setTipo} />
        {!investimento && <CheckboxInput label="Incluir situação da documentação" value={docs} onChange={setDocs} />}
        <Text weight="semibold">Prévia para revisão</Text>
        <Card variant="muted" padding={4}>
          <div id="olivia-relatorio" style={{maxHeight: 380, overflow: 'auto'}}>
            <h1>{tipo}</h1>
            <p>{investimento ? `Para ${investimento.investidor}` : p.cliente} · Edital {p.numero} · {p.orgao}</p>
            {emRevisao && <p><b>Atenção:</b> há uma versão mais nova do edital em revisão; dados podem mudar.</p>}
            <table><tbody>
              {linha('Cliente', p.cliente)}
              {linha('Órgão', p.orgao)}
              {linha('Objeto', p.objeto)}
              {linha('Valor de referência', valor)}
              {linha('Abertura da sessão', dataHora(p.sessao_em))}
              {linha('Critério de julgamento', p.criterio)}
              {linha('Lances', p.disputa)}
              {linha('Entrega ou início', p.entrega)}
            </tbody></table>
            {tipo === 'Relatório de acompanhamento' && (<>
              <h2>Situação</h2>
              <p>{p.situacao}{f?.participacao?.data_disputa ? ` · disputa em ${data(f.participacao.data_disputa)}` : ''}{f?.participacao?.data_resultado ? ` · resultado em ${data(f.participacao.data_resultado)}` : ''}</p>
              <h2>Próximos passos</h2>
              {tarefasAbertas.length ? <table><thead><tr><th>Ação</th><th>Prazo</th></tr></thead><tbody>
                {tarefasAbertas.map((t: any) => <tr key={t.id}><td>{t.nome}</td><td>{dataHora(t.vence_em)}</td></tr>)}</tbody></table>
                : <p>Sem pendências abertas.</p>}
            </>)}
            {(tipo === 'Apresentação da oportunidade' || investimento) && (<>
              <h2>Oportunidade</h2>
              <p>{d.lead || p.objeto}</p>
              {(d.planilha?.itens || []).length > 0 && <p>{d.planilha.itens.length} item(ns) no edital.</p>}
              <h2>Marcos</h2>
              <p>Abertura da sessão: {dataHora(p.sessao_em)}</p>
              <h2>Próximo passo</h2>
              <p>{investimento ? (investimento.material || 'Material em preparação.') : 'Confirmar o escopo e a capacidade de execução antes da sessão.'}</p>
              {investimento && <p>Valor do investimento: {BRL(investimento.valor_centavos)} · {investimento.situacao}</p>}
            </>)}
            {docs && !investimento && (<>
              <h2>Documentação</h2>
              <table><thead><tr><th>Exigência</th><th>Situação</th></tr></thead><tbody>
                {(f?.exigencias || []).map((x: any) => <tr key={x.id}><td>{x.nome}</td><td>{x.situacao}</td></tr>)}</tbody></table>
            </>)}
            <p className="rodape">Preparado pela Olivia em {new Date().toLocaleString('pt-BR', {timeZone: 'America/Sao_Paulo'})} (Brasília) · edital versão {p.versao_atual}
              {registro ? ` · registro ${registro.id.slice(0, 8)}` : ''}. Documento de apoio; confira o edital oficial.</p>
          </div>
        </Card>
        <Text type="supporting">Na impressão do navegador, escolha “Salvar como PDF”. O envio ao destinatário é manual.</Text>
        <HStack gap={2} hAlign="end"><Button label="Voltar" onClick={aoFechar} /><Button label="Salvar como PDF" variant="primary" onClick={gerar} /></HStack>
      </VStack>
    </Dialog>
  );
}
