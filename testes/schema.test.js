// Testa supabase/schema.sql num PostgreSQL local (PGlite), sem precisar de
// conta no Supabase. Rode com: npm test
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';

const raiz = new URL('../', import.meta.url);
let db;
const ids = {};

// Executa uma consulta como um usuário logado (papel "authenticated").
async function como(userId, sql, params = []) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId]);
    await tx.exec('set local role authenticated');
    return tx.query(sql, params);
  });
}

// O cadastro exige telefone (WhatsApp): os usuários de teste ganham um, salvo se o teste disser outro.
async function criarUsuario(email, meta) {
  const r = await db.query(
    `insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`,
    [email, JSON.stringify({ telefone: '(11) 98765-4321', ...meta })],
  );
  return r.rows[0].id;
}

async function orgDe(userId) {
  const r = await db.query(`select organizacao_padrao_id as id from public.perfis where id = $1`, [userId]);
  return r.rows[0].id;
}

before(async () => {
  db = await PGlite.create({ extensions: { unaccent } });
  await db.exec(await readFile(new URL('testes/supabase-simulado.sql', raiz), 'utf8'));
  // Tabela de "outro sistema" no mesmo projeto: o esquema não pode mexer nela.
  await db.exec(`create table public.outro_sistema (id int primary key);
                 grant select, insert on public.outro_sistema to anon;`);
  const schema = await readFile(new URL('supabase/schema.sql', raiz), 'utf8');
  await db.exec(schema);
  await db.exec(schema); // precisa poder rodar duas vezes (idempotente)

  ids.a = await criarUsuario('ana@exemplo.com', {
    nome: 'Ana', empresa: 'Consultoria Ana',
    versao_termos: '2026-11', versao_privacidade: '2026-11', aceita_marketing: false,
  });
  ids.b = await criarUsuario('beto@exemplo.com', { nome: 'Beto' });
  ids.orgA = await orgDe(ids.a);
  ids.orgB = await orgDe(ids.b);
});

test('cadastro cria perfil, organização, papel de dono, etapas e consentimentos', async () => {
  const perfil = await db.query(`select nome from public.perfis where id = $1`, [ids.a]);
  assert.equal(perfil.rows[0].nome, 'Ana');

  const org = await db.query(`select nome, plano from public.organizacoes where id = $1`, [ids.orgA]);
  assert.deepEqual(org.rows[0], { nome: 'Consultoria Ana', plano: 'gratuito' });

  const papel = await db.query(`select papel from public.membros where user_id = $1`, [ids.a]);
  assert.equal(papel.rows[0].papel, 'dono');

  const etapas = await db.query(`select count(*)::int as n from public.kanban_etapas where organizacao_id = $1`, [ids.orgA]);
  assert.equal(etapas.rows[0].n, 7);

  const cons = await db.query(
    `select tipo, aceito from public.consentimentos where user_id = $1 order by tipo`, [ids.a]);
  assert.deepEqual(cons.rows, [
    { tipo: 'comunicacoes_marketing', aceito: false },
    { tipo: 'politica_privacidade', aceito: true },
    { tipo: 'termos_uso', aceito: true },
  ]);

  const nomeB = await db.query(`select o.nome from public.organizacoes o where o.id = $1`, [ids.orgB]);
  assert.equal(nomeB.rows[0].nome, 'Minha organização');
});

test('validação de CNPJ numérico e alfanumérico', async () => {
  const r = await db.query(`select
      public.cnpj_valido('11.222.333/0001-81') as numerico,
      public.cnpj_valido('12.ABC.345/01DE-35') as alfanumerico,
      public.cnpj_valido('11.222.333/0001-80') as dv_errado,
      public.cnpj_valido('00000000000000')     as repetido,
      public.cnpj_valido('123')                as curto`);
  assert.deepEqual(r.rows[0], {
    numerico: true, alfanumerico: true, dv_errado: false, repetido: false, curto: false,
  });
});

test('empresas: cada organização só enxerga as próprias (RLS)', async () => {
  const ins = await como(ids.a,
    `insert into public.empresas (organizacao_id, cnpj, razao_social, porte, uf)
     values ($1, '11.222.333/0001-81', 'Azul Suprimentos Ltda', 'EPP', 'SP') returning id, cnpj`,
    [ids.orgA]);
  ids.empresaA = ins.rows[0].id;
  assert.equal(ins.rows[0].cnpj, '11222333000181', 'CNPJ gravado sem pontuação');

  const vistoPorB = await como(ids.b, `select id from public.empresas`);
  assert.equal(vistoPorB.rows.length, 0);

  await assert.rejects(
    como(ids.b, `insert into public.empresas (organizacao_id, cnpj, razao_social)
                 values ($1, '12ABC34501DE35', 'Intrusa')`, [ids.orgA]),
    /row-level security/);

  await assert.rejects(
    como(ids.a, `insert into public.empresas (organizacao_id, cnpj, razao_social)
                 values ($1, '11222333000180', 'CNPJ inválido')`, [ids.orgA]),
    /check constraint/);
});

test('limite de empresas do plano e colunas protegidas', async () => {
  await como(ids.a, `insert into public.empresas (organizacao_id, cnpj, razao_social)
                     values ($1, '12ABC34501DE35', 'Empresa 2')`, [ids.orgA]);
  await como(ids.a, `insert into public.empresas (organizacao_id, cnpj, razao_social)
                     values ($1, '00000000000191', 'Empresa 3')`, [ids.orgA]);
  await assert.rejects(
    como(ids.a, `insert into public.empresas (organizacao_id, cnpj, razao_social)
                 values ($1, '06990590000123', 'Empresa 4')`, [ids.orgA]),
    /Limite de 3 empresa/);

  // o cliente não pode aumentar o próprio limite nem mudar de plano
  await assert.rejects(
    como(ids.a, `update public.organizacoes set limite_empresas = 999 where id = $1`, [ids.orgA]),
    /permission denied/);
  const ok = await como(ids.a, `update public.organizacoes set nome = 'Ana Licitações' where id = $1 returning nome`, [ids.orgA]);
  assert.equal(ok.rows[0].nome, 'Ana Licitações');
});

