// Capturas sanitizadas da sala (Etapa 0.5): nada de CPF, nome de campo, token ou cookie.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizarHtml, mascararTexto, nomeCaptura } from '../worker/captura-sala.js';
import { deveCapturar } from '../worker/robo-local.js';

test('captura: tira script, valores de campo, tokens e query string; mascara CPF/CNPJ/e-mail', () => {
  const sujo = `<div class="cp-itens-disputa" data-token="abc123" data-usuario-cpf="12345678909">
    <script>window.__SESSAO="segredo"</script><iframe src="x"></iframe>
    <input data-test="lance" value="15,90" onclick="enviar()">
    <a href="/disputa?compra=123&token=zzz">link</a>
    <span>Fornecedor 123.456.789-09 · 60.320.593/0001-03 · ana@x.com.br · (11) 98765-4321 · protocolo 202612090000123</span>
    <span data-test="valor-geral">R$ 15,95</span></div>`;
  const limpo = sanitizarHtml(sujo);
  for (const proibido of ['segredo', 'abc123', '12345678909', 'value=', 'onclick', 'token=zzz', '123.456.789-09', '60.320.593/0001-03', 'ana@x.com.br', '98765-4321', '202612090000123', '<script', '<iframe']) {
    assert.ok(!limpo.includes(proibido), `não pode conter ${proibido}`);
  }
  assert.ok(limpo.includes('R$ 15,95'), 'mantém os valores da disputa');
  assert.ok(limpo.includes('data-test="valor-geral"'), 'mantém os seletores');
  assert.ok(limpo.includes('href="/disputa"'));
  assert.equal(mascararTexto('CPF 12345678909'), 'CPF ***.***.***-**');
});

test('captura: nome do arquivo sem dados da pessoa; quando capturar', () => {
  assert.match(nomeCaptura(new Date(2026, 11, 9, 9, 25, 30).getTime(), 'aberta', '31'), /^20261209-092530-aberta-item31$/);
  assert.equal(deveCapturar(null, { fase: 'aberta' }, 0), true);
  const u = { em: 0, fase: 'aberta', incompleta: false };
  assert.equal(deveCapturar(u, { fase: 'aberta' }, 1_000), false);
  assert.equal(deveCapturar(u, { fase: 'prorrogacao' }, 1_000), true);
  assert.equal(deveCapturar(u, { fase: 'aberta', leituraIncompleta: true }, 1_000), true);
  assert.equal(deveCapturar(u, { fase: 'aberta' }, 60_000), true);
  assert.equal(deveCapturar(u, null, 60_000), false);
});
