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

-- 3) Excluir a conta NÃO apaga a prova dos aceites (guarda por 5 anos, LGPD art. 16, I e II):
--    o vínculo com a conta some (user_id vira null) e fica só tipo, versão, aceito, data, IP e navegador.
--    A tabela nunca teve nome nem e-mail.
alter table public.consentimentos add column if not exists conta_excluida_em timestamptz;
alter table public.consentimentos alter column user_id drop not null;
alter table public.consentimentos drop constraint if exists consentimentos_user_id_fkey;
alter table public.consentimentos add constraint consentimentos_user_id_fkey
  foreign key (user_id) references auth.users (id) on delete set null;

create or replace function public.anonimizar_consentimentos() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.consentimentos set conta_excluida_em = now() where user_id = old.id;
  return old;
end $$;
drop trigger if exists anonimizar_consentimentos on auth.users;
create trigger anonimizar_consentimentos before delete on auth.users
  for each row execute function public.anonimizar_consentimentos();

-- Apaga de vez o que passou de 5 anos (rodar 1x por mês; só o servidor).
create or replace function public.limpar_consentimentos_vencidos() returns integer
language sql security definer set search_path = public as $$
  with a as (delete from public.consentimentos where user_id is null and conta_excluida_em < now() - interval '5 years' returning 1),
       b as (delete from public.consentimentos_cookies where criado_em < now() - interval '5 years' returning 1)
  select (select count(*) from a)::int + (select count(*) from b)::int;
$$;
revoke all on function public.limpar_consentimentos_vencidos() from public, anon, authenticated;

commit;

-- ROLLBACK (desfaz tudo acima):
-- begin;
-- drop trigger if exists anonimizar_consentimentos on auth.users;
-- drop function if exists public.anonimizar_consentimentos();
-- drop function if exists public.limpar_consentimentos_vencidos();
-- delete from public.consentimentos where user_id is null;  -- (só se aceitar perder a prova das contas já excluídas)
-- alter table public.consentimentos drop constraint if exists consentimentos_user_id_fkey;
-- alter table public.consentimentos add constraint consentimentos_user_id_fkey foreign key (user_id) references auth.users (id) on delete cascade;
-- alter table public.consentimentos alter column user_id set not null;
-- alter table public.consentimentos drop column if exists conta_excluida_em;
-- drop table if exists public.consentimentos_cookies;
-- alter table public.consentimentos drop column if exists user_agent;
-- alter table public.consentimentos drop column if exists ip;
-- commit;
