// Vigia do Chat: classificação, prazo, IA, máscara, links e medição. Sem rede e sem banco.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { medir } from '../scripts/medir-vigia-chat.js';
import { ADAPTADORES, reconhecerLink } from '../src/vigia-chat/adaptadores.js';
import { classificar } from '../src/vigia-chat/classificar.js';
import { criarIa, textoParaIa } from '../src/vigia-chat/ia.js';
import { CONFIRA, extrairPrazo, horarioDoPortal } from '../src/vigia-chat/prazo.js';
import { hashMensagem, semDadosPessoais } from '../src/vigia-chat/texto.js';
import { LeituraLocal } from '../worker/adaptadores/PonteLocalAdapter.js';
import { COMPRA, LINK } from './apoio/banco-vigia.js';

const eu = { documentos: ['11222333000181'], nomes: ['ALFA MODELO COMERCIO LTDA'], numeros: ['12'] };
const nivel = (texto, extra = {}, autor = 'Pregoeiro') => classificar({ texto, autor }, { ...eu, ...extra }).nivel;
const base = horarioDoPortal('19/12/2026 14:00:00');
const prazo = (t, b = base) => extrairPrazo(t, { base: b });

test('conjunto rotulado: nenhuma URGENTE perdida e nenhum nível abaixo do esperado', () => {
  const r = medir();
  assert.ok(r.total >= 150);
  assert.deepEqual(r.baixadas.map((m) => m.texto), []);
  assert.ok(r.falsos.length <= 8, `alarmes falsos: ${r.falsos.length}`);
});

test('FIXO: as urgentes que já saíram com nível baixo continuam URGENTE', () => {
  for (const t of ['Reabertura do item 5: digitem novo valor.', 'Sessão suspensa, mas deixem a habilitação pronta para subir às 15h.', 'Reaberto o item 3 para ajuste de preços pelos interessados.', 'Pode dar um desconto nesse preço?']) assert.equal(nivel(t), 'URGENTE', t);
});

test('citar a nossa empresa é sempre URGENTE, de qualquer jeito e mesmo com a lista de ignorar', () => {
  for (const t of ['11.222.333/0001-81', 'alfa modelo', 'ALFA  MODELO COMÉRCIO LTDA.', 'fornecedor 12.', 'Fornecedor nº 12', 'Beta Ltda e Alfa Modelo', '11.222.333/0002-62']) assert.equal(nivel(t), 'URGENTE', t);
  assert.equal(nivel('Alfa Modelo, sobre o toner', { ignorar: ['alfa modelo', 'toner'] }), 'URGENTE');
  assert.equal(nivel('Alfa Modelo, boa tarde', {}, 'Fornecedor 7'), 'URGENTE');
});

test('convocação só para outro fornecedor não é URGENTE; para todos, é', () => {
  assert.notEqual(nivel('Convoco o fornecedor 7 para negociar.'), 'URGENTE');
  assert.notEqual(nivel('Gama Fictícia Eireli, envie a proposta.'), 'URGENTE');
  assert.equal(nivel('Gama Fictícia Eireli e demais licitantes, enviem a proposta.'), 'URGENTE');
  assert.equal(nivel('Convoco o fornecedor 7.', { numeros: [] }), 'URGENTE', 'sem saber o nosso número, pode ser a gente');
});

test('palavra do cliente sobe para ATENÇÃO; ignorar só cancela a palavra', () => {
  const extra = { palavras: ['cartucho'], ignorar: ['cartucho usado'] };
  assert.equal(nivel('cartucho em discussão', extra, 'Fornecedor 7'), 'ATENCAO');
  assert.equal(nivel('cartucho usado', extra, 'Fornecedor 7'), 'INFORMATIVO');
  assert.equal(nivel('envie o cartucho usado', extra), 'URGENTE');
});

test('prazo claro usa o horário do portal, em Brasília', () => {
  assert.equal(prazo('Envie no prazo de 2 (duas) horas.').texto, 'até 19/12/2026 às 16:00');
  assert.equal(prazo('Envie até as 16:30.').em.toISOString(), '2026-12-19T19:30:00.000Z');
  assert.equal(prazo('Envie até as 10h do dia 21/12/2026.').texto, 'até 21/12/2026 às 10:00');
});

