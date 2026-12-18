// "Salvar na BLL" (18/12/2026): documentos puxados da BIBLIOTECA da BLL pela função da própria página,
// lista do que falta, captcha resolvido pela pessoa e prova de que o botão NUNCA dá lance.
// Nada aqui acessa a BLL: Chromium local com HTML de teste e páginas falsas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BllAdapter, documentosNaPagina, respostaDoSalvarNaPagina } from '../worker/adaptadores/BllAdapter.js';
import { SELETORES } from '../worker/adaptadores/seletores.js';

const sd = SELETORES.bll.proposta.documentos;
const HTML = readFileSync(new URL('./fixtures/bll-documentos-proposta.html', import.meta.url), 'utf8');
// Biblioteca SIMULADA: a função da página preenche só os documentos que "existem" na biblioteca.
const biblioteca = (tem) => `<script>window.AddLastDocuments = function () { setTimeout(function () {
  ${JSON.stringify(tem)}.forEach(function (id) { var i = document.querySelector('#' + id + " input[name*='ServerFileName']"); if (i) i.value = id + '.pdf'; });
}, 300); };</script>`;

let chromium = null;
try { ({ chromium } = await import('playwright')); } catch { /* sem Playwright: pula */ }

// Navegador: o do Playwright ou, sem ele, o Chrome instalado. Sem nenhum, o teste aparece como PULADO (nunca "passa" vazio).
let navegadorOk = false;
if (chromium) {
  for (const op of [{}, { channel: 'chrome' }]) {
    try { const n = await chromium.launch(op); await n.close(); navegadorOk = op; break; } catch { /* tenta o próximo */ }
  }
}
async function comPagina(extra, fn) {
  const navegador = await chromium.launch(navegadorOk);
  try {
    const pagina = await navegador.newPage();
    await pagina.setContent(HTML + extra);
    const a = new BllAdapter({ credencial: { login: 'x', senha: '1' }, log: { info() {}, aviso() {}, erro() {} } });
    a.pagina = pagina;
    a.olharMs = 50;
    a.documentosMs = 3000;
    return await fn(a, pagina);
  } finally { await navegador.close(); }
}

test('documentos: lê a tabela real (vazio = sem arquivo; "Não" = opcional)', { skip: !navegadorOk && "sem navegador" }, async () => {
  await comPagina('', async (_a, p) => {
    const docs = await p.evaluate(documentosNaPagina, sd);
    assert.deepEqual(docs.map((d) => [d.nome, !!d.arquivo, d.obrigatorio]), [
      ['CARTÃO CNPJ', true, true], ['CND FEDERAL', false, true], ['CERTIDÃO TCE-SP', false, true], ['CATÁLOGO', false, false]]);
  });
});

test('documentos: puxa da biblioteca pela função da BLL e segue (opcional vazio não bloqueia)', { skip: !navegadorOk && "sem navegador" }, async () => {
  await comPagina(biblioteca(['doc2', 'doc3']), async (a) => {
    const r = await a.anexarDocumentosDaBiblioteca();
    assert.deepEqual(r.faltando, []);
    assert.deepEqual(r.anexados, ['CND FEDERAL', 'CERTIDÃO TCE-SP']);
  });
});

test('documentos: falta obrigatório na biblioteca -> lista QUAL e para (nada salvo)', { skip: !navegadorOk && "sem navegador" }, async () => {
  await comPagina(biblioteca(['doc2']), async (a) => {
    await assert.rejects(a.anexarDocumentosDaBiblioteca(), (e) => e.codigo === 'documentos_faltando' && /CERTIDÃO TCE-SP/.test(e.message) && !/CND FEDERAL/.test(e.message) && !/CATÁLOGO/.test(e.message) && /Nada foi salvo/.test(e.message));
  });
});

