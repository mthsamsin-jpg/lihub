// Ensaio de SOMBRA (Etapa 0.5): o caminho real com a sala simulada nunca cria comando de lance.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensaioSombra } from '../worker/ensaio-sombra.js';

test('ensaio SOMBRA: lê, entra em DESCONHECIDO, decide e não envia nada', async () => {
  const r = await ensaioSombra({ dizer: () => {}, passoMs: 60 });
  assert.equal(r.passou, true, JSON.stringify(r));
  assert.equal(r.comandosDeLance, 0);
  assert.equal(r.enviadosAoPortal, 0);
  assert.ok(r.decisoesSombra >= 2);
});
