// Adaptador "ponte" do ROBÔ LOCAL (Compras.gov.br): a sala é lida no computador do
// usuário (Chrome dele, já logado no gov.br) e as leituras chegam ao servidor por
// POST /api/robo-local/leitura. Aqui no servidor nada abre navegador nem faz login.
//
// Lances (Parte 3): o motor decide NO SERVIDOR (travas de sempre); placeBid vira um COMANDO
// que o robô do PC busca (GET /api/robo-local/comando), executa e responde. Cada comando vale
// poucos segundos (validadeMs): lance atrasado nunca sai. Sem "lances" ligado, placeBid recusa.
import { randomBytes } from 'node:crypto';
import * as z from 'zod/v4';
import { ErroAdaptador, PortalAdapter } from './base.js';
import { criarDiferenciador } from './playwright.js';

const FASES = ['aberta', 'prorrogacao', 'desempate', 'negociacao', 'habilitacao', 'encerrada'];

/** Leitura que o robô local manda (já no formato de lerSala, sem o que não é usado). */
export const LeituraLocal = z.object({
  fase: z.enum(FASES).nullable().default(null),
  faseTexto: z.string().max(120).nullable().default(null),
  restanteMs: z.number().int().min(0).max(48 * 3600 * 1000).nullable().default(null),
  lances: z.array(z.object({
    valor: z.number().positive().max(1e12),
    autor: z.string().trim().min(1).max(80),
    porte: z.enum(['me', 'epp', 'demais']).default('demais'),
    nosso: z.boolean(),
  })).max(50).default([]),
  item: z.string().trim().max(20).nullable().default(null),
  // Intervalo mínimo entre lances mostrado na sala (o portal recusa lance que não o respeita).
  intervaloMinimo: z.number().positive().max(1e9).nullable().default(null),
  // Mensagens do pregoeiro lidas no PC (as mais novas; a tela só mostra as que ainda não viu).
  mensagens: z.array(z.object({
    autor: z.string().trim().min(1).max(80),
    texto: z.string().trim().min(1).max(1000),
    hora: z.string().trim().max(40).nullable().default(null),
  })).max(20).default([]),
  aviso: z.string().trim().max(300).nullable().default(null), // ex.: "a sessão do gov.br expirou"
  // Situação do PC: esperando o login no gov.br, logado (fora da sala) ou na sala.
  conexao: z.enum(['sem_login', 'logado', 'na_sala']).nullable().default(null),
});

const TEXTO_CONEXAO = {
  sem_login: 'Robô local ligado. Falta entrar no gov.br no Chrome do robô.',
  logado: 'Robô local logado no gov.br. Abrindo a sala...',
  na_sala: 'Robô local na sala do pregão.',
};

export class PonteLocalAdapter extends PortalAdapter {
  /**
   * @param {object} deps
   * @param {string} deps.portal
   * @param {number} [deps.esperaConexaoMs]  quanto esperar o robô local mandar a 1ª leitura
   * @param {number} [deps.silencioMs]       sem leitura por este tempo = queda
   * @param {number} [deps.intervaloMs]      a cada quanto o servidor olha a última leitura
   */
  constructor({ portal, log, esperaConexaoMs = 15 * 60_000, silencioMs = 45_000, intervaloMs = 1_000, lances = false, limites = null, validadeMs = 8_000, respostaMs = 12_000 }) {
    super({ portal, credencial: null, log });
    Object.assign(this, { esperaConexaoMs, silencioMs, intervaloMs, lances, limites, validadeMs, respostaMs });
    this.ultima = null; // { sala, em }
    this.esperando = [];
    this.avisoPendente = null;
    this.comandos = []; // lances esperando o robô do PC buscar
    this.pendentes = new Map(); // id -> { resolver, rejeitar, relogio }
    this.buscando = []; // robô esperando comando (long-poll)
  }

  async abrir() {}
  async login() {}
  async conferirConta() { return 'ausente'; }

  /** Recebe uma leitura do robô local (já validada por LeituraLocal). */
  receber(leitura, agora = Date.now()) {
    const { restanteMs, aviso, conexao, ...resto } = leitura;
    // Mudou a situação do PC: avisa a tela uma vez (não a cada leitura).
    if (conexao && conexao !== this.conexao) { this.conexao = conexao; if (!aviso) this.avisoPendente = TEXTO_CONEXAO[conexao]; }
    // Esperando login não é leitura da sala: mantém a pessoa avisada sem fingir que a sala chegou.
    if (conexao === 'sem_login' || (conexao === 'logado' && !resto.lances.length && !resto.fase)) {
      this.vivoEm = agora;
      if (aviso) this.avisoPendente = aviso;
      this.entregarAviso();
      return;
    }
    const lances = resto.lances.map((l) => ({ ...l, autor: l.nosso ? 'nos' : l.autor, hora: null }));
    this.ultima = { em: agora, sala: { ...resto, lances, fimEm: restanteMs == null ? null : agora + restanteMs } };
    if (aviso) this.avisoPendente = aviso;
    this.entregarAviso();
    for (const r of this.esperando.splice(0)) r();
  }

  /** Antes da sala (sem watchBids ainda), o aviso vai direto para a tela pela sessão. */
  entregarAviso() {
    if (this.observando || !this.avisoPendente || !this.aoAvisar) return;
    const t = this.avisoPendente; this.avisoPendente = null;
    Promise.resolve(this.aoAvisar(`Robô local: ${t}`)).catch(() => {});
  }

