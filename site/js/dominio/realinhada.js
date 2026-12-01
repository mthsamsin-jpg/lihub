/* =============================================================================
   Uso LicitaHub · Domínio: proposta realinhada, prazo de envio e contagem regressiva
   Funções puras (dinheiro em centavos inteiros) + um repositório simples de prazos.
   - Disputa por item: o unitário passa a ser o lance final do item.
   - Disputa por lote: todos os itens caem na MESMA proporção (lance final / total
     original), arredondando para baixo; o total nunca passa do lance final e a
     diferença de centavos que sobrar é informada.
   TODO(integração): prazo de envio em robo_pos_disputa (hoje fica no navegador).
   Depende de: dominio/util.js
   Testes: testes/dominio-realinhada.test.js
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  const util = () => LH.dominio.util;

  /** Total da linha em centavos (quantidade pode ter casas decimais). Arredonda para baixo. */
  const totalLinha = (unitarioCentavos, quantidade) => Math.floor(unitarioCentavos * (Number(quantidade) || 0) + 1e-9);
  const totalItens = (itens) => itens.reduce((s, i) => s + totalLinha(i.unitarioCentavos, i.quantidade), 0);

  /**
   * Disputa por ITEM: mantém só os itens ganhos, com o lance final como unitário.
   * @param {{ numero, descricao, unidade, quantidade, unitarioCentavos, marca }[]} itensProposta
   * @param {{ numero, precoFinalCentavos, descricao?, quantidade?, unidade? }[]} ganhos
   */
  function realinharPorItem(itensProposta, ganhos) {
    const porNumero = new Map((itensProposta || []).map((i) => [String(i.numero), i]));
    const itens = (ganhos || []).filter((g) => g.precoFinalCentavos != null).map((g) => {
      const base = porNumero.get(String(g.numero)) || {};
      return {
        numero: g.numero, descricao: base.descricao || g.descricao || '', unidade: base.unidade || g.unidade || 'UN',
        quantidade: base.quantidade ?? g.quantidade ?? 1, marca: base.marca || '',
        unitarioOriginalCentavos: base.unitarioCentavos ?? null, unitarioCentavos: g.precoFinalCentavos,
        semProposta: !porNumero.has(String(g.numero)),
      };
    });
    return { modo: 'item', itens, totalCentavos: totalItens(itens), sobraCentavos: 0 };
  }

  /**
   * Disputa por LOTE: reduz todos os itens na mesma proporção até caber no lance final.
   * Usa BigInt para não perder precisão em valores grandes.
   */
  function realinharPorLote(itensProposta, totalFinalCentavos) {
    const base = (itensProposta || []).filter((i) => Number(i.quantidade) > 0 && i.unitarioCentavos > 0);
    const original = totalItens(base);
    if (!base.length || !original || !(totalFinalCentavos > 0)) {
      return { modo: 'lote', itens: [], totalCentavos: 0, sobraCentavos: totalFinalCentavos || 0, totalOriginalCentavos: original, erro: 'Sem itens com preço para realinhar.' };
    }
    const alvo = BigInt(Math.round(totalFinalCentavos));
    const orig = BigInt(original);
    const itens = base.map((i) => ({
      numero: i.numero, descricao: i.descricao || '', unidade: i.unidade || 'UN', quantidade: i.quantidade, marca: i.marca || '',
      unitarioOriginalCentavos: i.unitarioCentavos,
      unitarioCentavos: Number((BigInt(i.unitarioCentavos) * alvo) / orig), // divisão inteira = para baixo
    }));
    // Quantidade fracionada pode estourar por arredondamento: tira 1 centavo do item de maior total até caber.
    let total = totalItens(itens);
    let guarda = 0;
    while (total > totalFinalCentavos && guarda++ < 10_000) {
      const maior = itens.reduce((m, x) => (totalLinha(x.unitarioCentavos, x.quantidade) > totalLinha(m.unitarioCentavos, m.quantidade) ? x : m));
      maior.unitarioCentavos -= 1;
      total = totalItens(itens);
    }
    return { modo: 'lote', itens, totalCentavos: total, sobraCentavos: totalFinalCentavos - total, totalOriginalCentavos: original, fator: Number(alvo) / original };
  }

  /**
   * Avisos da realinhada: abaixo do custo, abaixo do mínimo, item sem proposta e sobra no lote.
   * @param {{ custos?: Record<string, number>, minimos?: Record<string, number> }} ref  centavos por número do item
   */
  function conferirRealinhada(r, { custos = {}, minimos = {} } = {}) {
    const avisos = [];
    for (const i of r.itens) {
      const n = String(i.numero);
      if (custos[n] != null && i.unitarioCentavos < custos[n]) avisos.push({ tipo: 'abaixo_custo', numero: i.numero, texto: `Item ${n}: unitário ${util().formatarMoedaBRL(i.unitarioCentavos)} abaixo do custo (${util().formatarMoedaBRL(custos[n])}).` });
      if (minimos[n] != null && i.unitarioCentavos < minimos[n]) avisos.push({ tipo: 'abaixo_minimo', numero: i.numero, texto: `Item ${n}: unitário abaixo do mínimo de segurança (${util().formatarMoedaBRL(minimos[n])}).` });
      if (i.semProposta) avisos.push({ tipo: 'sem_proposta', numero: i.numero, texto: `Item ${n}: não estava na proposta salva; confira descrição, unidade e marca.` });
    }
    if (r.modo === 'lote' && r.sobraCentavos > 0) avisos.push({ tipo: 'sobra', texto: `Arredondamento: o total ficou ${util().formatarMoedaBRL(r.sobraCentavos)} abaixo do lance final do lote.` });
    if (r.erro) avisos.push({ tipo: 'erro', texto: r.erro });
    return avisos;
  }

  /**
   * Prazo citado na mensagem do pregoeiro (mesmas expressões da Parte 2).
   * "prazo de 2 horas", "em 30 minutos", "até 16:00" / "até as 14h30". Dias não são lidos
   * (corridos x úteis depende do edital): o usuário informa.
   * @returns {Date|null}
   */
  function extrairPrazo(texto, recebidaEm = new Date()) {
    const t = util().normalizarTexto(texto);
    const base = new Date(recebidaEm);
    let m = t.match(/\b(?:prazo de|em|dentro de)\s*(\d{1,3})\s*(min|minutos?|h|horas?)\b/);
    if (m) {
      const n = Number(m[1]);
      return new Date(base.getTime() + (m[2].startsWith('h') ? n * 3_600_000 : n * 60_000));
    }
    m = t.match(/\bate\s*(?:as\s*)?(\d{1,2})\s*(?::|h)\s*(\d{2})\b/);
    if (m) {
      const h = Number(m[1]);
      const mi = Number(m[2]);
      if (h > 23 || mi > 59) return null;
      const d = new Date(base);
      d.setHours(h, mi, 0, 0);
      if (d <= base) d.setDate(d.getDate() + 1); // "até 08:00" dito às 17h = amanhã
      return d;
    }
    return null;
  }

  /**
   * Contagem regressiva do prazo de envio.
   * nivel: 'ok' | 'atencao' (< 2 h) | 'critico' (< 30 min) | 'vencido'
   */
  function contagemRegressiva(prazo, agora = new Date()) {
    const ms = new Date(prazo).getTime() - new Date(agora).getTime();
    if (!Number.isFinite(ms)) return { ms: null, nivel: 'ok', texto: 'Sem prazo' };
    if (ms <= 0) return { ms, nivel: 'vencido', texto: 'Prazo vencido' };
    const min = Math.floor(ms / 60_000);
    const d = Math.floor(min / 1440);
    const h = Math.floor((min % 1440) / 60);
    const mm = min % 60;
    const texto = d ? `faltam ${d} d ${h} h` : h ? `faltam ${h} h ${String(mm).padStart(2, '0')} min` : min ? `faltam ${mm} min` : `faltam ${Math.ceil(ms / 1000)} s`;
    return { ms, nivel: ms < 30 * 60_000 ? 'critico' : ms < 2 * 3_600_000 ? 'atencao' : 'ok', texto };
  }

  /**
   * Prazos de envio por disputa (item do robô). sugestão (do chat) x confirmado (pelo usuário).
   * @param {{ obter: Function, salvar: Function }} persistencia
   */
  function criarPrazos(persistencia) {
    const CHAVE = 'prazos-envio';
    const ler = () => persistencia.obter(CHAVE, {}) || {};
    const gravar = (v) => persistencia.salvar(CHAVE, v);
    return {
      obter: (id) => ler()[id] || null,
      todos: () => ler(),
      /** Sugestão vinda de uma mensagem do chat (não substitui um prazo já confirmado). */
      sugerir(id, prazoIso, texto) {
        const v = ler();
        if (v[id]?.confirmado) return v[id];
        v[id] = { ...(v[id] || {}), sugerido: prazoIso, textoSugestao: String(texto || '').slice(0, 300) };
        gravar(v);
        return v[id];
      },
      confirmar(id, prazoIso, origem = 'manual') {
        if (!Number.isFinite(new Date(prazoIso).getTime())) throw new Error('Data e hora do prazo inválidas.');
        const v = ler();
        v[id] = { ...(v[id] || {}), confirmado: new Date(prazoIso).toISOString(), origem };
        gravar(v);
        return v[id];
      },
      remover(id) { const v = ler(); delete v[id]; gravar(v); },
    };
  }

  LH.dominio = LH.dominio || {};
  LH.dominio.realinhada = { totalLinha, totalItens, realinharPorItem, realinharPorLote, conferirRealinhada, extrairPrazo, contagemRegressiva, criarPrazos };
}());
