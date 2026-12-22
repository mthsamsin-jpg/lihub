// SIMULADOR do Vigia do Chat: banco local (PGlite), relógio falso, Telegram e e-mail falsos.
// Não usa internet, não entra em portal e não toca no banco de produção.
//   node scripts/simular-vigia-chat.js
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { COMPRA, LINK, montarBanco } from '../testes/apoio/banco-vigia.js';
import { proximaEspera } from '../src/vigia-chat/adaptadores.js';
import { criarAvisador } from '../src/vigia-chat/avisos.js';
import { criarVigia, horaSP } from '../src/vigia-chat/motor.js';
import { criarRepoVigia } from '../src/vigia-chat/repo.js';

const mudo = { info() {}, aviso() {}, erro() {} };
const MIN = 60_000;

export async function montarPalco() {
  const b = await montarBanco();
  const repo = criarRepoVigia(b.cliente);
  const relogio = { t: Date.now() };
  const agora = () => relogio.t;
  const telegram = { caido: false, enviadas: [], async enviar(chat, texto) { if (this.caido) throw new Error('Telegram respondeu 429.'); this.enviadas.push({ chat, texto, em: relogio.t }); } };
  const emails = [];
  const { org, empresa, usuario } = b.ids.a;
  await repo.salvarContato(org, 'principal', 111);
  await repo.salvarContato(org, 'segundo', 222);
  await repo.salvarConfig(org, { palavras: [], ignorar: [], email_principal: 'a@exemplo.com', email_segundo: 'b@exemplo.com' });
  const vigia = criarVigia({ repo, agora });
  const avisador = criarAvisador({ repo, telegram, enviarEmail: async (m) => { emails.push({ ...m, em: relogio.t }); }, agora, log: mudo });

  return {
    ...b, repo, relogio, telegram, emails, vigia, avisador,
    /** Cada cena começa com um pregão novo e nada enviado. */
    async zerar() {
      await b.db.exec('delete from public.vigia_avisos; delete from public.vigia_mensagens; delete from public.vigia_pregoes;');
      telegram.caido = false; telegram.enviadas.length = 0; emails.length = 0; relogio.t = Date.now();
      this.pregao = await repo.criarPregao({ organizacao_id: org, empresa_id: empresa, portal: 'comprasnet', ref: COMPRA, link: LINK, titulo: 'UASG 998887 · 1/2026', numeros: ['12'], criado_por: usuario });
    },
    msg: (texto, { autor = 'Pregoeiro', hora = horaSP(relogio.t).replace(' às', '') } = {}) => ({ autor, texto, hora }),
    ler: (mensagens, mais = {}) => vigia.receber({ organizacaoId: org, portal: 'comprasnet', ref: COMPRA, naSala: true, chatLido: true, bruto: { mensagens }, ...mais }),
    /** Passa o tempo rodando a fila a cada 5 s, como no servidor. */
    async passar(ms) { const fim = relogio.t + ms; while (relogio.t < fim) { relogio.t += 5_000; await avisador.rodada(); } },
    avisos: () => repo.avisos(org),
  };
}

