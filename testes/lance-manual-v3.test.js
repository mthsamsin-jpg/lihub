// Etapas A/B (pós-83/2026): regra única do lance manual ligada no servidor e no PC, fases novas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LeituraLocal, PonteLocalAdapter } from '../worker/adaptadores/PonteLocalAdapter.js';
import { SalaReal } from '../worker/sessao.js';
import { executarLance } from '../worker/robo-local.js';
import { criarLimitadorManual } from '../worker/lance-regras.js';

const comFlag = async (nome, fn) => {
  const antes = process.env[nome];
  process.env[nome] = '1';
  try { return await fn(); } finally { if (antes === undefined) delete process.env[nome]; else process.env[nome] = antes; }
};
// Leituras sanitizadas de 83/2026 (sem nome/CPF; valores reais).
const leitura = (fase, faseTexto, melhor, nosso) => ({
  fase, faseTexto, restanteMs: 60_000, item: '1', leituraIncompleta: false,
  lances: [{ valor: melhor, autor: 'Concorrente', nosso: false }, ...(nosso != null ? [{ valor: nosso, autor: 'nos', nosso: true }] : [])],
});
const ponte = () => new PonteLocalAdapter({ portal: 'comprasnet', lances: true, limites: { piso: 3100, teto: 3500 }, executorV2: true, passoMinimo: 0.01, respostaMs: 50 });

test('B: sem flag, fase "fechada" vinda do PC é recusada (comportamento antigo); com flag, aceita', async () => {
  assert.throws(() => LeituraLocal.parse(leitura('fechada', 'Etapa fechada', 3091.30, 3400)), /Invalid option/);
  await comFlag('ROBO_LANCE_MANUAL_V3', () => {
    assert.equal(LeituraLocal.parse(leitura('fechada', 'Etapa fechada', 3091.30, 3400)).fase, 'fechada');
    assert.equal(LeituraLocal.parse(leitura('aberta_aleatorio', 'Etapa aberta (aleatório)', 3092.57, 3400)).fase, 'aberta_aleatorio');
    assert.equal(LeituraLocal.parse(leitura('fase_nova_do_portal', 'Algo novo', 3092.57, 3400)).fase, null); // nunca recusa
  });
});

test('B: fase desconhecida com lances = leitura incompleta (DESCONHECIDO), nunca fase de lance', async () => {
  await comFlag('ROBO_LANCE_MANUAL_V3', () => {
    const p = ponte();
    p.receber(LeituraLocal.parse(leitura('xyz', 'Algo novo', 3092.57, 3400)));
    assert.equal(p.ultima.sala.leituraIncompleta, true);
    p.receber(LeituraLocal.parse(leitura('aberta_aleatorio', 'Etapa aberta (aleatório)', 3092.57, 3400)));
    assert.equal(p.ultima.sala.fase, 'aberta');
  });
});

test('A (servidor): replay 83/2026 — intermediário 3.400 com melhor 3.099,99 sai; sem flag é bloqueado como no dia', async () => {
  const p = ponte();
  p.receber(LeituraLocal.parse(leitura('aberta', 'Etapa aberta', 3099.99, 3500)));
  await assert.rejects(p.placeBid(3400, Date.now(), { manual: true }), /não respeita a última leitura/); // o bloqueio de 10:07
  await comFlag('ROBO_LANCE_MANUAL_V3', async () => {
    const pedido = p.placeBid(3400, Date.now(), { manual: true });
    const cmd = await p.proximoComando(0);
    assert.equal(cmd.manual, true);
    assert.ok(cmd.validoPorMs >= 14_000);
    p.resultadoComando({ id: cmd.id, ok: true });
    await pedido;
    // automático continua conservador: sem "manual", a regra antiga (cobrir) vale.
    await assert.rejects(p.placeBid(3400, Date.now()), /não respeita/);
  });
});

test('A (servidor): fechada 3.100 sai uma vez; o 2º lance fechado é bloqueado', async () => {
  await comFlag('ROBO_LANCE_MANUAL_V3', async () => {
    const p = ponte();
    p.receber(LeituraLocal.parse(leitura('fechada', 'Etapa fechada', 3091.30, 3400)));
    const pedido = p.placeBid(3100, Date.now(), { manual: true });
    const cmd = await p.proximoComando(0);
    p.resultadoComando({ id: cmd.id, ok: true });
    await pedido;
    await assert.rejects(p.placeBid(3100, Date.now(), { manual: true }), /só vale 1 lance/);
  });
});

