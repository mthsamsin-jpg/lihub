// Sala da BLL lida ao vivo em 02/12/2026 (Sertãozinho 0000123/2026). A fixture é um
// recorte da página real sem tokens de sessão ([gkz]... trocado por [gkz]TOKEN).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SELETORES, camposPendentes } from '../worker/adaptadores/seletores.js';
import { lerFase, lerReais } from '../worker/adaptadores/playwright.js';

const html = readFileSync(new URL('./fixtures/bll-sala-aguardando.html', import.meta.url), 'utf8');
const sala = SELETORES.bll.sala;
const celula = (id) => html.match(new RegExp(`<td id="${id}"[^>]*>([\\s\\S]*?)</td>`))?.[1].replace(/<[^>]+>/g, '').trim();

test('BLL sala: fixture não carrega token de sessão', () => {
  assert.doesNotMatch(html, /\[gkz\](?!TOKEN)[A-Za-z0-9_/=+-]{8}/);
});

test('BLL sala: os ids mapeados existem na página real', () => {
  for (const sel of [sala.loteNumero, sala.loteDescricao, sala.loteInicio, sala.fase, sala.melhorLance, sala.primeiroColocado]) {
    assert.ok(html.includes(`id="${sel.slice(1)}"`), sel);
  }
  assert.match(html, /<tr id="row1"/);
  assert.match(html, /id="tableUnique"/);
  assert.match(html, /id="spnPushAlert"[^>]*hidden/);
});

test('BLL sala: leitura do lote antes da disputa', () => {
  assert.equal(celula('BatchNumber'), '1');
  assert.equal(celula('CurrentStatusName'), 'AGUARDANDO DISPUTA');
  assert.equal(lerFase(celula('CurrentStatusName'), sala.fases), null);
  assert.equal(lerFase('EM DISPUTA', sala.fases), 'aberta');
  assert.equal(lerReais(celula('WinnerBidValue')), 0);
  assert.equal(celula('WinnerBidderId'), 'SEM VENCEDOR');
});

test('BLL: lance BLOQUEADO (12/12/2026, auditoria) e proposta conferida num envio real (03/12/2026)', () => {
  assert.equal(SELETORES.bll.validado, false);
  assert.equal(SELETORES.bll.etapa, 'leitura');
  assert.equal(SELETORES.bll.proposta.validado, true);
  assert.deepEqual(camposPendentes(SELETORES.bll, ['proposta']), []);
  assert.ok(!camposPendentes(SELETORES.bll).includes('sala.lanceNosso')); // reconhecido pelo nome
  assert.deepEqual(camposPendentes(SELETORES.bll, ['sala', 'lance']), []);
  assert.ok(!camposPendentes(SELETORES.bll).includes('lance.campo'));
});

// ---- Leitura da sala no adaptador (Parte A: acompanhar ao vivo, sem lance) ----
import { BllAdapter, lerLotesBll, salaDoLote, normalizarProcesso } from '../worker/adaptadores/BllAdapter.js';

const linhaReal = { lote: '1', descricao: 'CAPACETE ESCAMOTEÁVEL PARA MOT', inicio: '02/12/2026 09:26:15', faseTexto: 'JULGAMENTO', primeiroColocado: 'PARTICIPANTE 397', melhorLanceTexto: '519,00' };

test('BLL: lotes lidos da tela (antes e depois da disputa de 02/12)', () => {
  const [antes] = lerLotesBll([{ ...linhaReal, faseTexto: 'AGUARDANDO DISPUTA', primeiroColocado: 'SEM VENCEDOR', melhorLanceTexto: '0,00' }]);
  assert.equal(antes.fase, null);
  assert.equal(antes.melhorLance, null);
  assert.equal(antes.primeiroColocado, null);
  const [depois] = lerLotesBll([linhaReal]);
  assert.equal(depois.fase, 'habilitacao'); // JULGAMENTO: lances encerrados, pregoeiro analisando
  assert.equal(lerLotesBll([{ ...linhaReal, faseTexto: 'HOMOLOGADO' }])[0].fase, 'encerrada');
});

test('BLL: foto da sala no formato do robô', () => {
  const sala = salaDoLote(lerLotesBll([linhaReal, { ...linhaReal, lote: '2', melhorLanceTexto: '10,00' }]), '2');
  assert.equal(sala.lote.lote, '2');
  assert.deepEqual(sala.lances, [{ valor: 10, unidades: 1000, autor: 'PARTICIPANTE 397', porte: 'demais', nosso: false, hora: null, quem: 'desconhecido' }]);
  assert.equal(salaDoLote([], null).lote, null);
});

test('BLL: número do processo com ou sem zeros', () => {
  assert.equal(normalizarProcesso('0000123/2026'), '123/2026');
  assert.equal(normalizarProcesso('123 / 2026'), '123/2026');
  assert.notEqual(normalizarProcesso('1123/2026'), normalizarProcesso('123/2026'));
});

