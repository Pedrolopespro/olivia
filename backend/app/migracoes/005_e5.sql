-- E5 · financeiro interno da Olivia (centavos)
create table mensalidades (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references clientes(id),
  competencia char(7) not null check (competencia ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  valor_centavos bigint not null check (valor_centavos > 0),
  vencimento date not null,
  pago_em date,
  cancelada_em timestamptz, motivo_cancelamento text,
  versao int not null default 1,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check (cancelada_em is null or pago_em is null)
);
create unique index mensalidades_uq on mensalidades (cliente_id, competencia) where cancelada_em is null;

create table movimentos_caixa (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('Entrada','Saída')),
  descricao text not null,
  categoria text not null default 'Outros',
  data_efetiva date not null,
  valor_centavos bigint not null check (valor_centavos > 0),
  mensalidade_id uuid unique references mensalidades(id),   -- mensalidade recebida gera UMA entrada
  excluido_em timestamptz, motivo_exclusao text,
  criado_por uuid references usuarios(id),
  versao int not null default 1,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check (mensalidade_id is null or tipo = 'Entrada')
);
create index movimentos_data_idx on movimentos_caixa (data_efetiva) where excluido_em is null;

do $$ declare t text; begin
  foreach t in array array['mensalidades','movimentos_caixa'] loop
    execute format('create trigger %I_tocar before update on %I for each row execute function tocar_atualizado_em()', t, t);
  end loop;
end $$;
