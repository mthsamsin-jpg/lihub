-- APLICADO em 18/12/2026 (produção). Limpeza mensal dos aceites com mais de 5 anos
-- (mesmo modelo da retenção de 90 dias do robo_eventos). Dia 1, 06:00 UTC.
select cron.schedule('consentimentos_retencao_5anos', '0 6 1 * *', $$select public.limpar_consentimentos_vencidos()$$);
-- ROLLBACK: select cron.unschedule('consentimentos_retencao_5anos');