function paginaFalsa({ travada = false, linhas = [linhaReal] } = {}) {
  const ops = [];
  return {
    ops,
    locator: (q) => ({ count: async () => (q === SELETORES.bll.sala.semAtualizacao && travada ? 1 : 0) }),
    reload: async () => { ops.push('F5'); travada = false; },
    waitForSelector: async () => {},
    evaluate: async (fn) => { if (typeof fn === 'function' && fn.name === 'lerLotesNaPagina') return linhas; return undefined; },
    click: async () => { ops.push('CLIQUE'); },
    fill: async () => { ops.push('DIGITOU'); },
  };
}

test('BLL: tela travada -> recarrega (F5) e lê; nunca clica nem digita', async () => {
  const a = new BllAdapter({ credencial: {}, carregarPlaywright: async () => { throw new Error('x'); } });
  a.pagina = paginaFalsa({ travada: true });
  const sala = await a.lerSala();
  assert.equal(sala.recarregou, true);
  assert.deepEqual(a.pagina.ops, ['F5']);
  assert.equal(sala.lances[0].valor, 519);
  const deNovo = await a.lerSala();
  assert.equal(deNovo.recarregou, false);
  assert.deepEqual(a.pagina.ops, ['F5']);
});

test('BLL: watchBids avisa o F5, a fase e o melhor lance; para ao desligar', async () => {
  const a = new BllAdapter({ credencial: {}, intervaloSegurancaMs: 5 });
  a.pagina = paginaFalsa({ travada: true });
  const ev = [];
  const parar = a.watchBids((e) => ev.push(e));
  await new Promise((r) => setTimeout(r, 40));
  parar();
  assert.equal(ev[0].tipo, 'aviso');
  assert.ok(ev.some((e) => e.tipo === 'lance' && e.valor === 519));
  assert.equal(ev.filter((e) => e.tipo === 'lance').length, 1); // não repete o mesmo lance
});

test('BLL: mapa travado (validado false) bloqueia o lance sem tocar na página', async () => {
  const a = new BllAdapter({ credencial: {}, seletores: { ...SELETORES.bll, validado: false } });
  a.pagina = paginaFalsa();
  await assert.rejects(a.placeBid(100), (e) => e.codigo === 'seletores_pendentes');
  assert.deepEqual(a.pagina.ops, []);
});

test('BLL: modal do lote real (ranking e área de lance), sem tokens', () => {
  const m = readFileSync(new URL('./fixtures/bll-lote-modal.html', import.meta.url), 'utf8');
  assert.doesNotMatch(m, /\[gkz\](?!TOKEN)/);
  const linhas = [...m.matchAll(/<tr>\s*<td>([^<]+)<\/td>\s*<td>([^<]+)<\/td>/g)].map((x) => ({ autor: x[1].trim(), valor: lerReais(x[2]) }));
  assert.equal(linhas.length, 7);
  assert.deepEqual(linhas[0], { autor: 'EMGESA EMPRESA DE GERENCIAMENTO DE SOBRESSALENTES E AUTOMAÇÃO EIRELI', valor: 519 });
  assert.equal(linhas.at(-1).valor, 608.43);
  const l = SELETORES.bll.lance;
  assert.ok(m.includes(`id="${l.campo.slice(1)}"`) && m.includes(`id="${l.enviar.slice(1)}"`));
});

// ---- Parte B: lance (simulado com página falsa; na BLL real segue bloqueado) ----
import { lerRankingBll, mesmaEmpresa } from '../worker/adaptadores/BllAdapter.js';

test('BLL: reconhece a nossa empresa no ranking pelo nome', () => {
  assert.ok(mesmaEmpresa('SARAY LIMA GIVIGI ME', 'Saray Lima Givigi'));
  assert.ok(!mesmaEmpresa('CMSP LTDA', 'SARAY LIMA GIVIGI'));
  const r = lerRankingBll([
    { autor: 'CMSP LTDA', valorTexto: '520,00 ', me: true },
    { autor: 'SARAY LIMA GIVIGI', valorTexto: '256,50', me: true },
    { autor: '', valorTexto: '1,00' },
  ], 'SARAY LIMA GIVIGI');
  assert.deepEqual(r.map((l) => [l.autor, l.valor, l.porte, l.nosso]), [['CMSP LTDA', 520, 'me', false], ['nos', 256.5, 'me', true]]);
});

