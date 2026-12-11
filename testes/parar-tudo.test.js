// Etapa 8: PARAR TUDO < 1 s com várias sessões e banco lento; comandos na fila cancelados na hora.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emergenciaNasSessoes } from '../worker/gerenciador.js';
import { PonteLocalAdapter } from '../worker/adaptadores/PonteLocalAdapter.js';

const lento = (ms) => new Promise((r) => { setTimeout(r, ms); });

test('PARAR TUDO: 30 sessões com banco de 300 ms terminam em < 1 s e travam na hora', async () => {
  const travadas = [];
  const sessoes = Array.from({ length: 30 }, (_, i) => ({
    sessao: { id: `s${i}`, organizacao_id: 'o1' },
    pausar() { travadas.push(performance.now()); return lento(300); },
    encerrar() { return lento(300); },
  }));
  const t0 = performance.now();
  const r = await emergenciaNasSessoes(sessoes, ['o1'], 'pausar');
  const total = performance.now() - t0;
  assert.equal(r.afetadas, 30);
  assert.ok(total < 1000, `levou ${Math.round(total)} ms`);
  assert.ok(Math.max(...travadas) - t0 < 50, 'todas travadas antes de qualquer gravação no banco');
});

test('PARAR TUDO: uma sessão que falha não segura as outras', async () => {
  const sessoes = [
    { sessao: { id: 'a', organizacao_id: 'o1' }, pausar() { throw new Error('quebrou'); } },
    { sessao: { id: 'b', organizacao_id: 'o1' }, pausar: async () => {} },
    { sessao: { id: 'c', organizacao_id: 'o2' }, pausar() { throw new Error('não é desta org'); } },
  ];
  const r = await emergenciaNasSessoes(sessoes, ['o1']);
  assert.equal(r.afetadas, 1);
  assert.deepEqual(r.falhas.map((f) => f.sessao), ['a']);
});

test('PARAR TUDO: comando ainda não entregue ao PC é cancelado e o PC não o recebe', async () => {
  const ponte = new PonteLocalAdapter({ portal: 'comprasnet', lances: true, limites: { piso: 1, teto: 100 } });
  ponte.registrarVersao('1.5.0');
  ponte.ultima = { em: Date.now(), sala: { fase: 'aberta', lances: [{ valor: 10, nosso: false }], mensagens: [], leituraIncompleta: false, item: { item: '1' } } };
  const envio = ponte.placeBid(9.9).catch((e) => e);
  ponte.cancelarComandos('Robô pausado (PARAR TUDO): lance cancelado antes de sair.');
  assert.equal(await ponte.proximoComando(0), null);
  assert.match(String((await envio).message), /PARAR TUDO/);
});
