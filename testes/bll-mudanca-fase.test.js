// 18/12/2026 (Dispensa 164/2026): o robô SOMBRA conectou às 08:17 com o lote em "RECEPÇÃO DE PROPOSTAS"
// e NUNCA viu a DISPUTA (aberta às 09:00). A tela da BLL não troca sozinha a fase de uma linha já
// mostrada (Dispute-1.0.3.js: o SignalR só põe o lote na aba DISPUTA) e o #spnPushAlert não aparece.
// Estes testes simulam essa tela "congelada": a leitura TEM de chegar à disputa (só com F5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BllAdapter, salaAindaFechada } from '../worker/adaptadores/BllAdapter.js';
import { precisaF5DeFase, F5_FASE_PERTO_MS, F5_FASE_SEM_HORA_MS } from '../worker/bll-sala.js';
import { SessaoReal } from '../worker/sessao.js';

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const linha = (faseTexto, melhorLanceTexto = '0,00', primeiroColocado = 'SEM VENCEDOR') => ({
  lote: '1', descricao: 'COPO PLÁSTICO', inicio: '18/12/2026 09:00:00', faseTexto, primeiroColocado, melhorLanceTexto,
});

/**
 * Página da BLL que NÃO atualiza a linha já carregada: o servidor passa para DISPUTA em `virarEm`
 * (leituras), mas a tela só mostra a fase nova depois de um F5 (reload).
 */
function paginaCongelada({ faseAntes = 'RECEPÇÃO DE PROPOSTAS', virarEm = 1 } = {}) {
  const ops = [];
  let leituras = 0;
  let servidor = faseAntes;
  let tela = faseAntes;
  return {
    ops,
    get leituras() { return leituras; },
    locator: () => ({ count: async () => 0, innerText: async () => '' }), // sem #spnPushAlert: a BLL não avisa
    reload: async () => { ops.push('F5'); tela = servidor; },
    waitForSelector: async () => {},
    evaluate: async (fn) => {
      if (typeof fn !== 'function') return undefined;
      if (fn.name === 'lerLotesNaPagina') {
        leituras += 1;
        if (leituras >= virarEm) servidor = 'DISPUTA';
        return [tela === 'DISPUTA' ? linha('DISPUTA', '4,18', 'PARTICIPANTE 170') : linha(tela)];
      }
      return []; // ranking fechado; fecharAvisos
    },
    click: async () => { ops.push('CLIQUE'); },
    fill: async () => { ops.push('DIGITOU'); },
  };
}

function adaptadorCongelado({ disputaEm, agora, ...p }) {
  const a = new BllAdapter({ credencial: {}, intervaloSegurancaMs: 5 });
  a.pagina = paginaCongelada(p);
  a.disputaEm = disputaEm;
  a.agora = agora;
  return a;
}

test('BLL fase: propostas -> disputa com a tela congelada: a leitura chega à DISPUTA (F5) e não para', async () => {
  let relogio = Date.parse('2026-12-18T09:00:30-03:00');
  const a = adaptadorCongelado({ disputaEm: '2026-12-18T09:00:00-03:00', agora: () => relogio });
  const ev = [];
  const parar = a.watchBids((e) => { ev.push(e); });
  for (let i = 0; i < 40 && !ev.some((e) => e.tipo === 'fase'); i += 1) { relogio += 31_000; await esperar(5); }
  parar();
  const fase = ev.find((e) => e.tipo === 'fase');
  assert.ok(fase, `a leitura parou antes da disputa: ${JSON.stringify(ev.map((e) => e.tipo))}`);
  assert.equal(fase.fase, 'aberta');
  assert.ok(ev.some((e) => e.tipo === 'lance' && e.valor === 4.18), 'o melhor lance da disputa foi lido');
  assert.ok(a.pagina.ops.includes('F5'));
  assert.ok(!a.pagina.ops.includes('CLIQUE') && !a.pagina.ops.includes('DIGITOU'), 'nunca clica nem digita');
  assert.equal(ev.filter((e) => e.tipo === 'aviso' && /recarrega a sala/.test(e.texto)).length, 1, 'avisa o F5 uma vez só');
});

test('BLL fase: sem a hora da disputa também chega à DISPUTA (F5 espaçado)', async () => {
  let relogio = Date.parse('2026-12-18T09:00:30-03:00');
  const a = adaptadorCongelado({ disputaEm: null, agora: () => relogio, faseAntes: 'AGUARDANDO DISPUTA' });
  const ev = [];
  const parar = a.watchBids((e) => ev.push(e));
  for (let i = 0; i < 40 && !ev.some((e) => e.tipo === 'fase'); i += 1) { relogio += F5_FASE_SEM_HORA_MS; await esperar(5); }
  parar();
  assert.equal(ev.find((e) => e.tipo === 'fase')?.fase, 'aberta');
});

