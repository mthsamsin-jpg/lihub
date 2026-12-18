// Etapa C: modo BLL do robô do PC. Lê a sala na aba da BLL do Chrome da pessoa a cada 5 s, manda a
// leitura ao LicitaHub (painel BLL) e faz o LANCE COM CONFIRMAÇÃO aqui mesmo: a pessoa digita o valor
// na janela do robô, confere "Confirmar R$ X no lote N? (s/n)" e só então sai. Prova pela releitura.
// Automático: só com BLL_AUTO=1, depois do 1º lance provado, e a pessoa liga com "auto".
import { BllPcAdapter, acharAbaBll, MSG_CAPTCHA } from './adaptadores/BllPcAdapter.js';
import { MSG_LOGOUT } from './bll-sala.js';
import { lerMoedaBll, formatarMoedaBll, reaisParaUnidades, decidirAutomaticoBll } from './bll-lance.js';
import { normalizarFase } from './lance-regras.js';
import { bllLancePC, bllAutoPC } from './bll-flags.js';
import { portaoLanceBll, maxLancesSessao, linhaAuditoria } from './bll-portao-lance.js';

export const INTERVALO_BLL_MS = 5_000;
const hora = () => new Date().toLocaleTimeString('pt-BR');

/**
 * @param {object} d
 * @param {object} d.info         sessão do LicitaHub: { pregao, lote, piso, teto, decremento, modo }
 * @param {Function} d.api        (caminho, corpo) => resposta do servidor
 * @param {Function} d.paginas    () => abas abertas do Chrome do robô
 * @param {Function} d.paraLeitura  conversor da foto da sala (robo-local.js)
 * @param {Function} d.perguntar  (texto) => resposta digitada
 * @param {Function} d.dizer, d.registrar
 */
