// BLL (04/12/2026): a janela de confirmação do Salvar ("Ao salvar a proposta o licitante
// declara...", div.overlay > .popup, Não/Sim) e a sala ainda não aberta antes da disputa.
// Tudo com página FALSA: nenhum acesso à BLL.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BllAdapter, respostaDoSalvarNaPagina, salaAindaFechada, documentosNaPagina } from '../worker/adaptadores/BllAdapter.js';
import { exigidosDoEditalNaPagina } from '../worker/adaptadores/bll-documentos.js';
import { SELETORES } from '../worker/adaptadores/seletores.js';

const sp = SELETORES.bll.proposta;
const LINK = 'https://bllcompras.com/Process/ProcessView?param1=%5Bgkz%5DTOKEN';
const ITEM = { numero: '1', lote: '2', valorTexto: '1,20', marca: 'DESCARPACK', modelo: 'SACO INFECTANTE 100 L' };

/** Página falsa da proposta: registra cliques; respostas = o que a BLL "mostra" depois de cada passo. */
function paginaProposta(respostas) {
  const cliques = [];
  const valores = { [sp.valor]: '1,2000', [sp.marca]: ITEM.marca, [sp.modelo]: ITEM.modelo };
  const loc = (sel) => {
    const l = {
      first: () => l, nth: () => l, filter: () => l, locator: (s) => loc(s),
      click: async () => { cliques.push(sel); }, check: async () => { cliques.push(`check ${sel}`); },
      press: async () => {}, pressSequentially: async () => {}, blur: async () => {},
      inputValue: async () => valores[sel] ?? '', waitFor: async () => {}, count: async () => 0,
      innerText: async () => (sel === 'body' ? 'PROMOTOR: MUNICÍPIO DE SANTOS' : ''), isVisible: async () => false,
    };
    return l;
  };
  return {
    cliques,
    goto: async () => {}, reload: async () => {}, url: () => 'https://bllcompras.com/Proposal/Proposal?param1=x',
    locator: loc,
    screenshot: async () => Buffer.from('foto'),
    // A cada olhada (1 s) a BLL "mostra" a próxima resposta da lista; acabou a lista = nada na tela.
    evaluate: async (fn, arg) => {
      if (fn === respostaDoSalvarNaPagina) return respostas.length ? respostas.shift() : null;
      // Documentos em ordem (21/12): o edital exige 1 e ele já está anexado e válido.
      if (fn === exigidosDoEditalNaPagina) return [{ nome: 'CND', obrigatorio: true }];
      if (fn === documentosNaPagina) return [{ id: 'd1', nome: 'CND', arquivo: 'cnd.pdf', expira: '31/12/2099', obrigatorio: true }];
      return arg && arg.linhaItem ? { me: null, linhas: [{ id: 'batchItemProp2', lote: '2', valor: '', marca: '', modelo: '' }] } : undefined;
    },
  };
}

function adaptador(pagina) {
  const a = new BllAdapter({ credencial: { login: 'x', senha: '1' }, log: { info() {}, aviso() {}, erro() {} } });
  a.pagina = pagina;
  // Relógio falso: cada "dormir" anda o tempo (o teste não espera 90 s de verdade).
  a.agoraMs = 0;
  a.relogio = () => a.agoraMs;
  a.dormir = async (ms) => { a.agoraMs += ms; };
  return a;
}
const CARREGANDO = { tipo: 'carregando' };
const vezes = (n, x) => Array.from({ length: n }, () => x);

test('BLL Salvar: responde "Sim" na janela de confirmação e só então espera "Proposta Salva"', async () => {
  const p = paginaProposta([{ tipo: 'confirmar' }, { tipo: 'salva' }]);
  const r = await adaptador(p).cadastrarProposta({ itens: [ITEM], linkProcesso: LINK, me: true });
  assert.equal(r.gravados, 1);
  const iSalvar = p.cliques.indexOf(sp.salvar);
  const iSim = p.cliques.indexOf(sp.confirmar);
  assert.ok(iSalvar >= 0 && iSim > iSalvar, 'clica Salvar e depois Sim');
  assert.equal(p.cliques.filter((c) => c === sp.salvar).length, 1, 'Salvar uma vez só');
  assert.ok(p.cliques.includes(`check ${sp.me}`), 'ME/EPP declarado');
});