test('BLL fase: com a fase de lance lida, nenhum F5 extra', async () => {
  let relogio = Date.parse('2026-12-18T09:05:00-03:00');
  const a = adaptadorCongelado({ disputaEm: '2026-12-18T09:00:00-03:00', agora: () => relogio, faseAntes: 'DISPUTA' });
  const ev = [];
  const parar = a.watchBids((e) => ev.push(e));
  for (let i = 0; i < 10; i += 1) { relogio += 31_000; await esperar(5); }
  parar();
  assert.deepEqual(a.pagina.ops, []);
  assert.equal(ev.filter((e) => e.tipo === 'fase').length, 1);
});

test('BLL fase: regra do F5 (longe da hora não recarrega; perto, a cada 30 s; sem hora, a cada 2 min)', () => {
  const hora = '2026-12-18T09:00:00-03:00';
  const t = (hhmmss) => Date.parse(`2026-12-18T${hhmmss}-03:00`);
  assert.equal(precisaF5DeFase({ fase: null, disputaEm: hora, agora: t('08:17:00') }), false);
  assert.equal(precisaF5DeFase({ fase: null, disputaEm: hora, agora: t('08:59:30') }), true);
  assert.equal(precisaF5DeFase({ fase: null, disputaEm: hora, agora: t('09:01:00'), ultimoF5: t('09:01:00') - F5_FASE_PERTO_MS + 1 }), false);
  assert.equal(precisaF5DeFase({ fase: null, disputaEm: hora, agora: t('09:01:00'), ultimoF5: t('09:01:00') - F5_FASE_PERTO_MS }), true);
  assert.equal(precisaF5DeFase({ fase: 'aberta', disputaEm: hora, agora: t('09:01:00') }), false);
  assert.equal(precisaF5DeFase({ fase: null, agora: t('09:01:00'), ultimoF5: t('09:00:00') }), false);
  assert.equal(precisaF5DeFase({ fase: null, agora: t('09:02:00'), ultimoF5: t('09:00:00') }), true);
});

test('BLL fase: "RECEPÇÃO DE PROPOSTAS" é sala ainda não aberta (não "fase desconhecida")', () => {
  const r = salaAindaFechada({ lotes: [{ lote: '1', fase: null, faseTexto: 'RECEPÇÃO DE PROPOSTAS' }], disputaEm: '2026-12-18T09:00:00-03:00', agora: Date.parse('2026-12-18T08:17:00-03:00') });
  assert.equal(r.fechada, true);
});

test('BLL fase: com fase desconhecida na entrada, o motor SOMBRA não decide lance (08:17 do dia 18/12)', async () => {
  let cb; const avisos = []; const eventos = [];
  const adaptador = {
    portal: 'bll', abrir: async () => {}, login: async () => {}, joinAuctionRoom: async () => {},
    lerSala: async () => ({ fase: null, faseTexto: 'RECEPÇÃO DE PROPOSTAS', lances: [], mensagens: [] }),
    watchBids(c) { cb = c; return () => { cb = null; }; }, placeBid: async () => { throw new Error('não deveria enviar'); }, close: async () => {},
  };
  const s = new SessaoReal({
    sessao: { id: 's164', modo: 'monitorar', pregao_ref: '164/2026', lote_ref: '1' },
    item: { piso: 5.88, teto: 5.94, custo: 5, decremento: 0.01, intervaloSeg: 0 },
    adaptador, telemetria: { registrar: (e) => eventos.push(e), fechar: async () => {} },
    gravar: async (e) => avisos.push(e), atualizarSessao: async () => {}, atualizarItem: async () => {}, log: { erro() {} },
  });
  await s.iniciar();
  await esperar(30);
  assert.ok(cb, 'a leitura começou');
  assert.ok(!avisos.some((a) => /daria lance/.test(a.texto || '')), `decidiu antes da disputa: ${JSON.stringify(avisos.map((a) => a.texto))}`);
  // A disputa abre (leitura com fase de lance): aí sim o SOMBRA registra o que faria.
  cb({ tipo: 'fase', fase: 'aberta' });
  cb({ tipo: 'lance', autor: 'PARTICIPANTE 170', valor: 5.92, porte: 'demais' });
  await esperar(50);
  assert.ok(eventos.some((e) => e.decisao === 'fase' && e.fase_sala === 'aberta'), 'fase registrada em robo_eventos');
  assert.ok(avisos.some((a) => /daria lance/.test(a.texto || '')), 'SOMBRA decide depois que a disputa abre');
  await s.encerrar?.('fim do teste');
});