test('catálogo PNCP: leitura para todos, gravação só pelo sincronizador', async () => {
  await db.query(`insert into public.licitacoes
      (fonte, numero_controle_pncp, orgao_cnpj, orgao_razao_social, uf, municipio, ano_compra,
       sequencial_compra, modalidade_id, modalidade_nome, objeto, valor_estimado,
       data_publicacao, data_encerramento_proposta)
    values
      ('pncp', '46395000000139-1-000010/2026', '46395000000139', 'MUNICÍPIO DE SÃO PAULO', 'SP',
       'São Paulo', 2026, 10, 6, 'Pregão - Eletrônico',
       'MANUTENÇÃO PREVENTIVA E CORRETIVA DE APARELHOS DE AR-CONDICIONADO', 150000,
       now() - interval '2 days', now() + interval '10 days'),
      ('pncp', '01612092000123-1-000099/2026', '01612092000123', 'ESTADO DO RIO DE JANEIRO', 'RJ',
       'Rio de Janeiro', 2026, 99, 8, 'Dispensa',
       'Aquisição de notebooks para a secretaria de educação', 80000,
       now() - interval '1 day', now() + interval '5 days')`);

  // Busca em camadas: a que casa vem no topo (camada 1); a outra continua na lista, na base (camada 4).
  const busca = await como(ids.b,
    `select objeto, link_pncp, total, camada, total_camada from public.buscar_licitacoes(p_termo => 'manutencao de ar condicionado')`);
  assert.equal(busca.rows.length, 2);
  assert.equal(busca.rows[0].link_pncp, 'https://pncp.gov.br/app/editais/46395000000139/2026/10', 'busca sem acento encontra texto com acento');
  assert.deepEqual(busca.rows.map((r) => [r.camada, Number(r.total_camada)]), [[1, 1], [4, 1]]);
  assert.equal(Number(busca.rows[0].total), 2);

  const filtro = await como(ids.b,
    `select uf from public.buscar_licitacoes(p_ufs => array['RJ'], p_modalidades => array[8])`);
  assert.deepEqual(filtro.rows, [{ uf: 'RJ' }]);

  // Busca regional: município sem acento e em minúsculas encontra o cadastrado.
  const municipio = await como(ids.b,
    `select municipio from public.buscar_licitacoes(p_municipios => array['sao paulo'])`);
  assert.deepEqual(municipio.rows.map((r) => r.municipio), ['São Paulo']);
  const nenhum = await como(ids.b,
    `select municipio from public.buscar_licitacoes(p_municipios => array['Ananindeua'])`);
  assert.equal(nenhum.rows.length, 0);

  // Radar: contagem por município, com termo sem acento e filtro de UF.
  const radar = await como(ids.b, `select uf, municipio, total from public.radar_contagem(p_termo => 'notebooks or manutencao')`);
  assert.deepEqual(radar.rows.map((r) => [r.uf, r.municipio, Number(r.total)]).sort(),
    [['RJ', 'Rio de Janeiro', 1], ['SP', 'São Paulo', 1]]);
  const radarSp = await como(ids.b, `select municipio from public.radar_contagem(p_ufs => array['SP'], p_municipios => array['sao paulo', 'Campinas'])`);
  assert.deepEqual(radarSp.rows, [{ municipio: 'São Paulo' }]);
  const futuro = await como(ids.b, `select count(*)::int as n from public.radar_contagem(p_abertura_de => (current_date + 400))`);
  assert.equal(futuro.rows[0].n, 0, 'filtro de data de abertura');

  await assert.rejects(
    como(ids.a, `insert into public.licitacoes (fonte, numero_controle_pncp, objeto)
                 values ('pncp', 'falsa-1', 'Tentativa de gravar no catálogo')`),
    /row-level security/);

  const manual = await como(ids.a,
    `insert into public.licitacoes (fonte, organizacao_id, objeto, uf)
     values ('manual', $1, 'Cotação privada da prefeitura vizinha', 'SP') returning id`, [ids.orgA]);
  ids.licManualA = manual.rows[0].id;

  const vistoPorB = await como(ids.b, `select id from public.licitacoes where id = $1`, [ids.licManualA]);
  assert.equal(vistoPorB.rows.length, 0, 'licitação manual é privada da organização');
});

