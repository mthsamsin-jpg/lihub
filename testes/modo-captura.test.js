// Passo 6 (pós-83/2026): modo captura em SOMBRA — página inteira sanitizada 1x por fase + mapa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deveCapturarFase, sanitizarPagina, salvarCapturaFase, modoCapturaLigado } from '../worker/captura-sala.js';

test('desligado por padrão', () => { assert.equal(modoCapturaLigado({}), false); assert.equal(modoCapturaLigado({ MODO_CAPTURA: '1' }), true); });

test('1 captura por fase e 1 quando aparece "LANCE ÚNICO REGISTRADO"', () => {
  const vistas = new Set();
  assert.deepEqual(deveCapturarFase(vistas, 'aberta', ''), ['fase:aberta']);
  vistas.add('fase:aberta');
  assert.deepEqual(deveCapturarFase(vistas, 'aberta', ''), []);
  assert.deepEqual(deveCapturarFase(vistas, 'fechada', 'Etapa fechada ... LANCE ÚNICO REGISTRADO'), ['fase:fechada', 'lanceUnico']);
});

const PAGINA = `<html><body><header><span class="ellipsis-text flex-grow-1"> JOAO FICTICIO DA SILVA </span><span> | 123.456.789-09 </span>
  <span class="bg-tag" title="JOAO FICTICIO DA SILVA"></span></header>
  <div data-test="situacao-item"> Etapa fechada </div><div>Melhor valor da etapa aberta (unitário)</div><div data-test="apto">Apto: SIM</div>
  <p>Contato joao@exemplo.com · CNPJ 12.345.678/0001-90 · Silva</p><script>var t="segredo"</script></body></html>`;

test('página sanitizada: sem nome, partes do nome, CPF, CNPJ, e-mail nem script', () => {
  const h = sanitizarPagina(PAGINA, ['JOAO FICTICIO DA SILVA']);
  for (const proibido of [/JOAO/i, /FICTICIO/i, /\bSilva\b/i, /123\.456\.789-09/, /12\.345\.678\/0001-90/, /joao@/, /<script/i]) assert.doesNotMatch(h, proibido);
  assert.match(h, /FORNECEDOR TESTE/);
  assert.match(h, /Etapa fechada/);
});

test('salva HTML + mapa sanitizados na pasta local', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'cap-'));
  try {
    const lida = { html: PAGINA, nomes: ['JOAO FICTICIO DA SILVA'], mapa: { apto: [{ caminho: '[data-test=apto]', texto: 'Apto: SIM' }], documentoLogado: [{ caminho: 'header > span', texto: '| 123.456.789-09 JOAO FICTICIO DA SILVA' }] } };
    const base = salvarCapturaFase({ lida, chaves: ['fase:fechada'], pasta, item: '1', agora: Date.parse('2026-12-11T13:18:00Z') });
    const mapa = readFileSync(`${base}.mapa.json`, 'utf8');
    assert.match(mapa, /\[data-test=apto\]/);
    assert.doesNotMatch(mapa, /123\.456\.789-09|JOAO/);
    assert.doesNotMatch(readFileSync(`${base}.html`, 'utf8'), /JOAO|123\.456\.789-09/);
  } finally { rmSync(pasta, { recursive: true, force: true }); }
});
