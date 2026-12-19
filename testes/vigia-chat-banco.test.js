// Vigia do Chat com banco de verdade (PGlite): simulador, migração, rollback, isolamento entre
// DUAS organizações (navegador, API e funções do servidor), Telegram e flag desligada.
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { CENAS, montarPalco } from '../scripts/simular-vigia-chat.js';
import { conferir } from '../scripts/vigia-do-vigia.js';
import { ligarVigiaChat } from '../src/api/vigia-chat.js';
import { prepararVigiaChat } from '../src/vigia-chat/servidor.js';
import { configTelegram, criarTelegram } from '../src/vigia-chat/telegram.js';
import { COMPRA, LINK, lerSql, MIGRACAO, montarBanco, ROLLBACK } from './apoio/banco-vigia.js';

const mudo = { info() {}, aviso() {}, erro() {} };
let p;
before(async () => { p = await montarPalco(); });
after(() => p.db.close());
beforeEach(() => p.zerar());

describe('simulador', () => { for (const [nome, cena] of CENAS) test(nome, () => cena(p)); });

function montarApi({ ambiente = { VIGIA_CHAT: '1' }, telegram = null, emailPronto = false } = {}) {
  const app = new Hono();
  app.use('/api/*', async (c, n) => { const u = c.req.header('x-usuario'); if (u) c.set('usuario', { id: u }); await n(); });
  ligarVigiaChat(app, { repo: p.repo, telegram, emailPronto, ambiente, log: mudo });
  return async (usuario, metodo, caminho, corpo) => {
    const r = await app.request(`/api/vigia/${caminho}`, { method: metodo, headers: { 'x-usuario': usuario, 'content-type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined });
    return { status: r.status, j: await r.json() };
  };
}

test('isolamento no navegador (RLS): B não vê nada de A e ninguém grava', async () => {
  const { a, b } = p.ids;
  await p.ler([p.msg('Alfa Modelo, favor responder.')]);
  for (const t of ['vigia_pregoes', 'vigia_mensagens', 'vigia_avisos', 'vigia_config']) {
    assert.ok((await p.como(a.usuario, `select 1 from public.${t} where organizacao_id = $1`, [a.org])).rows.length, `A vê ${t}`);
    assert.equal((await p.como(b.usuario, `select 1 from public.${t} where organizacao_id = $1`, [a.org])).rows.length, 0, `B não vê ${t}`);
  }
  assert.equal((await p.como(b.usuario, 'select 1 from public.vigia_mensagens')).rows.length, 0);
  for (const t of ['vigia_telegram_contatos', 'vigia_telegram_codigos', 'vigia_sinais']) await assert.rejects(p.como(a.usuario, `select 1 from public.${t}`), /permission denied/);
  await assert.rejects(p.como(a.usuario, 'update public.vigia_config set ligado = true'), /permission denied/);
  await assert.rejects(p.como(a.usuario, "insert into public.vigia_pregoes (organizacao_id, empresa_id, portal, ref, link) values ($1, $2, 'bll', 'x', 'https://x')", [a.org, a.empresa]), /permission denied/);
  for (const f of ['vigia_conferir_sinais()', 'vigia_limpar()']) await assert.rejects(p.como(a.usuario, `select public.${f}`), /permission denied/);
});

test('isolamento pela API: B recebe 404 em tudo de A, mesmo sabendo os ids', async () => {
  const { a, b } = p.ids; const pedir = montarApi();
  await p.ler([p.msg('Alfa Modelo, favor responder.')]);
  const aviso = (await p.avisos())[0].id; const id = p.pregao.id;
  for (const org of [a.org, b.org]) {
    if (org === a.org) assert.equal((await pedir(b.usuario, 'GET', org)).status, 404);
    assert.equal((await pedir(b.usuario, 'GET', `${org}/pregoes/${id}/mensagens`)).status, 404);
    assert.equal((await pedir(b.usuario, 'POST', `${org}/pregoes/${id}/visto`, { avisos: [aviso] })).status, 404);
    assert.equal((await pedir(b.usuario, 'POST', `${org}/pregoes/${id}/encerrar`)).status, 404);
  }
  assert.equal((await pedir(b.usuario, 'POST', `${b.org}/pregoes`, { link: LINK, empresa_id: a.empresa })).status, 400, 'empresa de A na conta de B');
  assert.equal((await pedir(b.usuario, 'PUT', `${a.org}/config`, { palavras: [], ignorar: [], email_principal: 'x@x.com', email_segundo: '' })).status, 404);
  assert.equal((await pedir(b.usuario, 'DELETE', `${a.org}/telegram/principal`)).status, 404);
  assert.equal((await p.avisos())[0].visto_em, null);
  const deB = (await pedir(b.usuario, 'GET', b.org)).j;
  assert.deepEqual([deB.pregoes, deB.avisos], [[], []]);
});

test('isolamento na função do servidor: a leitura de B não mexe no mesmo pregão de A', async () => {
  const { a, b } = p.ids;
  const deB = await p.repo.criarPregao({ organizacao_id: b.org, empresa_id: b.empresa, portal: 'comprasnet', ref: COMPRA, link: LINK, criado_por: b.usuario });
  await p.ler([p.msg('Alfa Modelo Comércio Ltda, favor enviar.')], { organizacaoId: b.org });
  assert.equal((await p.repo.mensagens(a.org, p.pregao.id)).length, 0);
  assert.equal((await p.repo.mensagens(b.org, deB.id)).length, 1);
  assert.equal((await p.repo.mensagens(b.org, p.pregao.id)).length, 0, 'id de A com a organização de B');
  assert.equal((await p.repo.avisos(b.org)).length, 0, 'para B, é convocação de outro fornecedor');
  await assert.rejects(p.db.query("insert into public.vigia_avisos (organizacao_id, vigia_pregao_id, tipo, nivel, texto) values ($1, $2, 'sinal', 'URGENTE', 'x')", [b.org, p.pregao.id]), /foreign key/);
});

test('API: cadastrar, repetir, mensagens, "Estou vendo" só do que estava na tela, encerrar', async () => {
  const { a } = p.ids; const pedir = montarApi();
  assert.equal((await pedir(a.usuario, 'POST', `${a.org}/pregoes`, { link: LINK, empresa_id: a.empresa })).status, 409);
  assert.equal((await pedir(a.usuario, 'POST', `${a.org}/pregoes`, { link: 'https://exemplo.com', empresa_id: a.empresa })).status, 400);
  const bll = await pedir(a.usuario, 'POST', `${a.org}/pregoes`, { link: 'https://bllcompras.com/Process/ProcessView?param1=abc', empresa_id: a.empresa });
  assert.equal(bll.status, 201);
  const geral = (await pedir(a.usuario, 'GET', a.org)).j;
  assert.match(geral.pregoes.find((x) => x.portal === 'bll').pendente, /ainda não existe/);
  assert.deepEqual(geral.canais, { telegram: 'pendente', telegram_segundo: 'pendente', email: 'pendente' });
  assert.equal((await pedir(a.usuario, 'POST', `${a.org}/telegram`, { papel: 'principal' })).status, 409);

  await p.ler([p.msg('Alfa Modelo, um.')]); const primeiro = (await p.avisos())[0].id;
  await p.ler([p.msg('Alfa Modelo, dois.')]);
  assert.equal((await pedir(a.usuario, 'POST', `${a.org}/pregoes/${p.pregao.id}/visto`, { avisos: [primeiro] })).j.vistos, 1);
  assert.equal((await p.avisos()).filter((x) => !x.visto_em).length, 1, 'o que chegou depois continua tocando');
  assert.equal((await pedir(a.usuario, 'GET', `${a.org}/pregoes/${p.pregao.id}/mensagens`)).j.mensagens.length, 2);
  assert.equal((await pedir(a.usuario, 'POST', `${a.org}/pregoes/${p.pregao.id}/encerrar`)).status, 200);
  assert.equal((await p.ler([p.msg('Alfa Modelo, três.')])).ignorado, 'nao_cadastrado');
});

test('"Estou vendo" no VIGIA PAROU DE LER não abre outro na leitura seguinte', async () => {
  const { a } = p.ids; const pedir = montarApi();
  const falhar = async () => { p.relogio.t += 70_000; await p.ler([], { naSala: false, falha: 'caiu' }); };
  await p.ler([]); await falhar();
  await pedir(a.usuario, 'POST', `${a.org}/pregoes/${p.pregao.id}/visto`, { avisos: [(await p.avisos())[0].id] });
  await falhar();
  assert.equal((await p.avisos()).length, 1);
});

test('flag desligada: servidor, organização e pedido', async () => {
  const { a } = p.ids;
  const app = { get() { throw new Error('não podia criar rota'); }, use() { throw new Error('não podia criar rota'); } };
  const admin = { from() { throw new Error('não podia consultar'); } };
  for (const v of [undefined, '0', 'true', '']) assert.equal(prepararVigiaChat(app, { admin, env: { VIGIA_CHAT: v } }), null);
  assert.equal((await montarApi({ ambiente: {} })(a.usuario, 'GET', a.org)).status, 404);
  await p.db.query('update public.vigia_config set ligado = false where organizacao_id = $1', [a.org]);
  try {
    assert.equal((await montarApi()(a.usuario, 'GET', a.org)).j.codigo, 'vigia_desligado');
    assert.equal((await p.ler([p.msg('Alfa Modelo, responda.')])).ignorado, 'desligado');
  } finally { await p.db.query('update public.vigia_config set ligado = true where organizacao_id = $1', [a.org]); }
});

test('encaixes do servidor: leitura do robô vira aviso; proposta salva entra na lista; erro não vaza', async () => {
  const { a } = p.ids; const enviadas = []; const erros = [];
  const v = prepararVigiaChat(new Hono(), { admin: p.cliente, env: { VIGIA_CHAT: '1' }, relogios: false, log: { ...mudo, erro: (m) => erros.push(m) }, canais: { telegram: { enviar: async (c, t) => enviadas.push(t) }, enviarEmail: null, site: 'https://x' } });
  const sessao = { id: 's1', organizacao_id: a.org, portal: 'comprasnet', pregao_ref: COMPRA };
  const leitura = { conexao: 'na_sala', chatLido: null, aviso: null, mensagens: [{ autor: 'Pregoeiro', texto: 'Alfa Modelo, responda.', hora: null }] };
  await Promise.all([v.aoLerSala(sessao, leitura), v.aoLerSala(sessao, leitura), v.aoLerSala(sessao, leitura)]);
  assert.equal(enviadas.length, 1);
  const lido = await p.repo.pregao(a.org, p.pregao.id);
  assert.ok(lido.ultima_leitura_boa); assert.equal(lido.leitura_confirmada, false, 'robô antigo não confirma o chat');
  await v.aoSalvarProposta({ organizacaoId: a.org, empresaId: a.empresa, link: 'https://bllcompras.com/Process/ProcessView?param1=novo', usuario: a.usuario });
  assert.equal((await p.repo.pregoes(a.org)).find((x) => x.ref === 'novo').origem, 'proposta');
  await v.aoLerSala({ ...sessao, organizacao_id: 'quebrado' }, leitura);
  assert.equal(erros.length, 1);
});

test('vigia do vigia envia sem fingir que o site está vivo', async () => {
  p.relogio.t = Date.now() - 300_000; await p.ler([]); await p.repo.baterSinal(p.relogio.t); p.relogio.t = Date.now() + 1000;
  const antes = (await p.db.query('select em from public.vigia_sinais')).rows[0].em.getTime();
  const r = await conferir({ repo: p.repo, avisador: p.avisador });
  assert.deepEqual(r, { criados: 1, enviados: 1 });
  assert.equal((await p.db.query('select em from public.vigia_sinais')).rows[0].em.getTime(), antes);
});

test('Telegram: código de uso único, só conversa particular, 429 respeitado e token fora dos erros', async () => {
  const token = 'segredo-falso'; let t = Date.now(); const chamadas = []; let fila = []; let status = 200;
  assert.equal(configTelegram({}), null); assert.equal(configTelegram({ TELEGRAM_BOT_TOKEN: 'x' }), null);
  const tg = criarTelegram({ token, nome: 'robo_teste' }, { agora: () => t, dormir: async (ms) => { t += ms; }, log: mudo, fetch: async (url, o) => {
    chamadas.push(url.split('/').pop());
    if (status === 0) throw new Error(`falha em ${url}`);
    if (status === 429 && url.endsWith('sendMessage')) return new Response(JSON.stringify({ parameters: { retry_after: 30 } }), { status });
    return new Response(JSON.stringify({ ok: true, result: url.endsWith('getUpdates') ? fila.filter((u) => u.update_id >= JSON.parse(o.body).offset) : {} }));
  } });
  const org = p.ids.b.org;
  const codigo = new URL((await tg.criarCodigo(p.repo, org, 'principal')).link).searchParams.get('start');
  assert.equal((await p.db.query('select count(*)::int n from public.vigia_telegram_codigos where hash = $1', [codigo])).rows[0].n, 0, 'no banco só o hash');
  const m = (id, chat, type = 'private') => ({ update_id: id, message: { text: `/start ${codigo}`, chat: { id: chat, type } } });
  fila = [m(1, 900, 'group'), m(2, 901), m(3, 902)];
  assert.equal(await tg.conectarNovos(p.repo), 1);
  assert.deepEqual((await p.repo.contatos(org)).map((c) => c.chat_id), [901]);
  const velho = new URL((await tg.criarCodigo(p.repo, org, 'segundo')).link).searchParams.get('start');
  t += 11 * 60_000; fila = [{ update_id: 4, message: { text: `/start ${velho}`, chat: { id: 903, type: 'private' } } }];
  assert.equal(await tg.conectarNovos(p.repo), 0, 'código vencido');
  status = 429; await assert.rejects(tg.enviar(5, 'a'), /429/);
  const n = chamadas.length; await assert.rejects(tg.enviar(5, 'a'), /esperar/); assert.equal(chamadas.length, n, 'não insiste');
  status = 0; await assert.rejects(tg.enviar(6, 'a'), (e) => !JSON.stringify([e.message, e.stack, e.cause]).includes(token));
});

test('LGPD: 90 dias depois de encerrado, some tudo; antes disso, fica', async () => {
  await p.ler([p.msg('Alfa Modelo, responda.')]);
  const encerrar = (dias) => p.db.query(`update public.vigia_pregoes set situacao = 'encerrado', encerrado_em = now() - interval '${dias} days' where id = $1`, [p.pregao.id]);
  const conta = async () => (await p.db.query('select (select count(*) from public.vigia_pregoes)::int + (select count(*) from public.vigia_mensagens)::int + (select count(*) from public.vigia_avisos)::int n')).rows[0].n;
  await encerrar(89); await p.db.query('select public.vigia_limpar()'); assert.equal(await conta(), 3);
  await encerrar(91); await p.db.query('select public.vigia_limpar()'); assert.equal(await conta(), 0);
});

test('a limpeza só alcança tabelas vigia_*, e a tarefa que apaga nasce desligada', async () => {
  // Tudo que aponta para as tabelas do vigia, em qualquer nível, também é do vigia.
  const r = await p.db.query("select conrelid::regclass::text de, confrelid::regclass::text para from pg_constraint where contype = 'f' and confrelid::regclass::text like '%vigia_%'");
  assert.ok(r.rows.length >= 3);
  for (const x of r.rows) assert.match(x.de, /^(public\.)?vigia_/);
  const corpo = (await p.db.query("select prosrc from pg_proc where proname = 'vigia_limpar'")).rows[0].prosrc;
  const alvos = [...corpo.matchAll(/(?:update|delete from|insert into|truncate)\s+(public\.\w+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(alvos)].sort(), ['public.vigia_pregoes', 'public.vigia_telegram_codigos']);
  assert.match(await lerSql(MIGRACAO), /alter_job\(cron\.schedule\('vigia_chat_limpeza_90d'.*active := false\)/);
});

test('migração roda duas vezes; o rollback devolve o banco como era', async () => {
  const foto = async (db) => (await db.query("select table_name, column_name, data_type from information_schema.columns where table_schema = 'public' order by 1, 2")).rows;
  const limpo = await montarBanco({ vezes: 0 }); const b = await montarBanco({ vezes: 2 });
  try {
    await b.db.exec(await lerSql(ROLLBACK)); await b.db.exec(await lerSql(ROLLBACK));
    assert.deepEqual(await foto(b.db), await foto(limpo.db));
  } finally { await limpo.db.close(); await b.db.close(); }
});
