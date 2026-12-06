// Adaptador do Compras.gov.br (segundo portal do modo real).
//
// Sala lida AO VIVO em 03/12/2026, só leitura (UNESP Pregão 54/2026, item 7, etapa aberta,
// modo Aberto/Fechado). A tela é um app Angular (cnetmobile.estaleiro.serpro.gov.br) com
// marcadores data-test estáveis em cada item da disputa:
//   situacao-item  "Etapa aberta"     tempo-restante  "09:51"
//   valor-geral    melhor valor        valor-fornec    o NOSSO valor
//   input[data-test=lance] (id = nº do item)   btn-enviar-lance   btn-excluir-lance
// O Compras.gov.br NÃO mostra o nome dos concorrentes durante a disputa: só o melhor valor
// e o nosso. Por isso a leitura vira dois "lances": o melhor (concorrente ou nós) e o nosso.
//
// Login: pelo gov.br (CPF + senha da conta gov.br do responsável, guardada no cofre).
// O gov.br pode pedir verificação humana (hCaptcha) ou a confirmação em duas etapas no
// celular: nesses casos o robô PARA e avisa (nunca contorna).
//
// Lance: o fluxo está escrito, mas fica BLOQUEADO até o responsável autorizar e o primeiro
// lance real ser conferido (seletores.js -> comprasnet.validado). Etapa atual: leitura.
import { ErroAdaptador } from './base.js';
import { AdaptadorPorSeletores, criarDiferenciador, lerCronometro, lerFase, lerReais, reaisParaCampo } from './playwright.js';
import { SELETORES } from './seletores.js';

const CNET = 'https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web';

/**
 * Roda DENTRO da página: há um desafio de captcha REALMENTE visível? O gov.br carrega o
 * hCaptcha invisível em toda tela de login (um quadro 0x0 e o desafio com visibility:hidden):
 * isso não é captcha para a pessoa e não pode parar o robô (alarme falso de 03/12/2026).
 */
export function captchaVisivelNaPagina() {
  return [...document.querySelectorAll('iframe')].some((f) => {
    if (!/hcaptcha|recaptcha|turnstile|challenges.cloudflare/.test(f.src || '')) return false;
    if (/checkbox-invisible|size=invisible/.test(f.src)) return false;
    const r = f.getBoundingClientRect();
    let el = f;
    while (el) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
      el = el.parentElement;
    }
    return r.width > 30 && r.height > 30;
  });
}

/**
 * Id da compra no Compras.gov.br: UASG (6) + modalidade (2, pregão = 05) + número (5) + ano (4).
 * Aceita o id pronto ("10231405000542026") ou "UASG 102314 · Pregão 54/2026" (qualquer texto
 * com a UASG de 6 dígitos e o número/ano). Devolve null quando não dá para montar.
 */
