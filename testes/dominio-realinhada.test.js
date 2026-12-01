// Fase 2 · Parte 6: proposta realinhada (item e lote proporcional), prazo e contagem regressiva.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = {};
ctx.window = ctx;
vm.createContext(ctx);
for (const a of ['util.js', 'realinhada.js']) vm.runInContext(readFileSync(new URL(`../site/js/dominio/${a}`, import.meta.url), 'utf8'), ctx);
const R = ctx.LH.dominio.realinhada;
const json = (v) => JSON.parse(JSON.stringify(v));

const proposta = [
  { numero: 1, descricao: 'Papel A4', unidade: 'RESMA', quantidade: 200, unitarioCentavos: 3200, marca: 'Marca X' },
  { numero: 2, descricao: 'Caneta azul', unidade: 'CX', quantidade: 40, unitarioCentavos: 4500, marca: 'Marca Y' },
  { numero: 3, descricao: 'Grampeador', unidade: 'UN', quantidade: 15, unitarioCentavos: 3990, marca: '' },
];

test('por item: só os ganhos, com o lance final como unitário e a marca da proposta', () => {
  const r = R.realinharPorItem(proposta, [{ numero: 1, precoFinalCentavos: 2590 }, { numero: 3, precoFinalCentavos: 2510 }]);
  assert.equal(r.modo, 'item');
  assert.deepEqual(r.itens.map((i) => [i.numero, i.unitarioCentavos, i.marca]), [[1, 2590, 'Marca X'], [3, 2510, '']]);
  assert.equal(r.totalCentavos, 2590 * 200 + 2510 * 15);
});

test('por item: ganho fora da proposta usa os dados do robô e avisa', () => {
  const r = R.realinharPorItem(proposta, [{ numero: 9, precoFinalCentavos: 1000, descricao: 'Mouse', quantidade: 3 }]);
  assert.equal(r.itens[0].descricao, 'Mouse');
  assert.equal(r.itens[0].semProposta, true);
  assert.ok(R.conferirRealinhada(r).some((a) => a.tipo === 'sem_proposta'));
});

test('por lote: mesma proporção, para baixo, total nunca passa do lance final', () => {
  const original = R.totalItens(proposta); // 640000 + 180000 + 59850 = 879850
  assert.equal(original, 879850);
  const final = 700000;
  const r = R.realinharPorLote(proposta, final);
  assert.ok(r.totalCentavos <= final);
  assert.equal(r.sobraCentavos, final - r.totalCentavos);
  // cada unitário = floor(original * final / totalOriginal)
  assert.deepEqual(r.itens.map((i) => i.unitarioCentavos), [Math.floor(3200 * final / original), Math.floor(4500 * final / original), Math.floor(3990 * final / original)]);
  assert.ok(R.conferirRealinhada(r).some((a) => a.tipo === 'sobra'));
});

test('por lote: quantidade fracionada e valores grandes sem estourar', () => {
  const itens = [{ numero: 1, quantidade: 2.5, unitarioCentavos: 999_999_999 }, { numero: 2, quantidade: 0.333, unitarioCentavos: 12345 }];
  const final = 2_000_000_000;
  const r = R.realinharPorLote(itens, final);
  assert.ok(r.totalCentavos <= final);
  assert.ok(r.itens.every((i) => Number.isInteger(i.unitarioCentavos)));
});

test('por lote sem preço: erro claro, sem inventar', () => {
  const r = R.realinharPorLote([{ numero: 1, quantidade: 1, unitarioCentavos: 0 }], 1000);
  assert.equal(r.itens.length, 0);
  assert.ok(R.conferirRealinhada(r).some((a) => a.tipo === 'erro'));
});

test('conferir: abaixo do custo e do mínimo', () => {
  const r = R.realinharPorItem(proposta, [{ numero: 1, precoFinalCentavos: 2000 }]);
  const tipos = R.conferirRealinhada(r, { custos: { 1: 2100 }, minimos: { 1: 2450 } }).map((a) => a.tipo);
  assert.deepEqual(json(tipos), ['abaixo_custo', 'abaixo_minimo']);
});

test('extrair prazo da mensagem do pregoeiro', () => {
  const base = new Date(2099, 2, 10, 9, 31, 0);
  assert.equal(R.extrairPrazo('Fornecedor 06, envie em 2 horas.', base).getTime(), base.getTime() + 2 * 3_600_000);
  assert.equal(R.extrairPrazo('prazo de 30 minutos para recurso', base).getTime(), base.getTime() + 30 * 60_000);
  const ate = R.extrairPrazo('anexar a proposta realinhada até 16:00', base);
  assert.deepEqual([ate.getDate(), ate.getHours(), ate.getMinutes()], [10, 16, 0]);
  const amanha = R.extrairPrazo('até as 08h30', base);
  assert.deepEqual([amanha.getDate(), amanha.getHours(), amanha.getMinutes()], [11, 8, 30]);
  assert.equal(R.extrairPrazo('prazo de 3 dias úteis', base), null);
  assert.equal(R.extrairPrazo('até 25:00', base), null);
  assert.equal(R.extrairPrazo('bom dia', base), null);
});

test('contagem regressiva e níveis', () => {
  const agora = new Date(2099, 0, 1, 12, 0, 0);
  const em = (ms) => R.contagemRegressiva(new Date(agora.getTime() + ms), agora);
  assert.deepEqual([em(3 * 3_600_000).nivel, em(3 * 3_600_000).texto], ['ok', 'faltam 3 h 00 min']);
  assert.equal(em(90 * 60_000).nivel, 'atencao');
  assert.deepEqual([em(20 * 60_000).nivel, em(20 * 60_000).texto], ['critico', 'faltam 20 min']);
  assert.equal(em(30_000).texto, 'faltam 30 s');
  assert.equal(em(-1).nivel, 'vencido');
  assert.equal(em(26 * 3_600_000).texto, 'faltam 1 d 2 h');
  assert.equal(R.contagemRegressiva('lixo', agora).texto, 'Sem prazo');
});

test('prazos: sugestão do chat não substitui o confirmado', () => {
  const m = new Map();
  const p = R.criarPrazos({ obter: (k, d) => (m.has(k) ? JSON.parse(m.get(k)) : d), salvar: (k, v) => m.set(k, JSON.stringify(v)) });
  p.sugerir('r1', '2099-01-01T16:00:00.000Z', 'até 16:00');
  assert.equal(p.obter('r1').sugerido, '2099-01-01T16:00:00.000Z');
  p.confirmar('r1', '2099-01-01T15:00:00.000Z');
  p.sugerir('r1', '2099-01-01T18:00:00.000Z', 'outra');
  assert.equal(p.obter('r1').confirmado, '2099-01-01T15:00:00.000Z');
  assert.throws(() => p.confirmar('r1', 'lixo'), /inválidas/);
  p.remover('r1');
  assert.equal(p.obter('r1'), null);
});
