// Gera worker/sala-simulada-comprasnet.js (DOM real da sala do Compras.gov.br SANITIZADO, embutido
// no exe para o ensaio V3). Entrada: captura local (fora do Git). Remove scripts, nome e CPF/CNPJ.
// Uso: node scripts/gerar-sala-simulada.js <captura.html>
import { readFileSync, writeFileSync } from 'node:fs';
const bruto = readFileSync(process.argv[2], 'utf8');
// Nome do usuário logado: vem no span "ellipsis-text" ao lado do CPF; é trocado em TODO o documento.
const nomes = [...new Set([...bruto.matchAll(/class="ellipsis-text[^"]*">\s*([^<]+?)\s*<\/span>/g)].map((m) => m[1].trim()).filter((n) => n.length > 3))];
const escapar = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
let html = bruto;
for (const n of nomes) {
  html = html.replace(new RegExp(escapar(n), 'gi'), 'FORNECEDOR TESTE');
  for (const parte of n.split(/\s+/).filter((x) => x.length > 2)) html = html.replace(new RegExp(`\\b${escapar(parte)}\\b`, 'g'), 'TESTE');
}
html = html
  .replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<noscript[\s\S]*?<\/noscript>/gi, '')
  .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '000.000.000-00')
  .replace(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, '00.000.000/0000-00')
  .replace(/(class="ellipsis-text[^"]*">)[^<]*(<\/span>)/g, '$1 FORNECEDOR TESTE $2')
  .replace(/_ngcontent-[a-z0-9-]+=""/g, '');
if (/\d{3}\.\d{3}\.\d{3}-\d{2}/.test(html.replace(/000\.000\.000-00/g, ''))) throw new Error('sobrou CPF');
for (const n of nomes) for (const parte of n.split(/\s+/).filter((x) => x.length > 2)) if (new RegExp(`\\b${escapar(parte)}\\b`, 'i').test(html)) throw new Error('sobrou parte do nome');
writeFileSync(new URL('../worker/sala-simulada-comprasnet.js', import.meta.url), `// GERADO por scripts/gerar-sala-simulada.js: DOM real (UNESP 54/2026, item 7) sanitizado, sem nome/CPF.\nexport const SALA_SIMULADA_HTML = ${JSON.stringify(html)};\n`);
console.log(`ok: ${html.length} caracteres`);
