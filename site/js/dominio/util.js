/* =============================================================================
   Uso LicitaHub · Domínio: utilitários compartilhados (funções puras)
   Texto, CNPJ, dinheiro em centavos inteiros e persistência local segura.
   Testes: testes/dominio-base.test.js
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  /** Minúsculas, sem acentos, espaços colapsados e aparados. */
  const normalizarTexto = (t) => String(t ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();

  const somenteDigitos = (t) => String(t ?? '').replace(/\D+/g, '');

  /** "11222333000181" -> "11.222.333/0001-81". Fora de 14 dígitos devolve só os dígitos. */
  function formatarCnpj(t) {
    const d = somenteDigitos(t);
    if (d.length !== 14) return d;
    return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  }

  /**
   * Reais -> centavos inteiros, sem erro de ponto flutuante.
   * Aceita número (12.34) ou texto brasileiro ("R$ 1.234,56", "12,3"). Inválido -> null.
   */
  function paraCentavos(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) return null;
      const c = Math.round(Number(`${v}e2`)); // 1.005 -> 101 (e não 100)
      return Number.isFinite(c) ? c : Math.round(v * 100);
    }
    let s = String(v).replace(/[R$\s ]/g, '');
    const negativo = s.startsWith('-');
    s = s.replace(/^-/, '');
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    const [int, dec = ''] = s.split('.');
    const c = Number(int) * 100 + Number((dec + '00').slice(0, 2)) + (Number(dec[2] || 0) >= 5 ? 1 : 0);
    return negativo ? -c : c;
  }

  /** Centavos -> reais (número). Use só para exibir ou enviar ao banco, nunca para somar. */
  const deCentavos = (c) => (c == null || !Number.isFinite(Number(c)) ? null : Math.round(Number(c)) / 100);

  const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const pct = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  /** Centavos -> "R$ 1.234,56". Nulo -> "—". */
  const formatarMoedaBRL = (centavos) => (centavos == null || !Number.isFinite(Number(centavos)) ? '—' : moeda.format(Math.round(Number(centavos)) / 100));

  /** 12.345 -> "12,3%". Nulo -> "—". */
  const formatarPercentual = (v) => (v == null || !Number.isFinite(Number(v)) ? '—' : `${pct.format(Number(v))}%`);

  /**
   * localStorage seguro: chave "licitahub:<usuario>:<nome>", try/catch em tudo e
   * memória como reserva (aba anônima, cota cheia, cookies bloqueados).
   * @param {string} usuario  Id do usuário (ou "anonimo").
   * @param {Storage} [armazenamento]  Injetável nos testes.
   */
  function persistenciaLocal(usuario, armazenamento) {
    const prefixo = `licitahub:${usuario || 'anonimo'}:`;
    const memoria = new Map();
    const loja = () => { try { return armazenamento || globalThis.localStorage || null; } catch { return null; } };
    return {
      obter(nome, padrao = null) {
        if (memoria.has(nome)) return JSON.parse(memoria.get(nome));
        try {
          const s = loja()?.getItem(prefixo + nome);
          if (s != null) return JSON.parse(s);
        } catch { /* fallback silencioso */ }
        return padrao;
      },
      salvar(nome, valor) {
        const s = JSON.stringify(valor);
        memoria.set(nome, s);
        try { loja()?.setItem(prefixo + nome, s); } catch { /* fica só na memória */ }
      },
      remover(nome) {
        memoria.delete(nome);
        try { loja()?.removeItem(prefixo + nome); } catch { /* nada */ }
      },
      chave: (nome) => prefixo + nome,
    };
  }

  LH.dominio = LH.dominio || {};
  LH.dominio.util = { normalizarTexto, somenteDigitos, formatarCnpj, paraCentavos, deCentavos, formatarMoedaBRL, formatarPercentual, persistenciaLocal };
}());
