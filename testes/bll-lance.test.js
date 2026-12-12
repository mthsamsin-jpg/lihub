// Etapa A (P0) da correção da BLL: parser inteiro de moeda, idempotência por comando,
// prova de aceite (antes x depois) e detecção do "nosso". Dados FICTÍCIOS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import {
  lerMoedaBll, formatarMoedaBll, RegistroComandos, provarAceite, quemE, decidirCobertura,
} from '../worker/bll-lance.js';

const NOSSA = 'EMPRESA EXEMPLO COMERCIO LTDA';

test('F05: moeda em inteiro: milhar sem vírgula, 2 e 4 casas, ambíguos recusados', () => {
  assert.equal(lerMoedaBll('R$ 1.234'), 123400);
  assert.equal(lerMoedaBll('1.234,56'), 123456);
  assert.equal(lerMoedaBll('0,45'), 45);
  assert.equal(lerMoedaBll('1,2345', 4), 12345);
  assert.equal(lerMoedaBll('0,4500', 4), 4500);
  assert.equal(lerMoedaBll('1,2345', 2), null); // 4 casas numa sala de 2: não arredonda calado
  assert.equal(lerMoedaBll('1.5'), null); // ambíguo
  assert.equal(lerMoedaBll(''), null);
  assert.equal(lerMoedaBll('abc'), null);
  assert.equal(lerMoedaBll('1.234.567,89'), 123456789);
  assert.equal(lerMoedaBll('-1,00'), null);
});

test('F05: ida e volta (fast-check) em 2 e 4 casas', () => {
  for (const casas of [2, 4]) {
    fc.assert(fc.property(fc.integer({ min: 1, max: 9_999_999_999 }), (u) => lerMoedaBll(formatarMoedaBll(u, casas), casas) === u));
  }
  assert.equal(formatarMoedaBll(123456, 2), '1.234,56');
  assert.equal(formatarMoedaBll(4500, 4), '0,4500');
});

test('F01: timeout vira DESCONHECIDO e bloqueia reenvio até a releitura', () => {
  const r = new RegistroComandos();
  const c = r.abrir({ sessao: 's1', item: '1', unidades: 950, nonce: 'n1' });
  assert.equal(r.podeEnviar({ sessao: 's1', item: '1' }).ok, true);
  r.marcarEnviado(c.chave, 1000);
  assert.equal(r.podeEnviar({ sessao: 's1', item: '1' }).ok, false); // em voo
  r.desconhecido(c.chave);
  const p = r.podeEnviar({ sessao: 's1', item: '1' });
  assert.equal(p.ok, false);
  assert.equal(p.codigo, 'reler_antes');
  // mesmo comando (mesmo nonce) nunca é reaberto
  assert.throws(() => r.abrir({ sessao: 's1', item: '1', unidades: 950, nonce: 'n1' }), /já usado/);
});

test('F01: releitura que ACHA o lance -> aceito, sem reenvio', () => {
  const r = new RegistroComandos();
  const c = r.abrir({ sessao: 's1', item: '1', unidades: 950, nonce: 'n1' });
  r.marcarEnviado(c.chave, 1000);
  r.desconhecido(c.chave);
  const res = r.resolverComLeitura({ sessao: 's1', item: '1', achou: true });
  assert.equal(res.estado, 'aceito');
  assert.equal(r.podeEnviar({ sessao: 's1', item: '1' }).ok, true);
});

test('F01: releitura que NÃO acha -> reenvio só com nova confirmação manual', () => {
  const r = new RegistroComandos();
  const c = r.abrir({ sessao: 's1', item: '1', unidades: 950, nonce: 'n1' });
  r.marcarEnviado(c.chave, 1000);
  r.desconhecido(c.chave);
  r.resolverComLeitura({ sessao: 's1', item: '1', achou: false });
  assert.equal(r.podeEnviar({ sessao: 's1', item: '1', manual: false }).codigo, 'reconfirmar');
  assert.equal(r.podeEnviar({ sessao: 's1', item: '1', manual: true }).ok, true);
});

const L = (valor, autor, extra = {}) => ({ unidades: valor, autor, hora: null, ...extra });

