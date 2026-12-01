/* =============================================================================
   Uso LicitaHub · Domínio: filtros da busca (ativos, salvos e onde o termo casou)
   Funções puras + um pequeno repositório de filtros salvos na persistência local.
   Formato da tela (licitacoes.js -> ler()): { termo, orgao, modalidade, uf, municipio,
   tipo, min, max (reais), de, ate, plataformas[] }. FiltroBusca guarda valores em centavos.
   TODO(integração): tabela filtros_salvos no Supabase (hoje só neste navegador).
   Depende de: dominio/util.js
   Testes: testes/dominio-filtros.test.js
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  const util = () => LH.dominio.util;
  const LIMITE_SALVOS = 20;
  const texto = (v) => String(v ?? '').trim();

  /**
   * Formulário da busca -> FiltroBusca canônico (sem campos vazios, centavos, listas ordenadas).
   * @returns {import('./tipos.js').FiltroBusca & { orgao?: string, municipio?: string, tipo?: string }}
   */
  function filtroDoFormulario(f = {}) {
    const r = {};
    const set = (k, v) => { if (v != null && v !== '' && !(Array.isArray(v) && !v.length)) r[k] = v; };
    set('termo', texto(f.termo).replace(/\s+/g, ' ').slice(0, 200));
    set('orgao', texto(f.orgao).slice(0, 200));
    set('ufs', f.uf ? [texto(f.uf).toUpperCase()] : f.ufs ? [...f.ufs].map((u) => texto(u).toUpperCase()).filter(Boolean).sort() : []);
    set('municipio', texto(f.municipio).slice(0, 120));
    set('modalidades', f.modalidade ? [String(f.modalidade)] : f.modalidades ? [...f.modalidades].map(String).sort() : []);
    set('tipo', ['material', 'servico'].includes(f.tipo) ? f.tipo : '');
    set('portais', [...(f.plataformas || f.portais || [])].map(String).sort());
    // Valor vazio, zero ou negativo = sem filtro (a tela lê campo vazio como 0).
    const c = (v, k) => { const x = f[k] != null ? f[k] : v == null || v === '' ? null : util().paraCentavos(v); return x > 0 ? x : null; };
    set('valorMinCentavos', c(f.min, 'valorMinCentavos'));
    set('valorMaxCentavos', c(f.max, 'valorMaxCentavos'));
    set('aberturaDe', /^\d{4}-\d{2}-\d{2}$/.test(f.de || f.aberturaDe || '') ? (f.de || f.aberturaDe) : '');
    set('aberturaAte', /^\d{4}-\d{2}-\d{2}$/.test(f.ate || f.aberturaAte || '') ? (f.ate || f.aberturaAte) : '');
    return r;
  }

  /** FiltroBusca -> valores do formulário (para aplicar um filtro salvo). */
  function formularioDoFiltro(fb = {}) {
    return {
      termo: fb.termo || '', orgao: fb.orgao || '', uf: fb.ufs?.[0] || '', municipio: fb.municipio || '',
      modalidade: fb.modalidades?.[0] || '', tipo: fb.tipo || '', plataformas: fb.portais || [],
      min: fb.valorMinCentavos == null ? '' : util().deCentavos(fb.valorMinCentavos), max: fb.valorMaxCentavos == null ? '' : util().deCentavos(fb.valorMaxCentavos),
      de: fb.aberturaDe || '', ate: fb.aberturaAte || '',
    };
  }

  /** Assinatura estável: mesmos filtros (normalizados) = mesma assinatura. */
  const assinatura = (fb) => {
    const n = { ...fb };
    if (n.termo) n.termo = util().normalizarTexto(n.termo);
    if (n.orgao) n.orgao = util().normalizarTexto(n.orgao);
    if (n.municipio) n.municipio = util().normalizarTexto(n.municipio);
    return JSON.stringify(Object.keys(n).sort().map((k) => [k, n[k]]));
  };
  const mesmoFiltro = (a, b) => assinatura(a) === assinatura(b);

  const dataBr = (iso) => iso.split('-').reverse().join('/');
  /**
   * Chips legíveis do que está filtrando. `nomes` traduz códigos (modalidade, portal).
   * @returns {{ campo: string, rotulo: string }[]}
   */
  function filtrosAtivos(fb, nomes = {}) {
    const chips = [];
    const nome = (mapa, v) => nomes[mapa]?.[v] || v;
    if (fb.termo) chips.push({ campo: 'termo', rotulo: `“${fb.termo}”` });
    if (fb.ufs?.length) chips.push({ campo: 'ufs', rotulo: fb.municipio ? `${fb.municipio}/${fb.ufs[0]}` : fb.ufs.join(', ') });
    else if (fb.municipio) chips.push({ campo: 'municipio', rotulo: fb.municipio });
    if (fb.ufs?.length && fb.municipio) chips.push({ campo: 'municipio', rotulo: `Só ${fb.municipio}`, oculto: true });
    if (fb.modalidades?.length) chips.push({ campo: 'modalidades', rotulo: fb.modalidades.map((m) => nome('modalidades', m)).join(', ') });
    if (fb.tipo) chips.push({ campo: 'tipo', rotulo: fb.tipo === 'material' ? 'Materiais/produtos' : 'Serviços' });
    if (fb.portais?.length) chips.push({ campo: 'portais', rotulo: fb.portais.length <= 2 ? fb.portais.map((p) => nome('portais', p)).join(', ') : `${fb.portais.length} portais` });
    if (fb.orgao) chips.push({ campo: 'orgao', rotulo: `Órgão: ${fb.orgao}` });
    if (fb.valorMinCentavos != null) chips.push({ campo: 'valorMinCentavos', rotulo: `A partir de ${util().formatarMoedaBRL(fb.valorMinCentavos)}` });
    if (fb.valorMaxCentavos != null) chips.push({ campo: 'valorMaxCentavos', rotulo: `Até ${util().formatarMoedaBRL(fb.valorMaxCentavos)}` });
    if (fb.aberturaDe || fb.aberturaAte) {
      const r = fb.aberturaDe && fb.aberturaAte ? `Abertura ${dataBr(fb.aberturaDe)} a ${dataBr(fb.aberturaAte)}`
        : fb.aberturaDe ? `Abertura a partir de ${dataBr(fb.aberturaDe)}` : `Abertura até ${dataBr(fb.aberturaAte)}`;
      chips.push({ campo: 'abertura', rotulo: r });
    }
    return chips.filter((c) => !c.oculto);
  }

  /** Tira um filtro (o chip clicado). UF leva a cidade junto; "abertura" tira as duas datas. */
  function removerFiltro(fb, campo) {
    const r = { ...fb };
    if (campo === 'ufs') { delete r.ufs; delete r.municipio; } else if (campo === 'abertura') { delete r.aberturaDe; delete r.aberturaAte; } else delete r[campo];
    return r;
  }

  /**
   * Onde o termo da busca aparece: 'objeto' | 'itens' | 'orgao' | null.
   * `casa(texto, grupos)` é LH.termos.casa (mesma regra do destaque).
   * itensTexto: descrições dos itens, quando conhecidas. Sem elas, usa a camada da
   * busca do banco (1 a 3 = relevante; se não está no objeto nem no órgão, estava nos itens).
   */
  function ondeCasou(l, grupos, casa, itensTexto = null) {
    if (!grupos?.length) return null;
    if (casa(l.objeto || '', grupos)) return 'objeto';
    if (itensTexto != null) return casa(itensTexto, grupos) ? 'itens' : casa(l.orgao || '', grupos) ? 'orgao' : null;
    if (casa(l.orgao || '', grupos)) return 'orgao';
    return l.camada >= 1 && l.camada <= 3 ? 'itens' : null;
  }

  /**
   * Filtros salvos (FiltroSalvo[]) na persistência local.
   * @param {{ obter: Function, salvar: Function }} persistencia
   */
  function criarFiltrosSalvos(persistencia, { agora = () => new Date(), limite = LIMITE_SALVOS } = {}) {
    const CHAVE = 'filtros-salvos';
    const ler = () => persistencia.obter(CHAVE, []) || [];
    const gravar = (l) => persistencia.salvar(CHAVE, l);
    const limparNome = (n) => texto(n).replace(/\s+/g, ' ').slice(0, 60);
    const nomeEmUso = (l, nome, exceto) => l.some((x) => x.id !== exceto && util().normalizarTexto(x.nome) === util().normalizarTexto(nome));
    return {
      listar: () => ler().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
      /** Salva. Erros (Error com mensagem para a tela): nome vazio, nome repetido, filtro igual a outro, limite. */
      salvar(nome, filtros) {
        const l = ler();
        const n = limparNome(nome);
        if (!n) throw new Error('Dê um nome ao filtro.');
        if (nomeEmUso(l, n)) throw new Error(`Já existe um filtro chamado "${n}".`);
        const igual = l.find((x) => mesmoFiltro(x.filtros, filtros));
        if (igual) throw new Error(`Esses filtros já estão salvos como "${igual.nome}".`);
        if (l.length >= limite) throw new Error(`Você já tem ${limite} filtros salvos. Exclua algum para salvar outro.`);
        const d = agora();
        const novo = { id: `f-${d.getTime().toString(36)}-${l.length}`, nome: n, filtros: { ...filtros }, criadoEm: d.toISOString() };
        gravar([...l, novo]);
        return novo;
      },
      renomear(id, nome) {
        const l = ler();
        const n = limparNome(nome);
        if (!n) throw new Error('Dê um nome ao filtro.');
        if (nomeEmUso(l, n, id)) throw new Error(`Já existe um filtro chamado "${n}".`);
        const alvo = l.find((x) => x.id === id);
        if (!alvo) throw new Error('Filtro não encontrado.');
        alvo.nome = n;
        gravar(l);
        return alvo;
      },
      excluir(id) {
        const l = ler();
        const resto = l.filter((x) => x.id !== id);
        gravar(resto);
        return resto.length !== l.length;
      },
      obter: (id) => ler().find((x) => x.id === id) || null,
    };
  }

  LH.dominio = LH.dominio || {};
  LH.dominio.filtros = { LIMITE_SALVOS, filtroDoFormulario, formularioDoFiltro, assinatura, mesmoFiltro, filtrosAtivos, removerFiltro, ondeCasou, criarFiltrosSalvos };
}());
