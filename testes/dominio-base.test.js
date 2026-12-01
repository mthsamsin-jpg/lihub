// Base do domínio do Robô / Disputas (Parte 1): utilitários, adaptadores e mocks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ARQUIVOS = ['tipos.js', 'util.js', 'adaptadores.js', 'mocks/disputas.mock.js'];
function carregar() {
  const ctx = {};
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const a of ARQUIVOS) vm.runInContext(readFileSync(new URL(`../site/js/dominio/${a}`, import.meta.url), 'utf8'), ctx);
  return ctx.LH;
}
const LH = carregar();
const u = LH.dominio.util;
const sp = (s) => s.replace(/\s/g, ' '); // Intl usa espaço não separável

test('normalizarTexto: minúsculas, sem acento, espaços colapsados', () => {
  assert.equal(u.normalizarTexto('  CoMÉRCIO   Fictício\tLTDA '), 'comercio ficticio ltda');
  assert.equal(u.normalizarTexto(null), '');
});

test('somenteDigitos e formatarCnpj', () => {
  assert.equal(u.somenteDigitos('11.222.333/0001-81'), '11222333000181');
  assert.equal(u.formatarCnpj('11222333000181'), '11.222.333/0001-81');
  assert.equal(u.formatarCnpj('123'), '123');
});

test('paraCentavos: números e textos brasileiros sem erro de ponto flutuante', () => {
  assert.equal(u.paraCentavos(1.005), 101);
  assert.equal(u.paraCentavos(0.1 + 0.2), 30);
  assert.equal(u.paraCentavos(12.34), 1234);
  assert.equal(u.paraCentavos('R$ 1.234,56'), 123456);
  assert.equal(u.paraCentavos('12,3'), 1230);
  assert.equal(u.paraCentavos('-5,005'), -501);
  assert.equal(u.paraCentavos('abc'), null);
  assert.equal(u.paraCentavos(''), null);
  assert.equal(u.paraCentavos(NaN), null);
});

test('deCentavos, formatarMoedaBRL e formatarPercentual', () => {
  assert.equal(u.deCentavos(123456), 1234.56);
  assert.equal(u.deCentavos(null), null);
  assert.equal(sp(u.formatarMoedaBRL(123456)), 'R$ 1.234,56');
  assert.equal(u.formatarMoedaBRL(null), '—');
  assert.equal(u.formatarPercentual(12.345), '12,3%');
  assert.equal(u.formatarPercentual(0), '0,0%');
  assert.equal(u.formatarPercentual(undefined), '—');
});

test('persistenciaLocal: prefixo por usuário, ida e volta e fallback silencioso', () => {
  const mapa = new Map();
  const loja = { getItem: (k) => mapa.get(k) ?? null, setItem: (k, v) => mapa.set(k, v), removeItem: (k) => mapa.delete(k) };
  const p = u.persistenciaLocal('u1', loja);
  p.salvar('lidas', ['e1']);
  assert.ok(mapa.has('licitahub:u1:lidas'));
  assert.equal(JSON.stringify(u.persistenciaLocal('u1', loja).obter('lidas')), '["e1"]');
  assert.equal(u.persistenciaLocal('u2', loja).obter('lidas', 'x'), 'x');
  p.remover('lidas');
  assert.equal(mapa.size, 0);

  const quebrada = { getItem() { throw new Error('bloqueado'); }, setItem() { throw new Error('cota'); }, removeItem() { throw new Error('x'); } };
  const q = u.persistenciaLocal('u1', quebrada);
  assert.doesNotThrow(() => q.salvar('a', 1));
  assert.equal(q.obter('a'), 1); // ficou na memória
  assert.doesNotThrow(() => q.remover('a'));
});