test('busca em camadas: pirâmide, radical, correlatos e paginação estável', async () => {
  const objetos = [
    ['AC-1', 'Aquisição de COPOS DESCARTÁVEIS 200 ml'],          // 1 frase
    ['AC-2', 'Copo para água, material descartável'],            // 1 todas no objeto
    ['AC-3', 'Aquisição de copos de vidro'],                     // 2 termo principal
    ['AC-4', 'Pratos e talheres descartáveis'],                  // 3 secundária
    ['AC-5', 'Canecas de porcelana'],                            // 3 correlato (caneca)
    ['AC-6', 'Material de copa e cozinha'],                      // 4 ("copo" não casa "copa")
    ['AC-7', 'Serviço de vigilância'],                           // 4
  ];
  for (const [k, [num, objeto]] of objetos.entries()) {
    await db.query(`insert into public.licitacoes (fonte, numero_controle_pncp, uf, municipio, modalidade_id, objeto, data_encerramento_proposta)
      values ('pncp', $1, 'AC', 'Rio Branco', 6, $2, now() + make_interval(days => $3))`, [`camadas-${num}`, objeto, 10 - k]);
  }
  const todas = await como(ids.b, `select numero_controle_pncp as n, camada, total_camada, total
    from public.buscar_licitacoes(p_termo => 'copo descartável', p_ufs => array['AC'], p_limite => 100)`);
  assert.deepEqual(todas.rows.map((r) => [r.n.replace('camadas-', ''), r.camada]),
    [['AC-1', 1], ['AC-2', 1], ['AC-3', 2], ['AC-4', 3], ['AC-5', 3], ['AC-7', 4], ['AC-6', 4]]);
  assert.equal(Number(todas.rows[0].total), 7, 'nada some da lista');
  assert.deepEqual(todas.rows.map((r) => Number(r.total_camada)), [2, 2, 1, 2, 2, 2, 2]);

  // páginas de 3: sem repetir nem pular
  const paginas = [];
  for (const offset of [0, 3, 6]) {
    const p = await como(ids.b, `select numero_controle_pncp as n from public.buscar_licitacoes(p_termo => 'copo descartável', p_ufs => array['AC'], p_limite => 3, p_offset => $1)`, [offset]);
    paginas.push(...p.rows.map((r) => r.n));
  }
  assert.deepEqual(paginas, todas.rows.map((r) => r.n));

  // sem termo: ordem normal (prazo), camada 0
  const semTermo = await como(ids.b, `select camada from public.buscar_licitacoes(p_ufs => array['AC'], p_ordem => 'prazo', p_limite => 100)`);
  assert.ok(semTermo.rows.every((r) => r.camada === 0));

  // a tabela de busca acompanha a edição da licitação (gatilho)
  await db.query(`update public.licitacoes set objeto = 'Copos descartáveis biodegradáveis' where numero_controle_pncp = 'camadas-AC-7'`);
  const editada = await como(ids.b, `select camada from public.buscar_licitacoes(p_termo => 'copo descartável', p_ufs => array['AC'], p_limite => 100) where numero_controle_pncp = 'camadas-AC-7'`);
  assert.equal(editada.rows[0].camada, 1);
  await db.query(`delete from public.licitacoes where numero_controle_pncp like 'camadas-%'`);
});

test('CRM: cards consistentes com a organização', async () => {
  const lic = await db.query(`select id from public.licitacoes where numero_controle_pncp = '46395000000139-1-000010/2026'`);
  ids.licPncp = lic.rows[0].id;
  const etapaA = await db.query(
    `select id from public.kanban_etapas where organizacao_id = $1 and posicao = 1`, [ids.orgA]);
  const etapaB = await db.query(
    `select id from public.kanban_etapas where organizacao_id = $1 and posicao = 1`, [ids.orgB]);

  await como(ids.a,
    `insert into public.crm_cards (organizacao_id, empresa_id, licitacao_id, etapa_id, responsavel_id)
     values ($1, $2, $3, $4, $5)`,
    [ids.orgA, ids.empresaA, ids.licPncp, etapaA.rows[0].id, ids.a]);

  const quadro = await como(ids.a, `select empresa_razao_social, etapa_nome, objeto from public.vw_crm_cards`);
  assert.equal(quadro.rows.length, 1);
  assert.equal(quadro.rows[0].etapa_nome, 'Triagem');

  // etapa de outra organização: barrado pela chave estrangeira composta
  await assert.rejects(
    como(ids.a,
      `insert into public.crm_cards (organizacao_id, empresa_id, licitacao_id, etapa_id)
       values ($1, $2, $3, $4)`,
      [ids.orgA, ids.empresaA, ids.licManualA, etapaB.rows[0].id]),
    /foreign key/);

  // responsável que não é membro da organização
  await assert.rejects(
    como(ids.a,
      `insert into public.crm_cards (organizacao_id, empresa_id, licitacao_id, etapa_id, responsavel_id)
       values ($1, $2, $3, $4, $5)`,
      [ids.orgA, ids.empresaA, ids.licManualA, etapaA.rows[0].id, ids.b]),
    /responsável precisa ser membro/);

  const vistoPorB = await como(ids.b, `select id from public.vw_crm_cards`);
  assert.equal(vistoPorB.rows.length, 0);
});

test('análises de IA: usuário não grava diretamente (só o servidor)', async () => {
  await assert.rejects(
    como(ids.a, `insert into public.analises_edital (organizacao_id, origem) values ($1, 'texto')`, [ids.orgA]),
    /permission denied/);
  await db.query(`insert into public.analises_edital (organizacao_id, origem, status) values ($1, 'texto', 'concluida')`, [ids.orgA]);
  const a = await como(ids.a, `select count(*)::int as n from public.analises_edital`);
  const b = await como(ids.b, `select count(*)::int as n from public.analises_edital`);
  assert.equal(a.rows[0].n, 1);
  assert.equal(b.rows[0].n, 0);
});

test('Storage: PDF só entra na pasta da própria organização', async () => {
  await como(ids.a, `insert into storage.objects (bucket_id, name) values ('editais', $1)`, [`${ids.orgA}/edital.pdf`]);
  await assert.rejects(
    como(ids.a, `insert into storage.objects (bucket_id, name) values ('editais', $1)`, [`${ids.orgB}/edital.pdf`]),
    /row-level security/);
  await assert.rejects(
    como(ids.a, `insert into storage.objects (bucket_id, name) values ('editais', 'sem-pasta.pdf')`),
    /row-level security/);
});

