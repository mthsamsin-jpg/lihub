// Robô local do Compras.gov.br: ponte no servidor, travas e formato da leitura.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LeituraLocal, PonteLocalAdapter } from '../worker/adaptadores/PonteLocalAdapter.js';
import { criarGerenciador, PORTAIS_ROBO_LOCAL } from '../worker/gerenciador.js';
import { acharChrome, paraLeitura, pareceLogado } from '../worker/robo-local.js';

const leitura = (extra = {}) => LeituraLocal.parse({
  fase: 'aberta', faseTexto: 'Etapa aberta', restanteMs: 60_000, item: '7', leituraIncompleta: false,
  lances: [{ valor: 9, autor: 'Concorrente', nosso: false }, { valor: 9.07, autor: 'nos', nosso: true }], ...extra,
});

test('robô local: só o Compras.gov.br', () => {
  assert.deepEqual([...PORTAIS_ROBO_LOCAL], ['comprasnet', 'bll']); // BLL desde a Etapa C (12/12): leitura no Chrome da pessoa
});

test('ponte: a leitura do PC vira a foto da sala', async () => {
  const a = new PonteLocalAdapter({ portal: 'comprasnet' });
  a.receber(leitura(), 1_000);
  const s = await a.lerSala();
  assert.equal(s.fase, 'aberta');
  assert.equal(s.fimEm, 61_000);
  assert.deepEqual(s.lances.map((l) => [l.valor, l.autor, l.nosso]), [[9, 'Concorrente', false], [9.07, 'nos', true]]);
});

test('ponte: entrar na sala espera a 1ª leitura (e desiste se não vier)', async () => {
  const a = new PonteLocalAdapter({ portal: 'comprasnet', esperaConexaoMs: 30 });
  await assert.rejects(a.joinAuctionRoom(), (e) => e.codigo === 'sala');
  const b = new PonteLocalAdapter({ portal: 'comprasnet', esperaConexaoMs: 5_000 });
  const entrou = b.joinAuctionRoom();
  b.receber(leitura());
  await entrou;
});

test('ponte: nunca dá lance', async () => {
  const a = new PonteLocalAdapter({ portal: 'comprasnet' });
  await assert.rejects(a.placeBid(8.9), (e) => e.codigo === 'somente_monitorar');
});

test('ponte: silêncio do robô local vira queda (para reconectar)', async () => {
  const a = new PonteLocalAdapter({ portal: 'comprasnet', silencioMs: 1500, intervaloMs: 10 });
  a.receber(leitura());
  const eventos = [];
  await new Promise((r) => { a.watchBids((ev) => { eventos.push(ev); if (ev.tipo === 'queda') r(); }); });
  assert.ok(eventos.some((e) => e.tipo === 'lance'));
  assert.equal(eventos.at(-1).tipo, 'queda');
});

test('leitura: o servidor recusa dado fora do formato', () => {
  assert.throws(() => LeituraLocal.parse({ fase: 'qualquer' }));
  assert.throws(() => LeituraLocal.parse({ lances: [{ valor: -1, autor: 'x', nosso: false }] }));
  assert.throws(() => LeituraLocal.parse({ lances: Array.from({ length: 51 }, () => ({ valor: 1, autor: 'x', nosso: false })) }));
});

test('robô local: foto do adaptador -> leitura enviada', () => {
  const r = paraLeitura({ fase: 'aberta', faseTexto: 'Etapa aberta', fimEm: 11_000, item: { item: '7' }, lances: [{ valor: 9, autor: 'Concorrente', porte: 'demais', nosso: false }] }, null, 1_000);
  assert.deepEqual(LeituraLocal.parse(r), { fase: 'aberta', faseTexto: 'Etapa aberta', restanteMs: 10_000, item: '7', intervaloMinimo: null, leituraIncompleta: false, motivoLeitura: null, textoBruto: null, aviso: null, conexao: null, mensagens: [], lances: [{ valor: 9, autor: 'Concorrente', porte: 'demais', nosso: false }] });
  assert.equal(LeituraLocal.parse(paraLeitura(null, 'A sessão do gov.br expirou.')).aviso, 'A sessão do gov.br expirou.');
});

test('robô local: mensagens do pregoeiro vão na leitura (com o item no texto)', () => {
  const r = LeituraLocal.parse(paraLeitura({ fase: 'aberta', lances: [], mensagens: [
    { autor: 'Pregoeiro', item: 'Item 11', texto: 'O item 11 está encerrado.', hora: '04/12/2026 às 17:42' },
    { autor: 'portal', texto: '' },
  ] }, null, 0));
  assert.deepEqual(r.mensagens, [{ autor: 'Pregoeiro', texto: 'Item 11: O item 11 está encerrado.', hora: '04/12/2026 às 17:42' }]);
});

