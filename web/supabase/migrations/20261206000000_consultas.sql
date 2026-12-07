-- Auditoria das consultas feitas na plataforma (ver docs/decisoes.md, D-001).
-- Guarda só o que a aplicação produziu: texto digitado, identificação e veredito.
-- Nenhum dado de ativo do Databricks é copiado para cá.

create table if not exists public.consultas (
  id bigint generated always as identity primary key,
  criado_em timestamptz not null default now(),
  usuario_id uuid references auth.users (id) on delete set null,
  texto text not null check (char_length(texto) between 1 and 200),
  classe text,
  ativo_id text,
  ativo_nome text,
  veredito text check (veredito in ('RECOMENDA', 'RECOMENDA_COM_CONDICAO', 'NAO_RECOMENDA')),
  objetivo text,
  regras_decisivas text[] not null default '{}',
  duracao_ms integer not null,
  erro text
);

create index if not exists consultas_criado_em_idx on public.consultas (criado_em desc);

-- Só o servidor (chave secreta, que ignora RLS) grava e lê. Nenhum acesso direto do navegador.
alter table public.consultas enable row level security;
