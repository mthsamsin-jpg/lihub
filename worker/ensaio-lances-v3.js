// Ensaio LOCAL do lance manual V3 (Etapas D e H, pós-83/2026). Roda o ComprasnetAdapter REAL
// (digita, clica, confere) numa sala SIMULADA montada com um DOM real capturado do Compras.gov.br
// (UNESP 54/2026, sem dados pessoais), num Chrome sem rede: TODA requisição é bloqueada.
// Nada sai do PC: 0 lances reais. Também mede o tempo de cada passo (antes V2 × depois V3).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { ComprasnetAdapter } from './adaptadores/ComprasnetAdapter.js';
import { executarLance } from './robo-local.js';
import { criarLimitadorManual, esperaReentradaMs } from './lance-regras.js';

const AQUI = dirname(fileURLToPath(import.meta.url));
const DOM = join(AQUI, 'mapeamentos', 'comprasnet', 'ao-vivo-unesp', 'dom-0014-080059.html');
const br4 = (v) => `R$ ${Number(v).toFixed(4).replace('.', ',').replace(/\B(?=(\d{3})+,)/g, '.')}`;

/** Sala simulada: o "portal" aceita, recusa, mostra toast, como em 83/2026. */
export function scriptSimulador({ latenciaMs }) {
  return `(() => {
    const q = (s) => document.querySelector(s);
    const lerBR = (t) => Number(String(t).replace(/[^0-9,]/g, '').replace(',', '.'));
    const fmt = (v) => 'R$ ' + v.toFixed(4).replace('.', ',').replace(/\\B(?=(\\d{3})+,)/g, '.');
    window.__sim = { cliques: 0, fechadoDado: false };
    // Troca o valor mostrado (texto "R$ ..." direto no div ou num span, como no DOM real).
    const troca = (el, v) => {
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) if (n.nodeValue.includes("R$")) { n.nodeValue = ' ' + fmt(v) + ' '; return; }
    };
    window.__simEstado = (s) => {
      q('[data-test=situacao-item]').textContent = ' ' + s.fase + ' ';
      troca(q('[data-test=valor-geral]'), s.melhor);
      troca(q('[data-test=valor-fornec]'), s.nosso);
      window.__sim.fechadoDado = false;
    };
    window.__toast = (tipo, ms) => {
      const t = document.createElement('div');
      t.className = 'p-toast-message p-toast-message-' + tipo;
      t.textContent = tipo === 'success' ? 'Lance enviado com sucesso' : 'Lance recusado';
      q('[data-test=toast-msgs]').appendChild(t);
      setTimeout(() => t.remove(), ms);
    };
    const campo = q('input[data-test=lance]');
    campo.removeAttribute('maxlength');
    q('button[data-test=btn-enviar-lance]').addEventListener('click', () => {
      window.__sim.cliques += 1;
      const v = lerBR(campo.value);
      const fase = q('[data-test=situacao-item]').textContent;
      setTimeout(() => {
        if (/fechada/i.test(fase) && window.__sim.fechadoDado) { window.__toast('error', 2500); return; }
        if (/fechada/i.test(fase)) window.__sim.fechadoDado = true;
        troca(q('[data-test=valor-fornec]'), v);
        window.__toast('success', 2500);
      }, ${latenciaMs});
    });
  })();`;
}

const LIM = { piso: 3100, teto: 3500, passo: 0.01 };
/** Roteiro H. espera: true = lance deve sair (ACEITO no simulador); false = deve ser barrado antes do clique. */
export const ROTEIRO_V3 = [
  { nome: 'intermediário (83/2026: 3.400 com melhor 3.099,99)', sala: { fase: 'Etapa aberta', melhor: 3099.99, nosso: 3500 }, valor: 3400, espera: true },
  { nome: 'cobre o melhor', sala: { fase: 'Etapa aberta', melhor: 3300, nosso: 3400 }, valor: 3299.99, espera: true },
  { nome: 'aleatório', sala: { fase: 'Etapa aberta (aleatório)', melhor: 3092.57, nosso: 3299.99 }, valor: 3250, espera: true },
  { nome: 'overlay: toast por cima no momento do lance', sala: { fase: 'Etapa aberta', melhor: 3092.57, nosso: 3250 }, valor: 3240, espera: true, toastMs: 1500 },
  { nome: 'recusa por intervalo (igual ao meu último)', sala: { fase: 'Etapa aberta', melhor: 3092.57, nosso: 3240 }, valor: 3240, espera: false },
  { nome: 'piso (3.099,99)', sala: { fase: 'Etapa aberta', melhor: 3092.57, nosso: 3240 }, valor: 3099.99, espera: false },
  { nome: 'fechada: lance único 3.100', sala: { fase: 'Etapa fechada', melhor: 3091.30, nosso: 3240 }, valor: 3100, espera: true, manterFechada: true },
  { nome: 'fechada: 2º lance (deve barrar)', sala: null, valor: 3100, espera: false },
];