test('documentos: página sem a função da biblioteca -> lista o que falta e para', { skip: !navegadorOk && "sem navegador" }, async () => {
  await comPagina('', async (a) => {
    await assert.rejects(a.anexarDocumentosDaBiblioteca(), (e) => e.codigo === 'documentos_faltando' && /CND FEDERAL; CERTIDÃO TCE-SP/.test(e.message));
  });
});

// ---- Fluxo completo com página falsa: ordem, captcha e "nunca dá lance" ----
const sp = SELETORES.bll.proposta;
const ITEM = { numero: '1', lote: '2', valorTexto: '5,94', marca: 'COPOPLAST', modelo: 'COPO 180 ML' };
function paginaFalsa({ docs = [], captchaVezes = 0, respostas = [{ tipo: 'confirmar' }, { tipo: 'salva' }] } = {}) {
  const cliques = [];
  let captcha = captchaVezes;
  const valores = { [sp.valor]: '5,9400', [sp.marca]: ITEM.marca, [sp.modelo]: ITEM.modelo };
  const loc = (sel) => {
    const l = {
      first: () => l, nth: () => l, locator: (s) => loc(s),
      filter: () => ({ ...l, count: async () => (/recaptcha|hcaptcha|turnstile/.test(sel) && captcha > 0 ? 1 : 0) }),
      click: async () => { cliques.push(sel); }, check: async () => { cliques.push(`check ${sel}`); },
      press: async () => {}, pressSequentially: async () => {}, blur: async () => {},
      inputValue: async () => valores[sel] ?? '', waitFor: async () => {}, count: async () => 0,
      innerText: async () => (sel === 'body' ? 'PROMOTOR: PIRASSUNUNGA' : ''),
    };
    return l;
  };
  return {
    cliques, resolverCaptcha: () => { captcha = 0; },
    goto: async () => {}, reload: async () => {}, url: () => 'https://bllcompras.com/Proposal/Proposal?param1=x',
    locator: loc, screenshot: async () => Buffer.from('foto'),
    mouse: { click: async (x, y) => { cliques.push(`mouse ${x},${y}`); captcha = 0; } },
    evaluate: async (fn, arg) => {
      if (fn === respostaDoSalvarNaPagina) return respostas.length ? respostas.shift() : null;
      if (fn === documentosNaPagina) return docs;
      if (typeof arg === 'string') { cliques.push(`função da página ${arg}`); return true; }
      return arg && arg.linhaItem ? { me: null, linhas: [{ id: 'batchItemProp2', lote: '2', valor: '', marca: '', modelo: '' }] } : undefined;
    },
  };
}
function adaptador(p) {
  const a = new BllAdapter({ credencial: { login: 'x', senha: '1' }, log: { info() {}, aviso() {}, erro() {} } });
  a.pagina = p; a.agoraMs = 0; a.relogio = () => a.agoraMs; a.dormir = async (ms) => { a.agoraMs += ms; };
  a.placeBid = async () => { throw new Error('LANCE CHAMADO'); };
  a.placeBidAgora = async () => { throw new Error('LANCE CHAMADO'); };
  return a;
}
const seletoresDeLance = Object.values(SELETORES.bll.lance).filter((v) => typeof v === 'string');

test('Salvar na BLL: preenche, puxa documentos, salva UMA vez e devolve o horário; nunca toca em lance', async () => {
  const p = paginaFalsa({ docs: [{ id: 'd1', nome: 'CND', arquivo: 'cnd.pdf', obrigatorio: true }] });
  const r = await adaptador(p).cadastrarProposta({ itens: [ITEM], linkProcesso: 'https://bllcompras.com/Process/ProcessView?param1=x', me: true });
  assert.equal(r.resposta, 'salva');
  assert.ok(!Number.isNaN(Date.parse(r.salvaEm)));
  assert.equal(p.cliques.filter((c) => c === sp.salvar).length, 1);
  assert.ok(!p.cliques.some((c) => seletoresDeLance.includes(c) || /Bid|Lance|lance/.test(c)), `clicou em lance: ${p.cliques}`);
});

