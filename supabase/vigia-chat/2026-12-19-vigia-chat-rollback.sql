-- Volta atrás a migração 2026-12-19-vigia-chat.sql.
-- ATENÇÃO: apaga pregões vigiados, mensagens lidas pelo vigia e avisos. Não toca em mais nada.
begin;
do $$
declare j text;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    for j in select jobname from cron.job where jobname in ('vigia_chat_sinais', 'vigia_chat_limpeza_90d') loop
      perform cron.unschedule(j);
    end loop;
  end if;
end $$;
drop function if exists public.vigia_conferir_sinais(interval);
drop function if exists public.vigia_limpar();
drop table if exists public.vigia_avisos;
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'chat_mensagens' and column_name = 'vigia_pregao_id') then
    delete from public.chat_mensagens where vigia_pregao_id is not null;
  end if;
end $$;
drop index if exists public.chat_mensagens_vigia_idx;
alter table public.chat_mensagens
  drop constraint if exists chat_mensagens_vigia_fk,
  drop column if exists vigia_pregao_id, drop column if exists lote, drop column if exists nivel, drop column if exists motivos,
  drop column if exists horario_portal, drop column if exists lida_em, drop column if exists prazo_em, drop column if exists prazo_texto;
drop table if exists public.vigia_pregoes;
drop table if exists public.vigia_telegram_codigos;
drop table if exists public.vigia_telegram_contatos;
drop table if exists public.vigia_sinais;
drop table if exists public.vigia_config;
commit;
