// Etapa 2: propriedades do motor V2 e da máquina de estados (fast-check, seed fixa).
// Contraexemplo achado vira teste fixo no fim deste arquivo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { ESTADOS as E, ESPERA_HUMANA, EVENTOS_DO_OPERADOR, TRANSICOES, transicionar, decidirV2, simular } from '../src/robo/motor-v2.js';

const SEED = 20261211;
const OPC = { seed: SEED, numRuns: 5000 };
const c = (v) => Math.round(Number(v) * 100);
const reaisArb = (min, max) => fc.integer({ min: Math.round(min * 100), max: Math.round(max * 100) }).map((x) => x / 100);

const entradaArb = fc.record({
  teto: reaisArb(0.02, 5000),
  pisoFr: fc.double({ min: 0.01, max: 1, noNaN: true }),
  proposta: fc.option(reaisArb(0.01, 6000), { nil: null }),
  decremento: fc.constantFrom(0.01, 0.05, 0.1, 1, 10),
  melhorConcorrente: fc.option(fc.oneof(reaisArb(0.01, 7500), fc.constantFrom(NaN, 'abc', '')), { nil: null }),
  nossoLance: fc.option(reaisArb(0.01, 6000), { nil: null }),
  fase: fc.option(fc.constantFrom('aberta', 'prorrogacao', 'desempate', 'negociacao', 'encerrada'), { nil: null }),
  nossoPorte: fc.constantFrom('demais', 'me', 'epp'),
  melhorMeEpp: fc.option(reaisArb(0.01, 5000), { nil: null }),
  fugirEmpate: fc.boolean(),
  reducaoTipo: fc.constantFrom('minima', 'percentual', 'valor_fixo'),
  reducaoValor: fc.option(reaisArb(0.01, 60), { nil: null }),
  estado: fc.constantFrom(...Object.values(E), null),
  confianca: fc.constantFrom('alta', 'baixa', null, undefined),
  modo: fc.constantFrom('automatico', 'assistido', 'sombra'),
  comandoAtivo: fc.boolean(),
}).map((x) => ({ ...x, piso: Math.max(0.01, Math.round(x.teto * x.pisoFr * 100) / 100) }));

const ehEnvio = (d) => d.acao === 'lance' || d.acao === 'daria';

test('prop: nunca abaixo do piso nem acima do teto/proposta', () => {
  fc.assert(fc.property(entradaArb, (x) => {
    const d = decidirV2(x);
    if (!ehEnvio(d)) return true;
    const teto = x.proposta != null ? Math.min(c(x.teto), c(x.proposta)) : c(x.teto);
    return c(d.valor) >= c(x.piso) && c(d.valor) <= teto && Number.isInteger(c(d.valor));
  }), OPC);
});

test('prop: nunca viola o intervalo mínimo em relação ao melhor valor', () => {
  fc.assert(fc.property(entradaArb, (x) => {
    const d = decidirV2(x);
    if (!ehEnvio(d)) return true;
    const m = typeof x.melhorConcorrente === 'number' && Number.isFinite(x.melhorConcorrente) ? c(x.melhorConcorrente) : null;
    const n = x.nossoLance != null ? c(x.nossoLance) : null;
    const ref = m == null ? n : n == null ? m : Math.min(m, n);
    return ref == null || c(d.valor) <= ref - c(x.decremento);
  }), OPC);
});

test('prop: nunca decide com confiança nula/baixa, fora de DECIDINDO ou em DESCONHECIDO', () => {
  fc.assert(fc.property(entradaArb, (x) => {
    const d = decidirV2(x);
    if (x.confianca !== 'alta' || x.estado !== E.DECIDINDO) return !ehEnvio(d);
    return true;
  }), OPC);
  assert.equal(decidirV2({ piso: 1, teto: 2, fase: 'aberta', estado: E.DESCONHECIDO, confianca: 'alta' }).motivo, 'desconhecido');
});

test('prop: em SOMBRA nunca decide lance (só "daria")', () => {
  fc.assert(fc.property(entradaArb, (x) => decidirV2({ ...x, modo: 'sombra' }).acao !== 'lance'), OPC);
});

test('prop: com comando ativo, nunca decide outro', () => {
  fc.assert(fc.property(entradaArb, (x) => !ehEnvio(decidirV2({ ...x, comandoAtivo: true }))), OPC);
});

test('prop: determinístico (mesma entrada -> mesma saída)', () => {
  fc.assert(fc.property(entradaArb, (x) => {
    assert.deepEqual(decidirV2(x), decidirV2(structuredClone(x)));
    return true;
  }), OPC);
});

