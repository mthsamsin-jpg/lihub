-- =============================================================================
-- Robô Turbo 2.0 · vínculo Cadastro de Fornecedor <-> robô <-> credencial (29/11/2026)
--   robo_itens.empresa_id         empresa que disputa o item (mesma organização)
--   robo_sessoes.empresa_id       empresa da sessão real
--   robo_sessoes.empresa_snapshot foto da empresa e da credencial ao conectar
--                                 (CNPJ, razão social, porte, situação da credencial,
--                                  declaracao_me_epp sempre false). Gravada só pelo servidor.
-- Precisa do atualizar-modo-real.sql antes. Pode rodar mais de uma vez.
-- =============================================================================

alter table public.robo_itens add column if not exists empresa_id uuid;
alter table public.robo_itens drop constraint if exists robo_itens_empresa_fk;
-- Chave composta: a empresa precisa ser da MESMA organização do item.
alter table public.robo_itens add constraint robo_itens_empresa_fk
  foreign key (empresa_id, organizacao_id) references public.empresas (id, organizacao_id) on delete set null (empresa_id);

alter table public.robo_sessoes add column if not exists empresa_id uuid;
alter table public.robo_sessoes add column if not exists empresa_snapshot jsonb;
alter table public.robo_sessoes drop constraint if exists robo_sessoes_empresa_fk;
alter table public.robo_sessoes add constraint robo_sessoes_empresa_fk
  foreign key (empresa_id, organizacao_id) references public.empresas (id, organizacao_id) on delete set null (empresa_id);
alter table public.robo_sessoes drop constraint if exists robo_sessoes_empresa_snapshot;
alter table public.robo_sessoes add constraint robo_sessoes_empresa_snapshot
  check (empresa_snapshot is null or (jsonb_typeof(empresa_snapshot) = 'object'
         and pg_column_size(empresa_snapshot) <= 8192
         and coalesce((empresa_snapshot ->> 'declaracao_me_epp')::boolean, false) = false));

-- Snapshot coerente: sessão com empresa sempre tem a foto, e a foto tem CNPJ completo.
alter table public.robo_sessoes drop constraint if exists robo_sessoes_empresa_snapshot_coerente;
alter table public.robo_sessoes add constraint robo_sessoes_empresa_snapshot_coerente
  check ((empresa_id is null or empresa_snapshot is not null)
         and (empresa_snapshot is null or (empresa_snapshot ->> 'cnpj') ~ '^[0-9A-Z]{12}[0-9]{2}$'));

-- Índices das chaves estrangeiras (exclusão de empresa e filtros por fornecedor).
create index if not exists robo_itens_empresa_idx on public.robo_itens (empresa_id) where empresa_id is not null;
create index if not exists robo_sessoes_empresa_idx on public.robo_sessoes (empresa_id) where empresa_id is not null;

notify pgrst, 'reload schema';
