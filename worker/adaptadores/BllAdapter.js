// Adaptador da BLL Compras (primeiro portal do modo real).
// Usa o adaptador genérico de Playwright com o mapa de seletores da BLL
// (worker/adaptadores/seletores.js -> SELETORES.bll). Falta conferir os seletores
// da SALA numa sessão real e marcar validado: true.
//
// Login (conferido na página pública em 18/11/2026): e-mail em #Email e a senha
// digitada num TECLADO VIRTUAL. Cada botão mostra dois dígitos ("1 ou 5") e a
// ordem muda a cada carga; o campo de senha de verdade (#Password) é escondido.
// Por isso a senha não é "preenchida": o robô clica, dígito a dígito, no botão
// que contém aquele dígito.
import { ErroAdaptador } from './base.js';
import { AdaptadorPorSeletores } from './playwright.js';
import { SELETORES } from './seletores.js';

// Verificação humana VISÍVEL (desafio do reCAPTCHA, caixa "não sou um robô", hCaptcha,
// Turnstile): o robô para e avisa. O reCAPTCHA v3 invisível (só o selo no canto,
// size=invisible) fica em toda carga da tela de login da BLL e não pede nada: não para o robô.
export const SELETOR_CAPTCHA = [
  'iframe[src*="recaptcha"][src*="bframe"]',
  'iframe[src*="recaptcha"][src*="anchor"]:not([src*="size=invisible"])',
  'iframe[src*="hcaptcha"]', 'iframe[src*="turnstile"]', '.h-captcha', '.cf-turnstile',
].join(', ');
// Textos de cadastro ainda não aprovado (aparecem no erro do login ou numa página depois dele).
export const CADASTRO_PENDENTE = /cadastro.{0,60}(em an[aá]lise|aguardando|pendente|n[aã]o (foi )?(aprovad|validad|homologad|ativad))|aguardando (a )?(aprova|valida|homologa|ativa)|conta.{0,30}(n[aã]o (est[aá] )?ativ|pendente de ativa)/i;

/** Para cada dígito da senha, o botão do teclado (pelo texto "a ou b") que o contém. */
export function teclasDaSenha(senha, botoes) {
  const digitos = String(senha ?? '');
  if (!/^\d+$/.test(digitos)) {
    throw new ErroAdaptador('A senha da BLL é numérica (teclado virtual). Confira a senha salva no cofre.', 'login');
  }
  return [...digitos].map((d) => {
    const i = botoes.findIndex((b) => String(b).split(/\D+/).includes(d));
    if (i < 0) throw new ErroAdaptador(`O teclado virtual da BLL não mostrou o dígito ${d}. A tela de login pode ter mudado.`, 'seletor_quebrado');
    return i;
  });
}

/**
 * Escolhe o perfil no modal da BLL a partir do texto de cada linha.
 * Operador do CNPJ esperado (3) > outro operador (2) > representante legal (1).
 */
export function escolherPerfilBll(linhas, cnpjEsperado) {
  const cnpj = String(cnpjEsperado || '').replace(/\D/g, '');
  const nota = (linha) => {
    const t = String(linha || '').toUpperCase();
    if (/OPERADOR/.test(t)) return cnpj && t.replace(/\D/g, '').includes(cnpj) ? 3 : 2;
    return /REPRESENTANTE LEGAL/.test(t) ? 1 : 0;
  };
  let indice = 0; let maior = -1;
  linhas.forEach((l, i) => { const v = nota(l); if (v > maior) { maior = v; indice = i; } });
  return { indice, perfil: maior >= 2 ? 'operador' : 'representante' };
}

export class BllAdapter extends AdaptadorPorSeletores {
  constructor(deps) {
    super({ ...deps, portal: 'bll', seletores: deps.seletores || SELETORES.bll });
    this.cnpjEsperado = deps.cnpjEsperado || null; // CNPJ do Cadastro de Fornecedor (escolha do perfil de operador)
    this.perfil = null; // 'operador' | 'representante' (definido no login)
  }

  async login() {
    if (this.credencial?.tipo === 'certificado') return super.login();
    // O login da BLL usa o teclado virtual: confere só os campos que ele usa.
    this.exigir([], 'login');
    const l = this.sel.login;
    const faltam = ['url', 'usuario', 'tecladoVirtual', 'entrar'].filter((k) => !l[k]);
    if (faltam.length) throw new ErroAdaptador(`Login da BLL incompleto no mapa (faltam: ${faltam.join(', ')}).`, 'seletores_pendentes', faltam);
    const p = this.pagina;
    await p.goto(l.url);
    await this.pararSeCaptcha();
    await p.fill(l.usuario, String(this.credencial.login ?? ''));
    const teclado = p.locator(l.tecladoVirtual);
    await teclado.first().waitFor({ state: 'visible' });
    const rotulos = await teclado.evaluateAll((els) => els.map((e) => e.value || e.name || e.textContent || ''));
    for (const i of teclasDaSenha(this.credencial.senha, rotulos)) await teclado.nth(i).click();
    await p.locator(l.entrar).first().click();
    // Sem o seletor "logado" mapeado, o sinal de sucesso é SAIR da página de login.
    const saiuDoLogin = (u) => !/\/Home\/Login/i.test(String(u));
    let r = await this.esperarLogin(saiuDoLogin, { perfil: true });
    if (r === 'perfil') {
      await this.escolherPerfil();
      r = await this.esperarLogin(saiuDoLogin, { perfil: false });
    }
    if (r === 'captcha') await this.pararSeCaptcha();
    if (r === 'ok') {
      // Algumas contas entram, mas caem numa página dizendo que o cadastro está em análise.
      const corpo = (await p.locator('body').innerText().catch(() => '')).slice(0, 4000);
      if (CADASTRO_PENDENTE.test(corpo)) throw new ErroAdaptador('A BLL informou que o cadastro ainda está em análise.', 'conta_pendente');
      await this.fecharAvisos();
      return;
    }
    const texto = r === 'erro' ? (await p.textContent(l.erro).catch(() => '') || '').replace(/\s+/g, ' ').trim() : '';
    if (texto && CADASTRO_PENDENTE.test(texto)) throw new ErroAdaptador(`A BLL informou: ${texto}`, 'conta_pendente');
    throw new ErroAdaptador(texto ? `O portal recusou o login: ${texto}` : 'Não consegui confirmar o login na BLL (a página não respondeu como esperado).', texto ? 'login' : 'login_sem_resposta');
  }

