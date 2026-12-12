// Etapa 4: leitura confiável (funções puras). Flag ROBO_LEITURA_V2 (padrão: DESLIGADA).
//
// - CADEIA_SELETORES: por portal e fase, com status. A fase ABERTA do Compras.gov.br fica
//   PENDENTE_CAPTURA até chegar a captura real (não se inventa seletor) e bloqueia AUTOMATICO.
// - lerValorBR / validarObservacao: formato brasileiro estrito, > 0, coerência com o último
//   melhor valor (menor preço não sobe) e faixa plausível perto da proposta/teto.
// - compararLeituras: dupla leitura antes do envio (divergiu = não envia).
// - watchdog: sem leitura válida por X ms em fase ativa -> DESCONHECIDO.
// - layoutMudou: nenhum seletor casou na sala aberta -> alerta "layout do portal mudou".

export const FASES_ATIVAS = Object.freeze(['aberta', 'prorrogacao']);

/** Seletores do item no Compras.gov.br (os mesmos de seletores.js), com o status de cada fase. */
const SEL_ITEM_COMPRASNET = Object.freeze({
  linha: '.cp-itens-disputa', melhor: '[data-test=valor-geral]', nosso: '[data-test=valor-fornec]',
  fase: '[data-test=situacao-item]', tempo: '[data-test=tempo-restante]',
});
export const CADEIA_SELETORES = Object.freeze({
  // BLL (12/12/2026): nenhuma fase de lance capturada (modal do lote nunca gravado). Sem esta entrada a
  // trava liberava o AUTOMATICO para a BLL (auditoria F12). Fica PENDENTE_CAPTURA até a SOMBRA ao vivo.
  bll: Object.freeze({
    aberta: Object.freeze({ status: 'PENDENTE_CAPTURA', seletores: null, fonte: 'Sem captura do modal do lote com a disputa aberta (auditoria 12/12/2026).' }),
    prorrogacao: Object.freeze({ status: 'PENDENTE_CAPTURA', seletores: null, fonte: 'Sem captura da prorrogação na BLL.' }),
  }),
  comprasnet: Object.freeze({
    prorrogacao: Object.freeze({
      status: 'CONFIRMADO', seletores: SEL_ITEM_COMPRASNET,
      fonte: 'Leituras reais em prorrogação, 09/12/2026 (UASG 380119 60/2026, item 31): melhor valor lido e recusas do portal coerentes.',
    }),
    // Mesmos seletores (lidos ao vivo em 03/12, UNESP 54/2026), mas SEM captura salva da fase aberta.
    aberta: Object.freeze({
      status: 'PENDENTE_CAPTURA', seletores: SEL_ITEM_COMPRASNET,
      fonte: 'Sem captura salva da fase aberta. Até a captura real, a fase aberta não tem leitura confirmada e o AUTOMATICO fica bloqueado neste portal.',
    }),
  }),
});

/** Status dos seletores de uma fase (null = portal/fase fora da cadeia). */
export function statusSeletores(portal, fase) {
  return CADEIA_SELETORES[portal]?.[fase]?.status ?? null;
}

/** AUTOMATICO só com TODAS as fases de lance do portal confirmadas. */
export function automaticoLiberado(portal) {
  const c = CADEIA_SELETORES[portal];
  if (!c) return { ok: true, motivo: null }; // portal sem cadeia: as outras travas decidem
  const pendentes = FASES_ATIVAS.filter((f) => c[f]?.status !== 'CONFIRMADO');
  return pendentes.length
    ? { ok: false, motivo: `leitura da fase ${pendentes.join(', ')} PENDENTE_CAPTURA neste portal: automático bloqueado até a captura real` }
    : { ok: true, motivo: null };
}

/**
 * Valor em formato brasileiro ESTRITO: "R$ 1.234,56", "15,9500", "15,95". Ambíguo ("1.234",
 * "15.95", "1,2,3") ou vazio = inválido.
 * @returns {{ ok:boolean, valor:number|null, motivo:string|null }}
 */
export function lerValorBR(texto) {
  const t = String(texto ?? '').replace(/ /g, ' ').trim();
  if (!t || t === '-' || t === '--') return { ok: false, valor: null, motivo: 'vazio' };
  const m = t.match(/^(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*|\d+),(\d{2,4})$/);
  if (!m) return { ok: false, valor: null, motivo: `formato não brasileiro: "${t.slice(0, 30)}"` };
  const v = Number(`${m[1].replace(/\./g, '')}.${m[2]}`);
  if (!Number.isFinite(v) || v <= 0) return { ok: false, valor: null, motivo: 'valor não positivo' };
  return { ok: true, valor: Math.round(v * 10000) / 10000, motivo: null };
}

/** Faixa plausível: [30%, 150%] da referência (proposta enviada ou, sem ela, o teto). */
export const FAIXA_PLAUSIVEL = Object.freeze({ min: 0.3, max: 1.5 });
const moedaBR = (v) => `R$ ${(Math.round(v * 100) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+,)/g, '.')}`;

/**
 * Avalia uma observação da sala. Nunca lança; devolve a confiança.
 * @param {{ textoMelhor?:string|null, melhor?:number|null, fase?:string|null, seletor?:string|null, em:number }} obs
 * @param {{ portal?:string, ultimoMelhor?:number|null, ultimaFase?:string|null, proposta?:number|null, teto?:number|null }} ctx
 * @returns {{ confianca:'alta'|'baixa'|'nula', motivo:string|null, valor:number|null }}
 */
