// Leitura da sala do Compras.gov.br (mesmos marcadores de worker/adaptadores/seletores.js,
// conferidos ao vivo em 03/12/2026). Funções puras: rodam na página e nos testes (Node).
(function (raiz) {
  const SEL = Object.freeze({
    linhaItem: '.cp-itens-disputa',
    itemTitulo: '.cp-texto-item-08',
    fase: '[data-test=situacao-item]',
    tempo: '[data-test=tempo-restante]',
    melhorLance: '[data-test=valor-geral]',
    nossoLance: '[data-test=valor-fornec]',
  });
  const FASES = [
    [/etapa fechada|lance final|fechad/i, 'fechada'], // lance final fechado (nunca automático)
    [/prorroga/i, 'prorrogacao'],
    [/desempate|me\/?epp|lc\s*123|empate ficto/i, 'desempate'],
    [/negocia/i, 'negociacao'],
    [/habilita|aceita/i, 'habilitacao'],
    [/encerrad|finalizad/i, 'encerrada'],
    [/aberta|em disputa|lances/i, 'aberta'],
  ];

  /** "R$ 9,0700" -> 9.07 */
  function reais(texto) {
    const t = String(texto ?? '').replace(/[^\d,.-]/g, '');
    if (!t) return null;
    const n = Number(t.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  function fase(texto) {
    const t = String(texto ?? '');
    for (const [re, f] of FASES) if (re.test(t)) return f;
    return null;
  }
  /** "09:51" / "1:02:03" -> ms */
  function cronometro(texto) {
    const m = String(texto ?? '').match(/(?:(\d+):)?(\d{1,2}):(\d{2})/);
    if (!m) return null;
    return ((Number(m[1] || 0) * 3600) + Number(m[2]) * 60 + Number(m[3])) * 1000;
  }

  /** Linhas (texto já lido da tela) -> leitura no formato do servidor (LeituraLocal). */
  function montarLeitura(linhas, item, aviso = null) {
    const itens = (linhas || []).map((l) => {
      const titulo = String(l.titulo || '').replace(/\s+/g, ' ').trim();
      return { item: titulo.match(/^(\d+)/)?.[1] || null, situacao: String(l.situacao || '').trim(), restanteMs: cronometro(l.tempo), melhor: reais(l.melhorTexto), nosso: reais(l.nossoTexto) };
    }).filter((i) => i.item);
    const alvo = itens.find((i) => item != null && item !== '' && String(i.item) === String(item)) || ((item == null || item === '') ? itens[0] : null);
    const lances = [];
    if (alvo?.melhor != null) {
      const somos = alvo.nosso != null && Math.round(alvo.nosso * 10000) === Math.round(alvo.melhor * 10000);
      lances.push({ valor: alvo.melhor, autor: somos ? 'nos' : 'Concorrente', porte: 'demais', nosso: somos });
      if (!somos && alvo.nosso != null) lances.push({ valor: alvo.nosso, autor: 'nos', porte: 'demais', nosso: true });
    } else if (alvo?.nosso != null) {
      lances.push({ valor: alvo.nosso, autor: 'nos', porte: 'demais', nosso: true });
    }
    return {
      fase: alvo ? fase(alvo.situacao) : null,
      faseTexto: alvo ? alvo.situacao.slice(0, 120) || null : null,
      restanteMs: alvo?.restanteMs ?? null,
      lances,
      item: alvo?.item ?? null,
      aviso: aviso ? String(aviso).slice(0, 300) : (itens.length && !alvo ? `O item ${item} não está em disputa nesta tela.` : null),
    };
  }

  /** Lê as linhas da página (só no navegador). */
  function lerLinhas(doc) {
    const txt = (el, q) => (el.querySelector(q)?.innerText || '').replace(/\s+/g, ' ').trim();
    return [...doc.querySelectorAll(SEL.linhaItem)].map((el) => ({
      titulo: txt(el, SEL.itemTitulo), situacao: txt(el, SEL.fase), tempo: txt(el, SEL.tempo),
      melhorTexto: txt(el, SEL.melhorLance), nossoTexto: txt(el, SEL.nossoLance),
    }));
  }

  raiz.LeitorComprasnet = { SEL, reais, fase, cronometro, montarLeitura, lerLinhas };
}(typeof globalThis !== 'undefined' ? globalThis : this));
