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
import { DOCUMENTOS_POR_PORTAL, situacaoDocumentos, exigidosDoEditalNaPagina, AnexadorUltimosDocumentosBll, TEXTO_SITUACAO } from './bll-documentos.js';
import { cnpjNaPagina } from '../fases.js';
import { bllServidor, MSG_BLL_SERVIDOR } from '../bll-flags.js';
import { lerDadosLote, intervaloEfetivo, faseBll, ConfirmaEncerramento, pareceLogout, MSG_LOGOUT, FilaAcoes, precisaF5DeFase } from '../bll-sala.js';
import { lerMoedaBll, formatarMoedaBll, reaisParaUnidades, eMascarado, quemE, decidirCobertura, provarAceite, RegistroComandos } from '../bll-lance.js';

/** Lote "01" e "1" são o mesmo lote. */
export const mesmoLote = (a, b) => { const n = (x) => String(x ?? '').trim().replace(/^0+(?=\d)/, ''); return n(a) !== '' && n(a) === n(b); };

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
    if (i < 0) throw new ErroAdaptador('O teclado virtual da BLL não mostrou um dos dígitos da senha. A tela de login pode ter mudado.', 'seletor_quebrado'); // nunca o dígito: é parte da senha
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
export function lerLotesBll(linhas, fases = SELETORES.bll.sala.fases, casas = 2) {
  return (linhas || []).map((l) => {
    const unidades = lerMoedaBll(l.melhorLanceTexto, casas);
    const melhor = unidades == null ? null : unidades / 10 ** casas;
    const colocado = String(l.primeiroColocado || '').trim();
    return {
      lote: String(l.lote || '').trim(),
      descricao: String(l.descricao || '').trim(),
      inicio: String(l.inicio || '').trim() || null,
      faseTexto: String(l.faseTexto || '').trim(),
      fase: lerFase(l.faseTexto, fases),
      melhorLance: melhor && melhor > 0 ? melhor : null,
      melhorUnidades: unidades,
      primeiroColocado: colocado && !/sem vencedor/i.test(colocado) ? colocado : null,
    };
  }).filter((l) => l.lote);
}