export function validarObservacao(obs, ctx = {}) {
  const fase = obs?.fase ?? null;
  if (!FASES_ATIVAS.includes(fase)) return { confianca: fase ? 'alta' : 'nula', motivo: fase ? null : 'fase não reconhecida', valor: null };
  if (!obs.seletor) return { confianca: 'nula', motivo: 'nenhum seletor casou', valor: null };
  const r = lerValorBR(obs.textoMelhor);
  if (!r.ok) return { confianca: 'nula', motivo: `melhor valor ilegível (${r.motivo})`, valor: null };
  if (obs.melhor != null && Math.round(obs.melhor * 100) !== Math.round(r.valor * 100)) {
    return { confianca: 'nula', motivo: 'valor convertido difere do texto lido', valor: null };
  }
  // Menor preço: na mesma etapa de lances o melhor valor nunca sobe.
  if (ctx.ultimoMelhor != null && FASES_ATIVAS.includes(ctx.ultimaFase) && Math.round(r.valor * 100) > Math.round(ctx.ultimoMelhor * 100)) {
    return { confianca: 'baixa', motivo: `melhor valor subiu de ${ctx.ultimoMelhor} para ${r.valor} (incoerente em menor preço)`, valor: r.valor };
  }
  const ref = ctx.proposta ?? ctx.teto ?? null;
  const fmin = Number.isFinite(Number(ctx.faixaMinPct)) && ctx.faixaMinPct != null ? Number(ctx.faixaMinPct) / 100 : FAIXA_PLAUSIVEL.min;
  const fmax = Number.isFinite(Number(ctx.faixaMaxPct)) && ctx.faixaMaxPct != null ? Number(ctx.faixaMaxPct) / 100 : FAIXA_PLAUSIVEL.max;
  if (ref != null && ref > 0 && (r.valor < ref * fmin || r.valor > ref * fmax)) {
    // Leitura OK, mas o valor da praça é implausível: categoria própria (não é "leitura falhou" nem "layout").
    return { confianca: 'baixa', categoria: 'faixa', motivo: `valor da praça fora da faixa plausível (${moedaBR(r.valor)}, faixa ${moedaBR(ref * fmin)}–${moedaBR(ref * fmax)})`, valor: r.valor };
  }
  // Valor válido, mas a fase ainda não tem captura real: confiança baixa (só bloqueia o AUTOMATICO).
  if (ctx.portal && statusSeletores(ctx.portal, fase) === 'PENDENTE_CAPTURA') {
    return { confianca: 'baixa', motivo: `seletores da fase ${fase} PENDENTE_CAPTURA`, valor: r.valor, pendenteCaptura: true };
  }
  return { confianca: 'alta', motivo: null, valor: r.valor };
}

/**
 * Dupla leitura: as duas leituras (e o valor que motivou a decisão) precisam bater.
 * @returns {{ ok:boolean, motivo:string|null }}
 */
export function compararLeituras(a, b, esperadoMelhor = undefined) {
  const c = (v) => (v == null ? null : Math.round(Number(v) * 100));
  if (!a || !b) return { ok: false, motivo: 'leitura ausente' };
  if (a.fase !== b.fase) return { ok: false, motivo: `fase mudou entre as leituras (${a.fase} -> ${b.fase})` };
  if (!FASES_ATIVAS.includes(b.fase)) return { ok: false, motivo: `fase ${b.fase ?? 'desconhecida'} não é de lance` };
  if (c(a.melhor) !== c(b.melhor)) return { ok: false, motivo: `melhor valor divergiu (${a.melhor} x ${b.melhor})` };
  if (c(a.nosso) !== c(b.nosso)) return { ok: false, motivo: `nosso valor divergiu (${a.nosso} x ${b.nosso})` };
  if (b.melhor == null) return { ok: false, motivo: 'melhor valor nulo' };
  if (esperadoMelhor !== undefined && c(esperadoMelhor) !== c(b.melhor)) {
    return { ok: false, motivo: `a praça mudou desde a decisão (decidido com ${esperadoMelhor}, sala com ${b.melhor})` };
  }
  return { ok: true, motivo: null };
}

/**
 * X do watchdog. Proposta: 8 s com lances (sala lida a cada 1 s = até ~7 leituras perdidas,
 * folga para leitura de mensagens e rede) e 12 s em SOMBRA (leitura a cada 3 s). Na prorrogação
 * oficial de 2 min (IN 73/2022, art. 23 §1º) isso é <= 10% da janela.
 */
export const WATCHDOG_MS = Object.freeze({ lances: 8_000, sombra: 12_000 });

/** Watchdog puro: diga quando chegou leitura válida; pergunte se estourou. */
export function criarWatchdog({ limiteMs, agora = () => Date.now() }) {
  let ultimaValida = agora();
  return {
    valida(em = agora()) { ultimaValida = em; },
    estourou(fase, em = agora()) { return FASES_ATIVAS.includes(fase) && em - ultimaValida > limiteMs; },
    silencioMs(em = agora()) { return em - ultimaValida; },
  };
}

/** A sala abriu (página pronta) mas nenhum seletor de item casou: o layout do portal mudou. */
export function layoutMudou({ paginaPronta, linhasItem, aviso = null }) {
  return !!paginaPronta && !aviso && (linhasItem ?? 0) === 0;
}