  /** Espera a primeira leitura do robô local (a "entrada na sala" acontece no PC do usuário). */
  async joinAuctionRoom() {
    if (this.ultima && Date.now() - this.ultima.em < this.silencioMs) return;
    let relogio;
    await Promise.race([
      new Promise((r) => { this.esperando.push(r); }),
      new Promise((_, falha) => {
        // Enquanto o robô do PC der sinal de vida (ex.: esperando o login no gov.br), continua esperando.
        const conferir = () => {
          if (this.vivoEm && Date.now() - this.vivoEm < this.silencioMs * 3) { /* folga: entrar na sala leva até ~1 min */ relogio = setTimeout(conferir, this.esperaConexaoMs); return; }
          falha(new ErroAdaptador('O robô local não mandou leitura da sala. Confira se ele está rodando no seu computador e se o Chrome do robô está logado no gov.br.', 'sala'));
        };
        relogio = setTimeout(conferir, this.esperaConexaoMs);
      }),
    ]).finally(() => clearTimeout(relogio));
  }

  async lerSala() {
    if (!this.ultima) throw new ErroAdaptador('Ainda não chegou leitura do robô local.', 'sala');
    return this.ultima.sala;
  }

  watchBids(callback) {
    this.observando = true;
    const novidade = criarDiferenciador(callback);
    let visto = 0;
    const timer = setInterval(() => {
      if (this.avisoPendente) { callback({ tipo: 'aviso', texto: `Robô local: ${this.avisoPendente}` }); this.avisoPendente = null; }
      if (!this.ultima || Date.now() - this.ultima.em > this.silencioMs) {
        clearInterval(timer);
        callback({ tipo: 'queda', motivo: 'O robô local parou de mandar leituras (computador, internet ou Chrome do robô).' });
        return;
      }
      if (this.ultima.em !== visto) {
        visto = this.ultima.em;
        const iv = this.ultima.sala?.intervaloMinimo;
        if (iv && iv !== this.intervaloVisto) { this.intervaloVisto = iv; callback({ tipo: 'intervalo', valor: iv }); }
        novidade(this.ultima.sala);
      }
    }, this.intervaloMs);
    return () => { this.observando = false; clearInterval(timer); };
  }

  /** Lance: vira comando para o robô do PC e espera a resposta (nunca reenvia sozinho). */
  async placeBid(valor, agora = Date.now()) {
    if (!this.lances) throw new ErroAdaptador('Pelo robô local esta sessão está só acompanhando: lances não autorizados.', 'somente_monitorar');
    if (!this.ultima || agora - this.ultima.em > this.silencioMs) throw new ErroAdaptador('O robô local não está respondendo: lance não enviado.', 'lance');
    const id = randomBytes(9).toString('base64url');
    const comando = { id, tipo: 'lance', valor: Number(valor), item: this.ultima.sala?.item ?? null, piso: this.limites?.piso ?? null, teto: this.limites?.teto ?? null, expiraEm: agora + this.validadeMs };
    return new Promise((resolver, rejeitar) => {
      const relogio = setTimeout(() => {
        this.pendentes.delete(id);
        this.comandos = this.comandos.filter((c) => c.id !== id);
        // Sem resposta: NÃO dá para saber se saiu. O motor relê a sala antes de decidir de novo.
        rejeitar(Object.assign(new ErroAdaptador('O robô local não confirmou o lance a tempo. Conferindo a sala antes de decidir de novo.', 'lance'), { recuperavel: true }));
      }, this.respostaMs);
      this.pendentes.set(id, { resolver, rejeitar, relogio });
      this.comandos.push(comando);
      for (const r of this.buscando.splice(0)) r();
    });
  }

  /** Robô do PC: próximo comando (espera até esperaMs se não houver). Comando vencido é descartado. */
  async proximoComando(esperaMs = 20_000, agora = () => Date.now()) {
    // validoPorMs (relativo): o relógio do PC pode estar diferente do servidor.
    const tirar = () => {
      this.comandos = this.comandos.filter((c) => c.expiraEm > agora());
      const c = this.comandos.shift();
      if (!c) return null;
      const { expiraEm, ...resto } = c;
      return { ...resto, validoPorMs: expiraEm - agora() };
    };
    const ja = tirar();
    if (ja || esperaMs <= 0) return ja;
    await new Promise((r) => { const t = setTimeout(r, esperaMs); this.buscando.push(() => { clearTimeout(t); r(); }); });
    return tirar();
  }

  /** Robô do PC: resultado do comando. */
  resultadoComando({ id, ok, erro = null }) {
    const p = this.pendentes.get(id);
    if (!p) return false; // já venceu: o motor já seguiu em frente
    clearTimeout(p.relogio);
    this.pendentes.delete(id);
    if (ok) p.resolver();
    else p.rejeitar(Object.assign(new ErroAdaptador(`O Compras.gov.br não aceitou o lance: ${erro || 'sem detalhe'}`, 'lance'), { recuperavel: true }));
    return true;
  }

  async close() {
    for (const [id, p] of this.pendentes) { clearTimeout(p.relogio); p.rejeitar(new ErroAdaptador('Sessão encerrada.', 'parado')); this.pendentes.delete(id); }
    this.comandos = [];
    for (const r of this.buscando.splice(0)) r();
  }
}