/** Foto da sala no formato do adaptador (lerSala) para o lote pedido (ou o primeiro). */
export function salaDoLote(lotes, lote, ctx = {}) {
  // Lote pedido e fora da lista: NÃO cai em outro lote (antes lia o lote 1/3 no lugar do 2).
  const alvo = lote != null ? (lotes.find((l) => mesmoLote(l.lote, lote)) || null) : (lotes[0] || null);
  const lances = [];
  if (alvo?.melhorLance != null) {
    const l = { valor: alvo.melhorLance, unidades: alvo.melhorUnidades, autor: alvo.primeiroColocado || '', porte: 'demais', hora: null };
    const quem = quemE(l, ctx);
    lances.push({ ...l, autor: quem === 'nosso' ? 'nos' : (l.autor || 'Concorrente'), ...(quem === 'nosso' ? { autorOriginal: l.autor } : {}), nosso: quem === 'nosso', quem });
  }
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
export function lerRankingBll(linhas, razaoSocial, ctx = {}, casas = 2) {
  return (linhas || []).map((l) => {
    const unidades = lerMoedaBll(l.valorTexto, casas);
    const lance = { valor: unidades == null ? null : unidades / 10 ** casas, unidades, autor: String(l.autor || '').trim(), porte: l.me ? 'me' : 'demais', hora: l.hora ?? null,
      ...(typeof l.marcadoNosso === 'boolean' ? { marcadoNosso: l.marcadoNosso } : {}) };
    const quem = quemE(lance, { razao: razaoSocial, ...ctx });
    return { ...lance, quem, nosso: quem === 'nosso' };
  }).filter((l) => l.valor != null && l.autor).map((l) => (l.nosso ? { ...l, autorOriginal: l.autor, autor: 'nos' } : l));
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

/**
 * Roda DENTRO da página: documentos pedidos na proposta (tabela real #tableDocumentsAttached).
 * Colunas reais: Documento | Nome do arquivo | Upload em | Expira em | Obrigatório.
 * "Obrigatório" com texto que não seja claramente "não" conta como obrigatório (na dúvida, para).
 */
export function documentosNaPagina(s) {
  return [...document.querySelectorAll(s.linha)].filter((tr) => tr.id).map((tr) => {
    const tds = [...tr.querySelectorAll('td')].map((td) => (td.innerText || td.textContent || '').replace(/\s+/g, ' ').trim());
    const campo = tr.querySelector(s.arquivo);
    const arquivo = campo ? String(campo.value || '').trim() : (tds[s.colunaArquivo] || '');
    const obrig = tds[s.colunaObrigatorio] ?? '';
    const marcado = tr.querySelectorAll('td')[s.colunaObrigatorio]?.querySelector('input[type="checkbox"]');
    const obrigatorio = marcado ? !!marcado.checked : !/^(n[aã]o|false|-)?$/i.test(obrig) || obrig === '';
    return { id: tr.id, nome: tds[0] || tr.id, arquivo, expira: s.colunaExpira != null ? (tds[s.colunaExpira] || '') : '', obrigatorio };
  });
}

/** Quanto o robô espera a BLL responder a cada passo do Salvar. */
export const SALVAR_MS = 90_000;
/** De quanto em quanto tempo o robô olha a resposta da BLL depois do Salvar. */
export const OLHAR_MS = 1_000;
/** Fases do LicitaHub em que a BLL aceita lance. */
export const FASES_DE_LANCE_BLL = ['aberta', 'prorrogacao', 'desempate'];

/**
 * Roda DENTRO da página, a cada 300 ms depois do Salvar. Devolve null (ainda nada) ou:
 *   { tipo: 'confirmar' }              janela "Ao salvar a proposta..." (div.overlay > .popup, Não/Sim)
 *   { tipo: 'salva' }                  #infoModal "Proposta Salva" ou a página /Base/ErrorView?model=Proposta Salva
 *   { tipo: 'mensagem', texto }        outra janela da BLL (erro/aviso)
 */
export function respostaDoSalvarNaPagina({ janela, ignorarConfirmacao }) {
  const vis = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const limpar = (t) => String(t || '').replace(/\s+/g, ' ').replace(/×/g, '').trim();
  // "Carregando", "Aguarde", "Processando": a BLL ainda está trabalhando. NÃO é resposta.
  const ocupado = (t) => /^(carregando|aguarde|processando|salvando|enviando)\b[\s.…]*$/i.test(t) || (t.length < 40 && /carregando|aguarde|processando/i.test(t));
  if (/ErrorView/i.test(location.href) && /Proposta(%20|\+|\s)Salva/i.test(decodeURIComponent(location.href))) return { tipo: 'salva' };
  if (!ignorarConfirmacao) {
    for (const c of document.querySelectorAll(janela || '.overlay .popup')) {
      if (vis(c) && [...c.querySelectorAll('button')].some((b) => limpar(b.innerText) === 'Sim' && vis(b))) return { tipo: 'confirmar' };
    }
  }
  const caixas = [...document.querySelectorAll('#infoModal, #errorModal, #warningModal, .modal.show, .bootbox, .swal2-popup, .overlay .popup')].filter(vis);
  let carregando = false;
  let mensagem = null;
  for (const c of caixas) {
    const txt = limpar(c.innerText);
    if (!txt) continue;
    if (/proposta salva/i.test(txt)) return { tipo: 'salva' };
    if (ocupado(txt)) { carregando = true; continue; }
    if (/ao salvar a proposta o licitante declara/i.test(txt)) continue; // a declaração que já foi respondida
    mensagem = mensagem || txt.slice(0, 300);
  }
  if (mensagem) return { tipo: 'mensagem', texto: mensagem };
  return carregando ? { tipo: 'carregando' } : null;
}

/** Texto da página da sala que indica que a disputa ainda não abriu. */
export const SALA_FECHADA = /aguardando disputa|nenhum (registro|lote)|n[aã]o h[aá] (lotes|registros)|sem lotes|ainda n[aã]o (foi )?(iniciad|aberta)/i;

/**
 * A sala está "ainda não aberta"? (nenhum lote na tela, ou todos AGUARDANDO DISPUTA, ou a data
 * da disputa ainda não chegou). Nesse caso o robô espera, sem contar falha nem reconectar.
 * @returns {{ fechada: boolean, texto: string|null, proximaMs: number }}
 */
export function salaAindaFechada({ lotes = [], textoPagina = '', disputaEm = null, agora = Date.now() }) {
  const quando = disputaEm ? new Date(disputaEm) : null;
  const valida = quando && !Number.isNaN(quando.getTime());
  const falta = valida ? quando.getTime() - agora : null;
  const todosAguardando = lotes.length > 0 && lotes.every((l) => l.fase == null && /aguardando|recep[cç][aã]o de propostas/i.test(l.faseTexto || ''));
  const semLotes = lotes.length === 0;
  const antesDaHora = falta != null && falta > 0;
  const fechada = todosAguardando || (semLotes && (antesDaHora || SALA_FECHADA.test(textoPagina)));
  if (!fechada) return { fechada: false, texto: null, proximaMs: 0 };
  const dataTxt = valida ? quando.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '') : null;
  const texto = `Sala ainda não aberta${dataTxt ? `: disputa em ${dataTxt}` : ''}. O robô confere de tempos em tempos.`;
  // Checagem espaçada: 10 min longe da hora; 1 min na última meia hora; 15 s depois da hora.
  const proximaMs = falta == null ? 60_000 : falta > 30 * 60_000 ? 10 * 60_000 : falta > 0 ? 60_000 : 15_000;
  return { fechada: true, texto, proximaMs };
}

export class BllAdapter extends AdaptadorPorSeletores {
  constructor(deps) {
    super({ ...deps, portal: 'bll', seletores: deps.seletores || SELETORES.bll });
    this.razaoSocial = deps.razaoSocial || null; // reconhece a NOSSA linha no ranking (a BLL mostra o nome)
    this.cnpjEsperado = deps.cnpjEsperado || null; // CNPJ do Cadastro de Fornecedor (escolha do perfil de operador)
    this.perfil = null; // 'operador' | 'representante' (definido no login)
    this.env = deps.env || process.env; // ROBO_BLL_SERVIDOR
    this.casas = deps.casas || 2; // casas decimais da sala (2 ou 4, pelo edital)
    this.comandos = new RegistroComandos(); // idempotência: sessão+lote+valor+nonce
    this.sessaoId = deps.sessaoId || 'bll';
    this.ultimoEnviado = null;
    this.fotosAntes = new Map(); // foto do ranking ANTES de cada comando (prova do aceite)
    this.intervaloEdital = deps.intervaloEdital ?? null; // Etapa B: sala -> edital -> digitado
    this.intervaloDigitado = deps.intervaloDigitado ?? null;
    this.confEnc = new ConfirmaEncerramento();
    this.fila = new FilaAcoes(); // uma ação de página por vez nesta aba
    this.lancando = false;
  }

  /** Trava (ROBO_BLL_SERVIDOR): o navegador do SERVIDOR nunca abre nem loga na BLL com a flag em 0. */
  travaServidor() {
    if (!bllServidor(this.env)) throw new ErroAdaptador(MSG_BLL_SERVIDOR, 'bll_servidor_desligado');
  }

  async abrir(...a) { this.travaServidor(); return super.abrir(...a); }

  ctxNosso() { return { razao: this.razaoSocial, cnpj: this.cnpjEsperado, ultimoEnviado: this.ultimoEnviado, apelido: this.apelido || null }; }

  async login() {
    this.travaServidor();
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
    if (r === 'captcha') {
      await this.pararSeCaptcha(); // sem pessoa: para; com pessoa: espera ela resolver
      r = await this.esperarLogin(saiuDoLogin, { perfil: true });
      if (r === 'perfil') { await this.escolherPerfil(); r = await this.esperarLogin(saiuDoLogin, { perfil: false }); }
    }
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
    this.linhaPerfil = linhas[indice] || ''; // costuma trazer o CNPJ do operador escolhido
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
  async joinAuctionRoom({ pregao, lote, disputaEm = null }) {
    this.disputaEm = disputaEm || this.disputaEm || null;
    if (this.perfil === 'representante') {
      throw new ErroAdaptador('Na BLL, a conta entrou como REPRESENTANTE LEGAL: para acompanhar e disputar, o perfil OPERADOR DE PARTICIPANTE do CNPJ precisa estar ativo (painel da BLL > Perfis / Gerenciar operadores).', 'conta_sem_operador');
    }
    this.exigirSala();
    const p = this.pagina;
    if (!p) throw new ErroAdaptador('O navegador do robô não está aberto.', 'sem_navegador');
    await this.fecharAvisos();
    const alvo = normalizarProcesso(pregao);
    this.etapa = 'abrir sala';
    await this.irPara(`${this.sel.urlBase}/Proposal/ProposalSearch`);
    await p.locator('table tbody tr').first().waitFor({ state: 'attached', timeout: 60_000 }).catch(() => {});
    const linhas = await p.$$eval('table tbody tr', (trs) => trs.map((tr) => ({
      texto: tr.innerText.replace(/\s+/g, ' '), href: tr.querySelector('a[href*="BatchList"]')?.getAttribute('href') || null,
    }))).catch(() => []);
    const achada = linhas.find((l) => l.href && (l.texto.match(/\d+\s*\/\s*\d{4}/g) || []).some((n) => normalizarProcesso(n) === alvo));
    if (!achada) throw new ErroAdaptador(`Não achei o processo ${pregao} nas propostas da empresa na BLL (a sala só aparece para quem tem proposta).`, 'sala');
    // CNPJ da conta: a lista de propostas é SÓ da empresa logada; a linha do processo traz o CNPJ?
    if (this.cnpjEsperado && achada.texto.replace(/\D/g, '').includes(String(this.cnpjEsperado).replace(/\D/g, ''))) this.cnpjConfirmado = true;
    await this.irPara(new URL(achada.href, this.sel.urlBase).toString(), this.sel.sala.pronta).catch(() => {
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

  /**
   * A conta logada é da empresa esperada? Ordem: linha do perfil escolhido (modal da BLL),
   * lista de propostas da empresa (joinAuctionRoom) e, por fim, a página atual.
   */
  async conferirConta(cnpj) {
    if (!cnpj) return 'ausente';
    if (this.linhaPerfil) {
      const r = cnpjNaPagina(this.linhaPerfil, cnpj);
      if (r !== 'ausente') return r;
    }
    if (this.cnpjConfirmado) return 'ok';
    return super.conferirConta(cnpj);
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
    // F10: nunca F5 no meio de um lance (o comando ficaria sem prova).
    if (this.lancando) { this.log?.aviso?.('BLL: a sala pediu F5, mas há um lance em andamento: recarrego depois.'); return false; }
    this.log?.info?.('BLL: a sala parou de atualizar (aviso de F5). Recarregando a página.');
    await p.reload();
    await p.waitForSelector(this.sel.sala.pronta).catch(() => {});
    await this.fecharAvisos();
    this.recarregamentos = (this.recarregamentos || 0) + 1;
    return true;
  }

  async lerSala() {
    const p = this.pagina;
    const recarregou = await this.recarregarSeTravou();
    let linhas = await this.pagina.evaluate(lerLotesNaPagina, this.sel.sala);
    // As abas da sala (DISPUTA, PRORROGAÇÃO...) filtram os lotes: sem o lote na lista, volta para TODOS.
    if (this.loteAlvo != null && !linhas.some((l) => mesmoLote(l.lote, this.loteAlvo))) {
      const todos = this.pagina.locator('a, button, li').filter({ hasText: /^\s*TODOS\s*$/i }).first();
      if (await todos.count().catch(() => 0)) {
        await todos.click().catch(() => {});
        await this.pagina.waitForTimeout(1500);
        linhas = await this.pagina.evaluate(lerLotesNaPagina, this.sel.sala);
      }
    }
    // Etapa B: sala sem lotes e com tela de login = sessão caiu (nunca reloga sozinho).
    if (!linhas.length) {
      const url = (() => { try { return p.url?.() || ''; } catch { return ''; } })();
      const textoPagina = await p.evaluate?.(() => document.body?.innerText || '').catch?.(() => '') ?? '';
      if (pareceLogout({ url, textoPagina: typeof textoPagina === 'string' ? textoPagina : '' })) throw new ErroAdaptador(MSG_LOGOUT, 'sessao_caiu');
    }
    const sala = salaDoLote(lerLotesBll(linhas, this.sel.sala.fases, this.casas), this.loteAlvo, this.ctxNosso());
    sala.faseBll = faseBll(sala.faseTexto);
    // "encerrada" só depois de 2 leituras seguidas; uma leitura solta mantém a fase anterior.
    if (sala.fase === 'encerrada' && !this.confEnc.ler('encerrada')) sala.fase = this.faseAnterior ?? null;
    else if (sala.fase !== 'encerrada') this.confEnc.ler(sala.fase);
    this.faseAnterior = sala.fase;
    // Com o modal do lote aberto, o ranking completo substitui o "melhor lance" da lista.
    const ranking = lerRankingBll(await this.pagina.evaluate(lerRankingNaPagina, this.sel.sala).catch(() => []), this.razaoSocial, this.ctxNosso(), this.casas);
    return { ...sala, ...(ranking.length ? { lances: ranking } : {}), recarregou };
  }

  /**
   * Lance na BLL (modal do lote mapeado em 02/12/2026). Bloqueado enquanto validado: false.
   * Passos: abre o modal do lote certo (se fechado), confere "LOTE: n", digita no #Value,
   * confere o que ficou, clica "Efetuar" e espera: campo vazio (aceito), #errorModal
   * (recusado) ou #infoModal (aviso). Nunca usa "Cancelar seu último Lance".
   */
  async placeBid(valor, opcoes, extra = {}) {
    this.lancando = true;
    try { return await this.fila.naVez(() => this.placeBidAgora(valor, opcoes, extra)); } finally { this.lancando = false; }
  }

  async placeBidAgora(valor, _opcoes, { manual = false, nonce = null } = {}) {
    if (!this.sel.validado) throw new ErroAdaptador('Lance bloqueado na BLL: falta confirmar o primeiro lance real (seletores.js -> bll.validado).', 'seletores_pendentes');
    const s = this.sel.sala;
    const l = this.sel.lance;
    const p = this.pagina;
    const lote = this.loteAlvo ?? '1';
    const casas = this.casas;
    const unidades = reaisParaUnidades(valor, casas);
    const ref = { sessao: this.sessaoId, item: String(lote).replace(/^0+(?=\d)/, '') };
    const erroR = (msg, codigo) => Object.assign(new ErroAdaptador(msg, codigo), { recuperavel: true });
    const moeda = (u) => `R$ ${formatarMoedaBll(u, casas)}`;
    // F01: o último lance ficou DESCONHECIDO? Relê a sala e decide ANTES de qualquer envio novo.
    let pode = this.comandos.podeEnviar({ ...ref, manual });
    if (pode.codigo === 'reler_antes') {
      const ult = this.comandos.ultimo(ref);
      const agora = await this.lerSala().catch(() => null);
      if (!agora) throw erroR('❓ O último lance está DESCONHECIDO e a sala não foi lida agora. Nenhum lance novo até reler.', 'lance_desconhecido');
      const prova = provarAceite({ antes: this.fotosAntes.get(ult.chave) || [], depois: agora.lances, unidades: ult.unidades, enviadoEm: ult.enviadoEm, ctx: this.ctxNosso() });
      this.comandos.resolverComLeitura({ ...ref, achou: prova.estado === 'aceito' });
      if (prova.estado === 'aceito') throw erroR(`✅ O lance anterior de ${moeda(ult.unidades)} ESTÁ na sala (confirmado na releitura). Não reenviei.`, 'ja_aceito');
      pode = this.comandos.podeEnviar({ ...ref, manual });
    }
    if (!pode.ok) throw erroR(pode.mensagem, pode.codigo);
    // ANTES do lance: a sala tem de estar lida AGORA, com o lote na tela e em fase de lances.
    const antes = await this.lerSala().catch((e) => { throw new ErroAdaptador(`Não consegui ler a sala antes do lance (${e.message}). Lance não enviado.`, 'lance'); });
    if (!antes.lote || !mesmoLote(antes.lote.lote, lote)) throw new ErroAdaptador(`O lote ${lote} não apareceu na lista da sala, nem na aba TODOS (lotes na tela: ${antes.lotes.map((x) => x.lote).join(", ") || "nenhum"}). Lance não enviado.`, 'lance');
    if (!FASES_DE_LANCE_BLL.includes(antes.fase)) throw new ErroAdaptador(`Fase lida no lote ${lote}: "${antes.faseTexto || 'desconhecida'}" (interpretada como ${antes.fase || 'sem fase de lances'}). A BLL só aceita lance em DISPUTA, PRORROGAÇÃO, DESEMPATE e REGIONALIDADE. Lance não enviado.`, 'lance');
    // F03/F04: o automático nunca cobre a nós mesmos e, na dúvida sobre de quem é o melhor, não lança.
    if (!manual) {
      const melhor = (antes.lances || []).filter((x) => x.unidades != null).sort((a, b) => a.unidades - b.unidades)[0] || null;
      if (melhor) {
        const d = decidirCobertura({ melhor, ctx: this.ctxNosso() });
        if (d.acao !== 'cobrir') throw erroR(d.motivo, d.acao === 'esperar' ? 'ja_somos_melhor' : 'nosso_desconhecido');
      }
    }
    const campo = p.locator(l.campo).first();
    if (!(await campo.isVisible().catch(() => false))) {
      await p.locator(`tr#row${antes.lote.lote} ${s.abrirLote}`).first().click();
      await campo.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {
        throw new ErroAdaptador('O campo de lance da BLL não apareceu (a fase de lances pode não estar aberta). Lance não enviado.', 'lance');
      });
    }
    const dados = await p.locator(s.dadosLote).first().innerText().catch(() => '');
    const loteNaTela = dados.match(/LOTE:\s*(\d+)/i)?.[1];
    if (!mesmoLote(loteNaTela, lote)) {
      throw new ErroAdaptador(`O modal aberto é do lote ${loteNaTela || '?'}, não do ${lote}. Lance não enviado.`, 'lance');
    }
    // Etapa B: intervalo mínimo (sala -> edital -> digitado). Sem ele, nenhum lance.
    const d = lerDadosLote(dados);
    this.tipoLance = d.tipoLance;
    const melhorU = Math.min(...(antes.lances || []).map((x) => x.unidades).filter((x) => x != null));
    const intv = intervaloEfetivo({ sala: d.intervalo, edital: this.intervaloEdital, digitado: this.intervaloDigitado, referencia: Number.isFinite(melhorU) ? melhorU / 10 ** casas : null, casas });
    if (!intv) throw erroR('⚠ Intervalo mínimo não lido na sala nem informado (edital/digitado): lance não enviado.', 'sem_intervalo');
    this.intervalo = intv;
    const intU = reaisParaUnidades(intv.valor, casas);
    const meuU = (antes.lances || []).filter((x) => x.nosso).map((x) => x.unidades).filter((x) => x != null).sort((a, b) => a - b)[0];
    if (meuU != null && unidades > meuU - intU) throw erroR(`Lance de ${moeda(unidades)} precisa ser pelo menos ${moeda(intU)} abaixo do seu último (${moeda(meuU)}; intervalo da ${intv.fonte}). Não enviado.`, 'intervalo');
    const texto = formatarMoedaBll(unidades, casas).replace(/\./g, '');
    await campo.fill(texto);
    const ficou = lerMoedaBll(await campo.inputValue().catch(() => ''), casas);
    if (ficou !== unidades) {
      await campo.fill('').catch(() => {});
      throw new ErroAdaptador(`O campo de lance ficou com ${ficou == null ? 'nada' : moeda(ficou)} em vez de ${moeda(unidades)}: lance não enviado.`, 'lance');
    }
    // Comando novo (nonce único): a partir daqui, o mesmo comando nunca é reenviado.
    const cmd = this.comandos.abrir({ ...ref, unidades, nonce: nonce || `${Date.now()}-${Math.random().toString(36).slice(2, 10)}` });
    this.fotosAntes.set(cmd.chave, antes.lances || []);
    const enviadoEm = Date.now();
    this.comandos.marcarEnviado(cmd.chave, enviadoEm);
    this.ultimoEnviado = { unidades, em: enviadoEm };
    await p.locator(l.enviar).first().click();
    const r = await Promise.race([
      p.waitForFunction((q) => document.querySelector(q)?.value === '', l.campo, { timeout: 15_000 }).then(() => 'ok'),
      p.waitForSelector(l.erro, { state: 'visible', timeout: 15_000 }).then(() => 'erro'),
      p.waitForSelector(l.aviso, { state: 'visible', timeout: 15_000 }).then(() => 'aviso'),
    ]).catch(() => 'tempo');
    if (r === 'erro') {
      const msg = (await p.locator(l.erro).first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
      await this.fecharAvisos();
      this.comandos.recusado(cmd.chave);
      throw new ErroAdaptador(`❌ A BLL não aceitou o lance: ${msg || 'sem detalhe'}`, 'lance');
    }
    const avisoTxt = r === 'aviso' ? (await p.locator(l.aviso).first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim() : '';
    if (r === 'aviso') await this.fecharAvisos();
    // F02: "aceito" só com PROVA: entrada nova, nosso valor exato, depois do envio.
    const depois = await this.lerSala().catch(() => null);
    const prova = provarAceite({ antes: antes.lances || [], depois: depois?.lances ?? null, unidades, enviadoEm, ctx: this.ctxNosso() });
    if (prova.estado === 'aceito') {
      this.comandos.aceito(cmd.chave);
      this.ultimoLanceConferido = true;
      const autorProva = prova.prova.autorOriginal ?? prova.prova.autor;
      if (eMascarado(autorProva)) this.apelido = autorProva; // "PARTICIPANTE N" = nós, daqui em diante
      return { status: 'aceito', conferido: true, unidades, enviadoEm };
    }
    this.comandos.desconhecido(cmd.chave);
    this.ultimoLanceConferido = false;
    const porque = r === 'tempo' ? 'a BLL não respondeu em 15 s (pode ser captcha ou lentidão)' : r === 'aviso' ? `a BLL mostrou um aviso: ${avisoTxt || 'sem texto'}` : prova.motivo;
    throw erroR(`❓ DESCONHECIDO: lance de ${moeda(unidades)} no lote ${lote} sem prova na sala (${porque}). NÃO reenvio: vou reler a sala antes de qualquer lance.`, 'lance_desconhecido');
  }

  /** A lista de lotes da BLL muda por SignalR: o robô relê a tela a cada intervalo (e recarrega se travar). */
  watchBids(callback) {
    const novidade = criarDiferenciador(callback);
    let parado = false;
    let falhas = 0;
    let timer = null;
    let avisoFechada = null;
    let caiu = false;
    let ultimoBatimento = 0;
    let faseDesconhecidaAvisada = null;
    let ultimoF5Fase = 0;
    let avisouF5Fase = false;
    const agora = () => (typeof this.agora === 'function' ? this.agora() : Date.now());
    // A BLL não troca a fase de uma linha já na tela: sem fase conhecida, recarrega (só F5).
    const f5DeFase = async (sala) => {
      if (this.lancando || !precisaF5DeFase({ fase: sala?.fase ?? null, disputaEm: this.disputaEm, agora: agora(), ultimoF5: ultimoF5Fase })) return false;
      ultimoF5Fase = agora();
      await this.pagina.reload();
      await this.pagina.waitForSelector(this.sel.sala.pronta).catch(() => {});
      await this.fecharAvisos().catch(() => {});
      this.recarregamentosFase = (this.recarregamentosFase || 0) + 1;
      if (!avisouF5Fase) { avisouF5Fase = true; callback({ tipo: 'aviso', texto: 'A tela da BLL não atualiza a fase sozinha: o robô recarrega a sala (F5) até a disputa aparecer.' }); }
      return true;
    };
    const ciclo = async () => {
      if (parado) return;
      let espera = this.intervaloSegurancaMs;
      try {
        const sala = await this.lerSala();
        if (sala.recarregou) callback({ tipo: 'aviso', texto: 'A BLL parou de atualizar a sala; o robô recarregou a página (F5).' });
        const textoPagina = sala.lotes.length ? '' : await this.pagina.locator('body').innerText().catch(() => '');
        const fechada = salaAindaFechada({ lotes: sala.lotes, textoPagina, disputaEm: this.disputaEm, agora: agora() });
        if (fechada.fechada) {
          // Antes da disputa não é falha: avisa UMA vez e confere de novo com calma.
          falhas = 0;
          if (fechada.texto !== avisoFechada) { avisoFechada = fechada.texto; callback({ tipo: 'aguardando', texto: fechada.texto }); }
          espera = Math.max(espera, fechada.proximaMs);
          if (await f5DeFase(sala)) espera = Math.min(this.intervaloSegurancaMs, 1000);
        } else {
          if (!sala.lotes.length) throw new Error('nenhum lote na tela');
          if (avisoFechada) { avisoFechada = null; callback({ tipo: 'aviso', texto: 'A sala da BLL abriu: o robô passou a ler os lances.' }); }
          falhas = 0;
          if (caiu) { caiu = false; callback({ tipo: 'aviso', texto: '✔ Sessão BLL de volta: o robô voltou a ler a sala.' }); }
          // Etapa B: fase com texto que o mapa não conhece -> avisa, não derruba.
          if (sala.fase == null && sala.faseTexto && faseDesconhecidaAvisada !== sala.faseTexto) {
            faseDesconhecidaAvisada = sala.faseTexto;
            callback({ tipo: 'aviso', texto: `⚠ Fase desconhecida na BLL: "${sala.faseTexto}". Nenhum lance automático até a fase ser lida.` });
          }
          novidade(sala);
          if (await f5DeFase(sala)) espera = Math.min(espera, 1000);
          // Batimento (vigia): no máximo a cada 5 s, prova que a leitura está viva.
          const agora = Date.now();
          if (agora - ultimoBatimento >= 5000) { ultimoBatimento = agora; callback({ tipo: 'batimento', em: agora }); }
        }
      } catch (e) {
        if (e?.codigo === 'sessao_caiu') {
          // 🔑 Nunca reloga sozinho: avisa uma vez e confere de novo com calma (a pessoa entra no Chrome).
          if (!caiu) { caiu = true; callback({ tipo: 'aviso', texto: MSG_LOGOUT }); }
          if (!parado) timer = setTimeout(ciclo, Math.max(espera, 10_000));
          return;
        }
        falhas += 1;
        if (falhas >= 3) { callback({ tipo: 'queda', motivo: `A leitura da sala da BLL falhou ${falhas} vezes: ${e.message}` }); return; }
        callback({ tipo: 'erro', texto: e.message });
      }
      if (!parado) timer = setTimeout(ciclo, espera);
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
    await this.irPara(`${this.sel.urlBase}/Proposal/ProposalSearch`);
    await p.locator('table tbody tr').first().waitFor({ state: 'attached', timeout: 60_000 }).catch(() => {});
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
    this.urlProposta = url;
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
      // ORDEM (configuração por portal; na BLL é provado que sem os obrigatórios ela recusa o Salvar):
      // 1) o que o EDITAL exige  2) abrir a proposta  3) conferir/anexar documentos  4) só então itens.
      const antes = DOCUMENTOS_POR_PORTAL.bll?.documentosAntesDaProposta === true;
      if (!antes) throw new ErroAdaptador('Ordem dos documentos da BLL não configurada. Nada foi preenchido nem salvo.', 'documentos_ilegiveis');
      const exigidos = antes ? await this.lerExigidosDoEdital(linkProcesso) : null;
      const atual = await this.abrirProposta(linkProcesso);
      this.etapa = 'localizar lote';
      const porLote = new Map(atual.linhas.map((l) => [l.lote, l.id]));
      const loteDe = (i) => String(i.lote ?? i.numero);
      const faltando = itens.filter((i) => !porLote.has(loteDe(i)));
      if (faltando.length) throw new ErroAdaptador(`Lote(s) ${faltando.map(loteDe).join(', ')} não existem neste processo da BLL. Nada foi salvo.`, 'proposta');
      // Documentos ANTES de qualquer item (mesmo com os campos liberados).
      const documentos = antes ? await this.prepararDocumentos(exigidos) : null;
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
      await this.pararSeCaptcha();
      // A partir daqui NADA é repetido automaticamente (risco de duplicar).
      this.etapa = 'salvar';
      await p.locator(sp.salvar).click();
      salvou = true;
      // 1ª resposta: a janela "Ao salvar a proposta o licitante declara..." (Não/Sim). A pessoa já
      // fez essa declaração no LicitaHub (número da proposta digitado + aviso), então o robô clica "Sim".
      this.etapa = 'responder declaração';
      let resposta = await this.esperarRespostaDoSalvar();
      if (resposta.tipo === 'confirmar') {
        await p.locator(sp.confirmar).first().click();
        this.etapa = 'aguardando a BLL';
        resposta = await this.esperarRespostaDoSalvar({ ignorarConfirmacao: true });
      }
      if (resposta.tipo === 'mensagem') throw new ErroAdaptador(`A BLL respondeu ao Salvar: "${resposta.texto}". NÃO reenvie: confira a proposta no portal.`, 'proposta');
      if (resposta.tipo === 'confirmar') throw new ErroAdaptador('A janela de declaração da BLL continuou aberta depois do "Sim". NÃO reenvie: confira a proposta no portal.', 'proposta');
      // 'salva' = a BLL disse "Proposta Salva"; senão ('sumiu' / 'sem_resposta') quem decide é a RELEITURA.
      const confirmacao = resposta.tipo === 'salva' ? 'bll' : 'releitura';
      this.log?.info?.(`BLL: resposta ao Salvar = ${resposta.tipo}${resposta.carregando ? ' (ainda carregando)' : ''}.`);
      return { confirmacao, resposta: resposta.tipo, documentos, salvaEm: new Date().toISOString(), gravados: itens.length, cabecalho: this.cabecalhoProposta, anterior: atual.linhas.filter((l) => pedidos.has(l.id) && l.valor && !/^0+(,0+)?$/.test(l.valor)).map((l) => ({ lote: l.lote, valor: lerReais(l.valor), marca: l.marca, modelo: l.modelo })) };
    } catch (e) {
      const erro = await this.falhaNaEtapa(e);
      erro.depoisDoSalvar = salvou;
      throw erro;
    }
  }

  /**
   * Espera a BLL responder ao Salvar, olhando a página a cada 1 s por até 90 s.
   * "Carregando" = continua esperando. Devolve:
   *   { tipo: 'confirmar' | 'salva' | 'mensagem', texto? }  resposta da BLL
   *   { tipo: 'sumiu' }       o "Carregando" sumiu sem mensagem (segue para a conferência)
   *   { tipo: 'sem_resposta', carregando }  esgotou o tempo
   */
  async esperarRespostaDoSalvar({ ignorarConfirmacao = false } = {}) {
    const sp = this.sel.proposta;
    const dormir = this.dormir || ((ms) => new Promise((r) => { setTimeout(r, ms); }));
    const agora = this.relogio || Date.now;
    const fim = agora() + (this.salvarMs ?? SALVAR_MS);
    let carregou = false;
    for (;;) {
      // Durante a navegação para /Base/ErrorView o evaluate falha: trata como "ainda nada".
      const r = await this.pagina.evaluate(respostaDoSalvarNaPagina, { janela: sp.janelaConfirmacao, ignorarConfirmacao }).catch(() => null);
      if (this.captchaHumano && await this.pagina.locator(SELETOR_CAPTCHA).filter({ visible: true }).count().catch(() => 0)) { await this.pararSeCaptcha(); continue; }
      if (r?.tipo === 'carregando') carregou = true;
      else if (r) return r;
      else if (carregou) return { tipo: 'sumiu' };
      if (agora() >= fim) return { tipo: 'sem_resposta', carregando: carregou };
      await dormir(this.olharMs ?? OLHAR_MS);
    }
  }

  /**
   * Relê a proposta salva: [{ numero, valor, marca, modelo }] + me. Depois do "Proposta Salva" a
   * BLL leva a página para /Base/ErrorView, por isso o robô ABRE de novo a proposta (só leitura).
   */
  async lerPropostaCadastrada() {
    const sp = this.sel.proposta;
    const p = this.pagina;
    this.etapa = 'conferir';
    if (this.urlProposta) await this.irPara(this.urlProposta, sp.linhaItem);
    else await p.reload();
    await p.locator(sp.linhaItem).first().waitFor({ state: 'attached', timeout: 60_000 });
    const r = await p.evaluate((s) => ({
      me: !!document.querySelector(s.me)?.checked,
      itens: [...document.querySelectorAll(s.linhaItem)].map((tr) => ({
        numero: tr.innerText.trim().split(/\s+/)[0],
        valor: tr.querySelector(s.valor)?.value || '', marca: tr.querySelector(s.marca)?.value || '', modelo: tr.querySelector(s.modelo)?.value || '',
        // Descrição do lote (texto do edital, 3ª coluna). null = não deu para ler.
        descricao: s.descricao ? (tr.querySelector(s.descricao)?.innerText || '').replace(/\s+/g, ' ').trim() || null : null,
      })).filter((i) => i.valor && !/^0+(,0+)?$/.test(i.valor)),
    }), { linhaItem: sp.linhaItem, valor: sp.valor, marca: sp.marca, modelo: sp.modelo, me: sp.me, descricao: sp.descricao || null });
    this.meGravado = r.me;
    return r.itens.map((i) => ({ ...i, valor: lerReais(i.valor) }));
  }

  /**
   * Verificação humana na tela: o robô NUNCA contorna. Sem quem resolva, PARA. Com captchaHumano
   * (botão "Salvar na BLL": a pessoa vê a tela do robô no LicitaHub e clica), ESPERA a pessoa
   * resolver (até captchaMs) e segue; this.captcha = true enquanto espera (a tela mostra a imagem).
   */
  async pararSeCaptcha() {
    const visivel = () => this.pagina.locator(SELETOR_CAPTCHA).filter({ visible: true }).count().catch(() => 0);
    if (!(await visivel())) return;
    if (!this.captchaHumano) throw new ErroAdaptador('A BLL pediu uma verificação humana (captcha). O robô não contorna essa proteção.', 'captcha');
    const dormir = this.dormir || ((ms) => new Promise((r) => { setTimeout(r, ms); }));
    const agora = this.relogio || Date.now;
    const fim = agora() + (this.captchaMs ?? 5 * 60_000);
    this.captcha = true;
    this.log?.info?.('BLL: captcha na tela. Esperando a pessoa resolver pelo LicitaHub.');
    try {
      while (agora() < fim) {
        await dormir(this.olharMs ?? OLHAR_MS);
        if (!(await visivel())) return;
      }
    } finally { this.captcha = false; }
    throw new ErroAdaptador('A verificação (captcha) da BLL não foi resolvida a tempo. Nada foi salvo.', 'captcha');
  }

  /** Clique da PESSOA na imagem da tela do robô (só usado para resolver captcha). */
  async cliqueDaPessoa(x, y) {
    if (!this.captcha) throw new ErroAdaptador('Não há verificação esperando resposta agora.', 'captcha');
    await this.pagina.mouse.click(Number(x), Number(y));
  }

  /**
   * O que o EDITAL exige (aba "Documentos" do processo, vista em 21/12/2026). Abre o processo,
   * clica "Documentos exigidos no processo" (só leitura) e lê Documento | Obrigatório.
   * Não achou a tabela ou veio vazia = PARA, mostrando o que veio. Nunca usa lista fixa.
   */
  async lerExigidosDoEdital(linkProcesso) {
    const sp = this.sel.proposta;
    this.etapa = 'documentos do edital';
    let url;
    try { url = sp.urlProcesso(linkProcesso); } catch (e) { throw new ErroAdaptador(e.message, 'proposta'); }
    await this.irPara(url, sp.documentos.botaoExigidos).catch(() => {
      throw new ErroAdaptador('Não achei a aba "Documentos" do processo na BLL. Nada foi preenchido nem salvo.', 'documentos_ilegiveis');
    });
    await this.fecharAvisos?.();
    await this.pagina.locator(sp.documentos.botaoExigidos).first().click();
    const dormir = this.dormir || ((ms) => new Promise((r) => { setTimeout(r, ms); }));
    const agora = this.relogio || Date.now;
    const fim = agora() + (this.documentosMs ?? 30_000);
    let lidos = null;
    for (;;) {
      lidos = await this.pagina.evaluate(exigidosDoEditalNaPagina).catch(() => null);
      if (Array.isArray(lidos) && lidos.length) break;
      if (agora() >= fim) break;
      await dormir(this.olharMs ?? OLHAR_MS);
    }
    // Lista LIDA e vazia: o edital pode mesmo não exigir nada, mas só a PESSOA confirma (clique registrado).
    if (Array.isArray(lidos) && !lidos.length && this.semDocumentosConfirmado === true) return [];
    if (Array.isArray(lidos) && !lidos.length) {
      const e = new ErroAdaptador('A aba "Documentos" deste edital não lista nenhum documento. Confira no edital e, se for isso mesmo, clique em "Confirmo: este edital não exige documentos". Nada foi preenchido nem salvo.', 'sem_documentos_confirmar', JSON.stringify({ veio: lidos }));
      e.documentos = [];
      throw e;
    }
    if (!Array.isArray(lidos) || !lidos.length) {
      throw new ErroAdaptador(`A lista de documentos exigidos do edital veio ${lidos == null ? 'ilegível (tabela Documento | Obrigatório não encontrada)' : 'vazia'}. Confira a aba "Documentos" do processo na BLL. Nada foi preenchido nem salvo.`, 'documentos_ilegiveis', JSON.stringify({ veio: lidos }));
    }
    return lidos;
  }

  /**
   * DOCUMENTOS DA PROPOSTA, antes dos itens. Lê #tableDocumentsAttached (com "Expira em"), cruza
   * com o que o edital exige e:
   *  - tabela vazia/ilegível -> PARA mostrando o que veio;
   *  - obrigatório sem arquivo -> usa o anexador (PENDENTE: só com permitirAnexoPendente) e relê;
   *  - falta, vencido, sem validade ou fora da tela -> lista e PARA (nada preenchido nem salvo);
   *  - vence em até 3 dias -> segue com aviso.
   */
  async prepararDocumentos(exigidos) {
    const sd = this.sel.proposta.documentos;
    const p = this.pagina;
    this.etapa = 'anexar documentos';
    const hoje = this.hoje ? this.hoje() : new Date();
    const ler = async () => p.evaluate(documentosNaPagina, sd).catch(() => null);
    let docs = await ler();
    const parar = (msg, codigo, sit) => {
      const e = new ErroAdaptador(msg, codigo, JSON.stringify({ documentos: sit?.itens ?? null, veio: Array.isArray(docs) ? docs.length : docs }));
      e.documentos = sit?.itens ?? null;
      return e;
    };
    // Sem nenhum documento no edital E na proposta: só segue com a confirmação explícita da pessoa.
    if (Array.isArray(docs) && !docs.length && Array.isArray(exigidos) && !exigidos.length && this.semDocumentosConfirmado === true) {
      this.log?.aviso?.('BLL: seguindo sem documentos (a pessoa confirmou que o edital não exige).');
      return { anexados: [], faltando: [], itens: [], avisos: [], semDocumentosConfirmado: true };
    }
    if (!Array.isArray(docs) || !docs.length) {
      throw parar(`A tabela de documentos da proposta veio ${Array.isArray(docs) ? 'vazia' : 'ilegível'} (o edital exige ${exigidos?.length ?? '?'}). Nada foi preenchido nem salvo.`, 'documentos_ilegiveis', situacaoDocumentos({ exigidos, naProposta: [], hoje }));
    }
    const vazios = docs.filter((d) => !d.arquivo);
    let anexados = [];
    if (vazios.some((d) => d.obrigatorio) || situacaoDocumentos({ exigidos, naProposta: docs, hoje }).itens.some((i) => i.situacao === 'falta')) {
      const anexador = this.anexador || new AnexadorUltimosDocumentosBll(sd.puxarDaBiblioteca);
      if (anexador.pendente && !this.permitirAnexoPendente) {
        const sit = situacaoDocumentos({ exigidos, naProposta: docs, hoje });
        throw parar(`Faltam documentos obrigatórios anexados: ${sit.bloqueios.map((i) => i.nome).join('; ')}. O anexo automático ainda está PENDENTE de teste real: anexe na BLL e tente de novo. Nada foi preenchido nem salvo.`, 'anexo_pendente', sit);
      }
      const chamou = await anexador.anexar(this, vazios);
      if (chamou) {
        const dormir = this.dormir || ((ms) => new Promise((r) => { setTimeout(r, ms); }));
        const agora = this.relogio || Date.now;
        const fim = agora() + (this.documentosMs ?? 30_000);
        do {
          await dormir(this.olharMs ?? OLHAR_MS);
          docs = (await ler()) || docs;
        } while (docs.some((d) => !d.arquivo && d.obrigatorio) && agora() < fim);
      }
      anexados = docs.filter((d) => d.arquivo && vazios.some((v) => v.id === d.id)).map((d) => d.nome);
    }
    const sit = situacaoDocumentos({ exigidos, naProposta: docs, hoje });
    if (sit.bloqueios.length) {
      const vencido = sit.bloqueios.every((i) => i.situacao === 'vencido');
      throw parar(`Documentos com problema: ${sit.bloqueios.map((i) => `${i.nome} (${TEXTO_SITUACAO[i.situacao]}${i.expira ? `, expira em ${i.expira}` : ''})`).join('; ')}. Atualize na BLL e tente de novo. Nada foi preenchido nem salvo.`, vencido ? 'documentos_vencidos' : 'documentos_faltando', sit);
    }
    const aviso = (a) => (a.situacao === 'vence_hoje' ? `${a.nome} vence HOJE (${a.expira}): pode vencer antes da habilitação` : `${a.nome} vence em ${a.expira}`);
    for (const a of sit.avisos) this.log?.aviso?.(`BLL: ${aviso(a)}.`);
    return { anexados, faltando: [], itens: sit.itens, avisos: sit.avisos.map(aviso) };
  }
}
