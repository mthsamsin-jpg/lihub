// Parte 2: classificação das mensagens da disputa (crítico / geral / lido) e leitura.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ARQUIVOS = ['tipos.js', 'util.js', 'regrasClassificacao.js', 'historico.js', 'mensagens.js', 'mocks/disputas.mock.js'];
const ctx = {};
ctx.window = ctx;
vm.createContext(ctx);
for (const a of ARQUIVOS) vm.runInContext(readFileSync(new URL(`../site/js/dominio/${a}`, import.meta.url), 'utf8'), ctx);
const { mensagens: M } = ctx.LH.dominio;
const { identidade, eventos } = ctx.LH.mocks.disputas;

const ev = (texto, extra = {}) => ({ id: 'x', licitacaoId: 'L', dataHora: '2099-01-01T00:00:00Z', autor: 'Pregoeiro', texto, lido: false, origem: 'mock', ...extra });
const nivel = (texto, extra) => M.classificarEvento(ev(texto, extra), identidade);
const porCaso = (caso) => eventos.find((e) => e.caso === caso);

test('CNPJ com e sem máscara: crítico', () => {
  assert.equal(nivel('Empresa 11.222.333/0001-81, envie os anexos.'), 'critico');
  assert.equal(nivel('CNPJ 11222333000181 convocado.'), 'critico');
  const m = M.motivoClassificacao(ev('CNPJ 11.222.333/0001-81 convocado.'), identidade);
  assert.equal(m.regra, 'cnpj');
  assert.equal(m.trecho, '11.222.333/0001-81');
});

test('razão social com acento e caixa diferentes: crítico, trecho original destacado', () => {
  const texto = 'COMERCIO EXEMPLO FICTÍCIO LTDA, envie os anexos.';
  const m = M.motivoClassificacao(ev(texto), identidade);
  assert.equal(m.nivel, 'critico');
  assert.equal(m.regra, 'razao_social');
  assert.equal(m.trecho, 'COMERCIO EXEMPLO FICTÍCIO LTDA');
  assert.equal(nivel('Exemplo Distribuidora, diligência aberta.'), 'critico');
  // Palavra inteira: "Exemplo Distribuidoras" não é a empresa.
  assert.equal(nivel('Exemplo Distribuidoras reunidas.'), 'geral');
});

test('apelido: fornecedor 06 = fornecedor 6; 16, 60 e 600 não', () => {
  assert.equal(nivel('Fornecedor 06, envie a proposta.'), 'critico');
  assert.equal(nivel('Fornecedor 6, confirma?'), 'critico');
  assert.equal(nivel('Licitante 06, prazo de 2 horas.'), 'critico');
  assert.equal(nivel('EMPRESA 6 convocada.'), 'critico');
  assert.equal(nivel('Fornecedor 16, envie a proposta.'), 'geral');
  assert.equal(nivel('Fornecedor 60, envie a proposta.'), 'geral');
  assert.equal(nivel('Fornecedor 600, aguarde.'), 'geral');
  assert.equal(nivel('Fornecedor 61 deu lance.'), 'geral');
});

test('genérica, CNPJ de outra empresa e ação sem menção: geral', () => {
  assert.equal(nivel('Senhores fornecedores, bom dia.'), 'geral');
  assert.equal(nivel('A empresa de CNPJ 99.888.777/0001-66 foi inabilitada.'), 'geral');
  const m = M.motivoClassificacao(ev('Todos os licitantes: prazo de 30 minutos para intenção de recurso.'), identidade);
  assert.equal(m.nivel, 'geral');
  assert.ok(m.prazo);
  assert.ok(m.acoes.includes('recurso'));
});

test('evento lido é sempre neutro, mesmo citando a empresa', () => {
  assert.equal(nivel('Fornecedor 06, envie a proposta.', { lido: true }), 'lido');
  assert.equal(nivel('CNPJ 11222333000181', { lido: true }), 'lido');
});

