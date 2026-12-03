// Fase 2 · Parte 9: envio da proposta ao portal (preparar, simular e conferir).
// Nenhum portal é acessado: o "portal" é o simulador.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepararEnvio, conferirCadastro, simularPortal, regrasDo, REGRAS_PORTAL } from '../site/js/dominio/envio-portal.js';
import { SimuladorAdapter } from '../worker/adaptadores/SimuladorAdapter.js';

const proposta = {
  numero: 'PROP-2099-001',
  itens: [
    { numero: '1', descricao: 'Papel A4 75 g', marca: 'Chamex', modelo: 'Office', unidade: 'RESMA', quantidade: 200, unitario: 25.9 },
    { numero: '2', descricao: 'Caneta azul', marca: 'BIC', unidade: 'CX', quantidade: 40, unitario: '28,90' },
    { numero: '3', descricao: '', marca: '', quantidade: 1, unitario: 0 },
  ],
};

test('prepara: valores em unidades exatas, texto no formato do portal', () => {
  const p = prepararEnvio(proposta, regrasDo('bll'));
  assert.equal(p.bloqueios.length, 0);
  assert.deepEqual(p.itens.map((i) => [i.numero, i.valorUnidades, i.valorTexto]), [['1', 2590, '25,90'], ['2', 2890, '28,90']]);
  assert.deepEqual(p.avisos, []); // regras da BLL conferidas em 03/12/2026 (CASAS DECIMAIS: 2)
});

test('prepara: bloqueia em vez de arredondar ou cortar', () => {
  const p = prepararEnvio({ itens: [
    { numero: '1', descricao: 'A', marca: 'X', quantidade: 1, unitario: 10.125 },
    { numero: '2', descricao: 'B', marca: '', quantidade: 1, unitario: 5 },
    { numero: '3', descricao: 'C', marca: 'M'.repeat(201), quantidade: 0, unitario: '' },
    { numero: '1', descricao: 'D', marca: 'X', quantidade: 1, unitario: 1 },
  ] });
  const motivos = p.bloqueios.map((b) => `${b.numero}:${b.campo}`);
  assert.deepEqual(motivos, ['1:valor', '2:marca', '3:valor', '3:marca', '3:quantidade', '1:numero']);
  assert.match(p.bloqueios[0].texto, /não arredonda sozinho/);
  assert.equal(prepararEnvio({ itens: [] }).bloqueios[0].campo, 'itens');
  assert.equal(regrasDo('desconhecido'), REGRAS_PORTAL.padrao);
});

test('conferência: portal fiel = tudo ok', () => {
  const p = prepararEnvio(proposta);
  const c = conferirCadastro(p.itens, simularPortal(p.itens));
  assert.equal(c.ok, true);
  assert.ok(c.itens.every((i) => i.campos.every((x) => x.ok)));
});

test('conferência: pega arredondamento, corte de marca, item recusado e campo sumido', () => {
  const p = prepararEnvio(proposta);
  const lidos = simularPortal(p.itens, { casasDecimais: 0, cortarMarca: 3, recusar: ['2'], semModelo: true });
  const c = conferirCadastro(p.itens, lidos);
  assert.equal(c.ok, false);
  const i1 = c.itens.find((i) => i.numero === '1').campos;
  assert.equal(i1.find((x) => x.campo === 'valor').ok, false); // 25,90 virou 26,00
  assert.match(i1.find((x) => x.campo === 'marca').texto, /cortou o texto em 3/);
  assert.match(i1.find((x) => x.campo === 'modelo').texto, /não mostra/);
  assert.match(c.itens.find((i) => i.numero === '2').campos[0].texto, /não aparece no portal/);
});

test('conferência: valor do portal com casas a mais e item sobrando', () => {
  const p = prepararEnvio({ itens: [{ numero: '1', descricao: 'A', marca: 'X', quantidade: 1, unitario: 10 }] });
  assert.equal(conferirCadastro(p.itens, [{ numero: '1', valor: '10,001', marca: 'X', descricao: 'A' }]).ok, false);
  assert.equal(conferirCadastro(p.itens, [{ numero: '1', valor: 'R$ 10,00', marca: 'x', descricao: 'a' }]).ok, true);
  const c = conferirCadastro(p.itens, [{ numero: '1', valor: 10, marca: 'X', descricao: 'A' }, { numero: '9', valor: 1 }]);
  assert.deepEqual(c.sobrando, ['9']);
  assert.equal(c.ok, false);
});

