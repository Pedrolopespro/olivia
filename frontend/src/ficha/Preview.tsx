/**
 * Preview do resumo para o cliente (lista de editais). Mesma fonte da página /resumo-cliente/{id}:
 * GET /api/participacoes/{id}/resumo. Mostra o essencial e leva à página completa ou ao PDF.
 */
import {useEffect, useState} from 'react';
import {Spinner} from '@astryxdesign/core/Spinner';
import {api} from '../api';

const SELO: Record<string, [string, string]> = {sim: ['Sim', 'sim'], nao: ['Não', 'nao'], opcional: ['Opcional', 'opc'], parcial: ['Em parte', 'opc'], nao_informado: ['Não menciona', 'ni']};
const CURTO: Record<string, string> = {subcontratacao: 'Subcontratar', atestado: 'Atestado', amostra: 'Amostra', vistoria: 'Vistoria',
  garantia_proposta: 'Garantia da proposta', garantia_contrato: 'Garantia do contrato'};
const brl = (v: number) => v.toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'});
const quando = (d: any) => d.estado === 'vencido' ? 'encerrado' : d.dias === 0 ? 'hoje' : d.dias === 1 ? 'amanhã' : `em ${d.dias} dias`;

export const abrirResumo = (id: string) => { window.location.href = `/resumo-cliente/${id}`; };
export const baixarResumoPdf = (id: string) => window.open(`/api/participacoes/${id}/resumo.pdf`, '_blank', 'noopener');

export default function Preview({pid}: {pid: string}) {
  const [r, setR] = useState<any>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    let vivo = true;
    api('GET', `/api/participacoes/${pid}/resumo`).then((x) => vivo && setR(x)).catch((e) => vivo && setErro(e.message));
    return () => { vivo = false; };
  }, [pid]);
  if (erro) return <p className="olivia-preview-nota">{erro}</p>;
  if (!r) return <Spinner label="Carregando o preview" />;
  const v = r.valor;
  const datas = (r.datas || []).filter((d: any) => d.estado !== 'vencido');
  const sn = [...r.regras, ...r.garantias];
  return (
    <div className="olivia-preview" role="region" aria-label="Preview do resumo para o cliente">
      <div className="olivia-preview-valor">
        <small>Valor total estimado</small>
        <b>{v.sigiloso ? 'Sigiloso' : v.numero ? brl(v.numero) : 'A confirmar'}</b>
        {v.periodo && <span>{v.periodo}</span>}
      </div>
      {datas.length > 0 && (
        <ul className="olivia-preview-datas">
          {datas.slice(0, 2).map((d: any, i: number) => (
            <li key={i} className={`est-${d.estado}`}><b>{d.data.slice(8, 10)}/{d.data.slice(5, 7)}</b>{d.rotulo}<em>{quando(d)}</em></li>
          ))}
        </ul>
      )}
      {(r.criterio?.texto || r.modo?.texto) && (
        <p className="olivia-preview-linha">{[r.criterio?.texto, r.modo?.texto && `modo ${String(r.modo.texto).toLowerCase()}`].filter(Boolean).join(' · ')}</p>
      )}
      <div className="olivia-preview-sn">
        {sn.map((x: any) => {
          const [rot, cls] = SELO[x.resposta] || SELO.nao_informado;
          return <span key={x.chave}><small>{CURTO[x.chave]}</small><i className={cls}>{rot}</i></span>;
        })}
      </div>
      <div className="olivia-preview-acoes">
        <button className="olivia-limao" onClick={() => abrirResumo(pid)}>Abrir resumo completo <i aria-hidden>→</i></button>
        <button className="olivia-preview-pdf" onClick={() => baixarResumoPdf(pid)}>Baixar PDF</button>
      </div>
    </div>
  );
}