test('gerenciador: robô local só acompanha, só Compras.gov.br, e a chave é conferida', async () => {
  const g = criarGerenciador({ admin: {}, cofre: null, log: {} });
  const item = (plataforma) => ({ id: 'i1', organizacao_id: 'o1', plataforma, descricao: 'Copo', max_price: 10, min_floor_price: 5, quantidade: 1 });
  const usuario = { id: 'u1' };
  await assert.rejects(g.iniciar({ usuario, item: item('licitanet'), pregao: '1/2026', origem: 'local' }), (e) => e.codigo === 'portal');
  // BLL pelo PC: lance pelo LicitaHub segue travado (ROBO_BLL_LANCE=0); o lance com confirmação sai no próprio PC
  await assert.rejects(g.iniciar({ usuario, item: item('bll'), pregao: '1/2026', modo: 'lances', origem: 'local' }), (e) => e.codigo === 'bll_lance_desligado');
  await assert.rejects(g.iniciar({ usuario, item: item('comprasnet'), pregao: 'UASG 102314 54/2026', modo: 'lances', origem: 'local' }), (e) => e.codigo === 'somente_monitorar');
  assert.throws(() => g.pontePorChave('nada.feito'), (e) => e.codigo === 'sem_sessao' && e.status === 503);
  assert.throws(() => g.pontePorChave(undefined), (e) => e.codigo === 'sem_sessao');
});

test('gerenciador: sem piso confirmado, o robô não entra em "dar lances"', async () => {
  const g = criarGerenciador({ admin: {}, cofre: null, log: {} });
  const item = { id: 'i1', organizacao_id: 'o1', plataforma: 'bll', descricao: 'Saco', max_price: 1.2, min_floor_price: 1, quantidade: 1, piso_confirmado: false };
  await assert.rejects(g.iniciar({ usuario: { id: 'u1' }, item, pregao: '15194/2026', modo: 'lances', confirmarCada: false }), (e) => e.codigo === 'piso_nao_confirmado');
});

test('proposta local: envio automático só confirma se a conferência bate e nada está pendente', async () => {
  const { autoConfirmar } = await import('../src/api/proposta-local.js');
  const base = () => ({ automatico: true, estado: 'preenchido', preenchido: { conferencia: { ok: true }, pendentes: [] } });
  const ok = base(); assert.equal(autoConfirmar(ok), true); assert.equal(ok.estado, 'confirmado');
  const dif = base(); dif.preenchido.conferencia.ok = false; assert.equal(autoConfirmar(dif), false); assert.equal(dif.estado, 'preenchido');
  const pend = base(); pend.preenchido.pendentes = ['termo']; assert.equal(autoConfirmar(pend), false);
  const manual = base(); manual.automatico = false; assert.equal(autoConfirmar(manual), false);
});

test('robô local: esperando login no gov.br não vira leitura da sala, mas avisa a tela', async () => {
  const a = new PonteLocalAdapter({ portal: 'comprasnet', esperaConexaoMs: 40, silencioMs: 5_000 });
  const avisos = [];
  a.aoAvisar = (t) => { avisos.push(t); };
  a.receber(leitura({ fase: null, lances: [], conexao: 'sem_login' }));
  a.receber(leitura({ fase: null, lances: [], conexao: 'sem_login' }));
  await assert.rejects(a.lerSala(), (e) => e.codigo === 'sala');
  assert.equal(avisos.length, 1); // avisa uma vez, não a cada leitura
  assert.match(avisos[0], /entrar no gov\.br/);
  // Vivo (esperando login): entrar na sala continua esperando em vez de desistir.
  const entrou = a.joinAuctionRoom();
  await new Promise((r) => { setTimeout(r, 120); });
  a.receber(leitura({ conexao: 'na_sala' }));
  await entrou;
  assert.equal((await a.lerSala()).fase, 'aberta');
  assert.match(avisos.at(-1), /na sala/);
});

test('robô local: reconhece a área logada do Compras.gov.br', () => {
  assert.equal(pareceLogado('https://www.comprasnet.gov.br/intro.htm', 'Área de Trabalho do Fornecedor Brasileiro'), true);
  assert.equal(pareceLogado('https://sso.acesso.gov.br/login?x=1', 'Área de Trabalho do Fornecedor'), false);
  assert.equal(pareceLogado('https://www.comprasnet.gov.br/seguro/loginPortalUASG.asp', 'Acesse sua Conta'), false);
});

