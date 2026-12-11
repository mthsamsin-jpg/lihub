// Regra ÚNICA do lance MANUAL (servidor e robô do PC importam daqui). Pura: sem rede, sem DOM.
//
// Princípio: o lance manual é decisão da pessoa. A regra só garante segurança:
//  - piso e teto SEMPRE;
//  - fases abertas (aberta, aberta_aleatorio, prorrogacao): qualquer valor <= meu último − intervalo
//    (o portal aceita lance INTERMEDIÁRIO, que não cobre o melhor). Só classifica: "cobre o melhor"
//    ou "intermediário";
//  - fechada: 1 lance só, entre piso e teto (o 2º é bloqueado);
//  - qualquer outra fase (aguardando, encerrada, desconhecida): bloqueia.
// [FATO] 83/2026: 3.400 com melhor 3.099,99 foi ACEITO pelo portal (intermediário); 3.100 na
// fechada foi ACEITO ("LANCE ÚNICO REGISTRADO"). Intervalo mínimo lido: "R$ 0,0100".

export const FASES = Object.freeze(['aguardando', 'aberta', 'aberta_aleatorio', 'prorrogacao', 'fechada', 'encerrada', 'desconhecida']);
export const FASES_ABERTAS = Object.freeze(['aberta', 'aberta_aleatorio', 'prorrogacao']);
export const FASES_LANCE_MANUAL_V3 = Object.freeze([...FASES_ABERTAS, 'fechada']);
/** Limites SÓ do lance manual (o automático segue com os seus). */
export const LIMITE_MANUAL_POR_MIN = 20;
export const VALIDADE_MANUAL_MS = 15_000;

export const manualV3Servidor = (env = process.env) => env.ROBO_LANCE_MANUAL_V3 === '1';
export const manualV3PC = (env = process.env) => env.LANCE_MANUAL_V3 === '1';

const c = (v) => Math.round(Number(v) * 100);
export const reais = (v) => (Math.round(Number(v) * 100) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+,)/g, '.');
const sem = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Fase a partir do TEXTO real da sala (Compras.gov.br, 83/2026). Ordem importa: "aleatório" e
 * "fechada" antes de "aberta" ("Melhor valor da etapa aberta" aparece NA fase fechada).
 * Texto não reconhecido = 'desconhecida' (nunca derruba a leitura).
 */
export function faseDoTexto(texto) {
  const t = sem(texto).replace(/\s+/g, ' ').trim();
  if (!t) return 'desconhecida';
  if (/encerrad|finalizad|disputa encerrada/.test(t)) return 'encerrada';
  if (/etapa fechada|lance (unico|final)|fechad/.test(t)) return 'fechada';
  if (/aleatori|encerramento imin|tempo aleat/.test(t)) return 'aberta_aleatorio';
  if (/prorroga/.test(t)) return 'prorrogacao';
  if (/etapa aberta|em disputa|aberta/.test(t)) return 'aberta';
  if (/aguardando|agendad|nao iniciad/.test(t)) return 'aguardando';
  return 'desconhecida';
}

/** Normaliza uma fase vinda de leitura antiga ('aberta', 'fechada'...) ou de texto. */
export function normalizarFase(fase, texto = null) {
  if (FASES.includes(fase) && fase !== 'aberta') return fase;
  const pt = texto ? faseDoTexto(texto) : null;
  if (fase === 'aberta') return pt === 'aberta_aleatorio' ? pt : 'aberta';
  if (pt && pt !== 'desconhecida') return pt;
  return 'desconhecida';
}

/**
 * @param {object} p
 * @param {string} p.fase          uma de FASES (ou antiga: normalizada)
 * @param {number} p.valor
 * @param {number|null} p.meuUltimo meu último lance na sala (null = ainda não dei)
 * @param {number|null} p.melhor   melhor valor da sala (na fechada: o da etapa aberta)
 * @param {number|null} p.piso
 * @param {number|null} p.teto
 * @param {object} [p.regras]      { intervalo=0.01, lanceFechadoDado=false }
 * @returns {{ ok:boolean, motivo:string, sugestao:number|null, classe:'cobre_melhor'|'intermediario'|'fechado'|null, fase:string }}
 */