test('Robô Turbo 2.0: travas do piso no banco e itens só da própria organização', async () => {
  const r = await como(ids.a, `insert into public.robo_itens (organizacao_id, descricao, max_price, supplier_cost, min_floor_price)
    values ($1, 'Item 1 - Notebook', 5000, 3800, 4200) returning id`, [ids.orgA]);
  const id = r.rows[0].id;
  await como(ids.a, `update public.robo_itens set nosso_lance = 4200, bid_status = 'running' where id = $1`, [id]);
  await assert.rejects(como(ids.a, `update public.robo_itens set nosso_lance = 4199.99 where id = $1`, [id]), /Lance de 4199.99 bloqueado/);
  await assert.rejects(como(ids.a, `update public.robo_itens set nosso_lance = 5000.01 where id = $1`, [id]), /bloqueado/);
  // subir o piso depois de um lance é permitido (o lance antigo não muda)
  await como(ids.a, `update public.robo_itens set min_floor_price = 4500 where id = $1`, [id]);
  await assert.rejects(como(ids.a, `update public.robo_itens set min_floor_price = 3700 where id = $1`, [id]), /robo_itens_piso_custo/);
  await assert.rejects(como(ids.a, `update public.robo_itens set min_floor_price = 5100 where id = $1`, [id]), /robo_itens_piso_teto/);
  await assert.rejects(como(ids.a, `update public.robo_itens set bid_status = 'xx' where id = $1`, [id]), /check constraint/);
  const doBeto = await como(ids.b, `select id from public.robo_itens`);
  assert.equal(doBeto.rows.length, 0, 'outra organização não vê o item');
  await assert.rejects(
    como(ids.b, `insert into public.robo_itens (organizacao_id, descricao, max_price, min_floor_price) values ($1, 'x', 10, 5)`, [ids.orgA]),
    /row-level security/);
});

test('robô modo real: cofre fechado para o navegador; sessões e eventos só da própria organização', async () => {
  // O cofre só é acessado pelo servidor (service role): nem o próprio dono lê pelo navegador.
  await db.query(`insert into public.portal_credentials (user_id, portal, tipo, segredo_cifrado) values ($1, 'bll', 'senha', 'v1.a.b.c')`, [ids.a]);
  await assert.rejects(como(ids.a, `select * from public.portal_credentials`), /permission denied/);
  await assert.rejects(como(ids.a, `insert into public.portal_credentials (user_id, portal, tipo, segredo_cifrado) values ($1, 'bll', 'senha', 'x')`, [ids.a]), /permission denied/);
  await assert.rejects(db.query(`insert into public.portal_credentials (user_id, portal, tipo, segredo_cifrado) values ($1, 'pncp', 'senha', 'x')`, [ids.a]), /portal_credentials_portal/);

  const item = (await db.query(`insert into public.robo_itens (organizacao_id, descricao, max_price, min_floor_price) values ($1, 'Lote 1', 100, 90) returning id`, [ids.orgA])).rows[0].id;
  const sessao = (await db.query(`insert into public.robo_sessoes (organizacao_id, robo_item_id, user_id, portal, pregao_ref) values ($1, $2, $3, 'bll', '90012/2026') returning id`, [ids.orgA, item, ids.a])).rows[0].id;
  await db.query(`insert into public.auction_live_bids (sessao_id, organizacao_id, robo_item_id, tipo, autor, porte, valor) values ($1, $2, $3, 'lance', 'F2', 'me', 95)`, [sessao, ids.orgA, item]);
  assert.equal((await como(ids.a, `select * from public.auction_live_bids`)).rows.length, 1);
  assert.equal((await como(ids.a, `select * from public.robo_sessoes`)).rows.length, 1);
  assert.equal((await como(ids.b, `select * from public.auction_live_bids`)).rows.length, 0, 'outra organização não vê a sala');
  assert.equal((await como(ids.b, `select * from public.robo_sessoes`)).rows.length, 0);
  // Escrita só pelo servidor.
  await assert.rejects(como(ids.a, `insert into public.auction_live_bids (sessao_id, organizacao_id, robo_item_id, tipo) values ($1, $2, $3, 'status')`, [sessao, ids.orgA, item]), /row-level security|permission denied/);
  await assert.rejects(como(ids.a, `update public.robo_sessoes set modo = 'lances' where id = $1`, [sessao]), /row-level security|permission denied/);
  const mudou = await db.query(`select modo from public.robo_sessoes where id = $1`, [sessao]);
  assert.equal(mudou.rows[0].modo, 'monitorar');
});

test('observações: cada usuário vê e edita só as próprias', async () => {
  const salvar = (u, texto) => como(u, `insert into public.licitacao_observacoes (licitacao_id, texto) values ($1, $2)
    on conflict (user_id, licitacao_id) do update set texto = excluded.texto`, [ids.licPncp, texto]);
  await salvar(ids.a, 'Ligar para o pregoeiro');
  await salvar(ids.a, 'Ligar amanhã');
  await salvar(ids.b, 'Nota do Beto');
  const daAna = await como(ids.a, `select texto from public.licitacao_observacoes`);
  assert.deepEqual(daAna.rows.map((r) => r.texto), ['Ligar amanhã']);
  await como(ids.b, `delete from public.licitacao_observacoes`);
  const aindaDaAna = await como(ids.a, `select texto from public.licitacao_observacoes`);
  assert.equal(aindaDaAna.rows.length, 1, 'o Beto não apaga a observação da Ana');
  await assert.rejects(salvar(ids.b, '   '), /check constraint/);
  await assert.rejects(
    como(ids.b, `insert into public.licitacao_observacoes (licitacao_id, texto) values ($1, 'x')`, [ids.licManualA]),
    /row-level security/);
});

