// Passo 3 (18/12/2026): portão ÚNICO do LANCE COM CONFIRMAÇÃO na BLL (robô do PC).
// Todo lance passa aqui ANTES da pergunta "Confirmar?" e de novo antes de enviar. Recusa se faltar
// qualquer trava. Nada aqui envia lance: só decide e monta a linha de auditoria.
//
// Travas (todas obrigatórias):
//  1. chave-mestra: BLL_LANCE=1 neste PC E ROBO_BLL_LANCE=1 no servidor (o servidor responde na leitura);
//  2. PARAR TUDO (Ctrl+Shift+P no site, "p" no robô) trava até reabrir o robô;
//  3. sala lida, fase de lance;
//  4. piso <= valor <= teto, e o valor COBRE o melhor da praça (menor que ele pelo intervalo mínimo);
//  5. no máximo BLL_MAX_LANCES lances por sessão (padrão 3);
//  6. um lance por vez (nada sai com outro em voo) e um comando nunca é reaproveitado;
//  7. confirmação humana do MESMO valor, há no máximo 30 s.
import { validarLanceManual, normalizarFase, reais } from './lance-regras.js';

export const MAX_LANCES_PADRAO = 3;
export const CONFIRMACAO_VALIDA_MS = 30_000;

export const maxLancesSessao = (env = process.env) => {
  const n = Number(env.BLL_MAX_LANCES);
  return Number.isInteger(n) && n > 0 && n <= 20 ? n : MAX_LANCES_PADRAO;
};

const c = (v) => Math.round(Number(v) * 100);

/**
 * @returns {{ ok: boolean, codigo: string, motivo: string, classe?: string }}
 */
export function portaoLanceBll({
  valor, sala, piso, teto, intervalo = 0.01,
  lancePC = false, lanceServidor = false, travado = false, emVoo = false,
  enviados = 0, maxLances = MAX_LANCES_PADRAO,
  confirmacao = null, agora = Date.now(), exigirConfirmacao = true,
} = {}) {
  const nao = (codigo, motivo) => ({ ok: false, codigo, motivo });
  if (!lancePC) return nao('pc_desligado', 'Lance BLL desligado neste PC (BLL_LANCE=0): nada enviado.');
  if (lanceServidor !== true) return nao('servidor_desligado', 'Lance BLL desligado no LicitaHub (ROBO_BLL_LANCE=0): nada enviado.');
  if (travado) return nao('parar_tudo', 'Robô travado pelo PARAR TUDO: nada enviado.');
  if (emVoo) return nao('em_voo', 'Já há um lance em envio. Espere a resposta: nada enviado.');
  if (enviados >= maxLances) return nao('limite_sessao', `Limite de ${maxLances} lances nesta sessão atingido: nada enviado.`);
  if (!sala) return nao('sem_leitura', 'Ainda não li a sala: nada enviado.');
  const lances = sala.lances || [];
  const outros = lances.filter((l) => !l.nosso && l.valor != null).map((l) => l.valor);
  const meus = lances.filter((l) => l.nosso && l.valor != null).map((l) => l.valor);
  const melhor = outros.length ? Math.min(...outros) : null;
  const r = validarLanceManual({
    fase: normalizarFase(sala.fase, sala.faseTexto), valor, meuUltimo: meus.length ? Math.min(...meus) : null,
    melhor, piso, teto, regras: { intervalo },
  });
  if (!r.ok) return nao('regra', `Não pode: ${r.motivo}`);
  // Com confirmação: nunca lance que não cobre o melhor (nem igual a ele).
  if (melhor != null && c(valor) > c(melhor) - c(intervalo)) {
    return nao('nao_cobre', `R$ ${reais(valor)} não cobre o melhor lance (R$ ${reais(melhor)}): precisa ser no máximo R$ ${reais((c(melhor) - c(intervalo)) / 100)}.`);
  }
  if (exigirConfirmacao) {
    if (!confirmacao) return nao('sem_confirmacao', 'Falta a sua confirmação: nada enviado.');
    if (c(confirmacao.valor) !== c(valor)) return nao('confirmacao_outro_valor', 'A confirmação foi para outro valor: nada enviado.');
    if (!(agora - confirmacao.em >= 0 && agora - confirmacao.em <= CONFIRMACAO_VALIDA_MS)) return nao('confirmacao_vencida', 'Confirmação vencida (mais de 30 s): confirme de novo.');
  }
  return { ok: true, codigo: 'ok', motivo: r.motivo, classe: r.classe };
}

/** Linha de auditoria (sem dados pessoais): toda tentativa, aceita ou não. */
export function linhaAuditoria({ pregao, lote, valor, resultado, motivo = '', em = new Date() }) {
  return `${new Date(em).toISOString()} BLL pregão ${pregao} lote ${lote}: R$ ${reais(valor)} ${resultado}${motivo ? ` (${String(motivo).slice(0, 160)})` : ''}`;
}
