// 5c (pós-83/2026): PDF da proposta gerado direto (sem a janela de impressão do navegador).
//   POST /api/propostas/pdf  { html, nome }  ->  application/pdf      (flag PROPOSTA_PDF_DIRETO=1)
// O HTML vem da própria tela (folha da proposta). Segurança: Chromium SEM JavaScript e SEM rede
// (toda requisição é abortada, só data: passa), tamanho limitado, 1 PDF por vez.
import { bodyLimit } from 'hono/body-limit';
import * as z from 'zod/v4';

export const pdfDiretoLigado = (env = process.env) => env.PROPOSTA_PDF_DIRETO === '1';
const Pedido = z.object({ html: z.string().min(20).max(1_500_000), nome: z.string().trim().max(120).default('Proposta') });

let fila = Promise.resolve();
/** Gera o PDF (A4) do HTML, sem JS e sem rede. */
export async function pdfDeHtml(html, { carregar = () => import('playwright'), executablePath } = {}) {
  const vez = fila.then(async () => {
    const { chromium } = await carregar();
    const nav = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
    try {
      const ctx = await nav.newContext({ javaScriptEnabled: false });
      await ctx.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()));
      const pg = await ctx.newPage();
      await pg.setContent(html, { waitUntil: 'load', timeout: 20_000 });
      return await pg.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true, margin: { top: '12mm', bottom: '12mm', left: '12mm', right: '12mm' } });
    } finally { await nav.close().catch(() => {}); }
  });
  fila = vez.catch(() => {});
  return vez;
}

export function ligarPdfProposta(app, { gerar = pdfDeHtml, executavel } = {}) {
  app.post('/api/propostas/pdf', bodyLimit({ maxSize: 2 * 1024 * 1024, onError: (c) => c.json({ erro: 'Proposta grande demais para o PDF.' }, 413) }), async (c) => {
    if (!pdfDiretoLigado()) return c.json({ erro: 'PDF direto desligado.' }, 404);
    let p;
    try { p = Pedido.parse(await c.req.json()); } catch { return c.json({ erro: 'Pedido inválido.' }, 400); }
    try {
      const pdf = await gerar(p.html, { executablePath: executavel });
      const nome = p.nome.replace(/[^\w .-]/g, '_') || 'Proposta';
      return new Response(pdf, { headers: { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${nome}.pdf"`, 'cache-control': 'no-store' } });
    } catch (e) { return c.json({ erro: `Não consegui gerar o PDF: ${String(e.message).slice(0, 120)}` }, 500); }
  });
}
