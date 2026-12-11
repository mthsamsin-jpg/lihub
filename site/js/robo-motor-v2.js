/* =============================================================================
   Uso LicitaHub · Motor do robô V2 (Etapa 2): motor PURO + máquina de estados.
   Mesmo arquivo para o navegador (LH.robo.v2) e o servidor (src/robo/motor-v2.js).

   - decidirV2(entrada): função pura (sem relógio, sem rede, sem aleatório). Mesma entrada,
     mesma saída. Calcula em centavos inteiros. Só devolve decisões, nunca envia nada.
   - TRANSICOES + transicionar(estado, evento): tabela explícita. Transição não prevista
     -> PAUSADO_SEGURANCA (com evento 'transicao_nao_prevista'). Estados de espera humana
     (pausa manual, pausa de segurança, ação humana) só saem por ação do operador.
   - simular(cfg, eventos): redutor puro que encadeia leitura -> estado -> decisão -> comando.
     Usado nos testes de propriedade; não toca leitura, executor nem lease (etapas próprias).

   Ligado só com a flag ROBO_MOTOR_V2 (servidor) / LH.config.motorV2 (navegador).
   Desligada, o motor antigo (robo-motor.js) decide sozinho, como antes.
   ============================================================================= */
(function (raiz) {
  const centavos = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100));
  const reais = (c) => c / 100;
  const informado = (v) => v !== null && v !== undefined;
  const MARGEM_LC123 = 5;
  const ehMeEpp = (porte) => porte === 'me' || porte === 'epp';
  const FASES_DE_LANCE = ['aberta', 'prorrogacao'];

  // ---------------------------------------------------------------- estados
  const E = Object.freeze({
    DESARMADO: 'DESARMADO', PRONTO: 'PRONTO', ARMADO: 'ARMADO', AGUARDANDO_ABERTURA: 'AGUARDANDO_ABERTURA',
    OBSERVANDO: 'OBSERVANDO', DECIDINDO: 'DECIDINDO', ENVIANDO: 'ENVIANDO', AGUARDANDO_CONFIRMACAO: 'AGUARDANDO_CONFIRMACAO',
    LIDERANDO: 'LIDERANDO', SUPERADO: 'SUPERADO', RECUSADO: 'RECUSADO', ENCERRADO: 'ENCERRADO',
    DESCONHECIDO: 'DESCONHECIDO', PAUSADO_SEGURANCA: 'PAUSADO_SEGURANCA', PAUSADO_MANUAL: 'PAUSADO_MANUAL',
    NO_PISO: 'NO_PISO', BLOQUEADO_PORTAL: 'BLOQUEADO_PORTAL', ACAO_HUMANA: 'ACAO_HUMANA',
  });
  /** Só saem por ação do operador (retomar_manual, parar_tudo, desarmar). */
  const ESPERA_HUMANA = Object.freeze([E.PAUSADO_SEGURANCA, E.PAUSADO_MANUAL, E.ACAO_HUMANA]);
  const EVENTOS_DO_OPERADOR = Object.freeze(['retomar_manual', 'parar_tudo', 'desarmar', 'pausa_manual']);
  /** Estados em que o robô acompanha a sala ao vivo (leitura incompleta -> DESCONHECIDO). */
  const AO_VIVO = [E.OBSERVANDO, E.DECIDINDO, E.ENVIANDO, E.AGUARDANDO_CONFIRMACAO, E.LIDERANDO, E.SUPERADO, E.RECUSADO];

  const TRANSICOES = (() => {
    const t = {
      [E.DESARMADO]: { prevoo_ok: E.PRONTO, desarmar: E.DESARMADO },
      [E.PRONTO]: { armar: E.ARMADO, prevoo_falha: E.DESARMADO, desarmar: E.DESARMADO },
      [E.ARMADO]: { abertura_agendada: E.AGUARDANDO_ABERTURA, fase_aberta: E.OBSERVANDO, leitura_ok: E.ARMADO, leitura_incompleta: E.ARMADO, desarmar: E.DESARMADO },
      [E.AGUARDANDO_ABERTURA]: { fase_aberta: E.OBSERVANDO, leitura_ok: E.AGUARDANDO_ABERTURA, leitura_incompleta: E.AGUARDANDO_ABERTURA, desarmar: E.DESARMADO },
      [E.OBSERVANDO]: { leitura_ok: E.DECIDINDO },
      [E.DECIDINDO]: { decidiu_lance: E.ENVIANDO, decidiu_aguardar: E.OBSERVANDO, decidiu_daria: E.OBSERVANDO, liderando: E.LIDERANDO, piso: E.NO_PISO },
      [E.ENVIANDO]: { enviado: E.AGUARDANDO_CONFIRMACAO, recusa: E.RECUSADO, bloqueio_portal: E.BLOQUEADO_PORTAL },
      // timeout sem resposta: o lance pode ou não ter saído -> DESCONHECIDO até reler a sala.
      [E.AGUARDANDO_CONFIRMACAO]: { confirmado: E.LIDERANDO, superado: E.SUPERADO, recusa: E.RECUSADO, timeout: E.DESCONHECIDO, leitura_ok: E.AGUARDANDO_CONFIRMACAO },
      [E.LIDERANDO]: { leitura_ok: E.DECIDINDO, superado: E.SUPERADO },
      [E.SUPERADO]: { leitura_ok: E.DECIDINDO },
      [E.RECUSADO]: { leitura_ok: E.DECIDINDO }, // nunca reenvia sem reler a sala
      // Parado no piso / bloqueado pelo portal: segue lendo, mas só volta a decidir por ação do operador.
      [E.NO_PISO]: { leitura_ok: E.NO_PISO, leitura_incompleta: E.NO_PISO, retomar_manual: E.OBSERVANDO },
      [E.BLOQUEADO_PORTAL]: { leitura_ok: E.BLOQUEADO_PORTAL, leitura_incompleta: E.BLOQUEADO_PORTAL, acao_humana: E.ACAO_HUMANA, retomar_manual: E.OBSERVANDO },
      // Saída automática de DESCONHECIDO só com leitura completa, e para OBSERVANDO (relê antes de decidir).
      [E.DESCONHECIDO]: { leitura_ok: E.OBSERVANDO, leitura_incompleta: E.DESCONHECIDO, watchdog: E.PAUSADO_SEGURANCA },
      [E.ENCERRADO]: {},
    };
    for (const s of AO_VIVO) t[s].leitura_incompleta = E.DESCONHECIDO;
    // Globais (todo estado que não é espera humana nem encerrado).
    for (const s of Object.keys(t)) {
      if (s === E.ENCERRADO) continue;
      Object.assign(t[s], { pausa_manual: E.PAUSADO_MANUAL, parar_tudo: E.ENCERRADO, encerrar: E.ENCERRADO, erro_seguranca: E.PAUSADO_SEGURANCA });
    }
    if (t[E.DESCONHECIDO]) t[E.DESCONHECIDO].leitura_incompleta = E.DESCONHECIDO;
    // Espera humana: só o operador tira daqui. Leituras e encerramento da sala NÃO tiram.
    for (const s of ESPERA_HUMANA) {
      t[s] = {
        retomar_manual: E.OBSERVANDO, parar_tudo: E.ENCERRADO, desarmar: E.DESARMADO, pausa_manual: E.PAUSADO_MANUAL,
        leitura_ok: s, leitura_incompleta: s, encerrar: s, erro_seguranca: s, watchdog: s, timeout: s, confirmado: s, recusa: s, superado: s,
      };
    }
    for (const s of Object.keys(t)) Object.freeze(t[s]);
    return Object.freeze(t);
  })();

  /**
   * Próximo estado. Nunca lança: transição não prevista vira PAUSADO_SEGURANCA (ou fica onde
   * está, se já for espera humana ou ENCERRADO) e devolve o alerta para a telemetria.
   * @returns {{ estado:string, prevista:boolean, alerta?:{ tipo:string, de:string, evento:string } }}
   */
  function transicionar(estado, evento) {
    const linha = TRANSICOES[estado];
    const prox = linha && Object.prototype.hasOwnProperty.call(linha, evento) ? linha[evento] : undefined;
    if (prox) return { estado: prox, prevista: true };
    const fica = !linha || estado === E.ENCERRADO || ESPERA_HUMANA.includes(estado);
    return {
      estado: !linha ? E.PAUSADO_SEGURANCA : fica ? estado : E.PAUSADO_SEGURANCA,
      prevista: false,
      alerta: { tipo: 'transicao_nao_prevista', de: String(estado), evento: String(evento) },
    };
  }

  // ---------------------------------------------------------------- decisão pura
  function passoReducao({ m, d, reducaoTipo = 'minima', reducaoValor = null }) {
    const v = Number(reducaoValor);
    if (reducaoTipo === 'percentual' && v > 0) return Math.max(d, Math.round((m * v) / 100));
    if (reducaoTipo === 'valor_fixo' && v > 0) return Math.max(d, centavos(v) ?? d);
    return d;
  }

  /**
   * @param {object} x mesmos campos de decidir() do motor antigo, mais:
   *   estado  — só decide em DECIDINDO;
   *   confianca — 'alta' para decidir (nula/baixa: aguarda);
   *   modo — 'sombra' devolve { acao:'daria' } em vez de 'lance';
   *   comandoAtivo — já há comando em voo para o item: aguarda;
   *   proposta — valor da proposta enviada (teto efetivo = menor entre teto e proposta).
   * @returns {{acao:'lance'|'daria', valor:number, motivo?:string, regra:string}
   *          |{acao:'aguardar', motivo:string, regra:string}|{acao:'parar', motivo:string, regra:string}}
   */
  function decidirV2(x = {}) {
    const {
      melhorConcorrente = null, nossoLance = null, piso, teto, proposta = null, decremento = 0.01, fase = null,
      nossoPorte = 'demais', melhorMeEpp = null, fugirEmpate = false, reducaoTipo = 'minima', reducaoValor = null,
      estado = null, confianca = null, modo = 'automatico', comandoAtivo = false,
    } = x;
    const p = centavos(piso); const d = centavos(decremento);
    const t0 = centavos(teto); const pr = centavos(proposta);
    const t = t0 != null && pr != null ? Math.min(t0, pr) : t0;
    if (!p || !t || !d || p <= 0 || t <= 0 || d <= 0 || p > t) return { acao: 'parar', motivo: 'limites', regra: 'R1_limites' };
    if (estado === E.DESCONHECIDO) return { acao: 'aguardar', motivo: 'desconhecido', regra: 'R2_estado' };
    if (estado !== E.DECIDINDO) return { acao: 'aguardar', motivo: 'estado', regra: 'R2_estado' };
    if (confianca !== 'alta') return { acao: 'aguardar', motivo: 'confianca', regra: 'R3_confianca' };
    if (comandoAtivo) return { acao: 'aguardar', motivo: 'comando_ativo', regra: 'R4_um_comando' };
    // C2: valor lido que não é número (leitura quebrada) não vira "ninguém deu lance".
    if ((informado(melhorConcorrente) && centavos(melhorConcorrente) == null) || (informado(nossoLance) && centavos(nossoLance) == null)) {
      return { acao: 'aguardar', motivo: 'leitura_invalida', regra: 'R5_leitura' };
    }
    if (fase == null) return { acao: 'aguardar', motivo: 'fase_desconhecida', regra: 'R6_fase' };
    if (!FASES_DE_LANCE.includes(fase)) return { acao: 'aguardar', motivo: 'fase', regra: 'R6_fase' };
    const m = centavos(melhorConcorrente); const n = centavos(nossoLance);
    const lance = (valorC, motivo, regra) => {
      // Trava final (redundante de propósito): piso, teto/proposta e intervalo mínimo.
      const ref = m == null ? n : n == null ? m : Math.min(m, n);
      if (valorC < p || valorC > t || (ref != null && valorC > ref - d)) return { acao: 'parar', motivo: 'piso', regra: 'R9_trava' };
      const r = { acao: modo === 'sombra' ? 'daria' : 'lance', valor: reais(valorC), regra };
      if (motivo) r.motivo = motivo;
      return r;
    };
    // Na frente com ME/EPP na faixa de 5%: desce só o necessário, sem furar piso nem intervalo.
    if (n != null && (m == null || n < m) && fugirEmpate && !ehMeEpp(nossoPorte)) {
      const me = centavos(melhorMeEpp);
      if (me != null && me * 100 <= n * (100 + MARGEM_LC123)) {
        const fora = Math.min(Math.ceil((me * 100) / (100 + MARGEM_LC123)) - 1, n - d);
        if (fora >= p && fora <= t) return lance(fora, 'fuga_empate', 'R7_lc123');
        return { acao: 'aguardar', motivo: 'empate_inevitavel', regra: 'R7_lc123' };
      }
    }
    if (m == null) return n == null ? lance(t, null, 'R8_entrada') : { acao: 'aguardar', motivo: 'sem_concorrente', regra: 'R8_entrada' };
    if (n != null && n < m) return { acao: 'aguardar', motivo: 'vencendo', regra: 'R8_vencendo' };
    let alvo = Math.min(m - passoReducao({ m, d, reducaoTipo, reducaoValor }), t);
    if (alvo < p) {
      // Cobrir no próprio piso só se o piso ainda respeita o intervalo mínimo (m - d).
      if (p <= m - d && (n == null || p < n)) alvo = p;
      else return { acao: 'parar', motivo: 'piso', regra: 'R8_piso' };
    }
    return lance(alvo, null, 'R8_cobrir');
  }

  // ---------------------------------------------------------------- simulação pura
  /**
   * Encadeia eventos na máquina de estados e no motor. Puro e determinístico.
   * eventos: { tipo:'leitura', melhor, nosso, fase, confianca } | { tipo:'confirmado'|'recusa'|'timeout'
   *   |'pausa_manual'|'retomar_manual'|'parar_tudo'|'encerrar'|'erro_seguranca'|'watchdog' }
   * @returns {{ estado, log: Array, comandos: Array, maxAtivos: number, alertas: Array }}
   */
  function simular(cfg, eventos) {
    let estado = cfg.estadoInicial || E.OBSERVANDO;
    const praca = { melhorConcorrente: null, nossoLance: cfg.nossoLance ?? null, fase: 'aberta', confianca: null };
    const log = []; const comandos = []; const alertas = [];
    let ativo = null; let seq = 0; let maxAtivos = 0;
    const ir = (evento, extra = {}) => {
      const r = transicionar(estado, evento);
      log.push({ evento, de: estado, para: r.estado, ...extra });
      if (r.alerta) alertas.push(r.alerta);
      estado = r.estado;
      return r;
    };
    for (const ev of eventos) {
      if (ev.tipo === 'leitura') {
        if (ev.confianca !== 'alta') { ir('leitura_incompleta'); continue; }
        Object.assign(praca, { melhorConcorrente: ev.melhor ?? null, fase: ev.fase ?? null, confianca: 'alta' });
        if (ev.nosso != null) praca.nossoLance = ev.nosso;
        if (estado === E.DESCONHECIDO) ativo = null; // releitura completa reconcilia o comando incerto
        ir('leitura_ok');
        if (estado !== E.DECIDINDO) continue;
        const dec = decidirV2({ ...cfg, ...praca, estado, modo: cfg.modo, comandoAtivo: ativo != null });
        if (dec.acao === 'lance') {
          ir('decidiu_lance', { decisao: dec });
          ativo = { id: ++seq, valor: dec.valor };
          comandos.push({ ...ativo });
          maxAtivos = Math.max(maxAtivos, 1);
          ir('enviado');
        } else if (dec.acao === 'daria') ir('decidiu_daria', { decisao: dec });
        else if (dec.acao === 'parar') ir('piso', { decisao: dec });
        else if (dec.motivo === 'vencendo') ir('liderando', { decisao: dec });
        else ir('decidiu_aguardar', { decisao: dec });
        continue;
      }
      if (ev.tipo === 'confirmado') {
        const r = ir('confirmado');
        if (r.prevista && ativo && estado === E.LIDERANDO) { praca.nossoLance = ativo.valor; ativo = null; }
        continue;
      }
      if (ev.tipo === 'recusa') { const r = ir('recusa'); if (r.prevista && estado === E.RECUSADO) ativo = null; continue; }
      // Pausa e PARAR TUDO sempre vencem: cancelam o comando em voo.
      if (ev.tipo === 'pausa_manual' || ev.tipo === 'parar_tudo') { ativo = null; ir(ev.tipo); continue; }
      ir(ev.tipo);
    }
    return { estado, log, comandos, maxAtivos, alertas };
  }

  /** Mesma decisão? (para comparar com o motor antigo; ignora 'regra'). */
  function mesmaDecisao(a, b) {
    if (!a || !b) return false;
    const acaoB = b.acao === 'daria' ? 'lance' : b.acao;
    if (a.acao !== acaoB) return false;
    if (a.acao === 'lance') return centavos(a.valor) === centavos(b.valor) && (a.motivo ?? null) === (b.motivo ?? null);
    return a.motivo === b.motivo;
  }

  const v2 = { ESTADOS: E, ESPERA_HUMANA, EVENTOS_DO_OPERADOR, TRANSICOES, transicionar, decidirV2, simular, mesmaDecisao, centavos };
  raiz.LHRoboV2 = v2;
  if (raiz.LH) { raiz.LH.robo = raiz.LH.robo || {}; raiz.LH.robo.v2 = v2; }
}(typeof window !== 'undefined' ? window : globalThis));