test('robô local: acha o Chrome nas pastas de sempre', () => {
  const env = { PROGRAMFILES: 'C:/PF', LOCALAPPDATA: 'C:/U/AppData/Local' };
  assert.match(acharChrome(env, (c) => c.includes('AppData')), /AppData.Local.Google.Chrome.Application.chrome\.exe$/);
  assert.equal(acharChrome(env, () => false), null);
});

// ---------------- Parte 3: lances pelo robô local ----------------
import { executarLance } from '../worker/robo-local.js';

const ponteComLances = (extra = {}) => {
  const a = new PonteLocalAdapter({ portal: 'comprasnet', lances: true, limites: { piso: 8, teto: 10 }, ...extra });
  a.receber(leitura());
  return a;
};

test('lance local: vira comando, o PC executa e responde', async () => {
  const a = ponteComLances();
  const lance = a.placeBid(8.95);
  const c = await a.proximoComando(1_000);
  assert.equal(c.valor, 8.95);
  assert.equal(c.item, '7');
  assert.deepEqual([c.piso, c.teto], [8, 10]);
  assert.ok(c.validoPorMs > 0 && c.validoPorMs <= 8_000);
  assert.equal(a.resultadoComando({ id: c.id, ok: true }), true);
  await lance;
});

test('lance local: recusa do portal volta como erro recuperável', async () => {
  const a = ponteComLances();
  const lance = a.placeBid(8.95);
  const c = await a.proximoComando(1_000);
  a.resultadoComando({ id: c.id, ok: false, erro: 'intervalo mínimo' });
  await assert.rejects(lance, (e) => e.codigo === 'lance' && e.recuperavel && /intervalo mínimo/.test(e.message));
});

test('lance local: sem resposta, desiste (sem reenviar) e o comando some', async () => {
  const a = ponteComLances({ respostaMs: 50 });
  await assert.rejects(a.placeBid(8.95), (e) => e.codigo === 'lance' && e.recuperavel);
  assert.equal(await a.proximoComando(0), null);
});

test('lance local: comando vencido nunca é entregue ao PC', async () => {
  const a = ponteComLances({ validadeMs: 20, respostaMs: 5_000 });
  const lance = a.placeBid(8.95).catch(() => {});
  await new Promise((r) => { setTimeout(r, 40); });
  assert.equal(await a.proximoComando(0), null);
  await a.close();
  await lance;
});

test('lance local: sessão só de monitorar continua recusando', async () => {
  await assert.rejects(new PonteLocalAdapter({ portal: 'comprasnet' }).placeBid(9), (e) => e.codigo === 'somente_monitorar');
});

test('lance local: a 4ª trava no PC (validade, piso/teto, item, sala)', async () => {
  const enviados = [];
  const adaptador = { itemAlvo: '7', placeBid: async (v) => { enviados.push(v); } };
  const base = { id: 'x', valor: 8.95, item: '7', piso: 8, teto: 10, validoPorMs: 5_000 };
  const agora = () => 1_000;
  assert.deepEqual(await executarLance(adaptador, base, { naSala: true, recebido: 1_000, agora }), { ok: true });
  assert.match((await executarLance(adaptador, { ...base, valor: 7.99 }, { naSala: true, recebido: 1_000, agora })).erro, /trava/);
  assert.match((await executarLance(adaptador, { ...base, valor: 10.01 }, { naSala: true, recebido: 1_000, agora })).erro, /trava/);
  assert.match((await executarLance(adaptador, base, { naSala: true, recebido: 1_000, agora: () => 7_000 })).erro, /vencido/);
  assert.match((await executarLance(adaptador, { ...base, item: '8' }, { naSala: true, recebido: 1_000, agora })).erro, /item 8/);
  assert.match((await executarLance(adaptador, base, { naSala: false, recebido: 1_000, agora })).erro, /na sala/);
  assert.match((await executarLance(adaptador, { ...base, piso: null }, { naSala: true, recebido: 1_000, agora })).erro, /piso/);
  assert.deepEqual(enviados, [8.95]); // só o primeiro passou
});

