// Etapa 7: marcos T-60/T-30/T-15/T-5 e checklist completo (avisos não desarmam).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const ctx = vm.createContext({});
for (const f of ['agenda-pregao.js', 'prevoo.js']) vm.runInContext(readFileSync(new URL(`../site/js/dominio/${f}`, import.meta.url), 'utf8'), ctx);
const { marcoAtual, novosAvisos } = ctx.LH.dominio.agendaPregao;
const { avaliar } = ctx.LH.dominio.prevoo;
const T = Date.parse('2026-12-12T11:00:00Z');
const M = 60_000;

test('marco atual: fora de 60 min nada; depois T-60, T-30, T-15, T-5; após a hora, nada', () => {
  assert.equal(marcoAtual(T, T - 61 * M).marco, null);
  assert.equal(marcoAtual(T, T - 60 * M).marco.id, 'T-60');
  assert.equal(marcoAtual(T, T - 29 * M).marco.id, 'T-30');
  assert.match(marcoAtual(T, T - 29 * M).marco.texto, /ENSAIO/);
  assert.equal(marcoAtual(T, T - 14 * M).marco.id, 'T-15');
  assert.equal(marcoAtual(T, T - 1 * M).marco.id, 'T-5');
  assert.equal(marcoAtual(T, T + M).marco, null);
  assert.equal(marcoAtual(null, T).marco, null);
});

test('cada marco é avisado UMA vez por item', () => {
  const av = new Set();
  const itens = [{ id: 'a', disputaEm: new Date(T).toISOString(), descricao: 'Copo' }, { id: 'b', disputaEm: null }];
  assert.equal(novosAvisos(itens, T - 50 * M, av).length, 1);
  assert.equal(novosAvisos(itens, T - 45 * M, av).length, 0);
  const t30 = novosAvisos(itens, T - 30 * M, av);
  assert.equal(t30[0].marco, 'T-30');
  assert.equal(novosAvisos(itens, T - 4 * M, av)[0].marco, 'T-5');
});

test('checklist completo: agenda, regras, ensaio e PARAR TUDO; avisos não desarmam', () => {
  const base = { teto: 16, piso: 13, pisoConfirmado: true, licitacaoId: 1, plataforma: 'bll' };
  const props = [{ status: 'Enviada', licitacao_id: 1, numero: '1' }];
  const sem = avaliar({ item: base, propostas: props, empresa: 'e1' });
  const ids = sem.linhas.map((l) => l.id);
  for (const id of ['agenda', 'regras', 'ensaio', 'parar']) assert.ok(ids.includes(id), id);
  assert.equal(sem.linhas.find((l) => l.id === 'agenda').estado, 'aviso');
  assert.equal(sem.armado, true, 'aviso não desarma');
  const com = avaliar({ item: { ...base, disputaEm: '2026-12-12T11:00:00Z', regrasEdital: { intervalo_minimo_valor: { valor: 0.01 } } }, propostas: props, empresa: 'e1' });
  assert.equal(com.linhas.find((l) => l.id === 'agenda').estado, 'ok');
  assert.equal(com.linhas.find((l) => l.id === 'regras').estado, 'ok');
});