export async function ensaioLancesV3({ dizer = console.log, chromium, executablePath, latenciaMs = 400, comparar = true } = {}) {
  if (!chromium) ({ chromium } = await import('playwright-core'));
  const antes = { v2: process.env.LANCE_MANUAL_V2, v3: process.env.LANCE_MANUAL_V3 };
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  let requisicoesBloqueadas = 0;
  try {
    const html = readFileSync(DOM, 'utf8').replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<noscript[\s\S]*?<\/noscript>/gi, '');
    const novaSala = async () => {
      const ctx = await browser.newContext();
      await ctx.route('**/*', (r) => { requisicoesBloqueadas += 1; return r.abort(); }); // nada sai deste PC
      const pagina = await ctx.newPage();
      await pagina.setContent(html, { waitUntil: 'domcontentloaded' });
      await pagina.addScriptTag({ content: scriptSimulador({ latenciaMs }) });
      const ad = new ComprasnetAdapter({ credencial: null, log: { info() {}, aviso() {} } });
      Object.assign(ad, { pagina, itemAlvo: '7' });
      return { ctx, pagina, ad };
    };

    // ---------- H: roteiro com LANCE_MANUAL_V3 ----------
    process.env.LANCE_MANUAL_V3 = '1'; delete process.env.LANCE_MANUAL_V2;
    const { ctx, pagina, ad } = await novaSala();
    const limitador = criarLimitadorManual();
    const resultados = [];
    for (const p of ROTEIRO_V3) {
      if (p.sala) await pagina.evaluate((s) => window.__simEstado(s), p.sala);
      if (p.toastMs) await pagina.evaluate((ms) => window.__toast('success', ms), p.toastMs);
      const cliquesAntes = await pagina.evaluate(() => window.__sim.cliques);
      const t0 = Date.now();
      const r = await executarLance(ad, { valor: p.valor, ...LIM, item: '7', validoPorMs: 15_000, manual: true }, { naSala: true, recebido: Date.now(), limitadorManual: limitador });
      const ms = Date.now() - t0;
      const clicou = (await pagina.evaluate(() => window.__sim.cliques)) > cliquesAntes;
      const passou = r.ok === p.espera && (p.espera || !clicou);
      resultados.push({ nome: p.nome, passou, ok: r.ok, ms, tempos: ad.ultimosTempos, erro: r.erro || null });
      dizer(`${passou ? '✅' : '❌'} ${p.nome}: R$ ${p.valor} -> ${r.ok ? `ACEITO no simulador em ${(ms / 1000).toFixed(1)} s` : `BARRADO (${r.erro})`}`);
      await pagina.waitForTimeout(p.toastMs ? 0 : 50);
    }
    // Queda e reentrada: a espera nova fica entre 5 e 10 s (antes: 60 s).
    const reent = [1, 2, 3, 6].map((n) => esperaReentradaMs(n));
    const reentradaOk = reent.every((ms) => ms >= 5_000 && ms <= 10_000);
    dizer(`${reentradaOk ? '✅' : '❌'} queda e reentrada: esperas ${reent.map((x) => (x / 1000).toFixed(1)).join(' / ')} s (antes: 60 s)`);
    await ctx.close();

    // ---------- D: antes (V2) × depois (V3), mesmo lance intermediário... V2 só aceita cobrir ----------
    let medida = null;
    if (comparar) {
      const medir = async (flag) => {
        delete process.env.LANCE_MANUAL_V2; delete process.env.LANCE_MANUAL_V3;
        process.env[flag] = '1';
        const s = await novaSala();
        await s.pagina.evaluate((x) => window.__simEstado(x), { fase: 'Etapa aberta', melhor: 3300, nosso: 3400 });
        const t0 = Date.now();
        const r = await executarLance(s.ad, { valor: 3299.99, ...LIM, item: '7', validoPorMs: 15_000, manual: true }, { naSala: true, recebido: Date.now(), limitadorManual: criarLimitadorManual() });
        const ms = Date.now() - t0;
        await s.ctx.close();
        return { ok: r.ok, ms, erro: r.erro || null };
      };
      medida = { antesV2: await medir('LANCE_MANUAL_V2'), depoisV3: await medir('LANCE_MANUAL_V3'), latenciaPortalSimuladaMs: latenciaMs };
      dizer(`⏱ lance (cobre o melhor) no simulador: antes V2 ${(medida.antesV2.ms / 1000).toFixed(1)} s × depois V3 ${(medida.depoisV3.ms / 1000).toFixed(1)} s (portal simulado: ${latenciaMs} ms)`);
    }
    const passou = resultados.every((r) => r.passou) && reentradaOk;
    return { passou, resultados, reentrada: reent, medida, lancesReais: 0, requisicoesBloqueadas };
  } finally {
    await browser.close().catch(() => {});
    for (const [k, n] of [['v2', 'LANCE_MANUAL_V2'], ['v3', 'LANCE_MANUAL_V3']]) { if (antes[k] === undefined) delete process.env[n]; else process.env[n] = antes[k]; }
  }
}
