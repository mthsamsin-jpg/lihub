// Fase 2 · Parte 9: envio da proposta ao portal (preparar, simular e conferir).
// Nenhum portal é acessado: o "portal" é o simulador.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepararEnvio, conferirCadastro, simularPortal, regrasDo, REGRAS_PORTAL } from '../site/js/dominio/envio-portal.js';
import { SimuladorAdapter } from '../worker/adaptadores/SimuladorAdapter.js';

const proposta = {
  numero: 'PROP-2099-001',
  itens: [
    { numero: '1', descricao: 'Papel A4 75 g', marca: 'Chamex', modelo: 'Office', unidade: 'RESMA', quantidade: 200, unitario: 25.9 },
    { numero: '2', descricao: 'Caneta azul', marca: 'BIC', unidade: 'CX', quantidade: 40, unitario: '28,90' },
    { numero: '3', descricao: '', marca: '', quantidade: 1, unitario: 0 },
  ],
};

test('prepara: valores em unidades exatas, texto no formato do portal', () => {
  const p = prepararEnvio(proposta, regrasDo('bll'));
  assert.equal(p.bloqueios.length, 0);
  assert.deepEqual(p.itens.map((i) => [i.numero, i.valorUnidades, i.valorTexto]), [['1', 2590, '25,90'], ['2', 2890, '28,90']]);
  assert.deepEqual(p.avisos, []); // regras da BLL conferidas em 03/12/2026 (CASAS DECIMAIS: 2)
});

test('prepara: bloqueia em vez de arredondar ou cortar', () => {
  const p = prepararEnvio({ itens: [
    { numero: '1', descricao: 'A', marca: 'X', quantidade: 1, unitario: 10.125 },
    { numero: '2', descricao: 'B', marca: '', quantidade: 1, unitario: 5 },
    { numero: '3', descricao: 'C', marca: 'M'.repeat(201), quantidade: 0, unitario: '' },
    { numero: '1', descricao: 'D', marca: 'X', quantidade: 1, unitario: 1 },
  ] });
  const motivos = p.bloqueios.map((b) => `${b.numero}:${b.campo}`);
  assert.deepEqual(motivos, ['1:valor', '2:marca', '3:valor', '3:marca', '3:quantidade', '1:numero']);
  assert.match(p.bloqueios[0].texto, /não arredonda sozinho/);
  assert.equal(prepararEnvio({ itens: [] }).bloqueios[0].campo, 'itens');
  assert.equal(regrasDo('desconhecido'), REGRAS_PORTAL.padrao);
});

test('conferência: portal fiel = tudo ok', () => {
  const p = prepararEnvio(proposta);
  const c = conferirCadastro(p.itens, simularPortal(p.itens));
  assert.equal(c.ok, true);
  assert.ok(c.itens.every((i) => i.campos.every((x) => x.ok)));
});

test('conferência: pega arredondamento, corte de marca, item recusado e campo sumido', () => {
  const p = prepararEnvio(proposta);
  const lidos = simularPortal(p.itens, { casasDecimais: 0, cortarMarca: 3, recusar: ['2'], semModelo: true });
  const c = conferirCadastro(p.itens, lidos);
  assert.equal(c.ok, false);
  const i1 = c.itens.find((i) => i.numero === '1').campos;
  assert.equal(i1.find((x) => x.campo === 'valor').ok, false); // 25,90 virou 26,00
  assert.match(i1.find((x) => x.campo === 'marca').texto, /cortou o texto em 3/);
  assert.match(i1.find((x) => x.campo === 'modelo').texto, /não mostra/);
  assert.match(c.itens.find((i) => i.numero === '2').campos[0].texto, /não aparece no portal/);
});

