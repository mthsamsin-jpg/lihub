// Etapa 1 (12/12/2026): flags da BLL por portal, padrão desligado; o servidor nunca dá lance na BLL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { travaSessaoBll, bllLanceServidor, bllAutoServidor, bllLancePC, bllAutoPC } from '../worker/bll-flags.js';

test('flags da BLL: ausentes ou 0 = desligadas', () => {
  for (const env of [{}, { ROBO_BLL_LANCE: '0', ROBO_BLL_AUTO: '0', BLL_LANCE: '0', BLL_AUTO: '0' }]) {
    assert.equal(bllLanceServidor(env) || bllAutoServidor(env) || bllLancePC(env) || bllAutoPC(env), false);
  }
});

test('trava BLL: monitorar (SOMBRA) sempre pode', () => {
  assert.equal(travaSessaoBll({ modo: 'monitorar', env: {} }).ok, true);
});

test('trava BLL: lance pelo servidor (Chrome sem tela) é sempre recusado, mesmo com tudo em 1', () => {
  const env = { ROBO_BLL_LANCE: '1', ROBO_BLL_AUTO: '1' };
  assert.equal(travaSessaoBll({ modo: 'lances', origem: 'servidor', confirmarCada: true, env }).codigo, 'bll_servidor_sem_lance');
});

test('trava BLL: pelo PC, lance só com ROBO_BLL_LANCE=1 e automático só com ROBO_BLL_AUTO=1', () => {
  assert.equal(travaSessaoBll({ modo: 'lances', origem: 'local', confirmarCada: true, env: {} }).codigo, 'bll_lance_desligado');
  assert.equal(travaSessaoBll({ modo: 'lances', origem: 'local', confirmarCada: true, env: { ROBO_BLL_LANCE: '1' } }).ok, true);
  assert.equal(travaSessaoBll({ modo: 'lances', origem: 'local', confirmarCada: false, env: { ROBO_BLL_LANCE: '1' } }).codigo, 'bll_auto_desligado');
  assert.equal(travaSessaoBll({ modo: 'lances', origem: 'local', confirmarCada: false, env: { ROBO_BLL_LANCE: '1', ROBO_BLL_AUTO: '1' } }).ok, true);
});
