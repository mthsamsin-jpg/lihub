// Passo 3 (18/12/2026): travas do LANCE COM CONFIRMAÇÃO na BLL. Cada trava com tentativas inválidas.
// Tudo simulado: nenhuma página real, nenhum lance real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { portaoLanceBll, maxLancesSessao, linhaAuditoria, MAX_LANCES_PADRAO, CONFIRMACAO_VALIDA_MS } from '../worker/bll-portao-lance.js';
import { criarRoboBll } from '../worker/robo-local-bll.js';
import { travaSessaoBll } from '../worker/bll-flags.js';
import { SELETORES } from '../worker/adaptadores/seletores.js';

const AGORA = Date.parse('2026-12-18T09:05:00-03:00');
const sala = (melhor = 5.92, fase = 'aberta') => ({ fase, faseTexto: 'DISPUTA', lances: melhor == null ? [] : [{ valor: melhor, autor: 'PARTICIPANTE 170', nosso: false }] });
const base = (x = {}) => ({
  valor: 5.90, sala: sala(), piso: 5.88, teto: 5.94, intervalo: 0.01, lancePC: true, lanceServidor: true,
  confirmacao: { valor: 5.90, em: AGORA - 1000 }, agora: AGORA, ...x,
});
const cod = (x) => portaoLanceBll(base(x)).codigo;

test('portão: caminho feliz (confirmado, dentro de piso/teto, cobre o melhor)', () => {
  assert.equal(cod(), 'ok');
});

test('portão: chave-mestra exige PC E servidor (BLL_LANCE=1 e ROBO_BLL_LANCE=1)', () => {
  assert.equal(cod({ lancePC: false }), 'pc_desligado');
  assert.equal(cod({ lanceServidor: false }), 'servidor_desligado');
  assert.equal(cod({ lanceServidor: undefined }), 'servidor_desligado'); // servidor antigo, sem o campo
  assert.equal(cod({ lanceServidor: 'true' }), 'servidor_desligado'); // só true de verdade
  assert.equal(cod({ lancePC: false, lanceServidor: false }), 'pc_desligado');
});

test('portão: PARAR TUDO trava qualquer lance', () => {
  assert.equal(cod({ travado: true }), 'parar_tudo');
});

test('portão: piso, teto e valores inválidos', () => {
  assert.equal(cod({ valor: 5.87, confirmacao: { valor: 5.87, em: AGORA } }), 'regra');
  assert.equal(cod({ valor: 5.95, sala: sala(null), confirmacao: { valor: 5.95, em: AGORA } }), 'regra');
  assert.equal(cod({ valor: 0 }), 'regra');
  assert.equal(cod({ valor: -1 }), 'regra');
  assert.equal(cod({ valor: NaN }), 'regra');
  assert.equal(cod({ piso: null }), 'regra');
  assert.equal(cod({ piso: 6, teto: 5 }), 'regra');
});

test('portão: nunca lance igual ou acima do melhor atual', () => {
  assert.equal(cod({ valor: 5.92, confirmacao: { valor: 5.92, em: AGORA } }), 'nao_cobre'); // igual
  assert.equal(cod({ valor: 5.93, confirmacao: { valor: 5.93, em: AGORA } }), 'nao_cobre'); // acima
  assert.equal(cod({ valor: 5.91, confirmacao: { valor: 5.91, em: AGORA } }), 'ok'); // 1 intervalo abaixo
  assert.equal(cod({ valor: 5.91, intervalo: 0.02, confirmacao: { valor: 5.91, em: AGORA } }), 'nao_cobre');
  // 18/12: melhor R$ 4,18 abaixo do piso 5,88 -> nada possível
  assert.equal(cod({ sala: sala(4.18), valor: 5.88, confirmacao: { valor: 5.88, em: AGORA } }), 'nao_cobre');
});

test('portão: só em fase de lance', () => {
  assert.equal(cod({ sala: sala(5.92, null) }), 'regra');
  assert.equal(cod({ sala: sala(5.92, 'encerrada') }), 'regra');
  assert.equal(cod({ sala: null }), 'sem_leitura');
});