test('conferência: valor do portal com casas a mais e item sobrando', () => {
  const p = prepararEnvio({ itens: [{ numero: '1', descricao: 'A', marca: 'X', quantidade: 1, unitario: 10 }] });
  assert.equal(conferirCadastro(p.itens, [{ numero: '1', valor: '10,001', marca: 'X', descricao: 'A' }]).ok, false);
  assert.equal(conferirCadastro(p.itens, [{ numero: '1', valor: 'R$ 10,00', marca: 'x', descricao: 'a' }]).ok, true);
  const c = conferirCadastro(p.itens, [{ numero: '1', valor: 10, marca: 'X', descricao: 'A' }, { numero: '9', valor: 1 }]);
  assert.deepEqual(c.sobrando, ['9']);
  assert.equal(c.ok, false);
});

test('adaptador simulador: login, cadastro e leitura sem acessar nada', async () => {
  const a = new SimuladorAdapter({ defeitos: { cortarMarca: 2 } });
  await a.abrir();
  await a.login();
  const p = prepararEnvio(proposta);
  const r = await a.cadastrarProposta({ itens: p.itens, regras: p.regras });
  assert.equal(r.gravados, 2);
  const lidos = await a.lerPropostaCadastrada();
  assert.equal(lidos[0].marca, 'Ch');
  await assert.rejects(a.placeBid(10), /simulador não envia lances/i);
  await a.close();
});

// --- Rota da API (Hono com um "banco" falso; nenhum portal é acessado) ---
import { Hono } from 'hono';
import { ligarEnvioProposta, motivosBloqueioReal } from '../src/api/proposta-envio.js';