test('BLL Salvar: "Carregando" é ESPERA: aguarda de 10 a 40 s até "Proposta Salva"', async () => {
  for (const s of [10, 25, 40]) {
    const p = paginaProposta([{ tipo: 'confirmar' }, ...vezes(s, CARREGANDO), { tipo: 'salva' }]);
    const a = adaptador(p);
    const r = await a.cadastrarProposta({ itens: [ITEM], linkProcesso: LINK, me: true });
    assert.equal(r.confirmacao, 'bll', `${s} s`);
    assert.equal(a.agoraMs, s * 1000, 'olhou a cada 1 s');
    assert.equal(p.cliques.filter((c) => c === sp.salvar).length, 1);
  }
});

test('BLL Salvar: "Carregando" some sem mensagem = segue para a conferência pela releitura', async () => {
  const p = paginaProposta([{ tipo: 'confirmar' }, ...vezes(5, CARREGANDO)]);
  const r = await adaptador(p).cadastrarProposta({ itens: [ITEM], linkProcesso: LINK, me: true });
  assert.equal(r.confirmacao, 'releitura');
  assert.equal(r.resposta, 'sumiu');
});

test('BLL Salvar: nada responde em 90 s = devolve para a releitura decidir, SEM repetir o Salvar', async () => {
  const p = paginaProposta([{ tipo: 'confirmar' }, ...vezes(200, CARREGANDO)]);
  const a = adaptador(p);
  const r = await a.cadastrarProposta({ itens: [ITEM], linkProcesso: LINK, me: true });
  assert.equal(r.resposta, 'sem_resposta');
  assert.equal(r.confirmacao, 'releitura');
  assert.equal(a.agoraMs, 90_000);
  assert.equal(p.cliques.filter((c) => c === sp.salvar).length, 1);
});

test('BLL Salvar: mensagem de erro da BLL vira erro claro com "NÃO reenvie" (e não tenta de novo)', async () => {
  const p = paginaProposta([{ tipo: 'confirmar' }, CARREGANDO, { tipo: 'mensagem', texto: 'Prazo de envio encerrado' }]);
  await assert.rejects(adaptador(p).cadastrarProposta({ itens: [ITEM], linkProcesso: LINK, me: false }), (e) => {
    assert.match(e.message, /Prazo de envio encerrado.*NÃO reenvie/);
    assert.equal(e.etapa, 'aguardando a BLL');
    assert.equal(e.depoisDoSalvar, true);
    assert.ok(e.captura);
    return true;
  });
  assert.equal(p.cliques.filter((c) => c === sp.salvar).length, 1);
});

test('BLL Salvar: seletores apontam para a janela real gravada em 03/12 (div.overlay > .popup)', () => {
  const html = readFileSync(new URL('../worker/mapeamentos/bll/2026-12-03-proposta/0139-Proposal-Proposal.html', import.meta.url), 'utf8');
  assert.match(html, /<div class="overlay"><div class="popup"[^>]*><p[^>]*>Ao salvar a proposta/);
  assert.match(html, /<button class="btn btn-primary"[^>]*>Sim<\/button>/);
  assert.equal(sp.janelaConfirmacao, '.overlay .popup');
  assert.match(sp.confirmar, /^\.overlay \.popup button\.btn-primary/);
});

/** DOM mínimo para rodar a função da página no Node. */
function comDom({ href = 'https://bllcompras.com/Proposal/Proposal', popup = false, info = null }, fn) {
  const el = (texto, filhos = []) => ({ innerText: texto, querySelectorAll: () => filhos, getBoundingClientRect: () => ({ width: 10, height: 10 }) });
  const sim = el('Sim');
  const g = globalThis;
  const antes = { document: g.document, location: g.location, getComputedStyle: g.getComputedStyle };
  g.location = { href };
  g.getComputedStyle = () => ({ visibility: 'visible', display: 'block' });
  g.document = { querySelectorAll: (q) => (q === '.overlay .popup' ? (popup ? [el('Ao salvar a proposta...', [el('Não'), sim])] : []) : info ? [el(info)] : []) };
  try { return fn(); } finally { Object.assign(g, antes); }
}

