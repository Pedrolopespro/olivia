-- E1 · editais, versões, recebimentos, clientes, participações, exigências, tarefas (revisado pelo conselheiro: FKs, CHECKs, unicidade)
create table editais (
  id uuid primary key default gen_random_uuid(),
  chave text not null,
  codigo_oficial text,
  orgao text, unidade text, uasg text, modalidade text, numero text, processo text,
  objeto text, objeto_curto text, plataforma text,
  valor_referencia_centavos bigint check (valor_referencia_centavos is null or valor_referencia_centavos >= 0),
  sigiloso boolean not null default false,
  criterio text, disputa text, entrega text,
  sessao_em timestamptz, publicado_em date,
  versao_atual int not null default 1,
  versao_atual_id uuid,
  link_legado text,
  arquivado boolean not null default false,
  excluido_em timestamptz,
  versao int not null default 1,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index editais_chave_uq on editais (chave) where excluido_em is null;
create unique index editais_codigo_uq on editais (codigo_oficial) where codigo_oficial is not null and excluido_em is null;

create table recebimentos (
  id uuid primary key default gen_random_uuid(),
  origem text not null unique,               -- 'drive:<pasta>' (ou 'robo:<job>' quando não há pasta): repetir a notificação não duplica
  job text,
  drive_pasta_id text,
  estado text not null check (estado in ('Recebido','Em processamento','Pronto para revisão','Aguardando correção')),
  arquivos jsonb not null default '[]'::jsonb,
  alertas jsonb not null default '[]'::jsonb,
  erro text,
  aviso_whatsapp text not null default 'Pendente' check (aviso_whatsapp in ('Pendente','Enviado','Falhou','Reenvio pedido','—')),
  identificacao jsonb not null default '{}'::jsonb,
  edital_id uuid references editais(id),
  versao_id uuid,
  decisao text check (decisao in ('novo_edital','nova_versao')),
  deixado_para_depois boolean not null default false,
  reprocessar_pedido_em timestamptz,
  custo_usd numeric(10,4),
  arquivado boolean not null default false,
  excluido_em timestamptz,
  versao int not null default 1,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index recebimentos_estado_idx on recebimentos (estado) where excluido_em is null;

create table edital_versoes (
  id uuid primary key default gen_random_uuid(),
  edital_id uuid not null references editais(id),
  numero int not null,
  recebimento_id uuid unique references recebimentos(id) deferrable initially deferred,
  dados jsonb not null default '{}'::jsonb,
  sessao_em timestamptz,
  resumo_mudancas jsonb,
  conferida_por uuid references usuarios(id),
  conferida_em timestamptz,
  excluido_em timestamptz,
  criado_em timestamptz not null default now(),
  unique (edital_id, numero)
);
alter table recebimentos add constraint recebimentos_versao_fk foreign key (versao_id) references edital_versoes(id) deferrable initially deferred;
alter table editais add constraint editais_versao_atual_fk foreign key (versao_atual_id) references edital_versoes(id) deferrable initially deferred;

create table clientes (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  razao_social text,
  cnpj text check (cnpj is null or cnpj ~ '^\d{14}$'),
  contato text, email text, telefone text, obs text,
  responsavel_id uuid references usuarios(id),
  arquivado boolean not null default false,
  excluido_em timestamptz,
  versao int not null default 1,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index clientes_nome_uq on clientes (lower(nome)) where excluido_em is null;
create unique index clientes_cnpj_uq on clientes (cnpj) where cnpj is not null and excluido_em is null;

-- Documento reutilizável: trocar o arquivo = nova linha (a validação de uma exigência guarda o link conferido)
create table documentos_cliente (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references clientes(id),
  nome text not null,
  url text,
  referencia text,
  validade date,
  substituido_por uuid references documentos_cliente(id),
  excluido_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index documentos_cliente_idx on documentos_cliente (cliente_id);

create table participacoes (
  id uuid primary key default gen_random_uuid(),
  edital_id uuid not null references editais(id),
  cliente_id uuid not null references clientes(id),
  situacao text not null default 'Pronto para análise' check (situacao in ('Pronto para análise','Em análise','Aprovado para disputar',
    'Disputado','Ganho','Perdido','Não vai disputar')),
  versao_id uuid references edital_versoes(id),
  analise text,
  pasta_url text,
  checklist_revisado boolean not null default false,
  prioridade boolean not null default false,
  data_disputa date, data_resultado date, motivo text,
  arquivado boolean not null default false,
  excluido_em timestamptz,
  versao int not null default 1,
  criado_por uuid references usuarios(id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check (situacao not in ('Disputado','Ganho','Perdido') or data_disputa is not null),
  check (situacao not in ('Ganho','Perdido') or data_resultado is not null),
  check (situacao <> 'Não vai disputar' or nullif(trim(motivo),'') is not null)
);
create unique index participacoes_par_uq on participacoes (edital_id, cliente_id) where excluido_em is null;
create index participacoes_cliente_idx on participacoes (cliente_id);

create table exigencias (
  id uuid primary key default gen_random_uuid(),
  participacao_id uuid not null references participacoes(id),
  nome text not null,
  referencia text,
  obrigatoria boolean not null default true,
  documento_cliente_id uuid references documentos_cliente(id),
  arquivo_nome text, arquivo_url text,
  situacao text not null default 'Faltando' check (situacao in ('Faltando','Para conferir','Validado','Precisa corrigir','Não aplicável')),
  nota text,
  conferido_por uuid references usuarios(id), conferido_em timestamptz, conferido_url text,
  origem text not null default 'equipe',
  ordem int not null default 0,
  excluido_em timestamptz,
  versao int not null default 1,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check (situacao <> 'Validado' or (conferido_por is not null and conferido_em is not null)),
  check (situacao not in ('Precisa corrigir','Não aplicável') or nullif(trim(nota),'') is not null)
);
create unique index exigencias_nome_uq on exigencias (participacao_id, lower(nome)) where excluido_em is null;
create index exigencias_part_idx on exigencias (participacao_id);

create table tarefas (
  id uuid primary key default gen_random_uuid(),
  participacao_id uuid not null references participacoes(id),
  nome text not null,
  tipo text not null check (tipo in ('Prazo interno','Prazo oficial')),
  responsavel_id uuid references usuarios(id),
  responsavel_nome text,
  vence_em timestamptz not null,
  fonte text,
  concluida_em timestamptz, cancelada_em timestamptz,
  origem text not null default 'equipe',
  excluido_em timestamptz,
  versao int not null default 1,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check (tipo <> 'Prazo oficial' or nullif(trim(fonte),'') is not null),
  check (concluida_em is null or cancelada_em is null)
);
create index tarefas_part_idx on tarefas (participacao_id);
create index tarefas_abertas_idx on tarefas (vence_em) where concluida_em is null and cancelada_em is null and excluido_em is null;

-- atualizado_em automático em toda atualização
create or replace function tocar_atualizado_em() returns trigger language plpgsql as $$
begin new.atualizado_em := now(); return new; end $$;
do $$ declare t text; begin
  foreach t in array array['usuarios','editais','recebimentos','clientes','documentos_cliente','participacoes','exigencias','tarefas'] loop
    execute format('create trigger %I_tocar before update on %I for each row execute function tocar_atualizado_em()', t, t);
  end loop;
end $$;
create index if not exists historico_em_idx on historico (em);