function appFalso({ propostas = {}, membros = [], ambiente = {}, credencial = null, robo = null, empresas = {} } = {}) {
  const inseridos = [];
  const admin = {
    from(tabela) {
      const filtros = {};
      const q = {
        select() { return q; },
        eq(campo, valor) { filtros[campo] = valor; return q; },
        async maybeSingle() {
          if (tabela === 'propostas') return { data: propostas[filtros.id] || null, error: null };
          if (tabela === 'portal_credentials') return { data: credencial, error: null };
          if (tabela === 'empresas') return { data: empresas[filtros.id] || null, error: null };
          if (tabela === 'membros') return { data: membros.find((m) => m.organizacao_id === filtros.organizacao_id && m.user_id === filtros.user_id) || null, error: null };
          return { data: null, error: null };
        },
        async insert(linha) { inseridos.push({ tabela, linha }); return { error: null }; },
      };
      return q;
    },
  };
  const app = new Hono();
  app.use('/api/*', async (c, next) => { c.set('usuario', { id: 'u1' }); await next(); });
  const cofre = { decifrar: () => ({ tipo: 'senha', login: 'a@b.c', senha: '1234' }) }; // FALSO
  ligarEnvioProposta(app, { admin, ambiente, ...(robo ? { cofre, fabricaAdaptador: () => robo } : {}) });
  const pedir = (id, corpo) => app.request(`/api/propostas/${id}/enviar`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
  const conferir = (id, corpo = {}) => app.request(`/api/propostas/${id}/conferir-portal`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
  return { app, pedir, conferir, inseridos };
}
const ID = '11111111-1111-1111-1111-111111111111';
const PROP = { id: ID, numero: 'PROP-2099-001', organizacao_id: 'org1', itens: proposta.itens };

test('API: simulação envia, confere e registra no histórico', async () => {
  const { pedir, inseridos } = appFalso({ propostas: { [ID]: PROP }, membros: [{ organizacao_id: 'org1', user_id: 'u1' }] });
  const r = await pedir(ID, { portal: 'bll', modo: 'simulacao', defeitos: { cortarMarca: 3 } });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.modo, 'simulacao');
  assert.equal(j.conferencia.ok, false); // marca cortada foi detectada
  assert.equal(inseridos[0].linha.acao, 'proposta_enviada_simulacao');
});

test('API: proposta de outra organização não aparece', async () => {
  const { pedir } = appFalso({ propostas: { [ID]: PROP }, membros: [{ organizacao_id: 'outra', user_id: 'u1' }] });
  assert.equal((await pedir(ID, { portal: 'bll' })).status, 404);
});

test('API: pendências bloqueiam (422) antes de qualquer envio', async () => {
  const { pedir } = appFalso({ propostas: { [ID]: { ...PROP, itens: [{ numero: '1', descricao: 'A', marca: '', quantidade: 1, unitario: 1 }] } }, membros: [{ organizacao_id: 'org1', user_id: 'u1' }] });
  const r = await pedir(ID, { portal: 'bll', modo: 'simulacao' });
  assert.equal(r.status, 422);
  assert.equal((await r.json()).bloqueios[0].campo, 'marca');
});

// Robô FALSO da BLL: grava o que recebeu e devolve na leitura (nenhum portal é acessado).
function roboFalso({ falhar = null, me = true, confirmacao = 'bll', gravado = 'igual', anterior = [] } = {}) {
  const r = { chamadas: [], fechado: false, meGravado: null,
    async abrir() { r.chamadas.push('abrir'); }, async login() { r.chamadas.push('login'); },
    async cadastrarProposta(d) { r.chamadas.push('cadastrar'); r.dados = d; if (falhar) throw Object.assign(new Error(falhar), { codigo: 'proposta' }); return { confirmacao, resposta: confirmacao === 'bll' ? 'salva' : 'sumiu', gravados: d.itens.length, cabecalho: 'PROMOTOR: TESTE', anterior }; },
    async lerPropostaCadastrada() { r.chamadas.push('reler'); r.meGravado = me; return gravado === 'nada' ? [] : r.dados.itens.map((i) => ({ numero: i.lote ?? i.numero, valor: i.valorUnidades / 100, marca: i.marca, modelo: i.modelo })); },
    async capturar() { return 'FOTO'; },
    async close() { r.fechado = true; } };
  return r;
}
const REAL = { portal: 'bll', modo: 'real', confirmacao: 'PROP-2099-001', link_processo: 'https://bllcompras.com/Process/ProcessView?param1=x', me: true, declaracao: true };
const BASE = { propostas: { [ID]: PROP }, membros: [{ organizacao_id: 'org1', user_id: 'u1' }], ambiente: { PROPOSTA_ENVIO_REAL: 'permitir' } };

test('API real: bloqueia sem confirmação, link, declaração ME ou servidor liberado (nada vai ao portal)', async () => {
  const robo = roboFalso();
  const { pedir, inseridos } = appFalso({ ...BASE, robo, credencial: { id: 'c', segredo_cifrado: 'x', situacao: 'credencial_ok' } });
  for (const faltando of ['confirmacao', 'link_processo', 'me', 'declaracao']) {
    const corpo = { ...REAL }; delete corpo[faltando];
    const r = await pedir(ID, corpo);
    assert.equal(r.status, 403, faltando);
  }
  assert.equal((await pedir(ID, { ...REAL, confirmacao: 'errado' })).status, 403);
  assert.deepEqual(robo.chamadas, []);
  assert.equal(inseridos[0].linha.acao, 'proposta_envio_real_bloqueado');
  assert.ok(motivosBloqueioReal('bll', { ambiente: {} }).some((m) => /PROPOSTA_ENVIO_REAL/.test(m)));
  assert.deepEqual(motivosBloqueioReal('bll', { ambiente: { PROPOSTA_ENVIO_REAL: 'permitir' } }), []);
});

test('API real: exige login testado no cofre', async () => {
  const robo = roboFalso();
  const semCred = appFalso({ ...BASE, robo });
  assert.equal((await semCred.pedir(ID, REAL)).status, 409);
  const naoTestada = appFalso({ ...BASE, robo, credencial: { id: 'c', segredo_cifrado: 'x', situacao: 'nao_testada' } });
  assert.equal((await naoTestada.pedir(ID, REAL)).status, 409);
  assert.deepEqual(robo.chamadas, []);
});

test('API real: envia pela BLL, relê e confere campo a campo', async () => {
  const robo = roboFalso();
  const { pedir, inseridos } = appFalso({ ...BASE, robo, credencial: { id: 'c', segredo_cifrado: 'x', situacao: 'credencial_ok' } });
  const r = await pedir(ID, REAL);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.modo, 'real');
  assert.equal(j.conferencia.ok, true);
  assert.equal(j.meOk, true);
  assert.deepEqual(robo.chamadas, ['abrir', 'login', 'cadastrar', 'reler']);
  assert.equal(robo.dados.me, true);
  assert.equal(robo.dados.linkProcesso, REAL.link_processo);
  assert.equal(robo.fechado, true);
  assert.deepEqual(inseridos.map((i) => i.linha.acao), ['proposta_envio_real_inicio', 'proposta_enviada_real']);
});

