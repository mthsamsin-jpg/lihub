/* =============================================================================
   Uso LicitaHub · Domínio: segurança do robô de lance (Fase 2 · Parte 10)
   - Simulação antes do real: o item só pode dar lances reais depois de uma rodada
     COMPLETA na sala simulada com os MESMOS limites (mudou piso/teto/custo/margem/
     decremento/redução = precisa simular de novo).
   - Auditoria: linhas legíveis das decisões, lances, fases e mensagens + CSV.
   TODO(integração): conferir a simulação também no servidor (precisa de uma coluna em
   robo_itens); hoje a exigência fica na tela.
   Depende de: dominio/util.js, dominio/apuracao.js (CSV)
   Testes: testes/seguranca-robo.test.js
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  const util = () => LH.dominio.util;

  /** Assinatura dos limites que mudam o comportamento do robô (em centavos, estável). */
  function assinaturaLimites(i) {
    const c = (v) => (v == null || v === '' ? '' : util().paraCentavos(Number(v)));
    return [c(i.piso), c(i.teto), c(i.custo), i.margemMinPct ?? '', c(i.decremento ?? 0.01), i.reducaoTipo || 'minima', i.reducaoValor ?? ''].join('|');
  }

  /**
   * Registro das simulações concluídas por item.
   * @param {{ obter: Function, salvar: Function }} persistencia
   */
  function criarEnsaios(persistencia) {
    const CHAVE = 'robo:ensaios';
    const ler = () => persistencia.obter(CHAVE, {}) || {};
    return {
      /** Chamado quando a sala simulada termina (fase encerrada) com o robô de verdade dando lances. */
      registrar(item, agora = new Date()) {
        const v = ler();
        v[item.id] = { assinatura: assinaturaLimites(item), em: agora.toISOString() };
        persistencia.salvar(CHAVE, v);
        return v[item.id];
      },
      /** { ok, motivo } para liberar o modo "lances reais". */
      situacao(item) {
        const e = ler()[item.id];
        if (!e) return { ok: false, motivo: 'Este item ainda não rodou na Sala Simulada. Simule uma disputa completa com estes limites antes de dar lances reais.' };
        if (e.assinatura !== assinaturaLimites(item)) return { ok: false, motivo: 'Os limites mudaram desde a última simulação (piso, teto, custo, margem ou redução). Simule de novo antes de dar lances reais.' };
        return { ok: true, em: e.em };
      },
    };
  }

  const ROTULO = { lance: 'Lance nosso', concorrente: 'Lance concorrente', decisao: 'Decisão', fase: 'Fase', mensagem: 'Mensagem', status: 'Situação', alerta: 'Alerta', emergencia: 'Parada de emergência' };
  const MOTIVOS = {
    vencendo: 'em 1º lugar: aguardando', sem_concorrente: 'sem concorrência: aguardando', fase: 'fora da fase de lances',
    empate_inevitavel: 'ME/EPP na faixa de 5% e o piso não deixa sair', piso: 'parou: cobrir exigiria ficar abaixo do piso',
    limites: 'parou: limites inválidos', fuga_empate: 'lance para sair da faixa da ME/EPP',
  };
  const textoMotivo = (m) => MOTIVOS[m] || m || '';

  /**
   * Registro de auditoria por item (local), com limite. Cada linha:
   * { dataHora, tipo, valor?, piso?, teto?, motivo?, texto? } (valores em reais).
   */
  function criarAuditoria(persistencia, { limite = 1000, agora = () => new Date() } = {}) {
    const chave = (id) => `robo:auditoria:${id}`;
    return {
      registrar(id, linha) {
        const l = persistencia.obter(chave(id), []) || [];
        l.push({ dataHora: agora().toISOString(), ...linha });
        persistencia.salvar(chave(id), l.slice(-limite));
      },
      listar: (id) => [...(persistencia.obter(chave(id), []) || [])].reverse(),
      limpar: (id) => persistencia.salvar(chave(id), []),
    };
  }

  /** Eventos de auction_live_bids (modo real) -> linhas de auditoria. */
  const deEventoReal = (ev) => ({
    dataHora: ev.criado_em, tipo: ev.tipo === 'lance' ? (ev.porte === 'nos' || ev.autor === 'nos' ? 'lance' : 'concorrente') : ev.tipo,
    valor: ev.valor == null ? null : Number(ev.valor), autor: ev.autor || null, motivo: null, texto: ev.texto || (ev.fase ? `fase: ${ev.fase}` : null),
  });

  function exportarAuditoriaCsv(linhas) {
    const dec = (v) => (v == null ? '' : Number(v).toFixed(2).replace('.', ','));
    const cab = ['Data e hora', 'Tipo', 'Valor (R$)', 'Piso vigente (R$)', 'Teto (R$)', 'Motivo / texto', 'Autor'];
    return LH.dominio.apuracao.montarCsv(cab, (linhas || []).map((l) => [l.dataHora, ROTULO[l.tipo] || l.tipo, dec(l.valor), dec(l.piso), dec(l.teto), textoMotivo(l.motivo) || l.texto || '', l.autor || '']));
  }

  LH.dominio = LH.dominio || {};
  LH.dominio.segurancaRobo = { assinaturaLimites, criarEnsaios, criarAuditoria, deEventoReal, exportarAuditoriaCsv, textoMotivo, ROTULO };
}());
