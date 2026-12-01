/* =============================================================================
   Uso LicitaHub · Domínio: apuração de ganhos, perdas, margem e risco de preço
   Funções puras. Dinheiro SEMPRE em centavos inteiros.
   Fonte do resultado: robo_historico (vencemos + preco_fechamento), gravado pelo
   worker no modo real; na sala simulada, o fechamento local do robo-ao-vivo.
   Testes: testes/dominio-apuracao.test.js
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  const MARGEM_MINIMA_PADRAO = 5; // % abaixo disso o preço é "perigosamente baixo"

  const ROTULO_RESULTADO = { ganho: 'Ganho', perdido: 'Perdido', em_disputa: 'Em disputa', sem_lance: 'Sem lance' };
  const ROTULO_RISCO = {
    abaixo_do_custo: 'abaixo do custo',
    abaixo_do_minimo: 'abaixo do mínimo de segurança',
    margem_baixa: 'margem baixa',
  };

  /**
   * Aplica o fechamento ao item.
   * @param {import('./tipos.js').ItemLicitacao & { lanceAtualCentavos?: number|null }} item
   * @param {{ vencemos: boolean|null, precoFechamentoCentavos: number|null } | null} fechamento
   * @returns {import('./tipos.js').ItemLicitacao}
   */
  function resultadoDoItem(item, fechamento = null) {
    if (fechamento) {
      const r = fechamento.vencemos === true ? 'ganho' : fechamento.vencemos === false ? 'perdido' : 'em_disputa';
      return { ...item, resultado: r, precoFinalCentavos: fechamento.precoFechamentoCentavos ?? item.precoFinalCentavos ?? null };
    }
    if (item.resultado === 'ganho' || item.resultado === 'perdido') return item;
    return { ...item, resultado: item.lanceAtualCentavos != null || item.precoFinalCentavos != null ? 'em_disputa' : 'sem_lance' };
  }

  /** Preço que vale para a conta: o final; sem ele, o lance atual. */
  const precoDoItem = (item) => item.precoFinalCentavos ?? item.lanceAtualCentavos ?? null;

  /**
   * Margem sobre o preço (mesma fórmula do card do robô): (preço - custo) / preço.
   * Sem custo ou sem preço: tudo nulo (nunca inventa número).
   */
  function margemItem(item, preco = precoDoItem(item)) {
    const custo = item.custoCentavos;
    if (custo == null || preco == null || preco <= 0) return { margemPct: null, lucroUnitarioCentavos: null, lucroTotalCentavos: null };
    const unit = preco - custo;
    return { margemPct: (unit / preco) * 100, lucroUnitarioCentavos: unit, lucroTotalCentavos: unit * (Number(item.quantidade) || 1) };
  }

  /** Preço perigosamente baixo: abaixo do custo, do mínimo de segurança ou com margem menor que o limite. */
  function riscoPreco(item, preco = precoDoItem(item), { margemMinimaPct = MARGEM_MINIMA_PADRAO } = {}) {
    const motivos = [];
    if (preco == null) return { emRisco: false, motivos };
    if (item.custoCentavos != null && preco < item.custoCentavos) motivos.push('abaixo_do_custo');
    if (item.minimoCentavos != null && preco < item.minimoCentavos) motivos.push('abaixo_do_minimo');
    const { margemPct } = margemItem(item, preco);
    if (margemPct != null && margemPct >= 0 && margemPct < margemMinimaPct) motivos.push('margem_baixa');
    return { emRisco: motivos.length > 0, motivos };
  }
  const textoRisco = (motivos) => motivos.map((m) => ROTULO_RISCO[m] || m).join(', ');

  /** Valor total do item (preço x quantidade) em centavos. */
  const valorTotal = (item) => { const p = precoDoItem(item); return p == null ? null : p * (Number(item.quantidade) || 1); };

  /**
   * Resumo do que ganhou e perdeu.
   * margemMediaPct é ponderada pelo valor e só usa os ganhos COM custo informado.
   */
  function resumoGanhos(itens, opcoes) {
    const r = { total: 0, ganhos: 0, perdidos: 0, emDisputa: 0, semLance: 0, valorGanhoCentavos: 0, lucroGanhoCentavos: 0, margemMediaPct: null, ganhosSemCusto: 0, emRisco: 0 };
    let valorComCusto = 0;
    for (const i of itens || []) {
      r.total += 1;
      if (i.resultado === 'ganho') {
        r.ganhos += 1;
        const v = valorTotal(i) || 0;
        r.valorGanhoCentavos += v;
        const m = margemItem(i);
        if (m.lucroTotalCentavos == null) r.ganhosSemCusto += 1;
        else { r.lucroGanhoCentavos += m.lucroTotalCentavos; valorComCusto += v; }
      } else if (i.resultado === 'perdido') r.perdidos += 1;
      else if (i.resultado === 'em_disputa') r.emDisputa += 1;
      else r.semLance += 1;
      if (i.resultado !== 'perdido' && riscoPreco(i, undefined, opcoes).emRisco) r.emRisco += 1;
    }
    if (valorComCusto > 0) r.margemMediaPct = (r.lucroGanhoCentavos / valorComCusto) * 100;
    return r;
  }

  // --- CSV (Excel em português): ";" como separador, vírgula decimal, BOM e CRLF ---
  const decimal = (c) => (c == null ? '' : (c / 100).toFixed(2).replace('.', ','));
  /** Célula segura: aspas escapadas e sem fórmula (=, +, -, @ no início viram texto). */
  function celula(v) {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(,\d+)?$/.test(s)) s = `'${s}`;
    return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }
  const montarCsv = (cab, linhas) => `﻿${[cab, ...linhas].map((l) => l.map(celula).join(';')).join('\r\n')}\r\n`;

  function exportarCsv(itens, opcoes) {
    const cab = ['Item', 'Descrição', 'Resultado', 'Quantidade', 'Marca', 'Referência (R$)', 'Mínimo (R$)', 'Preço final (R$)', 'Custo (R$)', 'Margem (%)', 'Valor total (R$)', 'Alerta de preço'];
    const linhas = (itens || []).map((i) => {
      const m = margemItem(i);
      const r = riscoPreco(i, undefined, opcoes);
      return [i.numero, i.descricao, ROTULO_RESULTADO[i.resultado] || i.resultado, i.quantidade, i.marca ?? '',
        decimal(i.referenciaCentavos), decimal(i.minimoCentavos), decimal(i.precoFinalCentavos), decimal(i.custoCentavos),
        m.margemPct == null ? '' : m.margemPct.toFixed(1).replace('.', ','), decimal(valorTotal(i)), r.emRisco ? textoRisco(r.motivos) : ''];
    });
    return montarCsv(cab, linhas);
  }

  /** Último fechamento por item (a lista vem do mais recente para o mais antigo ou em qualquer ordem). */
  function fechamentoPorItem(fechamentos) {
    const mapa = new Map();
    for (const f of fechamentos || []) {
      if (!f.roboItemId) continue;
      const atual = mapa.get(String(f.roboItemId));
      if (!atual || String(f.encerradoEm) > String(atual.encerradoEm)) mapa.set(String(f.roboItemId), f);
    }
    return mapa;
  }

  LH.dominio = LH.dominio || {};
  LH.dominio.apuracao = {
    MARGEM_MINIMA_PADRAO, ROTULO_RESULTADO, resultadoDoItem, precoDoItem, margemItem, riscoPreco, textoRisco,
    valorTotal, resumoGanhos, exportarCsv, montarCsv, celula, fechamentoPorItem,
  };
}());