test('favoritos, consentimentos e exportação de dados (LGPD)', async () => {
  await como(ids.b, `insert into public.favoritos (licitacao_id) values ($1)`, [ids.licPncp]);
  await assert.rejects(
    como(ids.b, `insert into public.favoritos (licitacao_id) values ($1)`, [ids.licManualA]),
    /row-level security/);

  await como(ids.b, `insert into public.consentimentos (tipo, versao, aceito) values ('processamento_ia', '2026-11', true)`);
  await assert.rejects(
    como(ids.b, `update public.consentimentos set aceito = false`),
    /permission denied/);

  const exp = await como(ids.b, `select public.exportar_meus_dados() as dados`);
  const dados = exp.rows[0].dados;
  assert.equal(dados.perfil.nome, 'Beto');
  assert.equal(dados.favoritos.length, 1);
  assert.equal(dados.consentimentos.length, 1);
  assert.equal(dados.organizacoes[0].papel, 'dono');
});

test('organização precisa de um dono; RPC cria nova organização', async () => {
  const nova = await como(ids.b, `select public.criar_organizacao('Beto Consultoria', '06.990.590/0001-23') as id`);
  ids.orgB2 = nova.rows[0].id;
  const etapas = await db.query(`select count(*)::int as n from public.kanban_etapas where organizacao_id = $1`, [ids.orgB2]);
  assert.equal(etapas.rows[0].n, 7);

  await assert.rejects(
    como(ids.b, `update public.membros set papel = 'membro' where organizacao_id = $1 and user_id = $2`, [ids.orgB2, ids.b]),
    /pelo menos um dono/);
  await assert.rejects(
    como(ids.b, `insert into public.membros (organizacao_id, user_id, papel) values ($1, $2, 'dono')`, [ids.orgA, ids.b]),
    /permission denied/);
});

test('limpeza do catálogo preserva o que está em uso', async () => {
  await db.query(`insert into public.licitacoes (fonte, numero_controle_pncp, objeto, data_encerramento_proposta)
                  values ('pncp', 'antiga-1', 'Licitação encerrada há muito tempo', now() - interval '200 days')`);
  await db.query(`update public.licitacoes set data_encerramento_proposta = now() - interval '200 days' where id = $1`, [ids.licPncp]);
  await db.exec(`set role service_role`);
  const r = await db.query(`select public.limpar_licitacoes_antigas(90) as apagadas`);
  await db.exec(`reset role`);
  assert.equal(r.rows[0].apagadas, 1, 'só a antiga sem uso foi apagada');
  const aindaExiste = await db.query(`select 1 from public.licitacoes where id = $1`, [ids.licPncp]);
  assert.equal(aindaExiste.rows.length, 1, 'a que está no CRM e nos favoritos continua');

  await assert.rejects(
    como(ids.a, `select public.limpar_licitacoes_antigas(1)`),
    /permission denied/);
});

test('excluir conta apaga a organização em que a pessoa estava sozinha (LGPD)', async () => {
  await db.query(`delete from auth.users where id = $1`, [ids.a]);
  const org = await db.query(`select 1 from public.organizacoes where id = $1`, [ids.orgA]);
  assert.equal(org.rows.length, 0);
  const empresas = await db.query(`select 1 from public.empresas where organizacao_id = $1`, [ids.orgA]);
  assert.equal(empresas.rows.length, 0);
  const manual = await db.query(`select 1 from public.licitacoes where id = $1`, [ids.licManualA]);
  assert.equal(manual.rows.length, 0, 'licitação manual da organização também sai');
  const outra = await db.query(`select 1 from public.organizacoes where id = $1`, [ids.orgB]);
  assert.equal(outra.rows.length, 1, 'outras contas não são afetadas');
});

test('não mexe nas tabelas de outro sistema no mesmo projeto', async () => {
  const r = await db.query(`select
      has_table_privilege('anon', 'public.outro_sistema', 'select') as outro_sistema,
      has_table_privilege('anon', 'public.licitacoes', 'select') as licitacoes`);
  assert.deepEqual(r.rows[0], { outro_sistema: true, licitacoes: false });
});

test('funciona mesmo sem as permissões automáticas do Supabase', async () => {
  const db2 = await PGlite.create({ extensions: { unaccent } });
  try {
    await db2.exec(await readFile(new URL('testes/supabase-simulado.sql', raiz), 'utf8'));
    await db2.exec(`
      alter default privileges in schema public revoke all on tables    from anon, authenticated, service_role;
      alter default privileges in schema public revoke all on sequences from anon, authenticated, service_role;
      alter default privileges in schema public revoke all on functions from anon, authenticated, service_role;
      alter default privileges revoke execute on functions from public;`);
    await db2.exec(await readFile(new URL('supabase/schema.sql', raiz), 'utf8'));
    const r = await db2.query(`select
        has_table_privilege('service_role', 'public.licitacoes', 'insert')
          and has_table_privilege('service_role', 'public.licitacoes', 'update') as sincronizador_grava,
        has_table_privilege('authenticated', 'public.licitacoes', 'select') as usuario_le,
        has_table_privilege('anon', 'public.licitacoes', 'select') as visitante_le,
        has_function_privilege('authenticated', 'public.eh_membro(uuid)', 'execute') as regras_rls,
        has_function_privilege('authenticated',
          'public.buscar_licitacoes(text, text[], int[], numeric, numeric, timestamptz, boolean, text, int, int, text[], text, timestamptz, text, text[], boolean, text[])',
          'execute') as busca,
        has_table_privilege('authenticated', 'public.vw_crm_cards', 'select') as visao_crm,
        has_table_privilege('authenticated', 'public.assinaturas', 'select') as assinatura_le,
        has_table_privilege('authenticated', 'public.assinaturas', 'update') as assinatura_grava,
        has_table_privilege('service_role', 'public.assinaturas', 'update') as servidor_grava_assinatura`);
    assert.deepEqual(r.rows[0], {
      sincronizador_grava: true, usuario_le: true, visitante_le: false,
      regras_rls: true, busca: true, visao_crm: true,
      assinatura_le: true, assinatura_grava: false, servidor_grava_assinatura: true,
    });
  } finally {
    await db2.close();
  }
});