// ------------------------------------------------------------ sequências de eventos
const eventoArb = fc.oneof(
  { weight: 6, arbitrary: fc.record({
    tipo: fc.constant('leitura'), melhor: fc.option(reaisArb(80, 130), { nil: null }), nosso: fc.option(reaisArb(80, 130), { nil: null }),
    fase: fc.constantFrom('aberta', 'prorrogacao', 'desempate', null), confianca: fc.constantFrom('alta', 'alta', 'alta', 'baixa', null),
  }) },
  { weight: 3, arbitrary: fc.record({ tipo: fc.constantFrom('confirmado', 'recusa', 'timeout', 'superado', 'watchdog', 'erro_seguranca', 'bloqueio_portal', 'acao_humana', 'evento_estranho') }) },
  { weight: 2, arbitrary: fc.record({ tipo: fc.constantFrom('pausa_manual', 'retomar_manual', 'parar_tudo', 'encerrar', 'desarmar') }) },
);
const cfgArb = fc.record({
  piso: reaisArb(80, 100), teto: reaisArb(100, 130), decremento: fc.constantFrom(0.01, 0.05, 1),
  modo: fc.constantFrom('automatico', 'sombra'), estadoInicial: fc.constantFrom(E.OBSERVANDO, E.ARMADO, E.AGUARDANDO_ABERTURA),
});
const seqArb = fc.tuple(cfgArb, fc.array(eventoArb, { maxLength: 60 }));

test('prop (sequências): nunca há dois comandos ativos para o mesmo item', () => {
  fc.assert(fc.property(seqArb, ([cfg, evs]) => simular(cfg, evs).maxAtivos <= 1), OPC);
  // E todo comando nasce em DECIDINDO, sem outro em voo.
  fc.assert(fc.property(seqArb, ([cfg, evs]) => {
    const { log } = simular(cfg, evs);
    let voo = false;
    for (const l of log) {
      if (l.evento === 'decidiu_lance') { if (voo || l.de !== E.DECIDINDO) return false; voo = true; }
      if (['confirmado', 'recusa', 'pausa_manual', 'parar_tudo'].includes(l.evento) || (l.de === E.DESCONHECIDO && l.evento === 'leitura_ok')) voo = false;
    }
    return true;
  }), OPC);
});

test('prop (sequências): SOMBRA nunca gera comando; leitura incompleta nunca gera comando', () => {
  fc.assert(fc.property(seqArb, ([cfg, evs]) => simular({ ...cfg, modo: 'sombra' }, evs).comandos.length === 0), OPC);
  fc.assert(fc.property(seqArb, ([cfg, evs]) => {
    const ruins = evs.map((e) => (e.tipo === 'leitura' ? { ...e, confianca: 'baixa' } : e));
    return simular(cfg, ruins).comandos.length === 0;
  }), OPC);
});

test('prop (sequências): pausa/segurança/ação humana só saem com evento do operador', () => {
  fc.assert(fc.property(seqArb, ([cfg, evs]) => {
    for (const l of simular(cfg, evs).log) {
      if (ESPERA_HUMANA.includes(l.de) && l.para !== l.de && !EVENTOS_DO_OPERADOR.includes(l.evento)) return false;
    }
    return true;
  }), OPC);
});

test('prop (sequências): simulação determinística', () => {
  fc.assert(fc.property(seqArb, ([cfg, evs]) => {
    assert.deepEqual(simular(cfg, evs), simular(structuredClone(cfg), structuredClone(evs)));
    return true;
  }), { seed: SEED, numRuns: 1000 });
});

// ------------------------------------------------------------ tabela de transições (unitário)
test('tabela: todo destino é um estado conhecido e ENCERRADO é final', () => {
  const estados = new Set(Object.values(E));
  for (const [de, linha] of Object.entries(TRANSICOES)) {
    assert.ok(estados.has(de), de);
    for (const para of Object.values(linha)) assert.ok(estados.has(para), `${de} -> ${para}`);
  }
  assert.deepEqual(Object.keys(TRANSICOES).sort(), [...estados].sort(), 'toda linha da tabela existe');
  assert.deepEqual(TRANSICOES[E.ENCERRADO], {});
});

