/* =============================================================================
   Uso LicitaHub · repo.js
   Um só jeito de as telas pedirem dados (todas as funções são assíncronas):
     - modo real: Supabase (com o login e o RLS do usuário) e a API do servidor;
     - modo demonstração: os dados de exemplo e o armazenamento do navegador.
   LH.repo é escolhido no início (js/app.js).
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  const dois = (n) => String(n).padStart(2, '0');
  const sem = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const COLUNAS = 'id, fonte, numero_controle_pncp, objeto, orgao_razao_social, uf, municipio, modalidade_nome, '
    + 'valor_estimado, data_publicacao, data_encerramento_proposta, sistema_origem, link_sistema_origem, link_pncp, orgao_esfera, '
    + 'unidade_codigo, numero_compra, ano_compra, municipio_ibge, processo';
  const EXTRAS = ['ie', 'im', 'regime', 'endereco', 'cep', 'representante', 'cpfRepresentante', 'cargo', 'banco', 'agencia', 'conta', 'tipoConta', 'pixTipo', 'pix', 'rgRepresentante', 'logo'];
  const POR_PAGINA = 20;

  // Licitações já vistas nesta visita (para abrir os detalhes sem buscar de novo).
  const cache = new Map();
  LH.licitacaoEmCache = (id) => cache.get(Number(id)) ?? LH.dados.licitacao(id);

  const emBrasilia = (d) => {
    const [data, hora] = d.toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).split(' ');
    return { data, hora: hora.slice(0, 5) };
  };
  /** Linha do banco -> formato usado pelas telas. */
  function normalizar(r) {
    const prazo = r.data_encerramento_proposta ? new Date(r.data_encerramento_proposta) : null;
    const l = {
      id: Number(r.id),
      numero: String(r.numero_controle_pncp || '').split('-').pop() || `Nº ${r.id}`,
      objeto: r.objeto || 'Objeto não informado',
      orgao: r.orgao_razao_social || 'Órgão não informado',
      uf: r.uf || '—',
      municipio: r.municipio || '',
      modalidade: r.modalidade_nome || 'Licitação',
      // O PNCP manda 0 quando o órgão não informa o valor (ou ele é sigiloso): vira "sem valor".
      valor: Number(r.valor_estimado) > 0 ? Number(r.valor_estimado) : null,
      abertura: prazo ? LH.datas.paraIso(prazo) : null,
      hora: prazo ? `${dois(prazo.getHours())}:${dois(prazo.getMinutes())}` : '',
      // Documento: sempre no horário de Brasília, qualquer que seja o fuso do computador.
      brasilia: prazo ? emBrasilia(prazo) : null,
      plataforma: r.sistema_origem || 'Não informada',
      publicada: r.data_publicacao ? LH.datas.paraIso(new Date(r.data_publicacao)) : null,
      fonte: ({ pncp: 'PNCP', manual: 'Manual' })[r.fonte] || String(r.fonte || 'PNCP').replaceAll('_', ' ').replace(/^./, (x) => x.toUpperCase()),
      linkPncp: r.link_pncp || null,
      numeroControle: r.numero_controle_pncp || null,
      processo: r.processo || null,
      linkDisputa: r.link_sistema_origem || null,
      esfera: r.orgao_esfera && r.orgao_esfera !== 'N' ? r.orgao_esfera : null,
      edital: r.numero_compra ? [r.numero_compra, r.ano_compra].filter(Boolean).join('/') : null,
      uasg: r.unidade_codigo || null,
      me_epp: false,
      tipo: r.tipo === 'material' ? 'Material' : r.tipo === 'servico' ? 'Serviço' : null,
      // CAPAG: município pelo IBGE, estado/DF pela UF. Órgão federal/estatal não tem nota.
      capagChave: r.orgao_esfera === 'M' && /^\d{7}$/.test(r.municipio_ibge || '') ? r.municipio_ibge
        : ['E', 'D'].includes(r.orgao_esfera) && r.uf ? `UF-${r.uf}` : null,
      capag: null,
    };
    cache.set(l.id, l);
    return l;
  }

  // Notas CAPAG (Tesouro) já consultadas nesta visita: chave -> nota ou null.
  const capagVistas = new Map();
  /** Preenche l.capag numa consulta só (tabela public.capag). Falha = sem selo, nunca quebra a lista. */
  async function anexarCapag(lista) {
    const faltam = [...new Set(lista.map((l) => l.capagChave).filter((c) => c && !capagVistas.has(c)))];
    if (faltam.length) {
      try {
        const { data } = await db().from('capag').select('chave, nota').in('chave', faltam);
        for (const c of faltam) capagVistas.set(c, null);
        for (const r of data || []) capagVistas.set(r.chave, r.nota);
      } catch { /* sem a tabela ou sem conexão: segue sem a nota */ }
    }
    for (const l of lista) l.capag = capagVistas.get(l.capagChave) ?? null;
    return lista;
  }

  /** Erro do banco em português (sem detalhes técnicos para o usuário). */
  // Regras (CHECK) do banco com mensagem útil para quem usa.
  const REGRAS = {
    robo_itens_regras_edital_objeto: 'As regras do edital estão em formato inválido. Preencha de novo os campos "Edital".',
    robo_itens_max_price_check: 'O preço teto precisa ser maior que zero.',
    robo_itens_min_floor_price_check: 'O preço mínimo (piso) precisa ser maior que zero.',
    robo_itens_piso_teto: 'O piso não pode ser maior que o preço teto.',
    robo_itens_piso_custo: 'O piso não pode ser menor que o seu custo.',
    robo_itens_descricao_check: 'A descrição do item precisa ter de 1 a 300 caracteres.',
    robo_itens_pregao_ref: 'O número do pregão está longo demais (máximo 120 caracteres).',
    robo_itens_quantidade: 'A quantidade precisa ser de 1 a 100 milhões.',
  };

  function erroBanco(error, contexto = 'Não foi possível concluir') {
    const msg = String(error?.message || '');
    // Detalhe técnico só no console (ajuda o suporte); a pessoa vê o aviso em português.
    try { console.error(`[LicitaHub] ${contexto}`, { code: error?.code, message: msg, details: error?.details, hint: error?.hint }); } catch { /* sem console */ }
    if (error?.code === '23514') {
      const regra = Object.keys(REGRAS).find((r) => msg.includes(`"${r}"`));
      if (regra) return new Error(REGRAS[regra]);
      return new Error(`${contexto}: algum valor está fora do permitido. Confira os campos.`);
    }
    // Coluna nova ainda não criada neste ambiente (ex.: regras_edital antes da migração).
    if ((error?.code === 'PGRST204' || error?.code === '42703') && /faixa_m(in|ax)_pct|max_lances_minuto/.test(msg)) {
      return new Error('Faixa plausível e limite de lances por minuto ainda não estão disponíveis neste ambiente (falta atualizar o banco). Deixe esses campos vazios e salve de novo.');
    }
    if ((error?.code === 'PGRST204' || error?.code === '42703') && /regras_edital/.test(msg)) {
      return new Error('As regras do edital ainda não estão disponíveis neste ambiente (falta atualizar o banco). Apague os campos "Edital" e salve de novo: o resto do item funciona normalmente.');
    }
    if (error?.code === '23505') return new Error('Esse registro já existe.');
    if (error?.code === '42501') return new Error('Você não tem permissão para fazer isso nesta organização.');
    if (/Failed to fetch|NetworkError/i.test(msg)) return new Error('Sem conexão com o banco de dados. Confira a internet.');
    if (error?.code === 'P0001' && msg) return new Error(msg); // mensagens dos gatilhos do banco (já em português)
    return new Error(`${contexto}. Tente de novo em instantes.`);
  }

  // Empresa: banco <-> tela
  const empresaParaTela = (r) => ({
    id: r.id, razao: r.razao_social, fantasia: r.nome_fantasia || '', cnpj: r.cnpj || '',
    porte: r.porte === 'DEMAIS' ? 'Demais' : (r.porte || 'ME'), uf: r.uf || '', cidade: r.municipio || '',
    email: r.email_contato || '', telefone: r.telefone_contato || '', ...(r.dados || {}),
  });
  const empresaParaBanco = (e) => ({
    razao_social: String(e.razao || '').trim().toUpperCase(),
    nome_fantasia: e.fantasia?.trim() || null,
    cnpj: LH.cnpj.limpar(e.cnpj),
    porte: e.porte === 'Demais' ? 'DEMAIS' : (e.porte || null),
    uf: e.uf || null,
    municipio: e.cidade?.trim() || null,
    email_contato: e.email?.trim() || null,
    telefone_contato: e.telefone?.trim() || null,
    dados: Object.fromEntries(EXTRAS.map((k) => [k, String(e[k] ?? '').trim()])),
  });
  const EMPRESA_VAZIA = { razao: '', fantasia: '', cnpj: '', porte: 'ME', uf: 'SP', cidade: '', email: '', telefone: '', ...Object.fromEntries(EXTRAS.map((k) => [k, ''])) };

  /** Favorita com prazo -> evento do calendário (marcado com estrela). */
  const eventoFavorita = (l) => ({
    id: `fav${l.id}`, data: l.abertura, hora: l.hora || '23:59', titulo: `★ Favorita encerra: ${l.objeto.slice(0, 70)}`,
    detalhe: l.orgao, tipo: 'favorita', licitacaoId: l.id,
  });

  // =========================================================================
  // Modo REAL
  // =========================================================================
  const db = () => LH.nuvem.cliente;
  const ctx = () => LH.nuvem.ctx;

  /** Trechos do nome do portal -> condição do PostgREST (sem vírgulas, parênteses nem espaços). */
  const padraoIlike = (p) => `*${String(p).replace(/[,()"]/g, '').replace(/\s+/g, '*')}*`;
  function filtroPlataformas(chaves) {
    const conds = [];
    for (const [chave, , partes] of LH.PLATAFORMAS) {
      if (chaves.includes(chave)) conds.push(...partes.map((p) => `sistema_origem.ilike.${padraoIlike(p)}`));
    }
    if (chaves.includes('outros')) {
      const todas = LH.PLATAFORMAS.flatMap(([, , partes]) => partes).map((p) => `sistema_origem.not.ilike.${padraoIlike(p)}`);
      conds.push(`and(${todas.join(',')})`, 'sistema_origem.is.null');
    }
    return conds.join(',');
  }
  const ORDEM_TABELA = {
    prazo: ['data_encerramento_proposta', { ascending: true }],
    relevancia: ['data_encerramento_proposta', { ascending: true }],
    valor: ['valor_estimado', { ascending: false, nullsFirst: false }],
    recentes: ['data_publicacao', { ascending: false, nullsFirst: false }],
  };
  /** Busca com filtro de plataforma / período de abertura (a função do banco não tem esses filtros). */
  async function buscarNaTabela(f, offset) {
    const agora = new Date().toISOString();
    const de = f.de ? `${f.de}T00:00:00-03:00` : null;
    let q = db().from('licitacoes').select(COLUNAS, { count: 'exact' })
      .gte('data_encerramento_proposta', de && de > agora ? de : agora);
    if (f.ate) q = q.lte('data_encerramento_proposta', `${f.ate}T23:59:59-03:00`);
    const termo = String(f.termo || '').trim();
    if (termo) q = q.textSearch('busca', termo, { type: 'websearch', config: 'portugues_sem_acento' });
    if (f.orgao) q = q.ilike('orgao_razao_social', `%${String(f.orgao).trim()}%`);
    if (f.uf) q = q.eq('uf', f.uf);
    if (f.municipio) q = q.ilike('municipio', String(f.municipio).trim());
    if (f.modalidade) q = q.eq('modalidade_id', Number(f.modalidade));
    if (f.min) q = q.gte('valor_estimado', f.min);
    if (f.max) q = q.lte('valor_estimado', f.max);
    if (f.plataformas?.length) q = q.or(filtroPlataformas(f.plataformas));
    const [coluna, opcoes] = ORDEM_TABELA[f.ordem] || ORDEM_TABELA.prazo;
    const { data, error, count } = await q.order(coluna, opcoes).order('id').range(offset, offset + POR_PAGINA - 1);
    if (error) throw erroBanco(error, 'A busca falhou');
    return { lista: await anexarCapag(data.map(normalizar)), total: count ?? data.length, porPagina: POR_PAGINA };
  }

  const real = {
    modo: 'real',
    modalidades: LH.MODALIDADES.map(([id, nome]) => [String(id), nome]),

    async buscar(f, offset = 0) {
      const municipios = (f.municipios?.length ? f.municipios : [f.municipio]).map((m) => String(m || '').trim()).filter(Boolean);
      const termo = String(f.termo || '').trim();
      // Plataforma: trechos do nome do sistema de origem (ilike) + "outros".
      const padrao = (p) => `%${String(p).replace(/[%_]/g, '').replace(/\s+/g, '%')}%`;
      const plataformas = (f.plataformas || []).filter((c) => c !== 'outros');
      const novos = {
        p_tipo: f.tipo || null,
        p_encerramento_de: f.de ? `${f.de}T00:00:00-03:00` : null,
        p_orgao: String(f.orgao || '').trim() || null,
        p_plataformas: LH.PLATAFORMAS.filter(([c]) => plataformas.includes(c)).flatMap(([, , partes]) => partes.map(padrao)),
        p_plataforma_outros: (f.plataformas || []).includes('outros'),
        p_plataformas_conhecidas: LH.PLATAFORMAS.flatMap(([, , partes]) => partes.map(padrao)),
      };
      const parametros = {
        p_termo: termo || null,
        p_ufs: f.ufs?.length ? f.ufs : (f.uf ? [f.uf] : null),
        p_modalidades: f.modalidades?.length ? f.modalidades.map(Number) : (f.modalidade ? [Number(f.modalidade)] : null),
        p_valor_min: f.min || null,
        p_valor_max: f.max || null,
        p_encerramento_ate: f.ate ? `${f.ate}T23:59:59-03:00` : null,
        p_somente_abertas: true,
        p_ordem: f.ordem === 'relevancia' && !termo ? 'prazo' : (f.ordem || 'prazo'),
        p_limite: POR_PAGINA,
        p_offset: offset,
      };
      let { data, error } = await db().rpc('buscar_licitacoes', { ...parametros, ...novos, ...(municipios.length ? { p_municipios: municipios } : {}) });
      // Banco ainda sem a função nova (supabase/atualizar-busca.sql não rodou): busca direto na tabela.
      if (error?.code === 'PGRST202') return buscarNaTabela(f, offset);
      if (error) throw erroBanco(error, 'A busca falhou');
      // A função de busca não devolve a esfera do órgão: lê só essa coluna, de uma vez.
      const esferas = new Map();
      if (data?.length) {
        const { data: extra } = await db().from('licitacoes').select('id, orgao_esfera, unidade_codigo, numero_compra, ano_compra, municipio_ibge').in('id', data.map((r) => r.id));
        for (const e of extra || []) esferas.set(Number(e.id), e);
      }
      // camada (1 exata, 2 principal, 3 relacionada, 4 restante; 0 = sem termo) e quantas há nela
      const lista = (data || []).map((r) => Object.assign(normalizar({ ...r, ...esferas.get(Number(r.id)), id: r.id }),
        { camada: r.camada ?? 0, totalCamada: r.total_camada == null ? null : Number(r.total_camada) }));
      await anexarCapag(lista);
      return { lista, total: data?.length ? Number(data[0].total) : null, porPagina: POR_PAGINA };
    },

    /**
     * Radar: licitações abertas por município (para o mapa).
     * f: { termo, ufs, municipios, modalidades (ids), de, ate }  ->  [{ uf, municipio, total }]
     */
    async radarContagem(f) {
      const { data, error } = await db().rpc('radar_contagem', {
        p_termo: f.termo || null,
        p_ufs: f.ufs?.length ? f.ufs : null,
        p_municipios: f.municipios?.length ? f.municipios : null,
        p_modalidades: f.modalidades?.length ? f.modalidades.map(Number) : null,
        p_abertura_de: f.de || null,
        p_abertura_ate: f.ate || null,
      });
      if (error?.code === 'PGRST202') {
        throw new Error('O mapa do Radar precisa da função radar_contagem: rode de novo o supabase/schema.sql no Supabase.');
      }
      if (error) throw erroBanco(error, 'A busca do Radar falhou');
      return (data || []).map((r) => ({ uf: r.uf, municipio: r.municipio, total: Number(r.total) }));
    },
    /** Radar: as licitações de um município (ao clicar no mapa), com os mesmos filtros. */
    async licitacoesDoMunicipio(f, uf, municipio) {
      let q = db().from('licitacoes').select(COLUNAS)
        .eq('uf', uf).eq('municipio', municipio)
        .gte('data_encerramento_proposta', new Date().toISOString());
      if (f.modalidades?.length) q = q.in('modalidade_id', f.modalidades.map(Number));
      if (f.de) q = q.gte('data_abertura_proposta', `${f.de}T00:00:00-03:00`);
      if (f.ate) q = q.lte('data_abertura_proposta', `${f.ate}T23:59:59-03:00`);
      // Palavras: mesmas regras da busca (começo de palavra; vírgula ou "or" = alternativas).
      const grupos = LH.termos.grupos(f.termo);
      const { data, error } = await q.order('data_encerramento_proposta', { ascending: true }).limit(grupos.length ? 1000 : 100);
      if (error) throw erroBanco(error, 'Não consegui carregar as licitações do município');
      return data.filter((r) => LH.termos.casa(r.objeto, grupos)).slice(0, 100).map(normalizar);
    },

    /** Observações do usuário: ids -> Map(id, texto). */
    // --- Inteligência de mercado (resultados homologados do PNCP) -------------
    async mercadoConcorrentes(busca) {
      const { data, error } = await db().rpc('mercado_concorrentes', { p_busca: busca, p_limite: 30 });
      if (error?.code === 'PGRST202') throw new Error('Falta a base de inteligência: rode o supabase/atualizar-inteligencia.sql no Supabase.');
      if (error) throw erroBanco(error, 'Não consegui consultar os concorrentes');
      return data || [];
    },
    async mercadoConcorrenteItens(ni) {
      const { data, error } = await db().rpc('mercado_concorrente_itens', { p_ni: ni, p_limite: 200 });
      if (error) throw erroBanco(error, 'Não consegui carregar o histórico do concorrente');
      return data || [];
    },
    async mercadoPrecos(termo, { ufs = [], unidade = '', desde = null } = {}) {
      const { data, error } = await db().rpc('mercado_precos', { p_termo: termo, p_ufs: ufs.length ? ufs : null, p_unidade: unidade || null, p_desde: desde });
      if (error?.code === 'PGRST202') throw new Error('Falta a base de inteligência: rode o supabase/atualizar-inteligencia.sql no Supabase.');
      if (error) throw erroBanco(error, 'Não consegui consultar os preços');
      return data || { amostras: 0 };
    },
    /** Pesquisa de Preço: registros reais (resultados homologados) de um item. */
    async mercadoPesquisa(termo, { uf = '', municipio = '', meses = 12 } = {}) {
      const { data, error } = await db().rpc('mercado_pesquisa', { p_termo: termo, p_ufs: uf ? [uf] : null, p_municipio: municipio || null, p_meses: meses, p_limite: 300 });
      if (error?.code === 'PGRST202') throw new Error('Falta a Fase 3 da inteligência: rode o supabase/atualizar-mercado-fase3.sql no Supabase.');
      if (error) throw erroBanco(error, 'Não consegui consultar os preços');
      return (data || []).map((r) => ({ ...r, unitario: Number(r.unitario), quantidade: r.quantidade == null ? null : Number(r.quantidade), fonte: 'PNCP' }));
    },
    /** Painel do concorrente: evolução mensal, órgãos, estados e portais (24 meses). */
    async mercadoConcorrentePainel(ni) {
      const { data, error } = await db().rpc('mercado_concorrente_painel', { p_ni: ni });
      if (error) return null; // sem a Fase 3 no banco: a tela mostra só o histórico
      return data;
    },
    async mercadoResumo() {
      const { count } = await db().from('mercado_resultados').select('id', { count: 'exact', head: true });
      const { data } = await db().from('mercado_resultados').select('data_resultado').order('data_resultado', { ascending: false }).limit(1);
      return { resultados: count ?? 0, ultimo: data?.[0]?.data_resultado || null };
    },
    async leituraAutomatica() {
      const { data, error } = await db().from('organizacoes').select('ia_automatica').eq('id', ctx().organizacao.id).maybeSingle();
      if (error) return null; // banco sem a coluna ainda
      return !!data?.ia_automatica;
    },
    async definirLeituraAutomatica(ligada) {
      const { error } = await db().from('organizacoes').update({ ia_automatica: !!ligada }).eq('id', ctx().organizacao.id);
      if (error) throw erroBanco(error, 'Não consegui mudar a leitura automática');
    },

    async observacoes(ids) {
      const lista = [...new Set(ids.map(Number))].filter(Boolean).slice(0, 200);
      if (!lista.length) return new Map();
      const { data, error } = await db().from('licitacao_observacoes').select('licitacao_id, texto').in('licitacao_id', lista);
      if (error?.code === '42P01' || error?.code === 'PGRST205') {
        throw new Error('Falta a tabela de observações: rode o supabase/atualizar-observacoes.sql no Supabase.');
      }
      if (error) throw erroBanco(error, 'Não consegui carregar as observações');
      return new Map(data.map((o) => [Number(o.licitacao_id), o.texto]));
    },
    /** Grava (ou apaga, se vazio) a observação do usuário na licitação. */
    async salvarObservacao(id, texto) {
      const tabela = db().from('licitacao_observacoes');
      const { error } = texto
        ? await tabela.upsert({ licitacao_id: Number(id), texto, atualizado_em: new Date().toISOString() }, { onConflict: 'user_id,licitacao_id' })
        : await tabela.delete().eq('licitacao_id', Number(id));
      if (error?.code === '42P01' || error?.code === 'PGRST205') {
        throw new Error('Falta a tabela de observações: rode o supabase/atualizar-observacoes.sql no Supabase.');
      }
      if (error) throw erroBanco(error, 'Não consegui salvar a observação');
    },

    /** Licitação pelo ID do LicitaHub, nº de controle PNCP ou link do PNCP (.../editais/CNPJ/ANO/SEQ). */
    async licitacaoPorCodigo(texto) {
      const t = String(texto || '').trim();
      if (/^\d{1,12}$/.test(t)) return (await real.licitacoes([Number(t)]))[0] || null;
      let q = null;
      const controle = /([0-9A-Z]{12}\d{2})-\d+-(\d+)\/(\d{4})/.exec(t.toUpperCase());
      const link = /([0-9A-Z]{12}\d{2})\/(\d{4})\/(\d+)/.exec(t.toUpperCase());
      if (controle) q = db().from('licitacoes').select(COLUNAS).eq('numero_controle_pncp', controle[0]);
      else if (link) q = db().from('licitacoes').select(COLUNAS).eq('orgao_cnpj', link[1]).eq('ano_compra', Number(link[2])).eq('sequencial_compra', Number(link[3]));
      else throw new Error('Use o ID (número), o nº de controle PNCP (ex.: 04628376000104-1-000060/2026) ou o link do PNCP.');
      const { data, error } = await q.limit(1);
      if (error) throw erroBanco(error, 'Não consegui procurar a licitação');
      return data?.[0] ? (await anexarCapag([normalizar(data[0])]))[0] : null;
    },
    async licitacoes(ids) {
      const lista = [...new Set(ids.map(Number))].filter(Boolean);
      if (!lista.length) return [];
      const { data, error } = await db().from('licitacoes').select(COLUNAS).in('id', lista.slice(0, 200));
      if (error) throw erroBanco(error, 'Não consegui carregar as licitações');
      return anexarCapag(data.map(normalizar));
    },

    async favoritos() {
      const { data, error } = await db().from('favoritos').select('licitacao_id');
      if (error) throw erroBanco(error, 'Não consegui carregar as favoritas');
      return new Set(data.map((f) => Number(f.licitacao_id)));
    },

    async alternarFavorito(id) {
      const { data: existe, error: e1 } = await db().from('favoritos').select('licitacao_id').eq('licitacao_id', id).maybeSingle();
      if (e1) throw erroBanco(e1);
      if (existe) {
        const { error } = await db().from('favoritos').delete().eq('licitacao_id', id);
        if (error) throw erroBanco(error);
        return false;
      }
      const { error } = await db().from('favoritos').insert({ licitacao_id: Number(id) });
      if (error) throw erroBanco(error);
      return true;
    },

    async kpis() {
      const desde = new Date(Date.now() - 86400000).toISOString();
      const [abertas, novas, crm] = await Promise.all([
        db().rpc('buscar_licitacoes', { p_limite: 1 }),
        db().from('licitacoes').select('id', { count: 'exact', head: true }).gte('data_publicacao', desde),
        db().from('crm_cards').select('id', { count: 'exact', head: true }).eq('organizacao_id', ctx().organizacao.id).eq('arquivado', false),
      ]);
      return {
        total: Number(abertas.data?.[0]?.total ?? 0), totalDesc: 'Abertas agora, vindas do PNCP',
        novas: novas.count ?? 0, acompanhando: crm.count ?? 0,
      };
    },

    // --- CRM ---------------------------------------------------------------
    etapas: () => ctx().etapas.map((e) => ({ id: e.id, nome: e.nome, cor: e.cor, tipo: e.tipo })),

    async quadro() {
      const c = ctx();
      if (!c.empresaAtual) return { etapas: real.etapas(), cartoes: [], semEmpresa: true };
      const { data, error } = await db().from('vw_crm_cards').select('*')
        .eq('organizacao_id', c.organizacao.id).eq('empresa_id', c.empresaAtual).eq('arquivado', false).order('posicao');
      if (error) throw erroBanco(error, 'Não consegui carregar o CRM');
      return {
        etapas: real.etapas(),
        cartoes: data.map((r) => ({
          id: r.id, etapaId: r.etapa_id, nota: r.observacoes || '',
          licitacao: normalizar({ ...r, id: r.licitacao_id, fonte: r.licitacao_fonte }),
        })),
      };
    },
    async moverCartao(id, etapaId) {
      const { error } = await db().from('crm_cards').update({ etapa_id: etapaId }).eq('id', id);
      if (error) throw erroBanco(error);
    },
    async adicionarAoCrm(licitacaoId) {
      const c = ctx();
      if (!c.empresaAtual) throw Object.assign(new Error('Cadastre a sua empresa antes de acompanhar licitações no CRM.'), { codigo: 'sem_empresa' });
      const { error } = await db().from('crm_cards').insert({
        organizacao_id: c.organizacao.id, empresa_id: c.empresaAtual, licitacao_id: Number(licitacaoId), etapa_id: c.etapas[0].id,
      });
      if (error?.code === '23505') throw Object.assign(new Error('Esta licitação já está no seu CRM.'), { codigo: 'ja_existe' });
      if (error) throw erroBanco(error, 'Não consegui adicionar ao CRM');
    },
    async removerCartao(id) {
      const { error } = await db().from('crm_cards').delete().eq('id', id);
      if (error) throw erroBanco(error);
    },
    async anotar(id, texto) {
      const { error } = await db().from('crm_cards').update({ observacoes: texto || null }).eq('id', id);
      if (error) throw erroBanco(error);
    },

    // --- Empresas ------------------------------------------------------------
    empresas: () => ctx().empresas.map(empresaParaTela),
    /** Relê o cadastro (outra aba, aparelho ou colega pode ter mudado). True se mudou. */
    async atualizarEmpresas() {
      const c = ctx();
      const { data, error } = await db().from('empresas').select('*').eq('organizacao_id', c.organizacao.id).eq('ativo', true).order('criado_em');
      if (error) throw erroBanco(error, 'Não consegui atualizar os dados das empresas');
      if (JSON.stringify(data) === JSON.stringify(c.empresas)) return false;
      c.empresas = data;
      if (!data.some((e) => e.id === c.empresaAtual)) c.empresaAtual = data[0]?.id ?? null;
      return true;
    },
    empresaAtualId: () => ctx().empresaAtual,
    escolherEmpresa: (id) => LH.nuvem.escolherEmpresa(id),
    limiteEmpresas: () => ctx().organizacao.limite_empresas,
    /** Empresa usada em propostas e declarações (síncrono). */
    empresaPerfil() {
      const atual = ctx()?.empresas.find((e) => e.id === ctx().empresaAtual);
      return atual ? empresaParaTela(atual) : { ...EMPRESA_VAZIA };
    },
    async salvarEmpresa(e) {
      const gravar = (linha) => (e.id
        ? db().from('empresas').update(linha).eq('id', e.id).select('id').single()
        : db().from('empresas').insert({ ...linha, organizacao_id: ctx().organizacao.id }).select('id').single());
      let r = await gravar(empresaParaBanco(e));
      // Banco ainda sem a coluna "dados" (schema.sql antigo): salva o principal e avisa.
      if (r.error?.code === 'PGRST204' && /dados/.test(r.error.message || '')) {
        const { dados, ...semDados } = empresaParaBanco(e);
        r = await gravar(semDados);
        if (!r.error) LH.aviso('Empresa salva. Endereço, representante e banco só ficam guardados depois de rodar o schema.sql novo no Supabase.', 'alerta', 9000);
      }
      if (r.error?.code === '23505') throw new Error('Este CNPJ já está cadastrado nesta organização.');
      if (r.error?.code === '23514') throw new Error('Confira o CNPJ e o porte: o banco recusou os dados.');
      if (r.error) throw erroBanco(r.error, 'Não consegui salvar a empresa');
      await LH.nuvem.carregarContexto();
      if (!e.id && !ctx().empresaAtual) LH.nuvem.escolherEmpresa(r.data.id);
      return r.data.id;
    },
    async removerEmpresa(id) {
      if (!LH.nuvem.podeGerenciar()) throw new Error('Só o dono ou um administrador da organização pode remover empresas.');
      // Os arquivos dos documentos saem antes: o banco não apaga arquivos do Storage.
      const pasta = `${ctx().organizacao.id}/${id}`;
      const { data: itens, error: e1 } = await db().storage.from('documentos').list(pasta, { limit: 1000 });
      if (e1) throw erroBanco(e1, 'Não consegui apagar os arquivos da empresa');
      const arquivos = (itens || []).filter((i) => i.id).map((i) => `${pasta}/${i.name}`);
      if (arquivos.length) {
        const { error: e2 } = await db().storage.from('documentos').remove(arquivos);
        if (e2) throw erroBanco(e2, 'Não consegui apagar os arquivos da empresa');
      }
      const { error } = await db().from('empresas').delete().eq('id', id);
      if (error) throw erroBanco(error, 'Não consegui remover a empresa');
      await LH.nuvem.carregarContexto();
    },

    // --- Agenda --------------------------------------------------------------
    async eventos() {
      const [quadro, favs, proprios, docs] = await Promise.all([real.quadro(), real.favoritos(), real.eventosProprios(), real.documentos()]);
      const favoritas = await real.licitacoes([...favs]);
      const doBanco = [
        ...quadro.cartoes.map((c) => c.licitacao).filter((l) => l.abertura && !favs.has(l.id))
          .map((l) => ({ id: `crm${l.id}`, data: l.abertura, hora: l.hora, titulo: `Prazo final: ${l.objeto.slice(0, 70)}`, detalhe: l.orgao, tipo: 'sessao' })),
        ...favoritas.filter((l) => l.abertura).map(eventoFavorita),
      ];
      return [...doBanco, ...proprios, ...vencimentosDe(docs.lista)].sort((a, b) => (a.data + a.hora).localeCompare(b.data + b.hora));
    },
    async licitacoesDoUsuario() {
      const [quadro, favs] = await Promise.all([real.quadro(), real.favoritos()]);
      const doCrm = quadro.cartoes.map((c) => c.licitacao);
      const ids = new Set(doCrm.map((l) => l.id));
      return [...doCrm, ...(await real.licitacoes([...favs].filter((id) => !ids.has(id))))];
    },

    // --- Leitura de edital (IA) ---------------------------------------------
    async analisar({ licitacaoId, arquivo }) {
      const corpo = { organizacao_id: ctx().organizacao.id };
      if (arquivo) {
        const nome = sem(arquivo.name).replace(/[^\w.-]+/g, '-').slice(-80) || 'edital.pdf';
        const caminho = `${ctx().organizacao.id}/${Date.now()}-${nome}`;
        const { error } = await db().storage.from('editais').upload(caminho, arquivo, { contentType: 'application/pdf' });
        if (error) throw erroBanco(error, 'Não consegui enviar o PDF');
        corpo.arquivo_path = caminho;
        corpo.nome_arquivo = arquivo.name;
      } else {
        corpo.licitacao_id = Number(licitacaoId);
      }
      return LH.nuvem.api('/api/editais/analisar', { metodo: 'POST', corpo });
    },
    analise: (id) => LH.nuvem.api(`/api/editais/analises/${encodeURIComponent(id)}`),
    async historico() {
      const { data, error } = await db().from('analises_edital')
        .select('id, status, arquivo_nome, criado_em, licitacao_id, licitacoes(objeto)')
        .eq('organizacao_id', ctx().organizacao.id).order('criado_em', { ascending: false }).limit(8);
      if (error) throw erroBanco(error, 'Não consegui carregar o histórico');
      return data.map((a) => ({ id: a.id, status: a.status, criado: a.criado_em, titulo: a.licitacoes?.objeto || a.arquivo_nome || 'Edital enviado' }));
    },
    async usoIa() {
      const inicio = `${LH.datas.hoje().slice(0, 7)}-01T00:00:00-03:00`;
      const { count } = await db().from('analises_edital').select('id', { count: 'exact', head: true })
        .eq('organizacao_id', ctx().organizacao.id).gte('criado_em', inicio).neq('status', 'erro')
        .or('modelo.is.null,modelo.neq.reaproveitado');
      return { usadas: count ?? 0, limite: ctx().organizacao.limite_analises_ia_mes };
    },

    // --- Conta e assinatura -----------------------------------------------------
    conta() {
      const c = ctx();
      return {
        nome: c.perfil.nome, telefone: c.perfil.telefone || '', email: LH.nuvem.usuario.email,
        organizacao: c.organizacao, papel: c.papel, assinatura: c.assinatura,
      };
    },
    /** Alerta por e-mail do Robô Turbo 2.0 desta pessoa (vai para o e-mail da conta). */
    async alertasRobo() {
      const { data, error } = await db().from('perfis').select('alerta_email').eq('id', LH.nuvem.usuario.id).single();
      if (error) throw erroBanco(error, 'Não consegui ler os seus alertas');
      return { email: !!data.alerta_email, enderecoEmail: LH.nuvem.usuario.email };
    },
    async salvarAlertasRobo({ email }) {
      const { error } = await db().from('perfis').update({ alerta_email: !!email }).eq('id', LH.nuvem.usuario.id);
      if (error) throw erroBanco(error, 'Não consegui salvar os alertas');
    },
    async salvarConta({ nome, telefone }) {
      const { error } = await db().from('perfis').update({ nome: nome.trim(), telefone: telefone.trim() || null }).eq('id', LH.nuvem.usuario.id);
      if (error) throw erroBanco(error, 'Não consegui salvar os seus dados');
      await LH.nuvem.carregarContexto();
    },
    async marketing() {
      const { data } = await db().from('vw_consentimentos_atuais').select('aceito').eq('tipo', 'comunicacoes_marketing').maybeSingle();
      return Boolean(data?.aceito);
    },
    async definirMarketing(aceito) {
      const { error } = await db().from('consentimentos').insert({ tipo: 'comunicacoes_marketing', versao: '2026-12-14', aceito, origem: 'app' });
      if (error) throw erroBanco(error);
    },
    trocarSenha: (nova) => LH.nuvem.trocarSenha(nova),
    async exportar() {
      const { data, error } = await db().rpc('exportar_meus_dados');
      if (error) throw erroBanco(error, 'Não consegui exportar os dados');
      return data;
    },
    async excluirConta() {
      await LH.nuvem.api('/api/conta', { metodo: 'DELETE' });
      await LH.nuvem.sair().catch(() => {});
    },
    /** Assinatura no cartão com cobrança automática a cada ciclo (única forma à venda). */
    async assinar(plano = 'starter', forma = 'recorrente') {
      const r = await LH.nuvem.api('/api/assinaturas/checkout', { metodo: 'POST', corpo: { organizacao_id: ctx().organizacao.id, plano, forma } });
      return r.url;
    },
    async cancelarAssinatura() {
      return LH.nuvem.api('/api/assinaturas/cancelar', { metodo: 'POST', corpo: { organizacao_id: ctx().organizacao.id } });
    },
    /** Arrependimento em 7 dias (CDC art. 49): cancela a renovação e registra o pedido de reembolso. */
    async pedirArrependimento() {
      return LH.nuvem.api('/api/assinaturas/arrependimento', { metodo: 'POST', corpo: { organizacao_id: ctx().organizacao.id } });
    },
    async consentimentos() {
      return (await LH.nuvem.api('/api/consentimentos')).consentimentos ?? [];
    },
    recarregar: () => LH.nuvem.carregarContexto(),

    // --- Documentos da empresa (tabela documentos + pasta "documentos") ---------
    async documentos() {
      const c = ctx();
      if (!c.empresaAtual) return { semEmpresa: true, lista: [] };
      const { data, error } = await db().from('documentos').select('id, nome, tipo, emissao, validade, arquivo_path, arquivo_nome')
        .eq('organizacao_id', c.organizacao.id).eq('empresa_id', c.empresaAtual).order('validade', { ascending: true, nullsFirst: false });
      if (error) throw erroBanco(error, 'Não consegui carregar os documentos');
      return { lista: data.map((d) => ({ id: d.id, nome: d.nome, tipo: d.tipo, emissao: d.emissao, validade: d.validade, arquivo: d.arquivo_nome || '', arquivoPath: d.arquivo_path })) };
    },
    async salvarDocumento(doc, arquivo) {
      const c = ctx();
      if (!c.empresaAtual) throw Object.assign(new Error('Cadastre a sua empresa antes de guardar documentos.'), { codigo: 'sem_empresa' });
      let caminho = doc.arquivoPath || null;
      let nomeArquivo = doc.arquivo || null;
      if (arquivo) {
        const nome = sem(arquivo.name).replace(/[^\w.-]+/g, '-').slice(-80) || 'documento.pdf';
        const novo = `${c.organizacao.id}/${c.empresaAtual}/${Date.now()}-${nome}`;
        const { error } = await db().storage.from('documentos').upload(novo, arquivo, { contentType: arquivo.type || 'application/pdf' });
        if (error) throw erroBanco(error, 'Não consegui enviar o arquivo (PDF, PNG ou JPG de até 10 MB)');
        if (caminho) await db().storage.from('documentos').remove([caminho]);
        caminho = novo;
        nomeArquivo = arquivo.name;
      }
      const linha = { nome: doc.nome.trim(), tipo: doc.tipo, emissao: doc.emissao || null, validade: doc.validade || null, arquivo_path: caminho, arquivo_nome: nomeArquivo };
      const r = doc.id
        ? await db().from('documentos').update(linha).eq('id', doc.id)
        : await db().from('documentos').insert({ ...linha, organizacao_id: c.organizacao.id, empresa_id: c.empresaAtual });
      if (r.error) throw erroBanco(r.error, 'Não consegui salvar o documento');
    },
    async removerDocumento(doc) {
      if (doc.arquivoPath) await db().storage.from('documentos').remove([doc.arquivoPath]);
      const { error } = await db().from('documentos').delete().eq('id', doc.id);
      if (error) throw erroBanco(error);
    },
    /** Link temporário do arquivo (padrão 2 min; o dossiê de catálogos pede 1 hora). */
    async abrirArquivo(doc, segundos = 120) {
      const { data, error } = await db().storage.from('documentos').createSignedUrl(doc.arquivoPath, Math.min(Math.max(Number(segundos) || 120, 60), 3600));
      if (error) throw erroBanco(error, 'Não consegui abrir o arquivo');
      return data.signedUrl;
    },
    // --- Catálogos (Fase 2 · Parte 7): tabela documentos, tipo "Catálogo"; arquivo em
    // documentos/<organização>/catalogos/ (as regras do Storage já cobrem a pasta).
    async catalogos() {
      const c = ctx();
      if (!c.empresaAtual) return { semEmpresa: true, lista: [] };
      const { data, error } = await db().from('documentos').select('id, nome, tipo, arquivo_path, arquivo_nome, criado_em')
        .eq('organizacao_id', c.organizacao.id).eq('empresa_id', c.empresaAtual).eq('tipo', 'Catálogo').order('nome');
      if (error) throw erroBanco(error, 'Não consegui carregar os catálogos');
      return { lista: data.map((d) => ({ id: d.id, nome: d.nome, tipo: d.tipo, arquivo: d.arquivo_nome || '', arquivoPath: d.arquivo_path })) };
    },
    async salvarCatalogo(nome, arquivo) {
      const c = ctx();
      if (!c.empresaAtual) throw Object.assign(new Error('Cadastre a sua empresa antes de guardar catálogos.'), { codigo: 'sem_empresa' });
      if (!arquivo) throw new Error('Escolha o arquivo do catálogo (PDF, PNG ou JPG de até 10 MB).');
      const limpo = sem(arquivo.name).replace(/[^\w.-]+/g, '-').slice(-80) || 'catalogo.pdf';
      const caminho = `${c.organizacao.id}/catalogos/${Date.now()}-${limpo}`;
      const up = await db().storage.from('documentos').upload(caminho, arquivo, { contentType: arquivo.type || 'application/pdf' });
      if (up.error) throw erroBanco(up.error, 'Não consegui enviar o catálogo (PDF, PNG ou JPG de até 10 MB)');
      const { error } = await db().from('documentos').insert({
        organizacao_id: c.organizacao.id, empresa_id: c.empresaAtual, nome, tipo: 'Catálogo', arquivo_path: caminho, arquivo_nome: arquivo.name.slice(0, 200),
      });
      if (error) { await db().storage.from('documentos').remove([caminho]); throw erroBanco(error, 'Não consegui salvar o catálogo'); }
    },

    // --- Propostas -------------------------------------------------------------
    async propostas() {
      const { data, error } = await db().from('propostas').select('id, numero, status, licitacao_id, licitacao_resumo, criado_em, total, empresa_id').eq('organizacao_id', ctx().organizacao.id).order('criado_em', { ascending: false });
      if (error) throw erroBanco(error, 'Não consegui carregar as propostas');
      return data.map(propostaParaTela);
    },
    async proposta(id) {
      const { data, error } = await db().from('propostas').select('*').eq('id', id).maybeSingle();
      if (error) throw erroBanco(error, 'Não consegui abrir a proposta');
      return data ? propostaParaTela(data) : null;
    },
    async proximoNumeroProposta() {
      const { data, error } = await db().rpc('proximo_numero_proposta', { p_org: ctx().organizacao.id });
      if (error || !data) throw erroBanco(error || {}, 'Não consegui gerar o número da proposta');
      return data;
    },
    async mudarStatusProposta(id, status) {
      const { error } = await db().from('propostas').update({ status }).eq('id', id);
      if (error) throw erroBanco(error, 'Não consegui mudar a situação');
    },
    async salvarProposta(p) {
      const linha = {
        numero: p.numero, status: p.status || 'Rascunho', licitacao_id: p.licitacaoId || null, licitacao_resumo: p.licitacao || null,
        validade_dias: Number(p.validade) || null, prazo: p.prazo || null, pagamento: p.pagamento || null,
        observacoes: p.observacoes || null, itens: p.itens || [], total: Number(p.total) || 0, empresa_id: ctx().empresas.some((e) => String(e.id) === String(p.empresaId)) ? p.empresaId : null,
        extras: p.extras || {},
      };
      // A situação muda só em "Minhas propostas": salvar o conteúdo não a desfaz.
      const gravar = ({ status, ...l }) => (p.id
        ? db().from('propostas').update(l).eq('id', p.id).select('id').single()
        : db().from('propostas').insert({ ...l, status, organizacao_id: ctx().organizacao.id }).select('id').single());
      let r = await gravar(linha);
      // Banco sem a coluna extras (atualizar-proposta-completa.sql não rodou): salva o resto.
      if (r.error?.code === '42703' || r.error?.code === 'PGRST204') {
        const { extras, ...semExtras } = linha;
        r = await gravar(semExtras);
        if (!r.error) LH.aviso('Proposta salva, mas as declarações e os dados bancários desta proposta só ficam guardados depois da atualização do banco.', 'alerta', 9000);
      }
      if (r.error?.code === '23505') throw new Error('Já existe uma proposta com este número. Recarregue a página e tente de novo.');
      if (r.error) throw erroBanco(r.error, 'Não consegui salvar a proposta');
      return r.data.id;
    },
    async removerProposta(id) {
      const { error } = await db().from('propostas').delete().eq('id', id);
      if (error) throw erroBanco(error);
    },

    // --- Radares ---------------------------------------------------------------
    async radares() {
      const ler = (colunas) => db().from('radares').select(colunas)
        .eq('organizacao_id', ctx().organizacao.id).order('criado_em', { ascending: false });
      let { data, error } = await ler('id, nome, palavras, ufs, municipios, modalidades, canais, ativo');
      // Coluna "municipios" ainda não criada (schema.sql antigo): lê sem ela.
      if (error?.code === '42703') ({ data, error } = await ler('id, nome, palavras, ufs, modalidades, canais, ativo'));
      if (error) throw erroBanco(error, 'Não consegui carregar os radares');
      return data.map((r) => ({ ...r, municipios: r.municipios || [] }));
    },
    async salvarRadar(r) {
      const linha = {
        nome: r.nome, palavras: r.palavras.slice(0, 20), ufs: r.ufs, municipios: r.municipios || [],
        modalidades: r.modalidades, canais: r.canais, ativo: r.ativo !== false,
      };
      const gravar = (l) => (r.id
        ? db().from('radares').update(l).eq('id', r.id)
        : db().from('radares').insert({ ...l, organizacao_id: ctx().organizacao.id }));
      let res = await gravar(linha);
      if (res.error?.code === '23514') {
        throw new Error('O raio tem municípios demais para salvar. Rode de novo o supabase/schema.sql (ele aumenta o limite) ou diminua o raio.');
      }
      if (res.error?.code === 'PGRST204' && linha.municipios.length) {
        throw new Error('Para salvar municípios no radar, rode de novo o supabase/schema.sql no Supabase (ele cria a coluna "municipios").');
      }
      if (res.error?.code === 'PGRST204') { const { municipios, ...semMunicipios } = linha; res = await gravar(semMunicipios); }
      if (res.error) throw erroBanco(res.error, 'Não consegui salvar o radar');
    },
    async removerRadar(id) {
      const { error } = await db().from('radares').delete().eq('id', id);
      if (error) throw erroBanco(error);
    },

    // --- Eventos do calendário criados pelo usuário ------------------------------
    async eventosProprios() {
      const { data, error } = await db().from('eventos').select('id, data, hora, titulo, detalhe, tipo').eq('organizacao_id', ctx().organizacao.id);
      if (error) throw erroBanco(error, 'Não consegui carregar a agenda');
      return data.map((e) => ({ ...e, hora: String(e.hora || '09:00').slice(0, 5), detalhe: e.detalhe || '', proprio: true }));
    },
    async salvarEvento(ev) {
      const { error } = await db().from('eventos').insert({
        organizacao_id: ctx().organizacao.id, data: ev.data, hora: ev.hora || null, titulo: ev.titulo, detalhe: ev.detalhe || null, tipo: ev.tipo,
      });
      if (error) throw erroBanco(error, 'Não consegui marcar o evento');
    },
    async removerEvento(id) {
      const { error } = await db().from('eventos').delete().eq('id', id);
      if (error) throw erroBanco(error);
    },

    // --- Monitoramento (Cadastro Comprasnet) ------------------------------------
    async monitoramento() {
      const { data, error } = await db().from('monitoramentos').select('cnpj, nome, pregoes, palavras').eq('organizacao_id', ctx().organizacao.id).maybeSingle();
      if (error) throw erroBanco(error, 'Não consegui carregar o monitoramento');
      const emp = real.empresaPerfil();
      return data ?? { cnpj: emp.cnpj || '', nome: emp.razao || '', pregoes: [], palavras: [emp.razao, 'convoca', 'anexo', 'prazo'].filter(Boolean) };
    },
    async salvarMonitoramento(cfg) {
      const { error } = await db().from('monitoramentos').upsert({
        organizacao_id: ctx().organizacao.id, cnpj: LH.cnpj.limpar(cfg.cnpj) || null, nome: cfg.nome || null,
        pregoes: cfg.pregoes || [], palavras: cfg.palavras || [],
      }, { onConflict: 'organizacao_id' });
      if (error) throw erroBanco(error, 'Não consegui salvar o monitoramento');
    },

    // --- Robô Turbo 2.0 ---
    /** Fechamentos de disputas da organização (base da previsão). */
    async roboHistorico() {
      const { data, error } = await db().from('robo_historico').select('descricao, desagio_pct, preco_fechamento, teto, vencemos, encerrado_em')
        .eq('organizacao_id', ctx().organizacao.id).order('encerrado_em', { ascending: false }).limit(500);
      if (error) throw erroBanco(error, 'Não consegui ler o histórico de fechamentos');
      return (data || []).map((h) => ({ descricao: h.descricao, desagioPct: Number(h.desagio_pct) }));
    },
    /** Fechamentos por item do robô (resultado e preço final), só leitura. Gravados pelo worker. */
    async roboFechamentos() {
      const { data, error } = await db().from('robo_historico').select('robo_item_id, descricao, teto, preco_fechamento, vencemos, encerrado_em')
        .eq('organizacao_id', ctx().organizacao.id).eq('origem', 'disputa').order('encerrado_em', { ascending: false }).limit(500);
      if (error) throw erroBanco(error, 'Não consegui ler os resultados das disputas');
      return (data || []).map((h) => ({
        roboItemId: h.robo_item_id, descricao: h.descricao, teto: numOuNulo(h.teto),
        precoFechamento: numOuNulo(h.preco_fechamento), vencemos: h.vencemos ?? null, encerradoEm: h.encerrado_em,
      }));
    },
    /** Histórico de ações do robô (robo_acoes, append-only). Falha não atrapalha o robô. */
    async registrarAcaoRobo(r) {
      const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const { error } = await db().from('robo_acoes').insert({
        organizacao_id: ctx().organizacao.id, origem: r.origem, acao: r.acao,
        robo_item_id: uuid.test(r.licitacaoId || '') ? r.licitacaoId : null,
        disputa_ref: r.licitacaoId ? String(r.licitacaoId).slice(0, 120) : null,
        antes: r.antes ?? null, depois: r.depois ?? null, // criado_em: sempre o relógio do banco
      });
      if (error && error.code !== '42P01' && error.code !== 'PGRST205') throw erroBanco(error, 'Não consegui gravar o histórico do robô');
    },
    /** Últimas ações da organização (mais recente primeiro), no formato RegistroHistorico. */
    async roboAcoes() {
      const { data, error } = await db().from('robo_acoes').select('id, disputa_ref, origem, acao, antes, depois, criado_em')
        .eq('organizacao_id', ctx().organizacao.id).order('criado_em', { ascending: false }).limit(500);
      if (error?.code === '42P01' || error?.code === 'PGRST205') return null; // tabela ainda não criada: usa o local
      if (error) throw erroBanco(error, 'Não consegui ler o histórico do robô');
      return (data || []).map((r) => ({ id: `db-${r.id}`, licitacaoId: r.disputa_ref || '', dataHora: r.criado_em, origem: r.origem, acao: r.acao, antes: r.antes, depois: r.depois }));
    },
    /** Linha do tempo (Etapa 1): sessões reais recentes da organização (30 dias). */
    async roboSessoesRecentes() {
      const desde = new Date(Date.now() - 30 * 86400_000).toISOString();
      const { data, error } = await db().from('robo_sessoes').select('id, robo_item_id, portal, pregao_ref, lote_ref, modo, status, erro, iniciado_em, encerrado_em')
        .eq('organizacao_id', ctx().organizacao.id).gte('iniciado_em', desde).order('iniciado_em', { ascending: false }).limit(200);
      if (error) throw erroBanco(error, 'Não consegui ler as sessões do robô');
      return data || [];
    },
    /** Linha do tempo (Etapa 1): telemetria estruturada de uma sessão (robo_eventos, só leitura). */
    async roboTelemetria(sessaoId) {
      const { data, error } = await db().from('robo_eventos').select('id, ts, modo, estado_antes, estado_depois, fase_sala, texto_bruto_lido, valor_lido, confianca, regra_aplicada, decisao, motivo, valor_calculado, resposta_portal_bruta, categoria_recusa, latencia_ms, tentativa_n, versao_robo')
        .eq('sessao_id', sessaoId).order('id', { ascending: true }).limit(5000);
      if (error?.code === '42P01' || error?.code === 'PGRST205') return null; // tabela ainda não criada
      if (error) throw erroBanco(error, 'Não consegui ler a linha do tempo do robô');
      return data || [];
    },
    /** Auditoria do modo real: eventos gravados pelo worker (lances, fases, mensagens, decisões). */
    async roboEventos(roboItemId) {
      const { data, error } = await db().from('auction_live_bids').select('tipo, autor, porte, valor, fase, texto, criado_em')
        .eq('robo_item_id', roboItemId).order('id', { ascending: false }).limit(1000);
      if (error) throw erroBanco(error, 'Não consegui ler a auditoria do robô');
      return data || [];
    },
    async roboItens() {
      const { data, error } = await db().from('robo_itens').select('*').eq('organizacao_id', ctx().organizacao.id).order('criado_em');
      if (error?.code === '42P01' || error?.code === 'PGRST205') throw new Error('Falta a tabela do Robô Turbo 2.0: rode o supabase/atualizar-robo.sql no Supabase.');
      if (error) throw erroBanco(error, 'Não consegui carregar os itens do Robô Turbo 2.0');
      return data.map(roboParaTela);
    },
    async salvarRoboItem(item) {
      const linha = roboParaBanco(item);
      const { data, error } = await (item.id
        ? db().from('robo_itens').update(linha).eq('id', item.id).select('*').single()
        : db().from('robo_itens').insert({ ...linha, organizacao_id: ctx().organizacao.id }).select('*').single());
      if (error) {
        // Sem a coluna regras_edital e sem regra a gravar (só apagando): salva o resto do item.
        if ((error.code === 'PGRST204' || error.code === '42703') && /regras_edital/.test(String(error.message)) && linha.regras_edital == null && 'regras_edital' in linha) {
          return this.salvarRoboItem({ ...item, regrasEdital: undefined });
        }
        throw erroBanco(error, 'Não consegui salvar o item');
      }
      return roboParaTela(data);
    },
    async roboEstado(id, { status, nossoLance, melhorLance, fase }) {
      const campos = { bid_status: status };
      if (fase !== undefined) campos.fase = fase;
      if (nossoLance !== undefined) campos.nosso_lance = nossoLance;
      if (melhorLance !== undefined) campos.melhor_lance = melhorLance;
      const { error } = await db().from('robo_itens').update(campos).eq('id', id);
      if (error) throw erroBanco(error, 'Não consegui gravar o estado do Robô Turbo 2.0');
    },
    async excluirRoboItem(id) {
      const { error } = await db().from('robo_itens').delete().eq('id', id);
      if (error) throw erroBanco(error, 'Não consegui excluir o item');
    },
  };

  const numOuNulo = (v) => (v == null || v === '' ? null : Number(v));
  function roboParaTela(r) {
    return {
      id: r.id, descricao: r.descricao, itemNumero: r.item_numero, licitacaoId: r.licitacao_id,
      teto: numOuNulo(r.max_price), custo: numOuNulo(r.supplier_cost), piso: numOuNulo(r.min_floor_price),
      decremento: numOuNulo(r.decremento) ?? 0.01, reducaoTipo: r.reducao_tipo || 'minima', reducaoValor: numOuNulo(r.reducao_valor),
      intervaloSeg: r.intervalo_seg ?? 20, status: r.bid_status || 'idle',
      plataforma: r.plataforma || 'comprasnet', quantidade: r.quantidade || 1,
      nossoPorte: r.nosso_porte || 'demais', fugirEmpate: !!r.fugir_empate, fase: r.fase || null,
      sniperSeg: r.sniper_seg ?? 0, margemMinPct: numOuNulo(r.margem_min_pct),
      pregaoRef: r.pregao_ref || null, loteRef: r.lote_ref || null, empresaId: r.empresa_id || null,
      linkProcesso: r.link_processo || null, disputaEm: r.disputa_em || null, pisoConfirmado: !!r.piso_confirmado,
      nossoLance: numOuNulo(r.nosso_lance), melhorLance: numOuNulo(r.melhor_lance),
      regrasEdital: r.regras_edital ?? null,
      faixaMinPct: numOuNulo(r.faixa_min_pct), faixaMaxPct: numOuNulo(r.faixa_max_pct), maxLancesMinuto: r.max_lances_minuto ?? null,
    };
  }
  function roboParaBanco(i) {
    return {
      descricao: i.descricao, item_numero: i.itemNumero || null, licitacao_id: i.licitacaoId || null,
      max_price: i.teto, supplier_cost: i.custo ?? null, min_floor_price: i.piso,
      decremento: i.decremento || 0.01, reducao_tipo: ['minima', 'percentual', 'valor_fixo'].includes(i.reducaoTipo) ? i.reducaoTipo : 'minima',
      reducao_valor: i.reducaoTipo && i.reducaoTipo !== 'minima' ? (i.reducaoValor ?? null) : null,
      intervalo_seg: i.intervaloSeg ?? 20, plataforma: i.plataforma || 'comprasnet',
      quantidade: i.quantidade || 1, nosso_porte: i.nossoPorte || 'demais', fugir_empate: !!i.fugirEmpate,
      sniper_seg: Math.max(0, Math.min(300, Math.round(i.sniperSeg ?? 0))), margem_min_pct: i.margemMinPct ?? null,
      pregao_ref: i.pregaoRef || null, lote_ref: i.loteRef || null,
      link_processo: i.linkProcesso || null, disputa_em: i.disputaEm || null, piso_confirmado: !!i.pisoConfirmado,
      ...(i.empresaId ? { empresa_id: i.empresaId } : {}),
      // Etapa 3: só envia quando há regra do edital (coluna regras_edital, migração pendente).
      ...(i.regrasEdital !== undefined ? { regras_edital: i.regrasEdital } : {}),
      // Etapas 4/5 (migração atualizar-robo-faixa-limite.sql): só vão ao banco quando preenchidos.
      ...(i.faixaMinPct != null ? { faixa_min_pct: i.faixaMinPct } : {}),
      ...(i.faixaMaxPct != null ? { faixa_max_pct: i.faixaMaxPct } : {}),
      ...(i.maxLancesMinuto != null ? { max_lances_minuto: i.maxLancesMinuto } : {}),
    };
  }

  /** Proposta do banco -> formato da tela. */
  function propostaParaTela(r) {
    return {
      id: r.id, numero: r.numero, status: r.status, licitacaoId: r.licitacao_id, licitacao: r.licitacao_resumo,
      criada: LH.datas.paraIso(new Date(r.criado_em)), validade: r.validade_dias || 60, prazo: r.prazo || '',
      pagamento: r.pagamento || '', observacoes: r.observacoes || '', itens: r.itens || [], total: Number(r.total) || 0,
      empresaId: r.empresa_id || null, extras: r.extras || {},
    };
  }

  /** Vencimentos de documentos viram prazos no calendário. */
  function vencimentosDe(lista) {
    return lista.filter((d) => d.validade)
      .map((d) => ({ id: `v${d.id}`, data: d.validade, hora: '23:59', titulo: `Vence: ${d.nome}`, detalhe: 'Gestor de documentos', tipo: 'prazo' }));
  }

  // =========================================================================
  // Modo DEMONSTRAÇÃO (dados de exemplo + navegador)
  // =========================================================================
  const ordens = {
    relevancia: (a, b) => a.abertura.localeCompare(b.abertura),
    prazo: (a, b) => a.abertura.localeCompare(b.abertura),
    valor: (a, b) => b.valor - a.valor,
    recentes: (a, b) => b.publicada.localeCompare(a.publicada),
  };
  const etapasDemo = () => LH.dados.etapas.map((e) => ({ id: e.id, nome: e.nome, cor: e.cor, tipo: e.id === 6 ? 'ganha' : e.id === 7 ? 'perdida' : 'aberta' }));

  /** Demonstração: aplica os filtros do Radar aos dados de exemplo. */
  function filtrarRadarDemo(f) {
    const grupos = LH.termos.grupos(f.termo);
    const municipios = new Set((f.municipios || []).map(sem));
    return LH.dados.licitacoes.filter((l) => {
      return LH.termos.casa(l.objeto, grupos)
        && (!f.ufs?.length || f.ufs.includes(l.uf))
        && (!municipios.size || municipios.has(sem(l.municipio)))
        && (!f.modalidades?.length || f.modalidades.map(LH.nomeModalidade).includes(l.modalidade))
        && (!f.de || l.abertura >= f.de)
        && (!f.ate || l.abertura <= f.ate);
    }).sort(ordens.prazo);
  }

  const demo = {
    modo: 'demo',
    modalidades: LH.MODALIDADES.map(([, nome]) => [nome, nome]),

    async buscar(f, offset = 0) {
      // Pirâmide de relevância (LH.termos.camada): nada some; as camadas ordenam primeiro.
      const grupos = LH.termos.grupos(f.termo);
      const municipios = (f.municipios?.length ? f.municipios : [f.municipio]).filter(Boolean).map(sem);
      const ufs = f.ufs?.length ? f.ufs : (f.uf ? [f.uf] : []);
      const modalidades = f.modalidades?.length ? f.modalidades : (f.modalidade ? [f.modalidade] : []);
      const lista = LH.dados.licitacoes.filter((l) => {
        return (!f.tipo || !l.tipo || (f.tipo === 'material') === (l.tipo === 'Material'))
          && (!f.orgao || sem(l.orgao).includes(sem(f.orgao)))
          && (!municipios.length || municipios.includes(sem(l.municipio)) || (!f.municipios?.length && sem(l.municipio).includes(municipios[0])))
          && (!modalidades.length || modalidades.includes(l.modalidade))
          && (!ufs.length || ufs.includes(l.uf))
          && (!f.min || l.valor >= f.min)
          && (!f.max || l.valor <= f.max)
          && (!f.ate || l.abertura <= f.ate)
          && (!f.de || l.abertura >= f.de)
          && (!f.plataformas?.length || f.plataformas.includes(LH.plataformaDe(l.plataforma)));
      }).map((l) => ({ l, c: LH.termos.camada({ objeto: l.objeto, secundario: l.orgao }, grupos) }));
      const ordem = ordens[f.ordem] || ordens.prazo;
      lista.sort((a, b) => a.c.camada - b.c.camada || (f.ordem === 'relevancia' ? b.c.nota - a.c.nota : 0) || ordem(a.l, b.l) || String(a.l.id).localeCompare(String(b.l.id)));
      const porCamada = {};
      for (const x of lista) porCamada[x.c.camada] = (porCamada[x.c.camada] || 0) + 1;
      const pagina = lista.slice(offset, offset + POR_PAGINA).map((x) => ({ ...x.l, camada: x.c.camada, totalCamada: porCamada[x.c.camada] }));
      return { lista: pagina, total: lista.length, porPagina: POR_PAGINA };
    },
    async radarContagem(f) {
      const contagem = new Map();
      for (const l of filtrarRadarDemo(f)) {
        const chave = `${l.uf}|${l.municipio}`;
        contagem.set(chave, { uf: l.uf, municipio: l.municipio, total: (contagem.get(chave)?.total || 0) + 1 });
      }
      return [...contagem.values()];
    },
    licitacoesDoMunicipio: async (f, uf, municipio) => filtrarRadarDemo(f).filter((l) => l.uf === uf && l.municipio === municipio),
    licitacoes: async (ids) => ids.map(LH.dados.licitacao).filter(Boolean),
    // Demonstração: observações neste navegador.
    // Inteligência de mercado: só com login (dados reais do PNCP).
    async mercadoConcorrentes() { throw new Error('A inteligência de mercado usa dados reais do PNCP: entre com a sua conta.'); },
    async mercadoConcorrenteItens() { return []; },
    async mercadoPrecos() { throw new Error('A inteligência de mercado usa dados reais do PNCP: entre com a sua conta.'); },
    async mercadoResumo() { return { resultados: 0, ultimo: null }; },
    mercadoPesquisa: null, // demonstração: a Pesquisa de Preço usa registros de exemplo
    async mercadoConcorrentePainel() { return null; },
    async leituraAutomatica() { return null; },
    async definirLeituraAutomatica() { throw new Error('Entre com a sua conta para ligar a leitura automática.'); },

    async observacoes(ids) {
      const todas = LH.estado.obter('observacoes') || {};
      return new Map(ids.filter((id) => todas[id]).map((id) => [Number(id), todas[id]]));
    },
    async salvarObservacao(id, texto) {
      const todas = { ...(LH.estado.obter('observacoes') || {}) };
      if (texto) todas[id] = texto; else delete todas[id];
      LH.estado.salvar('observacoes', todas);
    },
    favoritos: async () => new Set(LH.estado.obter('favoritos')),
    alternarFavorito: async (id) => LH.estado.alternarFavorito(Number(id)),
    kpis: async () => ({
      total: LH.dados.totais.plataforma, totalDesc: 'Na plataforma',
      novas: LH.dados.totais.novas24h, acompanhando: LH.estado.obter('crm').length,
    }),

    etapas: etapasDemo,
    async quadro() {
      return {
        etapas: etapasDemo(),
        cartoes: LH.estado.obter('crm').map((c) => ({ id: c.id, etapaId: c.etapa, nota: c.nota, licitacao: LH.dados.licitacao(c.licitacaoId) })).filter((c) => c.licitacao),
      };
    },
    async moverCartao(id, etapaId) {
      const crm = LH.estado.obter('crm');
      crm.find((c) => c.id === id).etapa = Number(etapaId);
      LH.estado.salvar('crm', crm);
    },
    async adicionarAoCrm(licitacaoId) {
      const crm = LH.estado.obter('crm');
      if (crm.some((c) => c.licitacaoId === Number(licitacaoId))) throw Object.assign(new Error('Esta licitação já está no seu CRM.'), { codigo: 'ja_existe' });
      crm.push({ id: LH.idNovo('c'), licitacaoId: Number(licitacaoId), etapa: 1, nota: '' });
      LH.estado.salvar('crm', crm);
    },
    async removerCartao(id) { LH.estado.salvar('crm', LH.estado.obter('crm').filter((c) => c.id !== id)); },
    async anotar(id, texto) {
      const crm = LH.estado.obter('crm');
      crm.find((c) => c.id === id).nota = texto;
      LH.estado.salvar('crm', crm);
    },

    async atualizarEmpresas() { return false; },
    empresas: () => LH.estado.obter('empresas').map((m) => ({ ...EMPRESA_VAZIA, ...m })),
    empresaAtualId: () => LH.estado.obter('empresas')[0]?.id ?? null,
    escolherEmpresa: () => {},
    limiteEmpresas: () => 10,
    empresaPerfil: () => ({ ...EMPRESA_VAZIA, ...LH.estado.obter('empresa') }),
    async salvarEmpresa(e) {
      if (e.perfil) { LH.estado.salvar('empresa', { ...LH.estado.obter('empresa'), ...e }); return 'perfil'; }
      const lista = LH.estado.obter('empresas');
      if (lista.some((m) => m.cnpj === LH.cnpj.limpar(e.cnpj) && m.id !== e.id)) throw new Error('Este CNPJ já está cadastrado nesta organização.');
      const nova = { ...e, id: e.id || LH.idNovo('m'), cnpj: LH.cnpj.limpar(e.cnpj), razao: String(e.razao).trim().toUpperCase() };
      LH.estado.salvar('empresas', [...lista.filter((m) => m.id !== nova.id), nova]);
      return nova.id;
    },
    async removerEmpresa(id) { LH.estado.salvar('empresas', LH.estado.obter('empresas').filter((m) => m.id !== id)); },

    eventos: async () => [
      ...LH.dados.eventosPadrao, ...(await demo.eventosProprios()), ...vencimentosDe(LH.estado.obter('documentos')),
      ...LH.estado.obter('favoritos').map(LH.dados.licitacao).filter((l) => l?.abertura).map(eventoFavorita),
    ]
      .sort((a, b) => (a.data + a.hora).localeCompare(b.data + b.hora)),
    licitacoesDoUsuario: async () => LH.dados.licitacoes,

    analisar: async () => { throw new Error('demo'); },
    analise: async () => null,
    historico: async () => [],
    usoIa: async () => ({ usadas: 4, limite: 30 }),

    conta() {
      const p = LH.estado.obter('perfil');
      return { nome: p.nome, telefone: p.telefone, email: p.email, organizacao: { nome: 'Minha organização', plano: 'starter', limite_empresas: 10, limite_analises_ia_mes: 30 }, papel: 'dono', assinatura: { status: 'trialing', teste_fim: new Date(Date.now() + 30 * 86400000).toISOString() } };
    },
    async salvarConta(d) { LH.estado.salvar('perfil', { ...LH.estado.obter('perfil'), ...d }); },
    marketing: async () => Boolean(LH.estado.obter('perfil').marketing),
    async definirMarketing(aceito) { LH.estado.salvar('perfil', { ...LH.estado.obter('perfil'), marketing: aceito }); },
    trocarSenha: async () => { throw new Error('Na demonstração não há senha para trocar.'); },
    async exportar() {
      const nomes = ['perfil', 'empresa', 'empresas', 'documentos', 'propostas', 'crm', 'favoritos', 'radares', 'eventos', 'comprasnet'];
      return { gerado_em: new Date().toISOString(), ...Object.fromEntries(nomes.map((n) => [n, LH.estado.obter(n)])) };
    },
    async excluirConta() { LH.estado.limparTudo(); },
    assinar: async () => { throw new Error('Na demonstração o pagamento não é aberto. Rode o site pelo servidor (npm run servidor).'); },
    cancelarAssinatura: async () => { throw new Error('Na demonstração não há assinatura para cancelar.'); },
    pedirArrependimento: async () => { throw new Error('Na demonstração não há assinatura para cancelar.'); },
    consentimentos: async () => [],
    recarregar: async () => {},

    // Documentos, propostas, radares, eventos e monitoramento no navegador
    documentos: async () => ({ lista: LH.estado.obter('documentos') }),
    async salvarDocumento(doc, arquivo) {
      const novo = { id: doc.id || LH.idNovo('d'), nome: doc.nome.trim(), tipo: doc.tipo, emissao: doc.emissao || LH.datas.hoje(), validade: doc.validade || null, arquivo: arquivo?.name || doc.arquivo || '' };
      LH.estado.salvar('documentos', [...LH.estado.obter('documentos').filter((d) => d.id !== novo.id), novo]);
    },
    async removerDocumento(doc) { LH.estado.salvar('documentos', LH.estado.obter('documentos').filter((d) => d.id !== doc.id)); },
    abrirArquivo: async () => { throw new Error('Na demonstração o arquivo não fica guardado.'); },
    // Demonstração: a ficha do catálogo fica no navegador; o arquivo não é guardado.
    catalogos: async () => ({ lista: (LH.estado.obter('documentos') || []).filter((d) => d.tipo === 'Catálogo') }),
    async salvarCatalogo(nome, arquivo) {
      const novo = { id: `cat-${Date.now()}`, nome, tipo: 'Catálogo', emissao: null, validade: null, arquivo: arquivo?.name || '' };
      LH.estado.salvar('documentos', [...(LH.estado.obter('documentos') || []), novo]);
    },

    async licitacaoPorCodigo(texto) {
      const t = String(texto || '').trim();
      return LH.dados.licitacoes.find((l) => String(l.id) === t || String(l.numero) === t) || null;
    },
    propostas: async () => LH.estado.obter('propostas'),
    proposta: async (id) => LH.estado.obter('propostas').find((p) => p.id === id) ?? null,
    async proximoNumeroProposta() {
      const ano = new Date().getFullYear();
      const anterior = LH.estado.obter('propostaNumeros') || {};
      const n = LH.propostasRegras.proximoNumero(LH.estado.obter('propostas').map((p) => p.numero), ano, anterior[ano]);
      LH.estado.salvar('propostaNumeros', { ...anterior, [ano]: n.ultimo });
      return n.numero;
    },
    async mudarStatusProposta(id, status) {
      LH.estado.salvar('propostas', LH.estado.obter('propostas').map((p) => (String(p.id) === String(id) ? { ...p, status } : p)));
    },
    async salvarProposta(p) {
      const nova = { ...p, id: p.id || LH.idNovo('p'), criada: p.criada || LH.datas.hoje() };
      LH.estado.salvar('propostas', [nova, ...LH.estado.obter('propostas').filter((x) => x.id !== nova.id)]);
      return nova.id;
    },
    async removerProposta(id) { LH.estado.salvar('propostas', LH.estado.obter('propostas').filter((p) => p.id !== id)); },

    radares: async () => LH.estado.obter('radares'),
    async salvarRadar(r) {
      const novo = { ...r, id: r.id || LH.idNovo('r'), ativo: r.ativo !== false };
      const lista = LH.estado.obter('radares');
      LH.estado.salvar('radares', r.id ? lista.map((x) => (x.id === r.id ? novo : x)) : [novo, ...lista]);
    },
    async removerRadar(id) { LH.estado.salvar('radares', LH.estado.obter('radares').filter((r) => r.id !== id)); },

    eventosProprios: async () => LH.estado.obter('eventos').map((e) => ({ ...e, proprio: true })),
    async salvarEvento(ev) { LH.estado.salvar('eventos', [...LH.estado.obter('eventos'), { ...ev, id: LH.idNovo('u') }]); },
    async removerEvento(id) { LH.estado.salvar('eventos', LH.estado.obter('eventos').filter((e) => e.id !== id)); },

    monitoramento: async () => LH.estado.obter('comprasnet'),
    async salvarMonitoramento(cfg) { LH.estado.salvar('comprasnet', { ...LH.estado.obter('comprasnet'), ...cfg, cnpj: LH.cnpj.limpar(cfg.cnpj) }); },

    // Robô Turbo 2.0 (demonstração: neste navegador)
    roboItens: async () => LH.estado.obter('robo') || [],
    roboHistorico: async () => [],
    roboEventos: async () => [],
    // Demonstração: sem banco. Os fechamentos da sala simulada ficam no robo-ao-vivo (local).
    roboFechamentos: async () => [],
    alertasRobo: async () => ({ email: false, enderecoEmail: 'voce@empresa.com.br', ...(LH.estado.obter('alertasRobo') || {}) }),
    salvarAlertasRobo: async (a) => { LH.estado.salvar('alertasRobo', a); },
    async salvarRoboItem(item) {
      const lista = LH.estado.obter('robo') || [];
      const salvo = { status: 'idle', nossoLance: null, melhorLance: null, ...item, id: item.id || LH.idNovo('r') };
      LH.estado.salvar('robo', item.id ? lista.map((i) => (i.id === item.id ? { ...i, ...salvo } : i)) : [...lista, salvo]);
      return salvo;
    },
    async roboEstado(id, campos) {
      const limpos = Object.fromEntries(Object.entries(campos).filter(([, v]) => v !== undefined));
      LH.estado.salvar('robo', (LH.estado.obter('robo') || []).map((i) => (i.id === id ? { ...i, ...limpos } : i)));
    },
    async excluirRoboItem(id) { LH.estado.salvar('robo', (LH.estado.obter('robo') || []).filter((i) => i.id !== id)); },
  };

  LH.repos = { real, demo };
  LH.repoInterno = { normalizar, erroBanco }; // usado pelos testes automáticos
  LH.repo = demo;
})();
