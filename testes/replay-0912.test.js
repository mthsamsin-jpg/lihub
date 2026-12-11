// Etapa 9: replay do pregão de 09/12/2026 (UASG 380119 60/2026, item 31, Compras.gov.br, robô do PC)
// com as flags novas LIGADAS, e quedas da ponte e do servidor. Sequência tirada do auction_live_bids
// 313–346 (só fase/valores; sem nomes, CNPJ ou textos do portal):
//   12:25 fase aberta, só o NOSSO valor (16,00) lido -> o robô antigo achou "ninguém deu lance";
//   12:32 prorrogação, melhor 15,95 -> 2 recusas "intervalo mínimo";
//   12:34 itens encerrados (janela do portal).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { salaDoItem } from '../worker/adaptadores/ComprasnetAdapter.js';
import { LeituraLocal, PonteLocalAdapter } from '../worker/adaptadores/PonteLocalAdapter.js';
import { SessaoReal } from '../worker/sessao.js';
import { executarLance, paraLeitura } from '../worker/robo-local.js';

const esperar = (ms) => new Promise((r) => { setTimeout(r, ms); });
const brl = (v) => (v == null ? '' : `R$ ${Number(v).toFixed(4).replace('.', ',')}`);

async function cenario(passos, { silencioMs = 10_000, watchdogMs = 5_000 } = {}) {
  const antes = { l: process.env.ROBO_LEITURA_V2, e: process.env.ROBO_EXECUTOR_V2 };
  process.env.ROBO_LEITURA_V2 = '1'; process.env.ROBO_EXECUTOR_V2 = '1';
  const feed = []; const comandos = [];
  try {
    const ponte = new PonteLocalAdapter({ portal: 'comprasnet', lances: true, limites: { piso: 13, teto: 16 }, leituraV2: true, executorV2: true, passoMinimo: 0.05, proposta: 16, intervaloMs: 40, silencioMs, watchdogMs, esperaConexaoMs: 2_000 });
    ponte.registrarVersao('1.5.0');
    const sessao = new SessaoReal({
      sessao: { id: 'replay', modo: 'lances', confirmar_cada_lance: false, pregao_ref: 'UASG 380119 60/2026', lote_ref: '31' },
      item: { teto: 16, piso: 13, custo: 10, decremento: 0.05, intervaloSeg: 0, nossoPorte: 'me', fugirEmpate: false },
      adaptador: ponte, gravar: async (ev) => { feed.push(ev); },
      atualizarSessao: async () => {}, atualizarItem: async () => {}, log: { erro() {}, info() {} },
    });
    const iniciando = sessao.iniciar();
    for (const p of passos) {
      if (p.silencio) { await esperar(p.silencio); continue; }
      const linhas = [{ item: '31', descricao: 'Item 31', restanteMs: 60_000, podeDarLance: p.fase !== 'encerrada', intervaloMinimo: p.intervalo ?? null, faseTexto: p.faseTexto, fase: p.fase, melhorLance: p.melhor ?? null, nossoLance: p.nosso, textoBruto: `melhor="${brl(p.melhor)}" nosso="${brl(p.nosso)}"` }];
      ponte.receber(LeituraLocal.parse(paraLeitura(salaDoItem(linhas, '31'), null, Date.now(), 'na_sala')));
      await esperar(p.ms ?? 300);
      for (let c = await ponte.proximoComando(0); c; c = await ponte.proximoComando(0)) {
        comandos.push(c);
        ponte.resultadoComando({ id: c.id, ok: false, erro: p.recusa || 'Envio de lance não permitido: O Lance Ofertado deve atender ao Intervalo Mínimo' });
      }
    }
    await sessao.encerrar('fim do replay');
    await Promise.race([iniciando, esperar(1500)]);
  } finally {
    for (const [k, v] of [['ROBO_LEITURA_V2', antes.l], ['ROBO_EXECUTOR_V2', antes.e]]) { if (v == null) delete process.env[k]; else process.env[k] = v; }
  }
  return { feed, comandos };
}

test('replay 09/12: fase aberta só com o NOSSO valor não gera lance; prorrogação cobre com o intervalo; encerrado para', async () => {
  const { feed, comandos } = await cenario([
    { fase: 'aberta', faseTexto: 'Aberto para lances', melhor: null, nosso: 16 },
    { fase: 'aberta', faseTexto: 'Aberto para lances', melhor: null, nosso: 16 },
    { fase: 'prorrogacao', faseTexto: 'Prorrogação', melhor: 15.95, nosso: 16, intervalo: 0.05, ms: 600 },
    { fase: 'encerrada', faseTexto: 'Encerrado', melhor: 15.95, nosso: 16 },
  ]);
  const textos = feed.map((e) => e.texto || '').join('\n');
  assert.doesNotMatch(textos, /Ninguém mais deu lance/, 'o erro de 09/12 (achar que ninguém deu lance) não se repete');
  assert.ok(comandos.length >= 1, 'na prorrogação o robô decide cobrir 15,95');
  assert.ok(/DESCONHECIDO|PENDENTE/.test(textos) || feed.some((e) => e.tipo === 'alerta'), 'fase aberta sem melhor valor = leitura incompleta avisada');
  for (const c of comandos) {
    assert.ok(Math.round(c.valor * 100) <= Math.round((15.95 - 0.05) * 100), `lance ${c.valor} cobre 15,95 com o intervalo mínimo`);
    assert.ok(c.valor >= 13 && c.valor <= 16);
    assert.ok(c.token > 0 && c.duplaLeitura === true);
  }
});

test('queda da PONTE (PC parou de mandar leitura): nenhum comando sai durante o silêncio', async () => {
  const { feed, comandos } = await cenario([
    { fase: 'prorrogacao', faseTexto: 'Prorrogação', melhor: 15.95, nosso: 15.9, intervalo: 0.05 },
    { silencio: 900 },
  ], { silencioMs: 400, watchdogMs: 300 });
  assert.equal(comandos.length, 0, 'somos o melhor e depois silêncio: nada a enviar');
  assert.ok(feed.some((e) => /parou de mandar leituras|reconect|watchdog/i.test(e.texto || '')), 'queda/watchdog avisada');
});

test('queda do SERVIDOR: comando velho (atrasado) ou de antes do reinício é recusado no PC', async () => {
  const adaptador = { itemAlvo: '31', async placeBid() { throw new Error('não deveria clicar'); } };
  const fencing = { maior: 0 };
  const base = { tipo: 'lance', valor: 15.9, item: '31', piso: 13, teto: 16, passo: 0.05 };
  // servidor novo (token maior) já falou com o PC; um comando do servidor antigo chega depois:
  const novo = await executarLance({ ...adaptador, async placeBid() {} }, { ...base, id: 'n', token: 2000, validoPorMs: 8000 }, { naSala: true, recebido: Date.now(), fencing });
  assert.equal(novo.ok, true);
  const velho = await executarLance(adaptador, { ...base, id: 'v', token: 1000, validoPorMs: 8000 }, { naSala: true, recebido: Date.now(), fencing });
  assert.match(velho.erro, /token antigo/);
  // comando que ficou parado durante a queda (validade 8 s vencida):
  const atrasado = await executarLance(adaptador, { ...base, id: 'a', token: 3000, validoPorMs: 8000 }, { naSala: true, recebido: Date.now() - 9000, fencing });
  assert.match(atrasado.erro, /vencido/);
});
