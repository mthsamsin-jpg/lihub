-- =============================================================================
-- Uso LicitaHub · Vigia do Chat (somente leitura do chat do pregão + avisos)
-- Só cria coisas novas, todas com nome vigia_*. Não altera nenhuma tabela que já existia.
-- A tarefa que apaga dados nasce DESLIGADA (ver 2026-12-19-tarefas.sql).
-- Idempotente. Volta atrás com 2026-12-19-vigia-chat-rollback.sql.
--
-- Quem acessa: o navegador só LÊ, e só da própria organização (RLS). Toda gravação
-- passa pelo servidor. Contato e código do Telegram não são visíveis no navegador.
-- =============================================================================
begin;

create table if not exists public.vigia_config (
  organizacao_id  uuid primary key references public.organizacoes (id) on delete cascade,
  ligado          boolean not null default false,          -- só o dono da plataforma liga
  palavras        text[] not null default '{}' check (cardinality(palavras) <= 50),
  ignorar         text[] not null default '{}' check (cardinality(ignorar) <= 50),
  email_principal text check (email_principal is null or char_length(email_principal) <= 254),
  email_segundo   text check (email_segundo is null or char_length(email_segundo) <= 254),
  atualizado_em   timestamptz not null default now()
);

create table if not exists public.vigia_pregoes (
  id                  uuid primary key default gen_random_uuid(),
  organizacao_id      uuid not null references public.organizacoes (id) on delete cascade,
  empresa_id          uuid not null,
  portal              text not null check (portal in ('comprasnet', 'bll')),
  ref                 text not null check (char_length(ref) between 1 and 400),
  link                text not null check (link ~ '^https://' and char_length(link) <= 1000),
  titulo              text check (titulo is null or char_length(titulo) <= 200),
  numeros             text[] not null default '{}' check (cardinality(numeros) <= 10), -- "fornecedor 12" nesta disputa
  origem              text not null default 'manual' check (origem in ('manual', 'proposta')),
  situacao            text not null default 'vigiando' check (situacao in ('vigiando', 'encerrado')),
  em_sessao           boolean not null default false,
  ultimo_sinal        timestamptz,                          -- o robô do PC falou com o servidor
  ultima_leitura_boa  timestamptz,                          -- o chat foi lido de verdade
  leitura_confirmada  boolean not null default false,       -- o leitor garante que abriu o chat (e não só a sala)
  falhas              int not null default 0,
  ultima_falha        text check (ultima_falha is null or char_length(ultima_falha) <= 200),
  criado_por          uuid references auth.users (id) on delete set null,
  criado_em           timestamptz not null default now(),
  encerrado_em        timestamptz,
  check ((situacao = 'encerrado') = (encerrado_em is not null)),
  unique (organizacao_id, empresa_id, portal, ref),
  unique (id, organizacao_id),
  foreign key (empresa_id, organizacao_id) references public.empresas (id, organizacao_id) on delete cascade
);
create index if not exists vigia_pregoes_ref_idx on public.vigia_pregoes (organizacao_id, portal, ref) where situacao = 'vigiando';

-- Mensagens lidas pelo vigia. Tabela só dele: nenhuma tabela que já existia é alterada.
create table if not exists public.vigia_mensagens (
  id               bigint generated always as identity primary key,
  organizacao_id   uuid not null references public.organizacoes (id) on delete cascade,
  vigia_pregao_id  uuid not null,
  hash             text not null check (hash ~ '^[0-9a-f]{64}$'),  -- evita gravar a mesma mensagem duas vezes
  autor            text check (autor is null or char_length(autor) <= 200),
  lote             text check (lote is null or char_length(lote) <= 40),
  texto            text not null check (char_length(texto) between 1 and 4000),
  horario_portal   text check (horario_portal is null or char_length(horario_portal) <= 40),
  lida_em          timestamptz not null default now(),            -- quando NÓS lemos no portal
  nivel            text not null check (nivel in ('URGENTE', 'ATENCAO', 'INFORMATIVO')),
  motivos          text[] not null default '{}',
  relevante        boolean not null default false,
  prazo_em         timestamptz,
  prazo_texto      text check (prazo_texto is null or char_length(prazo_texto) <= 60),
  alertada_em      timestamptz,
  unique (vigia_pregao_id, hash),
  foreign key (vigia_pregao_id, organizacao_id) references public.vigia_pregoes (id, organizacao_id) on delete cascade
);
create index if not exists vigia_mensagens_lista_idx on public.vigia_mensagens (vigia_pregao_id, id desc);

create table if not exists public.vigia_avisos (
  id               uuid primary key default gen_random_uuid(),
  organizacao_id   uuid not null references public.organizacoes (id) on delete cascade,
  vigia_pregao_id  uuid not null,
  mensagem_id      bigint references public.vigia_mensagens (id) on delete cascade,
  tipo             text not null check (tipo in ('mensagem', 'parou', 'sinal')),
  nivel            text not null check (nivel in ('URGENTE', 'ATENCAO')),
  texto            text not null check (char_length(texto) between 1 and 1500),
  criado_em        timestamptz not null default now(),
  tentativas       int not null default 0 check (tentativas between 0 and 10),
  proximo_em       timestamptz default now(),               -- null = não há mais envio
  visto_em         timestamptz,
  visto_por        uuid references auth.users (id) on delete set null,
  segundo_em       timestamptz,                             -- quando o segundo contato foi avisado
  canais           jsonb not null default '{}'::jsonb,      -- { telegram: 'ok', email: 'pendente' }
  foreign key (vigia_pregao_id, organizacao_id) references public.vigia_pregoes (id, organizacao_id) on delete cascade
);
create index if not exists vigia_avisos_fila_idx on public.vigia_avisos (proximo_em) where proximo_em is not null and visto_em is null;
create index if not exists vigia_avisos_org_idx on public.vigia_avisos (organizacao_id, criado_em desc);
create unique index if not exists vigia_avisos_mensagem_uq on public.vigia_avisos (mensagem_id) where mensagem_id is not null;
-- Um só aviso aberto de "parou de ler" / "sem sinal" por pregão.
create unique index if not exists vigia_avisos_saude_uq on public.vigia_avisos (vigia_pregao_id, tipo) where tipo <> 'mensagem' and visto_em is null;

