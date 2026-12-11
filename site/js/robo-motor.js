/* =============================================================================
   Uso LicitaHub · Motor do Robô Turbo 2.0
   Um só arquivo para o navegador (LH.robo) e para o servidor (src/robo/motor.js).

   Regras (pregão com disputa aberta, menor preço):
   - quando um concorrente fica abaixo do nosso lance, o robô cobre por
     "decremento" (ex.: R$ 0,01, ou o intervalo mínimo exigido no edital);
   - TRAVA: nunca envia lance abaixo do piso (min_floor_price). Se cobrir exigir
     ficar abaixo do piso, o robô PARA, muda o status para "stopped_at_floor" e
     dispara um alerta;
   - nunca envia lance acima do teto (max_price);
   - respeita o intervalo mínimo entre os próprios lances (regra do portal).
   Os valores são calculados em centavos inteiros (sem erro de arredondamento).

   A sala de pregão é uma "peça" separada (adaptador) com:
     proximoEvento() -> Promise<{ tipo: 'lance'|'mensagem'|'encerrada', valor?, autor?, texto? }>
     enviarLance(valor) -> Promise<void>
   Aqui há a SalaSimulada (demonstração e testes). Os portais reais
   (Compras.gov.br etc.) não têm API pública de lances: cada um precisa de um
   adaptador próprio, que ainda não existe.
   ============================================================================= */
