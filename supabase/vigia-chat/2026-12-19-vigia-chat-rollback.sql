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
drop table if exists public.vigia_mensagens;
drop table if exists public.vigia_pregoes;
drop table if exists public.vigia_telegram_codigos;
drop table if exists public.vigia_telegram_contatos;
drop table if exists public.vigia_sinais;
drop table if exists public.vigia_config;
commit;