export function validarLanceManual({ fase, valor, meuUltimo = null, melhor = null, piso = null, teto = null, regras = {} } = {}) {
  const f = normalizarFase(fase);
  const intervalo = Number(regras.intervalo) > 0 ? Number(regras.intervalo) : 0.01;
  const nao = (motivo, sugestao = null) => ({ ok: false, motivo, sugestao, classe: null, fase: f });
  if (!(Number(valor) > 0) || !Number.isFinite(Number(valor))) return nao('valor inválido.');
  if (piso == null || teto == null || !(Number(piso) > 0) || !(Number(teto) > 0)) return nao('item sem piso/teto conferidos.');
  if (c(piso) > c(teto)) return nao('piso maior que o teto.');
  if (c(valor) < c(piso)) return nao(`R$ ${reais(valor)} abaixo do piso (R$ ${reais(piso)}).`, Number(piso));
  if (c(valor) > c(teto)) return nao(`R$ ${reais(valor)} acima do teto (R$ ${reais(teto)}).`, null);

  if (f === 'fechada') {
    if (regras.lanceFechadoDado) return nao('na etapa fechada só vale 1 lance, e ele já foi registrado.');
    return { ok: true, motivo: `lance único da etapa fechada: R$ ${reais(valor)} (piso R$ ${reais(piso)}, teto R$ ${reais(teto)}).`, sugestao: null, classe: 'fechado', fase: f };
  }
  if (!FASES_ABERTAS.includes(f)) return nao(`a fase "${f}" não aceita lance.`);

  if (meuUltimo != null && c(valor) > c(meuUltimo) - c(intervalo)) {
    const sug = (c(meuUltimo) - c(intervalo)) / 100;
    return nao(`precisa ser pelo menos R$ ${reais(intervalo)} abaixo do seu último (R$ ${reais(meuUltimo)}).`, sug >= Number(piso) ? sug : null);
  }
  const cobre = melhor == null || c(valor) <= c(melhor) - c(intervalo);
  const sugCobrir = melhor != null ? (c(melhor) - c(intervalo)) / 100 : null;
  return {
    ok: true,
    motivo: cobre ? `cobre o melhor${melhor != null ? ` (R$ ${reais(melhor)})` : ''}.`
      : `intermediário: não cobre o melhor (R$ ${reais(melhor)}); o portal aceita, você só melhora sua posição.`,
    sugestao: cobre ? null : (sugCobrir != null && sugCobrir >= Number(piso) ? sugCobrir : null),
    classe: cobre ? 'cobre_melhor' : 'intermediario',
    fase: f,
  };
}

/** Janela deslizante de 1 min para o limite do lance manual. */
export function criarLimitadorManual(porMin = LIMITE_MANUAL_POR_MIN) {
  const marcas = [];
  return {
    tentar(agora = Date.now()) {
      while (marcas.length && agora - marcas[0] >= 60_000) marcas.shift();
      if (marcas.length >= porMin) return false;
      marcas.push(agora);
      return true;
    },
  };
}

/**
 * Alerta de tela/telemetria quando a fase muda (V3). null = sem alerta.
 * [PENDENTE] "apto SIM/NÃO" e o prazo da fechada: falta seletor real (só há captura de tela).
 */
export function alertaDeFase(anterior, atual, { piso = null, melhor = null } = {}) {
  if (!atual || atual === anterior) return null;
  if (atual === 'aberta_aleatorio') return '⏳ Etapa aberta em tempo ALEATÓRIO: pode encerrar a qualquer momento (até 10 min). Lance com confirmação continua valendo.';
  if (atual === 'fechada') {
    const lim = melhor != null ? ` Melhor da etapa aberta: R$ ${reais(melhor)} (quem está até 10% acima pode dar o lance final).` : '';
    return `🔒 Etapa FECHADA: 1 lance único e sigiloso, entre o piso${piso != null ? ` (R$ ${reais(piso)})` : ''} e o teto.${lim} O robô não dá lance automático aqui.`;
  }
  if (atual === 'encerrada') return '🏁 Disputa encerrada. Nenhum lance a partir de agora.';
  if (atual === 'desconhecida') return '⚠ Fase da sala não reconhecida: o robô fica em DESCONHECIDO (nenhum lance) até reconhecer.';
  return null;
}

/** ✔ texto do portal confirmando o lance da fechada. */
export const lanceUnicoRegistrado = (texto) => /lance\s+[uú]nico\s+registrado/i.test(String(texto || ''));

/**
 * Etapa C: espera para voltar à sala depois de sair (LANCE_MANUAL_V3). 5–10 s com jitter,
 * dobrando a base a cada falha seguida até 10 s; nunca mais que 10 tentativas por minuto.
 * Perto do início (T-2 min, perto=true): 5 s fixos.
 */
export function esperaReentradaMs(tentativa, { perto = false, rand = Math.random, recentes = [], agora = Date.now() } = {}) {
  const noMinuto = recentes.filter((t) => agora - t < 60_000);
  if (noMinuto.length >= 10) return Math.max(5_000, 60_000 - (agora - noMinuto[0]));
  if (perto) return 5_000;
  const base = Math.min(10_000, 5_000 * 2 ** Math.max(0, tentativa - 1));
  return Math.round(Math.min(10_000, Math.max(5_000, base - 2_500 * rand())));
}

/** 5a: de T-2 min até 60 min depois do horário da disputa = "perto" (tenta a sala a cada 5 s). */
export function pertoDaAbertura(disputaEm, agora = Date.now()) {
  const t = Date.parse(disputaEm || '');
  if (!Number.isFinite(t)) return false;
  return agora >= t - 120_000 && agora <= t + 3_600_000;
}
