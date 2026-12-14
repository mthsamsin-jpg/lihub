-- CONFORMIDADE LGPD · NÃO APLICADA. Aplicar só no Ponto de parada 2, com OK do dono.
-- Aditiva e idempotente: só ACRESCENTA colunas/tabela. Nada é apagado.
-- Copyright (c) 2026 LicitaHub. Todos os direitos reservados.
begin;

-- 1) Aceites com prova: IP e navegador (Marco Civil art. 15 / LGPD art. 8º §2º).
alter table public.consentimentos add column if not exists ip text check (ip is null or char_length(ip) <= 64);
alter table public.consentimentos add column if not exists user_agent text check (user_agent is null or char_length(user_agent) <= 300);

-- 2) Prova do aceite de cookies (visitante sem login: sem user_id). Só o servidor grava.
create table if not exists public.consentimentos_cookies (
  id          bigint generated always as identity primary key,
  versao      text not null check (char_length(versao) between 1 and 40),
  funcional   boolean not null default false,
  analise     boolean not null default false,
  marketing   boolean not null default false,
  ip          text check (ip is null or char_length(ip) <= 64),
  user_agent  text check (user_agent is null or char_length(user_agent) <= 300),
  criado_em   timestamptz not null default now()
);
alter table public.consentimentos_cookies enable row level security;
-- Sem policy de propósito: ninguém do navegador lê nem grava; só o servidor (service_role).

commit;

-- ROLLBACK (desfaz tudo acima):
-- begin;
-- drop table if exists public.consentimentos_cookies;
-- alter table public.consentimentos drop column if exists user_agent;
-- alter table public.consentimentos drop column if exists ip;
-- commit;
