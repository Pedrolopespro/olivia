-- F2 · imagens: arquivos enviados (guardados em /data/imagens), logo de cliente, foto de investidor, logo de órgão, capas das páginas
create table if not exists imagens (
  id uuid primary key,
  arquivo text not null unique,
  tipo text not null check (tipo in ('image/png','image/jpeg','image/webp')),
  bytes int not null check (bytes > 0),
  enviado_por uuid references usuarios(id),
  criado_em timestamptz not null default now()
);
alter table clientes add column if not exists logo_url text check (logo_url is null or logo_url ~ '^/imagens/[0-9a-f-]{36}\.(png|jpg|webp)$');
alter table investidores add column if not exists foto_url text check (foto_url is null or foto_url ~ '^/imagens/[0-9a-f-]{36}\.(png|jpg|webp)$');
create table if not exists orgaos_logos (
  chave text primary key,
  nome text not null,
  logo_url text check (logo_url is null or logo_url ~ '^/imagens/[0-9a-f-]{36}\.(png|jpg|webp)$'),
  atualizado_em timestamptz not null default now()
);
create table if not exists capas (
  slot text primary key check (slot ~ '^[a-z0-9-]{2,40}$'),
  imagem_url text check (imagem_url is null or imagem_url ~ '^/imagens/[0-9a-f-]{36}\.(png|jpg|webp)$'),
  atualizado_em timestamptz not null default now()
);
