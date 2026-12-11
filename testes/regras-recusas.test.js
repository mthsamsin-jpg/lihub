// Etapa 3: catálogo de regras do portal, classificação de recusas e retentativa C4.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { PORTAIS_CATALOGO, regrasDoItem, CATEGORIAS as C, classificarRecusa, politicaRetentativa, RETENTATIVA_PADRAO } from '../src/robo/regras.js';
import { Disputa } from '../src/robo/motor.js';

// Todas as mensagens reais registradas no banco (auction_live_bids e robo_sessoes.erro) até 11/12/2026.
export const MENSAGENS_REAIS = [
  ['O Compras.gov.br não aceitou o lance: O Compras.gov.br não aceitou o lance: Envio de lance não permitido: O Lance Ofertado deve atender ao Intervalo Mínimo Entre Lances em relação ao melhor valor do item.', C.INTERVALO_VALOR],
  ['O Compras.gov.br não aceitou o lance: Há uma janela do portal aberta ("Confirmação A sessão pública foi aberta e todos os itens estão encerrados. Aguarde o início da etapa de julgamento de pr"). Lance não enviado.', C.FASE_ENCERRADA],
  ['Robô local: O Compras.gov.br não abriu a sala: Sua sessão pode ter expirado.', C.SESSAO],
  // Mensagens internas do LicitaHub (não são recusa do portal): DESCONHECIDA se chegarem aqui.
  ['Não consegui confirmar no portal que a conta logada é do CNPJ [cnpj] (SARAY). Por segurança, nenhum lance será enviado.', C.DESCONHECIDA],
  ['O servidor reiniciou durante a sessão. Reconecte o robô para continuar.', C.DESCONHECIDA],
  ['O robô local não mandou leitura da sala. Confira se ele está rodando no seu computador e se o Chrome do robô está logado no gov.br.', C.DESCONHECIDA],
];

test('catálogo: toda regra tem valor, unidade, fonte, confirmada e data', () => {
  for (const [portal, regras] of Object.entries(PORTAIS_CATALOGO)) for (const [k, r] of Object.entries(regras)) {
    for (const campo of ['valor', 'unidade', 'fonte', 'confirmada', 'confirmadaEm']) assert.ok(campo in r, `${portal}.${k}.${campo}`);
    assert.ok(r.fonte.length > 10, `${portal}.${k}: fonte vazia`);
    if (r.confirmada) assert.match(r.confirmadaEm, /^\d{4}-\d{2}-\d{2}$/);
  }
  const iv = PORTAIS_CATALOGO.comprasnet.intervalo_minimo_valor;
  assert.equal(iv.confirmada, true);
  assert.match(iv.fonte, /336 e 337/);
  assert.equal(PORTAIS_CATALOGO.comprasnet.tempo_entre_lances_proprios.confirmada, false);
  assert.equal(PORTAIS_CATALOGO.comprasnet.tempo_entre_lances_proprios.valor, 20);
  // Texto oficial da IN 73/2022: não há intervalo de TEMPO entre lances; prorrogação de 2 min no aberto.
  assert.match(PORTAIS_CATALOGO.comprasnet.tempo_entre_lances_proprios.fonte, /NÃO prevê intervalo de tempo/);
  assert.equal(PORTAIS_CATALOGO.comprasnet.prorrogacao_modo_aberto.valor, 120);
  assert.match(iv.fonteNormativa, /art\. 21 §2º/);
  for (const k of Object.keys(PORTAIS_CATALOGO.bll)) assert.equal(PORTAIS_CATALOGO.bll[k].confirmada, false, `bll.${k}`);
});

test('regras do edital: só valem com fonte; sem fonte são ignoradas e listadas', () => {
  const r = regrasDoItem('comprasnet', {
    tempo_entre_lances_proprios: { valor: 3, unidade: 's', fonte: 'Edital PE 90012/2026, item 7.4' },
    intervalo_minimo_valor: { valor: 0.5 },
    inventada: { valor: 1, fonte: 'x' },
  });
  assert.equal(r.regras.tempo_entre_lances_proprios.valor, 3);
  assert.equal(r.regras.tempo_entre_lances_proprios.origem, 'edital');
  assert.equal(r.regras.intervalo_minimo_valor.origem, 'portal', 'sem fonte: segue o catálogo');
  assert.deepEqual(r.ignoradas.map((x) => `${x.chave}:${x.motivo}`).sort(), ['intervalo_minimo_valor:sem fonte', 'inventada:regra desconhecida']);
});

