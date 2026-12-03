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
import { AdaptadorPorSeletores, criarDiferenciador, lerFase, lerReais, reaisParaCampo } from './playwright.js';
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

/**
 * Lotes da sala da BLL a partir das células lidas na página (já como texto).
 * linhas: [{ lote, descricao, inicio, faseTexto, primeiroColocado, melhorLanceTexto }]
 */
export function lerLotesBll(linhas, fases = SELETORES.bll.sala.fases) {
  return (linhas || []).map((l) => {
    const melhor = lerReais(l.melhorLanceTexto);
    const colocado = String(l.primeiroColocado || '').trim();
    return {
      lote: String(l.lote || '').trim(),
      descricao: String(l.descricao || '').trim(),
      inicio: String(l.inicio || '').trim() || null,
      faseTexto: String(l.faseTexto || '').trim(),
      fase: lerFase(l.faseTexto, fases),
      melhorLance: melhor && melhor > 0 ? melhor : null,
      primeiroColocado: colocado && !/sem vencedor/i.test(colocado) ? colocado : null,
    };
  }).filter((l) => l.lote);
}

/** Foto da sala no formato do adaptador (lerSala) para o lote pedido (ou o primeiro). */
export function salaDoLote(lotes, lote) {
  const alvo = lotes.find((l) => lote != null && String(l.lote) === String(lote)) || lotes[0] || null;
  const lances = alvo?.melhorLance != null
    ? [{ valor: alvo.melhorLance, autor: alvo.primeiroColocado || 'Concorrente', porte: 'demais', nosso: false, hora: null }]
    : [];
  return { fase: alvo?.fase ?? null, faseTexto: alvo?.faseTexto ?? null, fimEm: null, lances, mensagens: [], lote: alvo, lotes };
}

/** "0000123/2026" e "123/2026" -> "123/2026" (para comparar números de processo). */
export function normalizarProcesso(v) {
  const m = String(v ?? '').match(/(\d+)\s*\/\s*(\d{4})/);
  return m ? `${Number(m[1])}/${m[2]}` : String(v ?? '').trim();
}

/** Mesma empresa? Compara razões sociais sem acento, pontuação e sufixos (LTDA, ME, EIRELI...). */
export function mesmaEmpresa(a, b) {
  const n = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ').replace(/\b(LTDA|ME|EPP|EIRELI|S ?A|MEI|SLU)\b/g, ' ').replace(/\s+/g, ' ').trim();
  return !!n(a) && n(a) === n(b);
}

/** Ranking do modal do lote -> lances (autor, valor, porte ME, nosso). */
export function lerRankingBll(linhas, razaoSocial) {
  return (linhas || []).map((l) => ({
    valor: lerReais(l.valorTexto), autor: String(l.autor || '').trim(), porte: l.me ? 'me' : 'demais',
    nosso: mesmaEmpresa(l.autor, razaoSocial), hora: null,
  })).filter((l) => l.valor != null && l.autor).map((l) => (l.nosso ? { ...l, autor: 'nos' } : l));
}

/** Roda DENTRO da página: ranking do modal do lote, se estiver aberto. */
function lerRankingNaPagina(s) {
  return [...document.querySelectorAll(s.linhaLance)].map((tr) => ({
    autor: (tr.querySelector(s.lanceAutor)?.innerText || '').replace(/\s+/g, ' ').trim(),
    valorTexto: tr.querySelector(s.lanceValor)?.innerText || '',
    me: !!tr.querySelector(s.lancePorte),
  }));
}

/** Roda DENTRO da página: lê cada linha de lote da sala. */
function lerLotesNaPagina(s) {
  const txt = (el, q) => (el.querySelector(q)?.innerText || '').replace(/\s+/g, ' ').trim();
  return [...document.querySelectorAll(s.linhaLote)].filter((tr) => tr.querySelector(s.loteNumero)).map((tr) => ({
    lote: txt(tr, s.loteNumero), descricao: txt(tr, s.loteDescricao), inicio: txt(tr, s.loteInicio),
    faseTexto: txt(tr, s.fase), primeiroColocado: txt(tr, s.primeiroColocado), melhorLanceTexto: txt(tr, s.melhorLance),
  }));
}

