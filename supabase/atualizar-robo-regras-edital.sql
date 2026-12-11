-- Etapa 3 (robô): regras do EDITAL por item, que sobrescrevem a regra do portal só com fonte.
-- Aditiva e idempotente: só ADICIONA uma coluna (nula por padrão). Nada é apagado.
-- Formato: { "tempo_entre_lances_proprios": { "valor": 3, "fonte": "Edital, item 7.5" }, ... }
alter table public.robo_itens add column if not exists regras_edital jsonb;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'robo_itens_regras_edital_objeto') then
    alter table public.robo_itens add constraint robo_itens_regras_edital_objeto
      check (regras_edital is null or jsonb_typeof(regras_edital) = 'object');
  end if;
end $$;

comment on column public.robo_itens.regras_edital is
  'Regras do edital por item (sobrescrevem o catálogo do portal só com "fonte"). Política interna fica em intervalo_seg.';
