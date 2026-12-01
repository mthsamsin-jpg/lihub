// Parte 4: filtros da busca (canônico, chips, remover, salvos) e onde o termo casou.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = {};
ctx.window = ctx;
vm.createContext(ctx);
for (const a of ['util.js', 'filtros.js']) vm.runInContext(readFileSync(new URL(`../site/js/dominio/${a}`, import.meta.url), 'utf8'), ctx);
const F = ctx.LH.dominio.filtros;
const json = (v) => JSON.parse(JSON.stringify(v));
const sp = (s) => s.replace(/\s/g, ' ');

const persistencia = () => {
  const m = new Map();
  return { obter: (k, p) => (m.has(k) ? JSON.parse(m.get(k)) : p), salvar: (k, v) => m.set(k, JSON.stringify(v)) };
};

test('formulário -> filtro canônico (sem vazios, centavos, listas ordenadas)', () => {
  const fb = F.filtroDoFormulario({ termo: '  papel   A4 ', orgao: '', uf: 'sp', municipio: 'Campinas', modalidade: '6', tipo: 'material', min: 1000.5, max: null, de: '2099-01-01', ate: 'lixo', plataformas: ['pcp', 'bll'] });
  assert.deepEqual(json(fb), { termo: 'papel A4', ufs: ['SP'], municipio: 'Campinas', modalidades: ['6'], tipo: 'material', portais: ['bll', 'pcp'], valorMinCentavos: 100050, aberturaDe: '2099-01-01' });
  assert.deepEqual(json(F.filtroDoFormulario({ termo: '', plataformas: [], tipo: 'x' })), {});
  assert.deepEqual(json(F.filtroDoFormulario({ min: 0, max: 0 })), {}); // campo vazio chega como 0
});

test('ida e volta: filtro salvo volta para o formulário', () => {
  const fb = F.filtroDoFormulario({ termo: 'copo', uf: 'RJ', min: '1.234,56', plataformas: ['bll'] });
  const form = F.formularioDoFiltro(fb);
  assert.equal(form.termo, 'copo');
  assert.equal(form.uf, 'RJ');
  assert.equal(form.min, 1234.56);
  assert.deepEqual([...form.plataformas], ['bll']);
  assert.ok(F.mesmoFiltro(F.filtroDoFormulario(form), fb));
});

test('mesmo filtro ignora caixa, acento e espaços do texto', () => {
  assert.ok(F.mesmoFiltro(F.filtroDoFormulario({ termo: 'Cadeira de Rodas' }), F.filtroDoFormulario({ termo: 'cadeira  de rodas ' })));
  assert.ok(F.mesmoFiltro(F.filtroDoFormulario({ termo: 'Papelão' }), F.filtroDoFormulario({ termo: 'papelao' })));
  assert.ok(!F.mesmoFiltro(F.filtroDoFormulario({ termo: 'copo' }), F.filtroDoFormulario({ termo: 'copo', uf: 'SP' })));
});

test('chips legíveis e remoção (UF leva a cidade; período sai inteiro)', () => {
  const fb = F.filtroDoFormulario({ termo: 'copo', uf: 'SP', municipio: 'Campinas', modalidade: '6', min: 100, max: 5000, de: '2099-01-01', ate: '2099-01-31', plataformas: ['bll', 'pcp', 'bnc'] });
  const chips = F.filtrosAtivos(fb, { modalidades: { 6: 'Pregão Eletrônico' } }).map((c) => [c.campo, sp(c.rotulo)]);
  assert.deepEqual(json(chips), [
    ['termo', '“copo”'], ['ufs', 'Campinas/SP'], ['modalidades', 'Pregão Eletrônico'], ['portais', '3 portais'],
    ['valorMinCentavos', 'A partir de R$ 100,00'], ['valorMaxCentavos', 'Até R$ 5.000,00'], ['abertura', 'Abertura 01/01/2099 a 31/01/2099'],
  ]);
  const semUf = F.removerFiltro(fb, 'ufs');
  assert.equal(semUf.ufs, undefined);
  assert.equal(semUf.municipio, undefined);
  const semData = F.removerFiltro(fb, 'abertura');
  assert.equal(semData.aberturaDe, undefined);
  assert.equal(semData.aberturaAte, undefined);
  assert.equal(fb.termo, 'copo'); // não altera o original
});

test('onde o termo casou: objeto, itens (texto ou camada do banco), órgão', () => {
  const casa = (t, grupos) => grupos.some((g) => g.every((w) => ctx.LH.dominio.util.normalizarTexto(t).includes(w)));
  const g = [['copo']];
  assert.equal(F.ondeCasou({ objeto: 'Aquisição de copos', orgao: 'X' }, g, casa), 'objeto');
  assert.equal(F.ondeCasou({ objeto: 'Material de copa', orgao: 'X', camada: 2 }, g, casa), 'itens');
  assert.equal(F.ondeCasou({ objeto: 'Material de copa', orgao: 'X', camada: 4 }, g, casa), null);
  assert.equal(F.ondeCasou({ objeto: 'Material', orgao: 'X' }, g, casa, 'Copo descartável 200 ml'), 'itens');
  assert.equal(F.ondeCasou({ objeto: 'Material', orgao: 'Copo Ltda' }, g, casa, 'nada'), 'orgao');
  assert.equal(F.ondeCasou({ objeto: 'Material' }, [], casa), null);
});

test('filtros salvos: salvar, listar em ordem, renomear, excluir e regras', () => {
  const s = F.criarFiltrosSalvos(persistencia(), { limite: 3 });
  const a = s.salvar('Papel SP', F.filtroDoFormulario({ termo: 'papel', uf: 'SP' }));
  s.salvar('Copos', F.filtroDoFormulario({ termo: 'copo' }));
  assert.deepEqual(s.listar().map((x) => x.nome), ['Copos', 'Papel SP']);
  assert.throws(() => s.salvar('  ', { termo: 'x' }), /nome/);
  assert.throws(() => s.salvar('papel sp', { termo: 'outro' }), /Já existe/);
  assert.throws(() => s.salvar('Outro', F.filtroDoFormulario({ termo: 'Papel', uf: 'sp' })), /já estão salvos como "Papel SP"/);
  s.salvar('Terceiro', { termo: 'z' });
  assert.throws(() => s.salvar('Quarto', { termo: 'w' }), /3 filtros/);
  assert.equal(s.renomear(a.id, 'Papel A4 SP').nome, 'Papel A4 SP');
  assert.throws(() => s.renomear(a.id, 'copos'), /Já existe/);
  assert.equal(s.excluir(a.id), true);
  assert.equal(s.excluir(a.id), false);
  assert.equal(s.listar().length, 2);
});