test('portão: máximo de lances por sessão', () => {
  assert.equal(cod({ enviados: 2, maxLances: 3 }), 'ok');
  assert.equal(cod({ enviados: 3, maxLances: 3 }), 'limite_sessao');
  assert.equal(maxLancesSessao({}), MAX_LANCES_PADRAO);
  assert.equal(maxLancesSessao({ BLL_MAX_LANCES: '5' }), 5);
  for (const ruim of ['0', '-1', 'abc', '2.5', '999']) assert.equal(maxLancesSessao({ BLL_MAX_LANCES: ruim }), MAX_LANCES_PADRAO, ruim);
});

test('portão: confirmação humana do MESMO valor, recente', () => {
  assert.equal(cod({ confirmacao: null }), 'sem_confirmacao');
  assert.equal(cod({ confirmacao: { valor: 5.89, em: AGORA } }), 'confirmacao_outro_valor');
  assert.equal(cod({ confirmacao: { valor: 5.90, em: AGORA - CONFIRMACAO_VALIDA_MS - 1 } }), 'confirmacao_vencida');
  assert.equal(cod({ confirmacao: { valor: 5.90, em: AGORA + 5000 } }), 'confirmacao_vencida'); // do futuro
});

test('portão: um lance por vez (idempotência do envio)', () => {
  assert.equal(cod({ emVoo: true }), 'em_voo');
});

test('auditoria: linha sem dados pessoais, com valor e resultado', () => {
  const l = linhaAuditoria({ pregao: '164/2026', lote: '1', valor: 5.9, resultado: 'RECUSADO PELO ROBÔ', motivo: 'nao_cobre', em: AGORA });
  assert.match(l, /^2026-12-18T12:05:00\.000Z BLL pregão 164\/2026 lote 1: R\$ 5,90 RECUSADO PELO ROBÔ \(nao_cobre\)$/);
});

test('servidor: o lance da BLL nunca sai do servidor; só do PC com ROBO_BLL_LANCE=1', () => {
  const env = { ROBO_BLL_SERVIDOR: '1', ROBO_BLL_LANCE: '1', ROBO_BLL_AUTO: '0' };
  assert.equal(travaSessaoBll({ modo: 'lances', origem: 'servidor', env }).ok, false);
  assert.equal(travaSessaoBll({ modo: 'lances', origem: 'local', env }).ok, true);
  assert.equal(travaSessaoBll({ modo: 'lances', origem: 'local', env: { ...env, ROBO_BLL_LANCE: '0' } }).ok, false);
  assert.equal(travaSessaoBll({ modo: 'lances', origem: 'local', confirmarCada: false, env }).ok, false); // automático segue desligado
});

test('mapa da BLL segue travado em leitura (Passo 2 sem HTML da disputa aberta)', () => {
  assert.equal(SELETORES.bll.validado, false);
  assert.equal(SELETORES.bll.etapa, 'leitura');
});

// ---- Robô do PC com as travas (adaptador falso: conta cliques, nunca toca página real) ----
function roboFalso({ env = { BLL_LANCE: '1' }, servidor = true, respostas = [], melhor = 5.92, aoPerguntar = () => {} } = {}) {
  const enviados = [];
  const auditoria = [];
  let parar = false;
  const ad = {
    loteAlvo: '1', casas: 2, intervalo: { valor: 0.01 }, apelido: null, comandos: { ultimo: () => null }, ctxNosso: () => ({}),
    fila: { naVez: (fn) => fn() },
    lerSala: async () => sala(melhor),
    placeBid: async (v) => { enviados.push(v); },
  };
  const robo = criarRoboBll({
    info: { pregao: '164/2026', lote: '1', piso: 5.88, teto: 5.94, decremento: 0.01 }, env, adaptador: ad,
    paraLeitura: (x) => x, dizer() {}, registrar: (l) => auditoria.push(l),
    paginas: async () => [{}], api: async () => ({ ok: true, parar, lanceBll: servidor }),
    perguntar: async (t) => { aoPerguntar(t); return respostas.shift() ?? 'n'; },
  });
  robo.estado.naSala = true;
  return { robo, enviados, auditoria, pedirParar: () => { parar = true; } };
}