export class BllAdapter extends AdaptadorPorSeletores {
  constructor(deps) {
    super({ ...deps, portal: 'bll', seletores: deps.seletores || SELETORES.bll });
    this.razaoSocial = deps.razaoSocial || null; // reconhece a NOSSA linha no ranking (a BLL mostra o nome)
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
    this.etapa = 'login';
    await this.irPara(l.url, l.usuario);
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

  /**
   * Sala da BLL (lista de lotes). Só abre com o perfil de operador ativo. O link da sala
   * vem da lista de propostas da empresa (/Proposal/ProposalSearch), pelo número do processo.
   */
  async joinAuctionRoom({ pregao, lote }) {
    if (this.perfil === 'representante') {
      throw new ErroAdaptador('Na BLL, a conta entrou como REPRESENTANTE LEGAL: para acompanhar e disputar, o perfil OPERADOR DE PARTICIPANTE do CNPJ precisa estar ativo (painel da BLL > Perfis / Gerenciar operadores).', 'conta_sem_operador');
    }
    this.exigirSala();
    const p = this.pagina;
    if (!p) throw new ErroAdaptador('O navegador do robô não está aberto.', 'sem_navegador');
    await this.fecharAvisos();
    const alvo = normalizarProcesso(pregao);
    await p.goto(`${this.sel.urlBase}/Proposal/ProposalSearch`);
    await p.locator('table tbody tr').first().waitFor({ state: 'attached', timeout: 20_000 }).catch(() => {});
    const linhas = await p.$$eval('table tbody tr', (trs) => trs.map((tr) => ({
      texto: tr.innerText.replace(/\s+/g, ' '), href: tr.querySelector('a[href*="BatchList"]')?.getAttribute('href') || null,
    }))).catch(() => []);
    const achada = linhas.find((l) => l.href && (l.texto.match(/\d+\s*\/\s*\d{4}/g) || []).some((n) => normalizarProcesso(n) === alvo));
    if (!achada) throw new ErroAdaptador(`Não achei o processo ${pregao} nas propostas da empresa na BLL (a sala só aparece para quem tem proposta).`, 'sala');
    await p.goto(new URL(achada.href, this.sel.urlBase).toString());
    await p.waitForSelector(this.sel.sala.pronta).catch(() => {
      throw new ErroAdaptador(`A sala do processo ${pregao} não carregou na BLL.`, 'sala');
    });
    // Trava: a sala aberta é mesmo a do processo pedido?
    const corpo = await p.locator('body').innerText().catch(() => '');
    const mostrado = corpo.match(/PROCESSO:\s*([\d./-]+)/i)?.[1] || '';
    if (normalizarProcesso(mostrado) !== alvo) {
      throw new ErroAdaptador(`A sala aberta mostra o processo ${mostrado || '?'}, não o ${pregao}. Nada foi enviado.`, 'sala');
    }
    this.loteAlvo = lote ?? null;
  }

  exigirSala() {
    const s = this.sel.sala;
    const faltam = ['pronta', 'linhaLote', 'loteNumero', 'fase', 'melhorLance', 'semAtualizacao'].filter((k) => !s[k]);
    if (faltam.length) throw new ErroAdaptador(`Sala da BLL incompleta no mapa (faltam: ${faltam.join(', ')}).`, 'seletores_pendentes', faltam);
    this.exigir([], 'leitura');
  }

  /**
   * A BLL avisa (#spnPushAlert) quando a conexão ao vivo cai e a tela PARA de atualizar.
   * Recarregar (F5) foi autorizado pelo responsável em 02/12/2026: só recarrega, nada mais.
   */
  async recarregarSeTravou() {
    const p = this.pagina;
    const travou = await p.locator(this.sel.sala.semAtualizacao).count().catch(() => 0);
    if (!travou) return false;
    this.log?.info?.('BLL: a sala parou de atualizar (aviso de F5). Recarregando a página.');
    await p.reload();
    await p.waitForSelector(this.sel.sala.pronta).catch(() => {});
    await this.fecharAvisos();
    this.recarregamentos = (this.recarregamentos || 0) + 1;
    return true;
  }

  async lerSala() {
    const recarregou = await this.recarregarSeTravou();
    const linhas = await this.pagina.evaluate(lerLotesNaPagina, this.sel.sala);
    const sala = salaDoLote(lerLotesBll(linhas, this.sel.sala.fases), this.loteAlvo);
    // Com o modal do lote aberto, o ranking completo substitui o "melhor lance" da lista.
    const ranking = lerRankingBll(await this.pagina.evaluate(lerRankingNaPagina, this.sel.sala).catch(() => []), this.razaoSocial);
    return { ...sala, ...(ranking.length ? { lances: ranking } : {}), recarregou };
  }

  /**
   * Lance na BLL (modal do lote mapeado em 02/12/2026). Bloqueado enquanto validado: false.
   * Passos: abre o modal do lote certo (se fechado), confere "LOTE: n", digita no #Value,
   * confere o que ficou, clica "Efetuar" e espera: campo vazio (aceito), #errorModal
   * (recusado) ou #infoModal (aviso). Nunca usa "Cancelar seu último Lance".
   */
  async placeBid(valor) {
    if (!this.sel.validado) throw new ErroAdaptador('Lance bloqueado na BLL: falta confirmar o primeiro lance real (seletores.js -> bll.validado).', 'seletores_pendentes');
    const s = this.sel.sala;
    const l = this.sel.lance;
    const p = this.pagina;
    const lote = this.loteAlvo ?? '1';
    const campo = p.locator(l.campo).first();
    if (!(await campo.isVisible().catch(() => false))) {
      await p.locator(`tr#row${lote} ${s.abrirLote}`).first().click();
      await campo.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {
        throw new ErroAdaptador('O campo de lance da BLL não apareceu (a fase de lances pode não estar aberta). Lance não enviado.', 'lance');
      });
    }
    const dados = await p.locator(s.dadosLote).first().innerText().catch(() => '');
    const loteNaTela = dados.match(/LOTE:\s*(\d+)/i)?.[1];
    if (loteNaTela !== String(lote)) {
      throw new ErroAdaptador(`O modal aberto é do lote ${loteNaTela || '?'}, não do ${lote}. Lance não enviado.`, 'lance');
    }
    const texto = reaisParaCampo(valor);
    await campo.fill(texto);
    const ficou = lerReais(await campo.inputValue().catch(() => ''));
    if (ficou == null || Math.round(ficou * 100) !== Math.round(Number(valor) * 100)) {
      await campo.fill('').catch(() => {});
      throw new ErroAdaptador(`O campo de lance ficou com ${ficou ?? 'nada'} em vez de ${texto}: lance não enviado.`, 'lance');
    }
    await p.locator(l.enviar).first().click();
    const r = await Promise.race([
      p.waitForFunction((q) => document.querySelector(q)?.value === '', l.campo, { timeout: 15_000 }).then(() => 'ok'),
      p.waitForSelector(l.erro, { state: 'visible', timeout: 15_000 }).then(() => 'erro'),
      p.waitForSelector(l.aviso, { state: 'visible', timeout: 15_000 }).then(() => 'aviso'),
    ]).catch(() => 'tempo');
    if (r === 'ok') return;
    const seletor = r === 'erro' ? l.erro : l.aviso;
    const msg = r === 'tempo' ? '' : (await p.locator(seletor).first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    await this.fecharAvisos();
    if (r === 'tempo') throw new ErroAdaptador('A BLL não confirmou o lance a tempo. Confira a sala antes de tentar de novo.', 'lance');
    throw new ErroAdaptador(`A BLL não aceitou o lance: ${msg || 'sem detalhe'}`, 'lance');
  }

  /** A lista de lotes da BLL muda por SignalR: o robô relê a tela a cada intervalo (e recarrega se travar). */
  watchBids(callback) {
    const novidade = criarDiferenciador(callback);
    let parado = false;
    let falhas = 0;
    let timer = null;
    const ciclo = async () => {
      if (parado) return;
      try {
        const sala = await this.lerSala();
        if (sala.recarregou) callback({ tipo: 'aviso', texto: 'A BLL parou de atualizar a sala; o robô recarregou a página (F5).' });
        if (!sala.lotes.length) throw new Error('nenhum lote na tela');
        falhas = 0;
        novidade(sala);
      } catch (e) {
        falhas += 1;
        if (falhas >= 3) { callback({ tipo: 'queda', motivo: `A leitura da sala da BLL falhou ${falhas} vezes: ${e.message}` }); return; }
        callback({ tipo: 'erro', texto: e.message });
      }
      if (!parado) timer = setTimeout(ciclo, this.intervaloSegurancaMs);
    };
    timer = setTimeout(ciclo, 0);
    return () => { parado = true; clearTimeout(timer); };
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

  /**
   * Abre uma página da BLL de forma tolerante: espera o ELEMENTO (não o "load", que a BLL às
   * vezes nunca dispara), com 60 s, e tenta de novo até 2 vezes SÓ em falha de rede/carga.
   * Só é usado ANTES de qualquer clique em Salvar (nada é reenviado depois do Salvar).
   */
  async irPara(url, seletor, { tentativas = 3, intervaloMs = 5_000 } = {}) {
    const p = this.pagina;
    let ultimo;
    for (let t = 1; t <= tentativas; t += 1) {
      try {
        await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
        if (seletor) await p.locator(seletor).first().waitFor({ state: 'attached', timeout: 60_000 });
        return;
      } catch (e) {
        ultimo = e;
        const rede = /timeout|net::|ERR_|navigation|Target closed|ECONN|socket/i.test(String(e?.message));
        if (!rede || t === tentativas) break;
        this.log?.aviso?.(`BLL: ${this.etapa || 'página'} não carregou (tentativa ${t}/${tentativas}). Tentando de novo.`);
        await new Promise((r) => { setTimeout(r, intervaloMs); });
      }
    }
    throw new ErroAdaptador(`A BLL não respondeu na etapa "${this.etapa || 'abrir página'}" (${tentativas} tentativas).`, 'portal_lento', String(ultimo?.message || ultimo));
  }

  /** Foto da tela (JPEG em base64, pequena) para guardar junto do erro. */
  async capturar() {
    try { return (await this.pagina.screenshot({ type: 'jpeg', quality: 45, fullPage: false })).toString('base64'); } catch { return null; }
  }

  /** Erro com a etapa em que parou, o detalhe técnico e a foto da tela do servidor. */
  async falhaNaEtapa(e) {
    const erro = e instanceof ErroAdaptador ? e : new ErroAdaptador(String(e?.message || e), 'proposta', String(e?.stack || e));
    erro.etapa = erro.etapa || this.etapa || null;
    erro.captura = erro.captura || await this.capturar();
    return erro;
  }

  /** Abre a proposta do processo e lê o que já está gravado nos lotes (sem mudar nada). */
  async abrirProposta(linkProcesso) {
    const sp = this.sel.proposta;
    let url;
    this.etapa = 'abrir processo';
    try { url = sp.url(linkProcesso); } catch (e) { throw new ErroAdaptador(e.message, 'proposta'); }
    await this.irPara(url, sp.linhaItem).catch(() => {
      throw new ErroAdaptador('A tela de proposta da BLL não abriu (o processo pode não estar recebendo propostas, ou o link está errado).', 'proposta');
    });
    await this.fecharAvisos();
    this.cabecalhoProposta = (await this.pagina.locator('body').innerText().catch(() => '')).match(/PROMOTOR:[^\n]*/)?.[0] || null;
    return this.pagina.evaluate((s) => ({
      me: document.querySelector(s.me)?.checked ? true : document.querySelector(s.naoMe)?.checked ? false : null,
      linhas: [...document.querySelectorAll(s.linhaItem)].map((tr) => ({
        id: tr.id, lote: tr.innerText.trim().split(/\s+/)[0] || '',
        valor: tr.querySelector(s.valor)?.value || '', marca: tr.querySelector(s.marca)?.value || '', modelo: tr.querySelector(s.modelo)?.value || '',
      })),
    }), { linhaItem: sp.linhaItem, valor: sp.valor, marca: sp.marca, modelo: sp.modelo, me: sp.me, naoMe: sp.naoMe });
  }

  /**
   * PRÉ-CHECAGEM (nada é enviado): a BLL responde? o login do cofre entra? o processo abre?
   * os lotes existem? já há proposta da empresa nesses lotes? Devolve o que encontrou.
   */
  async conferirAntesDeEnviar({ itens, linkProcesso }) {
    const atual = await this.abrirProposta(linkProcesso);
    this.etapa = 'localizar lote';
    const porLote = new Map(atual.linhas.map((l) => [l.lote, l]));
    const lotes = (itens || []).map((i) => {
      const l = porLote.get(String(i.lote ?? i.numero));
      const existente = l && l.valor && !/^0+(,0+)?$/.test(l.valor) ? { valor: lerReais(l.valor), marca: l.marca, modelo: l.modelo } : null;
      return { lote: String(i.lote ?? i.numero), existe: !!l, existente };
    });
    return { processo: this.cabecalhoProposta, meGravado: atual.me, lotes, faltando: lotes.filter((l) => !l.existe).map((l) => l.lote) };
  }

  /**
   * CADASTRO DE PROPOSTA (conferido em 03/12/2026, Santos 15194/2026). Abre a proposta do
   * processo pelo link, declara o enquadramento (ME/EPP ou não, informado pela pessoa), preenche
   * valor/marca/modelo dos itens pedidos (pelo nº do LOTE), esvazia os demais e salva.
   * Salvar = declarar habilitação e conformidade com o edital: só chega aqui com a confirmação
   * explícita feita no LicitaHub (número da proposta digitado). Nunca salva com campo divergente.
   * dados = { itens: [{ numero, valorTexto, marca, modelo }], linkProcesso, me: boolean }
   */
  async cadastrarProposta({ itens, linkProcesso, me }) {
    const sp = this.sel.proposta;
    if (!sp?.validado) throw new ErroAdaptador('O cadastro de proposta da BLL não está validado.', 'seletores_pendentes');
    if (typeof me !== 'boolean') throw new ErroAdaptador('Informe se a empresa é ME/EPP (declaração do edital).', 'proposta');
    if (!itens?.length) throw new ErroAdaptador('A proposta não tem itens.', 'proposta');
    const p = this.pagina;
    let salvou = false;
    try {
      const atual = await this.abrirProposta(linkProcesso);
      this.etapa = 'localizar lote';
      const porLote = new Map(atual.linhas.map((l) => [l.lote, l.id]));
      const loteDe = (i) => String(i.lote ?? i.numero);
      const faltando = itens.filter((i) => !porLote.has(loteDe(i)));
      if (faltando.length) throw new ErroAdaptador(`Lote(s) ${faltando.map(loteDe).join(', ')} não existem neste processo da BLL. Nada foi salvo.`, 'proposta');
      this.etapa = 'preencher';
      await p.locator(me ? sp.me : sp.naoMe).check();
      const pedidos = new Set(itens.map((i) => porLote.get(loteDe(i))));
      // Linhas não pedidas: esvazia (o "remover" da própria BLL faz só isso).
      await p.evaluate((ids) => { for (const id of ids) document.querySelectorAll(`#${id} .savedControl`).forEach((e) => { e.value = ''; }); }, atual.linhas.map((l) => l.id).filter((id) => !pedidos.has(id)));
      const digitar = async (loc, texto) => { await loc.click(); await loc.press('Control+A'); await loc.press('Backspace'); if (texto) await loc.pressSequentially(texto, { delay: 25 }); await loc.blur(); };
      for (const it of itens) {
        const linha = p.locator(`#${porLote.get(loteDe(it))}`);
        const t = String(it.valorTexto);
        const valor = t.includes(',') ? t.padEnd(t.indexOf(',') + 5, '0') : `${t},0000`;
        await digitar(linha.locator(sp.valor), valor);
        await digitar(linha.locator(sp.marca), it.marca || '');
        await digitar(linha.locator(sp.modelo), it.modelo || '');
        const ficou = { valor: lerReais(await linha.locator(sp.valor).inputValue()), marca: await linha.locator(sp.marca).inputValue(), modelo: await linha.locator(sp.modelo).inputValue() };
        if (Math.round((ficou.valor ?? -1) * 10000) !== Math.round(lerReais(valor) * 10000) || ficou.marca !== (it.marca || '') || ficou.modelo !== (it.modelo || '')) {
          throw new ErroAdaptador(`Lote ${loteDe(it)}: o campo ficou diferente do pedido (${JSON.stringify(ficou)}). Nada foi salvo.`, 'proposta');
        }
      }
      // A partir daqui NADA é repetido automaticamente (risco de duplicar).
      this.etapa = 'salvar';
      await p.locator(sp.salvar).click();
      salvou = true;
      this.etapa = 'confirmar';
      // A BLL responde com a confirmação (Não/Sim) ou com outra janela (erro/aviso): lê qual veio.
      const resposta = await p.waitForFunction(() => {
        const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
        const caixas = [...document.querySelectorAll('.modal, .bootbox, .swal2-popup, [role=dialog], .jconfirm-box')].filter(vis);
        for (const c of caixas) {
          const sim = [...c.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Sim' && vis(b));
          if (sim) return { tipo: 'confirmar' };
          const txt = c.innerText.replace(/\s+/g, ' ').trim();
          if (txt) return { tipo: /salva/i.test(txt) ? 'salva' : 'mensagem', texto: txt.slice(0, 300) };
        }
        return null;
      }, null, { timeout: 20_000, polling: 300 }).then((h) => h.jsonValue()).catch(() => null);
      if (!resposta) throw new ErroAdaptador('A BLL não respondeu ao Salvar em 20 s. Confira a proposta no portal antes de tentar de novo (o robô não repete o envio).', 'proposta');
      if (resposta.tipo === 'mensagem') throw new ErroAdaptador(`A BLL respondeu ao Salvar: "${resposta.texto}". Confira a proposta no portal antes de tentar de novo.`, 'proposta');
      if (resposta.tipo === 'confirmar') {
        await p.locator(sp.confirmar).filter({ visible: true }).first().click();
        await p.locator(sp.sucesso).first().waitFor({ state: 'visible', timeout: 30_000 }).catch(() => {
          throw new ErroAdaptador('A BLL não confirmou "Proposta Salva". Confira a proposta no portal antes de tentar de novo (o robô não repete o envio).', 'proposta');
        });
      }
      return { gravados: itens.length, cabecalho: this.cabecalhoProposta, anterior: atual.linhas.filter((l) => pedidos.has(l.id) && l.valor && !/^0+(,0+)?$/.test(l.valor)).map((l) => ({ lote: l.lote, valor: lerReais(l.valor), marca: l.marca, modelo: l.modelo })) };
    } catch (e) {
      const erro = await this.falhaNaEtapa(e);
      erro.depoisDoSalvar = salvou;
      throw erro;
    }
  }

  /** Relê a proposta salva (recarregando a página): [{ numero, valor, marca, modelo }] + me. */
  async lerPropostaCadastrada() {
    const sp = this.sel.proposta;
    const p = this.pagina;
    await p.reload();
    await p.locator(sp.linhaItem).first().waitFor({ state: 'attached', timeout: 30_000 });
    const r = await p.evaluate((s) => ({
      me: !!document.querySelector(s.me)?.checked,
      itens: [...document.querySelectorAll(s.linhaItem)].map((tr) => ({
        numero: tr.innerText.trim().split(/\s+/)[0],
        valor: tr.querySelector(s.valor)?.value || '', marca: tr.querySelector(s.marca)?.value || '', modelo: tr.querySelector(s.modelo)?.value || '',
      })).filter((i) => i.valor && !/^0+(,0+)?$/.test(i.valor)),
    }), { linhaItem: sp.linhaItem, valor: sp.valor, marca: sp.marca, modelo: sp.modelo, me: sp.me });
    this.meGravado = r.me;
    return r.itens.map((i) => ({ ...i, valor: lerReais(i.valor) }));
  }

  /** Verificação humana na tela: o robô PARA (nunca tenta contornar). */
  async pararSeCaptcha() {
    const visivel = await this.pagina.locator(SELETOR_CAPTCHA).filter({ visible: true }).count().catch(() => 0);
    if (visivel) throw new ErroAdaptador('A BLL pediu uma verificação humana (captcha). O robô não contorna essa proteção.', 'captcha');
  }
}
