// Etapa 4: leitura confiável (flag ROBO_LEITURA_V2). Leitura nula/ambígua/incoerente nunca vira lance.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import {
  lerValorBR, validarObservacao, compararLeituras, criarWatchdog, WATCHDOG_MS, layoutMudou, automaticoLiberado, statusSeletores, CADEIA_SELETORES,
} from '../worker/leitura-confiavel.js';
import { LeituraLocal, PonteLocalAdapter } from '../worker/adaptadores/PonteLocalAdapter.js';
import { ComprasnetAdapter } from '../worker/adaptadores/ComprasnetAdapter.js';
import { SELETORES } from '../worker/adaptadores/seletores.js';
import { executarLance } from '../worker/robo-local.js';
import { pareceLayoutMudou } from '../worker/sessao.js';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const OPC = { seed: 20261211, numRuns: 3000 };
const brl = (v) => {
  const [int, dec] = Number(v).toFixed(4).split('.');
  return `R$ ${int.replace(/\B(?=(\d{3})+$)/g, '.')},${dec}`;
};

test('cadeia: prorrogação CONFIRMADA, aberta PENDENTE_CAPTURA -> automático bloqueado no Compras.gov', () => {
  assert.equal(statusSeletores('comprasnet', 'prorrogacao'), 'CONFIRMADO');
  assert.equal(statusSeletores('comprasnet', 'aberta'), 'PENDENTE_CAPTURA');
  assert.equal(automaticoLiberado('comprasnet').ok, false);
  assert.match(automaticoLiberado('comprasnet').motivo, /aberta PENDENTE_CAPTURA/);
  // seletores iguais aos do adaptador (não há seletor inventado)
  const s = SELETORES.comprasnet.sala;
  assert.deepEqual(CADEIA_SELETORES.comprasnet.prorrogacao.seletores, { linha: s.linhaItem, melhor: s.melhorLance, nosso: s.nossoLance, fase: s.fase, tempo: s.tempo });
  // tela (prevoo) espelha a cadeia
  const ctx = {}; ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../site/js/dominio/prevoo.js', import.meta.url), 'utf8'), ctx);
  assert.deepEqual([...ctx.LH.dominio.prevoo.LEITURA_PENDENTE.comprasnet], ['aberta']);
});

test('lerValorBR: formato brasileiro estrito', () => {
  assert.deepEqual(lerValorBR('R$ 15,9500'), { ok: true, valor: 15.95, motivo: null });
  assert.equal(lerValorBR('R$ 1.234,56').valor, 1234.56);
  for (const ruim of ['', '-', '15.95', '1.234', 'R$ 1,2,3', 'R$ 0,0000', 'abc', 'R$ -5,00', '15,9', null]) assert.equal(lerValorBR(ruim).ok, false, String(ruim));
});

test('prop: todo valor formatado em BR é lido de volta igual', () => {
  fc.assert(fc.property(fc.integer({ min: 1, max: 9_999_999_99 }), (c) => {
    const r = lerValorBR(brl(c / 100));
    return r.ok && Math.round(r.valor * 100) === c;
  }), OPC);
});

test('validação: incoerência (subiu), faixa implausível e texto x valor', () => {
  const base = { textoMelhor: 'R$ 15,9500', melhor: 15.95, fase: 'prorrogacao', seletor: '[data-test=valor-geral]', em: 0 };
  const ctx = { portal: 'comprasnet', teto: 16 };
  assert.equal(validarObservacao(base, ctx).confianca, 'alta');
  assert.equal(validarObservacao(base, { ...ctx, ultimoMelhor: 15.9, ultimaFase: 'prorrogacao' }).confianca, 'baixa');
  assert.equal(validarObservacao({ ...base, textoMelhor: 'R$ 1,5900', melhor: 1.59 }, ctx).confianca, 'baixa', 'muito abaixo da faixa');
  assert.equal(validarObservacao({ ...base, melhor: 15.9 }, ctx).confianca, 'nula', 'texto e número não batem');
  assert.equal(validarObservacao({ ...base, seletor: null }, ctx).confianca, 'nula');
  const aberta = validarObservacao({ ...base, fase: 'aberta' }, ctx);
  assert.deepEqual([aberta.confianca, aberta.pendenteCaptura], ['baixa', true]);
});

