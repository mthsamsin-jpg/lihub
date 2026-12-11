// Pré-voo do robô (Etapa 0.5): ARMADO só com proposta enviada, piso conferido e conta conferível.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = {}; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(readFileSync(new URL('../site/js/dominio/prevoo.js', import.meta.url), 'utf8'), ctx);
const { avaliar } = ctx.LH.dominio.prevoo;
const item = { teto: 16, piso: 13, pisoConfirmado: true, licitacaoId: 10, plataforma: 'comprasnet' };
const enviada = [{ numero: 'PROP-1', status: 'Enviada', licitacao_id: 10 }];
const estado = (r, id) => r.linhas.find((l) => l.id === id).estado;

test('pré-voo: tudo certo com empresa (CNPJ) = ARMADO (portal com leitura confirmada)', () => {
  const r = avaliar({ item: { ...item, plataforma: 'bll' }, propostas: enviada, empresa: 'emp-1' });
  assert.equal(r.armado, true);
  assert.equal(estado(r, 'proposta'), 'ok');
  assert.equal(estado(r, 'conta'), 'ao_conectar');
});

test('pré-voo: cada falta deixa NÃO ARMADO', () => {
  assert.equal(avaliar({ item, propostas: [{ status: 'Rascunho', licitacao_id: 10 }], empresa: 'e' }).armado, false); // C5
  assert.equal(avaliar({ item, propostas: [], empresa: 'e' }).armado, false);
  assert.equal(avaliar({ item, propostas: null, empresa: 'e' }).armado, false);
  assert.equal(avaliar({ item: { ...item, pisoConfirmado: false }, propostas: enviada, empresa: 'e' }).armado, false);
  assert.equal(avaliar({ item: { ...item, piso: 20 }, propostas: enviada, empresa: 'e' }).armado, false);
  assert.equal(avaliar({ item, propostas: enviada, empresa: '' }).armado, false);
  // Pessoa física: o CPF logado ainda não é conferível na tela (C3) -> sem automático.
  const pf = avaliar({ item, propostas: enviada, empresa: 'pf' });
  assert.equal(pf.armado, false);
  assert.match(pf.linhas.find((l) => l.id === 'conta').texto, /CPF/);
});

test('pré-voo: Compras.gov com fase aberta PENDENTE_CAPTURA = NÃO ARMADO (Etapa 4)', () => {
  const r = avaliar({ item: { ...item, plataforma: 'comprasnet' }, propostas: enviada, empresa: 'emp-1' });
  assert.equal(r.armado, false);
  assert.equal(estado(r, 'leitura'), 'falta');
});
