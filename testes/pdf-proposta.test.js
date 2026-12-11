// 5c (pós-83/2026): PDF direto da proposta, atrás de PROPOSTA_PDF_DIRETO.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { ligarPdfProposta, pdfDiretoLigado } from '../src/api/pdf-proposta.js';

const app = () => { const a = new Hono(); ligarPdfProposta(a, { gerar: async (html) => Buffer.from(`%PDF-1.4 ${html.length}`) }); return a; };
const pedir = (a) => a.request('/api/propostas/pdf', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ html: '<html><body>Proposta exemplo</body></html>', nome: 'Proposta X/1' }) });

test('flag desligada por padrão: 404 (a tela usa a impressão de sempre)', async () => {
  assert.equal(pdfDiretoLigado({}), false);
  delete process.env.PROPOSTA_PDF_DIRETO;
  assert.equal((await pedir(app())).status, 404);
});

test('flag ligada: devolve application/pdf com nome seguro', async () => {
  process.env.PROPOSTA_PDF_DIRETO = '1';
  try {
    const r = await pedir(app());
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'application/pdf');
    assert.match(r.headers.get('content-disposition'), /filename="Proposta X_1\.pdf"/);
    assert.match(Buffer.from(await r.arrayBuffer()).toString(), /^%PDF/);
  } finally { delete process.env.PROPOSTA_PDF_DIRETO; }
});