function salaComModal({ resposta = 'ok', loteModal = '1', modalAberto = false, faseTexto = 'EM DISPUTA', rankingDepois = true } = {}) {
  const ops = [];
  let valor = '';
  let aberto = modalAberto;
  const L = SELETORES.bll.lance;
  const loc = (q) => ({
    first: () => loc(q),
    isVisible: async () => (q === L.campo ? aberto : false),
    click: async () => { if (q === L.enviar) { efetuou = true; ops.push(`EFETUAR ${valor}`); if (resposta === 'ok') valor = ''; } else { ops.push('ABRIR LOTE'); aberto = true; } },
    waitFor: async () => { if (!aberto) throw new Error('não abriu'); },
    innerText: async () => (q === SELETORES.bll.sala.dadosLote ? `LOTE: ${loteModal} FASE: ABERTO` : 'Valor acima do permitido'),
    fill: async (t) => { valor = t; ops.push(`DIGITOU ${t}`); },
    inputValue: async () => valor,
    count: async () => 0,
  });
  let efetuou = false;
  const nunca = () => new Promise(() => {});
  return {
    ops,
    locator: loc,
    waitForFunction: async () => (resposta === 'ok' ? true : nunca()),
    waitForSelector: async (q) => ((resposta === 'erro' && q === L.erro) ? true : nunca()),
    // Antes/depois do lance o robô relê a sala: a linha do lote e o ranking do modal.
    evaluate: async (fn) => {
      if (fn.name === 'lerLotesNaPagina') return [{ lote: '1', descricao: 'X', inicio: '', faseTexto, primeiroColocado: 'SEM VENCEDOR', melhorLanceTexto: '0,00' }];
      if (fn.name === 'lerRankingNaPagina') return efetuou && rankingDepois ? [{ autor: 'SARAY LIMA GIVIGI', valorTexto: ops.at(-1).split(' ')[1], me: true }] : [];
      return undefined;
    },
  };
}
const liberada = { ...SELETORES.bll, validado: true };

test('BLL lance: abre o lote certo, digita, confere e clica Efetuar', async () => {
  const a = new BllAdapter({ credencial: {}, intervaloEdital: 0.01, seletores: liberada });
  a.pagina = salaComModal();
  a.loteAlvo = '1';
  await a.placeBid(255.5);
  assert.deepEqual(a.pagina.ops, ['ABRIR LOTE', 'DIGITOU 255,50', 'EFETUAR 255,50']);
});

test('BLL lance: recusa da BLL vira erro com a mensagem; lote errado não envia', async () => {
  const a = new BllAdapter({ credencial: {}, intervaloEdital: 0.01, seletores: liberada });
  a.pagina = salaComModal({ resposta: 'erro', modalAberto: true });
  await assert.rejects(a.placeBid(10), (e) => e.codigo === 'lance' && /Valor acima/.test(e.message));
  const b = new BllAdapter({ credencial: {}, intervaloEdital: 0.01, seletores: liberada });
  b.pagina = salaComModal({ loteModal: '2', modalAberto: true });
  b.loteAlvo = '1';
  await assert.rejects(b.placeBid(10), /lote 2/);
  assert.ok(!b.pagina.ops.some((o) => o.startsWith('EFETUAR')));
});

test('BLL lance: fase sem lance (AGUARDANDO DISPUTA) bloqueia ANTES de digitar', async () => {
  const a = new BllAdapter({ credencial: {}, intervaloEdital: 0.01, seletores: liberada });
  a.pagina = salaComModal({ faseTexto: 'AGUARDANDO DISPUTA', modalAberto: true });
  a.loteAlvo = '1';
  await assert.rejects(a.placeBid(10), /Fase lida no lote .*AGUARDANDO DISPUTA.*Lance não enviado/);
  assert.deepEqual(a.pagina.ops, []);
});

test('BLL lance: depois do Efetuar relê a sala e confere se o NOSSO lance apareceu', async () => {
  const a = new BllAdapter({ credencial: {}, intervaloEdital: 0.01, seletores: liberada, razaoSocial: 'SARAY LIMA GIVIGI' });
  a.pagina = salaComModal({ modalAberto: true });
  a.loteAlvo = '1';
  const ok = await a.placeBid(10);
  assert.equal(ok.status, 'aceito');
  assert.equal(ok.conferido, true);
  const b = new BllAdapter({ credencial: {}, intervaloEdital: 0.01, seletores: liberada, razaoSocial: 'SARAY LIMA GIVIGI', log: { aviso() {} } });
  b.pagina = salaComModal({ modalAberto: true, rankingDepois: false });
  b.loteAlvo = '1';
  await assert.rejects(b.placeBid(10), (e) => e.codigo === 'lance_desconhecido'); // sem prova = ❓, nunca "enviado"
});

test('BLL lance: com o mapa oficial (bloqueado desde 12/12) NÃO envia nada', async () => {
  const b = new BllAdapter({ credencial: {} });
  b.pagina = salaComModal({ modalAberto: true });
  b.loteAlvo = '1';
  await assert.rejects(b.placeBid(10), (e) => e.codigo === 'seletores_pendentes');
  assert.deepEqual(b.pagina.ops, []);
});

test('BLL lance: com o mapa liberado (só em teste) envia pelo modal', async () => {
  const a = new BllAdapter({ credencial: {}, intervaloEdital: 0.01, seletores: liberada });
  a.pagina = salaComModal({ modalAberto: true });
  a.loteAlvo = '1';
  await a.placeBid(10);
  assert.deepEqual(a.pagina.ops, ['DIGITOU 10,00', 'EFETUAR 10,00']);
});