test('F02: aceito só com entrada NOVA, valor exato e nossa', () => {
  const antes = [L(1000, 'OUTRA')];
  const ctx = { razao: NOSSA };
  assert.equal(provarAceite({ antes, depois: [L(950, NOSSA), L(1000, 'OUTRA')], unidades: 950, enviadoEm: 1000, ctx }).estado, 'aceito');
  assert.equal(provarAceite({ antes, depois: antes, unidades: 950, enviadoEm: 1000, ctx }).estado, 'desconhecido');
  assert.equal(provarAceite({ antes, depois: [L(940, NOSSA), L(1000, 'OUTRA')], unidades: 950, enviadoEm: 1000, ctx }).estado, 'desconhecido');
  // já estava lá antes: não prova nada
  const ja = [L(950, NOSSA)];
  assert.equal(provarAceite({ antes: ja, depois: ja, unidades: 950, enviadoEm: 1000, ctx }).estado, 'desconhecido');
  // hora lida e anterior ao envio: não prova
  assert.equal(provarAceite({ antes, depois: [L(950, NOSSA, { hora: 500 })], unidades: 950, enviadoEm: 1000, ctx }).estado, 'desconhecido');
  assert.equal(provarAceite({ antes, depois: [L(950, NOSSA, { hora: 1500 })], unidades: 950, enviadoEm: 1000, ctx }).estado, 'aceito');
  // sem leitura depois
  assert.equal(provarAceite({ antes, depois: null, unidades: 950, enviadoEm: 1000, ctx }).estado, 'desconhecido');
});

test('F03/F04: ordem marca da BLL -> último enviado -> nome/CNPJ; abreviado = desconhecido', () => {
  assert.equal(quemE(L(950, 'X', { marcadoNosso: true }), { razao: NOSSA }), 'nosso');
  assert.equal(quemE(L(950, NOSSA, { marcadoNosso: false }), { razao: NOSSA }), 'outro');
  assert.equal(quemE(L(950, 'Licitante 3'), { razao: NOSSA, ultimoEnviado: { unidades: 950, em: 1000 } }), 'nosso');
  assert.equal(quemE(L(950, 'Empresa Exemplo Comércio Ltda.'), { razao: NOSSA }), 'nosso');
  assert.equal(quemE(L(950, '12.345.678/0001-90'), { razao: NOSSA, cnpj: '12345678000190' }), 'nosso');
  assert.equal(quemE(L(950, 'EMPRESA EXEMPLO COM'), { razao: NOSSA }), 'desconhecido');
  assert.equal(quemE(L(950, 'Licitante 3'), { razao: NOSSA }), 'desconhecido');
  assert.equal(quemE(L(950, 'OUTRA DISTRIBUIDORA LTDA'), { razao: NOSSA }), 'outro');
  assert.equal(quemE(L(950, ''), { razao: NOSSA }), 'desconhecido');
});

test('apelido mascarado ("PARTICIPANTE N") aprendido no lance provado decide quem é quem', () => {
  const ctx = { razao: NOSSA, apelido: 'PARTICIPANTE 397' };
  assert.equal(quemE(L(950, 'PARTICIPANTE 397'), ctx), 'nosso');
  assert.equal(quemE(L(940, 'PARTICIPANTE 12'), ctx), 'outro');
  assert.equal(quemE(L(940, 'PARTICIPANTE 12'), { razao: NOSSA }), 'desconhecido'); // sem apelido: dúvida
  const p = provarAceite({ antes: [L(1000, 'PARTICIPANTE 12')], depois: [L(950, 'PARTICIPANTE 397'), L(1000, 'PARTICIPANTE 12')], unidades: 950, enviadoEm: 1000, ctx: { razao: NOSSA } });
  assert.equal(p.estado, 'aceito');
  assert.equal(p.prova.autor, 'PARTICIPANTE 397');
});

test('nunca cobrir a nós mesmos; dúvida = não lança', () => {
  assert.equal(decidirCobertura({ melhor: L(950, NOSSA), ctx: { razao: NOSSA } }).acao, 'esperar');
  assert.equal(decidirCobertura({ melhor: L(950, 'EMPRESA EXEMPLO COM'), ctx: { razao: NOSSA } }).acao, 'desconhecido');
  assert.equal(decidirCobertura({ melhor: L(950, 'OUTRA SA'), ctx: { razao: NOSSA } }).acao, 'cobrir');
  assert.equal(decidirCobertura({ melhor: null, ctx: { razao: NOSSA } }).acao, 'desconhecido');
});