test('robô PC: servidor com ROBO_BLL_LANCE=0 -> nada sai, mesmo com BLL_LANCE=1 e "s"', async () => {
  const m = roboFalso({ servidor: false, respostas: ['s'] });
  await m.robo.ciclo();
  assert.equal(await m.robo.digitar('5,90'), 'recusado_servidor_desligado');
  assert.deepEqual(m.enviados, []);
  assert.match(m.auditoria.at(-1), /RECUSADO PELO ROBÔ \(servidor_desligado\)/);
});

test('robô PC: BLL_LANCE=0 -> nada sai', async () => {
  const m = roboFalso({ env: {}, respostas: ['s'] });
  await m.robo.ciclo();
  assert.equal(await m.robo.digitar('5,90'), 'desligado');
  assert.deepEqual(m.enviados, []);
});

test('robô PC: sem "s" nada sai; com "s" sai UMA vez', async () => {
  const m = roboFalso({ respostas: ['n', 's'] });
  await m.robo.ciclo();
  assert.equal(await m.robo.digitar('5,90'), 'cancelado');
  assert.deepEqual(m.enviados, []);
  await m.robo.digitar('5,90');
  assert.deepEqual(m.enviados, [5.9]);
  assert.ok(m.auditoria.some((l) => /ENVIANDO \(confirmado pela pessoa\)/.test(l)));
});

test('robô PC: valor que não cobre o melhor nem chega a perguntar', async () => {
  let perguntou = false;
  const m = roboFalso({ respostas: ['s'], aoPerguntar: () => { perguntou = true; } });
  const original = m.robo.digitar;
  await m.robo.ciclo();
  assert.equal(await original('5,92'), 'recusado_nao_cobre');
  assert.equal(await original('6,50'), 'recusado_regra');
  assert.equal(await original('5,00'), 'recusado_regra');
  assert.deepEqual(m.enviados, []);
  assert.equal(perguntou, false);
});

test('robô PC: limite de lances por sessão', async () => {
  const m = roboFalso({ env: { BLL_LANCE: '1', BLL_MAX_LANCES: '2' }, respostas: ['s', 's', 's'], melhor: 5.94 });
  await m.robo.ciclo();
  await m.robo.digitar('5,93');
  await m.robo.digitar('5,92');
  assert.equal(await m.robo.digitar('5,91'), 'recusado_limite_sessao');
  assert.deepEqual(m.enviados, [5.93, 5.92]);
});

test('robô PC: PARAR TUDO do site (Ctrl+Shift+P) e "p" no robô travam', async () => {
  const m = roboFalso({ respostas: ['s'] });
  m.pedirParar();
  await m.robo.ciclo();
  assert.equal(await m.robo.digitar('5,90'), 'travado');
  const m2 = roboFalso({ respostas: ['s'] });
  await m2.robo.ciclo();
  assert.equal(await m2.robo.digitar('p'), 'parado');
  assert.equal(await m2.robo.digitar('5,90'), 'travado');
  assert.deepEqual([...m.enviados, ...m2.enviados], []);
});

test('robô PC: PARAR TUDO durante a pergunta cancela o envio (portão conferido de novo)', async () => {
  let robo;
  const m = roboFalso({ respostas: ['s'], aoPerguntar: () => { robo.estado.travado = true; } }); // PARAR chega durante a pergunta
  robo = m.robo;
  await m.robo.ciclo();
  assert.equal(await m.robo.digitar('5,90'), 'travado');
  assert.deepEqual(m.enviados, []);
});

test('robô PC: dois envios ao mesmo tempo -> só um sai', async () => {
  let soltar;
  const m = roboFalso({ respostas: ['s', 's'], melhor: 5.94 });
  await m.robo.ciclo();
  m.robo.adaptador.placeBid = (v) => new Promise((r) => { m.enviados.push(v); soltar = r; });
  const a = m.robo.digitar('5,93');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(await m.robo.digitar('5,92'), 'recusado_em_voo');
  soltar();
  await a;
  assert.deepEqual(m.enviados, [5.93]);
});
