// Navegador remoto (Compras.gov.br · Parte 0): ações limitadas e nada fica aberto à toa.
import test from 'node:test';
import assert from 'node:assert/strict';
import { criarNavegadorRemoto } from '../worker/navegador-remoto.js';

function playwrightFalso() {
  const feito = [];
  const pagina = {
    url: () => 'https://www.comprasnet.gov.br/x', title: async () => 'T', goto: async (u) => feito.push(['goto', u]),
    screenshot: async () => Buffer.from('jpg'),
    mouse: { click: async (x, y) => feito.push(['clique', x, y]), wheel: async (_x, dy) => feito.push(['rolar', dy]) },
    keyboard: { type: async (t) => feito.push(['texto', t]), press: async (k) => feito.push(['tecla', k]) },
  };
  const navegador = { newContext: async () => ({ newPage: async () => pagina }), close: async () => feito.push(['fechou']) };
  return { feito, carregar: async () => ({ chromium: { launch: async () => navegador } }) };
}

test('navegador remoto: abre, age e fecha; limita clique, texto e teclas', async () => {
  const pw = playwrightFalso();
  const n = criarNavegadorRemoto({ carregarPlaywright: pw.carregar, log: {} });
  await assert.rejects(n.tela(), /Nenhuma janela/);
  const e = await n.abrir('https://www.comprasnet.gov.br/seguro/loginPortalUASG.asp');
  assert.equal(e.aberto, true);
  await n.agir({ tipo: 'clique', x: 5000, y: -3 });
  await n.agir({ tipo: 'texto', texto: 'x'.repeat(500) });
  await n.agir({ tipo: 'tecla', tecla: 'Enter' });
  await assert.rejects(n.agir({ tipo: 'tecla', tecla: 'F12' }), /inválida/);
  await assert.rejects(n.agir({ tipo: 'qualquer' }), /inválida/);
  assert.deepEqual(pw.feito.find((f) => f[0] === 'clique'), ['clique', 1000, 0]);
  assert.equal(pw.feito.find((f) => f[0] === 'texto')[1].length, 200);
  await n.fechar();
  assert.equal(n.aberto(), false);
  assert.ok(pw.feito.some((f) => f[0] === 'fechou'));
});
