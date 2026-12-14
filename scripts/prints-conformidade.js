// Prints e prova de bloqueio do banner, num servidor e Chrome LOCAIS e separados (sem rede externa).
// Rodar: node scripts/prints-conformidade.js  → docs/conformidade/prints/
import { chromium } from 'playwright-core';
import { mkdirSync, existsSync } from 'node:fs';
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { ligarSite } from '../src/api/site.js';

const raiz = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const saida = `${raiz}/docs/conformidade/prints`;
mkdirSync(saida, { recursive: true });
const app = new Hono();
const registros = [];
ligarSite(app, { publico: { supabaseUrl: 'https://exemplo.supabase.co', supabaseChave: 'sb_publishable_teste' }, registrarCookies: async (r) => registros.push(r), env: {} });
const PORTA = 4789;
const srv = serve({ fetch: app.fetch, port: PORTA, hostname: '127.0.0.1' });
const base = `http://127.0.0.1:${PORTA}`;
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync);
const b = await chromium.launch({ headless: true, ...(chrome ? { executablePath: chrome } : {}) });
const ctx = await b.newContext({ viewport: { width: 1280, height: 860 } });
// Nada sai para a internet: só o servidor local.
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
const p = await ctx.newPage();
const resultado = [];
const ok = (nome, cond) => { resultado.push(`${cond ? 'OK ' : 'FALHOU'} ${nome}`); };

await p.goto(`${base}/`);
await p.waitForSelector('#cookies-banner');
// Script de análise "plantado": só pode rodar depois do aceite.
await p.evaluate(() => { const s = document.createElement('script'); s.type = 'text/plain'; s.dataset.categoria = 'analise'; s.text = 'window.__analiseRodou = true'; document.head.appendChild(s); });
ok('antes do aceite, script de análise NÃO rodou', !(await p.evaluate(() => window.__analiseRodou)));
await p.screenshot({ path: `${saida}/01-banner-inicio.png` });
await p.click('[data-acao="recusar"]');
ok('recusar: continua sem rodar', !(await p.evaluate(() => window.__analiseRodou)));
await p.evaluate(() => document.querySelector('[data-rodape-legal]').scrollIntoView());
await p.screenshot({ path: `${saida}/02-rodape-inicio.png` });
await p.click('[data-preferencias-cookies]');
await p.waitForSelector('#cookies-banner input[data-cat]');
ok('personalizar: nada pré-marcado além do necessário', (await p.$$eval('#cookies-banner input[data-cat]:checked', (l) => l.length)) === 0);
await p.screenshot({ path: `${saida}/03-banner-personalizar.png` });
await p.check('input[data-cat="analise"]');
await p.click('[data-acao="salvar"]');
await p.waitForTimeout(200);
ok('depois de aceitar análise, o script rodou', await p.evaluate(() => window.__analiseRodou === true));
ok('marketing recusado: Meta Pixel não carregou', !(await p.evaluate(() => typeof window.fbq === 'function')));
await p.waitForTimeout(300);
ok('aceite registrado no servidor com versão', registros.some((r) => r.analise && !r.marketing && r.versao));

for (const [i, nome] of ['privacidade', 'termos', 'cookies', 'exclusao-de-dados', 'cancelamento'].entries()) {
  const r = await p.goto(`${base}/${nome}`);
  ok(`/${nome} abre sem login (${r.status()})`, r.status() === 200);
  await p.screenshot({ path: `${saida}/${String(i + 4).padStart(2, '0')}-${nome}.png`, fullPage: nome !== 'privacidade' && nome !== 'termos' });
}
await b.close();
srv.close();
console.log(resultado.join('\n'));
if (resultado.some((l) => l.startsWith('FALHOU'))) process.exit(1);
