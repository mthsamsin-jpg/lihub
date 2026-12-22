-- Uso LicitaHub · Vigia do Chat: a tarefa que apaga dados. Três blocos; rode um de cada vez.
-- Comando exato da tarefa: select public.vigia_limpar()
-- Ela só toca em vigia_pregoes e vigia_telegram_codigos. Junto com o pregão apagado saem, pelo vínculo,
-- as linhas dele em vigia_mensagens e vigia_avisos. Nenhuma outra tabela aponta para essas.

-- 1) CONTAR o que seria apagado ou encerrado agora (não apaga nada). Mesmas condições da função.
with p as (select id from public.vigia_pregoes where situacao = 'encerrado' and encerrado_em < now() - interval '90 days')
select (select count(*) from p) as pregoes,
       (select count(*) from public.vigia_mensagens where vigia_pregao_id in (select id from p)) as mensagens,
       (select count(*) from public.vigia_avisos where vigia_pregao_id in (select id from p)) as avisos,
       (select count(*) from public.vigia_telegram_codigos where valido_ate < now() - interval '1 day') as codigos,
       (select count(*) from public.vigia_pregoes where situacao = 'vigiando' and greatest(criado_em, ultimo_sinal, ultima_leitura_boa) < now() - interval '180 days') as seriam_encerrados;

-- 2) LIGAR a tarefa (só se a contagem acima deu o esperado).
select cron.alter_job(jobid, active := true) from cron.job where jobname = 'vigia_chat_limpeza_90d';

-- 3) DESLIGAR de novo.
select cron.alter_job(jobid, active := false) from cron.job where jobname = 'vigia_chat_limpeza_90d';
