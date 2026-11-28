-- OLIVIA · esquema base (E0). Cada etapa acrescenta tabelas com "create table if not exists" (idempotente).
create extension if not exists pgcrypto;

create table if not exists usuarios (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  email text not null,
  senha_hash text not null,
  perfil text not null check (perfil in ('admin', 'operador')),
  foto_url text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index if not exists usuarios_email_uq on usuarios (lower(email));

create table if not exists sessoes (
  token_hash text primary key,
  usuario_id uuid not null references usuarios(id) on delete cascade,
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null,
  ip text
);
create index if not exists sessoes_usuario_idx on sessoes (usuario_id);

create table if not exists tentativas_login (
  id bigserial primary key,
  email text,
  ip text,
  sucesso boolean not null,
  em timestamptz not null default now()
);
create index if not exists tentativas_login_em_idx on tentativas_login (em);

-- Histórico (PRD §2): usuário ou origem, data/hora, ação e mudanças relevantes.
create table if not exists historico (
  id bigserial primary key,
  usuario_id uuid references usuarios(id),
  origem text not null default 'equipe',
  entidade text not null,
  entidade_id text,
  acao text not null,
  antes jsonb,
  depois jsonb,
  ip text,
  em timestamptz not null default now()
);
create index if not exists historico_ent_idx on historico (entidade, entidade_id);