  /** Espera o resultado do clique em "Entrar": ok | perfil | erro | captcha | tempo. */
  esperarLogin(saiuDoLogin, { perfil }) {
    const l = this.sel.login;
    const p = this.pagina;
    return Promise.race([
      l.logado ? p.waitForSelector(l.logado).then(() => 'ok') : new Promise(() => {}),
      p.waitForURL(saiuDoLogin, { timeout: 30_000 }).then(() => 'ok'),
      l.erro ? p.waitForSelector(l.erro, { state: 'visible' }).then(() => 'erro') : new Promise(() => {}),
      p.waitForSelector(SELETOR_CAPTCHA, { state: 'visible' }).then(() => 'captcha'),
      perfil && l.perfil ? p.waitForSelector(l.perfil, { state: 'visible' }).then(() => 'perfil') : new Promise(() => {}),
    ]).catch(() => 'tempo');
  }

  /**
   * Modal "Escolha de perfil" (só os ATIVOS aparecem). Para disputar, a BLL exige o perfil
   * OPERADOR DE PARTICIPANTE vinculado ao CNPJ; o REPRESENTANTE LEGAL só vê cadastros.
   * Preferência: operador do CNPJ esperado > outro operador > representante legal.
   */
  async escolherPerfil() {
    const links = this.pagina.locator(this.sel.login.perfil).filter({ visible: true });
    const n = await links.count();
    if (!n) throw new ErroAdaptador('A BLL pediu para escolher um perfil, mas nenhum perfil ativo apareceu.', 'conta_bloqueada');
    const linhas = [];
    for (let i = 0; i < n; i += 1) {
      linhas.push(await links.nth(i).evaluate((a) => (a.closest('tr') || a.parentElement)?.textContent || '').catch(() => ''));
    }
    const { indice, perfil } = escolherPerfilBll(linhas, this.cnpjEsperado);
    this.perfil = perfil;
    await links.nth(indice).click();
  }

  /** Fecha avisos da BLL (modal "Atenção") que aparecem depois do login e bloqueiam os cliques. */
  async fecharAvisos() {
    if (!this.pagina) return;
    await this.pagina.evaluate(() => document.querySelectorAll('.modal.show [data-dismiss="modal"]').forEach((b) => b.click())).catch(() => {});
  }

  /** Salas de disputa só abrem com o perfil de operador ativo. */
  async joinAuctionRoom(ref) {
    if (this.perfil === 'representante') {
      throw new ErroAdaptador('Na BLL, a conta entrou como REPRESENTANTE LEGAL: para acompanhar e disputar, o perfil OPERADOR DE PARTICIPANTE do CNPJ precisa estar ativo (painel da BLL > Perfis / Gerenciar operadores).', 'conta_sem_operador');
    }
    await this.fecharAvisos();
    return this.abrirSala(ref);
  }

  /**
   * Propostas da empresa (Propostas > ProposalSearch), só leitura. Exige perfil de operador.
   * Devolve as linhas da tabela como listas de células (texto).
   */
  async listarPropostas() {
    if (this.perfil !== 'operador') {
      throw new ErroAdaptador('Para ver as propostas na BLL, o perfil OPERADOR DE PARTICIPANTE precisa estar ativo.', 'conta_sem_operador');
    }
    const p = this.pagina;
    await p.goto(`${this.sel.urlBase}/Proposal/ProposalSearch`);
    await p.locator('table tbody tr').first().waitFor({ state: 'attached', timeout: 20_000 }).catch(() => {});
    await this.fecharAvisos();
    return p.$$eval('table tbody tr', (trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim())));
  }

  /** Verificação humana na tela: o robô PARA (nunca tenta contornar). */
  async pararSeCaptcha() {
    const visivel = await this.pagina.locator(SELETOR_CAPTCHA).filter({ visible: true }).count().catch(() => 0);
    if (visivel) throw new ErroAdaptador('A BLL pediu uma verificação humana (captcha). O robô não contorna essa proteção.', 'captcha');
  }

  // Na BLL o lote costuma ser escolhido dentro da sala do processo: depois de
  // entrar, seleciona o lote (se o seletor estiver mapeado).
  async abrirSala({ pregao, lote }) {
    await super.joinAuctionRoom({ pregao, lote });
    const seletorLote = this.sel.sala.lote;
    if (lote && seletorLote) await this.pagina.click(typeof seletorLote === 'function' ? seletorLote(lote) : seletorLote);
  }
}
