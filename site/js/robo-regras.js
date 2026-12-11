/* =============================================================================
   Uso LicitaHub · Etapa 3: catálogo de REGRAS DO PORTAL, classificação de recusas
   e política de retentativa (C4). Mesmo arquivo no navegador (LH.robo.regras) e no
   servidor (src/robo/regras.js). Funções puras.

   Separação de nomes:
   - "regra do portal" (este catálogo, por portal; edital pode sobrescrever por item
     só com fonte preenchida);
   - "política interna" = intervalo_seg do item (quanto o NOSSO robô espera entre os
     próprios lances). Não é regra do portal e não muda aqui.

   Regra não confirmada NÃO muda comportamento: fica no catálogo com confirmada=false
   e o valor mais conservador, só para consulta e para a retentativa do motor V2.
   ============================================================================= */
(function (raiz) {
  const PORTAIS_CATALOGO = Object.freeze({
    comprasnet: Object.freeze({
      intervalo_minimo_valor: Object.freeze({
        valor: null, unidade: 'R$ (lido na sala ou no edital)',
        descricao: 'O lance precisa ficar pelo menos o intervalo mínimo abaixo do MELHOR valor do item.',
        fonte: 'Recusa real do Compras.gov.br em 09/12/2026 12:33 UTC (auction_live_bids id 336 e 337, sessão a83bed37): '
          + '"O Lance Ofertado deve atender ao Intervalo Mínimo Entre Lances em relação ao melhor valor do item."',
        confirmada: true, confirmadaEm: '2026-12-09',
        fonteNormativa: 'IN SEGES/ME 73/2022, texto oficial (gov.br/compras, versão atualizada em 14/10/2024), art. 21 §2º: o intervalo mínimo "incidirá tanto em relação aos lances intermediários quanto em relação ao lance que cobrir a melhor oferta"; art. 22 §1º: "o edital preverá intervalo mínimo de diferença de valores ou de percentuais entre os lances". O VALOR é do edital. Confirmado também no Manual do Pregão Eletrônico pela Lei 14.133/2021 — Visão Fornecedor (Compras.gov.br, IN 73/2022), p. 38 (5.3.1).',
      }),
      tempo_entre_lances_proprios: Object.freeze({
        valor: 20, unidade: 's',
        descricao: 'Tempo mínimo entre dois lances do MESMO licitante.',
        fonte: 'A IN SEGES/ME 73/2022, texto oficial (gov.br/compras, versão atualizada em 14/10/2024) NÃO prevê intervalo de tempo entre lances (o único prazo em segundos é excluir o último lance em até 15 s, art. 21 §3º). Os 20 s vêm da IN SEGES/MP 3/2011, REVOGADA. Mantido só como valor conservador.',
        confirmada: false, confirmadaEm: null,
      }),
      modo_disputa: Object.freeze({
        valor: 'aberto', unidade: 'modo',
        descricao: 'Modo de disputa (aberto, aberto-fechado, fechado-aberto). Depende do edital.',
        fonte: 'O modo é do edital (não confirmado por pregão). Modos na IN SEGES/ME 73/2022, texto oficial (gov.br/compras, versão atualizada em 14/10/2024), art. 22: I aberto, II aberto e fechado, III fechado e aberto. Conservador: tratar como aberto com prorrogação.',
        confirmada: false, confirmadaEm: null,
      }),
      prorrogacao_modo_aberto: Object.freeze({
        valor: 120, unidade: 's',
        descricao: 'Modo aberto: etapa de 10 min; lance nos últimos 2 min prorroga por 2 min, sucessivamente (inclusive lances intermediários).',
        fonte: 'IN SEGES/ME 73/2022, texto oficial (gov.br/compras, versão atualizada em 14/10/2024), art. 23 caput ("a etapa de envio de lances durará dez minutos") e §1º (prorrogação "será de dois minutos e ocorrerá sucessivamente").',
        confirmada: true, confirmadaEm: '2026-12-11',
      }),
      alerta_inexequibilidade: Object.freeze({
        valor: '50%', unidade: 'do valor estimado ou do último lance do fornecedor',
        descricao: 'O sistema pede confirmação quando o lance fica abaixo de 50% do valor estimado ou abaixo de 50% do último lance do fornecedor.',
        fonte: 'Manual do Pregão Eletrônico pela Lei 14.133/2021 — Visão Fornecedor (Compras.gov.br, IN 73/2022), p. 42 (5.3.5 Inexequibilidade de lances): "o lance estiver abaixo de 50% do valor estimado" e "abaixo de 50% do último lance ofertado pelo fornecedor".',
        confirmada: true, confirmadaEm: '2026-12-11',
      }),
      exclusao_ultimo_lance: Object.freeze({
        valor: 15, unidade: 's',
        descricao: 'O fornecedor pode excluir o último lance uma única vez, em até 15 s (o robô NUNCA usa).',
        fonte: 'IN SEGES/ME 73/2022, art. 21 §3º; Manual do Pregão Eletrônico pela Lei 14.133/2021 — Visão Fornecedor (Compras.gov.br, IN 73/2022), p. 43 (5.3.6).',
        confirmada: true, confirmadaEm: '2026-12-11',
      }),
      desempate: Object.freeze({
        valor: 'ME/EPP (LC 123, art. 44) > disputa final (Lei 14.133, art. 60 I) > 5% do 2º lugar (IN 73, art. 23 §3º) > sorteio', unidade: 'ordem',
        descricao: 'Ordem de desempate parametrizada no sistema; ME/EPP até 5% acima do melhor preço pode cobrir em até 5 min após o fim dos lances.',
        fonte: 'Manual do Pregão Eletrônico pela Lei 14.133/2021 — Visão Fornecedor (Compras.gov.br, IN 73/2022), p. 41 (5.3.4); IN 73/2022, art. 28 e §2º (sorteio); LC 123/2006, art. 44 §2º e art. 45 §3º (texto do planalto.gov.br).',
        confirmada: true, confirmadaEm: '2026-12-11',
      }),
      etapas_modo_aberto_fechado: Object.freeze({
        valor: '15 min + até 10 min aleatório + lance fechado em até 5 min', unidade: 'texto',
        descricao: 'Modo aberto e fechado: sem prorrogação; encerramento aleatório e lance final sigiloso.',
        fonte: 'IN SEGES/ME 73/2022, texto oficial (gov.br/compras, versão atualizada em 14/10/2024), art. 24 caput ("terá duração de quinze minutos"), §1º ("período de até dez minutos, aleatoriamente determinado") e §2º ("em até cinco minutos"). Manual do Pregão Eletrônico pela Lei 14.133/2021 — Visão Fornecedor (Compras.gov.br, IN 73/2022), p. 39–40: tempo aleatório de até 10 min; na "Etapa Fechada" o autor da menor oferta e os até 10% superiores dão lance final sigiloso em até 5 min ou mantêm o último lance (o robô trata como fase \'fechada\': só com confirmação).',
        confirmada: true, confirmadaEm: '2026-12-11',
      }),
    }),
    bll: Object.freeze({
      intervalo_minimo_valor: Object.freeze({
        valor: null, unidade: 'R$ (edital)', descricao: 'Intervalo mínimo de valor entre lances.',
        fonte: 'Não confirmada: sem documentação oficial nem recusa real registrada. Conservador: o "Cobrir por" do item.',
        confirmada: false, confirmadaEm: null,
      }),
      tempo_entre_lances_proprios: Object.freeze({
        valor: 20, unidade: 's', descricao: 'Tempo mínimo entre dois lances do mesmo licitante.',
        fonte: 'Não confirmada (mesmo valor conservador do Compras.gov.br).', confirmada: false, confirmadaEm: null,
      }),
      modo_disputa: Object.freeze({
        valor: 'aberto', unidade: 'modo', descricao: 'Modo de disputa.',
        fonte: 'Não confirmada: varia por edital.', confirmada: false, confirmadaEm: null,
      }),
    }),
  });
  const CHAVES_REGRA = Object.freeze(['intervalo_minimo_valor', 'tempo_entre_lances_proprios', 'modo_disputa', 'prorrogacao_modo_aberto', 'etapas_modo_aberto_fechado', 'alerta_inexequibilidade', 'exclusao_ultimo_lance', 'desempate']);

  /**
   * Regras valendo para um item: catálogo do portal + sobrescritas do edital (regras_edital).
   * Sobrescrita SEM fonte é ignorada (e devolvida em "ignoradas").
   * @param {string} portal
   * @param {object|null} regrasEdital { chave: { valor, unidade?, fonte } }
   */
  function regrasDoItem(portal, regrasEdital = null) {
    const base = PORTAIS_CATALOGO[portal] || {};
    const regras = {}; const ignoradas = [];
    for (const k of CHAVES_REGRA) if (base[k]) regras[k] = { ...base[k], origem: 'portal' };
    for (const [k, r] of Object.entries(regrasEdital || {})) {
      if (!CHAVES_REGRA.includes(k)) { ignoradas.push({ chave: k, motivo: 'regra desconhecida' }); continue; }
      const fonte = typeof r?.fonte === 'string' ? r.fonte.trim() : '';
      if (!fonte) { ignoradas.push({ chave: k, motivo: 'sem fonte' }); continue; }
      if (r.valor == null || r.valor === '') { ignoradas.push({ chave: k, motivo: 'sem valor' }); continue; }
      regras[k] = { ...(regras[k] || {}), valor: r.valor, unidade: r.unidade || regras[k]?.unidade || '', fonte, confirmada: true, confirmadaEm: r.confirmadaEm || null, origem: 'edital' };
    }
    return { regras, ignoradas };
  }

  // ------------------------------------------------------------ classificação de recusas
  const CATEGORIAS = Object.freeze({
    INTERVALO_VALOR: 'INTERVALO_VALOR', INTERVALO_TEMPO: 'INTERVALO_TEMPO', FASE_ENCERRADA: 'FASE_ENCERRADA',
    SESSAO: 'SESSAO', DESCONHECIDA: 'DESCONHECIDA',
  });
  /**
   * Padrões SÓ de mensagens reais registradas (auction_live_bids, 09/12/2026).
   * INTERVALO_TEMPO ainda não tem mensagem real: nenhum padrão (cai em DESCONHECIDA).
   */
  const PADROES_RECUSA = Object.freeze([
    { categoria: CATEGORIAS.INTERVALO_VALOR, padrao: /intervalo\s+m[ií]nimo\s+entre\s+lances\s+em\s+rela[cç][aã]o\s+ao\s+melhor\s+valor/i, exemplo: 'auction_live_bids 336/337 (09/12 12:33 UTC)' },
    { categoria: CATEGORIAS.FASE_ENCERRADA, padrao: /todos\s+os\s+itens\s+est[aã]o\s+encerrados/i, exemplo: 'auction_live_bids 346 (09/12 12:34 UTC)' },
    { categoria: CATEGORIAS.SESSAO, padrao: /sua\s+sess[aã]o\s+pode\s+ter\s+expirado/i, exemplo: 'auction_live_bids 278–281 (09/12 12:10 UTC)' },
  ]);

  function classificarRecusa(texto) {
    const t = String(texto ?? '');
    for (const p of PADROES_RECUSA) if (p.padrao.test(t)) return p.categoria;
    return CATEGORIAS.DESCONHECIDA;
  }

  // ------------------------------------------------------------ retentativa (C4)
  const RETENTATIVA_PADRAO = Object.freeze({
    maxPorJanela: 3, janelaMs: 60_000, maxRecusasPorMinuto: 5, backoffBaseMs: 500, backoffMaxMs: 4000, jitter: 0.3,
  });

  /**
   * O que fazer depois de uma recusa. Puro: o relógio (agora) e o aleatório (rand) vêm de fora.
   * @param {{ categoria:string, historico:Array<{em:number, categoria:string}>, agora:number,
   *           tempoPortalSeg?:number, rand?:()=>number, cfg?:object }} x
   *   historico: recusas anteriores (sem a atual).
   * @returns {{acao:'retentar', esperaMs:number, tentativa:number}|{acao:'esperar', esperaMs:number}
   *          |{acao:'pausar', motivo:string}|{acao:'nao_retentar', motivo:string}}
   */
  function politicaRetentativa({ categoria, historico = [], agora, tempoPortalSeg = 20, rand = () => 0.5, cfg = {} }) {
    const c = { ...RETENTATIVA_PADRAO, ...cfg };
    const recentes = historico.filter((h) => agora - h.em < 60_000);
    if (recentes.length + 1 > c.maxRecusasPorMinuto) return { acao: 'pausar', motivo: 'recusas_por_minuto' };
    if (categoria === CATEGORIAS.DESCONHECIDA) return { acao: 'pausar', motivo: 'recusa_desconhecida' };
    if (categoria === CATEGORIAS.SESSAO) return { acao: 'pausar', motivo: 'sessao' };
    if (categoria === CATEGORIAS.FASE_ENCERRADA) return { acao: 'nao_retentar', motivo: 'fase_encerrada' };
    if (categoria === CATEGORIAS.INTERVALO_TEMPO) {
      return { acao: 'esperar', esperaMs: Math.max(0, Number(tempoPortalSeg) || 0) * 1000 };
    }
    if (categoria !== CATEGORIAS.INTERVALO_VALOR) return { acao: 'pausar', motivo: 'categoria_invalida' };
    const naJanela = historico.filter((h) => agora - h.em < c.janelaMs && h.categoria === CATEGORIAS.INTERVALO_VALOR).length;
    const tentativa = naJanela + 1;
    if (tentativa > c.maxPorJanela) return { acao: 'pausar', motivo: 'tentativas_por_janela' };
    const base = Math.min(c.backoffMaxMs, c.backoffBaseMs * 2 ** (tentativa - 1));
    const r = Math.min(1, Math.max(0, Number(rand()) || 0));
    const esperaMs = Math.round(base * (1 - c.jitter + 2 * c.jitter * r));
    return { acao: 'retentar', esperaMs, tentativa };
  }

  const api = { PORTAIS_CATALOGO, CHAVES_REGRA, regrasDoItem, CATEGORIAS, PADROES_RECUSA, classificarRecusa, RETENTATIVA_PADRAO, politicaRetentativa };
  raiz.LHRoboRegras = api;
  if (raiz.LH) { raiz.LH.robo = raiz.LH.robo || {}; raiz.LH.robo.regras = api; }
}(typeof window !== 'undefined' ? window : globalThis));
