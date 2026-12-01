// Parte 3: histórico de ações (RegistroHistorico).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = {};
ctx.window = ctx;
vm.createContext(ctx);
for (const a of ['util.js', 'apuracao.js', 'historico.js']) vm.runInContext(readFileSync(new URL(`../site/js/dominio/${a}`, import.meta.url), 'utf8'), ctx);
const H = ctx.LH.dominio.historico;

const persistencia = () => {
  const m = new Map();
  return { obter: (k, p) => (m.has(k) ? JSON.parse(m.get(k)) : p), salvar: (k, v) => m.set(k, JSON.stringify(v)) };
};

test('registra, lista do mais recente e filtra', () => {
  let t = Date.UTC(2099, 0, 1);
  const h = H.criarHistorico(persistencia(), { agora: () => new Date((t += 1000)) });
  h.registrar({ licitacaoId: 'r1', acao: 'robo_iniciado' });
  h.registrar({ licitacaoId: 'r2', origem: 'sistema', acao: 'disputa_encerrada', depois: { vencemos: true } });
  h.registrar({ licitacaoId: 'r1', acao: 'limites_alterados', antes: { piso: 10 }, depois: { piso: 9 } });
  const todos = h.listar();
  assert.deepEqual(todos.map((r) => r.acao), ['limites_alterados', 'disputa_encerrada', 'robo_iniciado']);
  assert.equal(h.listar({ licitacaoId: 'r1' }).length, 2);
  assert.equal(h.listar({ origem: 'sistema' })[0].licitacaoId, 'r2');
  assert.equal(h.registrar({ licitacaoId: 'x' }), null); // sem ação não grava
});

test('origem inválida vira usuário; limite de registros', () => {
  const h = H.criarHistorico(persistencia(), { limite: 3 });
  for (let i = 0; i < 5; i++) h.registrar({ acao: 'robo_pausado', origem: 'hacker', licitacaoId: String(i) });
  const l = h.listar();
  assert.equal(l.length, 3);
  assert.ok(l.every((r) => r.origem === 'usuario'));
  assert.deepEqual(l.map((r) => r.licitacaoId).sort(), ['2', '3', '4']);
});

test('persiste entre instâncias (recarregar a página)', () => {
  const p = persistencia();
  H.criarHistorico(p).registrar({ acao: 'som_silenciado' });
  assert.equal(H.criarHistorico(p).listar().length, 1);
});

test('CSV do histórico com rótulos em português', () => {
  const csv = H.exportarCsv([{ dataHora: '2099-01-01T00:00:00.000Z', origem: 'usuario', acao: 'limites_alterados', licitacaoId: 'r1', antes: { piso: 10 }, depois: { piso: 9 } }]);
  assert.ok(csv.includes('Piso, teto ou custo alterados'));
  assert.ok(csv.includes('Usuário'));
  assert.ok(csv.includes('piso: 10'));
});

test('instância do navegador: registrar/listar sem configurar nada', () => {
  H.registrar({ acao: 'robo_iniciado', licitacaoId: 'z' });
  assert.equal(H.listar({ licitacaoId: 'z' }).length, 1);
});
