-- Robô Turbo 2.0 alimentado pela proposta (03/12/2026): o item guarda o link do processo,
-- a data/hora da disputa e se o PISO foi confirmado pela pessoa (sem isso, nenhum lance).
alter table public.robo_itens add column if not exists link_processo text check (link_processo is null or char_length(link_processo) <= 600);
alter table public.robo_itens add column if not exists disputa_em timestamptz;
alter table public.robo_itens add column if not exists piso_confirmado boolean not null default false;
comment on column public.robo_itens.piso_confirmado is 'O usuário confirmou o piso (menor valor aceito). Sem isso o robô não dá lances.';