test('BLL Salvar: a função da página reconhece confirmação, "Proposta Salva" e outras mensagens', () => {
  assert.deepEqual(comDom({ popup: true }, () => respostaDoSalvarNaPagina({ janela: '.overlay .popup' })), { tipo: 'confirmar' });
  assert.equal(comDom({ popup: true }, () => respostaDoSalvarNaPagina({ janela: '.overlay .popup', ignorarConfirmacao: true })), null);
  assert.deepEqual(comDom({ info: 'Proposta × Proposta Salva Fechar' }, () => respostaDoSalvarNaPagina({})), { tipo: 'salva' });
  assert.deepEqual(comDom({ href: 'https://bllcompras.com/Base/ErrorView?model=Proposta%20Salva' }, () => respostaDoSalvarNaPagina({})), { tipo: 'salva' });
  assert.equal(comDom({ info: 'Valor inválido' }, () => respostaDoSalvarNaPagina({})).tipo, 'mensagem');
  assert.equal(comDom({}, () => respostaDoSalvarNaPagina({})), null);
  // O popup "Carregando" da BLL NÃO é resposta (era o erro do teste real de 04/12, 13:34).
  assert.deepEqual(comDom({ info: 'Carregando' }, () => respostaDoSalvarNaPagina({})), { tipo: 'carregando' });
  assert.deepEqual(comDom({ info: 'Aguarde...' }, () => respostaDoSalvarNaPagina({})), { tipo: 'carregando' });
});

// ---------------- Sala ainda não aberta ----------------
const AGORA = Date.parse('2026-12-04T12:00:00-03:00');
const DISPUTA = '2026-12-16T09:00:00-03:00';

test('Sala fechada: sem lotes antes da disputa = aguardar (não é falha), com a data', () => {
  const r = salaAindaFechada({ lotes: [], disputaEm: DISPUTA, agora: AGORA });
  assert.equal(r.fechada, true);
  assert.match(r.texto, /Sala ainda não aberta: disputa em 16\/12\/2026 09:00/);
  assert.equal(r.proximaMs, 10 * 60_000, 'checagem espaçada longe da hora');
});

test('Sala fechada: lotes "AGUARDANDO DISPUTA" também = aguardar; perto da hora, checa a cada minuto', () => {
  const r = salaAindaFechada({ lotes: [{ lote: '2', fase: null, faseTexto: 'AGUARDANDO DISPUTA' }], disputaEm: DISPUTA, agora: Date.parse('2026-12-16T08:45:00-03:00') });
  assert.equal(r.fechada, true);
  assert.equal(r.proximaMs, 60_000);
});

test('Sala aberta: lote em disputa não é "fechada"; sem lotes DEPOIS da hora e sem aviso = falha de leitura', () => {
  assert.equal(salaAindaFechada({ lotes: [{ lote: '2', fase: 'aberta', faseTexto: 'EM DISPUTA' }], disputaEm: DISPUTA, agora: AGORA }).fechada, false);
  assert.equal(salaAindaFechada({ lotes: [], disputaEm: DISPUTA, agora: Date.parse('2026-12-16T10:00:00-03:00') }).fechada, false);
  assert.equal(salaAindaFechada({ lotes: [], textoPagina: 'Nenhum registro encontrado', agora: AGORA }).fechada, true);
});

test('watchBids: antes da disputa avisa UMA vez "Sala ainda não aberta" e nunca derruba a conexão', async () => {
  const a = adaptador({
    locator: () => ({ count: async () => 0, innerText: async () => '', first() { return this; } }),
    evaluate: async () => [],
  });
  // Disputa sempre no FUTURO (com a data fixa, o teste quebrava depois de 16/12/2026 09:00).
  const futura = new Date(Date.now() + 3 * 864e5);
  a.disputaEm = futura.toISOString();
  a.intervaloSegurancaMs = 1;
  // Sem esperar 10 min no teste: o 1º ciclo roda na hora; os seguintes, com o timer real, não chegam.
  const ev = [];
  const parar = a.watchBids((e) => ev.push(e));
  await new Promise((r) => { setTimeout(r, 30); });
  parar();
  assert.deepEqual(ev.map((e) => e.tipo), ['aguardando']);
  assert.match(ev[0].texto, new RegExp(`disputa em ${futura.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }).replace(/\//g, '\\/')}`));
});
