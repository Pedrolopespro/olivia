import {useEffect, useState} from 'react';
import {useSearchParams} from 'react-router-dom';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Grid} from '@astryxdesign/core/Grid';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Spinner} from '@astryxdesign/core/Spinner';
import {Selector} from '@astryxdesign/core/Selector';
import {TextInput} from '@astryxdesign/core/TextInput';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Collapsible} from '@astryxdesign/core/Collapsible';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {BotaoLimao, Hero} from '../visual';
import {api} from '../api';
import {BRL, data} from '../comum';

const hoje = () => new Date().toLocaleDateString('en-CA', {timeZone: 'America/Sao_Paulo'});
const mesAtual = () => hoje().slice(0, 7);
const nomeMes = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString('pt-BR', {month: 'long', year: 'numeric'});
const somaMes = (m: string, d: number) => { const [a, b] = m.split('-').map(Number); const x = new Date(a, b - 1 + d, 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`; };
const reais = (s: string) => { let t = String(s || '').trim().replace(/[R$\s]/g, ''); if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.'); const n = parseFloat(t); return isFinite(n) ? n : NaN; };
const COR: Record<string, any> = {Pago: 'success', Vencido: 'error', 'A vencer': 'info', Cancelado: 'neutral'};

export default function Financeiro() {
  const [qs, setQs] = useSearchParams();
  const mes = qs.get('mes') || mesAtual();
  const investidor = qs.get('investidor') || '';
  const [filtro, setFiltro] = useState('');
  const [d, setD] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [dlg, setDlg] = useState<any>(null);
  const [erroDlg, setErroDlg] = useState('');
  const [clientes, setClientes] = useState<{value: string; label: string}[]>([]);
  const carregar = () => api('GET', `/api/financeiro?${new URLSearchParams({mes, investidor})}`).then(setD).catch((e) => setErro(e.message));
  useEffect(() => { setD(null); carregar(); }, [mes, investidor]);
  useEffect(() => { api('GET', '/api/clientes').then((r) => setClientes(r.itens.map((c: any) => ({value: c.id, label: c.nome})))).catch(() => null); }, []);
  const mudar = (k: string, v: string) => { const p = new URLSearchParams(qs); if (v) p.set(k, v); else p.delete(k); setQs(p); };
  const meses = Array.from({length: 13}, (_, i) => somaMes(mesAtual(), 1 - i)).map((m) => ({value: m, label: nomeMes(m)}));

  const salvar = async () => {
    setErroDlg('');
    try {
      const v = dlg.v;
      if (dlg.tipo === 'mensalidade') await api('POST', '/api/mensalidades', {cliente_id: v.cliente, competencia: v.competencia, vencimento: v.vencimento, valor: reais(v.valor)});
      if (dlg.tipo === 'pagamento') await api('POST', `/api/mensalidades/${dlg.x.id}/pagamento`, {pago_em: v.pago_em, versao: dlg.x.versao});
      if (dlg.tipo === 'cancelar') await api('POST', `/api/mensalidades/${dlg.x.id}/cancelar`, {motivo: v.motivo});
      if (dlg.tipo === 'movimento') await api('POST', '/api/caixa', {tipo: v.tipo, descricao: v.descricao, categoria: v.categoria, data: v.data, valor: reais(v.valor), confirmar_duplicado: v.confirmar});
      if (dlg.tipo === 'excluir') await api('DELETE', `/api/caixa/${dlg.x.id}`, {motivo: v.motivo});
      setDlg(null); setAviso({mensalidade: 'Mensalidade registrada.', pagamento: 'Recebimento registrado; a entrada aparece no caixa na data efetiva.', cancelar: 'Cobrança cancelada.',
        movimento: 'Movimento registrado.', excluir: 'Lançamento excluído (fica no histórico).'}[dlg.tipo as string] || ''); carregar();
    } catch (e: any) {
      setErroDlg(e.message);
      if (/lançamento igual/.test(e.message)) setDlg({...dlg, duplicado: true});
    }
  };

  if (erro) return <Banner status="error" title={erro} container="card"><Button label="Tentar de novo" onClick={carregar} /></Banner>;
  if (!d) return <VStack padding={8} hAlign="center"><Spinner label="Carregando" /></VStack>;
  const cx = d.caixa, li = d.licitacoes, max = Math.max(cx.entradas, cx.saidas, 1);
  const pctG = li.participadas ? (100 * li.ganhas) / li.participadas : 0, pctP = li.participadas ? (100 * (li.ganhas + li.perdidas)) / li.participadas : 0;
  const cobr = d.mensalidades.itens.filter((x: any) => !filtro || x.situacao === filtro);

  return (
    <VStack gap={5} hAlign="stretch">
      <Hero slot="financeiro" rotulo="Administração" titulo="Financeiro" compacto
        subtitulo="Área interna da Olivia. Valores em reais; o período filtra cada bloco pela regra indicada." />
      <HStack gap={3} wrap="wrap" vAlign="end">
        <div style={{minWidth: 230}}><Selector label="Período" value={mes} options={meses} onChange={(v) => mudar('mes', v === mesAtual() ? '' : v)} /></div>
      </HStack>
      {aviso && <Banner status="success" title={aviso} container="card" />}
      <Grid columns={{minWidth: 330}} gap={4}>
        <Card padding={5}>
          <VStack gap={3} hAlign="stretch">
            <Heading level={2}>Caixa da Olivia</Heading>
            <Text type="supporting">Pela data efetiva do recebimento ou pagamento.</Text>
            <Barra rotulo="Entradas" valor={cx.entradas} max={max} />
            <Barra rotulo="Saídas" valor={cx.saidas} max={max} />
            <Text>Saldo do período: <b>{BRL(cx.saldo)}</b></Text>
            <HStack><Button label="Registrar movimento" variant="primary" onClick={() => { setErroDlg(''); setDlg({tipo: 'movimento', v: {tipo: 'Saída', descricao: '', categoria: 'Operação', data: hoje(), valor: ''}}); }} /></HStack>
            <Collapsible trigger={<Text weight="semibold">Ver lançamentos ({cx.movimentos.length})</Text>} defaultIsOpen={false}>
              <div style={{overflowX: 'auto'}}><table className="olivia-tabela"><thead><tr><th>Data</th><th>Tipo</th><th>Origem</th><th className="n">Valor</th><th /></tr></thead>
                <tbody>{cx.movimentos.map((m: any) => (
                  <tr key={m.id}><td>{data(m.data)}</td><td>{m.tipo}</td><td>{m.origem}<br /><Text type="supporting">{m.categoria}</Text></td><td className="n">{BRL(m.valor_centavos)}</td>
                    <td>{!m.mensalidade && <Button label="Excluir" size="sm" variant="ghost" onClick={() => { setErroDlg(''); setDlg({tipo: 'excluir', x: m, v: {motivo: ''}}); }} />}</td></tr>))}</tbody></table></div>
            </Collapsible>
          </VStack>
        </Card>
        <Card padding={5}>
          <VStack gap={3} hAlign="stretch">
            <Heading level={2}>Resultado das licitações</Heading>
            <Text type="supporting">Pela data da disputa no período; o resultado é o atual.</Text>
            <HStack gap={4} vAlign="center">
              <div aria-hidden="true" style={{width: 110, height: 110, borderRadius: '50%', flexShrink: 0,
                background: li.participadas ? `conic-gradient(#16a34a 0 ${pctG}%, #dc2626 ${pctG}% ${pctP}%, #d4d4d8 ${pctP}% 100%)` : '#e4e4e7'}} />
              <VStack gap={1}>
                <Text weight="bold">{li.participadas} participação(ões)</Text>
                <Text><span style={{color: '#16a34a'}}>■</span> {li.ganhas} ganhas</Text>
                <Text><span style={{color: '#dc2626'}}>■</span> {li.perdidas} perdidas</Text>
                <Text><span style={{color: '#a1a1aa'}}>■</span> {li.aguardando} aguardando resultado</Text>
              </VStack>
            </HStack>
          </VStack>
        </Card>
      </Grid>

      <Card padding={5}>
        <VStack gap={3} hAlign="stretch">
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
            <Heading level={2}>Mensalidades dos clientes · competência {nomeMes(d.mes)}</Heading>
            <Button label="Registrar mensalidade" variant="primary" onClick={() => { setErroDlg(''); setDlg({tipo: 'mensalidade', v: {cliente: '', competencia: d.mes, vencimento: '', valor: ''}}); }} />
          </HStack>
          <SegmentedControl label="Filtrar cobranças" value={filtro || 'todas'} onChange={(v) => setFiltro(v === 'todas' ? '' : v)}>
            <SegmentedControlItem value="todas" label={`Todas (${d.mensalidades.itens.length})`} />
            <SegmentedControlItem value="Pago" label={`Pagas (${d.mensalidades.contagem.Pago})`} />
            <SegmentedControlItem value="Vencido" label={`Inadimplentes (${d.mensalidades.contagem.Vencido})`} />
            <SegmentedControlItem value="A vencer" label={`A vencer (${d.mensalidades.contagem['A vencer']})`} />
            <SegmentedControlItem value="Cancelado" label={`Canceladas (${d.mensalidades.contagem.Cancelado})`} />
          </SegmentedControl>
          {cobr.length === 0 ? <Text type="supporting">Nenhuma cobrança nesta seleção.</Text> : (
            <div style={{overflowX: 'auto'}}><table className="olivia-tabela"><thead><tr><th>Empresa</th><th className="n">Valor</th><th>Vencimento</th><th>Situação</th><th>Ações</th></tr></thead>
              <tbody>{cobr.map((x: any) => (
                <tr key={x.id}><td>{x.cliente}</td><td className="n">{BRL(x.valor_centavos)}</td><td>{data(x.vencimento)}</td>
                  <td><Badge variant={COR[x.situacao]} label={x.situacao} />{x.pago_em && <Text type="supporting"> recebido em {data(x.pago_em)}</Text>}</td>
                  <td><HStack gap={1} wrap="wrap">
                    {x.situacao !== 'Cancelado' && <Button label={x.pago_em ? 'Corrigir recebimento' : 'Registrar pagamento'} size="sm"
                      onClick={() => { setErroDlg(''); setDlg({tipo: 'pagamento', x, v: {pago_em: x.pago_em || hoje()}}); }} />}
                    {!x.pago_em && x.situacao !== 'Cancelado' && <Button label="Cancelar cobrança" size="sm" variant="ghost" onClick={() => { setErroDlg(''); setDlg({tipo: 'cancelar', x, v: {motivo: ''}}); }} />}
                  </HStack></td></tr>))}</tbody></table></div>
          )}
        </VStack>
      </Card>

      <Card padding={5}>
        <VStack gap={2} hAlign="stretch">
          <Heading level={2}>Inadimplência</Heading>
          <Text type="supporting">Cobranças vencidas e em aberto até o fim do período (todas as competências). Canceladas ficam fora.</Text>
          <Text><b>{d.inadimplencia.cobrancas}</b> cobrança(s) vencida(s) · <b>{BRL(d.inadimplencia.valor_centavos)}</b> em aberto · <b>{d.inadimplencia.clientes}</b> empresa(s) distinta(s)</Text>
          {d.inadimplencia.itens.map((x: any, i: number) => <Text key={i} type="supporting">{x.cliente} · competência {x.competencia} · venceu {data(x.vencimento)} · {BRL(x.valor_centavos)}</Text>)}
        </VStack>
      </Card>

      <Card padding={5}>
        <VStack gap={3} hAlign="stretch">
          <Heading level={2}>Aportes nas empresas clientes</Heading>
          <Text type="supporting">Pela data efetiva do aporte; reversões pela data da reversão. Aportes de terceiros ficam fora do caixa da Olivia.</Text>
          <div style={{maxWidth: 300}}><Selector label="Investidor" value={investidor} hasClear placeholder="Todos os investidores"
            options={d.investidores.map((i: any) => ({value: i.id, label: i.nome}))} onChange={(v) => mudar('investidor', v || '')} /></div>
          <Text>Confirmado no período: <b>{BRL(d.aportes.confirmado)}</b>{d.aportes.revertido ? <> · revertido: <b>{BRL(d.aportes.revertido)}</b></> : null} · líquido: <b>{BRL(d.aportes.liquido)}</b></Text>
          {d.aportes.linhas.length === 0 ? <Text type="supporting">Nenhum aporte no período.</Text> : (
            <div style={{overflowX: 'auto'}}><table className="olivia-tabela"><thead><tr><th>Data</th><th>Investidor</th><th>Empresa e edital</th><th>Tipo</th><th className="n">Valor</th></tr></thead>
              <tbody>{d.aportes.linhas.map((x: any, i: number) => <tr key={i}><td>{data(x.data)}</td><td>{x.investidor}</td><td>{x.rotulo}</td>
                <td>{x.tipo}{x.motivo ? ` · ${x.motivo}` : ''}</td><td className="n">{BRL(x.valor_centavos)}</td></tr>)}</tbody></table></div>
          )}
        </VStack>
      </Card>

      <Dialog isOpen={dlg !== null} onOpenChange={(a) => { if (!a) setDlg(null); }}>
        <DialogHeader title={dlg ? {mensalidade: 'Registrar mensalidade', pagamento: dlg.x?.pago_em ? 'Corrigir recebimento' : 'Registrar pagamento', cancelar: 'Cancelar cobrança',
          movimento: 'Registrar movimento de caixa', excluir: 'Excluir lançamento'}[dlg.tipo as string] : ''}
          subtitle={dlg?.x ? `${dlg.x.cliente || dlg.x.origem} · ${BRL(dlg.x.valor_centavos)}` : undefined} onOpenChange={(a) => { if (!a) setDlg(null); }} />
        {dlg && (
          <VStack gap={3} padding={6} hAlign="stretch">
            {erroDlg && <Banner status={dlg.duplicado ? 'warning' : 'error'} title={erroDlg} container="card" />}
            {dlg.tipo === 'mensalidade' && (<>
              <Selector label="Empresa" value={dlg.v.cliente} hasSearch placeholder="Selecionar empresa" options={clientes} onChange={(v) => setDlg({...dlg, v: {...dlg.v, cliente: v}})} />
              <TextInput label="Competência (AAAA-MM)" value={dlg.v.competencia} onChange={(v) => setDlg({...dlg, v: {...dlg.v, competencia: v}})} />
              <TextInput label="Vencimento (AAAA-MM-DD)" value={dlg.v.vencimento} onChange={(v) => setDlg({...dlg, v: {...dlg.v, vencimento: v}})} />
              <TextInput label="Valor (R$)" value={dlg.v.valor} onChange={(v) => setDlg({...dlg, v: {...dlg.v, valor: v}})} placeholder="1.200,00" />
            </>)}
            {dlg.tipo === 'pagamento' && (<>
              <TextInput label="Data efetiva do recebimento (AAAA-MM-DD)" value={dlg.v.pago_em} onChange={(v) => setDlg({...dlg, v: {pago_em: v}})} />
              <Text type="supporting">A cobrança continua na competência {dlg.x.competencia}; a entrada no caixa entra na data efetiva, uma única vez. Quitação integral.</Text>
            </>)}
            {(dlg.tipo === 'cancelar' || dlg.tipo === 'excluir') && <TextInput label="Motivo" value={dlg.v.motivo} onChange={(v) => setDlg({...dlg, v: {motivo: v}})} />}
            {dlg.tipo === 'movimento' && (<>
              <Selector label="Tipo" value={dlg.v.tipo} options={[{value: 'Entrada', label: 'Entrada'}, {value: 'Saída', label: 'Saída'}]} onChange={(v) => setDlg({...dlg, v: {...dlg.v, tipo: v}})} />
              <TextInput label="Descrição" value={dlg.v.descricao} onChange={(v) => setDlg({...dlg, v: {...dlg.v, descricao: v}})} />
              <Selector label="Categoria" value={dlg.v.categoria} options={d.categorias.filter((c: string) => c !== 'Mensalidade').map((c: string) => ({value: c, label: c}))}
                onChange={(v) => setDlg({...dlg, v: {...dlg.v, categoria: v}})} />
              <TextInput label="Data efetiva (AAAA-MM-DD)" value={dlg.v.data} onChange={(v) => setDlg({...dlg, v: {...dlg.v, data: v}})} />
              <TextInput label="Valor (R$)" value={dlg.v.valor} onChange={(v) => setDlg({...dlg, v: {...dlg.v, valor: v}})} />
            </>)}
            <HStack gap={2} hAlign="end">
              <Button label="Cancelar" onClick={() => setDlg(null)} />
              {dlg.duplicado && <Button label="É outro lançamento: registrar" onClick={() => { dlg.v.confirmar = true; salvar(); }} />}
              <Button label={dlg.tipo === 'cancelar' ? 'Cancelar cobrança' : dlg.tipo === 'excluir' ? 'Excluir' : 'Salvar'} variant={['cancelar', 'excluir'].includes(dlg.tipo) ? 'destructive' : 'primary'} onClick={salvar} />
            </HStack>
          </VStack>
        )}
      </Dialog>
    </VStack>
  );
}

const Barra = ({rotulo, valor, max}: {rotulo: string; valor: number; max: number}) => (
  <div className="olivia-barra" title={`${rotulo}: ${BRL(valor)}`}>
    <span className="r">{rotulo}</span><span className="t"><i style={{width: `${(100 * valor) / max}%`}} /></span><span className="v">{BRL(valor)}</span>
  </div>
);