test('gerenciador: lances pelo robô local só com ROBO_LOCAL_LANCES e o portal liberado', async () => {
  const item = { id: 'i1', organizacao_id: 'o1', plataforma: 'comprasnet', descricao: 'Copo', max_price: 10, min_floor_price: 5, quantidade: 1, piso_confirmado: true };
  const sem = criarGerenciador({ admin: {}, cofre: null, log: {} });
  await assert.rejects(sem.iniciar({ usuario: { id: 'u1' }, item, pregao: 'UASG 102314 54/2026', modo: 'lances', origem: 'local' }), (e) => e.codigo === 'somente_monitorar');
});

// ---------------- Parte 4: segurança e robustez ----------------
import { conferirVersao, reivindicar, versaoAtende, VERSAO_ROBO_LOCAL } from '../worker/robo-local-protocolo.js';
import { ehFatal } from '../worker/robo-local.js';

test('protocolo: versão mínima do robô', () => {
  assert.equal(versaoAtende(VERSAO_ROBO_LOCAL), true);
  assert.equal(versaoAtende('1.1.9', '1.2.0'), false);
  assert.equal(versaoAtende('1.10.0', '1.2.0'), true);
  assert.equal(versaoAtende(undefined, '1.2.0'), false);
  assert.throws(() => conferirVersao('0.9.0'), (e) => e.status === 426 && /Baixe a versão nova/.test(e.message));
});

test('protocolo: um robô por sessão (o segundo é recusado; assume se o dono sumir)', () => {
  const alvo = {};
  reivindicar(alvo, 'pc-a', { agora: 1_000 });
  reivindicar(alvo, 'pc-a', { agora: 2_000 }); // o mesmo programa segue
  assert.throws(() => reivindicar(alvo, 'pc-b', { agora: 3_000 }), (e) => e.status === 409 && e.codigo === 'robo_duplicado');
  reivindicar(alvo, 'pc-b', { agora: 2_000 + 45_001 }); // dono mudo há mais de 45 s: outro assume
  assert.equal(alvo.dono.instancia, 'pc-b');
  assert.throws(() => reivindicar({}, ''), (e) => e.status === 426);
});

test('robô local: erros que encerram o programa', () => {
  assert.equal(ehFatal({ status: 401 }), true);
  assert.equal(ehFatal({ status: 409 }), true);
  assert.equal(ehFatal({ status: 426 }), true);
  assert.equal(ehFatal({ rede: true }), false);
  assert.equal(ehFatal({ status: 500 }), false);
});

test('Compras.gov.br: mensagem que pede anexo vira alerta; as de rotina não', async () => {
  const { pedeAnexo } = await import('../worker/adaptadores/ComprasnetAdapter.js');
  assert.equal(pedeAnexo('Senhor fornecedor, solicito o envio da proposta ajustada e documentação em anexo no prazo de 2 horas.'), true);
  assert.equal(pedeAnexo('Fornecedor convocado para envio de anexo do item 7.'), true);
  assert.equal(pedeAnexo('O item 11 está na etapa de julgamento de proposta no período de intenção de recursos, com acréscimo de 10 minutos a partir de agora - até 04/12/2026 17:52:59.'), false);
  assert.equal(pedeAnexo('O item 11 está encerrado.'), false);
});

test('robô local: login reconhecido pelas abas, sem conectar ao Chrome', async () => {
  const { abasLogadas } = await import('../worker/robo-local.js');
  const aba = (url) => ({ type: 'page', url });
  assert.equal(abasLogadas([aba('https://sso.acesso.gov.br/login?client_id=x')]), false);
  assert.equal(abasLogadas([aba('https://www.comprasnet.gov.br/seguro/loginPortal.asp')]), false);
  assert.equal(abasLogadas([aba('https://www.comprasnet.gov.br/intro.htm'), aba('https://www.comprasnet.gov.br/popup/popup.asp?ambiente=3')]), true);
  assert.equal(abasLogadas([aba('https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/seguro/fornecedor/compras')]), true);
  assert.equal(abasLogadas([aba('https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/acesso-nao-autorizado')]), false);
  assert.equal(abasLogadas([aba('https://www.comprasnet.gov.br/intro.htm'), aba('https://sso.acesso.gov.br/login')]), false);
});

test('robô local: intervalo mínimo da sala vai na leitura e vira o passo do robô', async () => {
  const { lerItensComprasnet, salaDoItem } = await import('../worker/adaptadores/ComprasnetAdapter.js');
  const itens = lerItensComprasnet([{ titulo: '31 CINTO', situacao: 'Etapa aberta', tempo: '01:42', melhorTexto: 'R$ 15,9500', nossoTexto: 'R$ 16,0000', temCampo: true, intervaloTexto: 'R$ 0,0500' }]);
  const sala = salaDoItem(itens, '31');
  assert.equal(sala.intervaloMinimo, 0.05);
  assert.equal(LeituraLocal.parse(paraLeitura(sala, null, Date.now())).intervaloMinimo, 0.05);
});

