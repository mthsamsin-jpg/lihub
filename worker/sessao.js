// Uma sessão do robô num pregão REAL: adaptador do portal + motor de lances.
//
//   adaptador.watchBids  ->  eventos  ->  gravar (auction_live_bids -> Realtime -> tela)
//                                     ->  SalaReal  ->  Disputa (motor, mesmo do navegador)
//   Disputa decide cobrir  ->  SalaReal.enviarLance  ->  TRAVA de novo  ->  adaptador.placeBid
//
// Modo "monitorar" = SOMBRA (Etapa 0.5): lê a sala, o motor DECIDE e registra "daria lance de
//   R$ X" no feed, mas NADA é enviado (SalaReal recusa com o código 'sombra').
// Modo "lances": o motor cobre a praça respeitando teto, custo e piso.
// A trava do prejuízo zero é conferida 3 vezes: no motor (decidir), aqui
// (antes do placeBid) e no banco (gatilho robo_conferir_lance em robo_itens).
//
// Alta performance:
//   - a sala chega por MutationObserver (adaptador), em milissegundos;
//   - sniper: com sniperSeg no item, o motor segura o lance até os segundos finais,
//     descontando a latência medida aqui a cada envio;
//   - auto-healing: queda da página, do navegador ou da sessão do portal faz a
//     sessão pausar o motor, reconectar (com espera crescente) e retomar.
//   - preditivo: cada lance alimenta o perfil dos concorrentes e a previsão do
//     fechamento; mudanças relevantes viram alerta no feed e por e-mail. No fim,
//     o fechamento e os perfis vão para o histórico (base das próximas previsões).
import { Disputa, centavos, decidir } from '../src/robo/motor.js';
import { MonitorPreditivo } from '../src/robo/analise.js';
import { ErroAdaptador } from './adaptadores/base.js';
import { TELEMETRIA_NULA } from './telemetria.js';
import { classificarRecusa, regrasDoItem } from '../src/robo/regras.js';
import { manualV3Servidor, LIMITE_MANUAL_POR_MIN } from './lance-regras.js';

// Etapa 2: motor V2 só com ROBO_MOTOR_V2=1 (padrão: desligado, decide o motor antigo).
// Em SOMBRA, os dois motores rodam juntos e a divergência vai para a telemetria
// (desliga com ROBO_COMPARAR_MOTORES=0). Nada disso envia lance.
const env = (n) => globalThis.process?.env?.[n];
export const flagsMotor = (modo) => ({
  motorV2: env('ROBO_MOTOR_V2') === '1',
  compararMotores: modo !== 'lances' && env('ROBO_COMPARAR_MOTORES') !== '0',
  // Etapa 3: recusa classificada + retentativa C4 (só com o motor V2). Padrão: desligada.
  retentativaV2: env('ROBO_RETENTATIVA_V2') === '1',
});
// Etapa 4: leitura confiável (validação, watchdog, dupla leitura no PC, alerta de layout). Padrão: desligada.
export const leituraV2Ligada = () => env('ROBO_LEITURA_V2') === '1';
// Etapa 5: executor idempotente (estado, limite por minuto, fencing, valor x leitura). Padrão: desligado.
export const executorV2Ligado = () => env('ROBO_EXECUTOR_V2') === '1';
export const ESTADOS_ENVIO = Object.freeze({ automatico: ['OBSERVANDO'], manual: ['OBSERVANDO', 'ACAO_HUMANA', 'NO_PISO'] });
export const LANCES_POR_MINUTO_PADRAO = 6;
/** "Nenhum item lido" com a sala aberta = nenhum seletor casou: provável mudança de layout do portal. */
export const pareceLayoutMudou = (motivo) => /nenhum item lido na tela/i.test(String(motivo || ''));

const BLOQUEIOS = ['trava', 'leitura_falhando', 'reconciliando', 'parado', 'somente_monitorar', 'estado', 'limite_minuto', 'regra'];

/** Ponte entre o adaptador (que empurra eventos) e o motor (que puxa com proximoEvento). */
export class SalaReal {
  constructor({ adaptador, piso, teto, modo, leituraOk = () => true, sombra = false, executorV2 = false, estado = () => 'OBSERVANDO', maxLancesMinuto = null, agora = () => Date.now() }) {
    // Etapa 5 (flag): o executor confere o estado do item e o limite de lances por minuto.
    Object.assign(this, { executorV2, estadoAtual: estado, maxLancesMinuto: maxLancesMinuto ?? LANCES_POR_MINUTO_PADRAO, agoraFn: agora });
    this.enviosRecentes = [];
    Object.assign(this, { adaptador, piso, teto, modo, leituraOk, sombra });
    this.fila = [];
    this.espera = null;
    this.aberta = true;
    this.latenciaMs = 0; // média móvel do tempo que o portal leva para aceitar um lance
    this.coalescer = true; // o motor decide só depois de processar a leitura inteira (fase + lances)
  }

  empurrar(ev) {
    if (!this.aberta) return;
    if (this.espera) { const r = this.espera; this.espera = null; r(ev); } else this.fila.push(ev);
  }

  async proximoEvento() {
    if (this.fila.length) return this.fila.shift();
    if (!this.aberta) return { tipo: 'encerrada' };
    return new Promise((r) => { this.espera = r; });
  }

