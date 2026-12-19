// Vigia do Chat: prazo escrito na mensagem. Regra de ouro: se não estiver claro, NÃO inventa.
// Fuso sempre America/Sao_Paulo, qualquer que seja o relógio da máquina.
import { normalizar } from './texto.js';

export const FUSO = 'America/Sao_Paulo';
export const CONFIRA = 'confira o prazo no portal';

const fmt = new Intl.DateTimeFormat('en-US', { timeZone: FUSO, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
/** Data (instante) -> { ano, mes, dia, hora, minuto, segundo } no horário de Brasília. */
export function partesSP(data) {
  const p = Object.fromEntries(fmt.formatToParts(new Date(data)).map((x) => [x.type, Number(x.value)]));
  return { ano: p.year, mes: p.month, dia: p.day, hora: p.hour, minuto: p.minute, segundo: p.second };
}

/** Data e hora de Brasília -> instante (Date). Data que não existe (31/02, 25:00) -> null. */
export function instanteSP(ano, mes, dia, hora = 0, minuto = 0, segundo = 0) {
  const alvo = Date.UTC(ano, mes - 1, dia, hora, minuto, segundo);
  let t = alvo;
  for (let i = 0; i < 2; i += 1) {
    const p = partesSP(t);
    t += alvo - Date.UTC(p.ano, p.mes - 1, p.dia, p.hora, p.minuto, p.segundo);
  }
  const c = partesSP(t);
  return c.ano === ano && c.mes === mes && c.dia === dia && c.hora === hora && c.minuto === minuto ? new Date(t) : null;
}

/** "19/12/2026 14:05[:33]" ou "19/12/2026 às 14:05" -> Date. Sem data completa -> null (não supõe o dia). */
export function horarioDoPortal(texto) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\D{1,6}(\d{1,2})[:h](\d{2})(?::(\d{2}))?$/i.exec(String(texto ?? '').trim());
  return m ? instanteSP(+m[3], +m[2], +m[1], +m[4], +m[5], +(m[6] || 0)) : null;
}

const NUMEROS = { um: 1, uma: 1, duas: 2, dois: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, dez: 10, quinze: 15, vinte: 20, trinta: 30, sessenta: 60 };

/**
 * @param {string} texto
 * @param {{ base?: Date|string|null }} opcoes base = horário da mensagem NO PORTAL (null = não sabemos)
 * @returns {null | { claro: boolean, em: Date|null, texto: string }}  null = a mensagem não fala de prazo
 */
export function extrairPrazo(texto, { base = null } = {}) {
  const t = normalizar(texto).replace(/(\d+)\s*\([^)]{1,30}\)/g, '$1'); // "2 (duas) horas" -> "2 horas"
  const b = base == null ? null : new Date(base);
  const baseOk = b && Number.isFinite(b.getTime()) ? b : null;
  const duvida = { claro: false, em: null, texto: CONFIRA };
  const achados = [];
  let fala = false;

  // Prazo de entrega/pagamento/validade é condição do contrato, não é prazo para responder.
  const semContrato = t.replace(/\b(prazo|validade|vigencia)\s+(de|da|do|para)\s+(entrega|pagamento|validade|vigencia|garantia|execucao|proposta)\b[^.;]*/g, ' ');

  // 1) Duração: "prazo de 30 minutos", "em até 2 horas", "dentro de 1 hora", "prazo máximo de 2 horas".
  const dur = /\b(?:prazo(?:\s+\w+){0,2}\s+(?:de|e de|sera de)|em ate|dentro de|no maximo em|em|tem|tera|terao|concedo|concedidos?|concedidas?)\s+(?:mais\s+)?(\d{1,3}|[a-z]+)\s*(minutos?|min|horas?|hrs?|h|dias?)\b(?!\d)(\s+ute(?:is|l)|\s+util|\s+corridos?)?/g;
  for (let m = dur.exec(semContrato); m; m = dur.exec(semContrato)) {
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : NUMEROS[m[1]];
    if (!n) continue;
    fala = true;
    if (m[2].startsWith('dia') || m[3]) { achados.push(null); continue; } // dia útil/corrido: depende de feriado e do edital
    achados.push(baseOk ? baseOk.getTime() + n * (m[2].startsWith('m') ? 60_000 : 3_600_000) : null);
  }
  // Duração contada de outro momento ("a contar da abertura da sessão"): não dá para calcular.
  if (achados.length && /\b(a contar|contad[oa]s?|a partir)\s+(d[aeo]s?)\b/.test(semContrato)
    && !/\b(a contar|contad[oa]s?|a partir)\s+(dest[ae]|deste momento|de agora|da presente)\b/.test(semContrato)) achados.push(null);

  // 2) Horário: "até as 16:00", "até 14h30", "até às 10h do dia 21/12/2026".
  const hor = /\bate\s+(?:as?\s+)?(\d{1,2})\s*(?:(?::|h)\s*(\d{2})|h(?:oras?|rs?)?\b)(?:\s*(?:min|h|horas?))?(?:[\s,]*(?:do dia|de|em|dia)?\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?)?([\s,]+(?:de|do)\s+(?:amanha|dia)\b|[\s,]+(?:amanha|segunda|terca|quarta|quinta|sexta|sabado)\b)?/g;
  for (let m = hor.exec(semContrato); m; m = hor.exec(semContrato)) {
    fala = true;
    achados.push(noHorario({ hora: +m[1], minuto: +(m[2] || 0), dia: m[3], mes: m[4], ano: m[5], vago: m[6] }, baseOk));
  }
  // 3) Dia antes da hora: "até o dia 21/12/2026 às 10:00".
  const dia = /\bate\s+(?:o\s+)?(?:dia\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?:\s*,?\s*(?:as|a|ate as)?\s*(\d{1,2})\s*(?::|h)\s*(\d{2})?)?/g;
  for (let m = dia.exec(semContrato); m; m = dia.exec(semContrato)) {
    fala = true;
    achados.push(m[4] ? noHorario({ hora: +m[4], minuto: +(m[5] || 0), dia: m[1], mes: m[2], ano: m[3] }, baseOk) : null);
  }

  if (!fala) return /\bprazo\b/.test(semContrato) ? duvida : null;
  const unicos = [...new Set(achados)];
  if (unicos.length !== 1 || unicos[0] == null) return duvida; // dois prazos diferentes ou um que não dá para calcular
  const em = new Date(unicos[0]);
  const p = partesSP(em);
  const z = (n) => String(n).padStart(2, '0');
  return { claro: true, em, texto: `até ${z(p.dia)}/${z(p.mes)}/${p.ano} às ${z(p.hora)}:${z(p.minuto)}` };
}

