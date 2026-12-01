// Fase 2 · Parte 7: biblioteca de catálogos (nome, sugestão por item e dossiê).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = {};
ctx.window = ctx;
vm.createContext(ctx);
for (const a of ['util.js', 'catalogos.js']) vm.runInContext(readFileSync(new URL(`../site/js/dominio/${a}`, import.meta.url), 'utf8'), ctx);
const C = ctx.LH.dominio.catalogos;
const json = (v) => JSON.parse(JSON.stringify(v));

const cats = [
  { id: 'c1', nome: 'Chamex · Papel A4 75 g resma', arquivo: 'chamex.pdf' },
  { id: 'c2', nome: 'BIC · Caneta esferográfica azul', arquivo: 'bic.png' },
  { id: 'c3', nome: 'Report · Papel sulfite A4', arquivo: 'report.jpg' },
  { id: 'c4', nome: 'Tramontina · Panela de pressão', arquivo: 'panela.pdf' },
];

test('nome: monta e lê "Marca · Produto", sem deixar o separador quebrar', () => {
  assert.equal(C.nomeCatalogo({ marca: ' Chamex ', produto: 'Papel  A4' }), 'Chamex · Papel A4');
  assert.equal(C.nomeCatalogo({ marca: 'A · B', produto: 'X' }), 'A B · X');
  assert.deepEqual(json(C.lerNomeCatalogo('Chamex · Papel A4 · 75 g')), { marca: 'Chamex', produto: 'Papel A4 · 75 g' });
  assert.deepEqual(json(C.lerNomeCatalogo('Só produto')), { marca: '', produto: 'Só produto' });
  assert.throws(() => C.nomeCatalogo({ marca: '', produto: ' ' }), /marca ou o produto/);
});

test('sugestão: marca igual vence; sem marca, as palavras do produto decidem', () => {
  assert.equal(C.sugerirCatalogo({ descricao: 'Papel A4 75g, resma 500 folhas', marca: 'Chamex' }, cats).sugerido.id, 'c1');
  assert.equal(C.sugerirCatalogo({ descricao: 'Papel sulfite A4', marca: 'Report' }, cats).sugerido.id, 'c3');
  assert.equal(C.sugerirCatalogo({ descricao: 'Caneta esferográfica azul, caixa 50', marca: '' }, cats).sugerido.id, 'c2');
  // Caixa e acento não importam
  assert.equal(C.sugerirCatalogo({ descricao: 'CANETA ESFEROGRAFICA', marca: 'bic' }, cats).sugerido.id, 'c2');
});

test('sugestão: nada parecido = nenhuma sugestão (não inventa)', () => {
  const r = C.sugerirCatalogo({ descricao: 'Cadeira de rodas', marca: 'Jaguaribe' }, cats);
  assert.equal(r.sugerido, null);
  assert.equal(r.alternativas.length, 0);
  assert.equal(C.sugerirCatalogo({ descricao: 'x' }, []).sugerido, null);
});

test('alternativas em ordem de nota (máx. 5)', () => {
  const r = C.sugerirCatalogo({ descricao: 'Papel A4', marca: '' }, cats);
  assert.deepEqual(json(r.alternativas.map((c) => c.id)).sort(), ['c1', 'c3']);
  assert.equal(r.alternativas[0].id, r.sugerido.id);
});

test('dossiê: sugestão automática, escolha manual e "nenhum"; catálogos sem repetir', () => {
  const itens = [
    { numero: 1, descricao: 'Papel A4 75 g', marca: 'Chamex' },
    { numero: 2, descricao: 'Caneta esferográfica azul', marca: 'BIC' },
    { numero: 3, descricao: 'Cadeira de rodas', marca: '' },
    { numero: 4, descricao: 'Papel A4 75 g (outra entrega)', marca: 'Chamex' },
    { numero: 5, descricao: '', marca: '' },
  ];
  const d = C.montarDossie(itens, cats, { 2: '' });
  assert.deepEqual(json(d.linhas.map((l) => [l.item.numero, l.catalogo?.id ?? null])), [[1, 'c1'], [2, null], [3, null], [4, 'c1']]);
  assert.deepEqual(json(d.usados.map((c) => c.id)), ['c1']);
  assert.deepEqual(json(d.semCatalogo.map((i) => i.numero)), [2, 3]);
  const d2 = C.montarDossie(itens, cats, { 3: 'c4' });
  assert.equal(d2.linhas.find((l) => l.item.numero === 3).catalogo.id, 'c4');
});

test('imagem vai dentro da página; PDF vai à parte', () => {
  assert.equal(C.ehImagem(cats[1]), true);
  assert.equal(C.ehImagem(cats[2]), true);
  assert.equal(C.ehImagem(cats[0]), false);
});
