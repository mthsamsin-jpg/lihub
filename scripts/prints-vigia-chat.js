// Prints da tela Vigia do Chat com dados FALSOS: servidor e Chrome locais, sem internet.
// node scripts/prints-vigia-chat.js  → docs/vigia-chat/prints/
import { existsSync, mkdirSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { chromium } from 'playwright-core';
import { ligarSite } from '../src/api/site.js';

const raiz = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const saida = `${raiz}/docs/vigia-chat/prints`;
mkdirSync(saida, { recursive: true });
const app = new Hono();
ligarSite(app, { publico: { supabaseUrl: 'https://exemplo.supabase.co', supabaseChave: 'sb_publishable_teste' }, registrarCookies: async () => {}, env: {} });
const srv = serve({ fetch: app.fetch, port: 4791, hostname: '127.0.0.1' });
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync);
const b = await chromium.launch({ headless: true, ...(chrome ? { executablePath: chrome } : {}) });
const erros = []; const res = [];
const ok = (nome, c) => res.push(`${c ? 'OK     ' : 'FALHOU '}${nome}`);

const t = Date.now(); const iso = (ms) => new Date(t + ms).toISOString();
const pregao = (o) => ({ empresa_id: 'e1', situacao: 'vigiando', link: 'https://cnetmobile.estaleiro.serpro.gov.br/', pendente: null, ultima_falha: null, leitura_confirmada: false, ultima_leitura_boa: iso(-8000), ...o });
const aviso = (o) => ({ visto_em: null, tentativas: 1, proximo_em: iso(30_000), criado_em: iso(-5000), prazo_em: null, ...o });
const DADOS = {
  empresas: [{ id: 'e1', nome: 'Alfa Modelo' }],
  pregoes: [
    pregao({ id: 'p1', portal: 'comprasnet', titulo: 'UASG 998887 · 1/2026' }),
    pregao({ id: 'p2', portal: 'comprasnet', titulo: 'UASG 998887 · 2/2026', ultima_leitura_boa: iso(-95_000), ultima_falha: 'O login no portal expirou.' }),
    pregao({ id: 'p3', portal: 'bll', titulo: 'Processo BLL', ultima_leitura_boa: null, pendente: 'A leitura do chat da BLL ainda não existe: falta uma captura real de uma mensagem.' }),
  ],
  avisos: [
    aviso({ id: 'a1', vigia_pregao_id: 'p1', nivel: 'URGENTE', prazo_em: iso(7_200_000), texto: 'Pregoeiro: ALFA MODELO COMERCIO LTDA, envie a proposta ajustada no prazo de 2 horas. <b>teste</b>\nMotivo: citou a sua empresa, pediu ou convocou' }),
    aviso({ id: 'a2', vigia_pregao_id: 'p1', nivel: 'ATENCAO', texto: 'Pregoeiro: Sessão suspensa.\nMotivo: andamento da sessão' }),
    aviso({ id: 'a3', vigia_pregao_id: 'p2', nivel: 'URGENTE', texto: 'VIGIA PAROU DE LER. Olhe o chat direto no portal. Motivo: O login no portal expirou.' }),
  ],
  config: { palavras: ['toner'], ignorar: [], email_principal: 'a@exemplo.com', email_segundo: '' },
  canais: { telegram: 'desconectado', telegram_segundo: 'desconectado', email: 'pendente' },
};

for (const [nome, viewport] of [['computador', { width: 1280, height: 1000 }], ['celular', { width: 375, height: 800 }]]) {
  const ctx = await b.newContext({ viewport });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const p = await ctx.newPage();
  p.on('pageerror', (e) => erros.push(e.message));
  await p.goto('http://127.0.0.1:4791/app.html', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.LH?.vistas?.['vigia-chat'] && LH.nuvem);
  ok(`${nome}: o item do menu nasce escondido`, await p.evaluate(() => { const e = document.querySelector('[data-oculto="vigia-chat"]'); return !e || getComputedStyle(e).display === 'none'; }));
  await p.evaluate((dados) => {
    document.getElementById('cookies-banner')?.remove();
    window.__sons = 0; window.__pedidos = [];
    LH.somAlerta = { tocar() { window.__sons += 1; return true; } };
    const repo = Object.create(LH.repo); Object.defineProperty(repo, 'modo', { value: 'real' }); LH.repo = repo;
    LH.nuvem.ctx = { organizacao: { id: 'org' }, perfil: {} };
    LH.nuvem.api = async (c, o) => { window.__pedidos.push([c, o?.metodo || 'GET', o?.corpo]); return c.endsWith('/mensagens') ? { mensagens: [] } : { agora: new Date().toISOString(), ...dados }; };
    document.body.replaceChildren(Object.assign(document.createElement('main'), { id: 'palco', className: 'conteudo' }), Object.assign(document.createElement('div'), { id: 'avisos' }));
    document.head.append(Object.assign(document.createElement('style'), { textContent: '.acesso{display:none!important}[data-reveal]{opacity:1!important;transform:none!important}' })); // a tela de login fica por cima
    const v = LH.vistas['vigia-chat']; const palco = document.getElementById('palco');
    palco.innerHTML = `<div class="vista">${v.render()}</div>`; window.__sair = v.montar(palco.firstElementChild);
  }, DADOS);
  await p.waitForSelector('[data-pregao="p3"]');
  await p.waitForTimeout(1200);
  ok(`${nome}: som tocou uma vez para os urgentes`, await p.evaluate(() => window.__sons) === 1);
  ok(`${nome}: prazo correndo`, /faltam 1:59:\d\d/.test(await p.textContent('[data-prazo="p1"]')));
  ok(`${nome}: texto do chat não vira HTML`, !(await p.$('[data-pregao="p1"] b:text("teste")')));
  ok(`${nome}: nada passa da largura da tela`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.screenshot({ path: `${saida}/${nome}.png`, fullPage: true });
  await p.click('[data-visto="p1"]');
  ok(`${nome}: "Estou vendo" manda só os avisos da tela`, JSON.stringify(await p.evaluate(() => window.__pedidos.find((x) => x[1] === 'POST')?.[2])) === '{"avisos":["a1","a2"]}');
  await p.click('[data-encerrar="p1"]'); await p.click('.modal .btn--perigo');
  await p.waitForTimeout(200);
  ok(`${nome}: parar de vigiar pede confirmação e envia`, await p.evaluate(() => window.__pedidos.some((x) => x[0].endsWith('/p1/encerrar')) && !document.querySelector('.modal')));
  await ctx.close();
}
await b.close(); srv.close();
ok('sem erro de JavaScript', !erros.length);
console.log(res.join('\n'), erros.slice(0, 5).join('\n'));
if (res.some((l) => l.startsWith('FALHOU'))) process.exitCode = 1;