// ---------------------------------------------------------------- ponte (servidor) com a flag
const leitura = (x) => LeituraLocal.parse({ fase: 'prorrogacao', faseTexto: 'Prorrogação', restanteMs: 60_000, item: '31', leituraIncompleta: false, ...x });
const ponte = (extra = {}) => { const p = new PonteLocalAdapter({ portal: 'comprasnet', lances: true, limites: { piso: 13, teto: 16 }, leituraV2: true, respostaMs: 50, ...extra }); p.registrarVersao('1.5.0'); return p; };

const leituraArb = fc.record({
  fase: fc.constantFrom('prorrogacao', 'aberta', 'desempate', null),
  texto: fc.oneof(fc.integer({ min: 1, max: 4000 }).map((c) => brl(c / 100)), fc.constantFrom('', '-', '15.95', 'R$ 1,2,3', 'abc', 'R$ 0,0000')),
  desvio: fc.constantFrom(0, 0, 0, 1), // 1 = número diferente do texto
  incompleta: fc.boolean(),
});

test('prop: leitura nula, ambígua ou incoerente NUNCA vira lance (placeBid recusa antes de criar comando)', async () => {
  await fc.assert(fc.asyncProperty(fc.array(leituraArb, { minLength: 1, maxLength: 12 }), async (seq) => {
    const p = ponte();
    let ultimoAlto = null; let ultimaFase = null;
    for (const x of seq) {
      const lido = lerValorBR(x.texto);
      const valor = lido.ok ? lido.valor + x.desvio : 15;
      const l = leitura({ fase: x.fase, leituraIncompleta: x.incompleta, textoBruto: `melhor="${x.texto}" nosso=""`, lances: [{ valor, autor: 'Concorrente', nosso: false }] });
      p.receber(l, 1000);
      const ref = validarObservacao({ textoMelhor: x.texto, melhor: valor, fase: x.fase, seletor: x.fase ? CADEIA_SELETORES.comprasnet[x.fase]?.seletores?.melhor ?? '-' : '-', em: 0 },
        { portal: 'comprasnet', ultimoMelhor: ultimoAlto, ultimaFase, teto: 16 });
      const confiavel = !x.incompleta && (ref.confianca === 'alta' || ref.pendenteCaptura);
      if (confiavel && ['aberta', 'prorrogacao'].includes(x.fase)) { ultimoAlto = ref.valor; ultimaFase = x.fase; }
      if (!confiavel) {
        await assert.rejects(p.placeBid(14, 1000), (e) => e.codigo === 'leitura_falhando');
        if (p.comandos.length) return false;
      }
    }
    return true;
  }), { seed: 20261211, numRuns: 400 });
});

test('ponte: flag ligada exige robô 1.5.0 (dupla leitura) e manda o comando com o melhor valor esperado', async () => {
  const p = ponte();
  p.receber(leitura({ textoBruto: 'melhor="R$ 15,9500" nosso=""', lances: [{ valor: 15.95, autor: 'Concorrente', nosso: false }] }), Date.now());
  const pedido = p.placeBid(15.9);
  const cmd = await p.proximoComando(0);
  assert.equal(cmd.duplaLeitura, true);
  assert.equal(cmd.esperadoMelhor, 15.95);
  p.resultadoComando({ id: cmd.id, ok: false, erro: 'LEITURA_DIVERGENTE: melhor valor divergiu (15.95 x 15.9)' });
  await assert.rejects(pedido, (e) => e.codigo === 'leitura_falhando' && /Dupla leitura/.test(e.message));
  const velho = ponte(); velho.registrarVersao('1.4.0');
  velho.receber(leitura({ textoBruto: 'melhor="R$ 15,9500" nosso=""', lances: [{ valor: 15.95, autor: 'Concorrente', nosso: false }] }), Date.now());
  await assert.rejects(velho.placeBid(15.9), (e) => e.codigo === 'leitura_falhando' && /1\.5\.0/.test(e.message));
});

test('ponte: flag DESLIGADA (padrão) não muda nada', async () => {
  const p = new PonteLocalAdapter({ portal: 'comprasnet', lances: true, limites: { piso: 13, teto: 16 }, respostaMs: 50 });
  p.receber(leitura({ textoBruto: 'melhor="15.95" nosso=""', lances: [{ valor: 15.95, autor: 'Concorrente', nosso: false }] }), Date.now());
  const pedido = p.placeBid(15.9);
  const cmd = await p.proximoComando(0);
  assert.equal(cmd.duplaLeitura, undefined);
  p.resultadoComando({ id: cmd.id, ok: true });
  await pedido;
});