(function (raiz) {
  const STATUS = Object.freeze({ PARADO: 'idle', ATIVO: 'running', PAUSADO: 'paused', PISO: 'stopped_at_floor' });
  // Fases do pregão (modo de disputa aberto). O robô só dá lances em ABERTA e PRORROGACAO.
  const FASES = Object.freeze({
    ABERTA: 'aberta', PRORROGACAO: 'prorrogacao', DESEMPATE: 'desempate',
    NEGOCIACAO: 'negociacao', HABILITACAO: 'habilitacao', ENCERRADA: 'encerrada',
    FECHADA: 'fechada', // lance final fechado (aberto e fechado): nunca lance automático
  });
  const FASES_DE_LANCE = [FASES.ABERTA, FASES.PRORROGACAO];
  const ehFaseDeLance = (fase) => fase == null || FASES_DE_LANCE.includes(fase);
  // LC 123/2006, art. 44 §2º: no pregão, há empate ficto quando a ME/EPP fica até 5% acima
  // do melhor lance de uma empresa que não é ME/EPP. A ME/EPP pode então cobrir (art. 45).
  const MARGEM_LC123 = 5; // %
  const ehMeEpp = (porte) => porte === 'me' || porte === 'epp';
  const centavos = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100));
  const reais = (c) => c / 100;

  /** Confere os limites do item. Devolve a lista de problemas (vazia = ok). */
  function validarLimites({ teto, custo, piso, decremento = 0.01 }) {
    const t = centavos(teto); const c = centavos(custo); const p = centavos(piso); const d = centavos(decremento);
    const erros = [];
    if (!t || t <= 0) erros.push('Informe o preço teto (maior que zero).');
    if (!p || p <= 0) erros.push('Informe o preço mínimo de segurança (maior que zero).');
    if (t && p && p > t) erros.push('O preço mínimo não pode ser maior que o preço teto.');
    if (c != null && p && p < c) erros.push('O preço mínimo não pode ficar abaixo do custo do fornecedor.');
    if (!d || d <= 0) erros.push('O decremento precisa ser de pelo menos R$ 0,01.');
    return erros;
  }

  /**
   * Passo da cobertura em centavos: quanto abaixo do melhor lance (m) o robô vai.
   * 'minima' = o decremento (d). 'percentual' = reducaoValor% de m. 'valor_fixo' = reducaoValor reais.
   * Nunca menor que d (o decremento é o passo mínimo legal do edital).
   */
  function passoReducao({ m, d, reducaoTipo = 'minima', reducaoValor = null }) {
    const v = Number(reducaoValor);
    if (reducaoTipo === 'percentual' && v > 0) return Math.max(d, Math.round((m * v) / 100));
    if (reducaoTipo === 'valor_fixo' && v > 0) return Math.max(d, centavos(v) ?? d);
    return d;
  }

  /**
   * Decide o próximo passo. Não envia nada: só calcula.
   * @returns {{acao:'lance', valor:number} | {acao:'aguardar', motivo:string} | {acao:'parar', motivo:'piso'}}
   */
  function decidir({ melhorConcorrente, nossoLance, piso, teto, decremento = 0.01, fase = null, nossoPorte = 'demais', melhorMeEpp = null, fugirEmpate = false, reducaoTipo = 'minima', reducaoValor = null }) {
    const m = centavos(melhorConcorrente); const n = centavos(nossoLance);
    const p = centavos(piso); const t = centavos(teto); const d = centavos(decremento);
    if (!p || !t || !d || p > t) return { acao: 'parar', motivo: 'limites' };
    // Fora da etapa de lances (desempate, negociação, habilitação): o robô só acompanha.
    if (!ehFaseDeLance(fase)) return { acao: 'aguardar', motivo: 'fase' };
    // Na frente, mas uma ME/EPP está na faixa de 5%: ela poderá cobrir no desempate.
    // Com "fugirEmpate", o robô desce só o necessário para sair da faixa, se o piso permitir.
    if (n != null && (m == null || n < m) && fugirEmpate && !ehMeEpp(nossoPorte)) {
      const me = centavos(melhorMeEpp);
      if (me != null && me * 100 <= n * (100 + MARGEM_LC123)) {
        // fora * 1,05 < me; e (11/12) pelo menos 1 decremento abaixo do nosso lance (intervalo mínimo).
        const fora = Math.min(Math.ceil((me * 100) / (100 + MARGEM_LC123)) - 1, n - d);
        // 11/12: nunca acima do teto (o nosso lance pode estar acima dele se o teto baixou).
        if (fora >= p && fora < n && fora <= t) return { acao: 'lance', valor: reais(fora), motivo: 'fuga_empate' };
        return { acao: 'aguardar', motivo: 'empate_inevitavel' };
      }
    }
    // Ninguém deu lance ainda: entra com o teto (o valor da administração).
    if (m == null) return n == null ? { acao: 'lance', valor: reais(t) } : { acao: 'aguardar', motivo: 'sem_concorrente' };
    // Já estamos na frente: não mexe.
    if (n != null && n < m) return { acao: 'aguardar', motivo: 'vencendo' };
    const passo = passoReducao({ m, d, reducaoTipo, reducaoValor });
    let alvo = Math.min(m - passo, t);
    // Não dá para cobrir sem passar do piso: tenta o próprio piso (se ainda cobre), senão para.
    if (alvo < p) {
      // 11/12: no piso só se ainda cobre por pelo menos 1 decremento (senão o portal recusa).
      if (p <= m - d && (n == null || p < n)) alvo = p;
      else return { acao: 'parar', motivo: 'piso' };
    }
    if (alvo < p) return { acao: 'parar', motivo: 'piso' }; // segunda conferência (nunca abaixo do piso)
    return { acao: 'lance', valor: reais(alvo) };
  }

  /** Ordena os lances do menor para o maior: [{ autor, valor, porte, posicao }]. */
  function ordenarRanking(lances) {
    return [...lances].filter((l) => l.valor != null)
      .sort((a, b) => centavos(a.valor) - centavos(b.valor))
      .map((l, i) => ({ ...l, posicao: i + 1 }));
  }

  /**
   * Situação da LC 123 no ranking: quem lidera, se há empate ficto e qual ME/EPP pode cobrir.
   * @returns {{ empate:boolean, lider?:object, beneficiada?:object, limite?:number, faixa:Set<string> }}
   */
  function preferenciaLC123(ranking) {
    const r = ordenarRanking(ranking);
    const lider = r[0];
    if (!lider || ehMeEpp(lider.porte)) return { empate: false, lider, faixa: new Set() };
    const limiteC = Math.floor((centavos(lider.valor) * (100 + MARGEM_LC123)) / 100);
    const naFaixa = r.slice(1).filter((x) => ehMeEpp(x.porte) && centavos(x.valor) <= limiteC);
    return { empate: naFaixa.length > 0, lider, beneficiada: naFaixa[0], limite: reais(limiteC), faixa: new Set(naFaixa.map((x) => x.autor)) };
  }

  /**
   * Uma disputa de um item. Use iniciar(), pausar(), retomar(), parar() e
   * atualizarLimites({ piso, teto }) a qualquer momento.
   * eventos: aoLance(valor), aoConcorrente(valor, autor), aoStatus(status, motivo),
   *          aoAlerta(texto), aoMensagem({ autor, texto, hora })
   */
  class Disputa {
    constructor({ sala, piso, teto, custo = null, decremento = 0.01, reducaoTipo = 'minima', reducaoValor = null, intervaloMs = 0, nossoLance = null, nossoPorte = 'demais', fugirEmpate = false, observar = false, sniperMs = 0, margemMinPct = null, agora = () => Date.now(), esperar, motorV2 = false, compararMotores = false, modo = 'automatico', retentativaV2 = false, aleatorio = Math.random, tempoPortalSeg = 20, ...eventos }) {
      const erros = validarLimites({ teto, custo, piso, decremento });
      if (erros.length) throw new Error(erros[0]);
      // observar: só acompanha a sala (lances, fases, chat) e nunca decide nem envia lance.
      // sniperMs: com o fim da etapa conhecido (fimEm), segura o lance até faltar sniperMs
      //   (descontada a latência medida do envio) e dispara nos segundos finais.
      // margemMinPct: margem de lucro mínima sobre o custo; vira um piso efetivo
      //   (o maior entre o piso e custo × (1 + margem)) que nenhum lance fura.
      Object.assign(this, { sala, piso, teto, custo, decremento, reducaoTipo, reducaoValor, intervaloMs, nossoLance, nossoPorte, fugirEmpate, observar, sniperMs: Math.max(0, Number(sniperMs) || 0), margemMinPct, agora, eventos });
      // Etapa 2: motorV2 (flag, desligada por padrão) troca a decisão pelo motor V2;
      // compararMotores roda os dois e avisa (aoDivergencia) quando discordam, sem mudar nada.
      this.motorV2 = !!motorV2;
      this.compararMotores = !!compararMotores;
      this.modo = modo;
      // Etapa 3 (flag, desligada): recusa classificada + retentativa C4. Só com motorV2.
      this.retentativaV2 = !!retentativaV2;
      Object.assign(this, { aleatorio, tempoPortalSeg });
      this.recusas = []; // { em, categoria } do último minuto
      this.fimEm = null;
      this.timerSniper = null;
      this.cadeia = Promise.resolve();
      this.esperar = esperar || ((ms) => new Promise((ok) => setTimeout(ok, ms)));
      this.melhorConcorrente = null;
      this.melhorMeEpp = null;
      this.fase = FASES.ABERTA;
      this.lances = new Map(); // autor -> { autor, valor, porte } (o menor lance de cada um)
      this.status = STATUS.PARADO;
      this.ultimoLanceEm = -Infinity;
      this.ultimaDecisao = null; // última decisão de ESPERA transmitida (evita repetir no feed)
    }

    mudarStatus(status, motivo) {
      this.status = status;
      this.eventos.aoStatus?.(status, motivo);
    }

    /**
     * Transparência: por que o robô NÃO está cobrindo agora (está vencendo, fora da fase,
     * sozinho na praça...). Só avisa quando o motivo muda, para não repetir no feed.
     */
    anunciarDecisao(motivo) {
      if (this.ultimaDecisao === motivo) return;
      this.ultimaDecisao = motivo;
      this.eventos.aoDecisao?.(motivo, { melhorConcorrente: this.melhorConcorrente, nossoLance: this.nossoLance, piso: this.pisoEfetivo() });
    }

    atualizarLimites({ piso = this.piso, teto = this.teto }) {
      const erros = validarLimites({ teto, custo: this.custo, piso, decremento: this.decremento });
      if (erros.length) throw new Error(erros[0]);
      this.piso = piso;
      this.teto = teto;
    }

    /** Ranking da praça, com o nosso lance como autor "nos". */
    ranking() {
      const todos = [...this.lances.values()];
      if (this.nossoLance != null) todos.push({ autor: 'nos', valor: this.nossoLance, porte: this.nossoPorte });
      return ordenarRanking(todos);
    }

    registrarConcorrente(autor, valor, porte = 'demais') {
      const atual = this.lances.get(autor);
      if (!atual || valor < atual.valor) this.lances.set(autor, { autor, valor, porte });
      if (this.melhorConcorrente == null || valor < this.melhorConcorrente) this.melhorConcorrente = valor;
      if (ehMeEpp(porte) && (this.melhorMeEpp == null || valor < this.melhorMeEpp)) this.melhorMeEpp = valor;
    }

    /** Piso que vale de verdade: o piso informado ou o custo + margem mínima, o que for maior. */
    pisoEfetivo() {
      const m = Number(this.margemMinPct);
      if (this.custo == null || !Number.isFinite(m) || m <= 0) return this.piso;
      const comMargem = Math.ceil(centavos(this.custo) * (100 + m) / 100);
      return reais(Math.max(centavos(this.piso), comMargem));
    }

    decisao() {
      const velho = decidir({ ...this, piso: this.pisoEfetivo() });
      const v2 = raiz.LHRoboV2;
      if (!v2 || (!this.motorV2 && !this.compararMotores)) return velho;
      let novo;
      try {
        novo = v2.decidirV2({
          melhorConcorrente: this.melhorConcorrente, nossoLance: this.nossoLance, piso: this.pisoEfetivo(), teto: this.teto,
          decremento: this.decremento, fase: this.fase, nossoPorte: this.nossoPorte, melhorMeEpp: this.melhorMeEpp,
          fugirEmpate: this.fugirEmpate, reducaoTipo: this.reducaoTipo, reducaoValor: this.reducaoValor,
          estado: 'DECIDINDO', confianca: this.confianca ?? 'alta', modo: this.modo,
        });
      } catch (e) {
        // Falha no motor novo nunca vira lance: com V2 ligado, aguarda; só comparando, segue o antigo.
        this.eventos.aoDivergencia?.({ velho, novo: null, erro: e?.message });
        return this.motorV2 ? { acao: 'aguardar', motivo: 'erro_motor' } : velho;
      }
      if (!v2.mesmaDecisao(velho, novo)) this.eventos.aoDivergencia?.({ velho, novo });
      return this.motorV2 ? novo : velho;
    }

    /** Avaliações uma por vez (laço da sala e disparo do sniper nunca correm juntos). */
    serial() {
      const p = this.cadeia.then(() => this.avaliar());
      this.cadeia = p.catch(() => {});
      return p;
    }

    desarmarSniper() { clearTimeout(this.timerSniper); this.timerSniper = null; }

    /** Quanto falta para o fim da etapa, descontado o tempo que o portal leva para aceitar um lance. */
    restanteMs() {
      if (this.fimEm == null) return null;
      return this.fimEm - this.agora() - (Number(this.sala?.latenciaMs) || 0);
    }

    async avaliar() {
      if (this.status !== STATUS.ATIVO || this.observar) return;
      const d = this.decisao();
      if (d.acao === 'parar') {
        this.mudarStatus(STATUS.PISO, d.motivo);
        this.eventos.aoAlerta?.(d.motivo === 'piso'
          ? `Robô parado por segurança: cobrir o lance de ${moeda(this.melhorConcorrente)} exigiria ficar abaixo do piso de ${moeda(this.pisoEfetivo())}.`
          : 'Robô parado: confira o preço teto e o preço mínimo.');
        return;
      }
      if (d.acao === 'daria') {
        // Motor V2 em SOMBRA: só registra o lance que daria (uma vez por valor), nunca envia.
        if (this.ultimaDaria !== d.valor) { this.ultimaDaria = d.valor; this.eventos.aoRecusa?.('SOMBRA', d.valor); }
        return;
      }
      if (d.acao !== 'lance') {
        this.anunciarDecisao(d.motivo);
        if (d.motivo === 'empate_inevitavel' && this.avisoEmpate !== this.melhorMeEpp) {
          this.avisoEmpate = this.melhorMeEpp;
          this.eventos.aoAviso?.(`Uma ME/EPP está a até ${MARGEM_LC123}% do nosso lance e o piso não permite sair da faixa: ela poderá cobrir no desempate.`);
        }
        return;
      }
      // Sniper: com o cronômetro conhecido, só dispara dentro da janela final.
      if (this.sniperMs > 0 && ehFaseDeLance(this.fase)) {
        const resta = this.restanteMs();
        if (resta != null && resta > this.sniperMs) {
          const ms = resta - this.sniperMs;
          this.desarmarSniper();
          this.timerSniper = setTimeout(() => { this.timerSniper = null; this.serial().catch((e) => this.eventos.aoErro?.(e)); }, ms);
          this.eventos.aoSniper?.(ms, d.valor);
          return;
        }
      }
      const falta = this.ultimoLanceEm + this.intervaloMs - this.agora();
      if (falta > 0) await this.esperar(falta);
      if (this.status !== STATUS.ATIVO) return;
      const nova = this.decisao(); // a praça pode ter mudado durante a espera
      if (nova.acao !== 'lance') return this.avaliar();
      if (centavos(nova.valor) < centavos(this.pisoEfetivo())) throw new Error('Trava: lance abaixo do piso bloqueado.');
      try {
        await this.sala.enviarLance(nova.valor);
      } catch (e) {
        // Recusa normal do portal (ex.: a praça mudou entre a decisão e o envio): não muda
        // o nosso lance e espera o próximo evento da sala para decidir de novo.
        if (!e?.recuperavel) throw e;
        this.ultimoLanceEm = this.agora();
        this.eventos.aoRecusa?.(e.message, nova.valor);
        if (this.motorV2 && this.retentativaV2 && e.codigo === 'lance') this.tratarRecusaV2(e);
        return;
      }
      this.nossoLance = nova.valor;
      this.ultimoLanceEm = this.agora();
      this.ultimaDecisao = null; // acabou de lançar: a próxima espera volta a ser anunciada
      this.eventos.aoLance?.(nova.valor, nova.motivo);
      // Depois de cobrir, confere na hora se ficamos na faixa de 5% de uma ME/EPP
      // (sem esperar o próximo lance da praça). O intervalo mínimo continua valendo.
      if (this.fugirEmpate && nova.motivo !== 'fuga_empate') {
        const prox = this.decisao();
        if (prox.acao === 'lance' && prox.motivo === 'fuga_empate') await this.avaliar();
      }
    }

    /**
     * @param {{ pausado?: boolean }} [op] pausado: começa a ler a sala SEM decidir (leitura
     *   ainda incompleta); só decide depois de um evento { tipo: 'retomar' } na fila da sala.
     */
    async iniciar({ pausado = false } = {}) {
      if (this.status === STATUS.ATIVO) return;
      if (pausado) this.mudarStatus(STATUS.PAUSADO);
      else {
        this.mudarStatus(STATUS.ATIVO);
        await this.serial();
      }
      if (this.rodando) return;
      this.rodando = true;
      try {
        // Parado no piso, o robô não dá mais lances, mas continua acompanhando a sala
        // (desempate, negociação, habilitação) até ela encerrar.
        while (this.status !== STATUS.PARADO) {
          const ev = await this.sala.proximoEvento();
          if (!ev || ev.tipo === 'encerrada') {
            if (this.status === STATUS.PISO) this.eventos.aoEncerrada?.();
            else this.mudarStatus(STATUS.PARADO, 'encerrada');
            break;
          }
          if (ev.tipo === 'mensagem') { this.eventos.aoMensagem?.(ev); continue; }
          if (ev.tipo === 'retomar') {
            // Retomada pela fila: só decide depois dos eventos que chegaram antes (praça atual).
            if (this.status === STATUS.PAUSADO && (!ev.valido || ev.valido())) { this.mudarStatus(STATUS.ATIVO); await this.avaliarQuandoCompleto(); }
            continue;
          }
          if (ev.tipo === 'reavaliar') { if (this.status === STATUS.ATIVO) await this.avaliarQuandoCompleto(); continue; }
          if (ev.tipo === 'tempo') {
            // Cronômetro mudou (prorrogação, ajuste do pregoeiro): reprograma o sniper.
            this.fimEm = ev.fimEm ?? null;
            if (this.timerSniper) await this.serial();
            continue;
          }
          if (ev.tipo === 'fase') {
            this.fase = ev.fase;
            if (ev.fimEm != null) this.fimEm = ev.fimEm;
            if (!ehFaseDeLance(ev.fase)) this.desarmarSniper();
            this.eventos.aoFase?.(ev.fase, ev);
            if (ehFaseDeLance(ev.fase)) await this.avaliarQuandoCompleto();
            continue;
          }
          if (ev.tipo === 'lance') {
            if (ev.autor === 'nos') {
              // O nosso valor lido na sala (lance manual, lance que saiu sem resposta, robô que
              // entrou depois) conta: sem isso o motor decidiria como se não tivéssemos lance.
              if (ev.valor != null && (this.nossoLance == null || centavos(ev.valor) < centavos(this.nossoLance))) this.nossoLance = ev.valor;
              continue;
            }
            this.registrarConcorrente(ev.autor, ev.valor, ev.porte);
            this.eventos.aoConcorrente?.(ev.valor, ev.autor, ev.porte);
            await this.avaliarQuandoCompleto();
          }
        }
      } finally {
        this.rodando = false;
        this.desarmarSniper();
      }
    }

    /**
     * Decide só com a leitura inteira processada: se ainda há eventos da MESMA leitura na fila
     * (ex.: "fase" seguida do lance novo), espera o último. Sem isso o motor decidia com a praça
     * velha (ensaio de 11/12: "daria 15,75" com o melhor já em 15,50). Só na sala real
     * (coalescer = true); o simulador e os roteiros de teste decidem a cada evento, como antes.
     */
    async avaliarQuandoCompleto() {
      if (this.sala?.coalescer && this.sala.fila?.length) return;
      await this.serial();
    }

    /**
     * Etapa 3 (C4): classifica a recusa e aplica a política. Só INTERVALO_VALOR retenta
     * (recalcula com a praça atual após um backoff curto); INTERVALO_TEMPO espera o tempo do
     * portal uma vez; SESSAO/DESCONHECIDA/excesso de recusas pausam por segurança.
     */
    tratarRecusaV2(e) {
      const R = raiz.LHRoboRegras;
      const agora = this.agora();
      if (!R) { this.pausar(); this.eventos.aoPausaSeguranca?.('regras_indisponiveis', 'DESCONHECIDA', e.message); return; }
      const categoria = R.classificarRecusa(e.message);
      const p = R.politicaRetentativa({ categoria, historico: this.recusas, agora, tempoPortalSeg: this.tempoPortalSeg, rand: this.aleatorio });
      this.recusas = [...this.recusas.filter((h) => agora - h.em < 60_000), { em: agora, categoria }];
      this.eventos.aoRecusaClassificada?.({ categoria, politica: p, texto: e.message });
      if (p.acao === 'pausar') { this.pausar(); this.eventos.aoPausaSeguranca?.(p.motivo, categoria, e.message); return; }
      if (p.acao !== 'retentar' && p.acao !== 'esperar') return;
      // Espera esperaMs (backoff ou tempo do portal) e volta PELA FILA da sala: os eventos que já
      // chegaram (praça nova) entram antes, e a decisão é recalculada com a sala relida.
      this.ultimoLanceEm = agora - this.intervaloMs; // o intervalo interno não soma ao backoff
      const id = (this.idReavaliar = (this.idReavaliar || 0) + 1);
      Promise.resolve(this.esperar(p.esperaMs)).then(() => {
        if (id !== this.idReavaliar || this.status !== STATUS.ATIVO) return; // pausado/parado no meio: não retenta
        if (this.sala?.empurrar) this.sala.empurrar({ tipo: 'reavaliar' });
        else return this.serial();
      }).catch((err) => this.eventos.aoErro?.(err));
    }

    pausar() { this.desarmarSniper(); if (this.status === STATUS.ATIVO) this.mudarStatus(STATUS.PAUSADO); }
    async retomar() { if (this.status === STATUS.PAUSADO) { this.mudarStatus(STATUS.ATIVO); await this.serial(); } }
    parar() { this.desarmarSniper(); this.mudarStatus(STATUS.PARADO, 'usuario'); this.sala.fechar?.(); }
  }

  const moeda = (v) => (v == null ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));

  /**
   * Sala de pregão de mentira, no modo de disputa ABERTO:
   *   aberta (tempo fixo) -> prorrogação automática (cada lance nos últimos instantes
   *   estende o prazo) -> desempate ME/EPP (LC 123) -> negociação -> habilitação -> encerrada.
   * Os tempos são acelerados. Com "eventos" (lista fixa), só devolve a lista (testes).
   */
  const CONCORRENTES_PADRAO = [
    { autor: 'Fornecedor 2', porte: 'demais' },
    { autor: 'Fornecedor 5', porte: 'me' },
    { autor: 'Fornecedor 9', porte: 'epp' },
    { autor: 'Fornecedor 12', porte: 'demais' },
  ];

  class SalaSimulada {
    constructor({
      inicial, minimoConcorrentes, passoMs = 2500, passoMinMs = null, passoMaxMs = null, aleatorio = Math.random, eventos = null,
      concorrentes = CONCORRENTES_PADRAO, abertaMs = 45000, prorrogacaoMs = 12000, etapaMs = 4000, agora = () => Date.now(),
    } = {}) {
      Object.assign(this, { passoMs, passoMinMs, passoMaxMs, aleatorio, abertaMs, prorrogacaoMs, etapaMs, agora, fila: eventos ? [...eventos] : null });
      // Cada concorrente tem o próprio mínimo, perto do mínimo geral da simulação.
      this.concorrentes = concorrentes.map((c) => (typeof c === 'string' ? { autor: c, porte: 'demais' } : { ...c }))
        .map((c) => ({ ...c, minimo: Math.round(minimoConcorrentes * (1 + aleatorio() * 0.035) * 100) / 100 }));
      this.praca = inicial;
      this.melhores = new Map(); // autor -> { autor, valor, porte }
      this.aberta = true;
      this.fase = null;
      this.fimEm = null;
      this.pendentes = [];
      this.mensagens = [
        'Senhores licitantes, a etapa de lances está aberta.',
        'Lembramos que o intervalo mínimo entre lances é o definido no edital.',
      ];
    }

    fechar() { this.aberta = false; }

    async enviarLance(valor) {
      if (!this.emLances()) return;
      this.praca = Math.min(this.praca, valor);
      this.registrar('nos', valor, 'nos');
      this.prorrogarSeNoFim();
    }

    emLances() { return this.fase === FASES.ABERTA || this.fase === FASES.PRORROGACAO; }
    hora() { return new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); }
    registrar(autor, valor, porte) {
      const atual = this.melhores.get(autor);
      if (!atual || valor < atual.valor) this.melhores.set(autor, { autor, valor, porte });
    }
    // Lance nos últimos instantes: o prazo é estendido (prorrogação automática).
    prorrogarSeNoFim() {
      if (this.fimEm - this.agora() > this.prorrogacaoMs) return;
      this.fimEm = this.agora() + this.prorrogacaoMs;
      const mudou = this.fase !== FASES.PRORROGACAO;
      this.fase = FASES.PRORROGACAO;
      this.pendentes.push({ tipo: 'fase', fase: FASES.PRORROGACAO, fimEm: this.fimEm, hora: this.hora() });
      if (mudou) this.pendentes.push({ tipo: 'mensagem', autor: 'Sistema', texto: 'Lance nos últimos instantes: prorrogação automática iniciada.', hora: this.hora() });
    }
    fase_(fase, texto, extra = {}) {
      this.fase = fase;
      this.pendentes.push({ tipo: 'fase', fase, hora: this.hora(), ...extra });
      if (texto) this.pendentes.push({ tipo: 'mensagem', autor: 'Pregoeiro', texto, hora: this.hora() });
    }

    /** Fim da etapa de lances: aplica a LC 123 e segue para negociação e habilitação. */
    encerrarLances() {
      const ranking = ordenarRanking([...this.melhores.values()].map((x) => ({ ...x, porte: x.porte === 'nos' ? 'demais' : x.porte })));
      const pref = preferenciaLC123(ranking);
      this.fase_(FASES.DESEMPATE, pref.empate
        ? `Etapa de lances encerrada. Empate ficto (LC 123): ${pref.beneficiada.autor} pode cobrir o melhor lance.`
        : 'Etapa de lances encerrada. Não há empate ficto de ME/EPP.');
      if (pref.empate && pref.beneficiada.autor !== 'nos') {
        const me = this.concorrentes.find((c) => c.autor === pref.beneficiada.autor);
        const valor = Math.round((pref.lider.valor - 0.01) * 100) / 100;
        // A ME/EPP só cobre se o preço ainda vale a pena para ela (até ~3% abaixo do mínimo dela).
        if (me && valor >= me.minimo * 0.97) {
          this.registrar(me.autor, valor, me.porte);
          this.pendentes.push({ tipo: 'lance', valor, autor: me.autor, porte: me.porte, hora: this.hora(), desempate: true });
          this.pendentes.push({ tipo: 'mensagem', autor: 'Sistema', texto: `${me.autor} exerceu o direito de preferência e cobriu o melhor lance.`, hora: this.hora() });
        } else {
          this.pendentes.push({ tipo: 'mensagem', autor: 'Sistema', texto: `${pref.beneficiada.autor} não exerceu o direito de preferência.`, hora: this.hora() });
        }
      }
      this.depois = [
        () => {
          const lider = ordenarRanking([...this.melhores.values()])[0];
          this.fase_(FASES.NEGOCIACAO, lider?.autor === 'nos'
            ? 'Senhor fornecedor arrematante, é possível reduzir o valor ofertado? Envie a contraproposta pelo chat.'
            : `Negociação aberta com ${lider?.autor ?? 'o arrematante'}.`);
        },
        () => this.fase_(FASES.HABILITACAO, 'Convoco o arrematante a enviar os documentos de habilitação e a proposta ajustada no prazo do edital.'),
        () => { this.fase_(FASES.ENCERRADA, 'Sessão encerrada para este item.'); this.aberta = false; },
      ];
    }

    async proximoEvento() {
      if (this.fila) return this.fila.shift() || { tipo: 'encerrada' };
      if (this.pendentes.length) return this.pendentes.shift();
      if (!this.aberta) return { tipo: 'encerrada' };
      if (this.fase == null) {
        this.fimEm = this.agora() + this.abertaMs;
        this.fase_(FASES.ABERTA, this.mensagens.shift(), { fimEm: this.fimEm });
        return this.pendentes.shift();
      }
      if (!this.emLances()) {
        await new Promise((ok) => setTimeout(ok, this.etapaMs));
        if (!this.aberta) return { tipo: 'encerrada' };
        this.depois?.shift()?.();
        return this.pendentes.shift() || { tipo: 'tique' };
      }
      const falta = this.fimEm - this.agora();
      if (falta <= 0) { this.encerrarLances(); return this.pendentes.shift(); }
      const passo = this.passoMinMs != null
        ? this.passoMinMs + this.aleatorio() * ((this.passoMaxMs ?? this.passoMinMs) - this.passoMinMs)
        : this.passoMs * (0.6 + this.aleatorio() * 0.8);
      await new Promise((ok) => setTimeout(ok, Math.min(falta, passo)));
      if (!this.aberta) return { tipo: 'encerrada' };
      if (this.pendentes.length) return this.pendentes.shift();
      if (this.agora() >= this.fimEm) return { tipo: 'tique' };
      if (this.aleatorio() < 0.12 && this.mensagens.length) {
        return { tipo: 'mensagem', autor: 'Pregoeiro', texto: this.mensagens.shift(), hora: this.hora() };
      }
      // Um concorrente que ainda tem margem cobre a praça por um valor pequeno.
      const reducao = Math.max(0.01, Math.round(this.praca * (0.002 + this.aleatorio() * 0.01) * 100) / 100);
      const valor = Math.round((this.praca - reducao) * 100) / 100;
      const podem = this.concorrentes.filter((c) => valor >= c.minimo);
      if (!podem.length) return { tipo: 'tique' }; // ninguém desce mais: o tempo corre
      const c = podem[Math.floor(this.aleatorio() * podem.length)];
      this.praca = valor;
      this.registrar(c.autor, valor, c.porte);
      this.prorrogarSeNoFim();
      return { tipo: 'lance', valor, autor: c.autor, porte: c.porte, hora: this.hora() };
    }
  }

  const api = { STATUS, FASES, FASES_DE_LANCE, MARGEM_LC123, ehMeEpp, validarLimites, decidir, ordenarRanking, preferenciaLC123, Disputa, SalaSimulada, centavos };
  raiz.LHRobo = api;
  if (raiz.LH) raiz.LH.robo = api;
}(typeof window !== 'undefined' ? window : globalThis));
