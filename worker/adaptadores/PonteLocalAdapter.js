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
import { LINK_DOWNLOAD, VERSAO_MINIMA_LANCES, VERSAO_MINIMA_DUPLA_LEITURA, versaoAtende } from '../robo-local-protocolo.js';
import { validarObservacao, criarWatchdog, WATCHDOG_MS, FASES_ATIVAS, CADEIA_SELETORES } from '../leitura-confiavel.js';
import { validarLanceManual, manualV3Servidor, normalizarFase, VALIDADE_MANUAL_MS, alertaDeFase, lanceUnicoRegistrado } from '../lance-regras.js';

const FASES = ['aberta', 'prorrogacao', 'desempate', 'negociacao', 'habilitacao', 'encerrada'];
// ROBO_LANCE_MANUAL_V3: o robô do PC também manda estas (83/2026: "fechada" derrubava a leitura).
const FASES_V3 = [...FASES, 'fechada', 'aberta_aleatorio', 'aguardando', 'desconhecida'];
/**
 * Fase da leitura. Sem a flag: só FASES (comportamento antigo, fase nova = leitura recusada).
 * Com ROBO_LANCE_MANUAL_V3=1: fase nova/desconhecida NUNCA recusa a leitura: vira null
 * (o receber trata como DESCONHECIDO pelo texto) e as conhecidas seguem.
 */
const FaseLeitura = z.string().max(40).nullable().default(null).superRefine((f, ctx) => {
  if (f == null || FASES.includes(f) || manualV3Servidor()) return;
  ctx.addIssue({ code: 'custom', message: `Invalid option: expected one of ${FASES.map((x) => `"${x}"`).join('|')}` });
}).transform((f) => (f == null || FASES.includes(f) || FASES_V3.includes(f) ? f : null));
const FASES_COM_LANCE = ['aberta', 'prorrogacao'];
// Depois de um lance sem resposta, só vale leitura que chegou pelo menos isto depois do prazo.
const FOLGA_RECONCILIAR_MS = 2_000;

/** Leitura que o robô local manda (já no formato de lerSala, sem o que não é usado). */
export const LeituraLocal = z.object({
  fase: FaseLeitura,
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
  // Conferência da leitura feita no PC (versão 1.4.0+). null = robô antigo, que não confere:
  // em fase de lances isso é tratado como leitura incompleta (DESCONHECIDO, nenhum lance).
  leituraIncompleta: z.boolean().nullable().default(null),
  motivoLeitura: z.string().trim().max(200).nullable().default(null),
  textoBruto: z.string().max(200).nullable().default(null),
  // Mensagens do pregoeiro lidas no PC (as mais novas; a tela só mostra as que ainda não viu).
  mensagens: z.array(z.object({
    autor: z.string().trim().min(1).max(80),
    texto: z.string().trim().min(1).max(1000),
    hora: z.string().trim().max(40).nullable().default(null),
  })).max(20).default([]),
  // Vigia do Chat: true = abriu o chat nesta leitura; false = tentou e não conseguiu; ausente = robô que não informa.
  chatLido: z.boolean().nullable().optional(),
  aviso: z.string().trim().max(300).nullable().default(null), // ex.: "a sessão do gov.br expirou"
  // Situação do PC: esperando o login no gov.br, logado (fora da sala) ou na sala.
  conexao: z.enum(['sem_login', 'logado', 'na_sala']).nullable().default(null),
});