test('assinaturas: cada organização vê só a sua, e só o servidor muda o plano', async () => {
  const c = await criarUsuario('carla@exemplo.com', { nome: 'Carla', empresa: 'Empresa Carla' });
  const orgC = await orgDe(c);
  await db.query(`insert into public.assinaturas (organizacao_id, stripe_cliente_id, plano, ciclo, status)
                  values ($1, 'cus_teste_b', 'starter', 'mensal', 'active')`, [ids.orgB]);

  const propria = await como(ids.b, `select plano, status from public.assinaturas`);
  assert.deepEqual(propria.rows, [{ plano: 'starter', status: 'active' }]);
  const alheia = await como(c, `select count(*)::int as n from public.assinaturas`);
  assert.equal(alheia.rows[0].n, 0);

  await assert.rejects(como(ids.b, `update public.assinaturas set plano = 'pro'`), /permission denied/);
  await assert.rejects(
    como(c, `insert into public.assinaturas (organizacao_id, plano, status) values ($1, 'pro', 'active')`, [orgC]),
    /permission denied/,
  );
  await assert.rejects(
    como(ids.b, `update public.organizacoes set plano = 'pro', limite_empresas = 999 where id = $1`, [ids.orgB]),
    /permission denied/,
    'ninguém se dá um plano pago pelo navegador',
  );
});

test('documentos, propostas, radares, eventos e monitoramento: cada organização só vê os seus', async () => {
  const d = await criarUsuario('davi@exemplo.com', { nome: 'Davi', empresa: 'Empresa Davi' });
  const e = await criarUsuario('eva@exemplo.com', { nome: 'Eva', empresa: 'Empresa Eva' });
  const orgD = await orgDe(d);
  const orgE = await orgDe(e);
  const emp = await como(d, `insert into public.empresas (organizacao_id, cnpj, razao_social)
                             values ($1, '11.222.333/0001-81', 'Davi Ltda') returning id`, [orgD]);
  const empresaD = emp.rows[0].id;

  await como(d, `insert into public.documentos (organizacao_id, empresa_id, nome, tipo, validade)
                 values ($1, $2, 'CND FGTS', 'Fiscal', current_date + 10)`, [orgD, empresaD]);
  await como(d, `insert into public.propostas (organizacao_id, empresa_id, numero, itens, total)
                 values ($1, $2, 'PROP-2026-001', '[{"descricao":"Papel","quantidade":10,"unitario":25}]', 250)`, [orgD, empresaD]);
  await como(d, `insert into public.radares (organizacao_id, nome, palavras) values ($1, 'Limpeza', '{limpeza}')`, [orgD]);
  await como(d, `insert into public.eventos (organizacao_id, data, hora, titulo, tipo)
                 values ($1, current_date, '09:00', 'Sessão pública', 'sessao')`, [orgD]);
  await como(d, `insert into public.monitoramentos (organizacao_id, cnpj, palavras) values ($1, '11222333000181', '{convoca}')`, [orgD]);

  for (const tabela of ['documentos', 'propostas', 'radares', 'eventos', 'monitoramentos']) {
    const propria = await como(d, `select count(*)::int as n from public.${tabela}`);
    assert.equal(propria.rows[0].n, 1, `${tabela}: a dona vê o seu`);
    const alheia = await como(e, `select count(*)::int as n from public.${tabela}`);
    assert.equal(alheia.rows[0].n, 0, `${tabela}: outra organização não vê`);
    await assert.rejects(
      como(e, `insert into public.${tabela} (organizacao_id) select $1`, [orgD]),
      /row-level security|null value|violates/, `${tabela}: não grava na organização dos outros`);
  }

  // Documento só pode apontar para empresa da mesma organização
  await assert.rejects(
    como(e, `insert into public.documentos (organizacao_id, empresa_id, nome) values ($1, $2, 'X')`, [orgE, empresaD]),
    /foreign key|row-level security/);
  // Monitoramento não aceita CNPJ inválido
  await assert.rejects(
    como(e, `insert into public.monitoramentos (organizacao_id, cnpj) values ($1, '11222333000180')`, [orgE]),
    /check constraint/);
  // Apagar a empresa apaga os documentos dela e só solta as propostas
  await como(d, `delete from public.empresas where id = $1`, [empresaD]);
  const restou = await db.query(`select (select count(*)::int from public.documentos where organizacao_id = $1) as docs,
                                        (select count(*)::int from public.propostas where organizacao_id = $1 and empresa_id is null) as propostas`, [orgD]);
  assert.deepEqual(restou.rows[0], { docs: 0, propostas: 1 });

  // Pasta de documentos: só a da própria organização
  await como(d, `insert into storage.objects (bucket_id, name) values ('documentos', $1)`, [`${orgD}/x/certidao.pdf`]);
  await assert.rejects(
    como(e, `insert into storage.objects (bucket_id, name) values ('documentos', $1)`, [`${orgD}/x/intrusa.pdf`]),
    /row-level security/);
});

