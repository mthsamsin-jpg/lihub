// NAVEGADOR REMOTO (Compras.gov.br · Parte 0: teste de viabilidade, só ADM).
//
// O servidor abre um Chromium e a PESSOA o usa pela tela do LicitaHub: ela vê a imagem da
// página e manda cliques e teclas. Serve para o login do gov.br, que recusa o robô
// entrando sozinho: aqui quem digita CPF, senha e confirma no celular é a própria pessoa.
//
// Segurança: nada do que é digitado é gravado ou registrado em log (as teclas vão direto
// para a página). Uma sessão por vez, fecha sozinha depois de 15 min sem uso.
const LARGURA = 1000;
const ALTURA = 700;
const OCIOSO_MS = 15 * 60_000;
const TECLAS = new Set(['Enter', 'Backspace', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Delete', 'Home', 'End', 'PageUp', 'PageDown']);

export function criarNavegadorRemoto({ carregarPlaywright = () => import('playwright'), executavel = null, log = console } = {}) {
  let s = null; // { navegador, pagina, ultimoUso, relogio }

  async function fechar() {
    if (!s) return;
    const atual = s; s = null;
    clearInterval(atual.relogio);
    await atual.navegador.close().catch(() => {});
  }

  function exigir() {
    if (!s) throw Object.assign(new Error('Nenhuma janela aberta. Clique em "Abrir".'), { status: 409 });
    s.ultimoUso = Date.now();
    return s.pagina;
  }

  return {
    LARGURA, ALTURA,
    aberto: () => !!s,

    async abrir(url) {
      await fechar();
      const { chromium } = await carregarPlaywright();
      const navegador = await chromium.launch({ headless: true, ...(executavel ? { executablePath: executavel } : {}) });
      const contexto = await navegador.newContext({ viewport: { width: LARGURA, height: ALTURA }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
      const pagina = await contexto.newPage();
      s = { navegador, pagina, ultimoUso: Date.now() };
      s.relogio = setInterval(() => { if (s && Date.now() - s.ultimoUso > OCIOSO_MS) { log.info?.('Navegador remoto: fechado por inatividade.'); fechar(); } }, 60_000);
      await pagina.goto(url, { waitUntil: 'domcontentloaded' }).catch(() => {});
      return this.estado();
    },

    async tela() {
      const p = exigir();
      return p.screenshot({ type: 'jpeg', quality: 60 });
    },

    async estado() {
      if (!s) return { aberto: false };
      const p = s.pagina;
      return { aberto: true, url: p.url(), titulo: await p.title().catch(() => ''), largura: LARGURA, altura: ALTURA };
    },

    /** acao: { tipo: 'clique', x, y } | { tipo: 'texto', texto } | { tipo: 'tecla', tecla } | { tipo: 'rolar', dy } | { tipo: 'ir', url } */
    async agir(acao) {
      const p = exigir();
      if (acao.tipo === 'clique') await p.mouse.click(Math.max(0, Math.min(LARGURA, acao.x)), Math.max(0, Math.min(ALTURA, acao.y)));
      else if (acao.tipo === 'texto') await p.keyboard.type(String(acao.texto).slice(0, 200), { delay: 40 });
      else if (acao.tipo === 'tecla' && TECLAS.has(acao.tecla)) await p.keyboard.press(acao.tecla);
      else if (acao.tipo === 'rolar') await p.mouse.wheel(0, Math.max(-2000, Math.min(2000, Number(acao.dy) || 0)));
      else if (acao.tipo === 'ir') await p.goto(String(acao.url), { waitUntil: 'domcontentloaded' }).catch(() => {});
      else throw Object.assign(new Error('Ação inválida.'), { status: 400 });
      return { ok: true };
    },

    /**
     * Parte 0: a sessão do login feito pela pessoa serve para o robô? Copia os cookies da
     * janela aberta para um navegador NOVO (como o robô faria) e abre a área do fornecedor.
     * Nada é gravado: a cópia vive só durante esta conferência.
     */
    async conferirSessao(url = 'https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/seguro/fornecedor/compras') {
      const p = exigir();
      const estadoSessao = await p.context().storageState();
      const { chromium } = await carregarPlaywright();
      const nav = await chromium.launch({ headless: true, ...(executavel ? { executablePath: executavel } : {}) });
      try {
        const ctx = await nav.newContext({ storageState: estadoSessao, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
        const pg = await ctx.newPage();
        await pg.goto(url, { waitUntil: 'domcontentloaded', timeout: 40_000 }).catch(() => {});
        await pg.waitForTimeout(5000);
        const final = pg.url();
        const texto = (await pg.locator('body').innerText().catch(() => '')).replace(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/g, '***').replace(/\s+/g, ' ').slice(0, 200);
        const naLogin = /sso\.acesso\.gov\.br|loginPortal|acesso-nao-autorizado/i.test(final);
        return { logado: !naLogin, url: final, titulo: await pg.title().catch(() => ''), texto, cookies: estadoSessao.cookies.length };
      } finally { await nav.close().catch(() => {}); }
    },

    fechar,
  };
}
