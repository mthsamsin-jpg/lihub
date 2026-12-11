// Etapa 6: sessão única entre servidores, lease e órfãs após reinício (flag ROBO_LEASE_V2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarGerenciador, leaseVencido, motivoOrfa, LEASE_MS } from '../worker/gerenciador.js';

const comFlag = async (fn) => { const a = process.env.ROBO_LEASE_V2; process.env.ROBO_LEASE_V2 = '1'; try { await fn(); } finally { if (a == null) delete process.env.ROBO_LEASE_V2; else process.env.ROBO_LEASE_V2 = a; } };

test('lease: vencido sem data ou acima de 60 s; vivo dentro do prazo', () => {
  const agora = Date.parse('2026-12-11T10:00:00Z');
  assert.equal(leaseVencido(null, agora), true);
  assert.equal(leaseVencido('2026-12-11T09:59:30Z', agora), false);
  assert.equal(leaseVencido(new Date(agora - LEASE_MS - 1).toISOString(), agora), true);
});

test('órfã de LANCES nunca retoma sozinha; monitorar pede reconexão', () => {
  assert.match(motivoOrfa('lances'), /NÃO retoma lances sozinho/);
  assert.match(motivoOrfa('monitorar'), /Reconecte/);
});

function adminFalso(linhas, calls) {
  return {
    from: (tabela) => {
      if (tabela === 'robo_sessoes') {
        return {
          select: () => ({ in: async () => ({ data: linhas, error: null }) }),
          update: (campos) => ({ in: async (col, ids) => { calls.push({ campos, ids }); return {}; } }),
        };
      }
      return { update: () => ({ in: () => ({ neq: async () => ({}) }) }) };
    },
  };
}

test('reinício com lease: só reconcilia sessões de lease vencido (a do outro servidor vivo fica)', () => comFlag(async () => {
  const agora = Date.parse('2026-12-11T10:00:00Z');
  const calls = [];
  const linhas = [
    { id: 'velha-lances', robo_item_id: 'i1', modo: 'lances', atualizado_em: '2026-12-11T09:50:00Z' },
    { id: 'velha-sombra', robo_item_id: 'i2', modo: 'monitorar', atualizado_em: '2026-12-11T09:55:00Z' },
    { id: 'viva-outro', robo_item_id: 'i3', modo: 'lances', atualizado_em: '2026-12-11T09:59:50Z' },
  ];
  const g = criarGerenciador({ admin: adminFalso(linhas, calls), cofre: null, log: {} });
  assert.equal(await g.reconciliarAoIniciar({ agora }), 2);
  const todos = calls.flatMap((c) => c.ids);
  assert.ok(!todos.includes('viva-outro'));
  assert.match(calls.find((c) => c.ids.includes('velha-lances')).campos.erro, /NÃO retoma lances/);
}));

test('sessão única entre servidores: item com sessão viva em outro servidor = 409', () => comFlag(async () => {
  const admin = { from: () => ({ select: () => ({ eq: () => ({ in: async () => ({ data: [{ id: 'x', atualizado_em: new Date().toISOString() }], error: null }) }) }) }) };
  const g = criarGerenciador({ admin, cofre: null, log: {} });
  await assert.rejects(g.iniciar({ usuario: { id: 'u' }, item: { id: 'i1' }, pregao: 'P' }), (e) => e.codigo === 'ja_conectado_outro' && e.status === 409);
}));

test('renovarLeases sem flag não toca o banco', async () => {
  const g = criarGerenciador({ admin: { from: () => { throw new Error('não deveria'); } }, cofre: null, log: {} });
  assert.equal(await g.renovarLeases(), 0);
});