test('classificação: todas as mensagens reais caem na categoria certa', () => {
  for (const [texto, cat] of MENSAGENS_REAIS) assert.equal(classificarRecusa(texto), cat, texto);
  assert.equal(classificarRecusa('Aguarde 20 segundos para dar novo lance'), C.DESCONHECIDA, 'INTERVALO_TEMPO sem mensagem real: não adivinha');
  assert.equal(classificarRecusa(null), C.DESCONHECIDA);
});

test('política: só INTERVALO_VALOR retenta; tempo espera; sessão e desconhecida pausam; fase não retenta', () => {
  const agora = 1_000_000;
  assert.equal(politicaRetentativa({ categoria: C.INTERVALO_VALOR, agora }).acao, 'retentar');
  assert.deepEqual(politicaRetentativa({ categoria: C.INTERVALO_TEMPO, agora, tempoPortalSeg: 20 }), { acao: 'esperar', esperaMs: 20000 });
  assert.deepEqual(politicaRetentativa({ categoria: C.SESSAO, agora }), { acao: 'pausar', motivo: 'sessao' });
  assert.deepEqual(politicaRetentativa({ categoria: C.DESCONHECIDA, agora }), { acao: 'pausar', motivo: 'recusa_desconhecida' });
  assert.deepEqual(politicaRetentativa({ categoria: C.FASE_ENCERRADA, agora }), { acao: 'nao_retentar', motivo: 'fase_encerrada' });
  const h = (n) => Array.from({ length: n }, (_, i) => ({ em: agora - 1000 * (i + 1), categoria: C.INTERVALO_VALOR }));
  assert.equal(politicaRetentativa({ categoria: C.INTERVALO_VALOR, agora, historico: h(2) }).tentativa, 3);
  assert.deepEqual(politicaRetentativa({ categoria: C.INTERVALO_VALOR, agora, historico: h(3) }), { acao: 'pausar', motivo: 'tentativas_por_janela' });
  assert.deepEqual(politicaRetentativa({ categoria: C.FASE_ENCERRADA, agora, historico: h(5).map((x) => ({ ...x, categoria: C.FASE_ENCERRADA })) }), { acao: 'pausar', motivo: 'recusas_por_minuto' });
  // backoff com jitter: dentro de ±30% e crescente na base
  const e1 = politicaRetentativa({ categoria: C.INTERVALO_VALOR, agora, rand: () => 0 }).esperaMs;
  const e2 = politicaRetentativa({ categoria: C.INTERVALO_VALOR, agora, rand: () => 1, historico: h(1) }).esperaMs;
  assert.equal(e1, 350); assert.equal(e2, 1300);
});

// Sequência de recusas no tempo, aplicando a política como o motor faz (histórico do último minuto).
const seqArb = fc.array(fc.record({
  dt: fc.integer({ min: 0, max: 40_000 }),
  categoria: fc.constantFrom(...Object.values(C)),
  r: fc.double({ min: 0, max: 1, noNaN: true }),
}), { maxLength: 80 });
const rodar = (seq) => {
  let agora = 0; let hist = []; const saidas = [];
  for (const x of seq) {
    agora += x.dt;
    const p = politicaRetentativa({ categoria: x.categoria, historico: hist, agora, rand: () => x.r });
    hist = [...hist.filter((h) => agora - h.em < 60_000), { em: agora, categoria: x.categoria }];
    saidas.push({ agora, categoria: x.categoria, p });
  }
  return saidas;
};

test('prop: nunca mais de N retentativas por janela', () => {
  fc.assert(fc.property(seqArb, (seq) => {
    const ret = rodar(seq).filter((s) => s.p.acao === 'retentar').map((s) => s.agora);
    return ret.every((t) => ret.filter((u) => u <= t && t - u < RETENTATIVA_PADRAO.janelaMs).length <= RETENTATIVA_PADRAO.maxPorJanela);
  }), { seed: 20261211, numRuns: 5000 });
});

