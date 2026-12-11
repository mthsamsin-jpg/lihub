// Ensaio de SOMBRA (Etapa 0.5): o caminho real com a sala simulada nunca cria comando de lance.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensaioSombra } from '../worker/ensaio-sombra.js';

test('ensaio SOMBRA: lê, entra em DESCONHECIDO, decide e não envia nada', async () => {
  const r = await ensaioSombra({ dizer: () => {}, passoMs: 200 });
  assert.equal(r.passou, true, JSON.stringify(r));
  assert.equal(r.comandosDeLance, 0);
  assert.equal(r.enviadosAoPortal, 0);
  assert.ok(r.decisoesSombra >= 2);
});

test('exe 1.5.0: ensaio de LANCES no simulador — dupla leitura barra, watchdog/layout/faixa alertam, 0 enviados', async () => {
  const { ensaioLances } = await import('../worker/ensaio-sombra.js');
  const antes = process.env.ROBO_LEITURA_V2;
  const r = await ensaioLances({ dizer: () => {}, passoMs: 400, watchdogMs: 1500 });
  assert.equal(process.env.ROBO_LEITURA_V2, antes, 'flags restauradas depois do ensaio');
  assert.ok(r.decisoes.length > 0);
  assert.ok(r.duplaLeituraBarrou > 0);
  assert.ok(r.watchdog && r.alertaLayout && r.alertaFaixa);
  assert.equal(r.enviadosAoPortal, 0);
  assert.equal(r.passou, true);
});
