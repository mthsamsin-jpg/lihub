// Fase 2 · Parte 8: proposta com custo e mínimo, envio ao Robô e planilha.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = {};
ctx.window = ctx;
vm.createContext(ctx);
for (const a of ['util.js', 'apuracao.js', 'proposta.js']) vm.runInContext(readFileSync(new URL(`../site/js/dominio/${a}`, import.meta.url), 'utf8'), ctx);
const P = ctx.LH.dominio.proposta;
const json = (v) => JSON.parse(JSON.stringify(v));

test('cálculos do item: margem em centavos e riscos', () => {
  const x = P.itemComCalculos({ quantidade: 10, unitario: 32, custo: 21, minimo: 24.5 });
  assert.equal(x.lucroTotalCentavos, 11000);
  assert.ok(Math.abs(x.margemPct - 34.375) < 1e-9);
  assert.equal(x.emRisco, false);
  assert.deepEqual(json(P.itemComCalculos({ quantidade: 1, unitario: 20, custo: 21, minimo: 24.5 }).riscos), ['abaixo_do_custo', 'abaixo_do_minimo']);
  assert.equal(P.itemComCalculos({ quantidade: 1, unitario: 32 }).margemPct, null); // sem custo
});

test('resumo da linha do formulário', () => {
  assert.equal(P.resumoLinha({ quantidade: 1, unitario: 32, custo: 21 }).texto, 'Margem 34,4%');
  const r = P.resumoLinha({ quantidade: 1, unitario: 20, custo: 21 });
  assert.equal(r.emRisco, true);
  assert.match(r.texto, /abaixo do custo/);
  assert.equal(P.resumoLinha({ quantidade: 1, unitario: 20 }).texto, '');
});

test('envio ao Robô: cria, atualiza (licitação + número) e não mexe em robô ativo', () => {
  const proposta = {
    licitacaoId: 77,
    itens: [
      { numero: '1', descricao: 'Papel A4', quantidade: 200, unitario: 32, custo: 21, minimo: 24.5 },
      { numero: '2', descricao: 'Caneta', quantidade: 40.4, unitario: 45, custo: null, minimo: '' },
      { numero: '3', descricao: 'Grampeador', quantidade: 15, unitario: 39.9, minimo: 25 },
      { numero: '4', descricao: '', quantidade: 1, unitario: 1 },
    ],
  };
  const robos = [
    { id: 'r1', licitacaoId: 77, itemNumero: 1, status: 'idle', descricao: 'Papel' },
    { id: 'r3', licitacaoId: 77, itemNumero: 3, status: 'running', descricao: 'Grampeador' },
    { id: 'rx', licitacaoId: 88, itemNumero: 2, status: 'idle', descricao: 'Caneta' },
  ];
  const plano = P.planoEnvioRobo(proposta, robos, { plataforma: 'bll' });
  assert.deepEqual(json(plano.atualizar.map((a) => [a.id, a.dados.teto, a.dados.piso, a.dados.custo])), [['r1', 32, 24.5, 21]]);
  assert.equal(plano.criar.length, 1);
  assert.deepEqual(json(plano.criar[0]), {
    descricao: 'Caneta', itemNumero: 2, licitacaoId: 77, teto: 45, piso: 45, custo: null, quantidade: 40, modoSeguro: true, plataforma: 'bll',
    pregaoRef: null, linkProcesso: null, disputaEm: null, empresaId: null, loteRef: '2',
    pisoConta: 'sem custo nem mínimo: piso = valor da proposta (não desce)', pisoConfirmado: false,
  });
  assert.deepEqual(json(plano.erros.map((e) => e.numero)), ['3']);
});

test('envio ao Robô: travas (sem valor, mínimo acima do unitário, abaixo do custo)', () => {
  const plano = P.planoEnvioRobo({ licitacaoId: null, itens: [
    { numero: '1', descricao: 'A', unitario: '', quantidade: 1 },
    { numero: '2', descricao: 'B', unitario: 10, minimo: 12, quantidade: 1 },
    { numero: '3', descricao: 'C', unitario: 10, minimo: 8, custo: 9, quantidade: 1 },
    { numero: '4', descricao: 'D', unitario: 10, custo: 11, quantidade: 1 },
  ] });
  assert.deepEqual(json(plano.erros.map((e) => [e.numero, e.motivo])), [
    ['1', 'sem valor unitário'], ['2', 'o mínimo é maior que o valor unitário'],
    ['3', 'o mínimo (ou o unitário) está abaixo do custo'], ['4', 'o mínimo (ou o unitário) está abaixo do custo'],
  ]);
  assert.equal(plano.criar.length + plano.atualizar.length, 0);
});

test('envio ao Robô sem licitação: casa pela descrição (sem acento e caixa)', () => {
  const plano = P.planoEnvioRobo({ itens: [{ numero: 'A', descricao: 'Cadeira Escolar', unitario: 100, quantidade: 2 }] },
    [{ id: 'r9', licitacaoId: null, descricao: 'cadeira escolar', status: 'stopped_at_floor' }]);
  assert.equal(plano.atualizar[0].id, 'r9');
  assert.equal(plano.atualizar[0].dados.itemNumero, null);
});

test('planilha da proposta: cabeçalho, vírgula decimal, margem e proteção', () => {
  const csv = P.exportarPropostaCsv({ itens: [{ numero: '1', descricao: '=Papel', marca: 'X', unidade: 'UN', quantidade: 2.5, unitario: 10, custo: 8 }, { numero: '2', descricao: '' }] });
  const [cab, l1, l2] = csv.replace('﻿', '').split('\r\n');
  assert.ok(cab.startsWith('Item;Descrição;Marca'));
  assert.equal(l1, "1;'=Papel;X;UN;2,5;10,00;25,00;8,00;;20,0");
  assert.equal(l2, '');
});

test('envio ao Robô: leva pregão, link, lote, empresa e data da disputa; piso sugerido pelo custo', () => {
  const plano = P.planoEnvioRobo({
    licitacaoId: null, empresaId: 'e1',
    licitacao: { numero: '15194/2026', abertura: '16/12/2026', hora: '09:00' },
    extras: { linkProcesso: 'https://bllcompras.com/Process/ProcessView?param1=x' },
    itens: [{ numero: '1', lote: '2', descricao: 'Saco infectante', quantidade: 1600, unitario: 1.2, custo: 0.9 }],
  }, [], { plataforma: 'bll', margemPct: 10 });
  const x = json(plano.criar[0]);
  assert.equal(x.pregaoRef, '15194/2026');
  assert.equal(x.loteRef, '2');
  assert.equal(x.linkProcesso, 'https://bllcompras.com/Process/ProcessView?param1=x');
  assert.equal(x.empresaId, 'e1');
  assert.equal(x.disputaEm, '2026-12-16T09:00:00-03:00');
  assert.equal(x.piso, 0.99); // 0,90 + 10%
  assert.equal(x.pisoConta, 'custo 0,90 + 10% = 0,99');
  assert.equal(x.pisoConfirmado, false);
  assert.equal(P.pisoSugerido(100, 105, 10).piso, 105); // nunca acima do teto
});