test('adaptadores: empresa, chat do banco, sala e item do robô', () => {
  const a = LH.dominio.adaptadores;
  const id = a.identidadeDeEmpresa({ razao: ' X Ltda ', fantasia: 'X', cnpj: '11.222.333/0001-81' }, ['fornecedor 06', 'fornecedor 06', '']);
  assert.deepEqual({ ...id, apelidosDisputa: [...id.apelidosDisputa] }, { cnpj: '11222333000181', razaoSocial: 'X Ltda', nomeFantasia: 'X', apelidosDisputa: ['fornecedor 06'] });

  const ev = a.eventoDeChat({ id: 7, portal: 'bll', compra_ref: 'PE 1', licitacao_id: null, autor: null, papel: 'pregoeiro', texto: 'oi', enviada_em: '2099-01-01T00:00:00Z', lida: true, fonte: 'robo' });
  assert.equal(ev.id, '7');
  assert.equal(ev.licitacaoId, 'bll:PE 1');
  assert.equal(ev.autor, 'Pregoeiro');
  assert.equal(ev.lido, true);
  assert.equal(ev.origem, 'robo');

  const m = { autor: 'Pregoeiro', texto: 'Fornecedor 6', hora: '09:31:05', itemId: 'i1' };
  const s1 = a.eventoDaSala(m, 'L1', new Date(2099, 0, 1));
  assert.equal(s1.id, a.eventoDaSala(m, 'L1', new Date(2099, 0, 1)).id); // id estável
  assert.equal(s1.origem, 'sala');
  assert.equal(new Date(s1.dataHora).getMinutes(), 31);

  const it = a.itemDoRobo({ id: 'r1', licitacaoId: 5, itemNumero: 2, descricao: 'Papel', quantidade: 3, teto: 32.0, piso: 24.5, custo: null, nossoLance: null });
  assert.equal(it.referenciaCentavos, 3200);
  assert.equal(it.minimoCentavos, 2450);
  assert.equal(it.custoCentavos, null);
  assert.equal(it.resultado, 'sem_lance');
});

test('mocks: fictícios, centavos inteiros e todos os casos de mensagem', () => {
  const { identidade, licitacoes, itens, eventos } = LH.mocks.disputas;
  assert.ok(licitacoes.every((l) => /Exemplo/.test(l.orgao)));
  assert.equal(identidade.cnpj.length, 14);
  for (const i of itens) for (const k of ['referenciaCentavos', 'minimoCentavos', 'precoFinalCentavos', 'custoCentavos']) {
    assert.ok(i[k] === null || Number.isInteger(i[k]), `${i.id}.${k}`);
  }
  assert.ok(LH.dominio.tipos.RESULTADOS.every((r) => itens.some((i) => i.resultado === r)));
  assert.ok(eventos.length >= 20);
  const casos = new Set(eventos.map((e) => e.caso));
  for (const c of ['cnpj_com_mascara', 'cnpj_sem_mascara', 'razao_social_caixa_acento', 'apelido_com_zero_e_prazo', 'apelido_sem_zero', 'generica', 'lance_outro_16', 'lance_outro_60', 'mudanca_fase']) {
    assert.ok(casos.has(c), c);
  }
});

test('mocks nunca são carregados pelo app', () => {
  const html = readFileSync(new URL('../site/app.html', import.meta.url), 'utf8');
  assert.ok(!/\.mock\.js/.test(html));
});

test('modo real: id da mensagem vem do evento do banco, não da hora em que chegou', () => {
  const a = LH.dominio.adaptadores;
  const m1 = { autor: 'Pregoeiro', texto: 'Fornecedor 6', hora: '09:31:05', itemId: 'i1', origemId: 42 };
  const m2 = { ...m1, hora: '15:02:11' }; // a mesma mensagem reenviada depois de recarregar
  assert.equal(a.eventoDaSala(m1, 'i1').id, 'live-42');
  assert.equal(a.eventoDaSala(m2, 'i1').id, a.eventoDaSala(m1, 'i1').id);
  // Sem origem (sala simulada): continua o hash estável de antes.
  assert.match(a.eventoDaSala({ ...m1, origemId: undefined }, 'i1').id, /^sala-/);
});
