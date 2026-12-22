// Teste de TELA (21/12/2026): bloco "Declarações" do Gerador de Proposta, no site real em modo
// demonstração (pasta site/ servida aqui mesmo; nada vai à internet nem ao Supabase).
// Prova: recolhido por padrão, aria e teclado, "Marcar todas" só nas gerais (com confirmação),
// "Desmarcar todas" pede confirmação quando há fato marcado, salvar com pendente abre o bloco e não
// salva, sem rolagem lateral no celular e alvos de 44 px. Prints em PRINTS_DIR, se definido.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';

const RAIZ = resolve('site');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.webp': 'image/webp' };
const servidor = http.createServer(async (q, r) => {
  const u = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  if (u === '/config.js') { r.writeHead(200, { 'content-type': 'text/javascript' }); return r.end('window.LH_CONFIG = { consentimentoCookies: false };'); }
  const f = normalize(join(RAIZ, u));
  if (!f.startsWith(RAIZ)) { r.writeHead(403); return r.end(); }
  try { const b = await readFile(f); r.writeHead(200, { 'content-type': TIPOS[extname(f)] || 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404); r.end(); }
});
await new Promise((ok) => { servidor.listen(0, '127.0.0.1', ok); });
const URL_GERADOR = `http://127.0.0.1:${servidor.address().port}/app.html#/proposta/criar`;
test.after(() => servidor.close());

let chromium = null;
try { ({ chromium } = await import('playwright')); } catch { /* sem Playwright */ }
let navegador = null;
if (chromium) for (const op of [{}, { channel: 'chrome' }]) { try { navegador = await chromium.launch(op); break; } catch { /* próximo */ } }
test.after(() => navegador?.close());
const pular = !navegador && 'sem navegador';

async function abrir(viewport = { width: 1366, height: 900 }) {
  const c = await navegador.newContext({ viewport });
  const p = await c.newPage();
  const erros = [];
  p.on('pageerror', (e) => erros.push(e.message));
  await p.goto(URL_GERADOR);
  await p.locator('#decl-toggle').waitFor();
  return { p, c, erros };
}
const marcadas = (p) => p.$$eval('#declaracoes [data-decl]', (l) => l.filter((d) => d.querySelector('input').checked).map((d) => d.dataset.decl));
const aceitarConfirmacao = async (p, sim = true) => {
  const j = p.locator('.modal-fundo:last-of-type');
  await j.waitFor();
  await j.locator(sim ? '.btn--primario, .btn--perigo' : '.btn--fantasma').last().click();
};

test('recolhido por padrão, nada marcado, aria certo e resumo vivo', { skip: pular }, async () => {
  const { p, c, erros } = await abrir();
  try {
    const b = p.locator('#decl-toggle');
    assert.equal(await b.getAttribute('aria-expanded'), 'false');
    assert.equal(await b.getAttribute('aria-controls'), 'decl-bloco');
    assert.equal(await p.locator('#decl-bloco').getAttribute('data-aberto'), '0');
    assert.equal(await p.locator('#decl-bloco').evaluate((e) => e.inert), true, 'fechado = fora do teclado');
    assert.deepEqual(await marcadas(p), []);
    assert.match(await b.innerText(), /0 de 12 marcadas/);
    assert.match(await b.innerText(), /10 obrigatórias sem marcar/);
    assert.equal(await b.getAttribute('data-estado'), 'vazio');
    assert.equal(await p.locator('[data-decl-live]').getAttribute('aria-live'), 'polite');
    assert.equal(await p.locator('#declaracoes [data-decl]').count(), 12, 'desenhado uma vez (escondido)');
    assert.deepEqual(erros, []);
  } finally { await c.close(); }
});

test('teclado: Enter e Espaço abrem/fecham; foco visível no botão', { skip: pular }, async () => {
  const { p, c } = await abrir();
  try {
    const b = p.locator('#decl-toggle');
    await b.focus();
    assert.ok(await b.evaluate((e) => e.matches(':focus-visible') || document.activeElement === e));
    const contorno = await b.evaluate((e) => getComputedStyle(e).outlineStyle);
    await p.keyboard.press('Enter');
    assert.equal(await b.getAttribute('aria-expanded'), 'true');
    assert.equal(await p.locator('#decl-bloco').evaluate((e) => e.inert), false);
    await p.keyboard.press('Space');
    assert.equal(await b.getAttribute('aria-expanded'), 'false');
    assert.notEqual(contorno, 'none', 'contorno de foco aparece');
  } finally { await c.close(); }
});

test('PROVA na tela: "Marcar todas" pede confirmação na 1ª vez e NUNCA marca as de fato', { skip: pular }, async () => {
  const { p, c } = await abrir();
  try {
    await p.locator('#decl-toggle').click();
    // Cancelar = nada muda.
    await p.locator('[data-acao="decl-marcar"]').click();
    assert.match(await p.locator('.modal-fundo:last-of-type').innerText(), /Você está declarando, em nome da empresa, que estas afirmações são verdadeiras\. Confirme que revisou\./);
    await aceitarConfirmacao(p, false);
    assert.deepEqual(await marcadas(p), []);
    // Confirmar = só as gerais.
    await p.locator('[data-acao="decl-marcar"]').click();
    await aceitarConfirmacao(p);
    const fato = ['impeditivo', 'menor', 'reserva', 'meepp', 'exequibilidade'];
    assert.deepEqual(await marcadas(p), ['ciencia', 'exigencias', 'custos', 'validade', 'pagamento', 'habilitacao', 'trabalhistas']);
    // Uma de fato marcada à mão + "Marcar todas" de novo (sem aviso): a de fato continua como a pessoa deixou.
    await p.locator('#declaracoes [data-decl="menor"] input').check();
    await p.locator('#declaracoes [data-decl="ciencia"] input').uncheck();
    await p.locator('[data-acao="decl-marcar"]').click();
    assert.equal(await p.locator('.modal-fundo').count(), 0, 'aviso só na 1ª vez da proposta');
    const m = await marcadas(p);
    assert.ok(m.includes('ciencia') && m.includes('menor'));
    assert.deepEqual(m.filter((id) => fato.includes(id)), ['menor']);
    assert.match(await p.locator('#decl-toggle').innerText(), /8 de 12 marcadas/);
    assert.equal(await p.locator('#declaracoes .decl-proposta__item--fato').count(), 5, 'as 5 de fato destacadas');
  } finally { await c.close(); }
});

test('"Desmarcar todas": com fato marcado pede confirmação; sem fato, desmarca direto', { skip: pular }, async () => {
  const { p, c } = await abrir();
  try {
    await p.locator('#decl-toggle').click();
    await p.locator('#declaracoes [data-decl="ciencia"] input').check();
    await p.locator('[data-acao="decl-desmarcar"]').click();
    assert.equal(await p.locator('.modal-fundo').count(), 0);
    assert.deepEqual(await marcadas(p), []);
    await p.locator('#declaracoes [data-decl="meepp"] input').check();
    await p.locator('#declaracoes [data-decl="ciencia"] input').check();
    await p.locator('[data-acao="decl-desmarcar"]').click();
    await aceitarConfirmacao(p, false);
    assert.deepEqual(await marcadas(p), ['ciencia', 'meepp'], 'cancelou: nada muda');
    await p.locator('[data-acao="decl-desmarcar"]').click();
    await aceitarConfirmacao(p);
    assert.deepEqual(await marcadas(p), []);
  } finally { await c.close(); }
});

test('salvar com obrigatória pendente: abre o bloco, destaca a 1ª e NÃO salva', { skip: pular }, async () => {
  const { p, c } = await abrir();
  try {
    let salvou = 0;
    await p.evaluate(() => { const o = window.LH.repo.salvarProposta; window.__salvou = 0; window.LH.repo.salvarProposta = async (...a) => { window.__salvou += 1; return o.apply(window.LH.repo, a); }; });
    // O navegador já barra o envio com campo obrigatório vazio; aqui o salvar é disparado direto,
    // para provar a trava das DECLARAÇÕES (a última barreira antes de gravar).
    await p.evaluate(() => document.querySelector('#form-proposta').dispatchEvent(new Event('submit', { cancelable: true })));
    await p.waitForTimeout(300);
    salvou = await p.evaluate(() => window.__salvou);
    assert.equal(salvou, 0, 'não salvou');
    assert.equal(await p.locator('#decl-toggle').getAttribute('aria-expanded'), 'true', 'abriu sozinho');
    assert.equal(await p.locator('#declaracoes [data-decl="ciencia"]').evaluate((e) => e.classList.contains('decl-proposta__item--pendente')), true);
    assert.equal(await p.evaluate(() => document.activeElement?.closest('[data-decl]')?.dataset.decl), 'ciencia', 'foco na 1ª pendente');
  } finally { await c.close(); }
});

test('estado aberto/fechado lembrado por proposta (só "1"/"0", nenhum texto)', { skip: pular }, async () => {
  const { p, c } = await abrir();
  try {
    await p.locator('#decl-toggle').click();
    assert.equal(await p.evaluate(() => localStorage.getItem('lh:decl-aberto:nova')), '1');
    await p.reload();
    await p.locator('#decl-toggle').waitFor();
    assert.equal(await p.locator('#decl-toggle').getAttribute('aria-expanded'), 'true');
    const chaves = await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('lh:decl')).map((k) => [k, localStorage.getItem(k)]));
    assert.ok(chaves.every(([, v]) => v === '0' || v === '1'));
  } finally { await c.close(); }
});

for (const largura of [360, 375, 414, 768, 1366]) {
  test(`visual ${largura} px: sem rolagem lateral; no celular botões empilhados com 44 px`, { skip: pular }, async () => {
    const { p, c } = await abrir({ width: largura, height: 900 });
    try {
      await p.locator('#decl-toggle').click();
      await p.waitForTimeout(400);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'rolagem lateral');
      const caixas = await p.$$eval('#decl-toggle, .decl-acoes .btn', (l) => l.map((e) => { const r = e.getBoundingClientRect(); return { a: r.height, x: r.left, w: r.width, y: r.top }; }));
      if (largura <= 560) {
        assert.ok(caixas.every((b) => b.a >= 44), `alvo menor que 44 px: ${JSON.stringify(caixas)}`);
        const [, ...acoes] = caixas;
        assert.ok(acoes.every((b, i) => i === 0 || b.y > acoes[i - 1].y), 'empilhados');
      }
      if (process.env.PRINTS_DIR) {
        await mkdir(process.env.PRINTS_DIR, { recursive: true });
        await p.locator('section:has(#declaracoes)').screenshot({ path: join(process.env.PRINTS_DIR, `declaracoes-${largura}.png`) });
      }
    } finally { await c.close(); }
  });
}