test('tabela: transição não prevista -> PAUSADO_SEGURANCA com alerta; em espera humana fica parado', () => {
  const r = transicionar(E.OBSERVANDO, 'confirmado');
  assert.equal(r.estado, E.PAUSADO_SEGURANCA);
  assert.deepEqual(r.alerta, { tipo: 'transicao_nao_prevista', de: E.OBSERVANDO, evento: 'confirmado' });
  assert.equal(transicionar('ESTADO_INVENTADO', 'leitura_ok').estado, E.PAUSADO_SEGURANCA);
  for (const s of ESPERA_HUMANA) {
    const x = transicionar(s, 'evento_estranho');
    assert.equal(x.estado, s);
    assert.equal(x.alerta.tipo, 'transicao_nao_prevista');
  }
  assert.equal(transicionar(E.ENCERRADO, 'leitura_ok').estado, E.ENCERRADO);
});

test('tabela: PARAR TUDO e pausa manual vencem de qualquer estado vivo', () => {
  for (const s of Object.keys(TRANSICOES)) {
    if (s === E.ENCERRADO) continue;
    assert.equal(transicionar(s, 'parar_tudo').estado, E.ENCERRADO, s);
    assert.equal(transicionar(s, 'pausa_manual').estado, E.PAUSADO_MANUAL, s);
  }
  // Leitura boa, encerramento da sala, timeout e watchdog NÃO tiram da pausa.
  for (const s of ESPERA_HUMANA) for (const ev of ['leitura_ok', 'encerrar', 'timeout', 'watchdog', 'confirmado']) {
    assert.equal(transicionar(s, ev).estado, s, `${s} + ${ev}`);
  }
  assert.equal(transicionar(E.PAUSADO_MANUAL, 'retomar_manual').estado, E.OBSERVANDO, 'retomar volta a OBSERVAR (relê antes de decidir)');
});

test('tabela: DESCONHECIDO volta só para OBSERVANDO; RECUSADO só decide de novo após reler', () => {
  assert.equal(transicionar(E.DESCONHECIDO, 'leitura_ok').estado, E.OBSERVANDO);
  assert.equal(transicionar(E.DESCONHECIDO, 'decidiu_lance').estado, E.PAUSADO_SEGURANCA);
  assert.equal(transicionar(E.RECUSADO, 'decidiu_lance').estado, E.PAUSADO_SEGURANCA);
  assert.equal(transicionar(E.RECUSADO, 'leitura_ok').estado, E.DECIDINDO);
  assert.equal(transicionar(E.AGUARDANDO_CONFIRMACAO, 'timeout').estado, E.DESCONHECIDO);
  assert.equal(transicionar(E.NO_PISO, 'leitura_incompleta').estado, E.NO_PISO, 'no piso não volta a decidir sozinho');
});

// ------------------------------------------------------------ contraexemplos fixos
test('fixo (fast-check, seed 20261211): fuga da faixa ME/EPP nunca acima do teto', () => {
  const d = decidirV2({ teto: 0.02, piso: 0.01, decremento: 0.01, melhorConcorrente: null, nossoLance: 0.04, fase: 'aberta', melhorMeEpp: 0.04, fugirEmpate: true, estado: E.DECIDINDO, confianca: 'alta' });
  assert.deepEqual(d, { acao: 'aguardar', motivo: 'empate_inevitavel', regra: 'R7_lc123' });
});

test('fixo: cobrir no piso só se respeita o intervalo mínimo (90,00 contra 90,01, decremento 0,05)', () => {
  const d = decidirV2({ piso: 90, teto: 100, decremento: 0.05, melhorConcorrente: 90.01, nossoLance: 92, fase: 'aberta', estado: E.DECIDINDO, confianca: 'alta' });
  assert.equal(d.acao, 'parar');
  assert.equal(d.motivo, 'piso');
});

test('simular: ciclo completo leitura -> lance -> confirmado -> superado -> cobre de novo', () => {
  const cfg = { piso: 90, teto: 100, decremento: 0.01, modo: 'automatico' };
  const r = simular(cfg, [
    { tipo: 'leitura', melhor: 95, fase: 'aberta', confianca: 'alta' },
    { tipo: 'leitura', melhor: 94, fase: 'aberta', confianca: 'alta' }, // em voo: não decide
    { tipo: 'confirmado' },
    { tipo: 'leitura', melhor: 94, fase: 'aberta', confianca: 'alta' },
  ]);
  assert.deepEqual(r.comandos.map((x) => x.valor), [94.99, 93.99]);
  assert.equal(r.estado, E.AGUARDANDO_CONFIRMACAO);
  assert.equal(r.alertas.length, 0);
});