test('A (servidor): intervalo e piso com sugestão', async () => {
  await comFlag('ROBO_LANCE_MANUAL_V3', async () => {
    const p = ponte();
    p.receber(LeituraLocal.parse(leitura('aberta', 'Etapa aberta', 3099.99, 3400)));
    await assert.rejects(p.placeBid(3400, Date.now(), { manual: true }), (e) => e.codigo === 'regra' && e.sugestao === 3399.99);
    await assert.rejects(p.placeBid(3000, Date.now(), { manual: true }), /piso/);
  });
});

test('A (executor): manual V3 tem limite próprio de 20/min; automático segue com 6', async () => {
  await comFlag('ROBO_LANCE_MANUAL_V3', async () => {
    let t = 0; const enviados = [];
    const sala = new SalaReal({ adaptador: { placeBid: async (v, _a, o) => { enviados.push([v, o?.manual]); } }, piso: 1, teto: 100, modo: 'lances', executorV2: true, estado: () => 'ACAO_HUMANA', agora: () => t });
    for (let i = 0; i < 20; i++) await sala.enviarLance(90 - i, { manual: true });
    await assert.rejects(sala.enviarLance(50, { manual: true }), (e) => e.codigo === 'limite_minuto');
    assert.equal(enviados.length, 20);
    assert.equal(enviados[0][1], true);
  });
});

test('A (PC): comando manual com LANCE_MANUAL_V3 vale 15 s, passa "manual" e respeita 20/min', async () => {
  const chamadas = [];
  const fake = { itemAlvo: '1', placeBid: async (v, o) => { chamadas.push(o); } };
  const cmd = { valor: 3400, piso: 3100, teto: 3500, item: '1', validoPorMs: 8000, manual: true, passo: 0.01 };
  // sem a opção local: 8 s
  assert.match((await executarLance(fake, cmd, { naSala: true, recebido: 0, agora: () => 9000 })).erro, /vencido/);
  await comFlag('LANCE_MANUAL_V3', async () => {
    const lim = criarLimitadorManual();
    assert.equal((await executarLance(fake, cmd, { naSala: true, recebido: 0, agora: () => 14_000, limitadorManual: lim })).ok, true);
    assert.equal(chamadas.at(-1).manual, true);
    for (let i = 0; i < 19; i++) await executarLance(fake, cmd, { naSala: true, recebido: 0, agora: () => 14_000, limitadorManual: lim });
    assert.match((await executarLance(fake, cmd, { naSala: true, recebido: 0, agora: () => 14_000, limitadorManual: lim })).erro, /20 lances/);
  });
});

test('A (PC): conferirManualV3 relê 2x — intermediário ok, fase mudando bloqueia, 2º fechado bloqueia', async () => {
  const { ComprasnetAdapter } = await import('../worker/adaptadores/ComprasnetAdapter.js');
  const fn = ComprasnetAdapter.prototype.conferirManualV3;
  const leituras = (...ls) => ({ fila: [...ls], async lerItemAlvo() { return this.fila.shift(); } });
  const lim = { piso: 3100, teto: 3500, passo: 0.01 };
  const ab = { fase: 'aberta', faseTexto: 'Etapa aberta', melhor: 3099.99, nosso: 3500 };
  assert.equal((await fn.call(leituras(ab, ab), 3400, lim)).classe, 'intermediario');
  await assert.rejects(fn.call(leituras(ab, { ...ab, fase: 'fechada', faseTexto: 'Etapa fechada' }), 3400, lim), /fase mudou/);
  const fe = { fase: 'fechada', faseTexto: 'Etapa fechada', melhor: 3091.30, nosso: 3400 };
  assert.equal((await fn.call(leituras(fe, fe), 3100, lim)).classe, 'fechado');
  await assert.rejects(fn.call({ ...leituras(fe, fe), fechadoDado: true }, 3100, lim), /1 lance/);
  await assert.rejects(fn.call(leituras(null, null), 3400, lim), /não foi achado/);
});

test('E: emergência oficial — argumentos conferidos e sala ausente não clica nada', async () => {
  const { lanceEmergencia } = await import('../worker/robo-local.js');
  await assert.rejects(lanceEmergencia(['abc', '1', '3400', '3100', '3500']), /Uso: emergencia/);
  const fakeCr = { connectOverCDP: async () => ({ contexts: () => [{ pages: () => [{ url: () => 'https://x/outra' }] }], close: async () => {} }) };
  const antes = process.env.LANCE_MANUAL_V3;
  try {
    await assert.rejects(lanceEmergencia(['25449205000832026', '1', '3400', '3100', '3500'], { chromium: fakeCr, perguntarFn: async () => 'SIM' }), /não está aberta/);
  } finally { if (antes === undefined) delete process.env.LANCE_MANUAL_V3; else process.env.LANCE_MANUAL_V3 = antes; }
});
