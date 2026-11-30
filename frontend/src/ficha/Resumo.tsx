/**
 * Resumo para decisão — painel animado. Lê /api/participacoes/{id}/resumo (a mesma lógica do PDF curto).
 * Ordem do raciocínio: veredito → quanto vale → destaques → quando → onde cuidar → próximo passo → os números.
 * Movimento só para explicar: números contam até o valor, o ponteiro do medidor vai ao risco, as roscas e a montanha
 * se desenham, o prazo urgente pulsa. Com "reduzir movimento" no sistema, tudo aparece já no estado final.
 */
import {useEffect, useId, useRef, useState, type ReactNode} from 'react';
import {animate, motion, useInView, useReducedMotion} from 'motion/react';
import {Spinner} from '@astryxdesign/core/Spinner';
import {Banner} from '@astryxdesign/core/Banner';
import {api} from '../api';

const EASE = [0.16, 1, 0.3, 1] as const;
const COR = {alta: '#b8402f', media: '#c98a1b', baixa: '#3f8f4e'} as const;
const ROT_G: Record<string, string> = {alta: 'alto', media: 'médio', baixa: 'baixo'};
const COR_NIVEL: Record<string, string> = {participar: COR.baixa, participar_com_cuidado: COR.media, nao_participar: COR.alta};
const FATIAS = ['#123528', '#3f7a4f', '#8fb89a', '#c9dccf', '#e7e2d4'];

export const brlCurto = (v: number) => v >= 1e6 ? `R$ ${(v / 1e6).toFixed(1).replace('.', ',')} mi` : v >= 1e3 ? `R$ ${Math.round(v / 1e3)} mil` : `R$ ${Math.round(v)}`;
const brl = (v: number) => v.toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'});
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const relativo = (e: any) => e.estado === 'vencido' ? 'encerrado' : e.dias === 0 ? 'hoje' : e.dias === 1 ? 'amanhã' : `em ${e.dias} dias`;

export function useResumo(pid: string, ativo = true) {
  const [r, setR] = useState<any>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    if (!ativo) return;
    let vivo = true;
    api('GET', `/api/participacoes/${pid}/resumo`).then((x) => vivo && setR(x)).catch((e) => vivo && setErro(e.message));
    return () => { vivo = false; };
  }, [pid, ativo]);
  return {r, erro};
}

/** Número que conta até o valor quando entra na tela. */
function Contador({valor, formato, duracao = 1.1}: {valor: number; formato: (v: number) => string; duracao?: number}) {
  const ref = useRef<HTMLSpanElement>(null);
  const visto = useInView(ref, {once: true});
  const reduz = useReducedMotion();
  useEffect(() => {
    if (!ref.current) return;
    if (reduz || !visto) { ref.current.textContent = formato(reduz ? valor : 0); return; }
    const c = animate(0, valor, {duration: duracao, ease: EASE, onUpdate: (v) => { if (ref.current) ref.current.textContent = formato(v); }});
    return () => c.stop();
  }, [visto, valor, reduz]);
  return <span ref={ref} aria-label={formato(valor)}>{formato(valor)}</span>;
}

const polar = (cx: number, cy: number, r: number, graus: number) => [cx + r * Math.cos((graus * Math.PI) / 180), cy - r * Math.sin((graus * Math.PI) / 180)];
function arco(cx: number, cy: number, r: number, de: number, ate: number) {
  const [x1, y1] = polar(cx, cy, r, de);
  const [x2, y2] = polar(cx, cy, r, ate);
  return `M ${x1} ${y1} A ${r} ${r} 0 ${Math.abs(de - ate) > 180 ? 1 : 0} ${de > ate ? 1 : 0} ${x2} ${y2}`;
}

