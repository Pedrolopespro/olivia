import {useEffect, useMemo, useRef, useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Selector} from '@astryxdesign/core/Selector';
import {Slider} from '@astryxdesign/core/Slider';
import {Grid} from '@astryxdesign/core/Grid';
import {api} from '../api';

const brl = (v: number) => (isFinite(v) ? v.toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'}) : '—');
const pct = (v: number) => (isFinite(v) ? `${v.toLocaleString('pt-BR', {maximumFractionDigits: 2})}%` : '—');
const num = (s: any) => {
  if (s == null) return NaN;
  let t = String(s).trim().replace(/[R$\s%]/g, '');
  if (!t) return NaN;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  return parseFloat(t);
};
const fmt = (v: number) => (isFinite(v) ? v.toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2}) : '');

type Base = {rotulo: string; teto: number | null; qtd: number; fonte: string};

/** Calculadora de lance: lance em R$, em % da referência ou em desconto (os três ligados), piso pela margem, inexequibilidade e escada.
 * Os valores ficam salvos na participação (os dois sócios veem os mesmos números). */
export default function Calculadora({pid, dados, inicial}: {pid: string; dados: any; inicial: any}) {
  const lance = dados?.lance || {};
  const itens: any[] = dados?.planilha?.itens || [];
  const ref = dados?.valores?.referencia ?? dados?.valores?.soma_itens ?? null;
  const tipo = dados?.tipo;
  const eng = tipo === 'servico' && /engenhari|obra|reforma|constru/i.test(JSON.stringify(dados?.identificacao || {}));
  const bases: Base[] = useMemo(() => {
    const b: Base[] = [];
    if (ref) b.push({rotulo: 'Valor global (total)', teto: Number(ref), qtd: 1, fonte: 'valor de referência do edital'});
    for (const i of itens) {
      if (typeof i.preco_unitario === 'number') {
        b.push({rotulo: `Item ${i.item}${i.lote ? ` (lote ${i.lote})` : ''} · ${String(i.descricao || '').slice(0, 50)}`, teto: i.preco_unitario,
          qtd: i.quantidade || 1, fonte: `preço unitário estimado · qtd ${i.quantidade ?? 1}`});
      }
    }
    if (lance.disputa && lance.disputa !== 'global' && b.length > 1) b.push(b.shift()!);
    return b.length ? b : [{rotulo: 'Valor (informe a referência)', teto: null, qtd: 1, fonte: 'orçamento sigiloso ou sem preço'}];
  }, [dados]);

  const [f, setF] = useState<any>(() => {
    const i = inicial || {};
    const b = bases[i.base ?? 0] || bases[0];
    return {
      base: String(i.base ?? 0), teto: i.teto ?? fmt(b.teto ?? NaN), qtd: i.qtd ?? String(b.qtd), custo: i.custo ?? '', imp: i.imp ?? '', desp: i.desp ?? '',
      marg: i.marg ?? '', inex: i.inex ?? String(lance.inexequibilidade_pct ?? (eng ? 75 : 50)), lance: i.lance ?? '',
      passo: i.passo ?? (lance.intervalo_minimo?.valor != null ? String(lance.intervalo_minimo.valor).replace('.', ',') : '0,5'),
      passoTipo: i.passoTipo ?? (lance.intervalo_minimo?.tipo === 'brl' ? 'brl' : 'pct'), ini: i.ini ?? '',
    };
  });
  const [salvo, setSalvo] = useState('');
  const t = useRef<any>(null);
  useEffect(() => {
    clearTimeout(t.current);
    t.current = setTimeout(() => api('PUT', `/api/participacoes/${pid}/calculo`, f).then(() => setSalvo('Salvo para a equipe')).catch(() => setSalvo('Não foi possível salvar agora')), 800);
    return () => clearTimeout(t.current);
  }, [f]);

  const v = {teto: num(f.teto), qtd: num(f.qtd) || 1, custo: num(f.custo), imp: (num(f.imp) || 0) / 100, desp: (num(f.desp) || 0) / 100,
    marg: (num(f.marg) || 0) / 100, inex: (num(f.inex) || 0) / 100};
  const L = isFinite(num(f.lance)) ? num(f.lance) : v.teto;
  const den = 1 - v.imp - v.desp - v.marg;
  const piso = isFinite(v.custo) && den > 0 ? v.custo / den : NaN;
  const margem = isFinite(v.custo) && L ? (L * (1 - v.imp - v.desp) - v.custo) / L : NaN;
  const lucro = isFinite(v.custo) ? (L * (1 - v.imp - v.desp) - v.custo) * v.qtd : NaN;
  const pctRef = (100 * L) / v.teto;
  const setLance = (x: number) => setF({...f, lance: fmt(x)});

  let alerta: {s: 'success' | 'warning' | 'error' | 'info'; m: string};
  if (!isFinite(v.custo)) alerta = {s: 'info', m: 'Preencha seu custo para ver se o lance compensa.'};
  else if (isFinite(piso) && piso > v.teto) alerta = {s: 'error', m: `Seu custo com a margem pedida fica ACIMA do valor de referência (${brl(piso)} > ${brl(v.teto)}). Reveja fornecedor ou margem.`};
  else if (L < v.teto * v.inex) alerta = {s: 'error', m: `Abaixo de ${pct(v.inex * 100)} da referência: risco de desclassificação por inexequibilidade. Prepare planilha e notas que provem o preço (${lance.inexequibilidade_fonte || (eng ? 'Lei 14.133, art. 59 §4º' : 'IN SEGES 73/2022, art. 34')}).`};
  else if (isFinite(piso) && L < piso - 0.005) alerta = {s: 'warning', m: `Abaixo do seu piso: a margem cai para ${pct(100 * margem)} (você pediu ${pct(v.marg * 100)}).`};
  else if (L > v.teto + 0.005) alerta = {s: 'error', m: 'Acima do valor de referência: a proposta tende a ser desclassificada.'};
  else alerta = {s: 'success', m: `Lance viável: margem de ${pct(100 * margem)}. Dá para descer até ${brl(piso)} por unidade mantendo a margem mínima.`};

  const escada = useMemo(() => {
    const out: {n: number; p: number; m: number; abaixo: boolean; inex: boolean}[] = [];
    let p = isFinite(num(f.ini)) ? num(f.ini) : L;
    const passo = num(f.passo);
    if (!isFinite(p) || !isFinite(passo) || passo <= 0) return out;
    for (let n = 1; n <= 40 && p > 0; n++) {
      const m = isFinite(v.custo) ? (p * (1 - v.imp - v.desp) - v.custo) / p : NaN;
      const abaixo = isFinite(piso) && p < piso - 0.005;
      out.push({n, p, m, abaixo, inex: !!v.inex && p < v.teto * v.inex});
      if (abaixo) break;
      p = Math.round((f.passoTipo === 'pct' ? p * (1 - passo / 100) : p - passo) * 100) / 100;
    }
    return out;
  }, [f]);

  return (
    <Card padding={6}>
      <VStack gap={4} hAlign="stretch">
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
          <Heading level={3}>Calculadora de lance</Heading>
          <Text type="supporting">{salvo}</Text>
        </HStack>
        {lance.obs && <Text type="supporting">{lance.obs}</Text>}
        <Grid columns={{minWidth: 300}} gap={5}>
          <VStack gap={3} hAlign="stretch">
            <Selector label="Disputar" value={f.base} options={bases.map((b, i) => ({value: String(i), label: b.rotulo}))}
              onChange={(x) => { const b = bases[Number(x)]; setF({...f, base: x, teto: fmt(b.teto ?? NaN), qtd: String(b.qtd), lance: '', ini: ''}); }} />
            <HStack gap={2}>
              <TextInput label="Valor de referência (R$)" value={f.teto} onChange={(x) => setF({...f, teto: x})} description={bases[Number(f.base)]?.fonte} />
              <TextInput label="Quantidade" value={f.qtd} onChange={(x) => setF({...f, qtd: x})} />
            </HStack>
            <TextInput label="Seu custo por unidade (R$)" value={f.custo} onChange={(x) => setF({...f, custo: x})} placeholder="ex.: 5.800,00"
              description={tipo === 'servico' ? 'Custo mensal do posto ou serviço × meses, por unidade' : 'Produto + frete + seguro + garantia'} />
            <HStack gap={2}>
              <TextInput label="Impostos sobre a venda (%)" value={f.imp} onChange={(x) => setF({...f, imp: x})} placeholder="ex.: 8" />
              <TextInput label="Outras despesas (%)" value={f.desp} onChange={(x) => setF({...f, desp: x})} placeholder="ex.: 2" />
            </HStack>
            <HStack gap={2}>
              <TextInput label="Margem mínima (%)" value={f.marg} onChange={(x) => setF({...f, marg: x})} placeholder="ex.: 10" />
              <TextInput label="Limite de inexequibilidade (%)" value={f.inex} onChange={(x) => setF({...f, inex: x})}
                description={lance.inexequibilidade_fonte || (eng ? 'Lei 14.133, art. 59 §4º' : 'IN SEGES 73/2022, art. 34')} />
            </HStack>
          </VStack>
          <VStack gap={3} hAlign="stretch">
            <Text weight="semibold">Seu lance</Text>
            <HStack gap={2}>
              <TextInput label="Lance unitário (R$)" value={f.lance === '' ? fmt(L) : f.lance} onChange={(x) => setF({...f, lance: x})} />
              <TextInput label="% da referência" value={isFinite(pctRef) ? pctRef.toLocaleString('pt-BR', {maximumFractionDigits: 2}) : ''}
                onChange={(x) => { const p = num(x); if (isFinite(p)) setLance((v.teto * p) / 100); }} />
              <TextInput label="Desconto (%)" value={isFinite(pctRef) ? (100 - pctRef).toLocaleString('pt-BR', {maximumFractionDigits: 2}) : ''}
                onChange={(x) => { const d = num(x); if (isFinite(d)) setLance(v.teto * (1 - d / 100)); }} />
            </HStack>
            {isFinite(v.teto) && (
              <Slider label="Lance em % da referência" min={30} max={100} step={0.1} value={Math.max(30, Math.min(100, isFinite(pctRef) ? pctRef : 100))}
                formatValue={(x) => `${x.toFixed(1)}%`} onChange={(x: any) => setLance((v.teto * x) / 100)} />
            )}
            <Grid columns={{minWidth: 130}} gap={2}>
              <Resultado rotulo="Lance total" valor={brl(L * v.qtd)} />
              <Resultado rotulo="Lucro" valor={brl(lucro)} />
              <Resultado rotulo="Margem real" valor={isFinite(margem) ? pct(100 * margem) : '—'} />
              <Resultado rotulo="Menor lance com sua margem" valor={isFinite(piso) ? `${brl(piso)}${v.teto ? ` (${pct((100 * piso) / v.teto)})` : ''}` : '—'} />
            </Grid>
            <Banner status={alerta.s} title={alerta.m} container="card" />
          </VStack>
        </Grid>
        <VStack gap={2} hAlign="stretch">
          <Text weight="semibold">Escada de lances</Text>
          <HStack gap={2} wrap="wrap" vAlign="end">
            <TextInput label="Primeiro lance (R$ unit.)" value={f.ini} onChange={(x) => setF({...f, ini: x})} placeholder={fmt(L)} />
            <TextInput label="Redução a cada lance" value={f.passo} onChange={(x) => setF({...f, passo: x})}
              description={lance.intervalo_minimo?.fonte ? `intervalo mínimo do edital · ${lance.intervalo_minimo.fonte}` : 'confira o intervalo mínimo no edital'} />
            <div style={{minWidth: 110}}><Selector label="Unidade" value={f.passoTipo} onChange={(x) => setF({...f, passoTipo: x})}
              options={[{value: 'pct', label: '%'}, {value: 'brl', label: 'R$'}]} /></div>
          </HStack>
          <div style={{overflowX: 'auto', maxHeight: 320}}>
            <table className="olivia-tabela">
              <thead><tr><th>#</th><th className="n">Lance unit.</th><th className="n">Total</th><th className="n">% ref.</th><th className="n">Margem</th></tr></thead>
              <tbody>{escada.map((e) => (
                <tr key={e.n} style={{opacity: e.abaixo || e.inex ? 0.55 : 1}}>
                  <td>{e.n}</td><td className="n">{brl(e.p)}</td><td className="n">{brl(e.p * v.qtd)}</td><td className="n">{pct((100 * e.p) / v.teto)}</td>
                  <td className="n">{isFinite(e.m) ? pct(100 * e.m) : '—'}{e.abaixo ? ' ⛔' : e.inex ? ' ⚠' : ''}</td>
                </tr>))}</tbody>
            </table>
          </div>
        </VStack>
      </VStack>
    </Card>
  );
}

const Resultado = ({rotulo, valor}: {rotulo: string; valor: string}) => (
  <Card variant="muted" padding={3}><VStack gap={0}><Text weight="bold">{valor}</Text><Text type="supporting">{rotulo}</Text></VStack></Card>
);