const reais = (v) => Number(v).toFixed(2).replace('.', ',');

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
  constructor({ portal, log, esperaConexaoMs = 15 * 60_000, silencioMs = 45_000, intervaloMs = 1_000, lances = false, limites = null, validadeMs = 8_000, respostaMs = 12_000, leituraV2 = false, proposta = null, faixa = null, executorV2 = false, passoMinimo = 0.01, watchdogMs = null, agora = () => Date.now() }) {
    super({ portal, credencial: null, log });
    Object.assign(this, { esperaConexaoMs, silencioMs, intervaloMs, lances, limites, validadeMs, respostaMs });
    // Etapa 4 (flag, padrão desligada): validação da leitura, watchdog e dupla leitura no PC.
    this.leituraV2 = !!leituraV2;
    this.proposta = proposta;
    this.faixa = faixa; // { minPct, maxPct } do item (padrão 30–150%)
    // Etapa 5 (flag): token de fencing (cresce a cada ponte nova; o PC recusa token menor que o maior
    // já visto) e conferência do valor contra a última leitura + regra (intervalo mínimo).
    this.executorV2 = !!executorV2;
    this.passoMinimo = passoMinimo;
    this.token = Date.now();
    this.watchdog = criarWatchdog({ limiteMs: watchdogMs ?? (lances ? WATCHDOG_MS.lances : WATCHDOG_MS.sombra), agora });
    this.ultimaValida = null; // { melhor, fase } da última leitura válida (coerência)
    this.aoObservacao = null; // sessão: grava a observação na telemetria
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
    // 11/12: "Etapa fechada" = lance final fechado. O robô 1.4.0 a manda como 'prorrogacao': o texto decide.
    if (/etapa fechada|lance final/i.test(resto.faseTexto || '')) resto.fase = 'fechada';
    // V3: aleatório segue como fase aberta para o motor (o texto fica em faseTexto); aguardando e
    // desconhecida não são fase de lance (null -> pelo texto, DESCONHECIDO se houver lances).
    if (manualV3Servidor()) {
      const fn = normalizarFase(resto.fase, resto.faseTexto);
      const outros = resto.lances.filter((l) => !l.nosso).map((l) => l.valor);
      const alerta = alertaDeFase(this.faseV3, fn, { piso: this.limites?.piso, melhor: outros.length ? Math.min(...outros) : null });
      if (fn !== this.faseV3) { this.faseV3 = fn; if (alerta) this.avisoPendente = alerta; }
      if (!this.lanceFechadoDado && fn === 'fechada' && lanceUnicoRegistrado(`${resto.textoBruto || ''} ${resto.aviso || aviso || ''}`)) {
        this.lanceFechadoDado = true;
        this.avisoPendente = '✔ LANCE ÚNICO REGISTRADO na etapa fechada.';
      }
      if (resto.fase === 'aberta_aleatorio') resto.fase = 'aberta';
      else if (resto.fase === 'aguardando' || resto.fase === 'desconhecida') resto.fase = null;
    }
    // Fase com texto que o robô não reconhece: nunca é tratada como fase de lance (DESCONHECIDO).
    if (resto.fase == null && String(resto.faseTexto || '').trim() && !resto.leituraIncompleta && (resto.lances || []).length) {
      resto.leituraIncompleta = true;
      resto.motivoLeitura = `fase não reconhecida na sala: "${String(resto.faseTexto).slice(0, 60)}"`;
    }
    if (resto.leituraIncompleta == null) {
      const emLance = FASES_COM_LANCE.includes(resto.fase);
      resto.leituraIncompleta = emLance;
      resto.motivoLeitura = emLance ? 'o robô do seu PC é de uma versão que não confere a leitura da sala: baixe a versão nova' : null;
    }
    if (this.leituraV2) this.validarV2(resto, lances, agora);
    this.ultima = { em: agora, sala: { ...resto, lances, fimEm: restanteMs == null ? null : agora + restanteMs } };
    this.reconciliar(agora);
    if (aviso) this.avisoPendente = aviso;
    this.entregarAviso();
    for (const r of this.esperando.splice(0)) r();
  }

  /**
   * Etapa 4: confere a leitura (formato BR, > 0, coerência, faixa plausível). Leitura sem
   * confiança alta vira INCOMPLETA (-> DESCONHECIDO, nenhum lance). Registra a observação.
   */
  validarV2(resto, lances, agora) {
    const melhorLance = lances.length ? Math.min(...lances.map((l) => l.valor)) : null;
    const textoMelhor = /melhor="([^"]*)"/.exec(resto.textoBruto || '')?.[1] ?? null;
    const sel = CADEIA_SELETORES[this.portal]?.[resto.fase]?.seletores?.melhor ?? (FASES_ATIVAS.includes(resto.fase) ? null : '-');
    const v = resto.leituraIncompleta
      ? { confianca: 'nula', motivo: resto.motivoLeitura || 'leitura incompleta', valor: null }
      : validarObservacao({ textoMelhor, melhor: melhorLance, fase: resto.fase ?? null, seletor: sel, em: agora },
        { portal: this.portal, ultimoMelhor: this.ultimaValida?.melhor ?? null, ultimaFase: this.ultimaValida?.fase ?? null, proposta: this.proposta, teto: this.limites?.teto ?? null, faixaMinPct: this.faixa?.minPct, faixaMaxPct: this.faixa?.maxPct });
    if (v.confianca !== 'alta' && !v.pendenteCaptura) {
      resto.leituraIncompleta = true;
      resto.motivoLeitura = v.categoria === 'faixa' ? v.motivo : `leitura não confiável: ${v.motivo}`;
    } else {
      this.watchdog.valida(agora); // (inclui fase PENDENTE_CAPTURA com valor válido: o automático segue bloqueado à parte)
      if (FASES_ATIVAS.includes(resto.fase)) this.ultimaValida = { melhor: v.valor, fase: resto.fase };
    }
    this.aoObservacao?.({ texto_bruto_lido: resto.textoBruto ?? null, seletor_usado: sel, fase_sala: resto.fase ?? null, confianca: v.confianca, motivo: v.motivo, valor_lido: v.valor, ts: new Date(agora).toISOString() });
  }

  /** Passo exigido: o intervalo mínimo lido na sala ou o "Cobrir por" do item (o maior). */
  passoDaRegra() { return Math.max(Number(this.ultima?.sala?.intervaloMinimo) || 0, Number(this.passoMinimo) || 0.01); }
  nossoAtual() { const n = (this.ultima?.sala?.lances || []).filter((l) => l.nosso).map((l) => l.valor); return n.length ? Math.min(...n) : null; }

  /**
   * Etapa 5: o valor precisa bater com a ÚLTIMA leitura + a regra (IN 73/2022, art. 21 §2º):
   * pelo menos 1 passo abaixo do melhor valor e abaixo do nosso último lance.
   */
  conferirValorV2(valor) {
    const c = (v) => Math.round(Number(v) * 100);
    const { piso, teto } = this.limites || {};
    if (piso == null || teto == null || !(valor > 0) || c(valor) < c(piso) || c(valor) > c(teto)) {
      throw new ErroAdaptador(`Trava na ponte: R$ ${reais(valor)} fora do piso/teto. Lance não enviado.`, 'trava');
    }
    const passo = this.passoDaRegra();
    const outros = (this.ultima?.sala?.lances || []).filter((l) => !l.nosso).map((l) => l.valor);
    const melhor = outros.length ? Math.min(...outros) : null;
    const nosso = this.nossoAtual();
    const ref = [melhor, nosso].filter((v) => v != null);
    const limite = ref.length ? Math.min(...ref) : null;
    if (limite != null && c(valor) > c(limite) - c(passo)) {
      throw Object.assign(new ErroAdaptador(`Executor: R$ ${reais(valor)} não respeita a última leitura (melhor/nosso R$ ${reais(limite)}, passo R$ ${reais(passo)}). Lance não enviado.`, 'regra'), { recuperavel: true });
    }
  }

  /**
   * ROBO_LANCE_MANUAL_V3: lance MANUAL confirmado pela pessoa. Regra única (lance-regras.js):
   * piso/teto; nas fases abertas basta ficar 1 intervalo abaixo do NOSSO último (intermediário
   * vale); na fechada, 1 lance só. Não exige cobrir o melhor: quem decide é a pessoa.
   */
  conferirManualV3(valor) {
    const sala = this.ultima?.sala || {};
    const outros = (sala.lances || []).filter((l) => !l.nosso).map((l) => l.valor);
    const fase = normalizarFase(sala.fase, sala.faseTexto);
    const r = validarLanceManual({
      fase, valor, meuUltimo: this.nossoAtual(), melhor: outros.length ? Math.min(...outros) : null,
      piso: this.limites?.piso ?? null, teto: this.limites?.teto ?? null,
      regras: { intervalo: this.passoDaRegra(), lanceFechadoDado: fase === 'fechada' && !!this.lanceFechadoDado },
    });
    this.ultimaRegraManual = r;
    if (!r.ok) {
      const sug = r.sugestao != null ? ` Sugestão: R$ ${reais(r.sugestao)}.` : '';
      throw Object.assign(new ErroAdaptador(`Lance não enviado: ${r.motivo}${sug}`, 'regra'), { recuperavel: true, sugestao: r.sugestao });
    }
    return r;
  }

  /** Versão do robô do PC (cabeçalho): abaixo da 1.4.0 avisa a tela uma vez (só SOMBRA). */
  registrarVersao(versao) {
    if (this.versaoRobo === versao) return;
    this.versaoRobo = versao || null;
    if (!versaoAtende(versao, VERSAO_MINIMA_LANCES)) {
      this.avisoPendente = `robô do seu PC DESATUALIZADO (versão ${versao || 'antiga'}): só SOMBRA. Para lances, baixe a ${VERSAO_MINIMA_LANCES}: ${LINK_DOWNLOAD}`;
      this.entregarAviso();
    }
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
      // Etapa 4: fase ativa sem leitura válida há mais de X -> leitura incompleta (DESCONHECIDO).
      if (this.leituraV2 && !this.watchdogDisparou && this.watchdog.estourou(this.ultima.sala?.fase)) {
        this.watchdogDisparou = true;
        const s = Math.round(this.watchdog.silencioMs() / 1000);
        this.ultima = { ...this.ultima, sala: { ...this.ultima.sala, leituraIncompleta: true, motivoLeitura: `watchdog: nenhuma leitura válida há ${s} s em fase de lances` } };
        novidade(this.ultima.sala);
        return;
      }
      if (this.ultima.em !== visto) {
        if (!this.ultima.sala?.leituraIncompleta) this.watchdogDisparou = false;
        visto = this.ultima.em;
        // BLL (Etapa C): batimento de leitura viva a cada 5 s -> robo_sessoes.atualizado_em -> painel.
        if (this.portal === 'bll' && this.ultima.em - (this.batimentoEm || 0) >= 5000) { this.batimentoEm = this.ultima.em; callback({ tipo: 'batimento', em: this.ultima.em }); }
        const iv = this.ultima.sala?.intervaloMinimo;
        if (iv && iv !== this.intervaloVisto) { this.intervaloVisto = iv; callback({ tipo: 'intervalo', valor: iv }); }
        novidade(this.ultima.sala);
      }
    }, this.intervaloMs);
    return () => { this.observando = false; clearInterval(timer); };
  }

  /** Lance: vira comando para o robô do PC e espera a resposta (nunca reenvia sozinho). */
  async placeBid(valor, agora = Date.now(), { manual = false } = {}) {
    if (!this.lances) throw new ErroAdaptador('Pelo robô local esta sessão está só acompanhando: lances não autorizados.', 'somente_monitorar');
    if (!this.ultima || agora - this.ultima.em > this.silencioMs) throw new ErroAdaptador('O robô local não está respondendo: lance não enviado.', 'lance');
    // Resultado do lance anterior desconhecido: NUNCA envia de novo antes de reler a sala.
    if (this.incerto) {
      throw Object.assign(new ErroAdaptador(`O lance anterior de R$ ${reais(this.incerto.valor)} ficou sem resposta: aguardando uma nova leitura da sala para saber se ele saiu. Nenhum lance novo até lá.`, 'reconciliando'), { recuperavel: true });
    }
    if (this.ultima.sala?.leituraIncompleta) {
      throw Object.assign(new ErroAdaptador(`Leitura da sala incompleta (${this.ultima.sala.motivoLeitura || 'sem detalhe'}): lance não enviado.`, 'leitura_falhando'), { recuperavel: true });
    }
    if (this.leituraV2 && !versaoAtende(this.versaoRobo, VERSAO_MINIMA_DUPLA_LEITURA)) {
      throw Object.assign(new ErroAdaptador(`Leitura V2 ligada: o robô do seu PC (versão ${this.versaoRobo || 'antiga'}) não faz a dupla leitura antes do clique. Lance não enviado (precisa da ${VERSAO_MINIMA_DUPLA_LEITURA}).`, 'leitura_falhando'), { recuperavel: true });
    }
    const v3 = manual && manualV3Servidor();
    if (v3) this.conferirManualV3(Number(valor));
    else if (this.executorV2) this.conferirValorV2(Number(valor));
    const id = randomBytes(9).toString('base64url');
    const melhorAgora = (this.ultima.sala?.lances || []).length ? Math.min(...this.ultima.sala.lances.map((l) => l.valor)) : null;
    const comando = { id, tipo: 'lance', valor: Number(valor), item: this.ultima.sala?.item ?? null, piso: this.limites?.piso ?? null, teto: this.limites?.teto ?? null, expiraEm: agora + (v3 ? Math.max(this.validadeMs, VALIDADE_MANUAL_MS) : this.validadeMs),
      ...(v3 ? { manual: true } : {}),
      ...(this.leituraV2 ? { duplaLeitura: true, esperadoMelhor: melhorAgora } : {}),
      ...(this.executorV2 ? { token: this.token, passo: this.passoDaRegra(), nossoAtual: this.nossoAtual() } : {}) };
    return new Promise((resolver, rejeitar) => {
      const relogio = setTimeout(() => {
        this.pendentes.delete(id);
        this.comandos = this.comandos.filter((c) => c.id !== id);
        // Sem resposta: NÃO dá para saber se saiu. Trava novos lances até chegar uma leitura nova
        // (reconciliar). O comando expirado é descartado e o PC também recusa comando vencido.
        this.incerto = { valor: Number(valor), desde: Date.now() };
        rejeitar(Object.assign(new ErroAdaptador('O robô local não confirmou o lance a tempo. Conferindo a sala antes de decidir de novo.', 'lance'), { recuperavel: true }));
      }, this.respostaMs);
      this.pendentes.set(id, { resolver, rejeitar, relogio, fechado: v3 && this.ultimaRegraManual?.classe === 'fechado' });
      this.comandos.push(comando);
      for (const r of this.buscando.splice(0)) r();
    });
  }

  /**
   * Lance sem resposta: a primeira leitura que chega depois do prazo (com folga) diz se ele
   * consta na sala. Só então novos lances voltam a ser permitidos.
   */
  reconciliar(agora = Date.now()) {
    if (!this.incerto || agora - this.incerto.desde < FOLGA_RECONCILIAR_MS) return;
    const { valor } = this.incerto;
    this.incerto = null;
    const consta = (this.ultima?.sala?.lances || []).some((l) => l.nosso && Math.round(l.valor * 100) === Math.round(valor * 100));
    this.ultimaReconciliacao = { valor, consta, em: agora };
    this.avisoPendente = consta
      ? `o lance de R$ ${reais(valor)} que ficou sem resposta CONSTA na sala (saiu).`
      : `o lance de R$ ${reais(valor)} que ficou sem resposta NÃO consta na sala (não saiu). O robô decide de novo com a sala relida.`;
  }

  /** Robô do PC: próximo comando (espera até esperaMs se não houver). Comando vencido é descartado. */
  async proximoComando(esperaMs = 20_000, agora = () => Date.now()) {
    // validoPorMs (relativo): o relógio do PC pode estar diferente do servidor.
    const tirar = () => {
      this.comandos = this.comandos.filter((c) => c.expiraEm > agora());
      // Etapa 5: a sala ficou sem leitura confiável (DESCONHECIDO) depois do comando: ele não vai ao PC.
      if (this.executorV2 && this.comandos.length && this.ultima?.sala?.leituraIncompleta) {
        this.cancelarComandos('Comando descartado: a leitura da sala ficou incompleta (DESCONHECIDO) antes de ir ao PC. Lance não enviado.');
        return null;
      }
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
    if (ok) { if (p.fechado) this.lanceFechadoDado = true; p.resolver(); }
    // Dupla leitura do PC divergiu: não é recusa do portal, é bloqueio nosso (relê e decide de novo).
    else if (/^LEITURA_DIVERGENTE:/.test(String(erro))) p.rejeitar(Object.assign(new ErroAdaptador(`Dupla leitura no PC: ${String(erro).replace(/^LEITURA_DIVERGENTE:\s*/, '')}. Lance não enviado.`, 'leitura_falhando'), { recuperavel: true }));
    else p.rejeitar(Object.assign(new ErroAdaptador(`O Compras.gov.br não aceitou o lance: ${erro || 'sem detalhe'}`, 'lance'), { recuperavel: true }));
    return true;
  }

  /**
   * Cancela os lances que o PC ainda NÃO buscou (pausa / PARAR TUDO). Um comando já entregue
   * ao PC não volta: lá ele só sai dentro da validade (8 s) e com piso/teto conferidos.
   * @returns {number} quantos foram cancelados
   */
  cancelarComandos(motivo = 'Cancelado.') {
    this.pararPedido = Date.now(); // BLL (Etapa C): o PC vê "parar" na resposta da leitura e trava os lances locais
    const ids = this.comandos.map((c) => c.id);
    this.comandos = [];
    for (const id of ids) {
      const p = this.pendentes.get(id);
      if (!p) continue;
      clearTimeout(p.relogio);
      this.pendentes.delete(id);
      // Recuperável: a pausa não deve derrubar a sessão (o motor já está pausado e não tenta de novo).
      p.rejeitar(Object.assign(new ErroAdaptador(motivo, 'parado'), { recuperavel: true }));
    }
    return ids.length;
  }

  async close() {
    for (const [id, p] of this.pendentes) { clearTimeout(p.relogio); p.rejeitar(new ErroAdaptador('Sessão encerrada.', 'parado')); this.pendentes.delete(id); }
    this.comandos = [];
    for (const r of this.buscando.splice(0)) r();
  }
}