/** Medidor de risco: três faixas, o ponteiro varre até o nível. */
function Medidor({risco, tamanho = 150}: {risco: string; tamanho?: number}) {
  const reduz = useReducedMotion();
  const alvo = {baixa: -60, media: 0, alta: 60}[risco] ?? 0;
  return (
    <svg viewBox="0 0 120 74" width={tamanho} role="img" aria-label={`Risco ${ROT_G[risco] || 'a confirmar'}`}>
      {(['baixa', 'media', 'alta'] as const).map((g, i) => (
        <motion.path key={g} d={arco(60, 62, 46, 180 - i * 60 - 2, 180 - (i + 1) * 60 + 2)} fill="none" strokeWidth={11}
          stroke={g === risco ? COR[g] : '#ddd8ca'} initial={reduz ? false : {pathLength: 0}} animate={{pathLength: 1}}
          transition={{duration: 0.45, delay: i * 0.12, ease: EASE}} />
      ))}
      <motion.g initial={reduz ? false : {rotate: -90}} animate={{rotate: alvo}} transition={{duration: 0.9, delay: 0.35, ease: EASE}}
        style={{transformOrigin: '60px 62px', transformBox: 'view-box'}}>
        <line x1={60} y1={62} x2={60} y2={26} stroke="#123528" strokeWidth={3.2} strokeLinecap="round" />
      </motion.g>
      <circle cx={60} cy={62} r={5} fill="#123528" />
      <text x={12} y={73} fontSize={7} fill="#5f5d55" textAnchor="middle">baixo</text>
      <text x={108} y={73} fontSize={7} fill="#5f5d55" textAnchor="middle">alto</text>
    </svg>
  );
}

/** Rosca que se desenha fatia por fatia; ao passar o mouse, o centro mostra a fatia. */
function Rosca({fatias, centro, sub, tamanho = 150}: {fatias: {rotulo: string; valor: number; cor: string; detalhe?: string}[]; centro: string; sub: string; tamanho?: number}) {
  const reduz = useReducedMotion();
  const [foco, setFoco] = useState<number | null>(null);
  const total = fatias.reduce((s, f) => s + f.valor, 0) || 1;
  const varias = fatias.filter((f) => f.valor > 0).length > 1;
  let ang = 90;
  const f = foco != null ? fatias[foco] : null;
  return (
    <svg viewBox="0 0 120 120" width={tamanho} role="img" aria-label={fatias.map((x) => `${x.rotulo}: ${x.detalhe || x.valor}`).join('; ')}>
      {fatias.map((x, i) => {
        const ext = (360 * x.valor) / total;
        const de = ang - (varias ? 1.5 : 0);
        const ate = ang - ext + (varias ? 1.5 : 0);
        ang -= ext;
        if (!x.valor) return null;
        return (
          <motion.path key={i} d={ext >= 359.9 ? arco(60, 60, 46, 90, -269.9) : arco(60, 60, 46, de, ate)} fill="none" stroke={x.cor}
            strokeWidth={foco === i ? 17 : 14} initial={reduz ? false : {pathLength: 0}} animate={{pathLength: 1}}
            transition={{duration: 0.55, delay: 0.15 + i * 0.14, ease: EASE}} style={{cursor: 'pointer', transition: 'stroke-width .15s'}}
            onPointerEnter={() => setFoco(i)} onPointerLeave={() => setFoco(null)} />
        );
      })}
      <text x={60} y={f ? 58 : 62} textAnchor="middle" fontSize={f ? 13 : 20} fontWeight={800} fill="#123528">{f ? (f.detalhe || f.valor) : centro}</text>
      <text x={60} y={f ? 72 : 76} textAnchor="middle" fontSize={7.5} fill="#5f5d55">{f ? f.rotulo.slice(0, 26) : sub}</text>
    </svg>
  );
}

