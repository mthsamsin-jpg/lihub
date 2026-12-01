-- =============================================================================
-- Uso LicitaHub · Robô Turbo 2.0: histórico de ações (Parte 3 da evolução)
--   robo_acoes   quem fez o quê e quando (iniciar, pausar, mudar piso/teto,
--                ler mensagens, silenciar o som, disputa encerrada), com antes/depois.
-- Só acrescenta (append-only): membros da organização gravam e leem; ninguém
-- altera nem apaga pelo site. O user_id é sempre o de quem está logado.
-- Rode no Supabase: SQL Editor > New query > cole tudo > Run. Pode rodar de novo.
-- (O schema.sql completo já inclui isto.)
-- =============================================================================

create table if not exists public.robo_acoes (
  id              bigint generated always as identity primary key,
  organizacao_id  uuid not null references public.organizacoes (id) on delete cascade,
  user_id         uuid default auth.uid() references auth.users (id) on delete set null,
  -- Item do robô (quando a ação é de um item); o item pode ser apagado depois.
  robo_item_id    uuid references public.robo_itens (id) on delete set null,
  -- Referência livre da disputa (id do item, "portal:pregão"...), para não perder o rastro.
  disputa_ref     text check (disputa_ref is null or char_length(disputa_ref) <= 120),
  origem          text not null default 'usuario' check (origem in ('usuario', 'sistema')),
  acao            text not null check (acao ~ '^[a-z_]{1,60}$'),
  antes           jsonb check (antes is null or pg_column_size(antes) <= 4000),
  depois          jsonb check (depois is null or pg_column_size(depois) <= 4000),
  criado_em       timestamptz not null default now()
);
create index if not exists robo_acoes_org_idx on public.robo_acoes (organizacao_id, criado_em desc);
create index if not exists robo_acoes_item_idx on public.robo_acoes (robo_item_id) where robo_item_id is not null;

alter table public.robo_acoes enable row level security;
drop policy if exists robo_acoes_membros_leem on public.robo_acoes;
create policy robo_acoes_membros_leem on public.robo_acoes for select to authenticated
  using (public.eh_membro(organizacao_id));
drop policy if exists robo_acoes_membros_registram on public.robo_acoes;
create policy robo_acoes_membros_registram on public.robo_acoes for insert to authenticated
  with check (public.eh_membro(organizacao_id) and user_id = (select auth.uid()));
revoke update, delete, truncate on public.robo_acoes from anon, authenticated;
revoke all on public.robo_acoes from anon;
grant select, insert on public.robo_acoes to authenticated;
