// Etapa 5: envio idempotente (flag ROBO_EXECUTOR_V2). Caos: timeout, resposta duplicada, comando atrasado, token antigo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { LeituraLocal, PonteLocalAdapter } from '../worker/adaptadores/PonteLocalAdapter.js';
import { SalaReal, ESTADOS_ENVIO, LANCES_POR_MINUTO_PADRAO } from '../worker/sessao.js';
import { executarLance } from '../worker/robo-local.js';
import { ComprasnetAdapter } from '../worker/adaptadores/ComprasnetAdapter.js';
import { SELETORES } from '../worker/adaptadores/seletores.js';

const FOLGA = 2_500; // > FOLGA_RECONCILIAR_MS
const leitura = (melhor, nosso = null, extra = {}) => LeituraLocal.parse({
  fase: 'prorrogacao', faseTexto: 'Prorrogação', restanteMs: 60_000, item: '31', leituraIncompleta: false,
  lances: [{ valor: melhor, autor: 'Concorrente', nosso: false }, ...(nosso != null ? [{ valor: nosso, autor: 'nos', nosso: true }] : [])], ...extra,
});
const ponte = (x = {}) => new PonteLocalAdapter({ portal: 'comprasnet', lances: true, limites: { piso: 13, teto: 16 }, executorV2: true, passoMinimo: 0.05, respostaMs: 30, ...x });

test('executor: automático só em OBSERVANDO; manual também em ACAO_HUMANA/NO_PISO; nunca em DESCONHECIDO/PAUSADO', async () => {
  assert.deepEqual(ESTADOS_ENVIO, { automatico: ['OBSERVANDO'], manual: ['OBSERVANDO', 'ACAO_HUMANA', 'NO_PISO'] });
  let estado = 'DESCONHECIDO'; const enviados = [];
  const sala = new SalaReal({ adaptador: { placeBid: async (v) => { enviados.push(v); } }, piso: 13, teto: 16, modo: 'lances', executorV2: true, estado: () => estado });
  for (const e of ['DESCONHECIDO', 'PAUSADO_SEGURANCA', 'ENCERRADO', 'ACAO_HUMANA', 'NO_PISO']) {
    estado = e;
    await assert.rejects(sala.enviarLance(15), (x) => x.codigo === 'estado' && x.recuperavel, e);
  }
  for (const e of ['DESCONHECIDO', 'PAUSADO_SEGURANCA', 'ENCERRADO']) { estado = e; await assert.rejects(sala.enviarLance(15, { manual: true }), (x) => x.codigo === 'estado'); }
  estado = 'ACAO_HUMANA'; await sala.enviarLance(15, { manual: true });
  estado = 'OBSERVANDO'; await sala.enviarLance(14.9);
  assert.deepEqual(enviados, [15, 14.9]);
});

test('executor: limite de lances por item por minuto (configurável)', async () => {
  let t = 0; const enviados = [];
  const sala = new SalaReal({ adaptador: { placeBid: async (v) => { enviados.push(v); } }, piso: 1, teto: 100, modo: 'lances', executorV2: true, maxLancesMinuto: 3, agora: () => t });
  for (let i = 0; i < 3; i++) await sala.enviarLance(50 - i);
  await assert.rejects(sala.enviarLance(40), (e) => e.codigo === 'limite_minuto');
  t = 60_001; await sala.enviarLance(39);
  assert.equal(enviados.length, 4);
  assert.equal(LANCES_POR_MINUTO_PADRAO, 6);
});

test('flag desligada (padrão): executor como antes', async () => {
  const sala = new SalaReal({ adaptador: { placeBid: async () => {} }, piso: 13, teto: 16, modo: 'lances', estado: () => 'DESCONHECIDO' });
  await sala.enviarLance(15); // sem a flag, o estado não é conferido aqui (a leitura e o motor seguem conferindo)
  const p = new PonteLocalAdapter({ portal: 'comprasnet', lances: true, limites: { piso: 13, teto: 16 }, respostaMs: 30 });
  p.receber(leitura(15.95));
  const pedido = p.placeBid(15.94);
  const cmd = await p.proximoComando(0);
  assert.equal(cmd.token, undefined);
  p.resultadoComando({ id: cmd.id, ok: true }); await pedido;
});

