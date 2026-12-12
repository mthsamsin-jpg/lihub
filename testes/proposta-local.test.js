// Proposta pelo robô local (Compras.gov.br): a tarefa só deixa salvar depois da confirmação.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { ligarPropostaLocal, aplicarEvento } from '../src/api/proposta-local.js';
import { regrasDo } from '../site/js/dominio/envio-portal.js';
import { VERSAO_ROBO_LOCAL } from '../worker/robo-local-protocolo.js';
const ROBO = (chave, instancia = 'pc-a') => ({ 'x-robo-local': chave, 'x-robo-versao': VERSAO_ROBO_LOCAL, 'x-robo-instancia': instancia });

const ID = '11111111-2222-3333-4444-555555555555';
const PROPOSTA = { id: ID, numero: '2026-0042', organizacao_id: 'org1', itens: [{ numero: '1', descricao: 'Copo descartável 200 ml', marca: 'Copobras', modelo: 'CP200', quantidade: 100, unitario: 4.5, unidade: 'PCT' }] };

/** Supabase falso: só o que a rota usa (propostas, membros, robo_acoes). */
function adminFalso({ membro = true } = {}) {
  const consulta = (tabela) => {
    const q = {
      select: () => q, eq: () => q,
      maybeSingle: async () => ({ data: tabela === 'propostas' ? PROPOSTA : tabela === 'membros' ? (membro ? { user_id: 'u1' } : null) : null }),
      insert: async () => ({}),
    };
    return q;
  };
  return { from: consulta };
}

function montar(opcoes = {}) {
  const app = new Hono();
  app.use('/api/propostas/*', async (c, next) => { c.set('usuario', { id: 'u1' }); await next(); });
  ligarPropostaLocal(app, { admin: adminFalso(opcoes), ambiente: { PROPOSTA_ENVIO_REAL: opcoes.desligado ? '' : 'permitir' }, log: {} });
  const pedir = (metodo, caminho, corpo, cabecalhos = {}) => app.request(caminho, { method: metodo, headers: { 'content-type': 'application/json', ...cabecalhos }, body: corpo ? JSON.stringify(corpo) : undefined });
  return { app, pedir };
}

test('proposta local: fluxo completo preenche -> confirma -> salva', async () => {
  const { pedir } = montar();
  let r = await pedir('POST', `/api/propostas/${ID}/enviar-local`, { pregao: 'UASG 102314 54/2026' });
  assert.equal(r.status, 201);
  const { chave, idCompra } = await r.json();
  assert.match(chave, /^pr_/);
  assert.equal(idCompra, '10231405000542026');
  const robo = { 'x-robo-local': chave, 'x-robo-versao': VERSAO_ROBO_LOCAL, 'x-robo-instancia': 'pc-a' };

  r = await pedir('GET', '/api/robo-local/tarefa', null, robo);
  const tarefa = await r.json();
  assert.deepEqual(tarefa.itens, [{ numero: '1', valorUnidades: 450, marca: 'Copobras', modelo: 'CP200' }]);

  // Robô não pode salvar antes da confirmação.
  r = await pedir('POST', '/api/robo-local/tarefa', { evento: 'salvando' }, robo);
  assert.equal(r.status, 409);

  r = await pedir('POST', '/api/robo-local/tarefa', { evento: 'preenchido', lidos: [{ numero: '1', valor: 4.5, marca: 'Copobras', modelo: 'CP200' }], pendentes: ['o termo de aceite'] }, robo);
  assert.equal(r.status, 200);
  r = await pedir('GET', `/api/propostas/${ID}/local`);
  const vista = await r.json();
  assert.equal(vista.estado, 'preenchido');
  assert.equal(vista.preenchido.conferencia.ok, true);
  assert.deepEqual(vista.preenchido.pendentes, ['o termo de aceite']);
  assert.equal(JSON.stringify(vista).includes(chave), false); // a tela nunca recebe a chave de volta

  r = await pedir('POST', `/api/propostas/${ID}/local/confirmar`, { confirmacao: 'errado' });
  assert.equal(r.status, 400);
  r = await pedir('POST', `/api/propostas/${ID}/local/confirmar`, { confirmacao: '2026-0042' });
  assert.equal(r.status, 200);

  r = await pedir('POST', '/api/robo-local/tarefa', { evento: 'salvando' }, robo);
  assert.equal(r.status, 200);
  r = await pedir('POST', '/api/robo-local/tarefa', { evento: 'concluido', resultado: [{ numero: '1', ok: true, texto: 'Salvo.' }], lidos: [{ numero: '1', valor: 4.5 }] }, robo);
  assert.equal(r.status, 200);
  const fim = await (await pedir('GET', `/api/propostas/${ID}/local`)).json();
  assert.equal(fim.estado, 'concluido');
  assert.equal(fim.resultado.ok, true);
});

test('proposta local: preenchimento diferente da proposta bloqueia a confirmação', async () => {
  const { pedir } = montar();
  const { chave } = await (await pedir('POST', `/api/propostas/${ID}/enviar-local`, { pregao: 'UASG 102314 54/2026' })).json();
  await pedir('POST', '/api/robo-local/tarefa', { evento: 'preenchido', lidos: [{ numero: '1', valor: 45, marca: 'Copobras', modelo: 'CP200' }] }, ROBO(chave));
  const r = await pedir('POST', `/api/propostas/${ID}/local/confirmar`, { confirmacao: '2026-0042' });
  assert.equal(r.status, 409);
});

