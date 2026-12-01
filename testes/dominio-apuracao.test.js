// Parte 3: apuração de ganhos, margem, risco de preço e CSV.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = {};
ctx.window = ctx;
vm.createContext(ctx);
for (const a of ['tipos.js', 'util.js', 'apuracao.js', 'mocks/disputas.mock.js']) vm.runInContext(readFileSync(new URL(`../site/js/dominio/${a}`, import.meta.url), 'utf8'), ctx);
const A = ctx.LH.dominio.apuracao;
const { itens } = ctx.LH.mocks.disputas;
const json = (v) => JSON.parse(JSON.stringify(v));
const item = (extra) => ({ id: 'i', licitacaoId: 'L', numero: '1', descricao: 'X', quantidade: 10, marca: null, referenciaCentavos: 1000, minimoCentavos: 700, precoFinalCentavos: null, custoCentavos: 600, resultado: 'sem_lance', ...extra });

test('resultado vem do fechamento (vencemos + preço)', () => {
  assert.equal(A.resultadoDoItem(item(), { vencemos: true, precoFechamentoCentavos: 800 }).resultado, 'ganho');
  assert.equal(A.resultadoDoItem(item(), { vencemos: true, precoFechamentoCentavos: 800 }).precoFinalCentavos, 800);
  assert.equal(A.resultadoDoItem(item(), { vencemos: false, precoFechamentoCentavos: 650 }).resultado, 'perdido');
  assert.equal(A.resultadoDoItem(item(), { vencemos: null, precoFechamentoCentavos: 650 }).resultado, 'em_disputa');
});

test('sem fechamento: em disputa com lance, sem lance sem lance; ganho/perdido já apurado se mantém', () => {
  assert.equal(A.resultadoDoItem(item({ lanceAtualCentavos: 900 })).resultado, 'em_disputa');
  assert.equal(A.resultadoDoItem(item()).resultado, 'sem_lance');
  assert.equal(A.resultadoDoItem(item({ resultado: 'ganho', precoFinalCentavos: 800 })).resultado, 'ganho');
});

test('margem em centavos inteiros; sem custo não inventa número', () => {
  const m = A.margemItem(item({ precoFinalCentavos: 800 }));
  assert.equal(m.lucroUnitarioCentavos, 200);
  assert.equal(m.lucroTotalCentavos, 2000);
  assert.equal(m.margemPct, 25);
  assert.equal(json(A.margemItem(item({ precoFinalCentavos: 800, custoCentavos: null }))).margemPct, null);
  assert.equal(A.margemItem(item()).margemPct, null); // sem preço
  // Sem erro de ponto flutuante: 0,10 + 0,20 vira 30 centavos certinhos.
  const p = ctx.LH.dominio.util.paraCentavos(0.1 + 0.2);
  assert.equal(A.margemItem(item({ precoFinalCentavos: p, custoCentavos: 10, quantidade: 3 })).lucroTotalCentavos, 60);
});

test('preço perigosamente baixo: abaixo do custo, do mínimo e margem baixa', () => {
  assert.deepEqual([...A.riscoPreco(item({ precoFinalCentavos: 550 })).motivos], ['abaixo_do_custo', 'abaixo_do_minimo']);
  assert.deepEqual([...A.riscoPreco(item({ precoFinalCentavos: 620, minimoCentavos: 600 })).motivos], ['margem_baixa']);
  assert.equal(A.riscoPreco(item({ precoFinalCentavos: 800 })).emRisco, false);
  assert.equal(A.riscoPreco(item({ precoFinalCentavos: 650, minimoCentavos: null })).emRisco, false); // 7,7% > 5%
  assert.equal(A.riscoPreco(item({ precoFinalCentavos: 650, minimoCentavos: null }), undefined, { margemMinimaPct: 10 }).emRisco, true);
  assert.equal(A.riscoPreco(item()).emRisco, false); // sem preço
  assert.equal(A.textoRisco(['abaixo_do_custo', 'margem_baixa']), 'abaixo do custo, margem baixa');
});

test('resumo dos mocks: ganhos, perdas, valor ganho e margem ponderada só com custo', () => {
  const r = A.resumoGanhos(itens);
  assert.equal(r.ganhos, 3);
  assert.equal(r.perdidos, 1);
  assert.equal(r.emDisputa, 1);
  assert.equal(r.semLance, 1);
  // a1 2590x200 + a3 2510x15 + c1 2310x300
  assert.equal(r.valorGanhoCentavos, 518000 + 37650 + 693000);
  assert.equal(r.ganhosSemCusto, 1);
  // lucro: (2590-2100)x200 + (2310-2250)x300 = 98000 + 18000
  assert.equal(r.lucroGanhoCentavos, 116000);
  assert.ok(Math.abs(r.margemMediaPct - (116000 / (518000 + 693000)) * 100) < 1e-9);
  assert.equal(r.emRisco, 1); // c1: 2,6% de margem
  assert.equal(A.resumoGanhos([]).margemMediaPct, null);
});

test('CSV: BOM, ";", vírgula decimal, aspas e sem fórmula', () => {
  const csv = A.exportarCsv([item({ descricao: 'Papel "A4"; 75 g', marca: '=HYPERLINK("x")', precoFinalCentavos: 550, resultado: 'ganho' })]);
  assert.ok(csv.startsWith('﻿Item;Descrição;Resultado'));
  const linha = csv.split('\r\n')[1];
  assert.ok(linha.includes('"Papel ""A4""; 75 g"'));
  assert.ok(linha.includes('\'=HYPERLINK'));
  assert.ok(linha.includes(';10,00;7,00;5,50;6,00;-9,1;55,00;'));
  assert.ok(linha.endsWith('abaixo do custo, abaixo do mínimo de segurança'));
});

test('último fechamento por item', () => {
  const m = A.fechamentoPorItem([
    { roboItemId: 'r1', encerradoEm: '2099-01-01T00:00:00Z', vencemos: false },
    { roboItemId: 'r1', encerradoEm: '2099-02-01T00:00:00Z', vencemos: true },
    { roboItemId: null, encerradoEm: '2099-03-01T00:00:00Z', vencemos: true },
  ]);
  assert.equal(m.size, 1);
  assert.equal(m.get('r1').vencemos, true);
});