test('ponte: valor precisa bater com a última leitura + passo; comando leva token, passo e nosso valor', async () => {
  const p = ponte();
  p.receber(leitura(15.95, 16));
  await assert.rejects(p.placeBid(15.92), (e) => e.codigo === 'regra', 'a menos de 1 passo (0,05) do melhor');
  await assert.rejects(p.placeBid(12), (e) => e.codigo === 'trava', 'contraexemplo do fast-check: abaixo do piso na ponte');
  const pedido = p.placeBid(15.9);
  const cmd = await p.proximoComando(0);
  assert.deepEqual({ token: typeof cmd.token, passo: cmd.passo, nossoAtual: cmd.nossoAtual }, { token: 'number', passo: 0.05, nossoAtual: 16 });
  p.resultadoComando({ id: cmd.id, ok: true }); await pedido;
});

test('caos: timeout -> nenhum envio no escuro até reler a sala; resposta atrasada é ignorada', async () => {
  const p = ponte();
  p.receber(leitura(15.95));
  const pedido = p.placeBid(15.9);
  const cmd = await p.proximoComando(0);
  await assert.rejects(pedido, /não confirmou o lance a tempo/);
  assert.equal(p.resultadoComando({ id: cmd.id, ok: true }), false, 'resposta depois do prazo: ignorada');
  await assert.rejects(p.placeBid(15.85), (e) => e.codigo === 'reconciliando');
  p.receber(leitura(15.95, 15.9), Date.now() + 500); // cedo demais: ainda incerto
  await assert.rejects(p.placeBid(15.8, Date.now() + 500), (e) => e.codigo === 'reconciliando');
  p.receber(leitura(15.95, 15.9), Date.now() + FOLGA); // releitura: o lance CONSTA
  assert.equal(p.ultimaReconciliacao.consta, true);
  assert.equal(p.comandos.length, 0, 'nada reenviado sozinho');
});

test('caos: resposta duplicada não resolve duas vezes', async () => {
  const p = ponte();
  p.receber(leitura(15.95));
  const pedido = p.placeBid(15.9);
  const cmd = await p.proximoComando(0);
  assert.equal(p.resultadoComando({ id: cmd.id, ok: true }), true);
  assert.equal(p.resultadoComando({ id: cmd.id, ok: false, erro: 'x' }), false);
  await pedido;
});

test('caos (PC): comando atrasado, token antigo e trava antes do clique', async () => {
  const cliques = [];
  const fake = { itemAlvo: '31', placeBid: async (v, o) => { cliques.push([v, o]); } };
  const base = { valor: 15.9, piso: 13, teto: 16, item: '31', validoPorMs: 8000 };
  assert.match((await executarLance(fake, base, { naSala: true, recebido: 0, agora: () => 8001 })).erro, /vencido/);
  const fencing = { maior: 0 };
  assert.equal((await executarLance(fake, { ...base, token: 200 }, { naSala: true, recebido: Date.now(), fencing })).ok, true);
  assert.match((await executarLance(fake, { ...base, token: 100 }, { naSala: true, recebido: Date.now(), fencing })).erro, /token antigo/);
  assert.match((await executarLance(fake, { ...base, valor: 16.5, token: 300 }, { naSala: true, recebido: Date.now(), fencing })).erro, /trava/);
  assert.equal(cliques.length, 1);
  assert.deepEqual(cliques[0][1], { piso: 13, teto: 16, passo: null });
  // 3ª trava no adaptador (logo antes de digitar): sala relida não comporta o valor -> não clica
  const ad = Object.create(ComprasnetAdapter.prototype);
  Object.assign(ad, { sel: SELETORES.comprasnet, itemAlvo: '31', textoDoAviso: async () => null, lerItemAlvo: async () => ({ fase: 'prorrogacao', melhor: 15.92, nosso: 16 }) });
  await assert.rejects(ad.placeBid(15.9, { piso: 13, teto: 16, passo: 0.05 }), /LEITURA_DIVERGENTE: valor 15,90 não cobre/);
  await assert.rejects(ad.placeBid(12, { piso: 13, teto: 16, passo: 0.05 }), /Trava no PC/);
});

