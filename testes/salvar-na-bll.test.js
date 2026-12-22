// "Salvar na BLL" (18/12/2026): documentos puxados da BIBLIOTECA da BLL pela função da própria página,
// lista do que falta, captcha resolvido pela pessoa e prova de que o botão NUNCA dá lance.
// Nada aqui acessa a BLL: Chromium local com HTML de teste e páginas falsas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BllAdapter, documentosNaPagina, respostaDoSalvarNaPagina } from '../worker/adaptadores/BllAdapter.js';
import { exigidosDoEditalNaPagina, situacaoDocumentos, DOCUMENTOS_POR_PORTAL } from '../worker/adaptadores/bll-documentos.js';
import { SELETORES } from '../worker/adaptadores/seletores.js';

const sd = SELETORES.bll.proposta.documentos;
const HTML = readFileSync(new URL('./fixtures/bll-documentos-proposta.html', import.meta.url), 'utf8');
// Biblioteca SIMULADA: a função da página preenche só os documentos que "existem" na biblioteca.
const biblioteca = (tem) => `<script>window.AddLastDocuments = function () { setTimeout(function () {
  ${JSON.stringify(tem)}.forEach(function (id) { var i = document.querySelector('[id="' + id + '"] input[name*=ServerFileName]'); if (i) { i.value = id + '.pdf'; i.closest('tr').cells[3].textContent = '31/01/2027'; } });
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

const HOJE = () => new Date(2026, 11, 21); // 21/12/2026
const EXIGIDOS_HTML = readFileSync(new URL('./fixtures/bll-documentos-exigidos.html', import.meta.url), 'utf8');

test('documentos: lê a tabela real da proposta (arquivo, "Expira em", SIM/NÃO)', { skip: !navegadorOk && "sem navegador" }, async () => {
  await comPagina('', async (_a, p) => {
    const docs = await p.evaluate(documentosNaPagina, sd);
    assert.deepEqual(docs.map((d) => [d.id, !!d.arquivo, d.expira, d.obrigatorio]), [
      ['11', true, '31/01/2027', true], ['14', false, '', true], ['10510', false, '', true], ['45', false, '', false]]);
  });
});

test('documentos: lê a aba "Documentos" do edital (estrutura real, janela com id aleatório)', { skip: !navegadorOk && "sem navegador" }, async () => {
  const navegador = await chromium.launch(navegadorOk);
  try {
    const p = await navegador.newPage();
    await p.setContent(EXIGIDOS_HTML);
    await p.locator(sd.botaoExigidos).click();
    const lidos = await p.evaluate(exigidosDoEditalNaPagina);
    assert.equal(lidos.length, 5);
    assert.deepEqual(lidos.filter((d) => d.obrigatorio).map((d) => d.nome), ['Cadastro de CNPJ', 'Certidão conjunta de débitos relativos a Tributos Federais', 'Certidão Negativa de Impedimento de Licitação (TCE/SP)']);
    await p.setContent('<table><tr><th>Outra</th><th>Coisa</th></tr></table>');
    assert.equal(await p.evaluate(exigidosDoEditalNaPagina), null, 'tabela diferente = ilegível');
  } finally { await navegador.close(); }
});

const EXIGIDOS = [
  { nome: 'Cadastro de CNPJ', obrigatorio: true },
  { nome: 'Certidão conjunta de débitos relativos a Tributos Federais', obrigatorio: true },
  { nome: 'Certidão Negativa de Impedimento de Licitação (TCE/SP)', obrigatorio: true },
  { nome: 'Outros documentos', obrigatorio: false },
];

test('documentos (anexo PENDENTE): obrigatório sem arquivo -> para e NÃO chama o anexo sem permissão', { skip: !navegadorOk && "sem navegador" }, async () => {
  await comPagina(biblioteca(['14', '10510']) + '<script>window.chamado=0;var f=window.AddLastDocuments;window.AddLastDocuments=function(){window.chamado++;f();};</script>', async (a, p) => {
    a.hoje = HOJE;
    await assert.rejects(a.prepararDocumentos(EXIGIDOS), (e) => e.codigo === 'anexo_pendente' && /PENDENTE/.test(e.message) && /Tributos Federais/.test(e.message) && !/Outros documentos/.test(e.message));
    assert.equal(await p.evaluate(() => window.chamado), 0);
  });
});

test('documentos (anexo liberado para o teste real): anexa, relê e segue; opcional ausente não bloqueia', { skip: !navegadorOk && "sem navegador" }, async () => {
  await comPagina(biblioteca(['14', '10510']), async (a) => {
    a.hoje = HOJE; a.permitirAnexoPendente = true;
    const r = await a.prepararDocumentos(EXIGIDOS);
    assert.deepEqual(r.anexados.length, 2);
    assert.equal(r.itens.find((i) => i.nome === 'Outros documentos').situacao, 'opcional_ausente');
  });
});

test('documentos: anexo não trouxe um obrigatório -> lista QUAL e para', { skip: !navegadorOk && "sem navegador" }, async () => {
  await comPagina(biblioteca(['14']), async (a) => {
    a.hoje = HOJE; a.permitirAnexoPendente = true;
    await assert.rejects(a.prepararDocumentos(EXIGIDOS), (e) => e.codigo === 'documentos_faltando' && /TCE\/SP\) \(falta/.test(e.message) && !/Tributos Federais/.test(e.message) && /Nada foi preenchido nem salvo/.test(e.message));
  });
});

// ---- Fluxo completo com página falsa: ordem, captcha e "nunca dá lance" ----
const sp = SELETORES.bll.proposta;
const ITEM = { numero: '1', lote: '2', valorTexto: '5,94', marca: 'COPOPLAST', modelo: 'COPO 180 ML' };
const DOC_OK = { id: 'd1', nome: 'CND', arquivo: 'cnd.pdf', expira: '31/01/2027', obrigatorio: true };
function paginaFalsa({ docs = [DOC_OK], exigidos = [{ nome: 'CND', obrigatorio: true }], captchaVezes = 0, respostas = [{ tipo: 'confirmar' }, { tipo: 'salva' }] } = {}) {
  const cliques = [];
  let captcha = captchaVezes;
  const valores = { [sp.valor]: '5,9400', [sp.marca]: ITEM.marca, [sp.modelo]: ITEM.modelo };
  const loc = (sel) => {
    const l = {
      first: () => l, nth: () => l, locator: (s) => loc(s),
      filter: () => ({ ...l, count: async () => (/recaptcha|hcaptcha|turnstile/.test(sel) && captcha > 0 ? 1 : 0) }),
      click: async () => { cliques.push(sel); }, check: async () => { cliques.push(`check ${sel}`); },
      press: async () => {}, pressSequentially: async () => { cliques.push(`digitou ${sel}`); }, blur: async () => {},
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
      if (fn === exigidosDoEditalNaPagina) return exigidos;
      if (typeof arg === 'string') { cliques.push(`função da página ${arg}`); return true; }
      return arg && arg.linhaItem ? { me: null, linhas: [{ id: 'batchItemProp2', lote: '2', valor: '', marca: '', modelo: '' }] } : undefined;
    },
  };
}
function adaptador(p) {
  const a = new BllAdapter({ credencial: { login: 'x', senha: '1' }, log: { info() {}, aviso() {}, erro() {} } });
  a.pagina = p; a.hoje = HOJE; a.agoraMs = 0; a.relogio = () => a.agoraMs; a.dormir = async (ms) => { a.agoraMs += ms; };
  a.placeBid = async () => { throw new Error('LANCE CHAMADO'); };
  a.placeBidAgora = async () => { throw new Error('LANCE CHAMADO'); };
  return a;
}
const seletoresDeLance = Object.values(SELETORES.bll.lance).filter((v) => typeof v === 'string');

test('Salvar na BLL: preenche, puxa documentos, salva UMA vez e devolve o horário; nunca toca em lance', async () => {
  const p = paginaFalsa();
  const r = await adaptador(p).cadastrarProposta({ itens: [ITEM], linkProcesso: 'https://bllcompras.com/Process/ProcessView?param1=x', me: true });
  assert.equal(r.resposta, 'salva');
  assert.ok(!Number.isNaN(Date.parse(r.salvaEm)));
  assert.equal(p.cliques.filter((c) => c === sp.salvar).length, 1);
  assert.ok(!p.cliques.some((c) => seletoresDeLance.includes(c) || /Bid|Lance|lance/.test(c)), `clicou em lance: ${p.cliques}`);
});

const LINK = 'https://bllcompras.com/Process/ProcessView?param1=x';
const digitou = (p) => p.cliques.some((c) => c.startsWith('digitou ') || c.startsWith('check '));

test('ORDEM: o fluxo NUNCA preenche item antes de os documentos estarem conferidos/anexados', async () => {
  const p = paginaFalsa();
  const ordem = [];
  const a = adaptador(p);
  const orig = a.prepararDocumentos.bind(a);
  a.prepararDocumentos = async (x) => { ordem.push(`documentos (itens já tocados? ${digitou(p)})`); const r = await orig(x); ordem.push('documentos ok'); return r; };
  await a.cadastrarProposta({ itens: [ITEM], linkProcesso: LINK, me: true });
  assert.deepEqual(ordem, ['documentos (itens já tocados? false)', 'documentos ok']);
  const iDoc = p.cliques.indexOf(sd.botaoExigidos);
  const iPrimeiroItem = p.cliques.findIndex((c) => c.startsWith('check ') || c.startsWith('digitou '));
  assert.ok(iDoc >= 0 && iPrimeiroItem > iDoc, `ordem errada: ${p.cliques}`);
  assert.ok(p.cliques.indexOf(sp.salvar) > iPrimeiroItem);
  assert.equal(DOCUMENTOS_POR_PORTAL.bll.documentosAntesDaProposta, true);
});

for (const [nome, opc, codigo] of [
  ['documento obrigatório faltando', { docs: [{ id: 'd1', nome: 'CND', arquivo: '', expira: '', obrigatorio: true }] }, 'anexo_pendente'],
  ['documento vencido', { docs: [{ id: 'd1', nome: 'CND', arquivo: 'cnd.pdf', expira: '20/12/2026', obrigatorio: true }] }, 'documentos_vencidos'],
  ['tabela de documentos vazia', { docs: [] }, 'documentos_ilegiveis'],
  ['tabela de documentos ilegível', { docs: null }, 'documentos_ilegiveis'],
  ['lista do edital ilegível', { exigidos: null }, 'documentos_ilegiveis'],
  ['exigido pelo edital mas fora da tela da proposta', { exigidos: [{ nome: 'CND', obrigatorio: true }, { nome: 'FGTS', obrigatorio: true }] }, 'documentos_faltando'],
]) {
  test(`Salvar na BLL: ${nome} -> para ANTES de preencher qualquer item e NÃO clica Salvar`, async () => {
    const p = paginaFalsa(opc);
    await assert.rejects(adaptador(p).cadastrarProposta({ itens: [ITEM], linkProcesso: LINK, me: true }), (e) => e.codigo === codigo && e.depoisDoSalvar === false && /Nada foi preenchido nem salvo/.test(e.message));
    assert.ok(!p.cliques.includes(sp.salvar));
    assert.ok(!digitou(p), `preencheu item: ${p.cliques}`);
    assert.ok(!p.cliques.some((c) => c.startsWith('função da página')), 'anexo PENDENTE não pode rodar sem permissão');
  });
}

test('Salvar na BLL: opcional ausente não bloqueia; vence em até 3 dias = aviso e segue', async () => {
  const p = paginaFalsa({ docs: [{ ...DOC_OK, expira: '23/12/2026' }], exigidos: [{ nome: 'CND', obrigatorio: true }, { nome: 'Outros documentos', obrigatorio: false }] });
  const r = await adaptador(p).cadastrarProposta({ itens: [ITEM], linkProcesso: LINK, me: true });
  assert.equal(r.resposta, 'salva');
  assert.deepEqual(r.documentos.avisos, ['CND vence em 23/12/2026']);
  assert.equal(r.documentos.itens.find((i) => i.nome === 'Outros documentos').situacao, 'opcional_ausente');
});

test('validade: vencido bloqueia, hoje ainda vale (aviso), 3 dias avisa, 4 dias ok', () => {
  const sit = (expira) => situacaoDocumentos({ exigidos: [{ nome: 'X', obrigatorio: true }], naProposta: [{ id: '1', nome: 'X', arquivo: 'x.pdf', expira, obrigatorio: true }], hoje: HOJE() }).itens[0].situacao;
  assert.equal(sit('20/12/2026'), 'vencido');
  assert.equal(sit('21/12/2026'), 'vence_hoje', 'vence hoje ainda vale');
  assert.equal(sit('24/12/2026'), 'vence_logo');
  assert.equal(sit('25/12/2026'), 'ok');
  assert.equal(sit(''), 'sem_validade');
  assert.equal(sit('31/02/2027'), 'sem_validade');
});

test('a lista de obrigatórios vem do EDITAL (nada fixo) e compara nomes sem acento/caixa', () => {
  const r = situacaoDocumentos({ exigidos: [{ nome: 'Certidão  FGTS', obrigatorio: true }], naProposta: [{ id: '1', nome: 'certidao fgts', arquivo: 'f.pdf', expira: '01/02/2027', obrigatorio: true }], hoje: HOJE() });
  assert.deepEqual(r.bloqueios, []);
  const fonte = readFileSync(new URL('../worker/adaptadores/bll-documentos.js', import.meta.url), 'utf8');
  assert.doesNotMatch(fonte, /CNDT|FGTS|Cadastro de CNPJ/, 'sem lista fixa de documentos no código');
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

// ---- Edital SEM documentos: só segue com o clique "Confirmo: este edital não exige documentos" ----
test('sem documentos no edital e SEM o clique -> o robô NUNCA segue (nenhum item, nenhum Salvar)', async () => {
  for (const docs of [[], null]) {
    const p = paginaFalsa({ exigidos: [], docs });
    const a = adaptador(p);
    for (const v of [undefined, false, 'true', 1]) {
      a.semDocumentosConfirmado = v;
      await assert.rejects(a.cadastrarProposta({ itens: [ITEM], linkProcesso: LINK, me: true }), (e) => e.codigo === 'sem_documentos_confirmar' && /Confirmo: este edital não exige documentos/.test(e.message));
    }
    assert.ok(!p.cliques.includes(sp.salvar));
    assert.ok(!digitou(p), `preencheu item: ${p.cliques}`);
  }
});

test('sem documentos no edital COM o clique -> segue e salva', async () => {
  const p = paginaFalsa({ exigidos: [], docs: [] });
  const a = adaptador(p);
  a.semDocumentosConfirmado = true;
  const r = await a.cadastrarProposta({ itens: [ITEM], linkProcesso: LINK, me: true });
  assert.equal(r.resposta, 'salva');
  assert.equal(r.documentos.semDocumentosConfirmado, true);
});

test('clique não libera quando o edital EXIGE documentos ou a lista é ilegível', async () => {
  for (const opc of [{ exigidos: [{ nome: 'CND', obrigatorio: true }], docs: [] }, { exigidos: null }, { exigidos: [], docs: [{ id: 'd1', nome: 'CND', arquivo: '', expira: '', obrigatorio: true }] }]) {
    const p = paginaFalsa(opc);
    const a = adaptador(p);
    a.semDocumentosConfirmado = true;
    await assert.rejects(a.cadastrarProposta({ itens: [ITEM], linkProcesso: LINK, me: true }), (e) => ['documentos_ilegiveis', 'anexo_pendente'].includes(e.codigo));
    assert.ok(!p.cliques.includes(sp.salvar));
    assert.ok(!digitou(p));
  }
});

test('vence hoje: segue com aviso bem visível', async () => {
  const p = paginaFalsa({ docs: [{ ...DOC_OK, expira: '21/12/2026' }] });
  const r = await adaptador(p).cadastrarProposta({ itens: [ITEM], linkProcesso: LINK, me: true });
  assert.equal(r.resposta, 'salva');
  assert.deepEqual(r.documentos.avisos, ['CND vence HOJE (21/12/2026): pode vencer antes da habilitação']);
});

test('servidor: confirmação só com o campo exato do clique, e fica registrada (quem, quando, qual proposta)', () => {
  const servidor = readFileSync(new URL('../src/api/proposta-envio.js', import.meta.url), 'utf8');
  assert.match(servidor, /pedido\.sem_documentos_confirmado === true/);
  const i = servidor.indexOf("'proposta_sem_documentos_confirmado'");
  assert.ok(i > 0 && servidor.indexOf('robo.semDocumentosConfirmado = true') > i, 'registra ANTES de liberar o robô');
  assert.match(servidor.slice(i - 120, i + 200), /registrar\(usuario, proposta\.organizacao_id, 'proposta_sem_documentos_confirmado', \{ proposta: proposta\.numero[^}]*confirmadoEm/);
  const tela = readFileSync(new URL('../site/js/modulos/propostas.js', import.meta.url), 'utf8');
  assert.match(tela, /Confirmo: este edital não exige documentos/);
  assert.match(tela, /delete janela\.dataset\.semDocumentos/, 'o clique vale só para um envio');
});
