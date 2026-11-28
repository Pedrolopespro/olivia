-- E3 · relatórios gerados (registro da exportação)
create table relatorios (
  id uuid primary key default gen_random_uuid(),
  participacao_id uuid references participacoes(id),
  investimento_id uuid,
  tipo text not null,
  destinatario text,
  campos jsonb not null default '{}'::jsonb,
  versao_edital int,
  gerado_por uuid references usuarios(id),
  gerado_em timestamptz not null default now()
);

-- E4 · investidores e investimentos (par único investidor + participação; dinheiro em centavos)
create table investidores (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('Pessoa física','Pessoa jurídica')),
  nome text not null,
  documento text,
  email text, telefone text, obs text,
  arquivado boolean not null default false,
  excluido_em timestamptz,
  versao int not null default 1,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index investidores_doc_uq on investidores (documento) where documento is not null and excluido_em is null;

create table investimentos (
  id uuid primary key default gen_random_uuid(),
  investidor_id uuid not null references investidores(id),
  participacao_id uuid not null references participacoes(id),
  valor_centavos bigint not null check (valor_centavos > 0),
  situacao text not null check (situacao in ('Em avaliação','Aporte confirmado','Encerrado','Revertido')),
  data_aporte date,
  data_reversao date,
  motivo text,
  material text, material_url text,
  proximo_retorno date, apresentado_em date,
  versao int not null default 1,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (investidor_id, participacao_id),
  check (situacao <> 'Aporte confirmado' or data_aporte is not null),
  check (situacao <> 'Revertido' or (data_reversao is not null and data_aporte is not null and data_reversao >= data_aporte and nullif(trim(motivo),'') is not null))
);
create index investimentos_part_idx on investimentos (participacao_id);
alter table relatorios add constraint relatorios_inv_fk foreign key (investimento_id) references investimentos(id);

do $$ declare t text; begin
  foreach t in array array['investidores','investimentos'] loop
    execute format('create trigger %I_tocar before update on %I for each row execute function tocar_atualizado_em()', t, t);
  end loop;
end $$;
