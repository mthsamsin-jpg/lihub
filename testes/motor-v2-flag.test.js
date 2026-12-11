// Etapa 2: a flag do motor V2 (ROBO_MOTOR_V2 / LH.config.motorV2). Desligada = motor antigo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Disputa, SalaSimulada } from '../src/robo/motor.js';
import { flagsMotor } from '../worker/sessao.js';

const roteiro = (eventos) => {
  const enviados = [];
  const sala = new SalaSimulada({ inicial: 100, minimoConcorrentes: 80, eventos });
  sala.enviarLance = async (v) => { enviados.push(v); };
  return { sala, enviados };
};
const lances = [{ tipo: 'fase', fase: 'aberta' }, { tipo: 'lance', autor: 'F2', valor: 95 }, { tipo: 'lance', autor: 'F2', valor: 90.01 }];

test('flag: padrão desligado (servidor) — só compara em SOMBRA', () => {
  const antes = { ...process.env };
  delete process.env.ROBO_MOTOR_V2; delete process.env.ROBO_COMPARAR_MOTORES; delete process.env.ROBO_RETENTATIVA_V2;
  assert.deepEqual(flagsMotor('lances'), { motorV2: false, compararMotores: false, retentativaV2: false });
  assert.deepEqual(flagsMotor('monitorar'), { motorV2: false, compararMotores: true, retentativaV2: false });
  process.env.ROBO_COMPARAR_MOTORES = '0';
  assert.equal(flagsMotor('monitorar').compararMotores, false, 'kill switch da comparação');
  process.env.ROBO_MOTOR_V2 = '1';
  assert.equal(flagsMotor('lances').motorV2, true);
  process.env = antes;
});

test('flag desligada: decide o motor antigo (mesmos lances de sempre)', async () => {
  const { sala, enviados } = roteiro(lances);
  await new Disputa({ sala, piso: 90, teto: 100, decremento: 0.05 }).iniciar();
  assert.deepEqual(enviados, [100, 94.95], 'antigo corrigido (11/12): não cobre 90,01 com 90,00');
});

test('flag ligada (automático): V2 decide e para no piso quando o intervalo não cabe', async () => {
  const { sala, enviados } = roteiro(lances);
  const status = [];
  await new Disputa({ sala, piso: 90, teto: 100, decremento: 0.05, motorV2: true, aoStatus: (s) => status.push(s) }).iniciar();
  assert.deepEqual(enviados, [100, 94.95]);
  assert.ok(status.includes('stopped_at_floor'));
});

test('flag ligada em SOMBRA: nunca chama a sala, só registra o que daria', async () => {
  const { sala, enviados } = roteiro(lances);
  const daria = [];
  await new Disputa({ sala, piso: 90, teto: 100, decremento: 0.01, motorV2: true, modo: 'sombra', aoRecusa: (t, v) => daria.push([t, v]) }).iniciar();
  assert.deepEqual(enviados, []);
  assert.deepEqual(daria, [['SOMBRA', 100], ['SOMBRA', 94.99], ['SOMBRA', 90]]);
});

test('comparar motores: avisa a divergência e mantém a decisão antiga', async () => {
  // Fase nula: o antigo presume "aberta"; o V2 aguarda (fase_desconhecida).
  const { sala, enviados } = roteiro([{ tipo: 'lance', autor: 'F2', valor: 95 }]);
  const div = [];
  const d = new Disputa({ sala, piso: 90, teto: 100, decremento: 0.05, compararMotores: true, aoDivergencia: (x) => div.push(x) });
  d.fase = null;
  await d.iniciar();
  assert.deepEqual(enviados, [100, 94.95], 'comparar não muda nada');
  assert.ok(div.length >= 1);
  assert.equal(div[0].velho.acao, 'lance');
  assert.equal(div[0].novo.motivo, 'fase_desconhecida');
});
