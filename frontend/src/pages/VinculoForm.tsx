import {useEffect, useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {Selector} from '@astryxdesign/core/Selector';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {api} from '../api';

const reais = (s: string) => {
  let t = String(s || '').trim().replace(/[R$\s]/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(t);
  return isFinite(n) ? n : NaN;
};

/** Vincular projeto (investidor + participação) ou editar o vínculo. Usado pelo perfil do investidor e pela ficha do edital. */
export default function VinculoForm({investidorId, participacaoId, existente, aoFechar, aoSalvar}:
  {investidorId?: string; participacaoId?: string; existente?: any; aoFechar: () => void; aoSalvar: (id: string) => void}) {
  const [inv, setInv] = useState(investidorId || '');
  const [part, setPart] = useState(participacaoId || '');
  const [investidores, setInvestidores] = useState<{value: string; label: string}[]>([]);
  const [parts, setParts] = useState<{value: string; label: string}[]>([]);
  const [valor, setValor] = useState(existente ? (existente.valor_centavos / 100).toLocaleString('pt-BR', {minimumFractionDigits: 2}) : '');
  const [situacao, setSituacao] = useState(existente?.situacao || 'Em avaliação');
  const [dataAporte, setDataAporte] = useState(existente?.data_aporte || '');
  const [erro, setErro] = useState<{m: string; id?: string} | null>(null);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    if (!investidorId) api('GET', '/api/investidores').then((r) => setInvestidores(r.itens.map((i: any) => ({value: i.id, label: `${i.nome} · ${i.tipo}`})))).catch(() => null);
    if (!participacaoId) api('GET', '/api/participacoes?pagina=1').then(async (r) => {
      // todas as participações ativas (várias páginas): número + empresa + objeto identificam o projeto
      let itens = r.itens; const paginas = Math.ceil(r.total / r.por_pagina);
      for (let p = 2; p <= paginas; p++) itens = itens.concat((await api('GET', `/api/participacoes?pagina=${p}`)).itens);
      setParts(itens.map((p: any) => ({value: p.id, label: `${p.numero} · ${p.cliente} · ${p.objeto}`})));
    }).catch(() => null);
  }, []);

  const salvar = async () => {
    setErro(null);
    const v = reais(valor);
    if (!isFinite(v) || v <= 0) { setErro({m: 'Informe um valor positivo em reais.'}); return; }
    setOcupado(true);
    try {
      if (existente) { await api('PUT', `/api/investimentos/${existente.id}`, {valor: v, situacao, data_aporte: dataAporte, versao: existente.versao}); aoSalvar(existente.id); }
      else { const r = await api('POST', '/api/investimentos', {investidor_id: inv, participacao_id: part, valor: v, situacao, data_aporte: dataAporte}); aoSalvar(r.id); }
    } catch (e: any) { setErro({m: e.message}); } finally { setOcupado(false); }
  };

  return (
    <Dialog isOpen onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogHeader title={existente ? 'Editar vínculo' : 'Vincular projeto'} subtitle={existente ? `${existente.investidor} · ${existente.rotulo}` : undefined}
        onOpenChange={(a) => { if (!a) aoFechar(); }} />
      <VStack gap={3} padding={6} hAlign="stretch">
        {erro && <Banner status="error" title={erro.m} container="card" />}
        {!existente && !investidorId && <Selector label="Investidor" value={inv} hasSearch placeholder="Selecionar investidor" options={investidores} onChange={setInv} />}
        {!existente && !participacaoId && <Selector label="Edital e cliente" value={part} hasSearch placeholder="Buscar por número, empresa ou objeto" options={parts} onChange={setPart}
          searchPlaceholder="Número, empresa ou objeto" />}
        <TextInput label="Valor do investimento (R$)" value={valor} onChange={setValor} placeholder="20.000,00" isRequired />
        <Selector label="Situação" value={situacao} onChange={setSituacao}
          options={[{value: 'Em avaliação', label: 'Em avaliação (valor proposto)'}, {value: 'Aporte confirmado', label: 'Aporte confirmado'}]} />
        {situacao === 'Aporte confirmado' && <TextInput label="Data efetiva do aporte (AAAA-MM-DD)" value={dataAporte} onChange={setDataAporte} isRequired />}
        {existente?.situacao === 'Aporte confirmado' && <Text type="supporting">Para desfazer um aporte confirmado, use Desvincular (fica registrada a reversão).</Text>}
        <HStack gap={2} hAlign="end"><Button label="Cancelar" onClick={aoFechar} /><Button label="Salvar" variant="primary" isLoading={ocupado} onClick={salvar}
          isDisabled={!existente && (!inv || !part)} /></HStack>
      </VStack>
    </Dialog>
  );
}
