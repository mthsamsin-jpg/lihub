// LANCE_MANUAL_V2 (opção local do robô do PC): lance manual confirmado nas fases aberta,
// prorrogação, encerramento aleatório e lance final fechado. Nenhum lance real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avaliarLanceManualV2, faseManualV2, lanceManualV2Ligado, ComprasnetAdapter } from '../worker/adaptadores/ComprasnetAdapter.js';
import { executarLance } from '../worker/robo-local.js';

const lim = { piso: 3100, teto: 3500, passo: 0.01 };
const L = (fase, melhor, nosso, faseTexto = null) => ({ fase, melhor, nosso, faseTexto });

test('flag local: desligada por padrão, liga só com LANCE_MANUAL_V2=1', () => {
  assert.equal(lanceManualV2Ligado({}), false);
  assert.equal(lanceManualV2Ligado({ LANCE_MANUAL_V2: '0' }), false);
  assert.equal(lanceManualV2Ligado({ LANCE_MANUAL_V2: '1' }), true);
});

test('fase aberta e prorrogação: valor <= melhor − 0,01 passa', () => {
  assert.equal(avaliarLanceManualV2(3399.99, L('aberta', 3400, 3500), L('aberta', 3400, 3500), lim).ok, true);
  assert.equal(avaliarLanceManualV2(3299.99, L('prorrogacao', 3300, 3400), L('prorrogacao', 3300, 3400), lim).ok, true);
});

test('encerramento aleatório (fase sem nome mapeado) conta como aberta', () => {
  assert.equal(faseManualV2({ fase: null, faseTexto: 'Encerramento aleatório' }), 'aberta');
  assert.equal(avaliarLanceManualV2(3199.99, L(null, 3200, 3300, 'Tempo aleatório'), L(null, 3200, 3300, 'Tempo aleatório'), lim).ok, true);
});

test('lance final FECHADO: aceito só com piso/teto (praça sigilosa)', () => {
  const r = avaliarLanceManualV2(3150, L('fechada', null, 3200), L('fechada', null, 3200), lim);
  assert.equal(r.ok, true);
  assert.equal(r.fase, 'fechada');
  assert.equal(avaliarLanceManualV2(3099.99, L('fechada', null, 3200), L('fechada', null, 3200), lim).ok, false);
  assert.equal(avaliarLanceManualV2(3500.01, L('fechada', null, 3200), L('fechada', null, 3200), lim).ok, false);
});

test('praça mudou mas o valor continua válido: envia', () => {
  // a 1ª leitura viu 3400; a 2ª, 3350. Meu 3300 ainda cobre: segue.
  assert.equal(avaliarLanceManualV2(3300, L('aberta', 3400, 3500), L('aberta', 3350, 3500), lim).ok, true);
});

test('praça mudou e o valor ficou inválido: não envia e sugere melhor − 0,01', () => {
  const r = avaliarLanceManualV2(3349.99, L('aberta', 3350, 3500), L('aberta', 3340, 3500), lim);
  assert.equal(r.ok, false);
  assert.match(r.motivo, /melhor agora é R\$ 3\.340,00 — sugiro R\$ 3\.339,99/);
  assert.equal(r.sugestao, 3339.99);
});

test('sugestão nunca abaixo do piso', () => {
  const r = avaliarLanceManualV2(3100, L('aberta', 3100, 3200), L('aberta', 3100, 3200), lim);
  assert.equal(r.ok, false);
  assert.equal(r.sugestao, null);
  assert.match(r.motivo, /abaixo do piso/);
});

test('piso e teto sempre conferidos; fase de não-lance e item ausente bloqueiam', () => {
  assert.match(avaliarLanceManualV2(3099, L('aberta', 3400, null), L('aberta', 3400, null), lim).motivo, /piso/);
  assert.match(avaliarLanceManualV2(3600, L('aberta', null, null), L('aberta', null, null), lim).motivo, /teto/);
  assert.match(avaliarLanceManualV2(3300, L('encerrada', 3400, null), L('encerrada', 3400, null), lim).motivo, /não aceita lance/);
  assert.match(avaliarLanceManualV2(3300, null, L('aberta', 3400, null), lim).motivo, /não foi achado/);
  assert.match(avaliarLanceManualV2(3300, L('aberta', 3400, null), L('fechada', null, null), lim).motivo, /fase mudou/);
  assert.match(avaliarLanceManualV2(3300, L('aberta', 3400, null), L('aberta', 3400, null), { passo: 0.01 }).motivo, /piso\/teto/);
});