test('API real: falha do portal vira 422 e fecha o navegador', async () => {
  const robo = roboFalso({ falhar: 'Lote(s) 9 não existem neste processo da BLL. Nada foi salvo.' });
  const { pedir, inseridos } = appFalso({ ...BASE, robo, credencial: { id: 'c', segredo_cifrado: 'x', situacao: 'credencial_ok' } });
  const r = await pedir(ID, REAL);
  assert.equal(r.status, 422);
  assert.match((await r.json()).erro, /Nada foi salvo/);
  assert.equal(robo.fechado, true);
  assert.equal(inseridos.at(-1).linha.acao, 'proposta_envio_real_falhou');
});

test('API: pedido inválido e portal fora da lista', async () => {
  const { pedir } = appFalso();
  assert.equal((await pedir(ID, { portal: 'comprasnet' })).status, 400);
  assert.equal((await pedir('abc', { portal: 'bll' })).status, 400);
});

test('prepara: nº do lote na BLL separado do nº do item, com validação', () => {
  const ok = prepararEnvio({ itens: [{ numero: '1', lote: '2', descricao: 'Saco', marca: 'M', quantidade: 1, unitario: 1.2 }] }, regrasDo('bll'));
  assert.equal(ok.itens[0].lote, '2');
  const sem = prepararEnvio({ itens: [{ numero: '7', descricao: 'Saco', marca: 'M', quantidade: 1, unitario: 1.2 }] }, regrasDo('bll'));
  assert.equal(sem.itens[0].lote, '7'); // sem lote: vale o nº do item
  const ruim = prepararEnvio({ itens: [
    { numero: '1', lote: 'A2', descricao: 'X', marca: 'M', quantidade: 1, unitario: 1 },
    { numero: '2', lote: '3', descricao: 'Y', marca: 'M', quantidade: 1, unitario: 1 },
    { numero: '3', lote: '3', descricao: 'Z', marca: 'M', quantidade: 1, unitario: 1 },
  ] }, regrasDo('bll'));
  assert.deepEqual(ruim.bloqueios.map((b) => `${b.numero}:${b.campo}`), ['1:lote', '3:lote']);
});

test('Salvar na BLL: o link vem da proposta; ME/EPP e a declaração vêm SÓ da tela (o porte do cadastro não marca nada)', async () => {
  const robo = roboFalso();
  const prop = { ...PROP, empresa_id: 'e1', extras: { linkProcesso: 'https://bllcompras.com/Process/ProcessView?param1=y' } };
  const { pedir } = appFalso({ ...BASE, propostas: { [ID]: prop }, empresas: { e1: { porte: 'ME' } }, robo, credencial: { id: 'c', segredo_cifrado: 'x', situacao: 'credencial_ok' } });
  const semEscolha = await pedir(ID, { portal: 'bll', modo: 'real', confirmacao: 'PROP-2099-001', declaracao: true });
  assert.equal(semEscolha.status, 403);
  assert.match((await semEscolha.json()).motivos.join(' '), /ME\/EPP/);
  const semDeclaracao = await pedir(ID, { portal: 'bll', modo: 'real', confirmacao: 'PROP-2099-001', me: false });
  assert.equal(semDeclaracao.status, 403);
  assert.match((await semDeclaracao.json()).motivos.join(' '), /declaração de habilitação/);
  assert.equal((await pedir(ID, { portal: 'bll', modo: 'real', confirmacao: 'PROP-2099-001', me: false, declaracao: false })).status, 403);
  assert.deepEqual(robo.chamadas, []);
  const r = await pedir(ID, { portal: 'bll', modo: 'real', confirmacao: 'PROP-2099-001', me: false, declaracao: true });
  assert.equal(r.status, 200);
  assert.equal(robo.dados.linkProcesso, prop.extras.linkProcesso);
  assert.equal(robo.dados.me, false); // a escolha da pessoa vence o porte do cadastro
});

