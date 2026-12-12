// Etapa C: o ensaio do exe (ensaio-bll) roda verde no simulador HIPOTÉTICO, com 0 lances reais.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensaioBll } from '../worker/ensaio-bll.js';

test('ensaio-bll: todos os cenários verdes, 0 lances reais', async () => {
  const r = await ensaioBll();
  for (const c of r.cenarios) assert.ok(c.ok, `${c.nome}: ${c.erro}`);
  assert.equal(r.lancesReais, 0);
  assert.ok(r.cenarios.length >= 12);
});