export function criarRoboBll({ info, api, paginas, paraLeitura, perguntar, dizer = console.log, registrar = () => {}, env = process.env, adaptador = null, captura = null }) {
  // captura (MODO_CAPTURA=1): { ler(pagina), deve(vistas, fase, texto), salvar({ lida, chaves, item }) } — HTML sanitizado, só no PC.
  const fasesCapturadas = new Set();
  const ad = adaptador || new BllPcAdapter({ envPC: env, log: { info: dizer, aviso: dizer }, avisar: dizer, casas: Number(env.BLL_CASAS) === 4 ? 4 : 2, intervaloDigitado: lerMoedaBll(env.BLL_INTERVALO || '', 4) ? Number(lerMoedaBll(env.BLL_INTERVALO, 4)) / 10_000 : null });
  ad.loteAlvo = info.lote || '1';
  const casas = ad.casas;
  const st = { naSala: false, travado: false, auto: false, ultima: null, ocupado: false, caiu: false, lanceServidor: false, enviados: 0 };
  const maxLances = maxLancesSessao(env);
  const auditar = (valor, resultado, motivo) => registrar(linhaAuditoria({ pregao: info.pregao, lote: ad.loteAlvo, valor, resultado, motivo }));
  const moeda = (v) => `R$ ${formatarMoedaBll(reaisParaUnidades(v, casas), casas)}`;
  const resultado = (r, valor) => {
    const linha = r.ok ? `✅ ACEITO ${moeda(valor)} no lote ${ad.loteAlvo} às ${hora()} (provado na releitura).` : `${/❓|DESCONHECIDO/.test(r.erro) ? '' : '❌ '}${r.erro} (${hora()})`;
    dizer(linha);
    registrar(`BLL pregão ${info.pregao} lote ${ad.loteAlvo}: ${moeda(valor)} ${r.ok ? 'ACEITO' : `não aceito (${String(r.erro).slice(0, 160)})`}`);
  };
  const enviar = async (valor, manual) => {
    try { await ad.placeBid(valor, undefined, { manual }); return { ok: true }; } catch (e) { return { ok: false, erro: String(e.message || e).slice(0, 300), codigo: e.codigo }; }
  };

  /** Uma leitura da sala + envio ao LicitaHub (+ um passo do automático, se ligado). */
  async function ciclo() {
    if (!st.naSala) {
      const aba = await acharAbaBll(await paginas());
      if (!aba) {
        await api('/api/robo-local/leitura', paraLeitura(null, `Abra a sala do pregão ${info.pregao} na BLL ("Lances e informações do lote") no Chrome do robô.`, Date.now(), 'logado')).catch(() => {});
        return 'sem_sala';
      }
      ad.pagina = aba; st.naSala = true;
      dizer(`Na sala da BLL (lote ${ad.loteAlvo}). Lendo a cada 5 s. Digite um valor (ex.: 43,50) para lance com confirmação; "auto" liga/desliga o automático; "p" para tudo.`);
    }
    try {
      const sala = await ad.fila.naVez(() => ad.lerSala());
      if (st.caiu) { st.caiu = false; dizer('✔ Sessão BLL de volta.'); }
      st.ultima = sala;
      const resp = await api('/api/robo-local/leitura', paraLeitura({ ...sala, intervaloMinimo: ad.intervalo?.valor ?? null }, null, Date.now(), 'na_sala'));
      st.lanceServidor = resp?.lanceBll === true; // chave-mestra do servidor (ROBO_BLL_LANCE=1)
      if (resp?.parar && !st.travado) { st.travado = true; st.auto = false; dizer('⛔ PARAR TUDO recebido do LicitaHub: nenhum lance sai mais deste robô. Para voltar, feche e abra o robô.'); }
      if (captura && env.MODO_CAPTURA === '1' && !st.ocupado) {
        const lida = await ad.fila.naVez(() => captura.ler(ad.pagina)).catch(() => null);
        const chaves = lida ? captura.deve(fasesCapturadas, normalizarFase(sala.fase, sala.faseTexto), lida.texto) : [];
        if (chaves.length) {
          const base = captura.salvar({ lida, chaves, item: ad.loteAlvo });
          if (base) { chaves.forEach((k) => fasesCapturadas.add(k)); dizer(`📸 Captura da sala BLL (${chaves.join(', ')}) salva SEM dados pessoais, só neste PC: ${base}.html`); }
        }
      }
      if (st.auto && !st.travado && !st.ocupado) await passoAutomatico(sala);
      return 'ok';
    } catch (e) {
      if (e?.codigo === 'sessao_caiu') {
        if (!st.caiu) { st.caiu = true; dizer(MSG_LOGOUT); }
        st.auto = false;
        await api('/api/robo-local/leitura', paraLeitura(null, MSG_LOGOUT, Date.now(), 'sem_login')).catch(() => {});
        return 'caiu';
      }
      if (e?.status) throw e; // erro do LicitaHub (401/409/426): o chamador decide
      st.naSala = false;
      dizer(`Aviso: ${e.message}`);
      return 'erro';
    }
  }

  async function passoAutomatico(sala) {
    const lances = (sala.lances || []).filter((l) => l.unidades != null);
    const melhor = [...lances].sort((a, b) => a.unidades - b.unidades)[0] || null;
    const meus = lances.filter((l) => l.nosso).map((l) => l.unidades);
    const intU = ad.intervalo ? reaisParaUnidades(ad.intervalo.valor, casas) : null;
    const d = decidirAutomaticoBll({
      fase: sala.fase, melhor, meuU: meus.length ? Math.min(...meus) : null,
      pisoU: reaisParaUnidades(info.piso, casas), tetoU: reaisParaUnidades(info.teto, casas),
      decU: reaisParaUnidades(Math.max(Number(info.decremento) || 0, ad.intervalo?.valor || 0), casas), intU,
      ctx: ad.ctxNosso(), ultimoComando: ad.comandos.ultimo({ sessao: ad.sessaoId, item: String(ad.loteAlvo).replace(/^0+(?=\d)/, '') }),
    });
    if (d.acao === 'lance') {
      st.ocupado = true;
      try { const v = d.unidades / 10 ** casas; dizer(`Automático: cobrindo com ${moeda(v)}...`); resultado(await enviar(v, false), v); } finally { st.ocupado = false; }
    } else if (d.acao === 'confirmar_usuario') { st.auto = false; dizer(`${d.motivo} Automático desligado: digite o valor do lance único.`); }
    else if (d.acao === 'parar' || d.acao === 'piso') { st.auto = false; dizer(`⚠ Automático parado: ${d.motivo} Siga no manual.`); }
  }

  /** O que a pessoa digitou na janela do robô. */
  async function digitar(linha) {
    const t = String(linha || '').trim();
    if (!t) return 'nada';
    if (/^(p|parar)$/i.test(t)) { st.travado = true; st.auto = false; dizer('⛔ PARAR TUDO: nenhum lance sai mais deste robô. Para voltar, feche e abra o robô.'); return 'parado'; }
    if (/^auto$/i.test(t)) {
      if (st.auto) { st.auto = false; dizer('Automático DESLIGADO.'); return 'auto_off'; }
      if (!bllAutoPC(env)) { dizer('Automático desligado neste PC (BLL_AUTO=0).'); return 'auto_bloqueado'; }
      if (!ad.apelido) { dizer('Automático só depois do 1º lance manual PROVADO (o robô ainda não sabe qual "PARTICIPANTE" é você).'); return 'auto_bloqueado'; }
      if (!(info.piso > 0) || !(info.teto > 0)) { dizer('Sem piso/teto do item no LicitaHub: automático não liga.'); return 'auto_bloqueado'; }
      st.auto = true; dizer(`Automático LIGADO (piso ${moeda(info.piso)}, teto ${moeda(info.teto)}, só cobre quando perdemos o 1º). "auto" desliga.`); return 'auto_on';
    }
    const u = lerMoedaBll(t, casas);
    if (u == null && !st.travado && bllLancePC(env)) { dizer(`Não entendi "${t}". Digite o valor assim: 43,50`); return 'invalido'; }
    const valor = u == null ? 0 : u / 10 ** casas;
    // Portão único (Passo 3): chave-mestra PC+servidor, PARAR TUDO, um por vez, limite, piso/teto, cobrir o melhor.
    const portao = (confirmacao, exigirConfirmacao) => portaoLanceBll({
      valor, sala: st.ultima, piso: info.piso, teto: info.teto, intervalo: ad.intervalo?.valor || Number(info.decremento) || 0.01,
      lancePC: bllLancePC(env), lanceServidor: st.lanceServidor, travado: st.travado, emVoo: st.ocupado,
      enviados: st.enviados, maxLances, confirmacao, exigirConfirmacao,
    });
    const recusar = (p) => {
      dizer(`⛔ ${p.motivo}`); auditar(valor, 'RECUSADO PELO ROBÔ', p.codigo);
      return { pc_desligado: 'desligado', parar_tudo: 'travado', sem_leitura: 'sem_leitura' }[p.codigo] || `recusado_${p.codigo}`;
    };
    const antes = portao(null, false);
    if (!antes.ok) return recusar(antes);
    dizer(antes.classe === 'intermediario' ? `↘ ${antes.motivo}` : `✔ ${antes.motivo}`);
    const ok = /^s(im)?$/i.test(String(await perguntar(`Confirmar ${moeda(valor)} no lote ${ad.loteAlvo}? (s/n) `)).trim());
    if (!ok) { dizer('Cancelado por você: nada enviado.'); auditar(valor, 'CANCELADO PELA PESSOA'); return 'cancelado'; }
    if (antes.classe === 'fechado' && !/^s(im)?$/i.test(String(await perguntar(`🔒 Lance ÚNICO da etapa fechada: confirmar DE NOVO ${moeda(valor)}? (s/n) `)).trim())) { dizer('Cancelado: nada enviado.'); auditar(valor, 'CANCELADO PELA PESSOA'); return 'cancelado'; }
    // De novo, já com a confirmação: algo pode ter mudado enquanto a pessoa pensava (PARAR TUDO, praça, chave).
    const depois = portao({ valor, em: Date.now() }, true);
    if (!depois.ok) return recusar(depois);
    st.ocupado = true;
    st.enviados += 1;
    try {
      dizer(`Enviando ${moeda(valor)}... (se aparecer captcha, resolva na tela)`);
      auditar(valor, 'ENVIANDO (confirmado pela pessoa)');
      const res = await enviar(valor, true);
      resultado(res, valor);
      if (res.ok && ad.apelido) dizer(`Você é "${ad.apelido}" nesta sala.`);
      return res.ok ? 'aceito' : (res.codigo || 'erro');
    } finally { st.ocupado = false; }
  }

  return { ciclo, digitar, estado: st, adaptador: ad, MSG_CAPTCHA };
}
