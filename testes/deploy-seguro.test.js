// Etapa 10: trava de deploy (decisão pura).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avaliarJanela } from '../scripts/deploy-seguro.js';

test('deploy: livre só sem sessão ativa, sem pregão em 2 h, testes verdes e banco acessível', () => {
  assert.equal(avaliarJanela({ sessoesAtivas: 0, proximas: [] }).pode, true);
  assert.equal(avaliarJanela({ sessoesAtivas: 1, proximas: [] }).pode, false);
  const p = avaliarJanela({ sessoesAtivas: 0, proximas: [{ id: 'x', pregao_ref: 'UNESP 54/2026', disputa_em: '2026-12-12T11:00:00Z' }] });
  assert.equal(p.pode, false);
  assert.match(p.motivos[0], /UNESP 54\/2026/);
  assert.equal(avaliarJanela({ sessoesAtivas: 0, proximas: [], testesOk: false }).pode, false);
  const b = avaliarJanela({ sessoesAtivas: 0, proximas: [], erroBanco: 'HTTP 500' });
  assert.equal(b.pode, false, 'sem banco = bloqueia (falha fechada)');
});