test('Salvar na BLL: documento obrigatório faltando -> NÃO clica Salvar', async () => {
  const p = paginaFalsa({ docs: [{ id: 'd1', nome: 'CND FEDERAL', arquivo: '', obrigatorio: true }] });
  await assert.rejects(adaptador(p).cadastrarProposta({ itens: [ITEM], linkProcesso: 'https://bllcompras.com/Process/ProcessView?param1=x', me: true }), (e) => e.codigo === 'documentos_faltando' && e.depoisDoSalvar === false);
  assert.ok(!p.cliques.includes(sp.salvar));
  assert.ok(p.cliques.includes(`função da página ${sd.puxarDaBiblioteca}`), 'tentou puxar da biblioteca');
});

test('Salvar na BLL: captcha -> espera a PESSOA clicar (o robô não contorna) e segue', async () => {
  const p = paginaFalsa({ captchaVezes: 1 });
  const a = adaptador(p);
  a.captchaHumano = true;
  a.dormir = async (ms) => { a.agoraMs += ms; await new Promise((r) => { setImmediate(r); }); }; // deixa a pessoa agir entre as olhadas
  const vez = a.cadastrarProposta({ itens: [ITEM], linkProcesso: 'https://bllcompras.com/Process/ProcessView?param1=x', me: true });
  for (let i = 0; i < 50 && !a.captcha; i += 1) await new Promise((r) => setTimeout(r, 1));
  assert.equal(a.captcha, true, 'mostra o captcha para a pessoa');
  assert.ok(!p.cliques.includes(sp.salvar), 'não salva antes de a pessoa resolver');
  await a.cliqueDaPessoa(100, 200);
  const r = await vez;
  assert.equal(r.resposta, 'salva');
  assert.ok(p.cliques.includes('mouse 100,200'));
});

test('Salvar na BLL: captcha sem ninguém para resolver -> para, nada salvo', async () => {
  const p = paginaFalsa({ captchaVezes: 1 });
  await assert.rejects(adaptador(p).cadastrarProposta({ itens: [ITEM], linkProcesso: 'https://bllcompras.com/Process/ProcessView?param1=x', me: true }), (e) => e.codigo === 'captcha');
  assert.ok(!p.cliques.includes(sp.salvar));
});

test('Salvar na BLL: captcha não resolvido a tempo -> para', async () => {
  const p = paginaFalsa({ captchaVezes: 1 });
  const a = adaptador(p);
  a.captchaHumano = true;
  a.captchaMs = 5000;
  await assert.rejects(a.cadastrarProposta({ itens: [ITEM], linkProcesso: 'https://bllcompras.com/Process/ProcessView?param1=x', me: true }), (e) => e.codigo === 'captcha' && /não foi resolvida/.test(e.message));
  assert.ok(!p.cliques.includes(sp.salvar));
});

test('Salvar na BLL: clique da pessoa só vale durante o captcha', async () => {
  const a = adaptador(paginaFalsa());
  await assert.rejects(a.cliqueDaPessoa(1, 1), (e) => e.codigo === 'captcha');
});

test('Salvar na BLL: o caminho do botão não tem código de lance (servidor e tela)', () => {
  const servidor = readFileSync(new URL('../src/api/proposta-envio.js', import.meta.url), 'utf8');
  assert.doesNotMatch(servidor, /placeBid|PerformBid|ROBO_BLL_LANCE|lanceManual|enviarLance/);
  const tela = readFileSync(new URL('../site/js/modulos/propostas.js', import.meta.url), 'utf8');
  const trecho = tela.slice(tela.indexOf('const enviarAoPortal'), tela.indexOf('const enviarComprasLocal'));
  assert.ok(trecho.includes("'Salvar na BLL'"));
  assert.doesNotMatch(trecho, /\/api\/robo|lance-manual|PerformBid|placeBid/);
});
