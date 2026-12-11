// 5b (pós-83/2026): canal push (SSE) de comandos de lance, com volta automática ao polling.
// Servidor HTTP local de verdade (rota real de modo-real.js) + ponte real; nenhum portal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { ligarModoReal } from '../src/api/modo-real.js';
import { PonteLocalAdapter, LeituraLocal } from '../worker/adaptadores/PonteLocalAdapter.js';
import { ouvirComandosPush } from '../worker/robo-local.js';
import { VERSAO_ROBO_LOCAL } from '../worker/robo-local-protocolo.js';

async function montar() {
  const ponte = new PonteLocalAdapter({ portal: 'comprasnet', lances: true, limites: { piso: 3100, teto: 3500 }, respostaMs: 5_000, validadeMs: 8_000 });
  ponte.receber(LeituraLocal.parse({ fase: 'aberta', faseTexto: 'Etapa aberta', item: '1', leituraIncompleta: false, lances: [{ valor: 3300, autor: 'c', nosso: false }, { valor: 3400, autor: 'n', nosso: true }] }));
  const gerenciador = { pontePorChave: () => ({ sessao: { modo: 'monitorar' }, adaptador: ponte }) };
  const app = new Hono();
  ligarModoReal(app, { admin: null, cofre: null, gerenciador });
  const servidor = await new Promise((ok) => { const s = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, () => ok(s)); });
  const base = `http://127.0.0.1:${servidor.address().port}`;
  return { ponte, base, fechar: () => new Promise((r) => { servidor.closeAllConnections?.(); servidor.close(() => r()); }) };
}
const H = { 'x-robo-local': 'k.s', 'x-robo-versao': VERSAO_ROBO_LOCAL, 'x-robo-instancia': 'teste' };

test('5b: sem ROBO_PUSH o canal responde 404 (o PC continua no polling)', async () => {
  delete process.env.ROBO_PUSH;
  const m = await montar();
  try {
    const motivo = await ouvirComandosPush('k.s', async () => {}, () => true, fetch, m.base);
    assert.match(motivo, /404/);
  } finally { await m.fechar(); }
});

test('5b: push entrega o comando e mede antes (polling) × depois (push) num servidor local', async () => {
  process.env.ROBO_PUSH = '1';
  const m = await montar();
  const N = 15;
  const medir = async (receber) => {
    const tempos = [];
    for (let i = 0; i < N; i++) {
      const t0 = performance.now();
      const pedido = m.ponte.placeBid(3399 - i);
      const cmd = await receber();
      tempos.push(performance.now() - t0);
      m.ponte.resultadoComando({ id: cmd.id, ok: true });
      await pedido;
      await new Promise((r) => { setTimeout(r, 30); });
    }
    return tempos.reduce((a, b) => a + b, 0) / N;
  };
  try {
    // Antes: polling (uma requisição por comando).
    const polling = await medir(async () => {
      for (;;) {
        const j = await (await fetch(`${m.base}/api/robo-local/comando?espera=20000`, { headers: H })).json();
        if (j.comando) return j.comando;
      }
    });
    // Depois: SSE (uma conexão só).
    m.ponte.dono = null; // o "PC" do teste muda de instância entre as duas medidas
    const fila = []; let acordar = null; let vivo = true;
    const canal = ouvirComandosPush('k.s', async (c) => { fila.push(c); acordar?.(); }, () => vivo, fetch, m.base)
    await new Promise((r) => { setTimeout(r, 100); });
    const push = await medir(async () => { while (!fila.length) await new Promise((r) => { acordar = r; }); return fila.shift(); });
    vivo = false;
    console.log(`  ⏱ entrega do comando (servidor local): polling ${polling.toFixed(1)} ms × push ${push.toFixed(1)} ms (média de ${N})`);
    assert.ok(push > 0 && polling > 0);
    await m.fechar();
    assert.match(String(await canal.catch((e) => e.message)), /fechou|parado|sem sinal|terminated|fetch failed|socket/i);
  } finally { delete process.env.ROBO_PUSH; await m.fechar().catch(() => {}); }
});
