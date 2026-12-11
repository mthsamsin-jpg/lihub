-- Rollback da Etapa 1: remove SÓ o que a Etapa 1 criou (nenhuma tabela antiga é tocada).
-- Atenção: apaga os eventos de telemetria gravados desde a Etapa 1. Exporte antes se quiser guardar.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from cron.job where jobname = 'robo_eventos_retencao_90d') then
    perform cron.unschedule('robo_eventos_retencao_90d');
  end if;
end $$;
drop table if exists public.robo_eventos;
-- A extensão pg_cron fica instalada (pode ser usada por outros jobs); para removê-la: drop extension pg_cron;
