// Parte 2: decisão do alerta sonoro (anti-spam, histórico inicial, gerais, silenciar).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = {};
ctx.window = ctx;
vm.createContext(ctx);
for (const a of ['historico.js', 'alertas.js']) vm.runInContext(readFileSync(new URL(`../site/js/dominio/${a}`, import.meta.url), 'utf8'), ctx);
const { criarAlertas } = ctx.LH.dominio.alertas;

function montar({ silenciado = false, bloqueia = false } = {}) {
  const mapa = new Map();
  const persistencia = { obter: (k, p) => (mapa.has(k) ? JSON.parse(mapa.get(k)) : p), salvar: (k, v) => mapa.set(k, JSON.stringify(v)) };
  if (silenciado) persistencia.salvar('alertas:silenciado', true);
  let t = 1_000_000;
  const relogio = { avancar: (ms) => { t += ms; } };
  const sons = [];
  const a = criarAlertas({ persistencia, agora: () => t, tocar: () => { sons.push(t); return !bloqueia; } });
  return { a, sons, relogio, persistencia };
}
const crit = (id) => ({ id, nivel: 'critico' });

test('3 críticos em 2 s = 1 som', () => {
  const { a, sons, relogio } = montar();
  a.avaliar([crit('1')]);
  relogio.avancar(1000);
  a.avaliar([crit('2')]);
  relogio.avancar(1000);
  a.avaliar([crit('3')]);
  assert.equal(sons.length, 1);
  relogio.avancar(10_000);
  a.avaliar([crit('4')]);
  assert.equal(sons.length, 2);
});

test('vários críticos juntos = 1 som; o mesmo evento não toca de novo', () => {
  const { a, sons, relogio } = montar();
  assert.equal(a.avaliar([crit('1'), crit('2'), crit('3')]).tocou, true);
  relogio.avancar(60_000);
  assert.equal(a.avaliar([crit('1'), crit('2')]).tocou, false);
  assert.equal(sons.length, 1);
});

test('histórico inicial não toca e não toca depois ao reabrir', () => {
  const { a, sons } = montar();
  assert.equal(a.avaliar([crit('1'), crit('2')], { inicial: true }).tocou, false);
  assert.equal(a.avaliar([crit('1')]).tocou, false);
  assert.equal(sons.length, 0);
});

test('já notificado continua sem tocar depois de recarregar', () => {
  const { a, persistencia } = montar();
  a.avaliar([crit('1')]);
  const sons = [];
  const outra = criarAlertas({ persistencia, tocar: () => { sons.push(1); return true; } });
  outra.avaliar([crit('1')]);
  assert.equal(sons.length, 0);
});

test('gerais e lidos não tocam', () => {
  const { a, sons } = montar();
  a.avaliar([{ id: '1', nivel: 'geral' }, { id: '2', nivel: 'lido' }]);
  assert.equal(sons.length, 0);
});

test('silenciado não toca; o estado persiste e vai para o histórico', () => {
  const registros = [];
  const original = ctx.LH.dominio.historico.registrar;
  ctx.LH.dominio.historico.registrar = (r) => registros.push(r);
  try {
    const { a, sons, persistencia } = montar();
    assert.equal(a.alternarSilencio(), true);
    a.avaliar([crit('1')]);
    assert.equal(sons.length, 0);
    assert.equal(criarAlertas({ persistencia, tocar: () => true }).silenciado(), true);
    a.alternarSilencio();
    assert.deepEqual(registros.map((r) => r.acao), ['som_silenciado', 'som_ativado']);
    assert.equal(montar({ silenciado: true }).a.silenciado(), true);
  } finally {
    ctx.LH.dominio.historico.registrar = original;
  }
});

test('navegador bloqueou o som: avisa (bloqueado) sem quebrar', () => {
  const { a } = montar({ bloqueia: true });
  assert.equal(a.avaliar([crit('1')]).tocou, false);
  assert.equal(a.bloqueado(), true);
});