test('API real: erro diz a etapa, se foi depois do Salvar, e traz detalhes e foto', async () => {
  const robo = roboFalso({ falhar: 'A BLL não respondeu ao Salvar em 20 s.' });
  const cad = robo.cadastrarProposta;
  robo.cadastrarProposta = async (d) => { try { return await cad(d); } catch (e) { Object.assign(e, { etapa: 'confirmar', depoisDoSalvar: true, captura: 'BASE64', detalhes: 'pilha' }); throw e; } };
  const { pedir } = appFalso({ ...BASE, robo, credencial: { id: 'c', segredo_cifrado: 'x', situacao: 'credencial_ok' } });
  const j = await (await pedir(ID, REAL)).json();
  assert.match(j.erro, /Parou na etapa "confirmar o salvamento"/);
  assert.equal(j.depoisDoSalvar, true);
  assert.equal(j.captura, 'BASE64');
  assert.equal(j.detalhes, 'pilha');
});

test('API pré-checagem: entra, lê o processo e os lotes, sem salvar nada', async () => {
  const robo = roboFalso();
  robo.conferirAntesDeEnviar = async ({ itens }) => ({ processo: 'PROMOTOR: TESTE', meGravado: true, lotes: itens.map((i) => ({ lote: i.lote, existe: true, existente: { valor: 1.2, marca: 'M', modelo: 'X' } })), faltando: [] });
  const prop = { ...PROP, extras: { linkProcesso: 'https://bllcompras.com/Process/ProcessView?param1=y' } };
  const { conferir } = appFalso({ ...BASE, propostas: { [ID]: prop }, robo, credencial: { id: 'c', segredo_cifrado: 'x', situacao: 'credencial_ok' } });
  const r = await conferir(ID);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.ok, true);
  assert.equal(j.lotes[0].existente.valor, 1.2);
  assert.ok(!robo.chamadas.includes('cadastrar'));
  assert.equal(robo.fechado, true);
});

test('API real: "Carregando" sem resposta final, mas a releitura bate = "Salvou (confirmado pela releitura)"', async () => {
  const robo = roboFalso({ confirmacao: 'releitura' });
  const { pedir } = appFalso({ ...BASE, robo, credencial: { id: 'c', segredo_cifrado: 'x', situacao: 'credencial_ok' } });
  const res = await pedir(ID, REAL); const r = { status: res.status, corpo: await res.json() };
  assert.equal(r.status, 200);
  assert.equal(r.corpo.situacao, 'salva_pela_releitura');
  assert.match(r.corpo.titulo, /confirmado pela releitura/);
  assert.equal(robo.chamadas.filter((c) => c === 'cadastrar').length, 1);
});

test('API real: "Proposta Salva" + releitura = "Proposta salva na BLL (conferida)" e diz se substituiu', async () => {
  const robo = roboFalso({ anterior: [{ lote: '1', valor: 9.99, marca: 'X', modelo: 'Y' }] });
  const { pedir } = appFalso({ ...BASE, robo, credencial: { id: 'c', segredo_cifrado: 'x', situacao: 'credencial_ok' } });
  const res = await pedir(ID, REAL); const r = { status: res.status, corpo: await res.json() };
  assert.equal(r.corpo.situacao, 'salva_conferida');
  assert.match(r.corpo.titulo, /Proposta salva na BLL \(conferida\)/);
  assert.ok(robo.chamadas.includes('reler'), 'sempre relê');
  assert.equal(r.corpo.substituicao.length, 1);
  assert.match(r.corpo.substituicao[0].texto, /Substituiu a proposta que já existia no lote 1/);
});

