// Sala do Compras.gov.br lida ao vivo em 03/12/2026 (UNESP Pregão 54/2026, item 7, etapa aberta).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SELETORES, camposPendentes } from '../worker/adaptadores/seletores.js';
import { etapaDoPortal } from '../worker/fases.js';
import { criarAdaptador, situacaoDosPortais } from '../worker/adaptadores/index.js';
import {
  ComprasnetAdapter, idCompraComprasnet, identificacaoDaSala, lerItensComprasnet, salaDoItem,
} from '../worker/adaptadores/ComprasnetAdapter.js';

const cn = SELETORES.comprasnet;
const linhaReal = { titulo: '7 COPO DESCARTÁVEL', situacao: 'Etapa aberta', tempo: '09:51', melhorTexto: 'R$ 9,0000', nossoTexto: 'R$ 9,0700', temCampo: true };

test('Compras.gov.br: etapa leitura (acompanha) e lance travado', () => {
  assert.equal(etapaDoPortal(cn), 'leitura');
  assert.equal(cn.validado, false);
  assert.deepEqual(camposPendentes(cn, ['sala', 'lance']), []);
  assert.equal(situacaoDosPortais().comprasnet.adaptador, 'ComprasnetAdapter');
  assert.ok(criarAdaptador('comprasnet', { credencial: {} }) instanceof ComprasnetAdapter);
});

test('Compras.gov.br: id da compra (UASG + 05 + número + ano)', () => {
  assert.equal(idCompraComprasnet('10231405000542026'), '10231405000542026');
  assert.equal(idCompraComprasnet('UASG 102314 54/2026'), '10231405000542026');
  assert.equal(idCompraComprasnet('54/2026', { uasg: '102314' }), '10231405000542026');
  assert.equal(idCompraComprasnet('Pregão 910/2027 · UASG 926378'), '92637805009102027');
  assert.equal(idCompraComprasnet('54/2026'), null); // sem UASG não dá para montar
});

test('Compras.gov.br: identificação do topo da sala', () => {
  const topo = identificacaoDaSala('Pregão Eletrônico N° 54/2026 (Lei 14.133/2021)\nUASG 102314 - ESP-UNESP');
  assert.deepEqual(topo, { numero: '54/2026', uasg: '102314' });
});

test('Compras.gov.br: item lido da tela ao vivo', () => {
  const [i] = lerItensComprasnet([linhaReal]);
  assert.equal(i.item, '7');
  assert.equal(i.descricao, 'COPO DESCARTÁVEL');
  assert.equal(i.fase, 'aberta');
  assert.equal(i.restanteMs, 591_000);
  assert.equal(i.melhorLance, 9);
  assert.equal(i.nossoLance, 9.07);
  assert.equal(lerItensComprasnet([{ ...linhaReal, situacao: 'Etapa fechada' }])[0].fase, 'prorrogacao');
  assert.equal(lerItensComprasnet([{ ...linhaReal, situacao: 'Encerrado' }])[0].fase, 'encerrada');
});

test('Compras.gov.br: foto da sala (perdendo e ganhando)', () => {
  const perdendo = salaDoItem(lerItensComprasnet([linhaReal]), '7', 1000);
  assert.equal(perdendo.fimEm, 592_000);
  assert.deepEqual(perdendo.lances.map((l) => [l.valor, l.autor, l.nosso]), [[9, 'Concorrente', false], [9.07, 'nos', true]]);
  const ganhando = salaDoItem(lerItensComprasnet([{ ...linhaReal, nossoTexto: 'R$ 9,0000' }]), '7');
  assert.deepEqual(ganhando.lances.map((l) => [l.valor, l.autor]), [[9, 'nos']]);
  assert.equal(salaDoItem(lerItensComprasnet([linhaReal]), '3').item, null); // item pedido fora da sala
});

test('Compras.gov.br: lance bloqueado sem autorização (nada vai ao portal)', async () => {
  const a = new ComprasnetAdapter({ credencial: {} });
  await assert.rejects(a.placeBid(8.91), (e) => e.codigo === 'seletores_pendentes');
});
