// Etapa B (P1) da correção da BLL: leitura robusta da sala. Funções puras + fila e batimento.
// Os textos do modal (#BatchAndProcess) seguem o formato anotado em seletores.js; o modal de lance
// nunca foi capturado ao vivo (HIPÓTESE): o que não casar vira null/desconhecida, nunca chute.

const norm = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

/** "1.234,56" -> 1234.56 (só para os dados do lote; lances usam lerMoedaBll). */
const numBR = (t) => {
  const m = String(t ?? '').match(/(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?/);
  return m ? Number(`${m[1].replace(/\./g, '')}.${m[2] || '0'}`) : null;
};

/** Texto do modal do lote -> { lote, tipoLance: 'unitario'|'global'|null, intervalo: {tipo, valor}|null }. */
export function lerDadosLote(texto) {
  const t = norm(texto);
  const lote = t.match(/LOTE:\s*0*(\d+)/)?.[1] ?? null;
  const tipoTxt = t.match(/TIPO DE LANCE:\s*([A-Z ]+?)(?=\s+[A-Z.]+:|$)/)?.[1] ?? '';
  const tipoLance = /UNITARIO/.test(tipoTxt) ? 'unitario' : /GLOBAL|TOTAL|LOTE/.test(tipoTxt) ? 'global' : null;
  let intervalo = null;
  const im = t.match(/INTERVALO MINIMO:\s*(R\$\s*)?([\d.,]+)\s*(%)?/);
  if (im) {
    const v = numBR(im[2]);
    if (v > 0) intervalo = { tipo: im[3] ? 'percentual' : 'reais', valor: v };
  }
  return { lote, tipoLance, intervalo };
}

/**
 * Intervalo mínimo a usar: sala -> edital -> digitado pela pessoa. Nenhum = null (lance bloqueado).
 * Percentual vira reais sobre a referência (melhor lance), arredondado PARA CIMA no centavo.
 */
export function intervaloEfetivo({ sala = null, edital = null, digitado = null, referencia = null, casas = 2 } = {}) {
  const f = 10 ** casas;
  if (sala) {
    if (sala.tipo === 'reais' && sala.valor > 0) return { valor: sala.valor, fonte: 'sala' };
    if (sala.tipo === 'percentual' && sala.valor > 0) {
      if (!(referencia > 0)) return null;
      return { valor: Math.ceil(Math.round(referencia * sala.valor / 100 * f * 1e6) / 1e6) / f, fonte: 'sala' };
    }
  }
  if (Number(edital) > 0) return { valor: Number(edital), fonte: 'edital' };
  if (Number(digitado) > 0) return { valor: Number(digitado), fonte: 'digitado' };
  return null;
}

/** Fase da BLL: aguardando | aberta | prorrogacao | aleatorio | fechada | encerrada | desconhecida. */
export function faseBll(texto) {
  const t = norm(texto);
  if (!t) return 'desconhecida';
  if (/ENCERRAD|ARREMATAD|FINALIZAD|ADJUDICA|HOMOLOGAD|CANCELAD|FRACASSAD|DESERT/.test(t)) return 'encerrada';
  if (/FECHAD/.test(t)) return 'fechada';
  if (/ALEATORI/.test(t)) return 'aleatorio';
  if (/PRORROGA/.test(t)) return 'prorrogacao';
  if (/AGUARDANDO|AGENDAD|NAO INICIAD/.test(t)) return 'aguardando';
  if (/^(EM )?DISPUTA$|ABERTA|EM ANDAMENTO|^LANCES?$/.test(t)) return 'aberta';
  return 'desconhecida';
}

/** "encerrada" só vale depois de 2 leituras seguidas (uma leitura solta não derruba a sessão). */
export class ConfirmaEncerramento {
  constructor(vezes = 2) { this.vezes = vezes; this.seguidas = 0; }
  ler(fase) { this.seguidas = fase === 'encerrada' ? this.seguidas + 1 : 0; return this.seguidas >= this.vezes; }
}

/** A sala virou tela de login? (sessão BLL caiu). Nunca reloga sozinho: só avisa. */
export function pareceLogout({ url = '', textoPagina = '' } = {}) {
  if (/\/Home\/Login|\/Account\/Login/i.test(url)) return true;
  const t = norm(textoPagina);
  return /\bENTRAR\b/.test(t) && /SENHA/.test(t) && !/\bLOTE\b/.test(t);
}

export const MSG_LOGOUT = '🔑 Sessão BLL caiu: entre de novo no seu Chrome. O robô não loga sozinho.';

/** Uma ação de página por vez, na ordem (erro de uma não trava a fila). */
export class FilaAcoes {
  constructor() { this.cauda = Promise.resolve(); }
  naVez(fn) {
    const vez = this.cauda.catch(() => {}).then(fn);
    this.cauda = vez.catch(() => {});
    return vez;
  }
}

/** Batimento a cada 5 s (vigia): a tela sabe que a leitura está viva. Devolve a função de parar. */
export function criarBatimento({ emitir, ms = 5000, relogio = globalThis, agora = Date.now }) {
  const id = relogio.setInterval(() => { try { emitir({ tipo: 'batimento', em: agora() }); } catch { /* nunca derruba */ } }, ms);
  return () => relogio.clearInterval(id);
}
