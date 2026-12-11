// Etapa G (pós-83/2026): pareamento por código curto (2 min, 1 uso), sem copiar a chave.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarPareamento, formatoCodigo, pareamentoLigado, VALIDADE_CODIGO_MS } from '../worker/pareamento.js';
import { trocarCodigoPorChave } from '../worker/robo-local.js';

test('flag desligada por padrão', () => { assert.equal(pareamentoLigado({}), false); assert.equal(pareamentoLigado({ ROBO_PAREAMENTO: '1' }), true); });

test('código: 6 caracteres sem ambíguos, vale 1 vez e 2 min', () => {
  let t = 0; const p = criarPareamento({ agora: () => t });
  const { codigo, expiraEm } = p.gerar('s1');
  assert.ok(formatoCodigo(codigo)); assert.equal(expiraEm, VALIDADE_CODIGO_MS);
  assert.doesNotMatch(codigo, /[01OI]/);
  assert.deepEqual(p.trocar(codigo.toLowerCase()), { sessaoId: 's1' });
  assert.equal(p.trocar(codigo), null); // uma vez só
  const c2 = p.gerar('s1').codigo; t = VALIDADE_CODIGO_MS + 1;
  assert.equal(p.trocar(c2), null); // vencido
});

test('código novo invalida o anterior da mesma sessão; revogar ao encerrar', () => {
  const p = criarPareamento();
  const a = p.gerar('s1').codigo; const b = p.gerar('s1').codigo;
  assert.equal(p.trocar(a), null);
  p.revogarSessao('s1');
  assert.equal(p.trocar(b), null);
});

test('força bruta: limite de tentativas por minuto', () => {
  const p = criarPareamento({ tentativasPorMin: 3 });
  for (let i = 0; i < 3; i++) p.trocar('ZZZZZZ');
  assert.deepEqual(p.trocar('ZZZZZZ'), { erro: 'limite' });
});

test('robô: troca o código pela chave sem mostrá-la', async () => {
  let corpo;
  const chave = await trocarCodigoPorChave('ab-cd23', async (_u, o) => { corpo = JSON.parse(o.body); return { ok: true, json: async () => ({ chave: 'id.segredo' }) }; });
  assert.equal(chave, 'id.segredo'); assert.equal(corpo.codigo, 'ABCD23');
  await assert.rejects(trocarCodigoPorChave('ABCD23', async () => ({ ok: false, status: 401, json: async () => ({ erro: 'Código inválido ou vencido' }) })), /vencido/);
});