test('sessão: intervalo mínimo do portal sobe o decremento (nunca baixa)', async () => {
  const { SessaoReal } = await import('../worker/sessao.js');
  const s = Object.create(SessaoReal.prototype);
  const avisos = [];
  s.avisar = async (t, c) => { avisos.push(c.texto); };
  s.disputa = { decremento: 0.01 };
  s.aplicarIntervalo(0.05);
  assert.equal(s.disputa.decremento, 0.05);
  s.aplicarIntervalo(0.02);
  assert.equal(s.disputa.decremento, 0.05);
  assert.equal(avisos.length, 1);
});

// ---------------- Pacote mínimo seguro (Etapa 0.5) ----------------
import { conferirLeitura, salaDoItem as salaDoItemCnet } from '../worker/adaptadores/ComprasnetAdapter.js';
import { criarDiferenciador } from '../worker/adaptadores/playwright.js';

test('0.5 leitura: fase aberta sem o melhor valor é INCOMPLETA (nunca "sem concorrente")', () => {
  // Caso real de 09/12: só o nosso valor (16,00) lido na fase aberta.
  const s = salaDoItemCnet([{ item: '31', fase: 'aberta', faseTexto: 'Aberto para lances', melhorLance: null, nossoLance: 16, textoBruto: 'melhor="" nosso="R$ 16,00"' }], '31');
  assert.equal(s.leituraIncompleta, true);
  assert.match(s.motivoLeitura, /sem o melhor valor/);
  assert.equal(s.textoBruto, 'melhor="" nosso="R$ 16,00"');
  // Item não achado, ou nenhum item na tela: também incompleta.
  assert.equal(salaDoItemCnet([{ item: '5', fase: 'aberta', melhorLance: 10 }], '31').leituraIncompleta, true);
  assert.equal(salaDoItemCnet([], '31').leituraIncompleta, true);
  // Completa: melhor valor presente; fora da fase de lances não exige o melhor valor.
  assert.equal(salaDoItemCnet([{ item: '31', fase: 'prorrogacao', melhorLance: 15.95, nossoLance: 16 }], '31').leituraIncompleta, false);
  assert.equal(conferirLeitura({ fase: 'encerrada', melhorLance: null }, '31').leituraIncompleta, false);
});

test('0.5 diferenciador: avisa DESCONHECIDO uma vez e a volta da leitura', () => {
  const ev = [];
  const d = criarDiferenciador((e) => ev.push(e.tipo));
  const base = { fase: 'aberta', lances: [], mensagens: [] };
  d({ ...base, leituraIncompleta: true, motivoLeitura: 'x' });
  d({ ...base, leituraIncompleta: true, motivoLeitura: 'x' });
  d({ ...base, leituraIncompleta: false });
  d({ ...base, leituraIncompleta: false });
  assert.deepEqual(ev.filter((t) => t !== 'fase'), ['desconhecido', 'leitura_ok']);
});

test('0.5 ponte: robô antigo (sem conferência) em fase de lances = leitura incompleta, sem lance', async () => {
  const a = new PonteLocalAdapter({ portal: 'comprasnet', lances: true, limites: { piso: 8, teto: 10 } });
  a.receber(LeituraLocal.parse({ fase: 'aberta', item: '7', lances: [{ valor: 9, autor: 'Concorrente', nosso: false }] }));
  assert.equal(a.ultima.sala.leituraIncompleta, true);
  await assert.rejects(a.placeBid(8.95), (e) => e.codigo === 'leitura_falhando' && e.recuperavel);
  assert.equal(await a.proximoComando(0), null); // nada foi para o PC
});

