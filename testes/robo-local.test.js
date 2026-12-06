// Robô local do Compras.gov.br: ponte no servidor, travas e formato da leitura.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LeituraLocal, PonteLocalAdapter } from '../worker/adaptadores/PonteLocalAdapter.js';
import { criarGerenciador, PORTAIS_ROBO_LOCAL } from '../worker/gerenciador.js';
import { acharChrome, paraLeitura, pareceLogado } from '../worker/robo-local.js';

const leitura = (extra = {}) => LeituraLocal.parse({
  fase: 'aberta', faseTexto: 'Etapa aberta', restanteMs: 60_000, item: '7',
  lances: [{ valor: 9, autor: 'Concorrente', nosso: false }, { valor: 9.07, autor: 'nos', nosso: true }], ...extra,
});

test('robô local: só o Compras.gov.br', () => {
  assert.deepEqual([...PORTAIS_ROBO_LOCAL], ['comprasnet']);
});

test('ponte: a leitura do PC vira a foto da sala', async () => {
  const a = new PonteLocalAdapter({ portal: 'comprasnet' });
  a.receber(leitura(), 1_000);
  const s = await a.lerSala();
  assert.equal(s.fase, 'aberta');
  assert.equal(s.fimEm, 61_000);
  assert.deepEqual(s.lances.map((l) => [l.valor, l.autor, l.nosso]), [[9, 'Concorrente', false], [9.07, 'nos', true]]);
});

test('ponte: entrar na sala espera a 1ª leitura (e desiste se não vier)', async () => {
  const a = new PonteLocalAdapter({ portal: 'comprasnet', esperaConexaoMs: 30 });
  await assert.rejects(a.joinAuctionRoom(), (e) => e.codigo === 'sala');
  const b = new PonteLocalAdapter({ portal: 'comprasnet', esperaConexaoMs: 5_000 });
  const entrou = b.joinAuctionRoom();
  b.receber(leitura());
  await entrou;
});

test('ponte: nunca dá lance', async () => {
  const a = new PonteLocalAdapter({ portal: 'comprasnet' });
  await assert.rejects(a.placeBid(8.9), (e) => e.codigo === 'somente_monitorar');
});

test('ponte: silêncio do robô local vira queda (para reconectar)', async () => {
  const a = new PonteLocalAdapter({ portal: 'comprasnet', silencioMs: 300, intervaloMs: 10 });
  a.receber(leitura());
  const eventos = [];
  await new Promise((r) => { a.watchBids((ev) => { eventos.push(ev); if (ev.tipo === 'queda') r(); }); });
  assert.ok(eventos.some((e) => e.tipo === 'lance'));
  assert.equal(eventos.at(-1).tipo, 'queda');
});

test('leitura: o servidor recusa dado fora do formato', () => {
  assert.throws(() => LeituraLocal.parse({ fase: 'qualquer' }));
  assert.throws(() => LeituraLocal.parse({ lances: [{ valor: -1, autor: 'x', nosso: false }] }));
  assert.throws(() => LeituraLocal.parse({ lances: Array.from({ length: 51 }, () => ({ valor: 1, autor: 'x', nosso: false })) }));
});

test('robô local: foto do adaptador -> leitura enviada', () => {
  const r = paraLeitura({ fase: 'aberta', faseTexto: 'Etapa aberta', fimEm: 11_000, item: { item: '7' }, lances: [{ valor: 9, autor: 'Concorrente', porte: 'demais', nosso: false }] }, null, 1_000);
  assert.deepEqual(LeituraLocal.parse(r), { fase: 'aberta', faseTexto: 'Etapa aberta', restanteMs: 10_000, item: '7', aviso: null, conexao: null, lances: [{ valor: 9, autor: 'Concorrente', porte: 'demais', nosso: false }] });
  assert.equal(LeituraLocal.parse(paraLeitura(null, 'A sessão do gov.br expirou.')).aviso, 'A sessão do gov.br expirou.');
});

test('gerenciador: robô local só acompanha, só Compras.gov.br, e a chave é conferida', async () => {
  const g = criarGerenciador({ admin: {}, cofre: null, log: {} });
  const item = (plataforma) => ({ id: 'i1', organizacao_id: 'o1', plataforma, descricao: 'Copo', max_price: 10, min_floor_price: 5, quantidade: 1 });
  const usuario = { id: 'u1' };
  await assert.rejects(g.iniciar({ usuario, item: item('bll'), pregao: '1/2026', origem: 'local' }), (e) => e.codigo === 'portal');
  await assert.rejects(g.iniciar({ usuario, item: item('comprasnet'), pregao: 'UASG 102314 54/2026', modo: 'lances', origem: 'local' }), (e) => e.codigo === 'somente_monitorar');
  assert.throws(() => g.pontePorChave('nada.feito'), (e) => e.codigo === 'chave_local' && e.status === 401);
  assert.throws(() => g.pontePorChave(undefined), (e) => e.codigo === 'chave_local');
});

test('gerenciador: sem piso confirmado, o robô não entra em "dar lances"', async () => {
  const g = criarGerenciador({ admin: {}, cofre: null, log: {} });
  const item = { id: 'i1', organizacao_id: 'o1', plataforma: 'bll', descricao: 'Saco', max_price: 1.2, min_floor_price: 1, quantidade: 1, piso_confirmado: false };
  await assert.rejects(g.iniciar({ usuario: { id: 'u1' }, item, pregao: '15194/2026', modo: 'lances' }), (e) => e.codigo === 'piso_nao_confirmado');
});

test('robô local: esperando login no gov.br não vira leitura da sala, mas avisa a tela', async () => {
  const a = new PonteLocalAdapter({ portal: 'comprasnet', esperaConexaoMs: 40, silencioMs: 5_000 });
  const avisos = [];
  a.aoAvisar = (t) => { avisos.push(t); };
  a.receber(leitura({ fase: null, lances: [], conexao: 'sem_login' }));
  a.receber(leitura({ fase: null, lances: [], conexao: 'sem_login' }));
  await assert.rejects(a.lerSala(), (e) => e.codigo === 'sala');
  assert.equal(avisos.length, 1); // avisa uma vez, não a cada leitura
  assert.match(avisos[0], /entrar no gov\.br/);
  // Vivo (esperando login): entrar na sala continua esperando em vez de desistir.
  const entrou = a.joinAuctionRoom();
  await new Promise((r) => { setTimeout(r, 120); });
  a.receber(leitura({ conexao: 'na_sala' }));
  await entrou;
  assert.equal((await a.lerSala()).fase, 'aberta');
  assert.match(avisos.at(-1), /na sala/);
});

test('robô local: reconhece a área logada do Compras.gov.br', () => {
  assert.equal(pareceLogado('https://www.comprasnet.gov.br/intro.htm', 'Área de Trabalho do Fornecedor Brasileiro'), true);
  assert.equal(pareceLogado('https://sso.acesso.gov.br/login?x=1', 'Área de Trabalho do Fornecedor'), false);
  assert.equal(pareceLogado('https://www.comprasnet.gov.br/seguro/loginPortalUASG.asp', 'Acesse sua Conta'), false);
});

test('robô local: acha o Chrome nas pastas de sempre', () => {
  const env = { PROGRAMFILES: 'C:/PF', LOCALAPPDATA: 'C:/U/AppData/Local' };
  assert.match(acharChrome(env, (c) => c.includes('AppData')), /AppData.Local.Google.Chrome.Application.chrome\.exe$/);
  assert.equal(acharChrome(env, () => false), null);
});
