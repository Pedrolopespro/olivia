-- Logo do órgão automático (Wikidata/Commons): de onde veio o logo e quando o órgão foi procurado.
alter table orgaos_logos add column if not exists fonte text;
create table if not exists orgaos_logo_busca (
  chave text primary key,
  tentado_em timestamptz not null default now(),
  resultado text not null
);