test('limpeza do projeto do agendamentos: só roda lá e tira tudo do LicitaHub', async () => {
  const limpeza = await readFile(new URL('supabase/limpar-projeto-agendamentos.sql', raiz), 'utf8');
  const simulado = await readFile(new URL('testes/supabase-simulado.sql', raiz), 'utf8');
  const schema = await readFile(new URL('supabase/schema.sql', raiz), 'utf8');

  // No projeto do LicitaHub (sem a tabela agendamentos): para sem apagar nada.
  await assert.rejects(db.exec(limpeza), /PARADO: este não é o projeto/);
  const ainda = await db.query(`select count(*)::int as n from public.organizacoes`);
  assert.ok(ainda.rows[0].n > 0, 'nada foi apagado no projeto do LicitaHub');

  // No projeto do agendamentos: tira o LicitaHub e mantém o resto.
  const outro = await PGlite.create({ extensions: { unaccent } });
  try {
    await outro.exec(simulado);
    await outro.exec(`create table public.agendamentos (id int primary key, quando timestamptz);
                      insert into public.agendamentos values (1, now());`);
    await outro.exec(schema);
    const [, conferencia] = await outro.exec(limpeza);
    assert.deepEqual(conferencia.rows, [{ tabelas_do_licitahub: 0, gatilhos_do_licitahub: 0 }]);
    const agenda = await outro.query(`select count(*)::int as n from public.agendamentos`);
    assert.equal(agenda.rows[0].n, 1, 'o sistema de agendamentos continua intacto');
    const sobras = await outro.query(`select count(*)::int as n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                                      where s.nspname = 'public' and p.proname in ('eh_membro', 'buscar_licitacoes', 'ao_criar_usuario')`);
    assert.equal(sobras.rows[0].n, 0);
    const pasta = await outro.query(`select count(*)::int as n from storage.buckets where id = 'editais'`);
    assert.equal(pasta.rows[0].n, 0);

    // Com dados do LicitaHub: para sem apagar.
    await outro.exec(schema);
    await outro.exec(`insert into public.organizacoes (nome) values ('Org real')`);
    await assert.rejects(outro.exec(limpeza), /PARADO: as tabelas do LicitaHub/);
  } finally {
    await outro.close();
  }
});

test('cadastro: telefone (WhatsApp) obrigatório e validado no banco', async () => {
  const fmt = async (t) => (await db.query('select public.telefone_br($1) as t', [t])).rows[0].t;
  assert.equal(await fmt('11987654321'), '(11) 98765-4321');
  assert.equal(await fmt('+55 (21) 3333-4444'), '(21) 3333-4444');
  assert.equal(await fmt('5511987654321'), '(11) 98765-4321');
  for (const ruim of [null, '', '1198765', '(11) 88765-4321', '(00) 98765-4321', '(11) 1333-4444', '+1 415 555 0100', '119876543210']) {
    assert.equal(await fmt(ruim), null, `recusa ${ruim}`);
  }
  for (const meta of [{ nome: 'Sem Tel', telefone: null }, { nome: 'Tel Curto', telefone: '(11) 9876-543' }]) {
    await assert.rejects(criarUsuario(`x${Math.random()}@exemplo.com`, meta), /telefone_invalido/);
  }
  const antes = (await db.query('select count(*)::int n from public.organizacoes')).rows[0].n;
  await assert.rejects(criarUsuario('sem@exemplo.com', { nome: 'Sem', telefone: '' }), /telefone_invalido/);
  assert.equal((await db.query('select count(*)::int n from public.organizacoes')).rows[0].n, antes, 'recusado não deixa organização órfã');
  const id = await criarUsuario('tel@exemplo.com', { nome: 'Tel', telefone: '+55 11 98765-4321' });
  assert.equal((await db.query('select telefone from public.perfis where id = $1', [id])).rows[0].telefone, '(11) 98765-4321', 'grava formatado');
});

test('propostas: numeração única por organização, sem repetir depois de excluir, e snapshot congelado', async () => {
  const u = await criarUsuario('num@exemplo.com', { nome: 'Num', empresa: 'Num' });
  const v = await criarUsuario('num2@exemplo.com', { nome: 'Num2', empresa: 'Num2' });
  const org = await orgDe(u);
  const orgV = await orgDe(v);
  const ano = (await db.query("select extract(year from now() at time zone 'America/Sao_Paulo')::int a")).rows[0].a;
  const proximo = async (quem, o) => (await como(quem, 'select public.proximo_numero_proposta($1) n', [o])).rows[0].n;
  const inserir = (n, emp = null) => como(u, 'insert into public.propostas (organizacao_id, numero, empresa_id) values ($1, $2, $3) returning id', [org, n, emp]);

  await inserir(`PROP-${ano}-005`); // proposta de antes da sequência
  const n6 = await proximo(u, org);
  assert.equal(n6, `PROP-${ano}-006`);
  await inserir(n6);
  await como(u, 'delete from public.propostas where organizacao_id = $1', [org]);
  assert.equal(await proximo(u, org), `PROP-${ano}-007`, 'não volta depois de excluir');
  assert.equal(await proximo(v, orgV), `PROP-${ano}-001`, 'cada organização tem a sua');
  await assert.rejects(proximo(v, org), /Sem permissão/);
  await assert.rejects(como(u, 'select * from public.proposta_numeros'), /permission denied/);

  await inserir('LIVRE-1');
  await assert.rejects(inserir('LIVRE-1'), /propostas_numero_unico|duplicate key/);

  // Atualização: congela a empresa das propostas já salvas e não mexe de novo.
  const emp = (await como(u, `insert into public.empresas (organizacao_id, cnpj, razao_social, dados)
    values ($1, '11.222.333/0001-81', 'ANTES LTDA', '{"banco":"Banco 1"}') returning id`, [org])).rows[0].id;
  const id = (await inserir('LIVRE-2', emp)).rows[0].id;
  const sql = await readFile(new URL('supabase/atualizar-proposta-integridade.sql', raiz), 'utf8');
  await db.exec(sql);
  await db.query(`update public.empresas set razao_social = 'DEPOIS LTDA' where id = $1`, [emp]);
  await db.exec(sql);
  await db.query('delete from public.empresas where id = $1', [emp]);
  const foto = (await db.query('select extras, empresa_id from public.propostas where id = $1', [id])).rows[0];
  assert.equal(foto.empresa_id, null);
  assert.equal(foto.extras.empresa.razao, 'ANTES LTDA');
  assert.equal(foto.extras.empresa.banco, 'Banco 1');
  assert.equal(foto.extras.empresa.id, emp);
});

