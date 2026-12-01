/* =============================================================================
   Uso LicitaHub · Domínio: biblioteca de catálogos (Fase 2 · Parte 7)
   O catálogo do fabricante é guardado UMA vez (tabela documentos, tipo "Catálogo";
   arquivo em documentos/<organização>/catalogos/) e sugerido para cada item.
   Nome gravado: "Marca · Produto/modelo" (montado e lido só por estas funções).
   Depende de: dominio/util.js
   Testes: testes/dominio-catalogos.test.js
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  const util = () => LH.dominio.util;
  const TIPO = 'Catálogo';
  const SEP = ' · ';
  const VAZIAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'para', 'com', 'a', 'o', 'as', 'os', 'um', 'uma', 'tipo', 'cor', 'un', 'und', 'unidade']);

  /** { marca, produto } -> "Marca · Produto" (cada parte até 90 caracteres, sem o separador). */
  function nomeCatalogo({ marca, produto }) {
    const limpar = (t) => String(t ?? '').replace(/\s*·\s*/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);
    const m = limpar(marca);
    const p = limpar(produto);
    if (!m && !p) throw new Error('Informe a marca ou o produto do catálogo.');
    return m && p ? `${m}${SEP}${p}` : m || p;
  }
  /** "Marca · Produto" -> { marca, produto }. Sem separador: tudo é produto. */
  function lerNomeCatalogo(nome) {
    const s = String(nome ?? '');
    const i = s.indexOf(SEP);
    return i < 0 ? { marca: '', produto: s.trim() } : { marca: s.slice(0, i).trim(), produto: s.slice(i + SEP.length).trim() };
  }

  /** Palavras relevantes (normalizadas, sem as vazias, com 2+ letras ou números). */
  const palavras = (t) => new Set(util().normalizarTexto(t).split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && !VAZIAS.has(w)));

  /**
   * Nota do catálogo para o item: marca igual = 50; cada palavra do produto presente na
   * descrição/marca do item soma até 50 (proporção das palavras do produto).
   */
  function notaCatalogo(item, cat) {
    const { marca, produto } = lerNomeCatalogo(cat.nome);
    const marcaItem = util().normalizarTexto(item.marca);
    const marcaCat = util().normalizarTexto(marca);
    const mesmaMarca = !!marcaItem && !!marcaCat && (marcaItem === marcaCat || marcaItem.includes(marcaCat) || marcaCat.includes(marcaItem));
    const alvo = palavras(`${item.descricao || ''} ${item.marca || ''}`);
    const prod = [...palavras(produto)];
    const comuns = prod.filter((w) => alvo.has(w)).length;
    const parteProduto = prod.length ? (comuns / prod.length) * 50 : 0;
    return { nota: (mesmaMarca ? 50 : 0) + parteProduto, mesmaMarca, comuns };
  }

  /**
   * Melhor catálogo para o item (só sugere com nota mínima: marca igual OU metade das
   * palavras do produto na descrição). Devolve { sugerido, alternativas[] } (até 5).
   */
  function sugerirCatalogo(item, catalogos, { notaMinima = 25 } = {}) {
    const ranqueados = (catalogos || [])
      .map((c) => ({ c, ...notaCatalogo(item, c) }))
      .filter((x) => x.nota >= notaMinima && (x.mesmaMarca || x.comuns > 0))
      .sort((a, b) => b.nota - a.nota || String(a.c.nome).localeCompare(String(b.c.nome), 'pt-BR'));
    return { sugerido: ranqueados[0]?.c || null, alternativas: ranqueados.slice(0, 5).map((x) => x.c) };
  }

  /**
   * Dossiê: cada item com o catálogo escolhido (escolhas: numero -> id do catálogo;
   * '' = nenhum). Sem escolha explícita, usa a sugestão.
   */
  function montarDossie(itens, catalogos, escolhas = {}) {
    const porId = new Map((catalogos || []).map((c) => [String(c.id), c]));
    const linhas = (itens || []).filter((i) => String(i.descricao || '').trim()).map((i) => {
      const k = String(i.numero);
      const escolhido = Object.prototype.hasOwnProperty.call(escolhas, k)
        ? (escolhas[k] ? porId.get(String(escolhas[k])) || null : null)
        : sugerirCatalogo(i, catalogos).sugerido;
      return { item: i, catalogo: escolhido };
    });
    const usados = [...new Map(linhas.filter((l) => l.catalogo).map((l) => [String(l.catalogo.id), l.catalogo])).values()];
    return { linhas, usados, semCatalogo: linhas.filter((l) => !l.catalogo).map((l) => l.item) };
  }

  /** Imagem pode ir dentro da página de impressão; PDF vai como arquivo separado. */
  const ehImagem = (cat) => /\.(png|jpe?g)$/i.test(cat.arquivo || cat.arquivoPath || '');

  LH.dominio = LH.dominio || {};
  LH.dominio.catalogos = { TIPO, nomeCatalogo, lerNomeCatalogo, notaCatalogo, sugerirCatalogo, montarDossie, ehImagem };
}());