const citadas = (p) => p.telegram.enviadas.filter((m) => m.chat === 111);
export const CENAS = [
  ['nossa empresa chamada', async (p) => {
    await p.ler([p.msg('ALFA MODELO COMERCIO LTDA, envie a proposta ajustada no prazo de 2 horas.')]);
    await p.avisador.rodada();
    const [a] = await p.avisos();
    assert.equal(a.nivel, 'URGENTE'); assert.equal(citadas(p).length, 1); assert.equal(p.emails.length, 1);
    assert.match(citadas(p)[0].texto, /🔴 URGENTE[\s\S]*Prazo: até \d\d\/\d\d\/\d{4} às \d\d:\d\d/);
  }],
  ['outra empresa chamada: não é urgente', async (p) => {
    await p.ler([p.msg('Beta Exemplo Serviços Ltda, CNPJ 44.555.666/0001-99, envie a proposta ajustada em 2 horas.')]);
    await p.passar(MIN);
    assert.equal((await p.avisos()).length, 0); assert.equal(p.telegram.enviadas.length, 0);
  }],
  ['as duas citadas: urgente', async (p) => {
    await p.ler([p.msg('Beta Exemplo Serviços Ltda e Alfa Modelo Comércio Ltda, enviem os documentos.')]);
    assert.equal((await p.avisos())[0].nivel, 'URGENTE');
  }],
  ['convocação geral, sem citar ninguém: urgente', async (p) => {
    await p.ler([p.msg('Convoco os licitantes para envio da proposta readequada.')]);
    assert.equal((await p.avisos())[0].nivel, 'URGENTE');
  }],
  ['desempate', async (p) => {
    await p.ler([p.msg('Aberto o prazo de desempate para microempresas: 5 minutos.')]);
    assert.equal((await p.avisos())[0].nivel, 'URGENTE');
  }],
  ['suspensão e reabertura: atenção, uma vez só', async (p) => {
    await p.ler([p.msg('Sessão suspensa.')]); await p.passar(2 * MIN);
    await p.ler([p.msg('Sessão reaberta.')]); await p.passar(2 * MIN);
    assert.deepEqual((await p.avisos()).map((a) => a.nivel), ['ATENCAO', 'ATENCAO']); assert.equal(citadas(p).length, 2);
  }],
  ['mensagem repetida em várias leituras: um aviso só', async (p) => {
    const m = p.msg('Alfa Modelo, favor responder.');
    for (let i = 0; i < 5; i += 1) await p.ler([m, m]);
    assert.equal((await p.avisos()).length, 1); assert.equal((await p.repo.mensagens(p.ids.a.org, p.pregao.id)).length, 1);
  }],
  ['sem resposta: repete a cada 60 s, 10 vezes no máximo, e chama o segundo contato em 3 min', async (p) => {
    await p.ler([p.msg('Alfa Modelo, favor responder.')]); await p.avisador.rodada();
    await p.passar(20 * MIN);
    const t = citadas(p).map((m) => m.em);
    assert.equal(t.length, 10);
    for (let i = 1; i < t.length; i += 1) assert.ok(t[i] - t[i - 1] >= MIN && t[i] - t[i - 1] <= MIN + 5_000);
    const segundo = p.telegram.enviadas.filter((m) => m.chat === 222);
    assert.equal(segundo.length, 1); assert.ok(segundo[0].em - t[0] >= 3 * MIN && segundo[0].em - t[0] <= 4 * MIN);
  }],
  ['"Estou vendo" para os avisos', async (p) => {
    await p.ler([p.msg('Alfa Modelo, favor responder.')]); await p.avisador.rodada();
    await p.repo.marcarVisto(p.ids.a.org, p.pregao.id, p.ids.a.usuario, p.relogio.t);
    await p.passar(10 * MIN);
    assert.equal(p.telegram.enviadas.length, 1);
  }],
  ['várias mensagens juntas saem num aviso só', async (p) => {
    await p.ler([p.msg('Alfa Modelo, envie a planilha.'), p.msg('Alfa Modelo, envie o catálogo.'), p.msg('Sessão suspensa.')]);
    await p.avisador.rodada();
    assert.equal(p.telegram.enviadas.length, 1); assert.match(p.telegram.enviadas[0].texto, /planilha[\s\S]*suspensa|catálogo[\s\S]*suspensa/);
  }],
  ['portal fora do ar: VIGIA PAROU DE LER em 60 s', async (p) => {
    await p.ler([]); const boa = p.relogio.t;
    for (let i = 0; i < 5; i += 1) { p.relogio.t += 15_000; await p.ler([], { naSala: false, falha: 'O portal não respondeu.' }); }
    const [a] = await p.avisos();
    assert.equal(a.tipo, 'parou'); assert.equal(a.nivel, 'URGENTE'); assert.ok(a.texto.includes(horaSP(boa)), 'mostra a última leitura boa');
    p.relogio.t += 15_000; await p.ler([]); // voltou: fecha sozinho
    assert.ok((await p.avisos())[0].visto_em);
  }],
  ['sessão expirada: avisa e manda olhar o portal', async (p) => {
    await p.ler([]);
    p.relogio.t += 70_000; await p.ler([], { naSala: false, falha: 'O login no portal expirou.' });
    assert.match((await p.avisos())[0].texto, /VIGIA PAROU DE LER[\s\S]*portal[\s\S]*login no portal expirou/);
  }],
  ['PC desligado: o vigia do vigia avisa sem o servidor', async (p) => {
    p.relogio.t = Date.now() - 5 * MIN; await p.ler([]); p.relogio.t = Date.now(); // último sinal há 5 min
    await p.repo.baterSinal(p.relogio.t);
    assert.equal(await p.repo.conferirSinais(), 1);
    assert.equal(await p.repo.conferirSinais(), 0, 'não repete o aviso aberto');
    const [a] = await p.avisos(); assert.equal(a.tipo, 'sinal'); assert.match(a.texto, /SEM SINAL do robô do PC/);
  }],
  ['servidor de avisos parado: o vigia do vigia percebe', async (p) => {
    await p.ler([]); await p.repo.baterSinal(Date.now() - 5 * MIN);
    assert.equal(await p.repo.conferirSinais(), 1);
    assert.match((await p.avisos())[0].texto, /servidor de avisos parou/);
  }],
  ['erro 429: espera mais, não insiste', async () => {
    assert.equal(proximaEspera({ emSessao: true }), 15_000);
    assert.ok(proximaEspera({ emSessao: true, falhas: 1, status: 429 }) >= 120_000);
    assert.equal(proximaEspera({ emSessao: true, falhas: 1, status: 429, pedirMs: 400_000 }), 400_000);
    assert.ok(proximaEspera({ emSessao: true, falhas: 3 }) > proximaEspera({ emSessao: true, falhas: 1 }));
  }],
  ['Telegram fora do ar: o e-mail sai e a tela mostra a falha', async (p) => {
    p.telegram.caido = true;
    await p.ler([p.msg('Alfa Modelo, favor responder.')]); await p.avisador.rodada();
    const [a] = await p.avisos(); assert.deepEqual(a.canais, { telegram: 'falhou', email: 'ok' });
    p.telegram.caido = false; await p.passar(MIN + 5_000); assert.equal(citadas(p).length, 1, 'tenta de novo na repetição');
  }],
  ['relógio adiantado no portal: pede para conferir o prazo', async (p) => {
    const hora = horaSP(p.relogio.t + 10 * MIN).replace(' às', '');
    await p.ler([p.msg('Alfa Modelo, envie em 30 minutos.', { hora })]);
    assert.match((await p.avisos())[0].texto, /relógio[\s\S]*Confira o prazo no portal/);
  }],
  ['sem o horário do portal: não inventa o prazo', async (p) => {
    await p.ler([p.msg('Alfa Modelo, envie em 30 minutos.', { hora: null })]);
    const [a] = await p.avisos(); assert.match(a.texto, /confira o prazo no portal/);
    assert.equal((await p.repo.mensagens(p.ids.a.org, p.pregao.id))[0].prazo_em, null);
  }],
  ['caiu entre gravar e avisar: a leitura seguinte completa', async (p) => {
    const criar = p.repo.criarAviso; p.repo.criarAviso = async () => { throw new Error('caiu'); };
    const m = p.msg('Alfa Modelo, favor responder.');
    await assert.rejects(p.ler([m])); p.repo.criarAviso = criar;
    await p.ler([m]); assert.equal((await p.avisos()).length, 1);
  }],
  ['pregão que o cliente não cadastrou: nada é guardado', async (p) => {
    const r = await p.vigia.receber({ organizacaoId: p.ids.a.org, portal: 'comprasnet', ref: '99999905000012026', naSala: true, bruto: { mensagens: [p.msg('Alfa Modelo, responda.')] } });
    assert.equal(r.ignorado, 'nao_cadastrado');
    assert.equal((await p.db.query('select count(*)::int n from public.vigia_mensagens')).rows[0].n, 0);
  }],
];

