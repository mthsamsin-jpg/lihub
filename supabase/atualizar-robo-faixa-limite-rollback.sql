-- Rollback (exporte antes: select id, faixa_min_pct, faixa_max_pct, max_lances_minuto from robo_itens where coalesce(faixa_min_pct, faixa_max_pct, max_lances_minuto) is not null).
alter table public.robo_itens drop constraint if exists robo_itens_faixa_valida;
alter table public.robo_itens drop constraint if exists robo_itens_lances_minuto_valido;
alter table public.robo_itens drop column if exists faixa_min_pct;
alter table public.robo_itens drop column if exists faixa_max_pct;
alter table public.robo_itens drop column if exists max_lances_minuto;
