-- Fase 2 (estratégia): modos de redução do lance no Robô Turbo 2.0.
--   reducao_tipo  'minima'    = cobre pelo decremento (comportamento atual)
--                 'percentual'= cobre por uma % do melhor lance (mínimo o decremento)
--                 'valor_fixo'= cobre por um valor fixo em reais (mínimo o decremento)
--   reducao_valor % ou reais, conforme o tipo (nulo = usa o decremento)
-- O decremento continua sendo o passo MÍNIMO legal; a redução só deixa o robô
-- cobrir de forma mais agressiva. Piso e teto seguem travando tudo.
-- Espelhado em schema.sql (tabela robo_itens).

alter table public.robo_itens
  add column if not exists reducao_tipo text not null default 'minima'
    check (reducao_tipo in ('minima', 'percentual', 'valor_fixo')),
  add column if not exists reducao_valor numeric(18, 2)
    check (reducao_valor is null or reducao_valor > 0);
-- O grant de update em robo_itens (tabela toda) já cobre as colunas novas.
