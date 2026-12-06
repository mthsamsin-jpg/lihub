// Adaptador "ponte" do ROBÔ LOCAL (Compras.gov.br): a sala é lida no computador do
// usuário (Chrome dele, já logado no gov.br) e as leituras chegam ao servidor por
// POST /api/robo-local/leitura. Aqui no servidor nada abre navegador nem faz login.
//
// Só acompanha: placeBid SEMPRE recusa (o lance pelo robô local não foi autorizado).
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
  constructor({ portal, log, esperaConexaoMs = 15 * 60_000, silencioMs = 45_000, intervaloMs = 1_000 }) {
    super({ portal, credencial: null, log });
    Object.assign(this, { esperaConexaoMs, silencioMs, intervaloMs });
    this.ultima = null; // { sala, em }
    this.esperando = [];
    this.avisoPendente = null;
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
    this.ultima = { em: agora, sala: { ...resto, lances, mensagens: [], fimEm: restanteMs == null ? null : agora + restanteMs } };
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
          if (this.vivoEm && Date.now() - this.vivoEm < this.silencioMs) { relogio = setTimeout(conferir, this.esperaConexaoMs); return; }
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
      if (this.ultima.em !== visto) { visto = this.ultima.em; novidade(this.ultima.sala); }
    }, this.intervaloMs);
    return () => { this.observando = false; clearInterval(timer); };
  }

  async placeBid() {
    throw new ErroAdaptador('Pelo robô local o Compras.gov.br está só acompanhando: lances não autorizados.', 'somente_monitorar');
  }

  async close() {}
}
