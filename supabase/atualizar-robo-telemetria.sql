-- Etapa 1 (robô à prova de falhas): telemetria estruturada por ciclo de decisão.
-- Só ADICIONA (tabela nova, índices, RLS de leitura). Idempotente. Rollback: atualizar-robo-telemetria-rollback.sql
-- Nenhum segredo entra aqui: texto_bruto e resposta_portal_bruta são sanitizados no worker.

create table if not exists public.robo_eventos (
  id                     bigint generated always as identity primary key,
  ts                     timestamptz not null default now(),
  organizacao_id         uuid not null references public.organizacoes (id) on delete cascade,
  sessao_id              uuid references public.robo_sessoes (id) on delete set null,
  robo_item_id           uuid references public.robo_itens (id) on delete set null,
  portal                 text check (portal is null or char_length(portal) <= 40),
  pregao                 text check (pregao is null or char_length(pregao) <= 120),
  item                   text check (item is null or char_length(item) <= 40),
  modo                   text check (modo is null or modo in ('sombra', 'assistido', 'automatico', 'simulador', 'monitorar', 'lances')),
  estado_antes           text check (estado_antes is null or char_length(estado_antes) <= 40),
  estado_depois          text check (estado_depois is null or char_length(estado_depois) <= 40),
  fase_sala              text check (fase_sala is null or char_length(fase_sala) <= 40),
  texto_bruto_lido       text check (texto_bruto_lido is null or char_length(texto_bruto_lido) <= 500),
  seletor_usado          text check (seletor_usado is null or char_length(seletor_usado) <= 200),
  valor_lido             numeric(18, 2),
  confianca              text check (confianca is null or confianca in ('alta', 'media', 'baixa', 'nula')),
  regra_aplicada         text check (regra_aplicada is null or char_length(regra_aplicada) <= 200),
  decisao                text check (decisao is null or char_length(decisao) <= 40),
  motivo                 text check (motivo is null or char_length(motivo) <= 500),
  valor_calculado        numeric(18, 2),
  id_comando             text check (id_comando is null or char_length(id_comando) <= 64),
  token_fencing          bigint,
  resposta_portal_bruta  text check (resposta_portal_bruta is null or char_length(resposta_portal_bruta) <= 1000),
  categoria_recusa       text check (categoria_recusa is null or char_length(categoria_recusa) <= 40),
  latencia_ms            integer check (latencia_ms is null or latencia_ms >= 0),
  tentativa_n            integer check (tentativa_n is null or tentativa_n >= 0),
  lease_owner            text check (lease_owner is null or char_length(lease_owner) <= 64),
  versao_robo            text check (versao_robo is null or char_length(versao_robo) <= 20),
  flags                  jsonb not null default '{}'::jsonb
);

create index if not exists robo_eventos_sessao_idx on public.robo_eventos (sessao_id, id);
create index if not exists robo_eventos_item_idx on public.robo_eventos (robo_item_id, id);
create index if not exists robo_eventos_org_ts_idx on public.robo_eventos (organizacao_id, ts desc);

alter table public.robo_eventos enable row level security;

-- Membros da organização só LEEM; só o servidor (service role) escreve.
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'robo_eventos' and policyname = 'robo_eventos_membros_leem') then
    create policy robo_eventos_membros_leem on public.robo_eventos for select to authenticated
      using (public.eh_membro(organizacao_id));
  end if;
end $$;
-- RLS não cobre TRUNCATE: revoga tudo que não é leitura; anon fica sem nada.
revoke insert, update, delete, truncate, references, trigger on public.robo_eventos from anon, authenticated;
revoke all on public.robo_eventos from anon;
grant select on public.robo_eventos to authenticated;

-- Retenção de 90 dias (pg_cron): todo dia às 07:00 UTC (04:00 de Brasília, fora de horário
-- de pregão) apaga SÓ eventos de telemetria com mais de 90 dias. Nenhuma outra tabela.
create extension if not exists pg_cron;
do $$
begin
  if not exists (select 1 from cron.job where jobname = 'robo_eventos_retencao_90d') then
    perform cron.schedule('robo_eventos_retencao_90d', '0 7 * * *',
      $job$delete from public.robo_eventos where ts < now() - interval '90 days'$job$);
  end if;
end $$;