test('proposta local: travas de entrada', async () => {
  assert.equal((await montar({ desligado: true }).pedir('POST', `/api/propostas/${ID}/enviar-local`, { pregao: 'UASG 102314 54/2026' })).status, 403);
  assert.equal((await montar({ membro: false }).pedir('POST', `/api/propostas/${ID}/enviar-local`, { pregao: 'UASG 102314 54/2026' })).status, 404);
  assert.equal((await montar().pedir('POST', `/api/propostas/${ID}/enviar-local`, { pregao: 'sem número' })).status, 400);
  assert.equal((await montar().pedir('GET', '/api/robo-local/tarefa', null, { 'x-robo-local': 'pr_falsa' })).status, 401);
});

test('proposta local: cancelar invalida a chave', async () => {
  const { pedir } = montar();
  const { chave } = await (await pedir('POST', `/api/propostas/${ID}/enviar-local`, { pregao: 'UASG 102314 54/2026' })).json();
  assert.equal((await pedir('POST', `/api/propostas/${ID}/local/cancelar`)).status, 200);
  assert.equal((await pedir('GET', '/api/robo-local/tarefa', null, ROBO(chave))).status, 401);
});

test('aplicarEvento: concluído só é "ok" se a releitura bater o valor', () => {
  const t = { estado: 'salvando', itens: [{ numero: '1', valorUnidades: 450 }] };
  aplicarEvento(t, { evento: 'concluido', resultado: [{ numero: '1', ok: true, texto: 'Salvo.' }], lidos: [{ numero: '1', valor: 4.4 }] }, regrasDo('comprasnet'));
  assert.equal(t.resultado.ok, false);
});

test('proposta local: robô desatualizado e programa aberto duas vezes são recusados', async () => {
  const { pedir } = montar();
  const { chave } = await (await pedir('POST', `/api/propostas/${ID}/enviar-local`, { pregao: 'UASG 102314 54/2026' })).json();
  assert.equal((await pedir('GET', '/api/robo-local/tarefa', null, { 'x-robo-local': chave, 'x-robo-versao': '1.0.0', 'x-robo-instancia': 'pc-a' })).status, 426);
  assert.equal((await pedir('GET', '/api/robo-local/tarefa', null, ROBO(chave, 'pc-a'))).status, 200);
  assert.equal((await pedir('GET', '/api/robo-local/tarefa', null, ROBO(chave, 'pc-b'))).status, 409);
});

test('proposta BLL (1.7.1): robô só preenche e confere; nunca salva; sem link → 400', async () => {
  PROPOSTA.extras = {};
  assert.equal((await montar({ desligado: true }).pedir('POST', `/api/propostas/${ID}/enviar-local`, { portal: 'bll' })).status, 400);
  PROPOSTA.extras = { linkProcesso: 'https://bllcompras.com/Process/ProcessView?param1=x' };
  try {
    const { pedir } = montar({ desligado: true }); // não depende de PROPOSTA_ENVIO_REAL: não salva
    let r = await pedir('POST', `/api/propostas/${ID}/enviar-local`, { portal: 'bll' });
    assert.equal(r.status, 201);
    const { chave, tipo } = await r.json();
    assert.equal(tipo, 'proposta_bll');
    const t = await (await pedir('GET', '/api/robo-local/tarefa', null, ROBO(chave))).json();
    assert.deepEqual(t.itens, [{ numero: '1', lote: '1', valor: 4.5, marca: 'Copobras', modelo: 'CP200' }]);
    assert.match(t.linkProcesso, /bllcompras/);
    r = await pedir('POST', '/api/robo-local/tarefa', { evento: 'preenchido', lidos: [{ numero: '1', valor: 4.5, marca: 'Copobras', modelo: 'CP200' }], pendentes: ['ME/EPP', 'Salvar', 'declarações'] }, ROBO(chave));
    assert.equal(r.status, 200);
    assert.equal((await pedir('POST', `/api/propostas/${ID}/local/confirmar`, { confirmacao: '2026-0042' })).status, 409);
    assert.equal((await pedir('POST', '/api/robo-local/tarefa', { evento: 'salvando' }, ROBO(chave))).status, 409);
    r = await pedir('POST', '/api/robo-local/tarefa', { evento: 'conferido', resultado: [{ numero: '1', ok: true, texto: 'igual' }] }, ROBO(chave));
    assert.equal(r.status, 200);
    const fim = await (await pedir('GET', `/api/propostas/${ID}/local`)).json();
    assert.equal(fim.estado, 'conferido'); assert.equal(fim.resultado.ok, true);
  } finally { delete PROPOSTA.extras; }
});

test('proposta BLL: lotes condicionais — só os marcados vão ao robô', async () => {
  PROPOSTA.extras = { linkProcesso: 'https://bllcompras.com/Process/ProcessView?param1=x' };
  const itens0 = PROPOSTA.itens;
  PROPOSTA.itens = [1, 2, 3].map((n) => ({ ...itens0[0], numero: String(n) }));
  try {
    const { pedir } = montar();
    assert.equal((await pedir('POST', `/api/propostas/${ID}/enviar-local`, { portal: 'bll', lotes: ['9'] })).status, 400);
    const { chave } = await (await pedir('POST', `/api/propostas/${ID}/enviar-local`, { portal: 'bll', lotes: ['2', '3'] })).json();
    const t = await (await pedir('GET', '/api/robo-local/tarefa', null, ROBO(chave))).json();
    assert.deepEqual(t.itens.map((i) => i.lote), ['2', '3']);
  } finally { PROPOSTA.itens = itens0; delete PROPOSTA.extras; }
});
