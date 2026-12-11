// Telemetria estruturada do robô (Etapa 1): uma linha por ciclo/decisão em public.robo_eventos.
// - Só o servidor escreve (service role); membros da organização só leem (RLS).
// - Textos livres passam por worker/sanitizar.js ANTES de gravar (CPF, CNPJ, e-mail, telefone,
//   tokens, nome rotulado). Nenhum segredo vai para a tabela.
// - Nunca derruba nem atrasa o robô: grava em lote, em segundo plano; erro vira log.
// - Kill switch: ROBO_TELEMETRIA=0 no servidor desliga (o robô segue igual, sem gravar).
import { textoSeguro } from './sanitizar.js';

/** Colunas e limites (iguais aos checks da tabela em supabase/atualizar-robo-telemetria.sql). */
const TEXTO = {
  portal: 40, pregao: 120, item: 40, estado_antes: 40, estado_depois: 40, fase_sala: 40,
  texto_bruto_lido: 500, seletor_usado: 200, regra_aplicada: 200, decisao: 40, motivo: 500,
  id_comando: 64, resposta_portal_bruta: 1000, categoria_recusa: 40, lease_owner: 64, versao_robo: 20,
};
const MODOS = ['sombra', 'assistido', 'automatico', 'simulador', 'monitorar', 'lances'];
const CONFIANCAS = ['alta', 'media', 'baixa', 'nula'];
const MAX_FILA = 500; // sem banco por muito tempo: guarda os 500 mais novos e conta o descarte

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);
const inteiro = (v) => (v == null || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Math.round(Number(v)));

/** Modo da sessão no vocabulário da telemetria. */
export function modoTelemetria(sessao) {
  if (!sessao || sessao.modo !== 'lances') return 'sombra';
  return sessao.confirmar_cada_lance ? 'assistido' : 'automatico';
}

/** Monta a linha final: só colunas conhecidas, textos sanitizados e cortados. Função pura. */
export function linhaTelemetria(base, ev, agora = Date.now()) {
  const l = { ts: new Date(ev.ts ?? agora).toISOString(), organizacao_id: base.organizacao_id, sessao_id: base.sessao_id ?? null, robo_item_id: base.robo_item_id ?? null };
  for (const [k, max] of Object.entries(TEXTO)) {
    const v = ev[k] ?? base[k];
    l[k] = textoSeguro(v, max);
  }
  const modo = ev.modo ?? base.modo;
  l.modo = MODOS.includes(modo) ? modo : null;
  l.confianca = CONFIANCAS.includes(ev.confianca) ? ev.confianca : null;
  l.valor_lido = num(ev.valor_lido);
  l.valor_calculado = num(ev.valor_calculado);
  l.token_fencing = inteiro(ev.token_fencing);
  l.latencia_ms = inteiro(ev.latencia_ms);
  l.tentativa_n = inteiro(ev.tentativa_n);
  l.flags = ev.flags && typeof ev.flags === 'object' ? ev.flags : (base.flags || {});
  return l;
}

/**
 * @param {object} deps
 * @param {(linhas: object[]) => Promise<void>} deps.inserir  grava um lote (service role)
 * @param {object} deps.base   colunas fixas da sessão (organizacao_id, sessao_id, robo_item_id, portal, pregao, item, modo, versao_robo)
 * @param {boolean} [deps.ligada]
 */
export function criarTelemetria({ inserir, base, ligada = true, loteMs = 1_000, tamanhoLote = 50, log = console, agora = () => Date.now() }) {
  let fila = [];
  let timer = null;
  let gravando = Promise.resolve();
  let descartados = 0;
  const estado = { gravados: 0, falhas: 0 };

  const descarregar = () => {
    clearTimeout(timer); timer = null;
    if (!fila.length) return gravando;
    const lote = fila.splice(0, tamanhoLote);
    gravando = gravando.then(() => inserir(lote)).then(() => { estado.gravados += lote.length; }).catch((e) => {
      estado.falhas += 1;
      log.erro?.(`Telemetria: lote de ${lote.length} não gravado (${e?.message || e}).`);
    });
    if (fila.length) timer = setTimeout(descarregar, 0);
    return gravando;
  };

  return {
    ligada,
    estado,
    base,
    /** Registra um evento (nunca lança). */
    registrar(ev) {
      if (!ligada) return;
      try {
        fila.push(linhaTelemetria(base, ev, agora()));
        if (fila.length > MAX_FILA) { descartados += fila.length - MAX_FILA; fila = fila.slice(-MAX_FILA); }
        if (fila.length >= tamanhoLote) void descarregar();
        else if (!timer) timer = setTimeout(descarregar, loteMs);
      } catch (e) { log.erro?.(`Telemetria: evento ignorado (${e?.message || e}).`); }
    },
    /** Grava o que falta (fim da sessão). */
    async fechar() { await descarregar(); while (fila.length) await descarregar(); return { ...estado, descartados }; },
  };
}

/** Telemetria que não grava nada (testes, sessão sem banco). */
export const TELEMETRIA_NULA = { ligada: false, estado: {}, base: {}, registrar() {}, async fechar() { return {}; } };