test('prazo duvidoso nunca é inventado', () => {
  for (const t of ['Envie até as 10:00.', 'Envie até as 10:00 de amanhã.', 'Prazo de 2 dias úteis.', 'Envie em 1 hora ou até as 18:00.', 'Envie no prazo do edital.', 'Prazo de 2 horas a contar da reabertura.', 'Envie até 31/02/2026 às 10:00.']) {
    assert.deepEqual(prazo(t), { claro: false, em: null, texto: CONFIRA }, t);
  }
  assert.equal(prazo('Envie em até 2 horas.', null).texto, CONFIRA, 'sem horário do portal');
  assert.equal(horarioDoPortal('14:00'), null);
  assert.equal(prazo('Bom dia.'), null);
});

test('a IA só vê a mensagem sem nome nem CNPJ, só sobe o nível, e falha sem atrapalhar', async () => {
  const limpo = textoParaIa('Alfa Modelo Comércio Ltda (11.222.333/0001-81), fale com ana@exemplo.com', eu);
  assert.doesNotMatch(limpo, /alfa|11\.222|@/i);
  const duvida = { nivel: 'ATENCAO', motivos: [], duvida: true };
  const com = (perguntar) => criarIa({ perguntar, limiteMs: 30, log: {} })({ texto: 'x' }, duvida, eu);
  assert.equal((await com(async () => 'URGENTE')).nivel, 'URGENTE');
  assert.equal((await com(async () => 'INFORMATIVO')).nivel, 'ATENCAO', 'nunca baixa');
  assert.equal((await com(async () => { throw new Error('x'); })).nivel, 'ATENCAO');
  assert.equal((await com(() => new Promise(() => {}))).nivel, 'ATENCAO', 'demorou');
  let chamou = false;
  await criarIa({ perguntar: async () => { chamou = true; } })({ texto: 'x' }, { ...duvida, duvida: false }, eu);
  assert.equal(chamou, false, 'sem dúvida, a IA não é chamada');
});

test('dados pessoais são trocados; o CNPJ fica', () => {
  assert.equal(semDadosPessoais('Ana 123.456.789-09 ana@x.com (11) 98765-4321 CNPJ 11.222.333/0001-81'), 'Ana [CPF] [e-mail] [telefone] CNPJ 11.222.333/0001-81');
});

test('hash muda com lote, autor e horário, e não com espaço ou maiúscula', () => {
  const m = { portal: 'bll', ref: '1', lote: '1', autor: 'Pregoeiro', texto: 'Bom dia', horarioPortal: '19/12/2026 14:00:00' };
  assert.equal(hashMensagem(m), hashMensagem({ ...m, texto: ' BOM  dia ' }));
  for (const muda of [{ lote: '2' }, { autor: 'Sistema' }, { horarioPortal: '19/12/2026 14:00:01' }, { ref: '2' }]) assert.notEqual(hashMensagem(m), hashMensagem({ ...m, ...muda }));
});

test('link colado: reconhece o portal e recusa o resto', () => {
  assert.deepEqual([reconhecerLink(LINK).portal, reconhecerLink(LINK).ref], ['comprasnet', COMPRA]);
  assert.equal(reconhecerLink('https://bllcompras.com/Process/ProcessView?param1=abc%2Bd').ref, 'abc+d');
  for (const ruim of ['', 'abc', 'http://bllcompras.com/Process/ProcessView?param1=a', 'https://bllcompras.com.golpe.com/Process/ProcessView?param1=a', 'https://x:y@bllcompras.com/Process/ProcessView?param1=a', 'https://bllcompras.com/Home', 'javascript:alert(1)']) assert.equal(reconhecerLink(ruim).ok, false, ruim);
  assert.match(reconhecerLink('https://www.licitanet.com.br/x').motivo, /ainda não é vigiado/);
});

test('adaptadores: BLL fica PENDENTE; o robô antigo continua aceito', () => {
  assert.throws(() => ADAPTADORES.bll.analisar({}), (e) => e.codigo === 'pendente');
  assert.deepEqual(ADAPTADORES.comprasnet.analisar({ mensagens: [{ autor: 'portal', texto: 'janela' }, { autor: 'Pregoeiro', texto: 'Oi', hora: 'x' }] }), [{ autor: 'Pregoeiro', texto: 'Oi', horarioPortal: 'x', lote: null }]);
  assert.equal(LeituraLocal.shape.chatLido.parse(undefined), undefined);
});
