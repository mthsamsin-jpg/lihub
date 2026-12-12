// Etapa B (P1): intervalo mínimo, tipo de lance, fases, encerramento lido 2x, logout, fila por aba, batimento.
// Textos do modal são HIPOTÉTICOS no formato descrito em seletores.js (dadosLote): nunca capturados ao vivo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  lerDadosLote, intervaloEfetivo, faseBll, ConfirmaEncerramento, pareceLogout, FilaAcoes, criarBatimento,
} from '../worker/bll-sala.js';

test('dados do lote: lote, tipo de lance e intervalo (R$ e %)', () => {
  const d = lerDadosLote('LOTE: 01 FASE: DISPUTA Val. Referência: R$ 7.600,00 Tipo de Lance: UNITÁRIO Intervalo mínimo: R$ 0,01');
  assert.equal(d.lote, '1');
  assert.equal(d.tipoLance, 'unitario');
  assert.deepEqual(d.intervalo, { tipo: 'reais', valor: 0.01 });
  assert.equal(lerDadosLote('Tipo de Lance: GLOBAL').tipoLance, 'global');
  assert.equal(lerDadosLote('Tipo de Lance: VALOR TOTAL DO LOTE').tipoLance, 'global');
  assert.deepEqual(lerDadosLote('Intervalo mínimo: 0,50%').intervalo, { tipo: 'percentual', valor: 0.5 });
  assert.equal(lerDadosLote('LOTE: 1').intervalo, null);
  assert.equal(lerDadosLote('').tipoLance, null);
});

test('intervalo: sala -> edital -> digitado; nenhum = bloqueia', () => {
  assert.deepEqual(intervaloEfetivo({ sala: { tipo: 'reais', valor: 0.05 }, edital: 0.01, digitado: 0.1 }), { valor: 0.05, fonte: 'sala' });
  assert.deepEqual(intervaloEfetivo({ edital: 0.01, digitado: 0.1 }), { valor: 0.01, fonte: 'edital' });
  assert.deepEqual(intervaloEfetivo({ digitado: 0.1 }), { valor: 0.1, fonte: 'digitado' });
  assert.equal(intervaloEfetivo({}), null);
  // percentual vira reais sobre o melhor lance (arredonda PARA CIMA, nunca abaixo do mínimo)
  assert.deepEqual(intervaloEfetivo({ sala: { tipo: 'percentual', valor: 0.5 }, referencia: 7.61 }), { valor: 0.04, fonte: 'sala' });
  assert.equal(intervaloEfetivo({ sala: { tipo: 'percentual', valor: 0.5 } }), null);
});

test('fases: fechada NÃO é encerrada; desconhecida não derruba', () => {
  assert.equal(faseBll('AGUARDANDO DISPUTA'), 'aguardando');
  assert.equal(faseBll('DISPUTA'), 'aberta');
  assert.equal(faseBll('EM DISPUTA'), 'aberta');
  assert.equal(faseBll('PRORROGAÇÃO AUTOMÁTICA'), 'prorrogacao');
  assert.equal(faseBll('TEMPO ALEATÓRIO'), 'aleatorio');
  assert.equal(faseBll('ETAPA FECHADA'), 'fechada');
  assert.equal(faseBll('LANCE FECHADO'), 'fechada');
  assert.equal(faseBll('ENCERRADO'), 'encerrada');
  assert.equal(faseBll('DISPUTA ENCERRADA'), 'encerrada');
  assert.equal(faseBll('ARREMATADO'), 'encerrada');
  assert.equal(faseBll('XPTO NOVA'), 'desconhecida');
  assert.equal(faseBll(''), 'desconhecida');
});

test('encerramento só com 2 leituras seguidas', () => {
  const c = new ConfirmaEncerramento();
  assert.equal(c.ler('encerrada'), false);
  assert.equal(c.ler('aberta'), false);
  assert.equal(c.ler('encerrada'), false);
  assert.equal(c.ler('encerrada'), true);
});

test('logout: tela de login no lugar da sala', () => {
  assert.equal(pareceLogout({ url: 'https://bllcompras.com/Home/Login', textoPagina: '' }), true);
  assert.equal(pareceLogout({ url: 'https://bllcompras.com/x', textoPagina: 'Entrar E-mail Senha Esqueci minha senha' }), true);
  assert.equal(pareceLogout({ url: 'https://bllcompras.com/Process/x', textoPagina: 'LOTE 1 DISPUTA' }), false);
});

test('fila por aba: uma ação de cada vez, na ordem, mesmo com erro', async () => {
  const f = new FilaAcoes();
  const ordem = [];
  const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
  const a = f.naVez(async () => { ordem.push('a1'); await dorme(20); ordem.push('a2'); });
  const b = f.naVez(async () => { ordem.push('b'); throw new Error('x'); });
  const c = f.naVez(async () => { ordem.push('c'); return 3; });
  await a; await b.catch(() => {}); assert.equal(await c, 3);
  assert.deepEqual(ordem, ['a1', 'a2', 'b', 'c']);
});

test('batimento a cada 5 s e parada', () => {
  const batidas = [];
  let cb = null;
  const relogio = { setInterval: (fn, ms) => { assert.equal(ms, 5000); cb = fn; return 1; }, clearInterval: () => { cb = null; } };
  const parar = criarBatimento({ emitir: (b) => batidas.push(b), relogio, agora: () => 42 });
  cb(); cb();
  assert.equal(batidas.length, 2);
  assert.equal(batidas[0].em, 42);
  parar();
  assert.equal(cb, null);
});
