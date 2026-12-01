-- Documentos para o órgão no Google Docs (dez/2026): um documento por tipo (esclarecimento / impugnação) por participação.
-- gdoc_status: aguardando_texto (robô redigindo) → criando (n8n criando no Google) → ok | erro
alter table interacoes add column if not exists gdoc_status text;
alter table interacoes add column if not exists gdoc_id text;
alter table interacoes add column if not exists gdoc_url text;
alter table interacoes add column if not exists gdoc_erro text;
alter table interacoes add column if not exists gdoc_em timestamptz;
alter table interacoes add column if not exists achados_hash text;
create table if not exists configuracoes (
  chave text primary key,
  valor text not null,
  atualizado_em timestamptz not null default now()
);
