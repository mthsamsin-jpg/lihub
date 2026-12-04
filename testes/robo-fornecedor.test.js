// Vínculo Cadastro de Fornecedor <-> robô <-> credencial e conferência da conta logada.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cnpjNaPagina, conferirFornecedor, snapshotFornecedor } from '../worker/fases.js';
import { SessaoReal } from '../worker/sessao.js';

const EMPRESA = { id: 'e1', organizacao_id: 'o1', cnpj: '60.320.593/0001-03', razao_social: 'SARAY LIMA GIVIGI', porte: 'ME', ativo: true };
const ITEM = { organizacaoId: 'o1', nossoPorte: 'demais' };

test('conferirFornecedor: exige empresa ativa, da mesma organização, com CNPJ', () => {
  assert.equal(conferirFornecedor({ empresa: null, item: ITEM }).codigo, 'sem_fornecedor');
  assert.equal(conferirFornecedor({ empresa: { ...EMPRESA, organizacao_id: 'o2' }, item: ITEM }).codigo, 'sem_fornecedor');
  assert.equal(conferirFornecedor({ empresa: { ...EMPRESA, ativo: false }, item: ITEM }).codigo, 'fornecedor_inativo');
  assert.equal(conferirFornecedor({ empresa: { ...EMPRESA, cnpj: '123' }, item: ITEM }).codigo, 'fornecedor_cnpj');
  assert.ok(conferirFornecedor({ empresa: EMPRESA, item: ITEM, modo: 'lances' }).ok);
});

test('conferirFornecedor: benefício ME/EPP só com porte declarado no cadastro', () => {
  const item = { ...ITEM, nossoPorte: 'me' };
  assert.equal(conferirFornecedor({ empresa: { ...EMPRESA, porte: 'DEMAIS' }, item, modo: 'lances' }).codigo, 'porte_divergente');
  assert.ok(conferirFornecedor({ empresa: EMPRESA, item, modo: 'lances' }).ok);
});

test('snapshotFornecedor: CNPJ limpo e declaração ME/EPP sempre desmarcada', () => {
  const s = snapshotFornecedor(EMPRESA, { situacaoCredencial: 'credencial_ok', loginMascarado: 'be***@gmail.com', agora: new Date('2026-11-29T12:00:00Z') });
  assert.equal(s.cnpj, '60320593000103');
  assert.equal(s.razao_social, 'SARAY LIMA GIVIGI');
  assert.equal(s.declaracao_me_epp, false);
  assert.equal(s.credencial_situacao, 'credencial_ok');
  assert.equal(s.em, '2026-11-29T12:00:00.000Z');
});

test('cnpjNaPagina: ok, divergente e ausente', () => {
  assert.equal(cnpjNaPagina('Fornecedor: SARAY · CNPJ 60.320.593/0001-03', '60320593000103'), 'ok');
  assert.equal(cnpjNaPagina('CNPJ 60320593000103', '60.320.593/0001-03'), 'ok');
  assert.equal(cnpjNaPagina('CNPJ 11.222.333/0001-81', '60320593000103'), 'divergente');
  assert.equal(cnpjNaPagina('Bem-vindo ao portal', '60320593000103'), 'ausente');
});

function sessao(modo, conta) {
  const eventos = []; const status = [];
  const adaptador = {
    portal: 'bll', enviados: [], abrir: async () => {}, login: async () => {}, joinAuctionRoom: async () => {},
    lerSala: async () => ({ fase: 'aberta', lances: [], mensagens: [] }), watchBids: () => () => {},
    conferirConta: async () => conta, placeBid: async (v) => { adaptador.enviados.push(v); }, close: async () => {},
  };
  const s = new SessaoReal({
    sessao: { id: 's1', modo, pregao_ref: '1/2026', lote_ref: null },
    item: { piso: 90, teto: 100, custo: 80, decremento: 0.01, intervaloSeg: 0, nossoPorte: 'demais', fugirEmpate: false },
    adaptador, fornecedor: snapshotFornecedor(EMPRESA),
    gravar: async (ev) => { eventos.push(ev); }, atualizarSessao: async (c) => { status.push(c.status); }, atualizarItem: async () => {},
    log: { erro() {}, info() {} },
  });
  return { s, eventos, status, adaptador };
}

test('SessaoReal: conta de outro CNPJ encerra a sessão sem lance', async () => {
  const { s, eventos, adaptador } = sessao('lances', 'divergente');
  await s.iniciar();
  assert.deepEqual(adaptador.enviados, []);
  assert.ok(eventos.some((e) => /não é do CNPJ 60320593000103/.test(e.texto || '')));
  await s.encerrar();
});

test('SessaoReal: CNPJ não confirmado bloqueia lances, mas permite monitorar informando a empresa do cadastro', async () => {
  const l = sessao('lances', 'ausente');
  await l.s.iniciar();
  assert.ok(l.eventos.some((e) => /nenhum lance será enviado/.test(e.texto || '')));
  assert.ok(!l.status.includes('conectado'));
  await l.s.encerrar();
  const m = sessao('monitorar', 'ausente');
  await m.s.iniciar();
  assert.ok(m.status.includes('conectado'));
  assert.ok(m.eventos.some((e) => e.tipo === 'status' && /O portal não mostra o CNPJ/.test(e.texto)), 'só monitorando: informa a empresa do cadastro');
  await m.s.encerrar();
});

test('SessaoReal: conta conferida segue normalmente', async () => {
  const { s, status, eventos } = sessao('monitorar', 'ok');
  await s.iniciar();
  assert.ok(status.includes('conectado'));
  assert.ok(eventos.some((e) => /Conta conferida: SARAY LIMA GIVIGI/.test(e.texto || '')));
  await s.encerrar();
});

test('BLL: escolhe o perfil de operador do CNPJ; sem operador ativo, cai no representante', async () => {
  const { escolherPerfilBll } = await import('../worker/adaptadores/BllAdapter.js');
  const rep = 'REPRESENTANTE LEGAL REPRESENTANTE LEGAL SIM NENHUMA';
  const opSaray = 'OPERADOR DE PARTICIPANTE OPERADOR SARAY 00010 SIM SARAY LIMA GIVIGI (60.320.593/0001-03)';
  const opOutro = 'OPERADOR DE PARTICIPANTE OPERADOR X SIM OUTRA (11.222.333/0001-81)';
  assert.deepEqual(escolherPerfilBll([rep], '60320593000103'), { indice: 0, perfil: 'representante' });
  assert.deepEqual(escolherPerfilBll([rep, opOutro, opSaray], '60320593000103'), { indice: 2, perfil: 'operador' });
  assert.deepEqual(escolherPerfilBll([rep, opOutro], '60320593000103'), { indice: 1, perfil: 'operador' });
});

test('BLL: com perfil de representante, a sala não abre (falta operador ativo)', async () => {
  const { BllAdapter } = await import('../worker/adaptadores/BllAdapter.js');
  const a = new BllAdapter({ credencial: { tipo: 'senha', login: 'x', senha: '1' }, carregarPlaywright: async () => { throw new Error('não abre'); } });
  a.perfil = 'representante';
  await assert.rejects(a.joinAuctionRoom({ pregao: '1/2026' }), (e) => e.codigo === 'conta_sem_operador');
});