test('gabarito dos mocks', () => {
  const esperado = {
    generica: 'geral', mudanca_fase: 'geral', lance_outro_16: 'geral', lance_outro_60: 'geral',
    apelido_com_zero_e_prazo: 'critico', apelido_sem_zero: 'critico', apelido_outro_16: 'geral', apelido_outro_600: 'geral',
    generica_com_horario: 'geral', cnpj_com_mascara: 'critico', cnpj_sem_mascara: 'critico', cnpj_de_outra_empresa: 'geral',
    acao_sem_mencao: 'geral', razao_social_caixa_acento: 'critico', nome_fantasia: 'critico', lance_proprio: 'geral',
    apelido_licitante: 'critico', apelido_ja_lido: 'lido',
  };
  for (const e of eventos) assert.equal(M.classificarEvento(e, identidade), esperado[e.caso], `${e.id} ${e.caso}`);
});

test('sem identidade cadastrada: nada é crítico', () => {
  assert.equal(M.classificarEvento(porCaso('cnpj_com_mascara'), {}), 'geral');
  assert.equal(M.classificarEvento(porCaso('apelido_sem_zero'), { apelidosDisputa: [] }), 'geral');
});

test('contadores e nível mais alto por licitação', () => {
  const a = M.contadores(eventos, identidade, 'mock-a');
  assert.equal(JSON.stringify(a), JSON.stringify({ criticos: 2, gerais: 7, naoLidos: 9 }));
  assert.equal(M.nivelMaisAlto(a), 'critico');
  assert.equal(M.nivelMaisAlto({ criticos: 0, gerais: 0, naoLidos: 0 }), 'lido');
});

test('ordenação: críticos, gerais e lidos; mais recente primeiro dentro do grupo', () => {
  const o = M.ordenarPorPrioridade(eventos.filter((e) => e.licitacaoId === 'mock-c'), identidade).map((e) => e.id);
  assert.deepEqual([...o], ['e19', 'e16', 'e18', 'e17', 'e20']);
});

test('destacarHtml escapa HTML e marca só o trecho', () => {
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const texto = '<b>Fornecedor 6</b>, envie';
  const m = M.motivoClassificacao(ev(texto), identidade);
  const html = M.destacarHtml(texto, m, esc);
  assert.ok(html.includes('<mark class="marca-termo">Fornecedor 6</mark>'));
  assert.ok(!html.includes('<b>'));
  assert.equal(M.destacarHtml('a<b', null, esc), 'a&#60;b');
});

test('leitura: marcar um, marcar todos, persiste e registra no histórico', () => {
  const mapa = new Map();
  const persist = { obter: (k, p) => (mapa.has(k) ? JSON.parse(mapa.get(k)) : p), salvar: (k, v) => mapa.set(k, JSON.stringify(v)) };
  const registros = [];
  const original = ctx.LH.dominio.historico.registrar;
  ctx.LH.dominio.historico.registrar = (r) => registros.push(r);
  try {
    const leitura = M.criarLeitura(persist);
    const e6 = porCaso('apelido_com_zero_e_prazo');
    assert.equal(leitura.marcarComoLido(e6), true);
    assert.equal(leitura.marcarComoLido(e6), false); // já estava
    assert.equal(M.classificarEvento(leitura.aplicar(e6), identidade), 'lido');
    // Recarregar a página: novo estado lê o que foi salvo.
    const depois = M.criarLeitura(persist);
    assert.equal(depois.estaLido(e6), true);
    const n = depois.marcarTodosComoLidos('mock-a', eventos);
    assert.equal(n, 8);
    const aplicados = eventos.map((e) => depois.aplicar(e));
    assert.equal(JSON.stringify(M.contadores(aplicados, identidade, 'mock-a')), JSON.stringify({ criticos: 0, gerais: 0, naoLidos: 0 }));
    assert.deepEqual(registros.map((r) => r.acao), ['mensagem_lida', 'mensagens_todas_lidas']);
  } finally {
    ctx.LH.dominio.historico.registrar = original;
  }
});
