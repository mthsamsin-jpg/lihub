// Fase 2 · Parte 10: travas do robô de lance sob milhares de cenários aleatórios
// (reproduzíveis), simulação antes do real, auditoria e parada de emergência.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { decidir, Disputa, SalaSimulada, centavos } from '../src/robo/motor.js';
import { emergenciaNasSessoes } from '../worker/gerenciador.js';

// Gerador pseudoaleatório com semente (mulberry32): os cenários são sempre os mesmos.
function aleatorio(semente) {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const reais = (r, min, max) => Math.round((min + r() * (max - min)) * 100) / 100;

test('decidir: em 20.000 cenários aleatórios, nenhum lance abaixo do piso nem acima do teto', () => {
  const r = aleatorio(20261201);
  const tipos = ['minima', 'percentual', 'valor_fixo'];
  let lances = 0;
  for (let k = 0; k < 20_000; k++) {
    const escala = [1, 10, 1000, 1_000_000][Math.floor(r() * 4)];
    const teto = reais(r, 0.02, 100 * escala);
    const piso = reais(r, 0.01, teto);
    const decremento = [0.01, 0.05, 0.1, 1, 10][Math.floor(r() * 5)];
    const melhor = r() < 0.15 ? null : reais(r, 0.01, teto * 1.5);
    const nosso = r() < 0.3 ? null : reais(r, piso, teto);
    const reducaoTipo = tipos[Math.floor(r() * 3)];
    const reducaoValor = reducaoTipo === 'percentual' ? reais(r, 0.01, 50) : reducaoTipo === 'valor_fixo' ? reais(r, 0.01, teto) : null;
    const d = decidir({
      melhorConcorrente: melhor, nossoLance: nosso, piso, teto, decremento, fase: r() < 0.9 ? 'aberta' : 'prorrogacao',
      nossoPorte: r() < 0.5 ? 'demais' : 'me', melhorMeEpp: r() < 0.3 ? reais(r, 0.01, teto) : null, fugirEmpate: r() < 0.5, reducaoTipo, reducaoValor,
    });
    if (d.acao !== 'lance') continue;
    lances += 1;
    const v = centavos(d.valor);
    assert.ok(v >= centavos(piso), `abaixo do piso: ${JSON.stringify({ piso, teto, melhor, nosso, d })}`);
    assert.ok(v <= centavos(teto), `acima do teto: ${JSON.stringify({ piso, teto, melhor, nosso, d })}`);
    assert.ok(Number.isInteger(v), 'valor com fração de centavo');
  }
  assert.ok(lances > 5000, `poucos lances testados: ${lances}`);
});

test('decidir: valores com centavos quebrados (0,1 + 0,2) e piso = teto', () => {
  const d = decidir({ melhorConcorrente: 0.1 + 0.2, nossoLance: null, piso: 0.3, teto: 0.3, decremento: 0.01, fase: 'aberta' });
  assert.ok(d.acao !== 'lance' || centavos(d.valor) >= 30);
  const d2 = decidir({ melhorConcorrente: 100, nossoLance: null, piso: 100, teto: 100, decremento: 0.01, fase: 'aberta' });
  assert.notEqual(d2.acao, 'lance'); // piso = teto e a praça já está no teto: não cobre
});

test('Disputa + SalaSimulada: 30 disputas completas com margem mínima nunca furam o piso efetivo', async () => {
  const r = aleatorio(7);
  for (let k = 0; k < 30; k++) {
    const teto = reais(r, 50, 5000);
    const custo = reais(r, teto * 0.4, teto * 0.8);
    const margemMinPct = Math.round(r() * 15);
    const piso = Math.min(teto, Math.max(custo, reais(r, custo, teto)));
    const pisoEfetivo = Math.max(centavos(piso), Math.ceil(custo * (100 + margemMinPct)));
    const enviados = [];
    const sala = new SalaSimulada({ inicial: teto * 1.02, minimoConcorrentes: Math.max(0.01, custo * 0.9), passoMs: 1, abertaMs: 40, prorrogacaoMs: 10, etapaMs: 1 });
    const original = sala.enviarLance.bind(sala);
    sala.enviarLance = async (v) => { enviados.push(v); return original(v); };
    const d = new Disputa({ sala, piso, teto, custo, decremento: 0.01, intervaloMs: 0, margemMinPct, reducaoTipo: k % 2 ? 'percentual' : 'minima', reducaoValor: k % 2 ? 1 : null });
    await d.iniciar();
    for (const v of enviados) {
      assert.ok(centavos(v) >= Math.min(pisoEfetivo, centavos(teto)), `disputa ${k}: ${v} < piso efetivo ${pisoEfetivo / 100}`);
      assert.ok(centavos(v) <= centavos(teto), `disputa ${k}: ${v} > teto ${teto}`);
    }
  }
});

test('parada de emergência: pausa (ou encerra) só as sessões das organizações do usuário', async () => {
  const log = [];
  const sessao = (id, org, falha) => ({
    sessao: { id, organizacao_id: org },
    pausar: async () => { if (falha) throw new Error('caiu'); log.push(`pausar:${id}`); },
    encerrar: async (m) => { log.push(`parar:${id}:${/emergência/.test(m)}`); },
  });
  const sessoes = [sessao('s1', 'A'), sessao('s2', 'B'), sessao('s3', 'A', true), sessao('s4', 'C')];
  const r = await emergenciaNasSessoes(sessoes, ['A', 'B']);
  assert.equal(r.afetadas, 2);
  assert.deepEqual(r.falhas.map((f) => f.sessao), ['s3']);
  assert.deepEqual(log, ['pausar:s1', 'pausar:s2']);
  log.length = 0;
  await emergenciaNasSessoes(sessoes, ['C'], 'parar');
  assert.deepEqual(log, ['parar:s4:true']);
});

// --- Domínio do navegador (simulação antes do real e auditoria) ---
const ctx = {};
ctx.window = ctx;
vm.createContext(ctx);
for (const a of ['util.js', 'apuracao.js', 'seguranca-robo.js']) vm.runInContext(readFileSync(new URL(`../site/js/dominio/${a}`, import.meta.url), 'utf8'), ctx);
const S = ctx.LH.dominio.segurancaRobo;
const persist = () => { const m = new Map(); return { obter: (k, p) => (m.has(k) ? JSON.parse(m.get(k)) : p), salvar: (k, v) => m.set(k, JSON.stringify(v)) }; };

test('simulação antes do real: exige rodada com os mesmos limites', () => {
  const e = S.criarEnsaios(persist());
  const item = { id: 'r1', piso: 41.5, teto: 48.9, custo: 37.2, margemMinPct: 5, decremento: 0.01 };
  assert.equal(e.situacao(item).ok, false);
  assert.match(e.situacao(item).motivo, /ainda não rodou/);
  e.registrar(item);
  assert.equal(e.situacao(item).ok, true);
  assert.equal(e.situacao({ ...item, teto: 48.9000001 }).ok, true); // mesmo valor em centavos
  const mudou = e.situacao({ ...item, piso: 41 });
  assert.equal(mudou.ok, false);
  assert.match(mudou.motivo, /limites mudaram/);
  assert.equal(e.situacao({ ...item, reducaoTipo: 'percentual', reducaoValor: 1 }).ok, false);
});

test('auditoria: registra, lista do mais recente, limite e CSV legível', () => {
  let t = Date.UTC(2099, 0, 1);
  const a = S.criarAuditoria(persist(), { limite: 3, agora: () => new Date((t += 1000)) });
  a.registrar('r1', { tipo: 'lance', valor: 45.1, piso: 41.5, teto: 48.9 });
  a.registrar('r1', { tipo: 'decisao', motivo: 'vencendo', piso: 41.5 });
  a.registrar('r1', { tipo: 'decisao', motivo: 'piso', piso: 41.5 });
  a.registrar('r1', { tipo: 'emergencia', texto: 'pausa geral' });
  const l = a.listar('r1');
  assert.equal(l.length, 3);
  assert.equal(l[0].tipo, 'emergencia');
  const csv = S.exportarAuditoriaCsv(l);
  assert.ok(csv.includes('Parada de emergência'));
  assert.ok(csv.includes('parou: cobrir exigiria ficar abaixo do piso'));
  assert.equal(S.deEventoReal({ tipo: 'lance', porte: 'nos', valor: '10.5', criado_em: 'x' }).tipo, 'lance');
  assert.equal(S.deEventoReal({ tipo: 'lance', porte: 'me', autor: 'Fornecedor 3', valor: '10.4' }).tipo, 'concorrente');
});