test('watchdog: X proposto e disparo só em fase ativa', () => {
  assert.deepEqual({ ...WATCHDOG_MS }, { lances: 8000, sombra: 12000 });
  let t = 0;
  const w = criarWatchdog({ limiteMs: 8000, agora: () => t });
  t = 8000; assert.equal(w.estourou('prorrogacao'), false);
  t = 8001; assert.equal(w.estourou('prorrogacao'), true);
  assert.equal(w.estourou('desempate'), false);
  w.valida(); assert.equal(w.estourou('aberta'), false);
});

test('ponte: watchdog põe a sala em leitura incompleta (DESCONHECIDO) e a próxima leitura válida libera', async () => {
  const p = ponte({ intervaloMs: 5, watchdogMs: 50, silencioMs: 60_000 });
  const eventos = [];
  p.receber(leitura({ textoBruto: 'melhor="R$ 15,9500" nosso=""', lances: [{ valor: 15.95, autor: 'Concorrente', nosso: false }] }), Date.now());
  const parar = p.watchBids((e) => eventos.push(e));
  await new Promise((r) => setTimeout(r, 150)); // 150 ms sem leitura válida (limite 50)
  parar();
  const d = eventos.find((e) => e.tipo === 'desconhecido');
  assert.ok(d, JSON.stringify(eventos.map((e) => e.tipo)));
  assert.match(d.motivo, /watchdog/);
  await assert.rejects(p.placeBid(15.9), (e) => e.codigo === 'leitura_falhando');
  // a próxima leitura válida libera (o diferenciador emite leitura_ok)
  p.receber(leitura({ textoBruto: 'melhor="R$ 15,9500" nosso=""', lances: [{ valor: 15.95, autor: 'Concorrente', nosso: false }] }), Date.now());
  assert.equal(p.ultima.sala.leituraIncompleta, false);
});

test('dupla leitura (PC): duas leituras iguais e a praça da decisão; senão LEITURA_DIVERGENTE', async () => {
  const a = { fase: 'prorrogacao', melhor: 15.95, nosso: 16 };
  assert.deepEqual(compararLeituras(a, { ...a }, 15.95), { ok: true, motivo: null });
  assert.equal(compararLeituras(a, { ...a, melhor: 15.9 }).ok, false);
  assert.equal(compararLeituras(a, { ...a }, 16).ok, false, 'praça mudou desde a decisão');
  assert.equal(compararLeituras(a, { ...a, fase: 'desempate' }).ok, false);
  assert.equal(compararLeituras(null, a).ok, false);

  const ad = Object.create(ComprasnetAdapter.prototype);
  const lidas = [a, { ...a, melhor: 15.9 }];
  Object.assign(ad, { sel: SELETORES.comprasnet, itemAlvo: '31', textoDoAviso: async () => null, lerItemAlvo: async () => lidas.shift() });
  await assert.rejects(ad.placeBid(15.9, { duplaLeitura: true, esperadoMelhor: 15.95 }), /^Error: LEITURA_DIVERGENTE|LEITURA_DIVERGENTE: melhor valor divergiu/);
  // executarLance repassa o pedido do servidor ao adaptador
  const chamadas = [];
  const fake = { itemAlvo: '31', placeBid: async (v, o) => { chamadas.push(o); } };
  await executarLance(fake, { valor: 15.9, piso: 13, teto: 16, item: '31', validoPorMs: 5000, duplaLeitura: true, esperadoMelhor: 15.95 }, { naSala: true, recebido: Date.now() });
  await executarLance(fake, { valor: 15.9, piso: 13, teto: 16, item: '31', validoPorMs: 5000 }, { naSala: true, recebido: Date.now() });
  assert.deepEqual(chamadas, [{ duplaLeitura: true, esperadoMelhor: 15.95 }, {}]);
});

test('layout mudou: página pronta, nenhum item casou e sem aviso do portal', () => {
  assert.equal(layoutMudou({ paginaPronta: true, linhasItem: 0 }), true);
  assert.equal(layoutMudou({ paginaPronta: true, linhasItem: 0, aviso: 'todos os itens estão encerrados' }), false);
  assert.equal(layoutMudou({ paginaPronta: false, linhasItem: 0 }), false);
  assert.equal(pareceLayoutMudou('nenhum item lido na tela'), true);
  assert.equal(pareceLayoutMudou('o item 31 não foi achado entre os 4 itens da tela'), false);
});