test('robô x Cadastro de Fornecedor: empresa da mesma organização, snapshot e ME/EPP desmarcada', async () => {
  // Fornecedor de teste na organização B (gravado pelo dono, como pela tela).
  const emp = await como(ids.b, `insert into public.empresas (organizacao_id, cnpj, razao_social, porte)
    values ($1, '60.320.593/0001-03', 'SARAY LIMA GIVIGI', 'ME') returning id, cnpj`, [ids.orgB]);
  const empB = emp.rows[0].id;
  assert.equal(emp.rows[0].cnpj, '60320593000103');
  // Itens gravados como servidor (a política exige plano com o robô liberado).
  const item = await db.query(`insert into public.robo_itens (organizacao_id, descricao, max_price, min_floor_price, plataforma, empresa_id)
    values ($1, 'Item teste', 10, 5, 'bll', $2) returning id`, [ids.orgB, empB]);
  const itemB = item.rows[0].id;
  // Acesso cruzado: item de outra organização não pode apontar para empresa da B.
  const outra = await db.query(`insert into public.organizacoes (nome) values ('Outra organização') returning id`);
  const itemA = await db.query(`insert into public.robo_itens (organizacao_id, descricao, max_price, min_floor_price, plataforma)
    values ($1, 'Item de outra organização', 10, 5, 'bll') returning id`, [outra.rows[0].id]);
  await assert.rejects(db.query(`update public.robo_itens set empresa_id = $1 where id = $2`, [empB, itemA.rows[0].id]), /robo_itens_empresa_fk/);
  // Sessões: só o servidor grava; o navegador não.
  const sessao = (snap) => db.query(`insert into public.robo_sessoes (organizacao_id, robo_item_id, user_id, portal, pregao_ref, empresa_id, empresa_snapshot)
    values ($1, $2, $3, 'bll', '1/2026', $4, $5)`, [ids.orgB, itemB, ids.b, empB, snap]);
  await assert.rejects(sessao(null), /robo_sessoes_empresa_snapshot_coerente/);
  await assert.rejects(sessao({ cnpj: '60320593000103', declaracao_me_epp: true }), /robo_sessoes_empresa_snapshot/);
  await assert.rejects(sessao({ cnpj: '123', declaracao_me_epp: false }), /robo_sessoes_empresa_snapshot_coerente/);
  await sessao({ cnpj: '60320593000103', razao_social: 'SARAY LIMA GIVIGI', declaracao_me_epp: false });
  await assert.rejects(como(ids.b, `insert into public.robo_sessoes (organizacao_id, robo_item_id, user_id, portal, pregao_ref)
    values ($1, $2, $3, 'bll', 'x')`, [ids.orgB, itemB, ids.b]), /permission denied/);
  // Excluir a empresa não apaga o histórico: a sessão fica com o snapshot.
  await db.query(`delete from public.empresas where id = $1`, [empB]);
  const r = await db.query(`select empresa_id, empresa_snapshot->>'razao_social' as razao from public.robo_sessoes where robo_item_id = $1`, [itemB]);
  assert.deepEqual(r.rows[0], { empresa_id: null, razao: 'SARAY LIMA GIVIGI' });
});

test('robo_acoes: membros registram e leem; outra organização não vê; ninguém altera nem apaga', async () => {
  // Usuários próprios: a Ana foi apagada no teste da LGPD.
  const u1 = await criarUsuario('acoes1@exemplo.com', { nome: 'Caio' });
  const u2 = await criarUsuario('acoes2@exemplo.com', { nome: 'Dora' });
  const o1 = await orgDe(u1);
  const ins = await como(u1, `insert into public.robo_acoes (organizacao_id, disputa_ref, acao, antes, depois)
    values ($1, 'item-x', 'limites_alterados', '{"piso": 10}', '{"piso": 9}') returning id, user_id, origem`, [o1]);
  assert.equal(ins.rows[0].user_id, u1);
  assert.equal(ins.rows[0].origem, 'usuario');
  const id = ins.rows[0].id;

  assert.equal((await como(u1, `select id from public.robo_acoes`)).rows.length, 1);
  assert.equal((await como(u2, `select id from public.robo_acoes`)).rows.length, 0);

  // Gravar na organização de outro, ou em nome de outro usuário: bloqueado.
  await assert.rejects(como(u2, `insert into public.robo_acoes (organizacao_id, acao) values ($1, 'robo_iniciado')`, [o1]));
  await assert.rejects(como(u1, `insert into public.robo_acoes (organizacao_id, user_id, acao) values ($1, $2, 'robo_iniciado')`, [o1, u2]));
  // Ação com formato inválido: bloqueada pelo CHECK.
  await assert.rejects(como(u1, `insert into public.robo_acoes (organizacao_id, acao) values ($1, 'DROP TABLE')`, [o1]));

  // Append-only: nem alterar nem apagar.
  await assert.rejects(como(u1, `update public.robo_acoes set acao = 'robo_parado' where id = $1`, [id]));
  await assert.rejects(como(u1, `delete from public.robo_acoes where id = $1`, [id]));
});