/** Tempo real (relógio de verdade) entre a leitura chegar e o aviso sair, com envio instantâneo. */
export async function medirTempo(p, vezes = 20) {
  const ms = [];
  for (let i = 0; i < vezes; i += 1) {
    await p.zerar();
    const t0 = performance.now();
    await p.ler([p.msg(`Alfa Modelo, favor responder ${i}.`)]); await p.avisador.rodada();
    ms.push(performance.now() - t0);
    assert.equal(citadas(p).length, 1);
  }
  ms.sort((a, b) => a - b);
  return { meio: Math.round(ms[Math.floor(ms.length / 2)]), pior: Math.round(ms.at(-1)) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const p = await montarPalco();
  let falhas = 0;
  for (const [nome, cena] of CENAS) {
    await p.zerar();
    try { await cena(p); console.log(`OK      ${nome}`); } catch (e) { falhas += 1; console.log(`FALHOU  ${nome}: ${e.message}`); }
  }
  const t = await medirTempo(p);
  console.log(`\n${CENAS.length - falhas} de ${CENAS.length} cenas certas. Do texto lido ao aviso enviado: ${t.meio} ms (meio), ${t.pior} ms (pior), sem contar a rede.\nNo uso real some até 15 s: é o intervalo de leitura do robô.`);
  await p.db.close();
  process.exitCode = falhas ? 1 : 0;
}