  /** Um lance por vez na sala: o lance manual do operador e o do robô nunca saem juntos. */
  enviarLance(valor, { manual = false } = {}) {
    const vez = (this.filaEnvio || Promise.resolve()).catch(() => {}).then(async () => {
      const inicio = Date.now();
      try {
        await this.enviarAgora(valor, { manual });
        this.aoTentativa?.({ valor, ok: true, latenciaMs: Date.now() - inicio });
      } catch (e) {
        this.aoTentativa?.({ valor, ok: false, erro: e, latenciaMs: Date.now() - inicio });
        throw e;
      }
    });
    this.filaEnvio = vez;
    return vez;
  }

  async enviarAgora(valor, { manual = false } = {}) {
    if (!this.aberta) throw new ErroAdaptador('O robô foi parado: nenhum lance é enviado depois do "Parar".', 'parado');
    // SOMBRA: a decisão é registrada, mas o lance NUNCA sai (antes de qualquer outra conferência).
    if (this.sombra) throw Object.assign(new ErroAdaptador(`Modo SOMBRA: lance de R$ ${Number(valor).toFixed(2).replace('.', ',')} NÃO enviado (só registro).`, 'sombra'), { recuperavel: true });
    if (this.modo !== 'lances') throw new ErroAdaptador('Sessão só de monitoramento: nenhum lance é enviado.', 'somente_monitorar');
    // Nunca lance com a leitura da sala falhando (o robô estaria "às cegas").
    if (!this.leituraOk()) {
      // Não derruba a sessão: o motor decide de novo quando a sala voltar a ser lida.
      throw Object.assign(new ErroAdaptador('A leitura da sala está falhando: lance não enviado até a sala ser lida de novo.', 'leitura_falhando'), { recuperavel: true });
    }
    const v = centavos(valor);
    // TRAVA (2ª conferência): nunca abaixo do piso nem acima do teto.
    if (v == null || v < centavos(this.piso) || v > centavos(this.teto)) {
      throw new ErroAdaptador(`Trava: lance de ${valor} fora do intervalo entre o piso (${this.piso}) e o teto (${this.teto}).`, 'trava');
    }
    if (this.executorV2) {
      const estado = this.estadoAtual();
      const ok = (manual ? ESTADOS_ENVIO.manual : ESTADOS_ENVIO.automatico).includes(estado);
      if (!ok) throw Object.assign(new ErroAdaptador(`Executor: item em ${estado}, lance ${manual ? 'manual' : 'automático'} não permitido agora.`, 'estado'), { recuperavel: true });
      const agora = this.agoraFn();
      // V3: o lance manual tem limite próprio (20/min), separado do automático.
      const v3 = manual && manualV3Servidor();
      const lista = v3 ? 'enviosManuais' : 'enviosRecentes';
      const max = v3 ? LIMITE_MANUAL_POR_MIN : this.maxLancesMinuto;
      this[lista] = (this[lista] || []).filter((t) => agora - t < 60_000);
      if (this[lista].length >= max) {
        throw Object.assign(new ErroAdaptador(`Executor: limite de ${max} lances ${v3 ? 'manuais ' : ''}por minuto neste item atingido. Lance não enviado.`, 'limite_minuto'), { recuperavel: true });
      }
      this[lista].push(agora);
    }
    const inicio = Date.now();
    try {
      await this.adaptador.placeBid(valor, undefined, { manual });
    } catch (e) {
      // O portal recusou ESTE lance (praça mudou, intervalo mínimo...) ou o botão mudou
      // de lugar: a sessão continua e decide de novo no próximo evento.
      if (e?.codigo === 'lance' || e?.codigo === 'seletor_quebrado') e.recuperavel = true;
      throw e;
    }
    const ms = Date.now() - inicio;
    this.latenciaMs = this.latenciaMs ? Math.round(this.latenciaMs * 0.7 + ms * 0.3) : ms;
  }

  fechar() {
    this.aberta = false;
    if (this.espera) { const r = this.espera; this.espera = null; r({ tipo: 'encerrada' }); }
  }
}

/** Piso efetivo do item (piso informado ou custo + margem mínima, o que for maior). */
function pisoComMargem(item) {
  const m = Number(item.margemMinPct);
  if (item.custo == null || !Number.isFinite(m) || m <= 0) return item.piso;
  return Math.max(item.piso, Math.ceil(item.custo * (100 + m)) / 100);
}

export class SessaoReal {
  /**
   * @param {object} deps
   * @param {object} deps.sessao       linha de robo_sessoes (id, modo, pregao_ref, lote_ref, ...)
   * @param {object} deps.item         item do robô { teto, custo, piso, decremento, intervaloSeg, nossoPorte, fugirEmpate }
   * @param {import('./adaptadores/base.js').PortalAdapter} deps.adaptador
   * @param {(evento: object) => Promise<void>} deps.gravar          grava em auction_live_bids
   * @param {(campos: object) => Promise<void>} deps.atualizarSessao  status/erro em robo_sessoes
   * @param {(campos: object) => Promise<void>} deps.atualizarItem     bid_status/nosso_lance/melhor_lance/fase em robo_itens
   */
  constructor({
    sessao, item, adaptador, gravar, atualizarSessao, atualizarItem, log = console, maxReconexoes = 5, esperaBaseMs = 1000, esperar,
    historico = [], notificar = null, salvarFechamento = null, salvarPerfis = null, agora = () => Date.now(),
    fornecedor = null, telemetria = TELEMETRIA_NULA,
  }) {
    this.telemetria = telemetria;
    // Etapa 4: observações da leitura (só com ROBO_LEITURA_V2) vão para a telemetria.
    if (adaptador && 'aoObservacao' in adaptador) adaptador.aoObservacao = (o) => this.t({ decisao: 'leitura', ...o });
    this.estado = 'CONECTANDO';
    Object.assign(this, { sessao, item, adaptador, gravar, atualizarSessao, atualizarItem, log, maxReconexoes, esperaBaseMs, notificar, salvarFechamento, salvarPerfis, fornecedor });
    this.preditivo = new MonitorPreditivo({
      teto: item.teto, piso: pisoComMargem(item), custo: item.custo ?? null, decremento: item.decremento ?? 0.01, historico, agora,
    });
    this.esperar = esperar || ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.disputa = null;
    this.sala = null;
    this.pararLeitura = null;
    this.encerrada = false;
    this.reconectando = false;
    this.reconexoes = 0;
    this.melhor = null;
    this.leituraOk = true; // vira false quando a leitura da sala falha (trava de lance)
    this.desconhecido = false; // DESCONHECIDO: leitura incompleta/ambígua; motor pausado, nenhum lance
    this.pausaOperador = false; // pausado pelo operador (PARAR TUDO): a volta da leitura não retoma
    this.lancesVistos = new Set(); // não repete no feed o que já apareceu antes de uma reconexão
    adaptador.aoCurar = (campo, de, para) => this.avisar('alerta', { texto: `O portal mudou a tela (${campo}). O robô achou o elemento por outro caminho: ${para}.` });
  }