// ---------------------------------------------------------------- propriedade
const passoArb = fc.record({
  tipo: fc.constantFrom('ler', 'lance', 'lance', 'responder_ok', 'responder_erro', 'responder_dup', 'esperar_timeout'),
  melhor: fc.integer({ min: 1300, max: 1600 }).map((c) => c / 100),
  valor: fc.integer({ min: 1200, max: 1700 }).map((c) => c / 100),
});

test('prop: nunca mais de 1 comando em voo, nunca envio no escuro, todo comando dentro de piso/teto e da regra', async () => {
  await fc.assert(fc.asyncProperty(fc.array(passoArb, { minLength: 1, maxLength: 25 }), async (passos) => {
    const p = ponte({ respostaMs: 5 });
    let relogio = Date.now(); let ultimoCmd = null; let pedido = null; let incertoDesde = null;
    const comandos = [];
    for (const x of passos) {
      if (x.tipo === 'ler') { relogio += FOLGA; p.receber(leitura(x.melhor), relogio); if (p.incerto == null) incertoDesde = null; continue; }
      if (x.tipo === 'lance') {
        if (!p.ultima) continue;
        if (pedido) continue; // a SalaReal serializa: um lance por vez
        const antesIncerto = !!p.incerto;
        pedido = p.placeBid(x.valor, relogio).catch((e) => e);
        const cmd = await p.proximoComando(0);
        if (cmd) {
          if (antesIncerto) return false; // envio no escuro
          if (p.comandos.length || p.pendentes.size > 1) return false;
          const c = (v) => Math.round(v * 100);
          const lim = Math.min(...p.ultima.sala.lances.map((l) => l.valor));
          if (c(cmd.valor) < 1300 || c(cmd.valor) > 1600 || c(cmd.valor) > c(lim) - 5) return false;
          comandos.push(cmd); ultimoCmd = cmd;
        } else { await pedido; pedido = null; }
        continue;
      }
      if (!pedido) continue;
      if (x.tipo === 'responder_ok' && ultimoCmd) p.resultadoComando({ id: ultimoCmd.id, ok: true });
      if (x.tipo === 'responder_erro' && ultimoCmd) p.resultadoComando({ id: ultimoCmd.id, ok: false, erro: 'O Lance Ofertado deve atender ao Intervalo Mínimo' });
      if (x.tipo === 'responder_dup' && ultimoCmd) { p.resultadoComando({ id: ultimoCmd.id, ok: true }); if (p.resultadoComando({ id: ultimoCmd.id, ok: true })) return false; }
      if (x.tipo === 'esperar_timeout') { await new Promise((r) => setTimeout(r, 12)); if (p.incerto) incertoDesde = relogio; }
      if (x.tipo !== 'esperar_timeout') await pedido;
      else await pedido;
      pedido = null; ultimoCmd = null;
    }
    if (pedido) { await new Promise((r) => setTimeout(r, 12)); await pedido; }
    return true;
  }), { seed: 20261211, numRuns: 120 });
});

test('Etapa 5: comando na fila NÃO vai ao PC se a leitura ficou incompleta depois (DESCONHECIDO)', async () => {
  const { PonteLocalAdapter, LeituraLocal } = await import('../worker/adaptadores/PonteLocalAdapter.js');
  const ponte = new PonteLocalAdapter({ portal: 'comprasnet', lances: true, executorV2: true, limites: { piso: 13, teto: 16 }, passoMinimo: 0.05 });
  ponte.registrarVersao('1.5.0');
  const sala = (incompleta) => ({ fase: 'aberta', faseTexto: 'Aberto para lances', fimEm: null, lances: [{ valor: 15.95, autor: 'Concorrente', porte: 'demais', nosso: false, hora: null }, { valor: 16, autor: 'nos', porte: 'demais', nosso: true, hora: null }], mensagens: [], intervaloMinimo: 0.05, leituraIncompleta: incompleta, motivoLeitura: incompleta ? 'nenhum item lido na tela' : null, textoBruto: 'x', item: { item: '31' } });
  ponte.ultima = { em: Date.now(), sala: sala(false) };
  const envio = ponte.placeBid(15.9).catch((e) => e);
  ponte.ultima = { em: Date.now(), sala: sala(true) };
  assert.equal(await ponte.proximoComando(0), null);
  const e = await envio;
  assert.match(String(e.message), /leitura da sala ficou incompleta/);
  void LeituraLocal;
});