/** Horário escrito -> instante em ms, ou null. Sem data só vale para o MESMO dia e depois da mensagem (nunca supõe amanhã). */
function noHorario({ hora, minuto, dia, mes, ano, vago }, base) {
  if (hora > 23 || minuto > 59 || vago) return null;
  if (dia) {
    if (!ano) { // "21/12" sem ano: só com a mensagem do portal como referência e sem cair no passado
      if (!base) return null;
      const d = instanteSP(partesSP(base).ano, +mes, +dia, hora, minuto);
      return d && d > base ? d.getTime() : null;
    }
    const d = instanteSP(+ano < 100 ? 2000 + +ano : +ano, +mes, +dia, hora, minuto);
    return d && (!base || d > base) ? d.getTime() : null;
  }
  if (!base) return null;
  const p = partesSP(base);
  const d = instanteSP(p.ano, p.mes, p.dia, hora, minuto);
  return d && d > base ? d.getTime() : null;
}

/** Contagem regressiva para a tela e o aviso. */
export function contagem(em, agora = Date.now()) {
  if (!em) return null;
  const s = Math.floor((new Date(em).getTime() - new Date(agora).getTime()) / 1000);
  if (s <= 0) return 'prazo vencido';
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60);
  return h ? `faltam ${h} h ${String(m).padStart(2, '0')} min` : m ? `faltam ${m} min` : `faltam ${s} s`;
}
