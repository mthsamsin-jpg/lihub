-- Etapas 4/5 do robô: faixa plausível da leitura e limite de lances por minuto, POR ITEM.
-- Aditiva e idempotente (colunas nulas = padrão do código: faixa 30–150%, 6 lances/min).
alter table public.robo_itens add column if not exists faixa_min_pct numeric(5, 2);
alter table public.robo_itens add column if not exists faixa_max_pct numeric(6, 2);
alter table public.robo_itens add column if not exists max_lances_minuto int;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'robo_itens_faixa_valida') then
    alter table public.robo_itens add constraint robo_itens_faixa_valida check (
      (faixa_min_pct is null or (faixa_min_pct > 0 and faixa_min_pct < 100))
      and (faixa_max_pct is null or (faixa_max_pct > 100 and faixa_max_pct <= 1000))
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'robo_itens_lances_minuto_valido') then
    alter table public.robo_itens add constraint robo_itens_lances_minuto_valido check (max_lances_minuto is null or max_lances_minuto between 1 and 30);
  end if;
end $$;

comment on column public.robo_itens.faixa_min_pct is 'Leitura: valor da praça abaixo deste % da proposta/teto = implausível (padrão 30).';
comment on column public.robo_itens.faixa_max_pct is 'Leitura: valor da praça acima deste % da proposta/teto = implausível (padrão 150).';
comment on column public.robo_itens.max_lances_minuto is 'Executor: máximo de lances do robô por minuto neste item (padrão 6).';
