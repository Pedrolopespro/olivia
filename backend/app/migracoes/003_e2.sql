-- E2 · ficha do edital: calculadora, achados, interações com o órgão
alter table participacoes add column calculo jsonb not null default '{}'::jsonb;
alter table participacoes add column achados_semeados boolean not null default false;

create table achados (
  id uuid primary key default gen_random_uuid(),
  participacao_id uuid not null references participacoes(id),
  titulo text not null,
  referencias text not null,
  evidencia text not null,
  impacto text not null default 'Médio' check (impacto in ('Alto','Médio','Baixo')),
  encaminhamento text not null default 'Pedido de esclarecimento' check (encaminhamento in ('Pedido de esclarecimento','Impugnação')),
  pedido text not null,
  triagem text not null default 'Em triagem' check (triagem in ('Em triagem','Validado pela equipe','Em documento','Descartado')),
  origem text not null default 'equipe',
  versao_edital int,
  excluido_em timestamptz,
  versao int not null default 1,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index achados_part_idx on achados (participacao_id);

create table interacoes (
  id uuid primary key default gen_random_uuid(),
  participacao_id uuid not null references participacoes(id),
  tipo text not null check (tipo in ('Pedido de esclarecimento','Impugnação','Envio de documentação','Outra solicitação')),
  situacao text not null default 'Rascunho' check (situacao in ('Rascunho','Revisado','Enviado externamente','Respondido','Encerrado')),
  versao_edital int not null,
  responsavel text, destinatario text, canal text,
  prazo_em timestamptz, fonte_prazo text,
  texto text not null default '',
  anexos text not null default '',
  revisado_hash text,
  enviado_em date, protocolo text, comprovante_url text,
  resposta_em date, resposta text,
  ia_pedido_id text, ia_status text,
  excluido_em timestamptz,
  versao int not null default 1,
  criado_por uuid references usuarios(id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check (situacao not in ('Enviado externamente','Respondido') or (enviado_em is not null and nullif(trim(protocolo),'') is not null)),
  check (situacao <> 'Respondido' or (resposta_em is not null and nullif(trim(resposta),'') is not null and resposta_em >= enviado_em)),
  check (prazo_em is null or nullif(trim(fonte_prazo),'') is not null)
);
create index interacoes_part_idx on interacoes (participacao_id);

create table interacao_achados (
  interacao_id uuid not null references interacoes(id),
  achado_id uuid not null references achados(id),
  primary key (interacao_id, achado_id)
);

do $$ declare t text; begin
  foreach t in array array['achados','interacoes'] loop
    execute format('create trigger %I_tocar before update on %I for each row execute function tocar_atualizado_em()', t, t);
  end loop;
end $$;
