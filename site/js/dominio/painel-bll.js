// Etapa D: painel BLL da tela do LicitaHub (modelo puro + HTML). Roda no navegador e nos testes.
// Nada aqui envia lance: só mostra o estado lido e sugere valores dentro de piso/teto/intervalo.

/** Leitura mais velha que isto = LEITURA INDISPONÍVEL (sem sugestão, automático pausado). */
export const LEITURA_VELHA_MS = 15_000;

const FASES_LANCE = ['aberta', 'aberta_aleatorio', 'prorrogacao'];
const NOME_FASE = {
  aguardando: 'Aguardando', aberta: 'Aberta', aberta_aleatorio: 'Tempo aleatório', prorrogacao: 'Prorrogação',
  fechada: 'Fechada (lance único)', encerrada: 'Encerrada', desconhecida: 'Desconhecida',
};

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Valor em reais no formato da BLL ("1.234,56" ou "0,4500"), sem "R$". */
export function moedaBll(v, casas = 2) {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  const u = Math.round(Number(v) * 10 ** casas);
  const s = String(Math.abs(u)).padStart(casas + 1, '0');
  return `${s.slice(0, -casas).replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${s.slice(-casas)}`;
}

/**
 * @param {object} e  estado lido: { agora, leituraEm, fase, fimEm, intervalo, piso, teto, casas,
 *   lances:[{valor, quem:'nosso'|'outro'|'desconhecido', autor}], meuUltimo, captcha, logout, ultimoComando }
 */
export function modeloPainelBll(e = {}) {
  const casas = e.casas === 4 ? 4 : 2;
  const U = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 10 ** casas));
  const R = (u) => (u == null ? null : u / 10 ** casas);
  const agora = e.agora ?? Date.now();
  const alertas = [];
  const fase = NOME_FASE[e.fase] ? e.fase : 'desconhecida';
  const velha = e.leituraEm == null || agora - e.leituraEm > LEITURA_VELHA_MS;
  const leitura = velha || e.logout ? 'indisponivel' : 'ok';

  if (e.logout) alertas.push({ icone: '🔑', texto: 'Sessão BLL caiu: entre de novo no seu Chrome. O robô não loga sozinho.' });
  if (e.captcha) alertas.push({ icone: '🧩', texto: 'CAPTCHA: resolva na tela da BLL. O robô espera você.' });
  if (leitura === 'indisponivel' && !e.logout) alertas.push({ icone: '⚠', texto: 'LEITURA INDISPONÍVEL: a sala não é lida há mais de 15 s.' });
  if (fase === 'prorrogacao' || fase === 'aberta_aleatorio') alertas.push({ icone: '⏳', texto: fase === 'prorrogacao' ? 'Prorrogação: cada lance pode estender o tempo.' : 'Tempo aleatório: pode encerrar a qualquer momento.' });
  if (fase === 'fechada') alertas.push({ icone: '🔒', texto: 'Etapa fechada: lance ÚNICO e sigiloso, sempre com a sua confirmação.' });
  if (fase === 'encerrada') alertas.push({ icone: '🏁', texto: 'Disputa encerrada.' });
  if (fase === 'desconhecida') alertas.push({ icone: '⚠', texto: 'Fase desconhecida: nenhum lance automático até a fase ser lida.' });
  const desconhecido = e.ultimoComando?.estado === 'desconhecido';
  if (desconhecido) alertas.push({ icone: '⚠', texto: `❓ Último lance (R$ ${moedaBll(e.ultimoComando.valor, casas)}) DESCONHECIDO: relendo a sala antes de qualquer envio.` });

  const lances = (e.lances || []).filter((l) => U(l.valor) != null);
  const melhorU = lances.length ? Math.min(...lances.map((l) => U(l.valor))) : null;
  const melhorLance = lances.find((l) => U(l.valor) === melhorU) || null;
  const meuU = U(e.meuUltimo);
  const somosMelhor = melhorLance?.quem === 'nosso' || (meuU != null && melhorU != null && meuU <= melhorU);
  const posicao = meuU == null ? null : 1 + lances.filter((l) => l.quem !== 'nosso' && U(l.valor) < meuU).length;
  const restanteS = e.fimEm != null ? Math.max(0, Math.round((e.fimEm - agora) / 1000)) : null;

  const intU = U(e.intervalo);
  const pisoU = U(e.piso);
  const tetoU = U(e.teto);
  if (!(intU > 0)) alertas.push({ icone: '⚠', texto: 'Intervalo mínimo não lido (sala/edital): informe o valor. Sem ele, nenhum lance.' });
  if (!(pisoU > 0) || !(tetoU > 0)) alertas.push({ icone: '⚠', texto: 'Piso/teto não conferidos: nenhum lance.' });

  const podeLancar = leitura === 'ok' && FASES_LANCE.concat('fechada').includes(fase) && intU > 0 && pisoU > 0 && tetoU > 0 && !e.captcha && !desconhecido;
  let sugestoes = null;
  if (podeLancar && fase !== 'fechada') {
    let cobre = null;
    if (somosMelhor) alertas.push({ icone: '✔', texto: 'Você é o melhor lance agora: não cobrimos a nós mesmos.' });
    else if (melhorU != null) {
      const c = Math.min(melhorU - intU, tetoU);
      if (c >= pisoU) cobre = c; else alertas.push({ icone: '⚠', texto: `Cobrir R$ ${moedaBll(R(melhorU), casas)} exigiria abaixo do piso (R$ ${moedaBll(R(pisoU), casas)}).` });
    }
    let inter = null;
    if (meuU != null && !somosMelhor) {
      const i = Math.min(meuU - intU, tetoU);
      if (i >= pisoU && (melhorU == null || i > melhorU) && i !== cobre) inter = i;
    }
    sugestoes = { cobreMelhor: R(cobre), intermediario: R(inter) };
  }
  const copiarU = sugestoes ? (U(sugestoes.cobreMelhor) ?? U(sugestoes.intermediario)) : null;
  const automaticoPausado = leitura !== 'ok' || !!e.captcha || fase === 'desconhecida' || desconhecido || !(intU > 0);

  return {
    leitura, fase, nomeFase: NOME_FASE[fase], restanteS, casas,
    melhor: R(melhorU), melhorAutor: melhorLance?.autor || null, meu: R(meuU), posicao, somosMelhor,
    intervalo: R(intU), piso: R(pisoU), teto: R(tetoU),
    sugestoes, copiar: copiarU == null ? null : moedaBll(R(copiarU), casas),
    podeLancar, automaticoPausado, alertas,
  };
}

