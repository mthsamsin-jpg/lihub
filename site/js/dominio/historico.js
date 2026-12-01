/* =============================================================================
   Uso LicitaHub · Domínio: histórico de ações (RegistroHistorico)
   Quem chama: dominio/mensagens.js (mensagem_lida, mensagens_todas_lidas),
   dominio/alertas.js (som_silenciado, som_ativado), robo-ao-vivo.js (robo_iniciado,
   robo_pausado, robo_parado, disputa_encerrada) e modulos/robo.js (limites_alterados).
   Grava na persistência local (por usuário, com limite) e, no modo real, também
   na tabela public.robo_acoes (supabase/atualizar-robo-acoes.sql), append-only.
   Testes: testes/dominio-historico.test.js
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  const ACOES = {
    mensagem_lida: 'Mensagem marcada como lida',
    mensagens_todas_lidas: 'Todas as mensagens marcadas como lidas',
    som_silenciado: 'Som dos alertas silenciado',
    som_ativado: 'Som dos alertas ligado',
    robo_iniciado: 'Robô iniciado',
    robo_pausado: 'Robô pausado',
    robo_parado: 'Robô parado',
    disputa_encerrada: 'Disputa encerrada',
    limites_alterados: 'Piso, teto ou custo alterados',
  };

  /** Persistência em memória (quando util.js não está carregado, ex.: testes isolados). */
  const memoria = () => {
    const m = new Map();
    return { obter: (k, p) => (m.has(k) ? JSON.parse(m.get(k)) : p), salvar: (k, v) => m.set(k, JSON.stringify(v)) };
  };

  /**
   * @param {{ obter: Function, salvar: Function }} persistencia
   * @param {{ limite?: number, agora?: () => Date }} [opc]
   */
  function criarHistorico(persistencia, { limite = 1000, agora = () => new Date() } = {}) {
    const CHAVE = 'historico';
    let seq = 0;
    const ler = () => persistencia.obter(CHAVE, []) || [];
    return {
      /** @returns {import('./tipos.js').RegistroHistorico} */
      registrar({ licitacaoId = '', origem = 'usuario', acao, antes = null, depois = null }) {
        if (!acao) return null;
        seq += 1;
        const d = agora();
        const reg = {
          id: `h-${d.getTime().toString(36)}-${seq}`, licitacaoId: String(licitacaoId ?? ''), dataHora: d.toISOString(),
          origem: origem === 'sistema' ? 'sistema' : 'usuario', acao, antes, depois,
        };
        const lista = ler();
        lista.push(reg);
        persistencia.salvar(CHAVE, lista.slice(-limite));
        return reg;
      },
      /** Mais recente primeiro. Filtros opcionais: licitacaoId, acao, origem. */
      listar({ licitacaoId, acao, origem } = {}) {
        return ler()
          .filter((r) => (licitacaoId == null || r.licitacaoId === String(licitacaoId)) && (!acao || r.acao === acao) && (!origem || r.origem === origem))
          .sort((a, b) => String(b.dataHora).localeCompare(String(a.dataHora)));
      },
      limpar() { persistencia.salvar(CHAVE, []); },
    };
  }

  /** Texto curto de antes/depois para tabela e CSV. */
  function resumoValor(v) {
    if (v == null) return '';
    if (typeof v !== 'object') return String(v);
    return Object.entries(v).map(([k, x]) => `${k}: ${x ?? '—'}`).join(', ');
  }

  function exportarCsv(registros) {
    const ap = LH.dominio.apuracao;
    const cab = ['Data e hora', 'Origem', 'Ação', 'Disputa', 'Antes', 'Depois'];
    const linhas = (registros || []).map((r) => [r.dataHora, r.origem === 'sistema' ? 'Sistema' : 'Usuário', ACOES[r.acao] || r.acao, r.licitacaoId, resumoValor(r.antes), resumoValor(r.depois)]);
    return ap.montarCsv(cab, linhas);
  }

  // Instância do navegador: por usuário (troca de conta = outro histórico).
  let dono = null;
  let atual = null;
  const instancia = () => {
    const u = LH.nuvem?.usuario?.id || 'local';
    if (u !== dono || !atual) {
      dono = u;
      atual = criarHistorico(LH.dominio.util ? LH.dominio.util.persistenciaLocal(u) : memoria());
    }
    return atual;
  };

  LH.dominio = LH.dominio || {};
  LH.dominio.historico = {
    ACOES, criarHistorico, resumoValor, exportarCsv,
    /** Grava local e, no modo real, também na tabela robo_acoes (sem bloquear quem chamou). */
    registrar(dados) {
      const reg = instancia().registrar(dados);
      if (reg && LH.repo?.modo === 'real' && LH.repo.registrarAcaoRobo) {
        Promise.resolve().then(() => LH.repo.registrarAcaoRobo(reg)).catch((e) => console.warn('[histórico]', e?.message || e));
      }
      return reg;
    },
    listar: (filtro) => instancia().listar(filtro),
  };
}());
