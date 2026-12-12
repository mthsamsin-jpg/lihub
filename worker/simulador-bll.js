// SIMULADOR DA BLL — HIPOTÉTICO. Não é captura da BLL: reproduz só o que o BllAdapter lê e clica
// (seletores de worker/adaptadores/seletores.js). Textos de fase/modal são suposições (PENDENTE de captura).
import { formatarMoedaBll } from './bll-lance.js';

const dorme = (ms) => new Promise((r) => setTimeout(r, ms));

export function criarSalaBll({ casas = 2, intervalo = 1, fase = 'DISPUTA', lote = '1', nosso = 'PARTICIPANTE 397', ranking = [], tipoLance = 'UNITÁRIO' } = {}) {
  const st = {
    casas, intervalo, fase, lote, nosso, tipoLance, ranking: ranking.map((r) => ({ ...r })),
    modal: false, valor: '', captcha: false, logout: false, recusar: null, aviso: null, erroVisivel: null, infoVisivel: null,
    cliques: 0, lancesNossos: [], url: 'https://bllcompras.com/Process/ProcessView',
  };
  const fmt = (u) => formatarMoedaBll(u, st.casas);
  const melhor = () => [...st.ranking].sort((a, b) => a.unidades - b.unidades)[0] || null;
  const linhas = () => (st.logout ? [] : [{ lote: st.lote, descricao: 'ITEM SIMULADO', inicio: '', faseTexto: st.fase, primeiroColocado: melhor()?.autor || 'SEM VENCEDOR', melhorLanceTexto: melhor() ? fmt(melhor().unidades) : '0,00' }]);
  const rankingTela = () => (st.modal && !st.logout ? [...st.ranking].sort((a, b) => a.unidades - b.unidades).map((r) => ({ autor: r.autor, valorTexto: fmt(r.unidades), me: true })) : []);
  /** Concorrente dá lance (direto no "servidor" simulado). */
  st.concorrente = (autor, unidades) => { st.ranking = st.ranking.filter((r) => r.autor !== autor); st.ranking.push({ autor, unidades }); };
  const efetuar = () => {
    st.cliques += 1;
    if (st.captcha) return; // desafio na tela: nada acontece até a pessoa resolver
    const u = Math.round(Number(String(st.valor).replace(/\./g, '').replace(',', '.')) * 10 ** st.casas);
    const meu = st.ranking.find((r) => r.autor === st.nosso);
    if (st.recusar) { st.erroVisivel = st.recusar; return; }
    if (meu && u > meu.unidades - st.intervalo) { st.erroVisivel = 'O lance deve respeitar o intervalo mínimo em relação ao seu último lance.'; return; }
    st.concorrente(st.nosso, u);
    st.lancesNossos.push(u);
    st.valor = '';
    if (st.aviso) st.infoVisivel = st.aviso;
  };
  const loc = (sel) => {
    const s = String(sel);
    return {
      first() { return this; },
      filter() { return { ...loc('__nada__'), count: async () => 0 }; },
      count: async () => (/recaptcha|hcaptcha|turnstile/.test(s) ? (st.captcha ? 1 : 0) : s.startsWith('tr[id^="row"]') ? linhas().length : 0),
      isVisible: async () => s === '#Value' && st.modal,
      waitFor: async () => { if (s === '#Value' && !st.modal) throw new Error('Timeout'); },
      fill: async (t) => { if (s === '#Value') st.valor = t; },
      inputValue: async () => (s === '#Value' ? st.valor : ''),
      innerText: async () => {
        if (s === '#BatchAndProcess') return `LOTE: ${st.lote} FASE: ${st.fase} Tipo de Lance: ${st.tipoLance} Intervalo mínimo: R$ ${fmt(st.intervalo)}`;
        if (s.includes('errorModal')) return st.erroVisivel || '';
        if (s.includes('infoModal')) return st.infoVisivel || '';
        if (s === 'body') return st.logout ? 'Entrar E-mail Senha Esqueci minha senha' : `LOTE ${st.lote}`;
        return '';
      },
      click: async () => { if (s === '#PerformBidBtn') efetuar(); else if (s.includes('ButtonBidAndInfo')) st.modal = true; },
    };
  };
  const pagina = {
    st,
    url: () => (st.logout ? 'https://bllcompras.com/Home/Login' : st.url),
    locator: loc,
    evaluate: async (fn) => {
      if (fn.name === 'lerLotesNaPagina') return linhas();
      if (fn.name === 'lerRankingNaPagina') return rankingTela();
      const src = String(fn);
      if (src.includes('data-dismiss')) { st.erroVisivel = null; st.infoVisivel = null; return undefined; }
      if (src.includes('innerText')) return st.logout ? 'Entrar E-mail Senha' : `LOTE ${st.lote}`;
      return undefined;
    },
    // Como no Playwright: espera (aqui, 30 ms simulados) e só então desiste.
    waitForFunction: async () => { if (st.valor === '') return; await dorme(30); throw new Error('Timeout 15000ms'); },
    waitForSelector: async (q) => {
      if (String(q).includes('errorModal') && st.erroVisivel) return;
      if (String(q).includes('infoModal') && st.infoVisivel) return;
      await dorme(30); throw new Error('Timeout 15000ms');
    },
    waitForTimeout: async () => {},
    reload: async () => {},
  };
  return pagina;
}