test('API real: nada confirma (sem resposta e releitura vazia) = erro "NÃO reenvie", sem repetir o Salvar', async () => {
  const robo = roboFalso({ confirmacao: 'releitura', gravado: 'nada' });
  const { pedir } = appFalso({ ...BASE, robo, credencial: { id: 'c', segredo_cifrado: 'x', situacao: 'credencial_ok' } });
  const res = await pedir(ID, REAL); const r = { status: res.status, corpo: await res.json() };
  assert.equal(r.status, 422);
  assert.match(r.corpo.erro, /Não consegui confirmar\. NÃO reenvie\. Confira os lotes 1, 2 na BLL/);
  assert.equal(r.corpo.depoisDoSalvar, true);
  assert.equal(r.corpo.captura, 'FOTO');
  assert.equal(robo.chamadas.filter((c) => c === 'cadastrar').length, 1);
});

test('Conferência REAL (BLL simulada): 4 linhas, valor no mesmo formato (1,20) e descrição do edital informativa', async () => {
  const robo = roboFalso();
  const ler = robo.lerPropostaCadastrada;
  // A BLL devolve o valor como número (1.2) e a descrição do edital da 3ª coluna.
  robo.lerPropostaCadastrada = async () => (await ler()).map((l) => ({ ...l, descricao: `${String(PROP.itens.find((i) => String(i.lote ?? i.numero) === String(l.numero))?.descricao || '')} (texto do edital)` }));
  const { pedir } = appFalso({ ...BASE, robo, credencial: { id: 'c', segredo_cifrado: 'x', situacao: 'credencial_ok' } });
  const res = await pedir(ID, REAL);
  const r = await res.json();
  assert.equal(res.status, 200);
  for (const it of r.conferencia.itens) {
    assert.deepEqual(it.campos.map((c) => c.campo), ['valor', 'marca', 'modelo', 'descricao']);
    const valor = it.campos[0];
    assert.match(valor.lido, /^\d+,\d{2}$/, 'NO PORTAL no formato 1,20');
    assert.equal(valor.lido, valor.enviado, 'mesmo texto nas duas colunas');
    assert.equal(it.campos[3].informativo, true);
  }
  assert.equal(r.conferencia.ok, true);
  assert.equal(r.situacao, 'salva_conferida');
});

test('Conferência: valor "1.2" lido = "1,20" enviado (comparação por número); descrição não lida aparece como "não lida"', () => {
  const regras = regrasDo('bll');
  const { itens } = prepararEnvio({ itens: [{ numero: '1', lote: '2', descricao: 'SACO INFECTANTE 100 L', marca: 'DESCARPACK', modelo: 'SACO 100 L', unitario: '1,20', quantidade: 1600 }] }, regras);
  const c = conferirCadastro(itens, [{ numero: '1', valor: 1.2, marca: 'DESCARPACK', modelo: 'SACO 100 L', descricao: null }], regras);
  const [valor, , , descricao] = c.itens[0].campos;
  assert.deepEqual([valor.enviado, valor.lido, valor.ok], ['1,20', '1,20', true]);
  assert.equal(descricao.campo, 'descricao');
  assert.equal(descricao.lido, null);
  assert.match(descricao.texto, /Não lida na BLL/);
  assert.equal(c.ok, true, 'a descrição (do edital) não decide a conferência');
  const dif = conferirCadastro(itens, [{ numero: '1', valor: '1,10', marca: 'DESCARPACK', modelo: 'SACO 100 L', descricao: 'OUTRA COISA' }], regras);
  assert.equal(dif.ok, false, 'valor diferente continua reprovando');
});

test('Tela: texto da conferência real fala da BLL; "simulado" só na simulação', () => {
  const fonte = readFileSync(new URL('../site/js/modulos/propostas.js', import.meta.url), 'utf8');
  assert.match(fonte, /Conferência ok: a BLL gravou exatamente o que foi enviado\./);
  assert.match(fonte, /A BLL gravou diferente do enviado/);
  assert.match(fonte, /resultadoHtml\(r\.preparado, r\.conferencia, r\.modo === 'real'\)/);
  assert.match(fonte, /real \? 'Conferência ok: a BLL[^']*' : 'Conferência ok: o portal \(simulado\)/);
});
