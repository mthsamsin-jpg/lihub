-- Fase 1 (tempo real): eventos mais ricos no feed do Robô Turbo 2.0.
--   auction_live_bids.tipo  + 'decisao'  (transparência: por que o robô não cobre agora)
--   robo_sessoes.status     + 'reconectando'  (estado próprio durante o auto-healing)
-- Espelhado em schema.sql (nas tabelas auction_live_bids e robo_sessoes).

alter table public.auction_live_bids drop constraint if exists auction_live_bids_tipo_check;
alter table public.auction_live_bids add constraint auction_live_bids_tipo_check
  check (tipo in ('lance', 'fase', 'mensagem', 'status', 'alerta', 'decisao'));

alter table public.robo_sessoes drop constraint if exists robo_sessoes_status_check;
alter table public.robo_sessoes add constraint robo_sessoes_status_check
  check (status in ('iniciando', 'conectado', 'reconectando', 'pausado', 'erro', 'encerrada'));