test('conferirAntesDoClique com a flag: fechada passa (1.5.0 recusava pela dupla leitura)', async () => {
  const antes = process.env.LANCE_MANUAL_V2;
  const fake = { lerItemAlvo: async () => L('fechada', null, 3200), conferirManualV2: ComprasnetAdapter.prototype.conferirManualV2 };
  try {
    delete process.env.LANCE_MANUAL_V2;
    await assert.rejects(ComprasnetAdapter.prototype.conferirAntesDoClique.call(fake, 3150, { duplaLeitura: true, esperadoMelhor: null, ...lim }), /fase fechada não é de lance/);
    process.env.LANCE_MANUAL_V2 = '1';
    await ComprasnetAdapter.prototype.conferirAntesDoClique.call(fake, 3150, { duplaLeitura: true, esperadoMelhor: 3300, ...lim });
    assert.equal(fake.ultimaConferenciaV2.ok, true);
    await assert.rejects(ComprasnetAdapter.prototype.conferirAntesDoClique.call(fake, 3000, { ...lim }), /Trava no PC/);
  } finally {
    if (antes == null) delete process.env.LANCE_MANUAL_V2; else process.env.LANCE_MANUAL_V2 = antes;
  }
});

test('validade no PC: 8 s sem a flag, 15 s com a flag; piso/teto passam ao adaptador', async () => {
  const antes = process.env.LANCE_MANUAL_V2;
  const recebidos = [];
  const adaptador = { itemAlvo: '1', placeBid: async (v, o) => { recebidos.push(o); } };
  const cmd = { valor: 3300, piso: 3100, teto: 3500, item: '1', validoPorMs: 8_000 };
  try {
    delete process.env.LANCE_MANUAL_V2;
    assert.match((await executarLance(adaptador, cmd, { naSala: true, recebido: 0, agora: () => 12_000 })).erro, /vencido/);
    process.env.LANCE_MANUAL_V2 = '1';
    assert.deepEqual(await executarLance(adaptador, cmd, { naSala: true, recebido: 0, agora: () => 12_000 }), { ok: true });
    assert.match((await executarLance(adaptador, cmd, { naSala: true, recebido: 0, agora: () => 15_001 })).erro, /vencido/);
    assert.equal(recebidos.at(-1).piso, 3100);
    assert.equal(recebidos.at(-1).teto, 3500);
  } finally {
    if (antes == null) delete process.env.LANCE_MANUAL_V2; else process.env.LANCE_MANUAL_V2 = antes;
  }
});

test('resultado após o clique: ACEITO quando o valor consta como nosso; RECUSADO com erro; INCERTO sem sinal', async () => {
  const base = (nosso, erroVisivel = false, msg = '') => ({
    sel: { lance: { erro: '.erro' } },
    pagina: { locator: () => ({ first: () => ({ isVisible: async () => erroVisivel, innerText: async () => msg }) }), waitForTimeout: async () => {} },
    lerItemAlvo: async () => L('aberta', 3400, nosso),
  });
  assert.deepEqual(await ComprasnetAdapter.prototype.resultadoManualV2.call(base(3300), 3300, '3.300,00'), { resultado: 'ACEITO' });
  await assert.rejects(ComprasnetAdapter.prototype.resultadoManualV2.call(base(null, true, 'Lance inválido: intervalo mínimo'), 3300, '3.300,00'), /RECUSADO.*intervalo/);
  const agoraReal = Date.now;
  let t = 0; Date.now = () => (t += 6_000);
  try {
    await assert.rejects(ComprasnetAdapter.prototype.resultadoManualV2.call(base(3500), 3300, '3.300,00'), /INCERTO/);
  } finally { Date.now = agoraReal; }
});