test('prop: nunca retenta DESCONHECIDA, SESSAO ou FASE_ENCERRADA; nunca passa do limite por minuto', () => {
  fc.assert(fc.property(seqArb, (seq) => rodar(seq).every((s) => {
    if ([C.DESCONHECIDA, C.SESSAO, C.FASE_ENCERRADA].includes(s.categoria) && s.p.acao === 'retentar') return false;
    if ([C.DESCONHECIDA, C.SESSAO].includes(s.categoria) && s.p.acao !== 'pausar') return false;
    if (s.p.acao === 'retentar' && !(s.p.esperaMs > 0 && s.p.esperaMs <= RETENTATIVA_PADRAO.backoffMaxMs * 1.3)) return false;
    return true;
  })), { seed: 20261211, numRuns: 5000 });
});

// ------------------------------------------------------------ integração (Disputa)
function salaRecusando(mensagem) {
  const fila = [{ tipo: 'fase', fase: 'aberta' }, { tipo: 'lance', autor: 'F2', valor: 95 }];
  let fim;
  const enviados = [];
  let espera;
  return {
    enviados,
    proximoEvento: () => (fila.length ? Promise.resolve(fila.shift()) : new Promise((r) => { espera = r; fim = r; })),
    empurrar: (ev) => { if (espera) { const r = espera; espera = null; r(ev); } else fila.push(ev); },
    enviarLance: async (v) => { enviados.push(v); throw Object.assign(new Error(mensagem), { codigo: 'lance', recuperavel: true }); },
    fechar: () => fim?.({ tipo: 'encerrada' }),
  };
}
const esperarAte = async (cond) => { for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 2)); };
const comum = { piso: 90, teto: 100, decremento: 0.01, intervaloMs: 0, esperar: async () => {}, aleatorio: () => 0.5 };

test('Disputa V2 + flag: INTERVALO_VALOR retenta até 3x e então pausa por segurança', async () => {
  const sala = salaRecusando(MENSAGENS_REAIS[0][0]);
  const pausas = []; const classes = [];
  const d = new Disputa({ ...comum, sala, motorV2: true, retentativaV2: true,
    aoPausaSeguranca: (...a) => pausas.push(a), aoRecusaClassificada: (x) => classes.push(x.politica.acao) });
  const rodando = d.iniciar();
  await esperarAte(() => pausas.length);
  // Teto recusado 2x (início + fase), a retentativa relê a sala (lance 95) e recalcula 94,99; o teto de 3 por janela pausa.
  assert.deepEqual(sala.enviados, [100, 100, 94.99, 94.99]);
  assert.deepEqual(classes, ['retentar', 'retentar', 'retentar', 'pausar']);
  assert.equal(d.status, 'paused');
  assert.equal(pausas[0][0], 'tentativas_por_janela');
  d.parar(); await rodando;
});

test('Disputa V2 + flag: recusa DESCONHECIDA pausa na hora, sem retentar', async () => {
  const sala = salaRecusando('Mensagem que nunca vimos');
  const pausas = [];
  const d = new Disputa({ ...comum, sala, motorV2: true, retentativaV2: true, aoPausaSeguranca: (...a) => pausas.push(a) });
  const rodando = d.iniciar();
  await esperarAte(() => pausas.length);
  assert.deepEqual(sala.enviados, [100], 'pausou na primeira recusa');
  assert.equal(d.status, 'paused');
  assert.deepEqual(pausas[0].slice(0, 2), ['recusa_desconhecida', 'DESCONHECIDA']);
  d.parar(); await rodando;
});

test('flag desligada (padrão): recusa segue como antes — sem retentar, sem pausar', async () => {
  for (const motorV2 of [false, true]) {
    const sala = salaRecusando(MENSAGENS_REAIS[0][0]);
    const pausas = [];
    const d = new Disputa({ ...comum, sala, motorV2, aoPausaSeguranca: (...a) => pausas.push(a) });
    const rodando = d.iniciar();
    await esperarAte(() => sala.enviados.length);
    await new Promise((r) => setTimeout(r, 30));
    // Como antes: uma tentativa por avaliação (início, fase aberta, lance 95), nenhuma extra.
    assert.deepEqual(sala.enviados, [100, 100, 94.99], `motorV2=${motorV2}`);
    assert.equal(pausas.length, 0);
    assert.equal(d.status, 'running');
    d.parar(); await rodando;
  }
});
