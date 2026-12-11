-- Rollback da Etapa 3 (regras_edital). Antes: exporte a coluna (select id, regras_edital from robo_itens where regras_edital is not null).
alter table public.robo_itens drop constraint if exists robo_itens_regras_edital_objeto;
alter table public.robo_itens drop column if exists regras_edital;
