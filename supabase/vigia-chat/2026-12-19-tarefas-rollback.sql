-- Remove SÓ as 2 tarefas automáticas do Vigia do Chat. Não apaga dados nem tabelas. Pode rodar mais de uma vez.
select jobname, cron.unschedule(jobid) as removida
from cron.job
where jobname in ('vigia_chat_sinais', 'vigia_chat_limpeza_90d');