test('0.5 ponte: lance sem resposta trava novos lances até reler a sala (reconciliação)', async () => {
  let t = 0;
  const realNow = Date.now;
  Date.now = () => realNow() + t;
  try {
    const a = ponteComLances({ respostaMs: 30 });
    await assert.rejects(a.placeBid(8.95), (e) => e.codigo === 'lance' && e.recuperavel);
    // Logo depois: não envia de novo sem leitura nova.
    await assert.rejects(a.placeBid(8.9), (e) => e.codigo === 'reconciliando');
    assert.equal(await a.proximoComando(0), null);
    // Leitura nova cedo demais (dentro da folga) não reconcilia.
    a.receber(leitura());
    await assert.rejects(a.placeBid(8.9), (e) => e.codigo === 'reconciliando');
    // Leitura nova depois da folga, com o lance constando: reconcilia e avisa que saiu.
    t = 5_000;
    a.receber(leitura({ lances: [{ valor: 8.95, autor: 'nos', nosso: true }] }));
    assert.deepEqual([a.ultimaReconciliacao.valor, a.ultimaReconciliacao.consta], [8.95, true]);
    assert.match(a.avisoPendente, /CONSTA/);
    assert.equal(a.incerto, null);
  } finally { Date.now = realNow; }
});

test('0.5 robô local: leitura leva a conferência (incompleta, motivo e texto cru)', () => {
  const r = LeituraLocal.parse(paraLeitura({ fase: 'aberta', lances: [], leituraIncompleta: true, motivoLeitura: 'sem melhor', textoBruto: 'melhor=""' }, null, 0));
  assert.deepEqual([r.leituraIncompleta, r.motivoLeitura, r.textoBruto], [true, 'sem melhor', 'melhor=""']);
  assert.equal(LeituraLocal.parse(paraLeitura(null, 'x')).leituraIncompleta, null);
});

test('0.5 PARAR TUDO: lance ainda não buscado pelo PC é cancelado e nunca entregue', async () => {
  const a = ponteComLances({ respostaMs: 5_000 });
  const lance = a.placeBid(8.95);
  assert.equal(a.cancelarComandos('pausado'), 1);
  await assert.rejects(lance, (e) => e.codigo === 'parado');
  assert.equal(await a.proximoComando(0), null);
});

test('0.5 diferenciador: leitura_ok vem DEPOIS dos lances da mesma leitura', () => {
  const ev = [];
  const d = criarDiferenciador((e) => ev.push(e.tipo));
  d({ fase: 'aberta', lances: [], mensagens: [], leituraIncompleta: true });
  d({ fase: 'aberta', lances: [{ autor: 'Concorrente', valor: 15.95, hora: null }], mensagens: [], leituraIncompleta: false });
  assert.deepEqual(ev, ['desconhecido', 'fase', 'lance', 'leitura_ok']);
});

import { conferirVersaoLances, VERSAO_ROBO_LOCAL as VERSAO_PC } from '../worker/robo-local-protocolo.js';
import { capturarSala } from '../worker/captura-sala.js';
import { mkdtempSync, readdirSync as lerPasta, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as juntar } from 'node:path';

test('0.5 versão: lances exigem robô 1.4.0; o antigo só SOMBRA e a tela é avisada', () => {
  assert.equal(VERSAO_PC, '1.7.1');
  assert.throws(() => conferirVersaoLances('1.3.0'), (e) => e.status === 426 && /só pode ser usado em SOMBRA/.test(e.message));
  conferirVersaoLances('1.4.0');
  const a = new PonteLocalAdapter({ portal: 'comprasnet' });
  a.registrarVersao('1.3.0');
  assert.match(a.avisoPendente, /DESATUALIZADO \(versão 1\.3\.0\): só SOMBRA/);
  const b = new PonteLocalAdapter({ portal: 'comprasnet' });
  b.registrarVersao('1.4.0');
  assert.equal(b.avisoPendente, null);
});

test('0.5 captura: imagem DESLIGADA por padrão; só com captura completa', async () => {
  const pasta = mkdtempSync(juntar(tmpdir(), 'lh-cap-'));
  let fotos = 0;
  const linha = { innerText: async () => '31 Cinto', screenshot: async () => { fotos += 1; } };
  const pagina = { evaluate: async () => ['<div class="cp-itens-disputa">31 R$ 15,95 · 123.456.789-09</div>'], locator: () => ({ count: async () => 1, nth: () => linha }) };
  try {
    await capturarSala(pagina, { linhaItem: '.cp-itens-disputa', item: '31', fase: 'aberta', pasta, agora: 1 });
    assert.equal(fotos, 0, 'sem imagem por padrão');
    assert.deepEqual(lerPasta(pasta).map((n) => n.slice(-5)), ['.html']);
    await capturarSala(pagina, { linhaItem: '.cp-itens-disputa', item: '31', fase: 'aberta', pasta, agora: 2_000, imagem: true });
    assert.equal(fotos, 1);
  } finally { rmSync(pasta, { recursive: true, force: true }); }
});
