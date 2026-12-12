import test from 'node:test';
import assert from 'node:assert/strict';
import { valorBll, preencherNoDocumento, preencherSemSalvar, conferirSalva, bllPropostaLigada } from '../worker/bll-proposta-pc.js';

// Página de proposta HIPOTÉTICA (simulada): linhas com inputs, botão Salvar que NÃO pode ser clicado.
function docFalso({ semModeloNoLote = null } = {}) {
  const mk = (lote) => {
    const campos = { valor: { value: '' }, marca: { value: '' }, modelo: { value: '' } };
    return { innerText: `${lote} 650 UN descrição`, querySelector: (s) => (s === 'V' ? campos.valor : s === 'M' ? campos.marca : s === 'D' && lote !== semModeloNoLote ? campos.modelo : null), campos };
  };
  const linhas = ['1', '2', '3', '4', '5'].map(mk);
  const salvar = { cliques: 0, click() { this.cliques++; } };
  return { linhas, salvar, querySelectorAll: () => linhas, querySelector: (s) => (s === '#me' ? { checked: true } : s === '#salvar' ? salvar : null) };
}
const sel = { linhaItem: 'tr', valor: 'V', marca: 'M', modelo: 'D', me: '#me', naoMe: '#nao' };
const itens = [{ lote: '1', valorTexto: '21,5200', marca: "Johnson's Baby", modelo: 'Shampoo Regular 200 ml' }, { lote: '3', valorTexto: '13,4900', marca: 'Natural Baby', modelo: 'Toalhinhas 100 un' }];

test('valorBll formata 4 casas', () => { assert.equal(valorBll(21.52), '21,5200'); assert.equal(valorBll(13.49), '13,4900'); assert.throws(() => valorBll(0)); });
test('flag padrão desligada', () => { assert.equal(bllPropostaLigada({}), false); assert.equal(bllPropostaLigada({ BLL_PROPOSTA: '1' }), true); });

test('preenche só os lotes pedidos e NUNCA clica Salvar', () => {
  const d = docFalso();
  const r = preencherNoDocumento(d, { itens, sel });
  assert.equal(d.salvar.cliques, 0);
  assert.equal(d.linhas[0].campos.valor.value, '21,5200');
  assert.equal(d.linhas[2].campos.marca.value, 'Natural Baby');
  assert.equal(d.linhas[1].campos.valor.value, '');
  assert.equal(r.me, true); assert.equal(r.manuais.length, 0); assert.equal(r.feitos.length, 6);
});

test('campo ou lote desconhecido → não preenche, devolve para a pessoa', () => {
  const d = docFalso({ semModeloNoLote: '3' });
  const r = preencherNoDocumento(d, { itens: [...itens, { lote: '9', valorTexto: '1,0000', marca: 'x', modelo: 'y' }], sel });
  assert.deepEqual(r.manuais.map((m) => `${m.lote}:${m.campo || 'lote'}`), ['3:modelo', '9:lote']);
});

test('preencherSemSalvar recusa sem BLL_PROPOSTA=1', async () => {
  await assert.rejects(preencherSemSalvar({ evaluate: () => assert.fail('não pode tocar a página') }, { itens, sel, env: {} }), /desligado/);
});

test('conferirSalva compara campo a campo', () => {
  const pedidos = [{ lote: '1', valor: 21.52, marca: 'A', modelo: 'B' }, { lote: '2', valor: 21.66, marca: 'C', modelo: 'D' }, { lote: '3', valor: 13.49, marca: 'E', modelo: 'F' }];
  const r = conferirSalva(pedidos, [{ numero: '1', valor: 21.52, marca: 'A', modelo: 'B' }, { numero: '2', valor: 21.6, marca: 'C', modelo: 'D' }]);
  assert.equal(r[0].ok, true); assert.equal(r[1].ok, false); assert.match(r[1].dif[0], /valor/); assert.equal(r[2].ok, false);
});

test('ensaio da proposta BLL na tela simulada (Chrome sem rede)', async (t) => {
  const { acharChrome } = await import('../worker/robo-local.js').catch(() => ({}));
  const { chromium } = await import('playwright-core');
  const exe = acharChrome?.();
  if (!exe) return t.skip('Chrome não encontrado');
  const { ensaioPropostaBll } = await import('../worker/ensaio-bll-proposta.js');
  const r = await ensaioPropostaBll({ chromium, executablePath: exe });
  assert.equal(r.passou, true, JSON.stringify(r.cenarios));
});