/** HTML do painel (todo texto escapado). Botões: data-bll-lance, data-bll-auto, data-bll-parar, data-bll-copiar. */
export function painelBllHtml(m) {
  const v = (x) => (x == null ? '—' : `R$ ${moedaBll(x, m.casas)}`);
  const tempo = m.restanteS == null ? '—' : `${String(Math.floor(m.restanteS / 60)).padStart(2, '0')}:${String(m.restanteS % 60).padStart(2, '0')}`;
  const ind = m.leitura !== 'ok';
  return `<div class="painel-bll${ind ? ' painel-bll--indisponivel' : ''}" role="region" aria-label="Painel BLL">
  ${ind ? '<p class="painel-bll__faixa texto-perigo"><b>LEITURA INDISPONÍVEL</b>: valores podem estar velhos; sugestões e automático pausados.</p>' : ''}
  <dl class="painel-bll__grade">
    <dt>Melhor</dt><dd>${esc(v(m.melhor))}${m.melhorAutor ? ` <span class="fraco">${esc(m.melhorAutor)}</span>` : ''}</dd>
    <dt>Meu</dt><dd>${esc(v(m.meu))}</dd>
    <dt>Posição</dt><dd>${m.posicao == null ? '—' : `${m.posicao}º`}</dd>
    <dt>Fase</dt><dd>${esc(m.nomeFase)}</dd>
    <dt>Tempo</dt><dd>${tempo}</dd>
    <dt>Intervalo</dt><dd>${esc(v(m.intervalo))}</dd>
    <dt>Piso / teto</dt><dd>${esc(v(m.piso))} / ${esc(v(m.teto))}</dd>
    <dt>Cobre o melhor</dt><dd>${esc(v(m.sugestoes?.cobreMelhor))}</dd>
    <dt>Intermediário</dt><dd>${esc(v(m.sugestoes?.intermediario))}</dd>
  </dl>
  <ul class="painel-bll__alertas">${m.alertas.map((a) => `<li>${esc(a.icone)} ${esc(a.texto)}</li>`).join('')}</ul>
  <div class="painel-bll__acoes">
    <button type="button" class="btn btn--pequeno" data-bll-copiar ${m.copiar ? '' : 'disabled'}>Copiar valor${m.copiar ? ` (${esc(m.copiar)})` : ''}</button>
    <button type="button" class="btn btn--perigo" data-bll-lance ${m.podeLancar ? '' : 'disabled'}>Lance com confirmação</button>
    <button type="button" class="btn" data-bll-auto ${m.automaticoPausado ? 'disabled' : ''}>Ligar automático</button>
    <button type="button" class="btn btn--perigo" data-bll-parar>PARAR TUDO</button>
  </div>
</div>`;
}
