// Sala da BLL lida ao vivo em 02/12/2026 (Sertãozinho 0000123/2026). A fixture é um
// recorte da página real sem tokens de sessão ([gkz]... trocado por [gkz]TOKEN).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SELETORES, camposPendentes } from '../worker/adaptadores/seletores.js';
import { lerFase, lerReais } from '../worker/adaptadores/playwright.js';

const html = readFileSync(new URL('./fixtures/bll-sala-aguardando.html', import.meta.url), 'utf8');
const sala = SELETORES.bll.sala;
const celula = (id) => html.match(new RegExp(`<td id="${id}"[^>]*>([\\s\\S]*?)</td>`))?.[1].replace(/<[^>]+>/g, '').trim();

test('BLL sala: fixture não carrega token de sessão', () => {
  assert.doesNotMatch(html, /\[gkz\](?!TOKEN)[A-Za-z0-9_/=+-]{8}/);
});

test('BLL sala: os ids mapeados existem na página real', () => {
  for (const sel of [sala.loteNumero, sala.loteDescricao, sala.loteInicio, sala.fase, sala.melhorLance, sala.primeiroColocado]) {
    assert.ok(html.includes(`id="${sel.slice(1)}"`), sel);
  }
  assert.match(html, /<tr id="row1"/);
  assert.match(html, /id="tableUnique"/);
  assert.match(html, /id="spnPushAlert"[^>]*hidden/);
});

test('BLL sala: leitura do lote antes da disputa', () => {
  assert.equal(celula('BatchNumber'), '1');
  assert.equal(celula('CurrentStatusName'), 'AGUARDANDO DISPUTA');
  assert.equal(lerFase(celula('CurrentStatusName'), sala.fases), null);
  assert.equal(lerFase('EM DISPUTA', sala.fases), 'aberta');
  assert.equal(lerReais(celula('WinnerBidValue')), 0);
  assert.equal(celula('WinnerBidderId'), 'SEM VENCEDOR');
});

test('BLL: lance continua travado (campo e botão não vistos, validado false)', () => {
  assert.equal(SELETORES.bll.validado, false);
  assert.ok(camposPendentes(SELETORES.bll).includes('lance.campo'));
  assert.ok(camposPendentes(SELETORES.bll).includes('sala.linhaLance'));
});