test('adaptador simulador: login, cadastro e leitura sem acessar nada', async () => {
  const a = new SimuladorAdapter({ defeitos: { cortarMarca: 2 } });
  await a.abrir();
  await a.login();
  const p = prepararEnvio(proposta);
  const r = await a.cadastrarProposta({ itens: p.itens, regras: p.regras });
  assert.equal(r.gravados, 2);
  const lidos = await a.lerPropostaCadastrada();
  assert.equal(lidos[0].marca, 'Ch');
  await assert.rejects(a.placeBid(10), /simulador não envia lances/i);
  await a.close();
});

// --- Rota da API (Hono com um "banco" falso; nenhum portal é acessado) ---
import { Hono } from 'hono';
import { ligarEnvioProposta, motivosBloqueioReal } from '../src/api/proposta-envio.js';

function appFalso({ propostas = {}, membros = [], ambiente = {}, credencial = null, robo = null } = {}) {
  const inseridos = [];
  const admin = {
    from(tabela) {
      const filtros = {};
      const q = {
        select() { return q; },
        eq(campo, valor) { filtros[campo] = valor; return q; },
        async maybeSingle() {
          if (tabela === 'propostas') return { data: propostas[filtros.id] || null, error: null };
          if (tabela === 'portal_credentials') return { data: credencial, error: null };
          if (tabela === 'membros') return { data: membros.find((m) => m.organizacao_id === filtros.organizacao_id && m.user_id === filtros.user_id) || null, error: null };
          return { data: null, error: null };
        },
        async insert(linha) { inseridos.push({ tabela, linha }); return { error: null }; },
      };
      return q;
    },
  };
  const app = new Hono();
  app.use('/api/*', async (c, next) => { c.set('usuario', { id: 'u1' }); await next(); });
  const cofre = { decifrar: () => ({ tipo: 'senha', login: 'a@b.c', senha: '1234' }) }; // FALSO
  ligarEnvioProposta(app, { admin, ambiente, ...(robo ? { cofre, fabricaAdaptador: () => robo } : {}) });
  const pedir = (id, corpo) => app.request(`/api/propostas/${id}/enviar`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
  return { app, pedir, inseridos };
}
const ID = '11111111-1111-1111-1111-111111111111';
const PROP = { id: ID, numero: 'PROP-2099-001', organizacao_id: 'org1', itens: proposta.itens };

test('API: simulação envia, confere e registra no histórico', async () => {
  const { pedir, inseridos } = appFalso({ propostas: { [ID]: PROP }, membros: [{ organizacao_id: 'org1', user_id: 'u1' }] });
  const r = await pedir(ID, { portal: 'bll', modo: 'simulacao', defeitos: { cortarMarca: 3 } });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.modo, 'simulacao');
  assert.equal(j.conferencia.ok, false); // marca cortada foi detectada
  assert.equal(inseridos[0].linha.acao, 'proposta_enviada_simulacao');
});

test('API: proposta de outra organização não aparece', async () => {
  const { pedir } = appFalso({ propostas: { [ID]: PROP }, membros: [{ organizacao_id: 'outra', user_id: 'u1' }] });
  assert.equal((await pedir(ID, { portal: 'bll' })).status, 404);
});

test('API: pendências bloqueiam (422) antes de qualquer envio', async () => {
  const { pedir } = appFalso({ propostas: { [ID]: { ...PROP, itens: [{ numero: '1', descricao: 'A', marca: '', quantidade: 1, unitario: 1 }] } }, membros: [{ organizacao_id: 'org1', user_id: 'u1' }] });
  const r = await pedir(ID, { portal: 'bll', modo: 'simulacao' });
  assert.equal(r.status, 422);
  assert.equal((await r.json()).bloqueios[0].campo, 'marca');
});