-- Telegram: só o número da conversa; do código, só o hash.
create table if not exists public.vigia_telegram_contatos (
  organizacao_id  uuid not null references public.organizacoes (id) on delete cascade,
  papel           text not null check (papel in ('principal', 'segundo')),
  chat_id         bigint not null,
  criado_em       timestamptz not null default now(),
  primary key (organizacao_id, papel)
);
create table if not exists public.vigia_telegram_codigos (
  hash            text primary key check (hash ~ '^[0-9a-f]{64}$'),
  organizacao_id  uuid not null references public.organizacoes (id) on delete cascade,
  papel           text not null check (papel in ('principal', 'segundo')),
  valido_ate      timestamptz not null,
  usado_em        timestamptz
);

-- Sinal de vida do próprio servidor (quem manda os avisos).
create table if not exists public.vigia_sinais (
  nome  text primary key check (char_length(nome) <= 40),
  em    timestamptz not null default now()
);

-- --- Segurança ---------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['vigia_config', 'vigia_pregoes', 'vigia_mensagens', 'vigia_avisos', 'vigia_telegram_contatos', 'vigia_telegram_codigos', 'vigia_sinais'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
  foreach t in array array['vigia_config', 'vigia_pregoes', 'vigia_mensagens', 'vigia_avisos'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_membros_leem', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.eh_membro(organizacao_id))', t || '_membros_leem', t);
  end loop;
end $$;

-- --- Vigia do vigia: roda dentro do banco, fora do servidor do site ------------
-- Pregão em sessão sem sinal do robô, ou servidor de avisos sem sinal: cria o aviso.
create or replace function public.vigia_conferir_sinais(p_limite interval default interval '90 seconds')
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare n int;
begin
  with servidor as (
    select coalesce((select em from public.vigia_sinais where nome = 'avisador'), '-infinity'::timestamptz) < now() - p_limite as parado
  ), novos as (
    insert into public.vigia_avisos (organizacao_id, vigia_pregao_id, tipo, nivel, texto)
    select p.organizacao_id, p.id, 'sinal', 'URGENTE',
      case when coalesce(p.ultimo_sinal, p.criado_em) < now() - p_limite
        then 'SEM SINAL do robô do PC durante a sessão. Último sinal: '
          || coalesce(to_char(p.ultimo_sinal at time zone 'America/Sao_Paulo', 'DD/MM/YYYY "às" HH24:MI:SS'), 'nenhum')
          || '. Olhe o chat direto no portal.'
        else 'O servidor de avisos parou de dar sinal durante a sessão. Olhe o chat direto no portal.' end
    from public.vigia_pregoes p
    join public.vigia_config c on c.organizacao_id = p.organizacao_id and c.ligado
    cross join servidor s
    where p.situacao = 'vigiando' and p.em_sessao
      and (coalesce(p.ultimo_sinal, p.criado_em) < now() - p_limite or s.parado)
      -- Já visto nos últimos 10 minutos: não repete a cada minuto.
      and not exists (select 1 from public.vigia_avisos a where a.vigia_pregao_id = p.id and a.tipo = 'sinal' and (a.visto_em is null or a.visto_em > now() - interval '10 minutes'))
    on conflict do nothing
    returning 1
  )
  select count(*) into n from novos;
  return n;
end $$;

-- --- LGPD: 90 dias depois do encerramento, apaga pregão, mensagens e avisos ------
create or replace function public.vigia_limpar()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare n int;
begin
  -- Esquecido aberto: 180 dias sem leitura nem sinal = encerrado (os 90 dias começam a contar).
  update public.vigia_pregoes set situacao = 'encerrado', encerrado_em = now(), em_sessao = false
   where situacao = 'vigiando' and greatest(criado_em, ultimo_sinal, ultima_leitura_boa) < now() - interval '180 days';
  delete from public.vigia_telegram_codigos where valido_ate < now() - interval '1 day';
  delete from public.vigia_pregoes where situacao = 'encerrado' and encerrado_em < now() - interval '90 days';
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.vigia_conferir_sinais(interval), public.vigia_limpar() from public, anon, authenticated;
grant execute on function public.vigia_conferir_sinais(interval), public.vigia_limpar() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('vigia_chat_sinais', '* * * * *', 'select public.vigia_conferir_sinais()');
    -- Apaga dados: nasce desligada, na mesma transação. Só liga depois da contagem (2026-12-19-tarefas.sql).
    perform cron.alter_job(cron.schedule('vigia_chat_limpeza_90d', '30 6 * * *', 'select public.vigia_limpar()'), active := false);
  end if;
end $$;

commit;
