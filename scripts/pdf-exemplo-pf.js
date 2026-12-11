// 5c: gera um PDF de EXEMPLO de proposta de pessoa física com dados FICTÍCIOS, pelo mesmo caminho do
// PDF direto (folha da tela -> HTML com CSS embutido -> Chromium sem JS e sem rede -> A4).
// Uso: node scripts/pdf-exemplo-pf.js <saida.pdf>
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';
import { pdfDeHtml } from '../src/api/pdf-proposta.js';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const saida = process.argv[2] || join(raiz, 'proposta-exemplo-pf.pdf');
const FICTICIA = {
  numero: 'PROP-2026-999', validade: 60, prazo: '15 dias', pagamento: 'conforme o edital', observacoes: '',
  licitacao: { orgao: 'Órgão Público Fictício', municipio: 'Cidade Exemplo', uf: 'RJ', modalidade: 'Pregão Eletrônico', numero: '999/2026', objeto: 'Aquisição de fragmentadora de papel (EXEMPLO)', abertura: '2026-12-20', hora: '10:00' },
  itens: [{ numero: 1, descricao: 'Fragmentadora de papel, corte em partículas (exemplo)', marca: 'Marca Exemplo', modelo: 'Modelo X 150', unidade: 'UN', quantidade: 1, unitario: 3100 }],
  extras: { pessoa_fisica: true, empresa: null, plataforma: 'comprasnet', declaracoes: [],
    fechamento: { cidade: 'Cidade Exemplo/RJ', representante: 'FULANO DE TAL (FICTÍCIO)', cpf: '00000000191', rg: '00.000.000-0', cargo: '', data: '2026-12-11' },
    banco: { origem: 'proposta', banco: 'Banco Exemplo', agencia: '0001', conta: '12345-6', tipoConta: 'Conta corrente' } },
};
const nav = await chromium.launch({ headless: true });
try {
  const ctx = await nav.newContext();
  await ctx.route('**/*', (r) => (r.request().url().startsWith('file:') || r.request().url().startsWith('data:') ? r.continue() : r.abort()));
  const pg = await ctx.newPage();
  await pg.goto(pathToFileURL(join(raiz, 'site', 'app.html')).href, { waitUntil: 'load' });
  await pg.waitForFunction(() => window.LH?.propostasDoc, null, { timeout: 15_000 });
  const corpo = await pg.evaluate((p) => `${window.LH.propostasDoc.estiloPagina(p)}${window.LH.propostasDoc.folhaProposta(p, { documento: true })}`, FICTICIA);
  const css = readdirSync(join(raiz, 'site', 'css')).filter((f) => f.endsWith('.css')).map((f) => readFileSync(join(raiz, 'site', 'css', f), 'utf8')).join('\n');
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><style>${css}</style></head><body class="imprimindo">${corpo}</body></html>`;
  writeFileSync(saida, await pdfDeHtml(html));
  if (process.argv.includes("--png")) { await pg.setContent(html); await pg.screenshot({ path: saida.replace(/\.pdf$/i, ".png"), fullPage: true }); }
  console.log(`PDF de exemplo (dados fictícios): ${saida}`);
} finally { await nav.close(); }