  /** Telemetria (Etapa 1): uma linha por decisão/transição. Nunca lança. */
  t(ev) {
    try {
      this.telemetria.registrar({ fase_sala: this.disputa?.fase ?? null, estado_antes: this.estado, estado_depois: this.estado, versao_robo: this.adaptador?.versaoRobo ?? undefined, ...ev });
    } catch { /* telemetria nunca derruba o robô */ }
  }

  /** Troca de estado registrada (antes -> depois). */
  mudarEstado(novo, ev = {}) {
    const antes = this.estado;
    this.estado = novo;
    this.t({ ...ev, estado_antes: antes, estado_depois: novo });
  }

  async avisar(tipo, campos) {
    try { await this.gravar({ tipo, ...campos }); } catch (e) { this.log.erro?.(`Falha ao gravar evento: ${e.message}`); }
  }

  /**
   * Transparência da decisão (como o robot.decision da concorrência): por que o robô
   * não está cobrindo agora. Vai para o feed como evento 'decisao' (o motor já evita repetir).
   */
  avisarDecisao(motivo, ctx = {}) {
    const moeda = (v) => (v == null ? null : `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    const textos = {
      vencendo: `Em 1º lugar com ${moeda(ctx.nossoLance)}: aguardando alguém cobrir para responder.`,
      sem_concorrente: 'Ninguém mais deu lance: o robô aguarda a concorrência para reagir.',
      fase: 'Fora da fase de lances no momento: o robô aguarda a disputa abrir.',
      empate_inevitavel: `Uma ME/EPP está na faixa de ${5}% e o piso (${moeda(ctx.piso)}) não deixa sair dela: aguardando o desempate.`,
    };
    const texto = textos[motivo] || `Aguardando (${motivo}).`;
    this.t({ decisao: 'segurar', motivo: `${motivo}: ${texto}`, valor_lido: ctx.melhorConcorrente ?? null });
    return this.avisar('decisao', { texto });
  }

  async iniciar() {
    const { sessao, item, adaptador } = this;
    try {
      await this.atualizarSessao({ status: 'iniciando' });
      await adaptador.abrir();
      adaptador.aoAvisar = (texto) => this.avisar('status', { texto }); // robô local: avisos antes da sala
      await this.avisar('status', { texto: `Entrando no portal ${adaptador.portal}...` });
      await adaptador.login();
      let conta = await this.conferirConta();
      await adaptador.joinAuctionRoom({ pregao: sessao.pregao_ref, lote: sessao.lote_ref, disputaEm: item.disputaEm ?? null });
      if (conta === 'ausente') conta = await this.conferirConta(); // algumas salas mostram o CNPJ do licitante
      if (conta === 'ausente' && this.fornecedor?.cnpj) {
        if (sessao.modo === 'lances' && !sessao.confirmar_cada_lance) {
          throw new ErroAdaptador(`Não consegui confirmar no portal que a conta logada é do CNPJ ${this.fornecedor.cnpj} (${this.fornecedor.razao_social}). Por segurança, nenhum lance será enviado.`, 'conta_nao_confirmada');
        }
        // Só monitorando: a empresa vem do Cadastro de Fornecedor (nenhum lance sai sem a conta conferida).
        await this.avisar('status', { texto: `Empresa da sessão: ${this.fornecedor.razao_social} (CNPJ ${this.fornecedor.cnpj}, do cadastro). O portal não mostra o CNPJ na tela; para dar lances o robô exige essa conferência.` });
      }
      const inicial = await adaptador.lerSala();
      await this.atualizarSessao({ status: 'conectado' });
      this.mudarEstado('OBSERVANDO', { decisao: 'conectar', fase_sala: inicial?.fase ?? null, texto_bruto_lido: inicial?.textoBruto ?? null, confianca: inicial?.leituraIncompleta ? 'nula' : 'alta' });
      await this.avisar('status', { texto: `Conectado à sala do pregão ${sessao.pregao_ref}${sessao.lote_ref ? `, lote ${sessao.lote_ref}` : ''}. Modo: ${sessao.modo !== 'lances' ? 'só monitorando' : sessao.confirmar_cada_lance ? 'lance só com o seu clique em Confirmar lance' : 'robô dando lances'}.` });

      const sombra = sessao.modo !== 'lances';
      this.sala = new SalaReal({ adaptador, piso: item.piso, teto: item.teto, modo: sessao.modo, sombra, leituraOk: () => this.leituraOk && !this.reconectando && !this.desconhecido,
        executorV2: executorV2Ligado(), estado: () => this.estado, maxLancesMinuto: item.maxLancesMinuto ?? null });
      this.sala.aoTentativa = (r) => this.registrarTentativa(r);
      if (sessao.modo === 'lances' && !sessao.confirmar_cada_lance) this.criarDisputa(inicial); // confirmação por lance: só lanceManual
      else if (sombra) {
        // SOMBRA: o motor decide de verdade (mesmas regras), mas a sala recusa todo envio.
        try { this.criarDisputa(inicial); await this.avisar('status', { texto: 'Modo SOMBRA: o robô lê a sala e registra o lance que daria, sem enviar nada ao portal.' }); } catch (e) {
          await this.avisar('alerta', { texto: `Modo SOMBRA sem decisões (${e.message}). Preencha teto e piso do item para ver o que o robô faria.` });
        }
      }
      if (inicial?.leituraIncompleta) this.entrarDesconhecido(inicial.motivoLeitura, inicial.textoBruto);
      if (inicial?.fase === 'fechada') this.etapaFechada(); // entrou já no lance final fechado
      this.pararLeitura = adaptador.watchBids((ev) => this.aoEvento(ev));
      if (this.disputa && inicial?.intervaloMinimo) this.aplicarIntervalo(inicial.intervaloMinimo);
      // Leitura inicial incompleta: o motor começa PAUSADO (lê a fila, não decide).
      if (this.disputa) this.disputa.iniciar({ pausado: this.desconhecido }).catch((e) => this.falhar(e));
    } catch (e) {
      await this.falhar(e);
    }
  }

  /**
   * DESCONHECIDO (Etapa 0.5): a leitura da sala veio incompleta ou ambígua. O motor pausa,
   * nenhum lance sai (SalaReal confere leituraOk) e o feed recebe um alerta com o texto cru.
   */
  entrarDesconhecido(motivo, textoBruto = null) {
    if (this.desconhecido) {
      // Já pausado (ex.: watchdog): um motivo NOVO de layout/faixa ainda gera o alerta específico.
      if (motivo && motivo !== this.motivoDesconhecido) { this.motivoDesconhecido = motivo; this.alertasEspecificos(motivo, textoBruto); }
      return;
    }
    this.desconhecido = true;
    this.motivoDesconhecido = motivo || null;
    this.disputa?.pausar(); // não muda pausaOperador: esta pausa é do robô
    this.mudarEstado('DESCONHECIDO', { decisao: 'pausar', motivo: motivo || 'leitura incompleta', texto_bruto_lido: textoBruto, confianca: 'nula' });
    this.alertasEspecificos(motivo, textoBruto);
    this.atualizarItem({ bid_status: 'paused' }).catch(() => {});
    void this.avisar('alerta', { texto: `DESCONHECIDO: leitura da sala incompleta (${motivo || 'sem detalhe'})${textoBruto ? ` · lido: ${textoBruto}` : ''}. Robô PAUSADO: nenhum lance até a sala ser lida por inteiro.` });
  }

  /** Alertas distintos de "leitura falhou": valor fora da faixa e provável mudança de layout. */
  alertasEspecificos(motivo, textoBruto = null) {
    if (/^valor da praça fora da faixa plausível/i.test(String(motivo || ''))) {
      this.t({ decisao: 'faixa_implausivel', motivo, texto_bruto_lido: textoBruto });
      void this.avisar('alerta', { texto: `${motivo}. O robô NÃO dá lance com esse valor; confira a sala (não é falha de leitura nem mudança de layout).` });
    }
    if (leituraV2Ligada() && pareceLayoutMudou(motivo)) {
      this.t({ decisao: 'layout_mudou', motivo: 'nenhum seletor de item casou na sala aberta', texto_bruto_lido: textoBruto });
      void this.avisar('alerta', { texto: 'ATENÇÃO: o layout do portal pode ter mudado (nenhum item reconhecido na sala). O robô está parado em DESCONHECIDO. A captura sanitizada fica só no seu PC.' });
    }
  }

  /** A leitura voltou completa: sai de DESCONHECIDO e o motor retoma (ou começa). */
  sairDesconhecido(textoBruto = null) {
    if (!this.desconhecido) return;
    this.desconhecido = false;
    this.motivoDesconhecido = null;
    this.mudarEstado(this.pausaOperador ? 'PAUSADO_SEGURANCA' : 'OBSERVANDO', { decisao: 'retomar', motivo: 'leitura completa', texto_bruto_lido: textoBruto, confianca: 'alta' });
    void this.avisar('status', { texto: `Leitura da sala completa de novo${textoBruto ? ` (${textoBruto})` : ''}: o robô volta a decidir.` });
    if (!this.disputa || this.encerrada || this.pausaOperador) return;
    // Pela fila: os lances desta mesma leitura entram antes da decisão.
    this.sala?.empurrar({ tipo: 'retomar', valido: () => !this.desconhecido && !this.pausaOperador && !this.encerrada });
  }

  /** Cada tentativa de lance (enviada, só registrada em SOMBRA, bloqueada ou recusada). */
  registrarTentativa({ valor, ok, erro, latenciaMs }) {
    this.tentativas = (this.tentativas || 0) + 1;
    const codigo = erro?.codigo ?? null;
    const decisao = ok ? 'enviado' : codigo === 'sombra' ? 'sombra' : BLOQUEIOS.includes(codigo) ? 'bloqueado' : 'recusado';
    this.t({
      decisao, valor_calculado: valor, latencia_ms: latenciaMs, tentativa_n: this.tentativas,
      valor_lido: this.disputa?.melhorConcorrente ?? null,
      motivo: ok ? 'lance aceito pelo portal' : decisao === 'sombra' ? 'SOMBRA: lance que o robô daria (não enviado)' : null,
      // Recusa do portal (codigo 'lance'): categoria da Etapa 3 (só registro; não muda o comportamento).
      categoria_recusa: ok ? null : codigo === 'lance' ? classificarRecusa(erro?.message) : codigo, resposta_portal_bruta: ok ? null : erro?.message ?? String(erro),
      regra_aplicada: this.disputa ? `passo R$ ${Number(this.disputa.decremento).toFixed(2)}; piso R$ ${Number(this.item.piso).toFixed(2)}; teto R$ ${Number(this.item.teto).toFixed(2)}` : null,
    });
  }

  /** O portal exige um intervalo mínimo entre lances: o passo do robô nunca fica abaixo dele. */
  aplicarIntervalo(valor) {
    const v = Number(valor);
    if (!this.disputa || !(v > 0) || v <= Number(this.disputa.decremento || 0) + 1e-9) return;
    const antes = this.disputa.decremento;
    this.disputa.decremento = v;
    this.t({ decisao: 'regra', regra_aplicada: `intervalo mínimo do portal R$ ${v.toFixed(2)} (passo era R$ ${Number(antes).toFixed(2)})`, motivo: 'intervalo mínimo lido na sala' });
    void this.avisar('status', { texto: `O portal exige intervalo mínimo de R$ ${v.toFixed(2).replace('.', ',')} entre lances: o robô passou a baixar de R$ ${v.toFixed(2).replace('.', ',')} (estava R$ ${Number(antes).toFixed(2).replace('.', ',')}).` });
  }

  /**
   * Lance final FECHADO (modo aberto e fechado, IN 73/2022 art. 24 §2º): o robô NUNCA dá lance
   * automático aqui (o motor só lança em aberta/prorrogação). Avisa, sugere o valor e deixa o
   * envio para o "lance com confirmação" do operador (ACAO_HUMANA).
   */
  etapaFechada() {
    const d = this.disputa;
    const sug = d ? decidir({ ...d, piso: d.pisoEfetivo(), fase: 'aberta' }) : null;
    const valor = sug?.acao === 'lance' ? sug.valor : null;
    this.mudarEstado('ACAO_HUMANA', { decisao: 'segurar', motivo: 'etapa de lance final fechado: só com confirmação do operador', valor_calculado: valor });
    void this.avisar('alerta', { texto: `Etapa de LANCE FINAL FECHADO (até 5 min, sigiloso): o robô NÃO dá lance automático. ${valor != null ? `Valor sugerido: R$ ${Number(valor).toFixed(2).replace('.', ',')} (piso respeitado). ` : 'Sem valor sugerido (piso ou praça não permitem). '}Para enviar, use "Lance com confirmação"; manter o último lance também é válido.` });
  }

  /** A conta logada no portal é a da empresa do Cadastro de Fornecedor? Divergência para tudo. */
  async conferirConta() {
    const cnpj = this.fornecedor?.cnpj;
    if (!cnpj || !this.adaptador.conferirConta) return 'ausente';
    const r = await this.adaptador.conferirConta(cnpj);
    if (r === 'divergente') {
      throw new ErroAdaptador(`A conta logada no portal não é do CNPJ ${cnpj} (${this.fornecedor.razao_social}). Confira a credencial do cofre. Sessão encerrada sem lances.`, 'conta_divergente');
    }
    if (r === 'ok') await this.avisar('status', { texto: `Conta conferida: ${this.fornecedor.razao_social} (CNPJ ${cnpj}).` });
    return r;
  }

  criarDisputa(inicial) {
    const { item } = this;
    const nossos = inicial.lances.filter((l) => l.nosso).map((l) => l.valor);
    const d = new Disputa({
      sala: this.sala, piso: item.piso, teto: item.teto, custo: item.custo, decremento: item.decremento,
      reducaoTipo: item.reducaoTipo || 'minima', reducaoValor: item.reducaoValor ?? null,
      intervaloMs: Math.max(0, (item.intervaloSeg ?? 20) * 1000),
      nossoLance: nossos.length ? Math.min(...nossos) : null,
      nossoPorte: item.nossoPorte || 'demais', fugirEmpate: !!item.fugirEmpate,
      sniperMs: Math.max(0, (item.sniperSeg ?? 0) * 1000), margemMinPct: item.margemMinPct ?? null,
      // Tempo do portal entre lances próprios (catálogo ou edital com fonte): só usado pela retentativa V2 (flag).
      tempoPortalSeg: Number(regrasDoItem(item.plataforma || 'comprasnet', item.regrasEdital).regras.tempo_entre_lances_proprios?.valor) || 20,
      ...flagsMotor(this.sessao.modo), modo: this.sessao.modo === 'lances' ? 'automatico' : 'sombra',
      aoDivergencia: ({ velho, novo, erro }) => this.t({
        decisao: 'divergencia_motor',
        motivo: erro ? `motor V2 falhou: ${erro}` : `antigo=${velho.acao}${velho.valor != null ? ' ' + velho.valor : ''}/${velho.motivo ?? ''} v2=${novo.acao}${novo.valor != null ? ' ' + novo.valor : ''}/${novo.motivo ?? ''}`,
        regra_aplicada: novo?.regra ?? null, valor_calculado: novo?.valor ?? null, valor_lido: this.disputa?.melhorConcorrente ?? null,
      }),
      aoRecusaClassificada: ({ categoria, politica }) => this.t({
        decisao: 'recusa_classificada', categoria_recusa: categoria,
        motivo: `política: ${politica.acao}${politica.motivo ? ' (' + politica.motivo + ')' : ''}${politica.esperaMs != null ? ' em ' + politica.esperaMs + ' ms' : ''}`,
      }),
      aoPausaSeguranca: (motivo, categoria, texto) => {
        // Só o operador tira desta pausa (Retomar): a volta da leitura não retoma.
        this.pausaOperador = true;
        this.adaptador.cancelarComandos?.('Robô pausado por segurança após recusa do portal.');
        this.mudarEstado('PAUSADO_SEGURANCA', { decisao: 'pausar', motivo: `recusa ${categoria}: ${motivo}`, categoria_recusa: categoria, resposta_portal_bruta: texto });
        void this.avisar('alerta', { texto: `Robô PAUSADO por segurança (recusa ${categoria}, ${motivo}). Confira a sala e clique em Retomar.` });
      },
      aoSniper: (ms, valor) => {
        // Avisa uma vez por espera (não a cada lance da praça).
        if (this.sniperAvisado) return;
        this.sniperAvisado = true;
        this.avisar('status', { texto: `Sniper armado: lance de ${valor} guardado para os últimos ${item.sniperSeg}s (dispara em ${Math.round(ms / 1000)}s).` });
      },
      aoErro: (e) => this.falhar(e),
      aoLance: async (valor, motivo) => {
        this.sniperAvisado = false;
        this.tratarPrevisao(this.preditivo.nosso(valor));
        await this.atualizarItem({ nosso_lance: valor, bid_status: 'running' }).catch((e) => this.log.erro?.(e.message));
        await this.avisar('lance', { autor: 'nos', porte: 'nos', valor, texto: motivo === 'fuga_empate' ? 'Lance para sair da faixa de 5% da ME/EPP' : 'Lance do robô enviado ao portal' });
      },
      aoStatus: (status) => { if (this.sessao.modo === 'lances') this.atualizarItem({ bid_status: status }).catch(() => {}); },
      aoAlerta: (texto) => {
        this.mudarEstado('NO_PISO', { decisao: 'bloquear_piso', motivo: texto, valor_lido: this.disputa?.melhorConcorrente ?? null });
        if (this.sessao.modo === 'lances') this.atualizarItem({ bid_status: 'stopped_at_floor' }).catch(() => {});
        this.avisar('alerta', { texto: `Preço mínimo atingido. ${texto}` });
      },
      aoAviso: (texto) => this.avisar('alerta', { texto }),
      aoRecusa: (texto, valor) => (this.sessao.modo !== 'lances'
        ? this.avisar('decisao', { valor, texto: `SOMBRA: o robô daria lance de R$ ${Number(valor).toFixed(2).replace('.', ',')} agora (NÃO enviado).` })
        : this.avisar('status', { texto: `${texto} O robô decide de novo no próximo lance da praça.` })),
      aoDecisao: (motivo, ctx) => this.avisarDecisao(motivo, ctx),
    });
    // Situação da sala no momento em que o robô entrou.
    if (inicial.fase) d.fase = inicial.fase;
    // O portal mostrou uma fase que o mapa não reconhece (ex.: BLL "RECEPÇÃO DE PROPOSTAS"):
    // o motor NÃO assume "aberta" (18/12/2026: decidiu lance SOMBRA às 08:17, antes da disputa).
    // Só passa a decidir quando a leitura trouxer uma fase de lance.
    else if (inicial.faseTexto) d.fase = 'aguardando_portal';
    if (inicial.fimEm != null) d.fimEm = inicial.fimEm;
    for (const l of inicial.lances) if (!l.nosso) d.registrarConcorrente(l.autor, l.valor, l.porte);
    this.disputa = d;
  }

  chaveLance(l) { return `${l.nosso ? 'nos' : l.autor}|${l.valor}|${l.hora ?? ''}`; }

  aoEvento(ev) {
    if (this.encerrada) return;
    if (ev.tipo === 'queda') { this.reconectar(ev.motivo); return; }
    if (ev.tipo === 'erro') { this.leituraOk = false; this.avisar('alerta', { texto: `Leitura da sala: ${ev.texto}` }); return; }
    if (ev.tipo === 'desconhecido') { this.entrarDesconhecido(ev.motivo, ev.textoBruto); return; }
    if (ev.tipo === 'leitura_ok') { this.sairDesconhecido(ev.textoBruto); return; }
    this.leituraOk = true;
    // Etapa B (BLL): batimento da leitura -> robo_sessoes.atualizado_em (a tela mostra LEITURA INDISPONÍVEL sem ele).
    if (ev.tipo === 'batimento') { this.atualizarSessao?.({ atualizado_em: new Date(ev.em || Date.now()).toISOString() })?.catch?.(() => {}); return; }
    if (ev.tipo === 'aviso') { this.avisar('status', { texto: ev.texto }); return; }
    if (ev.tipo === 'aguardando') { this.avisar('status', { texto: ev.texto }); return; }
    if (ev.tipo === 'intervalo') { this.aplicarIntervalo(ev.valor); return; }
    if (ev.tipo === 'tempo') { if (this.disputa) this.sala?.empurrar(ev); return; }
    if (ev.tipo === 'fase') {
      this.t({ decisao: 'fase', fase_sala: ev.fase, motivo: `fase da sala: ${ev.fase}` });
      this.atualizarItem({ fase: ev.fase }).catch(() => {});
      this.avisar('fase', { fase: ev.fase, texto: null });
      if (ev.fase === 'encerrada') { this.sala?.empurrar(ev); this.encerrar('Sessão encerrada pelo portal.'); return; }
      if (ev.fase === 'fechada') this.etapaFechada();
    }
    if (ev.tipo === 'lance') {
      const k = this.chaveLance(ev);
      if (this.lancesVistos.has(k)) return; // já registrado (foto inicial ou antes da reconexão)
      this.lancesVistos.add(k);
      if (!ev.nosso) this.tratarPrevisao(this.preditivo.concorrente(ev.autor, ev.valor, ev.porte));
      this.t({ decisao: 'leitura', valor_lido: ev.valor, confianca: 'alta', motivo: ev.nosso ? 'nosso valor lido na sala' : `lance da praça (${ev.autor || 'concorrente'})` });
      if (!ev.nosso && (this.melhor == null || ev.valor < this.melhor)) {
        this.melhor = ev.valor;
        this.atualizarItem({ melhor_lance: ev.valor }).catch(() => {});
      }
      // Os nossos lances já são gravados pelo aoLance; os lidos da sala só entram se vieram de fora do robô.
      if (!ev.nosso || !this.disputa || this.sala?.sombra) this.avisar('lance', { autor: ev.nosso ? 'nos' : ev.autor, porte: ev.nosso ? 'nos' : ev.porte, valor: ev.valor });
      if (ev.inicial) return; // a foto inicial já entrou na disputa
    }
    if (ev.tipo === 'mensagem') this.avisar('mensagem', { autor: ev.autor || 'Pregoeiro', texto: ev.texto });
    // Só o motor consome a fila (no modo monitorar não há quem leia).
    if (this.disputa) this.sala?.empurrar(ev.nosso ? { ...ev, autor: 'nos' } : ev);
  }

  /**
   * Auto-healing: a sala caiu (página, navegador, sessão do portal). Pausa o motor
   * (nenhum lance sai sem a sala à vista), reabre tudo com espera crescente
   * (1s, 2s, 4s, 8s, 16s) e retoma de onde parou. Esgotadas as tentativas, encerra com erro.
   */
  async reconectar(motivo) {
    if (this.encerrada || this.reconectando) return;
    this.reconectando = true;
    const { adaptador, sessao } = this;
    const estavaAtiva = this.disputa?.status === 'running';
    this.disputa?.pausar();
    this.pararLeitura?.();
    this.pararLeitura = null;
    await this.atualizarSessao({ status: 'reconectando' }).catch(() => {});
    this.mudarEstado('DESCONHECIDO', { decisao: 'reconectar', motivo: `conexão perdida: ${motivo}`, confianca: 'nula' });
    await this.avisar('alerta', { texto: `Conexão com o portal perdida: ${motivo} Reconectando...` });
    let ultimoErro = null;
    for (let t = 1; t <= this.maxReconexoes && !this.encerrada; t += 1) {
      await this.esperar(this.esperaBaseMs * 2 ** (t - 1));
      if (this.encerrada) break;
      try {
        await adaptador.close().catch(() => {});
        await adaptador.abrir();
        await adaptador.login();
        await this.conferirConta();
        await adaptador.joinAuctionRoom({ pregao: sessao.pregao_ref, lote: sessao.lote_ref, disputaEm: this.item.disputaEm ?? null });
        const sala = await adaptador.lerSala();
        // O que aconteceu na sala enquanto o robô estava fora entra na disputa agora.
        if (this.disputa) {
          if (sala.fase) this.disputa.fase = sala.fase;
          if (sala.fimEm != null) this.disputa.fimEm = sala.fimEm;
          for (const l of sala.lances) if (!l.nosso) this.disputa.registrarConcorrente(l.autor, l.valor, l.porte);
        }
        this.pararLeitura = adaptador.watchBids((ev) => this.aoEvento(ev));
        this.reconexoes += 1;
        this.reconectando = false;
        await this.atualizarSessao({ status: 'conectado' }).catch(() => {});
        await this.avisar('status', { texto: `Reconectado à sala (tentativa ${t}).` });
        this.mudarEstado('OBSERVANDO', { decisao: 'reconectado', motivo: `tentativa ${t}`, tentativa_n: t });
        if (estavaAtiva && !this.encerrada) await this.disputa.retomar();
        return;
      } catch (e) {
        ultimoErro = e;
        // Conta de outro CNPJ: não adianta insistir.
        if (e?.codigo === 'conta_divergente') { this.reconectando = false; await this.falhar(e); return; }
        await this.avisar('status', { texto: `Tentativa ${t} de ${this.maxReconexoes} de reconectar falhou: ${e.message}` });
      }
    }
    this.reconectando = false;
    if (!this.encerrada) await this.falhar(new Error(`Não consegui reconectar ao portal depois de ${this.maxReconexoes} tentativas${ultimoErro ? ` (${ultimoErro.message})` : ''}.`));
  }

  pausar() {
    this.pausaOperador = true;
    this.mudarEstado('PAUSADO_SEGURANCA', { decisao: 'pausar', motivo: 'pausa do operador (PARAR TUDO ou Pausar)' });
    this.disputa?.pausar();
    // PARAR TUDO: comandos de lance ainda não entregues ao PC são cancelados na hora.
    this.adaptador.cancelarComandos?.('Robô pausado (PARAR TUDO): lance cancelado antes de sair.');
    return this.atualizarSessao({ status: 'pausado' });
  }
  async retomar() {
    this.pausaOperador = false;
    this.mudarEstado(this.desconhecido ? 'DESCONHECIDO' : 'OBSERVANDO', { decisao: 'retomar', motivo: 'retomado pelo operador' });
    await this.atualizarSessao({ status: 'conectado' });
    if (this.desconhecido) { await this.avisar('alerta', { texto: 'Retomado pelo operador, mas a leitura da sala está incompleta (DESCONHECIDO): o robô volta a decidir quando a sala for lida por inteiro.' }); return; }
    await this.disputa?.retomar();
  }
  /** Alerta preditivo: vai para o feed (tela) e, se a pessoa pediu, por e-mail. */
  tratarPrevisao({ alerta }) {
    if (!alerta || this.encerrada) return;
    this.avisar('alerta', { texto: alerta.texto });
    const p = this.preditivo.previsao;
    this.notificar?.({
      tipo: 'previsao', motivo: alerta.motivo, texto: `Robô Turbo 2.0 · pregão ${this.sessao.pregao_ref}${this.sessao.lote_ref ? `, lote ${this.sessao.lote_ref}` : ''}: ${alerta.texto}`,
      pregao: this.sessao.pregao_ref, lote: this.sessao.lote_ref, portal: this.adaptador.portal,
      probabilidadeVitoria: p.probabilidadeVitoria, margemEstimadaPct: p.margemEstimadaPct, fechamentoPrevisto: p.previsto,
      faixa: [p.minimo, p.maximo], confianca: p.confianca,
    }).catch?.((e) => this.log.erro?.(`Alerta: ${e.message}`));
  }

  /** Fim da disputa: fechamento e perfis entram no histórico (base das próximas previsões). */
  async registrarHistorico() {
    const concorrentes = this.preditivo.perfil.resumo();
    const nosso = this.disputa?.nossoLance ?? null;
    const precos = [...concorrentes.map((c) => c.menor), nosso].filter((v) => v != null);
    if (!precos.length) return;
    const fechamento = Math.min(...precos);
    await this.salvarFechamento?.({
      preco: fechamento, vencemos: nosso != null ? nosso <= fechamento : null, lances: this.preditivo.lances.length,
    }).catch((e) => this.log.erro?.(`Histórico: ${e.message}`));
    await this.salvarPerfis?.(concorrentes).catch((e) => this.log.erro?.(`Perfis: ${e.message}`));
  }

  /**
   * Lance MANUAL do operador (botão "Dar lance agora"). Passa pelas mesmas travas do robô:
   * só em sessão de lances, nunca abaixo do piso (com a margem mínima sobre o custo) nem acima do teto.
   */
  async lanceManual(valor) {
    if (this.encerrada || !this.sala) throw new ErroAdaptador('O robô não está conectado à sala agora.', 'sem_sala');
    if (this.reconectando) throw new ErroAdaptador('O robô está reconectando à sala. Tente de novo em alguns segundos.', 'sem_sala');
    const v = Number(valor);
    const piso = pisoComMargem(this.item);
    if (!Number.isFinite(v) || v <= 0) throw new ErroAdaptador('Valor de lance inválido.', 'trava');
    if (centavos(v) < centavos(piso)) throw new ErroAdaptador(`Trava: R$ ${v} fica abaixo do piso de segurança (R$ ${piso}).`, 'trava');
    await this.sala.enviarLance(v, { manual: true }); // confere modo, piso, teto (e, com a flag, estado e limite) e chama o placeBid
    await this.atualizarItem({ nosso_lance: v, bid_status: 'running' }).catch((e) => this.log.erro?.(e.message));
    await this.avisar('lance', { autor: 'nos', porte: 'nos', valor: v, texto: 'Lance manual do operador enviado ao portal' });
    return { ok: true, valor: v };
  }

  atualizarLimites({ piso, teto }) {
    this.disputa?.atualizarLimites({ piso, teto });
    if (this.sala) Object.assign(this.sala, { piso: piso ?? this.sala.piso, teto: teto ?? this.sala.teto });
    Object.assign(this.item, { piso: piso ?? this.item.piso, teto: teto ?? this.item.teto });
    this.preditivo.limites({ piso: pisoComMargem(this.item), teto: this.item.teto });
  }

  async falhar(e) {
    this.log.erro?.(`Sessão ${this.sessao.id}: ${e.message}`);
    await this.avisar('alerta', { texto: e.message });
    await this.encerrar(null, e.message);
  }

  async encerrar(texto = 'Robô desconectado da sala.', erro = null) {
    if (this.encerrada) return;
    this.encerrada = true;
    this.mudarEstado('ENCERRADO', { decisao: 'encerrar', motivo: erro || texto || 'encerrada' });
    const parouNoPiso = this.disputa?.status === 'stopped_at_floor';
    // Só grava no histórico disputa que terminou de verdade (não queda nem erro).
    const terminou = !erro && (texto === 'Sessão encerrada pelo portal.');
    this.pararLeitura?.();
    this.disputa?.parar();
    this.sala?.fechar();
    await this.adaptador.close().catch(() => {});
    if (terminou) await this.registrarHistorico();
    if (texto) await this.avisar('status', { texto });
    if (this.sessao.modo === 'lances') await this.avisar('status', { texto: `Robô parado às ${new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo' })}: nenhum lance é enviado a partir daqui.` });
    await this.atualizarSessao(erro ? { status: 'erro', erro: erro.slice(0, 1000), encerrado_em: new Date().toISOString() } : { status: 'encerrada', encerrado_em: new Date().toISOString() }).catch(() => {});
    await this.atualizarItem({ bid_status: parouNoPiso ? 'stopped_at_floor' : 'idle' }).catch(() => {});
    await this.telemetria.fechar().catch(() => {});
  }
}
