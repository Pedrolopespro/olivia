import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Card} from '@astryxdesign/core/Card';
import {Banner} from '@astryxdesign/core/Banner';
import {Badge} from '@astryxdesign/core/Badge';

const brl = (v: number) => v.toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'});

/** Desenha um bloco da análise do robô (lista, tabela, barras, linha do tempo, alerta, texto). Tudo é texto escapado pelo React. */
export function Bloco({b}: {b: any}) {
  if (!b || typeof b !== 'object') return null;
  if (b.tipo === 'lista') {
    return (
      <VStack gap={2} hAlign="stretch">
        {(b.itens || []).map((it: any, i: number) => (
          <VStack key={i} gap={0}>
            <Text weight="semibold">{it.t}</Text>
            {it.d && <Text>{it.d}</Text>}
            {(it.fonte || it.verificado != null) && (
              <HStack gap={2} wrap="wrap">
                {it.fonte && <Text type="supporting">{it.fonte}</Text>}
                {it.verificado === true && <Badge variant="success" label="trecho conferido" />}
                {it.verificado === false && <Badge variant="warning" label="trecho não conferido" />}
              </HStack>
            )}
          </VStack>
        ))}
      </VStack>
    );
  }
  if (b.tipo === 'tabela') {
    return (
      <div style={{overflowX: 'auto'}}>
        <table className="olivia-tabela">
          <thead><tr>{(b.colunas || []).map((c: string, i: number) => <th key={i}>{c}</th>)}</tr></thead>
          <tbody>{(b.linhas || []).map((l: any[], i: number) => <tr key={i}>{(l || []).map((c, j) => <td key={j}>{String(c ?? '')}</td>)}</tr>)}</tbody>
        </table>
      </div>
    );
  }
  if (b.tipo === 'barras') {
    const dados = (b.dados || []).filter((d: any) => typeof d.valor === 'number');
    const max = Math.max(1, ...dados.map((d: any) => d.valor));
    const fmt = (v: number) => (b.unidade === 'R$' ? brl(v) : `${v.toLocaleString('pt-BR')}${b.unidade && b.unidade !== 'un' ? ' ' + b.unidade : ''}`);
    return (
      <VStack gap={2} hAlign="stretch">
        {b.titulo && <Text weight="semibold">{b.titulo}</Text>}
        {dados.map((d: any, i: number) => (
          <div key={i} className="olivia-barra" title={`${d.rotulo}: ${fmt(d.valor)}`}>
            <span className="r">{d.rotulo}</span>
            <span className="t"><i style={{width: `${(100 * d.valor) / max}%`}} /></span>
            <span className="v">{fmt(d.valor)}</span>
          </div>
        ))}
      </VStack>
    );
  }
  if (b.tipo === 'linha_tempo') {
    return (
      <VStack gap={2} hAlign="stretch">
        {b.titulo && <Text weight="semibold">{b.titulo}</Text>}
        <ol className="olivia-tempo">
          {(b.eventos || []).map((e: any, i: number) => (
            <li key={i}><Text type="supporting" weight="semibold">{e.quando}</Text><Text weight="semibold">{e.rotulo}</Text>{e.d && <Text>{e.d}</Text>}</li>
          ))}
        </ol>
      </VStack>
    );
  }
  if (b.tipo === 'alerta') {
    return <Banner status={b.nivel === 'alto' ? 'error' : b.nivel === 'medio' ? 'warning' : 'info'} title={b.texto} container="card" />;
  }
  if (b.tipo === 'texto') return <Text>{b.texto}</Text>;
  return null;
}

export function Secao({s}: {s: any}) {
  return (
    <Card padding={6}>
      <VStack gap={3} hAlign="stretch">
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
          <Heading level={3}>{s.titulo}</Heading>
          {s.tag && <Text type="supporting">{s.tag}</Text>}
        </HStack>
        {s.resumo && <Banner status="info" title="Em resumo" description={s.resumo} container="card" />}
        {(s.blocos || []).map((b: any, i: number) => <Bloco key={i} b={b} />)}
      </VStack>
    </Card>
  );
}