/** Montanha: faturamento acumulado mês a mês, com a maior exigência de capital como linha de referência. */
function Montanha({valor}: {valor: any}) {
  const reduz = useReducedMotion();
  const id = useId().replace(/:/g, '');
  const [mes, setMes] = useState<number | null>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const [L, setL] = useState(640);  // desenha na largura real: o texto fica do tamanho certo no celular e na tela larga
  useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setL(Math.max(300, Math.min(1000, Math.round(e.contentRect.width)))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const estreito = L < 520;
  const A = estreito ? 210 : 250, ml = 58, mr = 12, mt = 18, mb = 28;
  const gw = L - ml - mr, gh = A - mt - mb;
  const n = valor.meses, mensal = valor.mensal, max = valor.total * 1.06;
  const X = (m: number) => ml + (gw * m) / n;
  const Y = (v: number) => mt + gh - (gh * v) / max;
  const area = `M ${X(0)} ${Y(0)} ${Array.from({length: n + 1}, (_, m) => `L ${X(m)} ${Y(mensal * m)}`).join(' ')} L ${X(n)} ${Y(0)} Z`;
  const ref = valor.referencias?.[0];
  const anos = Array.from({length: Math.floor(n / 12)}, (_, i) => (i + 1) * 12);
  return (
    <div className="olivia-montanha" ref={caixa}>
      <svg viewBox={`0 0 ${L} ${A}`} width={L} height={A} role="img"
        aria-label={`Faturamento acumulado: ${brlCurto(mensal)} por mês, ${brlCurto(valor.total)} em ${n} meses${ref ? `. ${ref.rotulo}: ${brlCurto(ref.valor)}` : ''}`}
        onPointerMove={(e) => {
          const b = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const x = ((e.clientX - b.left) / b.width) * L;
          const m = Math.round(((x - ml) / gw) * n);
          setMes(m >= 1 && m <= n ? m : null);
        }} onPointerLeave={() => setMes(null)}>
        <defs>
          <linearGradient id={`g${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3f7a4f" stopOpacity={0.95} /><stop offset="1" stopColor="#dcebdd" stopOpacity={0.6} /></linearGradient>
          <clipPath id={`c${id}`}><motion.rect x={0} y={0} height={A} initial={reduz ? false : {width: 0}} animate={{width: L}} transition={{duration: 1.2, delay: 0.2, ease: EASE}} /></clipPath>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((k) => (
          <g key={k}><line x1={ml} x2={L - mr} y1={Y(max * k)} y2={Y(max * k)} stroke="#e7e2d4" />
            <text x={ml - 6} y={Y(max * k) + 3} textAnchor="end" fontSize={10} fill="#5f5d55">{brlCurto(max * k)}</text></g>
        ))}
        <g clipPath={`url(#c${id})`}>
          <path d={area} fill={`url(#g${id})`} />
          <line x1={X(0)} y1={Y(0)} x2={X(n)} y2={Y(valor.total)} stroke="#1f4d3a" strokeWidth={2.5} />
          {anos.map((m) => (
            <g key={m}><circle cx={X(m)} cy={Y(mensal * m)} r={4.5} fill="#fff" stroke="#1f4d3a" strokeWidth={2} />
              <text x={X(m) - 8} y={Y(mensal * m) - 8} textAnchor="end" fontSize={11} fontWeight={700} fill="#123528">{estreito ? brlCurto(mensal * m) : `ano ${m / 12}: ${brlCurto(mensal * m)}`}</text>
              <text x={X(m)} y={A - 10} textAnchor={m === n ? 'end' : 'middle'} fontSize={10} fill="#5f5d55">mês {m}</text></g>
          ))}
        </g>
        {ref && (
          <motion.g initial={reduz ? false : {opacity: 0}} animate={{opacity: 1}} transition={{delay: 0.2 + 1.2 * Math.min(1, (ref.mes || 0) / n), duration: 0.3}}>
            <line x1={ml} x2={L - mr} y1={Y(ref.valor)} y2={Y(ref.valor)} stroke={COR.alta} strokeWidth={1.5} strokeDasharray="5 4" />
            <text x={L - mr} y={Y(ref.valor) - 6} textAnchor="end" fontSize={11} fontWeight={700} fill={COR.alta}>
              {estreito ? `${ref.ate ? 'até ' : ''}${brlCurto(ref.valor)}` : `${ref.rotulo}: ${ref.ate ? 'até ' : ''}${brlCurto(ref.valor)}`}{ref.mes ? ` ≈ ${ref.mes} ${ref.mes > 1 ? 'meses' : 'mês'}${estreito ? '' : ' de faturamento'}` : ''}
            </text>
          </motion.g>
        )}
        {mes != null && (
          <g pointerEvents="none">
            <line x1={X(mes)} x2={X(mes)} y1={mt} y2={mt + gh} stroke="#123528" strokeOpacity={0.35} />
            <circle cx={X(mes)} cy={Y(mensal * mes)} r={5} fill="#c6f36b" stroke="#123528" strokeWidth={2} />
          </g>
        )}
      </svg>
      {mes != null && (
        <div className="olivia-dica" style={{left: `${(X(mes) / L) * 100}%`}}>
          <b>Mês {mes}</b><span>{brl(mensal * mes)} faturados</span>
        </div>
      )}
      {estreito && ref && <p className="olivia-resumo-nota" style={{color: COR.alta}}>Linha tracejada: {ref.rotulo.toLowerCase()}.</p>}
      {valor.referencias?.length > 1 && (
        <p className="olivia-resumo-nota">{valor.referencias.slice(1).map((x: any) => `${x.rotulo}: ${brlCurto(x.valor)}${x.mes ? ` (≈ ${x.mes} ${x.mes > 1 ? 'meses' : 'mês'})` : ''}`).join(' · ')}</p>
      )}
    </div>
  );
}

function Barras({linhas}: {linhas: {rotulo: string; qtd: number; cor?: string}[]}) {
  const reduz = useReducedMotion();
  const max = Math.max(1, ...linhas.map((l) => l.qtd));
  return (
    <div className="olivia-barras">
      {linhas.map((l, i) => (
        <div key={l.rotulo} className="olivia-barra">
          <span>{l.rotulo}</span>
          <div><motion.i style={{width: `${(100 * l.qtd) / max}%`, background: l.cor || '#8fb89a', transformOrigin: 'left'}}
            initial={reduz ? false : {scaleX: 0}} whileInView={{scaleX: 1}} viewport={{once: true}} transition={{duration: 0.6, delay: i * 0.1, ease: EASE}} /></div>
          <b>{l.qtd}</b>
        </div>
      ))}
    </div>
  );
}

function Linha({eventos, compacto}: {eventos: any[]; compacto?: boolean}) {
  const reduz = useReducedMotion();
  return (
    <ol className={`olivia-linha${compacto ? ' compacta' : ''}`}>
      {eventos.map((e, i) => (
        <motion.li key={i} className={`est-${e.estado}`} initial={reduz ? false : {opacity: 0, y: 10}} animate={{opacity: 1, y: 0}}
          transition={{delay: 0.1 + i * 0.12, duration: 0.4, ease: EASE}}>
          <strong>{ddmm(e.quando)}{e.hora ? ` · ${e.hora}` : ''}</strong>
          <i aria-hidden />
          <em>{relativo(e)}</em>
          <span>{e.rotulo}</span>
        </motion.li>
      ))}
    </ol>
  );
}

const Rot = ({children, claro}: {children: ReactNode; claro?: boolean}) => <div className={`olivia-rot${claro ? ' claro' : ''}`}>{children}</div>;

export default function Resumo({pid, irPara}: {pid: string; irPara?: (aba: string) => void}) {
  const {r, erro} = useResumo(pid);
  const reduz = useReducedMotion();
  if (erro) return <Banner status="error" title={erro} container="card" />;
  if (!r) return <div style={{padding: 32, textAlign: 'center'}}><Spinner label="Montando o resumo" /></div>;
  if (!r.tem_analise) return <Banner status="info" container="card" title="Este edital ainda não tem a leitura automática"
    description="Reprocesse o edital para gerar o resumo com gráficos. Os dados cadastrados continuam nas outras abas." />;
  const v = r.valor, vd = r.veredito, rq = r.riscos, pr = r.prontidao, ps = r.proximo_passo;
  const entra = (i: number) => (reduz ? {} : {initial: {opacity: 0, y: 14}, animate: {opacity: 1, y: 0}, transition: {delay: i * 0.08, duration: 0.45, ease: EASE}});
  const destaques = (r.destaques || []).filter((t: any) => !/valor/i.test(t.k)).slice(0, 3);

  return (
    <div className="olivia-resumo">
      <div className="olivia-resumo-topo">
        <p className="olivia-resumo-lead">{r.lead}</p>
        <button className="olivia-limao" onClick={() => window.open(`/api/participacoes/${pid}/resumo.pdf`, '_blank', 'noopener')}>
          Baixar resumo em PDF <i aria-hidden>↓</i>
        </button>
      </div>

      <div className="olivia-resumo-g2">
        <motion.section className="olivia-rc" {...entra(0)}>
          <Rot>Veredito</Rot>
          <span className="olivia-selo" style={{background: COR_NIVEL[vd.nivel] || '#3f7a4f'}}>{vd.rotulo}</span>
          <div className="olivia-veredito">
            <div className="olivia-veredito-medidor"><Medidor risco={vd.risco} /><b>risco {ROT_G[vd.risco] || 'a confirmar'}</b></div>
            <p>{vd.texto}</p>
          </div>
        </motion.section>
        <motion.section className="olivia-rc escuro" {...entra(1)}>
          <Rot claro>Quanto vale</Rot>
          {v.sigiloso || !v.total ? <div className="olivia-grande">{v.sigiloso ? 'Sigiloso' : 'A confirmar'}</div> : (
            <>
              <div className="olivia-grande"><Contador valor={v.total} formato={brlCurto} /></div>
              <div className="olivia-pequeno-claro">{brl(v.total)}</div>
              {v.mensal && <div className="olivia-mensal"><Contador valor={v.mensal} formato={brlCurto} /> por mês<small>durante {v.meses} meses de contrato</small></div>}
              {v.fatias?.[0] && <p className="olivia-pequeno-claro"><b>{Math.round(v.fatias[0].pct)}%</b> do valor está em {v.fatias[0].rotulo}.</p>}
            </>
          )}
        </motion.section>
      </div>

      {destaques.length > 0 && (
        <div className="olivia-resumo-g3">
          {destaques.map((t: any, i: number) => (
            <motion.section key={i} className="olivia-rc bege" {...entra(2 + i * 0.5)}>
              <Rot>{t.k}</Rot><div className="olivia-destaque">{t.v}</div><p className="olivia-resumo-nota">{t.d}</p>
            </motion.section>
          ))}
        </div>
      )}

      {r.prazos.length > 0 && (
        <motion.section className="olivia-rc" {...entra(3)}>
          <Rot>Quando</Rot>
          <Linha eventos={r.prazos} />
        </motion.section>
      )}

      {r.cuidados.length > 0 && (
        <section>
          <Rot>Onde cuidar</Rot>
          <div className="olivia-resumo-g3">
            {r.cuidados.map((c: any, i: number) => (
              <motion.section key={i} className="olivia-rc" {...entra(4 + i * 0.5)}>
                <div className="olivia-cuidado-t"><span>{i + 1}</span><b>{c.t}</b></div>
                <p>{c.d}</p>
              </motion.section>
            ))}
          </div>
        </section>
      )}

      <motion.section className={`olivia-rc limao${ps.urgente ? ' urgente' : ''}`} {...entra(5)}>
        <Rot>Próximo passo{ps.urgente ? ' · urgente' : ''}</Rot>
        <div className="olivia-passo">{ps.acao}</div>
        <p>{ps.detalhe}</p>
        {irPara && /esclarecimento/i.test(ps.acao) && <button className="olivia-passo-botao" onClick={() => irPara('orgao')}>Registrar o pedido ao órgão →</button>}
        {irPara && /documento/i.test(ps.acao) && <button className="olivia-passo-botao" onClick={() => irPara('docs')}>Abrir a documentação →</button>}
      </motion.section>

      <h2 className="olivia-resumo-h2">Os números do edital</h2>
      {v.mensal && v.meses ? (
        <section className="olivia-rc"><Rot>Faturamento acumulado no contrato</Rot><Montanha valor={v} /></section>
      ) : null}
      <div className="olivia-resumo-g2">
        <section className="olivia-rc">
          <Rot>Onde está o dinheiro</Rot>
          {v.fatias?.length ? (
            <div className="olivia-rosca-lado">
              <Rosca fatias={v.fatias.map((f: any, i: number) => ({rotulo: f.rotulo, valor: f.valor, cor: FATIAS[i], detalhe: `${Math.round(f.pct)}%`}))}
                centro={String(v.itens || v.fatias.length)} sub={(v.itens || v.fatias.length) > 1 ? 'itens' : 'item'} />
              <ul className="olivia-legenda">{v.fatias.map((f: any, i: number) => (
                <li key={i}><i style={{background: FATIAS[i]}} /><b>{Math.round(f.pct)}%</b> {f.rotulo}<small>{brlCurto(f.valor)}{v.mensal ? '/mês' : ''}</small></li>))}</ul>
            </div>
          ) : <p className="olivia-resumo-nota">O edital não detalha o valor por item.</p>}
        </section>
        <section className="olivia-rc">
          <Rot>Riscos apontados</Rot>
          <div className="olivia-rosca-lado">
            <Rosca fatias={(['alta', 'media', 'baixa'] as const).map((g) => ({rotulo: `risco ${ROT_G[g]}`, valor: rq.contagem[g], cor: COR[g], detalhe: String(rq.contagem[g])}))}
              centro={String(rq.total)} sub="riscos" />
            <ul className="olivia-legenda">
              {(['alta', 'media', 'baixa'] as const).map((g) => <li key={g}><i style={{background: COR[g]}} /><b>{rq.contagem[g]}</b> {ROT_G[g]}{rq.contagem[g] === 1 ? '' : 's'}</li>)}
              <li className="nota">{rq.conflitos} conflito(s) no texto · {rq.duvidas} ponto(s) sem definição</li>
            </ul>
          </div>
          <ul className="olivia-riscos">{rq.top.map((x: any, i: number) => <li key={i} style={{borderColor: COR[x.gravidade as 'alta']}}>{x.texto}</li>)}</ul>
        </section>
      </div>
      <section className="olivia-rc">
        {pr.total ? (
          <>
            <Rot>Documentação pronta · {pr.pct}%</Rot>
            <Barras linhas={Object.entries(pr.por_situacao).filter(([, n]) => n).map(([k, n]) => ({rotulo: k, qtd: n as number, cor: k === 'Validado' ? '#1f4d3a' : k === 'Faltando' || k === 'Precisa corrigir' ? COR.alta : '#8fb89a'}))} />
          </>
        ) : (
          <>
            <Rot>O que o edital pede para habilitar</Rot>
            <Barras linhas={pr.pedidos} />
            <p className="olivia-resumo-nota">Quantidade de itens em cada grupo. O checklist da aba Documentação mostra o que já está pronto.</p>
          </>
        )}
      </section>
    </div>
  );
}

/** Versão curta para o cartão da lista de editais. */
export function ResumoCompacto({pid}: {pid: string}) {
  const {r, erro} = useResumo(pid);
  const reduz = useReducedMotion();
  if (erro) return <p className="olivia-resumo-nota">{erro}</p>;
  if (!r) return <Spinner label="Montando o resumo" />;
  if (!r.tem_analise) return <p className="olivia-resumo-nota">Sem leitura automática. Abra o edital para ver os dados cadastrados.</p>;
  const vd = r.veredito, rq = r.riscos, total = rq.total || 1;
  const prox = r.prazos.find((e: any) => e.estado !== 'vencido');
  return (
    <div className="olivia-compacto">
      <div className="olivia-compacto-l1">
        <span className="olivia-selo" style={{background: COR_NIVEL[vd.nivel] || '#3f7a4f'}}>{vd.rotulo}</span>
        {r.valor.total && !r.valor.sigiloso && <b className="olivia-compacto-valor"><Contador valor={r.valor.total} formato={brlCurto} duracao={0.8} /></b>}
      </div>
      {prox && <div className={`olivia-compacto-prazo est-${prox.estado}`}><i aria-hidden />{prox.rotulo}: <b>{relativo(prox)}</b> ({ddmm(prox.quando)})</div>}
      {rq.total > 0 && (
        <div className="olivia-compacto-riscos" aria-label={`${rq.contagem.alta} riscos altos, ${rq.contagem.media} médios, ${rq.contagem.baixa} baixos`}>
          <div>{(['alta', 'media', 'baixa'] as const).map((g, i) => rq.contagem[g] ? (
            <motion.i key={g} style={{background: COR[g], width: `${(100 * rq.contagem[g]) / total}%`, transformOrigin: 'left'}}
              initial={reduz ? false : {scaleX: 0}} animate={{scaleX: 1}} transition={{delay: 0.1 + i * 0.12, duration: 0.45, ease: EASE}} />) : null)}</div>
          <small>{rq.contagem.alta} alto{rq.contagem.alta === 1 ? '' : 's'} · {rq.contagem.media} médio{rq.contagem.media === 1 ? '' : 's'} · {rq.contagem.baixa} baixo{rq.contagem.baixa === 1 ? '' : 's'}</small>
        </div>
      )}
      <div className="olivia-compacto-passo"><small>Próximo passo</small>{r.proximo_passo.acao}</div>
    </div>
  );
}