// Robô FALSO da BLL: grava o que recebeu e devolve na leitura (nenhum portal é acessado).
function roboFalso({ falhar = null, me = true } = {}) {
  const r = { chamadas: [], fechado: false, meGravado: null,
    async abrir() { r.chamadas.push('abrir'); }, async login() { r.chamadas.push('login'); },
    async cadastrarProposta(d) { r.chamadas.push('cadastrar'); r.dados = d; if (falhar) throw Object.assign(new Error(falhar), { codigo: 'proposta' }); return { gravados: d.itens.length, cabecalho: 'PROMOTOR: TESTE' }; },
    async lerPropostaCadastrada() { r.meGravado = me; return r.dados.itens.map((i) => ({ numero: i.numero, valor: i.valorUnidades / 100, marca: i.marca, modelo: i.modelo })); },
    async close() { r.fechado = true; } };
  return r;
}
const REAL = { portal: 'bll', modo: 'real', confirmacao: 'PROP-2099-001', link_processo: 'https://bllcompras.com/Process/ProcessView?param1=x', me: true };
const BASE = { propostas: { [ID]: PROP }, membros: [{ organizacao_id: 'org1', user_id: 'u1' }], ambiente: { PROPOSTA_ENVIO_REAL: 'permitir' } };

test('API real: bloqueia sem confirmação, link, declaração ME ou servidor liberado (nada vai ao portal)', async () => {
  const robo = roboFalso();
  const { pedir, inseridos } = appFalso({ ...BASE, robo, credencial: { id: 'c', segredo_cifrado: 'x', situacao: 'credencial_ok' } });
  for (const faltando of ['confirmacao', 'link_processo', 'me']) {
    const corpo = { ...REAL }; delete corpo[faltando];
    const r = await pedir(ID, corpo);
    assert.equal(r.status, 403, faltando);
  }
  assert.equal((await pedir(ID, { ...REAL, confirmacao: 'errado' })).status, 403);
  assert.deepEqual(robo.chamadas, []);
  assert.equal(inseridos[0].linha.acao, 'proposta_envio_real_bloqueado');
  assert.ok(motivosBloqueioReal('bll', { ambiente: {} }).some((m) => /PROPOSTA_ENVIO_REAL/.test(m)));
  assert.deepEqual(motivosBloqueioReal('bll', { ambiente: { PROPOSTA_ENVIO_REAL: 'permitir' } }), []);
});

test('API real: exige login testado no cofre', async () => {
  const robo = roboFalso();
  const semCred = appFalso({ ...BASE, robo });
  assert.equal((await semCred.pedir(ID, REAL)).status, 409);
  const naoTestada = appFalso({ ...BASE, robo, credencial: { id: 'c', segredo_cifrado: 'x', situacao: 'nao_testada' } });
  assert.equal((await naoTestada.pedir(ID, REAL)).status, 409);
  assert.deepEqual(robo.chamadas, []);
});

test('API real: envia pela BLL, relê e confere campo a campo', async () => {
  const robo = roboFalso();
  const { pedir, inseridos } = appFalso({ ...BASE, robo, credencial: { id: 'c', segredo_cifrado: 'x', situacao: 'credencial_ok' } });
  const r = await pedir(ID, REAL);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.modo, 'real');
  assert.equal(j.conferencia.ok, true);
  assert.equal(j.meOk, true);
  assert.deepEqual(robo.chamadas, ['abrir', 'login', 'cadastrar']);
  assert.equal(robo.dados.me, true);
  assert.equal(robo.dados.linkProcesso, REAL.link_processo);
  assert.equal(robo.fechado, true);
  assert.deepEqual(inseridos.map((i) => i.linha.acao), ['proposta_envio_real_inicio', 'proposta_enviada_real']);
});

test('API real: falha do portal vira 422 e fecha o navegador', async () => {
  const robo = roboFalso({ falhar: 'Lote(s) 9 não existem neste processo da BLL. Nada foi salvo.' });
  const { pedir, inseridos } = appFalso({ ...BASE, robo, credencial: { id: 'c', segredo_cifrado: 'x', situacao: 'credencial_ok' } });
  const r = await pedir(ID, REAL);
  assert.equal(r.status, 422);
  assert.match((await r.json()).erro, /Nada foi salvo/);
  assert.equal(robo.fechado, true);
  assert.equal(inseridos.at(-1).linha.acao, 'proposta_envio_real_falhou');
});

test('API: pedido inválido e portal fora da lista', async () => {
  const { pedir } = appFalso();
  assert.equal((await pedir(ID, { portal: 'comprasnet' })).status, 400);
  assert.equal((await pedir('abc', { portal: 'bll' })).status, 400);
});
