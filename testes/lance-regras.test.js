import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { validarLanceManual, faseDoTexto, normalizarFase, criarLimitadorManual, manualV3Servidor, manualV3PC, FASES } from '../worker/lance-regras.js';

const base = { piso: 3100, teto: 3500, regras: { intervalo: 0.01 } };

test('flags V3 desligadas por padrão', () => {
  assert.equal(manualV3Servidor({}), false);
  assert.equal(manualV3PC({}), false);
  assert.equal(manualV3Servidor({ ROBO_LANCE_MANUAL_V3: '1' }), true);
  assert.equal(manualV3PC({ LANCE_MANUAL_V3: '1' }), true);
});

test('replay 83/2026: 3.500 -> 3.400 com melhor 3.099,99 = intermediário OK', () => {
  const r = validarLanceManual({ ...base, fase: 'aberta', valor: 3400, meuUltimo: 3500, melhor: 3099.99 });
  assert.equal(r.ok, true);
  assert.equal(r.classe, 'intermediario');
  assert.equal(r.sugestao, null); // cobrir (3.099,98) ficaria abaixo do piso
});

test('replay 83/2026: fechada 3.100 = OK; 2º lance fechado bloqueado', () => {
  const r = validarLanceManual({ ...base, fase: 'fechada', valor: 3100, meuUltimo: 3400, melhor: 3091.30 });
  assert.equal(r.ok, true);
  assert.equal(r.classe, 'fechado');
  const r2 = validarLanceManual({ ...base, fase: 'fechada', valor: 3100, meuUltimo: 3100, melhor: 3091.30, regras: { intervalo: 0.01, lanceFechadoDado: true } });
  assert.equal(r2.ok, false);
  assert.match(r2.motivo, /só vale 1 lance/);
});

test('aleatório aceita lance (texto real "Etapa aberta (aleatório)")', () => {
  assert.equal(faseDoTexto('Etapa aberta (aleatório)'), 'aberta_aleatorio');
  assert.equal(validarLanceManual({ ...base, fase: 'aberta_aleatorio', valor: 3300, meuUltimo: 3400, melhor: 3092.57 }).ok, true);
});

test('cobre o melhor quando valor <= melhor − intervalo', () => {
  const r = validarLanceManual({ ...base, fase: 'prorrogacao', valor: 3199.99, meuUltimo: 3400, melhor: 3200 });
  assert.equal(r.classe, 'cobre_melhor');
});

test('intervalo: valor acima de meu último − intervalo é recusado com sugestão', () => {
  const r = validarLanceManual({ ...base, fase: 'aberta', valor: 3400, meuUltimo: 3400, melhor: 3300 });
  assert.equal(r.ok, false);
  assert.equal(r.sugestao, 3399.99);
});

test('piso, teto, fases sem lance', () => {
  assert.match(validarLanceManual({ ...base, fase: 'aberta', valor: 3099.99 }).motivo, /piso/);
  assert.match(validarLanceManual({ ...base, fase: 'aberta', valor: 3500.01 }).motivo, /teto/);
  for (const f of ['aguardando', 'encerrada', 'desconhecida', 'xyz']) assert.equal(validarLanceManual({ ...base, fase: f, valor: 3300 }).ok, false);
  assert.equal(validarLanceManual({ fase: 'aberta', valor: 3300 }).ok, false); // sem piso/teto
});

test('fases a partir dos textos reais de 83/2026', () => {
  assert.equal(faseDoTexto('Etapa aberta'), 'aberta');
  assert.equal(faseDoTexto('Etapa fechada'), 'fechada');
  assert.equal(faseDoTexto('Disputa Encerrada'), 'encerrada');
  assert.equal(faseDoTexto('Aguardando disputa'), 'aguardando');
  assert.equal(faseDoTexto('algo novo do portal'), 'desconhecida');
  assert.equal(faseDoTexto(''), 'desconhecida');
  assert.equal(normalizarFase('aberta', 'Etapa aberta (aleatório)'), 'aberta_aleatorio');
  assert.equal(normalizarFase(null, 'Etapa fechada'), 'fechada');
});

test('limitador manual: 20 por minuto', () => {
  const l = criarLimitadorManual();
  for (let i = 0; i < 20; i++) assert.equal(l.tentar(1000 + i), true);
  assert.equal(l.tentar(2000), false);
  assert.equal(l.tentar(61_000), true);
});

const centavos = (a, b) => fc.integer({ min: a, max: b }).map((x) => x / 100);

test('propriedade: aprovado => piso <= valor <= teto, em fase de lance', () => {
  fc.assert(fc.property(fc.constantFrom(...FASES), centavos(1, 1_000_000), fc.option(centavos(1, 1_000_000)), fc.option(centavos(1, 1_000_000)), centavos(1, 500_000), centavos(0, 500_000), fc.boolean(),
    (fase, valor, meu, melhor, piso, delta, fechadoDado) => {
      const teto = piso + delta;
      const r = validarLanceManual({ fase, valor, meuUltimo: meu, melhor, piso, teto, regras: { intervalo: 0.01, lanceFechadoDado: fechadoDado } });
      if (!r.ok) return true;
      const c = (v) => Math.round(v * 100);
      if (c(valor) < c(piso) || c(valor) > c(teto)) return false;
      if (!['aberta', 'aberta_aleatorio', 'prorrogacao', 'fechada'].includes(fase)) return false;
      if (fase === 'fechada') return !fechadoDado;
      return meu == null || c(valor) <= c(meu) - 1;
    }));
});

test('propriedade: sugestão nunca fica abaixo do piso nem acima do teto', () => {
  fc.assert(fc.property(fc.constantFrom('aberta', 'prorrogacao', 'aberta_aleatorio'), centavos(1, 100_000), fc.option(centavos(1, 100_000)), fc.option(centavos(1, 100_000)), centavos(1, 50_000),
    (fase, valor, meu, melhor, piso) => {
      const r = validarLanceManual({ fase, valor, meuUltimo: meu, melhor, piso, teto: piso + 50_000 });
      return r.sugestao == null || (r.sugestao >= piso && r.sugestao <= piso + 50_000 + 1e-9) || r.motivo.includes('piso');
    }));
});

test('a tela usa a MESMA regra: site/js/dominio/lance-regras.js é cópia exata de worker/lance-regras.js', async () => {
  const { readFileSync } = await import('node:fs');
  const ler = (p) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(ler('../site/js/dominio/lance-regras.js'), ler('../worker/lance-regras.js'), 'rode: cp worker/lance-regras.js site/js/dominio/lance-regras.js');
});
