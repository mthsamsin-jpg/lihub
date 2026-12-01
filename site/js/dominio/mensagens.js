/* =============================================================================
   Uso LicitaHub · Domínio: classificação e leitura das mensagens da disputa
   Funções puras (classificar, motivo, contadores, ordenar, destacar) e um
   pequeno estado de leitura com persistência local.
   Depende de: dominio/util.js, dominio/regrasClassificacao.js, dominio/historico.js
   Testes: testes/dominio-mensagens.test.js
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  const util = () => LH.dominio.util;
  const regrasPadrao = () => LH.dominio.regrasClassificacao;
  const ALFANUM = /[a-z0-9]/;

  /**
   * Normaliza guardando, para cada caractere normalizado, o índice no texto original.
   * Assim o trecho achado no texto normalizado vira um <mark> no texto original.
   */
  function normalizarComMapa(texto) {
    const s = String(texto ?? '');
    let norm = '';
    const mapa = [];
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (/\s/.test(c)) {
        if (norm && norm[norm.length - 1] !== ' ') { norm += ' '; mapa.push(i); }
        continue;
      }
      const n = c.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
      for (const ch of n) { norm += ch; mapa.push(i); }
    }
    return { norm, mapa };
  }

  const escRegex = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const trechoOriginal = (texto, mapa, ini, fim) => {
    const a = mapa[ini];
    const b = mapa[fim - 1] + 1;
    return { inicio: a, fim: b, trecho: String(texto).slice(a, b) };
  };

  /** Número do apelido: "fornecedor 06" -> 6. Sem número -> null. */
  const numeroApelido = (apelido) => {
    const m = String(apelido ?? '').match(/(\d+)\s*$/);
    return m ? Number(m[1]) : null;
  };

  /**
   * Procura a menção direta à empresa. Ordem: CNPJ, razão social, nome fantasia, apelido.
   * @returns {{ regra: string, trecho: string, inicio: number, fim: number } | null}
   */
  function acharMencao(texto, identidade, regras) {
    const t = String(texto ?? '');
    const id = identidade || {};

    // 1) CNPJ, com ou sem máscara: compara só os dígitos (exatos 14).
    const cnpj = util().somenteDigitos(id.cnpj);
    if (cnpj.length === 14) {
      const re = /\d[\d.\/\-\s]{12,22}\d/g;
      let m;
      while ((m = re.exec(t))) {
        if (util().somenteDigitos(m[0]) === cnpj) return { regra: 'cnpj', trecho: m[0], inicio: m.index, fim: m.index + m[0].length };
      }
    }

    const { norm, mapa } = normalizarComMapa(t);

    // 2) e 3) Razão social e nome fantasia: palavra inteira, sem caixa nem acento.
    for (const [regra, nome] of [['razao_social', id.razaoSocial], ['nome_fantasia', id.nomeFantasia]]) {
      const n = util().normalizarTexto(nome);
      if (n.length < regras.tamanhoMinimoNome) continue;
      const re = new RegExp(`(^|[^a-z0-9])(${escRegex(n)})(?![a-z0-9])`);
      const m = re.exec(norm);
      if (m) {
        const ini = m.index + m[1].length;
        return { regra, ...trechoOriginal(t, mapa, ini, ini + m[2].length) };
      }
    }

    // 4) Apelido na disputa: compara o NÚMERO inteiro (6 = 06, mas 6 != 16 != 60 != 600).
    const numeros = new Set((id.apelidosDisputa || []).map(numeroApelido).filter((n) => n != null));
    if (numeros.size) {
      const prefixos = regras.prefixosApelido.map(escRegex).join('|');
      const re = new RegExp(`(^|[^a-z0-9])((?:${prefixos}) ?(?:n(?:o|º|°|r)?\\.? ?)?(\\d+))(?![0-9])`, 'g');
      let m;
      while ((m = re.exec(norm))) {
        if (numeros.has(Number(m[3]))) {
          const ini = m.index + m[1].length;
          return { regra: 'apelido', ...trechoOriginal(t, mapa, ini, ini + m[2].length) };
        }
      }
    }
    return null;
  }

  /** Termos de ação e prazo presentes no texto (normalizados). */
  function acharAcoes(texto, regras) {
    const norm = util().normalizarTexto(texto);
    const acoes = regras.termosAcao.filter((termo) => new RegExp(`(^|[^a-z0-9])${escRegex(termo)}`).test(norm));
    const prazo = regras.padroesPrazo.some((re) => re.test(norm));
    return { acoes, prazo };
  }

  /**
   * Por que o evento recebeu o nível. Para destacar na tela.
   * @returns {{ nivel: 'critico'|'geral'|'lido', regra: string|null, trecho: string, inicio: number, fim: number, acoes: string[], prazo: boolean }}
   */
  function motivoClassificacao(evento, identidade, regras = regrasPadrao()) {
    const mencao = acharMencao(evento?.texto, identidade, regras);
    const { acoes, prazo } = acharAcoes(evento?.texto, regras);
    const base = { regra: mencao?.regra ?? null, trecho: mencao?.trecho ?? '', inicio: mencao?.inicio ?? -1, fim: mencao?.fim ?? -1, acoes, prazo };
    if (evento?.lido) return { nivel: 'lido', ...base };
    // Crítico = menção direta à empresa (com ou sem termo de ação). Ação sem menção é aviso geral.
    return { nivel: mencao ? 'critico' : 'geral', ...base };
  }

  /** @returns {'critico'|'geral'|'lido'} */
  const classificarEvento = (evento, identidade, regras = regrasPadrao()) => motivoClassificacao(evento, identidade, regras).nivel;

  const PESO = { critico: 0, geral: 1, lido: 2 };

  /** { criticos, gerais, naoLidos } de uma licitação (ou de todos, sem licitacaoId). */
  function contadores(eventos, identidade, licitacaoId = null, regras = regrasPadrao()) {
    const c = { criticos: 0, gerais: 0, naoLidos: 0 };
    for (const e of eventos || []) {
      if (licitacaoId != null && String(e.licitacaoId) !== String(licitacaoId)) continue;
      const n = e.nivel || classificarEvento(e, identidade, regras);
      if (n === 'critico') c.criticos += 1;
      if (n === 'geral') c.gerais += 1;
      if (n !== 'lido') c.naoLidos += 1;
    }
    return c;
  }

  /** Nível mais alto de um conjunto de contadores (para o selo da disputa). */
  const nivelMaisAlto = (c) => (c.criticos ? 'critico' : c.gerais ? 'geral' : 'lido');

  /** Críticos, depois gerais, depois lidos; dentro do grupo, a mais recente primeiro. Não altera a lista. */
  function ordenarPorPrioridade(eventos, identidade, regras = regrasPadrao()) {
    return [...(eventos || [])]
      .map((e) => ({ e, n: e.nivel || classificarEvento(e, identidade, regras) }))
      .sort((a, b) => PESO[a.n] - PESO[b.n] || String(b.e.dataHora).localeCompare(String(a.e.dataHora)))
      .map((x) => x.e);
  }

  /** HTML seguro do texto com <mark> no trecho que identificou a empresa. */
  function destacarHtml(texto, motivo, esc) {
    const t = String(texto ?? '');
    if (!motivo || motivo.inicio < 0 || motivo.fim <= motivo.inicio) return esc(t);
    return `${esc(t.slice(0, motivo.inicio))}<mark class="marca-termo">${esc(t.slice(motivo.inicio, motivo.fim))}</mark>${esc(t.slice(motivo.fim))}`;
  }

  /**
   * Estado de leitura: ids lidos por licitação, na persistência local.
   * TODO(integração): gravar em chat_mensagens.lida quando o evento vier do banco.
   * @param {{ obter: Function, salvar: Function }} persistencia  util.persistenciaLocal(...)
   */
  function criarLeitura(persistencia, { limite = 500 } = {}) {
    const cache = new Map();
    const chave = (lic) => `lidas:${lic}`;
    const lidas = (lic) => {
      if (!cache.has(lic)) cache.set(lic, new Set(persistencia.obter(chave(lic), []) || []));
      return cache.get(lic);
    };
    const gravar = (lic) => persistencia.salvar(chave(lic), [...lidas(lic)].slice(-limite));
    const historico = (dados) => LH.dominio.historico?.registrar?.({ origem: 'usuario', ...dados });

    return {
      estaLido: (e) => !!e.lido || lidas(String(e.licitacaoId)).has(String(e.id)),
      /** Devolve o evento com `lido` atualizado conforme o que foi salvo. */
      aplicar(e) { return this.estaLido(e) === !!e.lido ? e : { ...e, lido: true }; },
      marcarComoLido(e) {
        const lic = String(e.licitacaoId);
        if (this.estaLido(e)) return false;
        lidas(lic).add(String(e.id));
        gravar(lic);
        historico({ licitacaoId: lic, acao: 'mensagem_lida', antes: { eventoId: e.id, lido: false }, depois: { eventoId: e.id, lido: true } });
        return true;
      },
      /** Marca como lidos todos os eventos dessa licitação. Devolve quantos mudaram. */
      marcarTodosComoLidos(licitacaoId, eventos) {
        const lic = String(licitacaoId);
        const alvo = (eventos || []).filter((e) => String(e.licitacaoId) === lic && !this.estaLido(e));
        if (!alvo.length) return 0;
        alvo.forEach((e) => lidas(lic).add(String(e.id)));
        gravar(lic);
        historico({ licitacaoId: lic, acao: 'mensagens_todas_lidas', antes: { naoLidas: alvo.length }, depois: { naoLidas: 0 } });
        return alvo.length;
      },
    };
  }

  LH.dominio = LH.dominio || {};
  LH.dominio.mensagens = {
    classificarEvento, motivoClassificacao, contadores, nivelMaisAlto, ordenarPorPrioridade,
    destacarHtml, criarLeitura, numeroApelido, PESO,
  };
}());
