// Etapa C (pós-83/2026): toast por cima não tira o robô da sala; reentrada em 5–10 s, máx. 10/min.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { esperaReentradaMs } from '../worker/lance-regras.js';
import { ComprasnetAdapter } from '../worker/adaptadores/ComprasnetAdapter.js';

test('reentrada: sempre entre 5 e 10 s; T-2 min = 5 s', () => {
  fc.assert(fc.property(fc.integer({ min: 0, max: 50 }), fc.double({ min: 0, max: 0.9999, noNaN: true }), (n, r) => {
    const ms = esperaReentradaMs(n, { rand: () => r, recentes: [] });
    return ms >= 5_000 && ms <= 10_000;
  }));
  assert.equal(esperaReentradaMs(3, { perto: true }), 5_000);
});

test('reentrada: 10 tentativas no último minuto = espera o minuto fechar', () => {
  const agora = 100_000;
  const recentes = Array.from({ length: 10 }, (_, i) => agora - 50_000 + i * 1000);
  assert.equal(esperaReentradaMs(1, { recentes, agora }), 10_000);
});

// Fixture do evento 10:08 (83/2026): toast de sucesso visível por cima do botão de mensagens.
const pagina = (toastSome) => ({
  locator: () => ({ first: () => ({
    isVisible: async () => true,
    waitFor: async () => { if (!toastSome) throw new Error('timeout'); },
    click: async () => { throw new Error('elemento coberto pelo toast'); },
  }) }),
});

test('toast: espera sumir; se não sumir, pula as mensagens e NÃO lança erro (não sai da sala)', async () => {
  process.env.LANCE_MANUAL_V3 = '1';
  try {
    const a = Object.create(ComprasnetAdapter.prototype);
    a.sel = { sala: { mensagens: { abrir: 'x', card: 'y', fechar: 'z', painel: 'w' } } };
    a.ultimasMensagens = [{ autor: 'Pregoeiro', texto: 'anterior' }];
    a.pagina = pagina(false);
    assert.deepEqual(await a.lerMensagens({ agora: 1 }), a.ultimasMensagens);
    a.pagina = pagina(true); a.mensagensEm = null;
    assert.deepEqual(await a.lerMensagens({ agora: 2 }), a.ultimasMensagens); // clique falha -> mantém as antigas
  } finally { delete process.env.LANCE_MANUAL_V3; }
});

test('toast: sem a opção V3, comportamento antigo (erro sobe)', async () => {
  const a = Object.create(ComprasnetAdapter.prototype);
  a.sel = { sala: { mensagens: { abrir: 'x', card: 'y', fechar: 'z', painel: 'w' } } };
  a.pagina = { ...pagina(true), keyboard: { press: async () => {} } };
  await assert.rejects(a.lerMensagens({ agora: 1 }), /coberto/);
});

test('5a: a partir de T-2 min tenta a sala a cada 5 s (máx. 10/min)', async () => {
  const { pertoDaAbertura } = await import('../worker/lance-regras.js');
  const t = Date.parse('2026-12-15T13:00:00Z');
  assert.equal(pertoDaAbertura('2026-12-15T13:00:00Z', t - 121_000), false);
  assert.equal(pertoDaAbertura('2026-12-15T13:00:00Z', t - 119_000), true);
  assert.equal(pertoDaAbertura('2026-12-15T13:00:00Z', t + 30 * 60_000), true);
  assert.equal(pertoDaAbertura(null, t), false);
  assert.equal(esperaReentradaMs(4, { perto: true, recentes: [], agora: t }), 5_000);
  const cheio = Array.from({ length: 10 }, (_, i) => t - 30_000 + i);
  assert.ok(esperaReentradaMs(1, { perto: true, recentes: cheio, agora: t }) > 5_000);
});