export function idCompraComprasnet(pregao, { uasg = null, modalidade = '05' } = {}) {
  const t = String(pregao ?? '').trim();
  const limpo = t.replace(/\D/g, '');
  if (/^\d{17}$/.test(limpo) && !/\//.test(t)) return limpo;
  const m = t.match(/(\d{1,5})\s*\/\s*(\d{4})/);
  const u = String(uasg ?? '').replace(/\D/g, '') || t.replace(/(\d{1,5})\s*\/\s*(\d{4})/, ' ').match(/\b(\d{6})\b/)?.[1];
  if (!m || !u || u.length !== 6) return null;
  return `${u}${modalidade}${m[1].padStart(5, '0')}${m[2]}`;
}

/** Número/ano e UASG mostrados no topo da sala ("Pregão Eletrônico N° 54/2026", "UASG 102314"). */
export function identificacaoDaSala(texto) {
  const t = String(texto ?? '');
  const n = t.match(/N[°ºo]\s*(\d+)\s*\/\s*(\d{4})/i);
  return { numero: n ? `${Number(n[1])}/${n[2]}` : null, uasg: t.match(/UASG\s*(\d{6})/i)?.[1] || null };
}

/**
 * Itens da sala a partir das células lidas na página (texto).
 * linhas: [{ titulo, situacao, tempo, melhorTexto, nossoTexto, temCampo }]
 */
export function lerItensComprasnet(linhas, fases = SELETORES.comprasnet.sala.fases) {
  return (linhas || []).map((l) => {
    const titulo = String(l.titulo || '').replace(/\s+/g, ' ').trim();
    const melhor = lerReais(l.melhorTexto);
    const nosso = lerReais(l.nossoTexto);
    return {
      item: titulo.match(/^(\d+)/)?.[1] || null,
      descricao: titulo.replace(/^\d+\s*/, ''),
      faseTexto: String(l.situacao || '').trim(),
      fase: lerFase(l.situacao, fases),
      restanteMs: lerCronometro(l.tempo),
      melhorLance: melhor && melhor > 0 ? melhor : null,
      nossoLance: nosso && nosso > 0 ? nosso : null,
      podeDarLance: !!l.temCampo,
    };
  }).filter((i) => i.item);
}

/** Foto da sala (formato lerSala) para o item pedido (ou o primeiro). */
export function salaDoItem(itens, item, agora = Date.now()) {
  const alvo = itens.find((i) => item != null && String(i.item) === String(item)) || (item == null ? itens[0] : null) || null;
  const lances = [];
  if (alvo?.melhorLance != null) {
    const somosOMelhor = alvo.nossoLance != null && Math.round(alvo.nossoLance * 10000) === Math.round(alvo.melhorLance * 10000);
    lances.push({ valor: alvo.melhorLance, autor: somosOMelhor ? 'nos' : 'Concorrente', porte: 'demais', nosso: somosOMelhor, hora: null });
    if (!somosOMelhor && alvo.nossoLance != null) lances.push({ valor: alvo.nossoLance, autor: 'nos', porte: 'demais', nosso: true, hora: null });
  } else if (alvo?.nossoLance != null) {
    lances.push({ valor: alvo.nossoLance, autor: 'nos', porte: 'demais', nosso: true, hora: null });
  }
  return {
    fase: alvo?.fase ?? null, faseTexto: alvo?.faseTexto ?? null,
    fimEm: alvo?.restanteMs == null ? null : agora + alvo.restanteMs,
    lances, mensagens: [], item: alvo, itens,
  };
}

/** Roda DENTRO da página: cada item da disputa com os marcadores data-test. */
function lerItensNaPagina(s) {
  const txt = (el, q) => (el.querySelector(q)?.innerText || '').replace(/\s+/g, ' ').trim();
  return [...document.querySelectorAll(s.linhaItem)].map((el) => ({
    titulo: txt(el, s.itemTitulo), situacao: txt(el, s.fase), tempo: txt(el, s.tempo),
    melhorTexto: txt(el, s.melhorLance), nossoTexto: txt(el, s.nossoLance), temCampo: !!el.querySelector(s.campoLance),
  }));
}

export class ComprasnetAdapter extends AdaptadorPorSeletores {
  constructor(deps) {
    super({ ...deps, portal: 'comprasnet', seletores: deps.seletores || SELETORES.comprasnet });
    this.itemAlvo = null;
    this.idCompra = null;
  }

  /** Login pelo gov.br: CPF -> senha. Para em captcha visível ou na confirmação em duas etapas. */
  async login() {
    this.exigir([], 'login');
    const l = this.sel.login;
    const p = this.pagina;
    if (this.credencial?.tipo === 'certificado') return this.loginCertificado();
    const cpf = String(this.credencial?.login ?? '').replace(/\D/g, '');
    if (cpf.length !== 11) throw new ErroAdaptador('No Compras.gov.br o login é o CPF da conta gov.br do responsável (11 dígitos). Confira o cofre.', 'login');
    await p.goto(l.url);
    await p.locator(l.perfilFornecedor).first().click({ timeout: 10_000 }).catch(() => {});
    await p.locator(l.entrarGovbr).first().click();
    await p.waitForURL(/sso\.acesso\.gov\.br/, { timeout: 30_000 }).catch(() => {
      throw new ErroAdaptador('O Compras.gov.br não abriu a tela do gov.br.', 'login_sem_resposta');
    });
    await this.pararSeCaptcha();
    await p.fill(l.usuario, cpf);
    await p.locator(l.continuar).first().click();
    await p.locator(l.senha).first().waitFor({ state: 'visible', timeout: 20_000 }).catch(async () => {
      await this.pararSeCaptcha();
      const tela = (await p.locator('body').innerText().catch(() => '')).replace(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/g, '***').replace(/\s+/g, ' ').slice(0, 220);
      throw new ErroAdaptador(`O gov.br não pediu a senha depois do CPF. Tela: "${tela}"`, 'login_sem_resposta');
    });
    await p.fill(l.senha, String(this.credencial.senha ?? ''));
    await p.locator(l.entrar).first().click();
    const r = await Promise.race([
      p.waitForURL((u) => /comprasnet\.gov\.br|serpro\.gov\.br/.test(String(u)) && !/sso\.acesso/.test(String(u)), { timeout: 40_000 }).then(() => 'ok'),
      p.waitForSelector(l.erro, { state: 'visible', timeout: 40_000 }).then(() => 'erro'),
      p.waitForFunction(captchaVisivelNaPagina, null, { timeout: 40_000, polling: 500 }).then(() => 'captcha'),
      p.waitForSelector(l.duasEtapas, { state: 'visible', timeout: 40_000 }).then(() => 'duas_etapas'),
    ]).catch(() => 'tempo');
    if (r === 'ok') return;
    if (r === 'captcha') await this.pararSeCaptcha();
    if (r === 'duas_etapas') {
      throw new ErroAdaptador('O gov.br pediu a confirmação em duas etapas (código no celular). O robô não passa dessa etapa sozinho.', 'captcha');
    }
    const texto = r === 'erro' ? (await p.locator(l.erro).first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim() : '';
    // Diagnóstico: em que tela o robô ficou (sem dados pessoais: só o endereço e o começo do texto).
    const onde = `${new URL(p.url()).host}${new URL(p.url()).pathname}`;
    const tela = (await p.locator('body').innerText().catch(() => '')).replace(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/g, '***').replace(/\s+/g, ' ').slice(0, 160);
    throw new ErroAdaptador(texto ? `O gov.br recusou o login: ${texto}` : `Não consegui confirmar o login no gov.br (parou em ${onde}: "${tela}").`, texto ? 'login' : 'login_sem_resposta');
  }

  /**
   * Login pelo gov.br com certificado A1: o navegador apresenta o .pfx (clientCertificates,
   * origem em seletores.comprasnet.origemCertificado). Sem CPF nem senha da conta gov.br.
   */
  async loginCertificado() {
    const l = this.sel.login;
    const p = this.pagina;
    if (!this.credencial.pfx) throw new ErroAdaptador('Falta o arquivo do certificado A1 no cofre.', 'login');
    await p.goto(l.url);
    await p.locator(l.perfilFornecedor).first().click({ timeout: 10_000 }).catch(() => {});
    await p.locator(l.entrarGovbr).first().click();
    await p.waitForURL(/sso\.acesso\.gov\.br/, { timeout: 30_000 }).catch(() => {
      throw new ErroAdaptador('O Compras.gov.br não abriu a tela do gov.br.', 'login_sem_resposta');
    });
    await this.pararSeCaptcha();
    await p.locator(l.govbrCertificado).first().click();
    const r = await Promise.race([
      p.waitForURL((u) => /comprasnet\.gov\.br|serpro\.gov\.br/.test(String(u)) && !/sso\.acesso/.test(String(u)), { timeout: 60_000 }).then(() => 'ok'),
      p.waitForSelector(l.erro, { state: 'visible', timeout: 60_000 }).then(() => 'erro'),
      p.waitForFunction(captchaVisivelNaPagina, null, { timeout: 60_000, polling: 500 }).then(() => 'captcha'),
    ]).catch(() => 'tempo');
    if (r === 'ok') return;
    if (r === 'captcha') await this.pararSeCaptcha();
    const texto = r === 'erro' ? (await p.locator(l.erro).first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim() : '';
    const onde = `${new URL(p.url()).host}${new URL(p.url()).pathname}`;
    const tela = (await p.locator('body').innerText().catch(() => '')).replace(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/g, '***').replace(/\s+/g, ' ').slice(0, 200);
    throw new ErroAdaptador(texto ? `O gov.br recusou o certificado: ${texto}` : `Não consegui confirmar o login por certificado (parou em ${onde}: "${tela}").`, texto ? 'login' : 'login_sem_resposta');
  }

  /**
   * Abre a sala de disputa. pregao: id da compra (17 dígitos) ou texto com UASG e número/ano.
   * Antes de abrir a sala, passa pela área antiga (menu Compras), que cria a sessão do app novo.
   */
  async joinAuctionRoom({ pregao, lote, uasg }) {
    this.exigirSala();
    const p = this.pagina;
    if (!p) throw new ErroAdaptador('O navegador do robô não está aberto.', 'sem_navegador');
    const id = idCompraComprasnet(pregao, { uasg });
    if (!id) throw new ErroAdaptador(`Não entendi o pregão "${pregao}". No Compras.gov.br informe a UASG e o número, por exemplo "UASG 102314 54/2026".`, 'sala');
    if (!/cnetmobile/.test(p.url())) {
      await p.goto(this.sel.sala.entradaApp);
      await p.evaluate(() => { const f = document.forms[0]; if (f) { f.target = '_self'; f.submit(); } }).catch(() => {});
      await p.waitForURL(/cnetmobile/, { timeout: 30_000 }).catch(() => {});
    }
    await p.goto(this.sel.sala.url(id));
    const r = await Promise.race([
      p.waitForSelector(this.sel.sala.pronta, { timeout: 30_000 }).then(() => 'ok'),
      p.waitForURL(/acesso-nao-autorizado|situacao-compra-nao-permite/, { timeout: 30_000 }).then(() => 'negado'),
    ]).catch(() => 'tempo');
    if (r !== 'ok') {
      const motivo = (await p.locator('body').innerText().catch(() => '')).match(/A sessão pública ainda não foi aberta|Sua sessão pode ter expirado|Não houve registro de proposta/i)?.[0];
      throw new ErroAdaptador(motivo ? `O Compras.gov.br não abriu a sala: ${motivo}.` : 'A sala do Compras.gov.br não carregou.', 'sala');
    }
    // Trava: a sala aberta é mesmo a do pregão pedido?
    const topo = identificacaoDaSala(await p.locator(this.sel.sala.identificacao).first().innerText().catch(() => ''));
    const numero = `${Number(id.slice(8, 13))}/${id.slice(13)}`;
    if (topo.numero !== numero || (topo.uasg && topo.uasg !== id.slice(0, 6))) {
      throw new ErroAdaptador(`A sala aberta mostra ${topo.numero || '?'} (UASG ${topo.uasg || '?'}), não ${numero} (UASG ${id.slice(0, 6)}). Nada foi enviado.`, 'sala');
    }
    this.idCompra = id;
    this.itemAlvo = lote ?? null;
  }

  exigirSala() {
    const s = this.sel.sala;
    const faltam = ['pronta', 'identificacao', 'linhaItem', 'itemTitulo', 'fase', 'tempo', 'melhorLance', 'nossoLance'].filter((k) => !s[k]);
    if (faltam.length) throw new ErroAdaptador(`Sala do Compras.gov.br incompleta no mapa (faltam: ${faltam.join(', ')}).`, 'seletores_pendentes', faltam);
    this.exigir([], 'leitura');
  }

  async lerSala() {
    const linhas = await this.pagina.evaluate(lerItensNaPagina, { ...this.sel.sala, campoLance: this.sel.lance.campo });
    return salaDoItem(lerItensComprasnet(linhas, this.sel.sala.fases), this.itemAlvo);
  }

  /**
   * Lance (BLOQUEADO enquanto comprasnet.validado = false). Passos: acha o item certo,
   * digita o valor, confere o que ficou no campo, clica "Enviar lance" e espera o retorno.
   */
  async placeBid(valor) {
    if (!this.sel.validado) throw new ErroAdaptador('Lance bloqueado no Compras.gov.br: falta a autorização do responsável e a conferência do primeiro lance real (seletores.js -> comprasnet.validado).', 'seletores_pendentes');
    const s = this.sel.sala;
    const l = this.sel.lance;
    const p = this.pagina;
    const item = String(this.itemAlvo ?? '');
    const linhas = p.locator(s.linhaItem).filter({ has: p.locator(s.itemTitulo, { hasText: new RegExp(`^\\s*${item}\\b`) }) });
    if ((await linhas.count()) !== 1) throw new ErroAdaptador(`Não achei o item ${item || '?'} em disputa na sala. Lance não enviado.`, 'lance');
    const campo = linhas.first().locator(l.campo);
    if (!(await campo.isVisible().catch(() => false))) throw new ErroAdaptador('O campo de lance do item não está disponível (a etapa pode não estar aberta). Lance não enviado.', 'lance');
    const texto = reaisParaCampo(valor);
    await campo.click();
    await campo.fill('');
    await campo.pressSequentially(texto, { delay: 30 });
    const ficou = lerReais(await campo.inputValue().catch(() => ''));
    if (ficou == null || Math.round(ficou * 100) !== Math.round(Number(valor) * 100)) {
      await campo.fill('').catch(() => {});
      throw new ErroAdaptador(`O campo de lance ficou com ${ficou ?? 'nada'} em vez de ${texto}: lance não enviado.`, 'lance');
    }
    await linhas.first().locator(l.enviar).click();
    if (l.confirmar) await p.locator(l.confirmar).first().click({ timeout: 5_000 }).catch(() => {});
    const r = await Promise.race([
      p.waitForSelector(l.sucesso, { state: 'visible', timeout: 15_000 }).then(() => 'ok'),
      p.waitForSelector(l.erro, { state: 'visible', timeout: 15_000 }).then(() => 'erro'),
    ]).catch(() => 'tempo');
    if (r === 'ok') return;
    const msg = r === 'erro' ? (await p.locator(l.erro).first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim() : '';
    if (r === 'tempo') throw new ErroAdaptador('O Compras.gov.br não confirmou o lance a tempo. Confira a sala antes de tentar de novo.', 'lance');
    throw new ErroAdaptador(`O Compras.gov.br não aceitou o lance: ${msg || 'sem detalhe'}`, 'lance');
  }

  /** O app atualiza a tela sozinho: o robô relê a sala a cada intervalo. */
  watchBids(callback) {
    const novidade = criarDiferenciador(callback);
    let parado = false;
    let falhas = 0;
    let timer = null;
    const ciclo = async () => {
      if (parado) return;
      try {
        if (/acesso-nao-autorizado/.test(this.pagina.url())) throw new Error('a sessão do gov.br expirou');
        const sala = await this.lerSala();
        falhas = 0;
        if (sala.item) novidade(sala);
      } catch (e) {
        falhas += 1;
        if (falhas >= 3) { callback({ tipo: 'queda', motivo: `A leitura da sala do Compras.gov.br falhou ${falhas} vezes: ${e.message}` }); return; }
        callback({ tipo: 'erro', texto: e.message });
      }
      if (!parado) timer = setTimeout(ciclo, this.intervaloSegurancaMs);
    };
    timer = setTimeout(ciclo, 0);
    return () => { parado = true; clearTimeout(timer); };
  }

  /** Verificação humana visível (o hCaptcha invisível do gov.br não conta): o robô PARA. */
  async pararSeCaptcha() {
    const visivel = await this.pagina.evaluate(captchaVisivelNaPagina).catch(() => false);
    if (visivel) throw new ErroAdaptador('O gov.br mostrou o desafio "não sou um robô" (captcha) na tela. O robô não contorna essa proteção.', 'captcha');
  }
}

export const URL_APP_COMPRASNET = CNET;
