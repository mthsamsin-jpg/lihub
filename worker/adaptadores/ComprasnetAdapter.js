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
import { compararLeituras } from '../leitura-confiavel.js';
import { validarLanceManual, normalizarFase, manualV3PC, reais as reaisV3 } from '../lance-regras.js';

/** LANCE_MANUAL_V3 (PC): comando marcado manual pelo servidor + opção local ligada. */
export const manualV3Ativo = (opcoes = {}, env = process.env) => !!opcoes.manual && manualV3PC(env);

const CNET = 'https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web';

/** Opção LOCAL do robô do PC (não é flag do servidor). Desligada = comportamento 1.5.0. */
export const lanceManualV2Ligado = (env = process.env) => env.LANCE_MANUAL_V2 === '1';

/** Fases em que o lance manual confirmado pode sair (inclui encerramento aleatório e lance final fechado). */
export const FASES_LANCE_MANUAL = Object.freeze(['aberta', 'prorrogacao', 'fechada']);
const reaisTxt = (v) => (Math.round(Number(v) * 100) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+,)/g, '.');

/** Fase do item para o lance manual: o texto do encerramento aleatório conta como fase aberta. */
export function faseManualV2(leitura) {
  if (!leitura) return null;
  if (leitura.fase) return leitura.fase;
  return /aleat[oó]ri|encerramento\s+imin|tempo\s+aleat/i.test(String(leitura.faseTexto || '')) ? 'aberta' : null;
}

/**
 * Regra pura do lance manual V2 (testável sem navegador).
 * @returns {{ ok:boolean, motivo?:string, fase?:string, sugestao?:number|null }}
 */
export function avaliarLanceManualV2(valor, a1, a2, { piso = null, teto = null, passo = 0.01 } = {}) {
  const c = (v) => Math.round(Number(v) * 100);
  if (!a1 || !a2) return { ok: false, motivo: 'Lance não enviado: o item desta sessão não foi achado na sala.' };
  const f1 = faseManualV2(a1);
  const fase = faseManualV2(a2);
  if (f1 !== fase) return { ok: false, motivo: `Lance não enviado: a fase mudou entre as leituras (${f1 ?? '?'} -> ${fase ?? '?'}). Confira e confirme de novo.` };
  if (!FASES_LANCE_MANUAL.includes(fase)) return { ok: false, motivo: `Lance não enviado: a fase "${a2.faseTexto || fase || 'desconhecida'}" não aceita lance.` };
  if (!(Number(valor) > 0)) return { ok: false, motivo: 'Lance não enviado: valor inválido.' };
  if (piso == null || teto == null) return { ok: false, motivo: 'Lance não enviado: comando sem piso/teto.' };
  if (c(valor) < c(piso) || c(valor) > c(teto)) return { ok: false, motivo: `Trava no PC: R$ ${reaisTxt(valor)} fora do piso (R$ ${reaisTxt(piso)}) / teto (R$ ${reaisTxt(teto)}). Lance não enviado.` };
  if (fase === 'fechada') return { ok: true, fase, sugestao: null }; // lance final fechado: só piso/teto (praça sigilosa)
  const p = Number(passo) > 0 ? Number(passo) : 0.01;
  const ref = [a2.melhor, a2.nosso].filter((v) => v != null);
  if (ref.length) {
    const lim = Math.min(...ref);
    if (c(valor) > c(lim) - c(p)) {
      const sug = (c(lim) - c(p)) / 100;
      const texto = sug >= Number(piso)
        ? `melhor agora é R$ ${reaisTxt(lim)} — sugiro R$ ${reaisTxt(sug)}`
        : `melhor agora é R$ ${reaisTxt(lim)} — cobrir ficaria abaixo do piso (R$ ${reaisTxt(piso)})`;
      return { ok: false, motivo: `Lance não enviado: ${texto}. Confirme o novo valor.`, sugestao: sug >= Number(piso) ? sug : null };
    }
  }
  return { ok: true, fase, sugestao: null };
}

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
      intervaloMinimo: lerReais(l.intervaloTexto) || null,
      // Texto cru lido da tela (diagnóstico: sem dados pessoais, só valores).
      textoBruto: `melhor="${String(l.melhorTexto ?? '').slice(0, 40)}" nosso="${String(l.nossoTexto ?? '').slice(0, 40)}"`,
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
    lances, mensagens: [], item: alvo, itens, intervaloMinimo: alvo?.intervaloMinimo ?? null,
    ...conferirLeitura(alvo, item, itens),
  };
}

const FASES_COM_LANCE = ['aberta', 'prorrogacao'];

/**
 * Pacote mínimo seguro (C2 de 09/12): leitura nula ou ambígua NUNCA vira "sem concorrente".
 * Em fase de lances o portal sempre mostra o melhor valor do item; se ele não veio (ou o item
 * não foi achado), a leitura é INCOMPLETA e o robô fica em DESCONHECIDO (pausa, sem lance).
 * @returns {{ leituraIncompleta: boolean, motivoLeitura: string|null, textoBruto: string|null }}
 */
export function conferirLeitura(alvo, item, itens = []) {
  if (!alvo) {
    const motivo = itens.length ? `o item ${item ?? '?'} não foi achado entre os ${itens.length} itens da tela` : 'nenhum item lido na tela';
    return { leituraIncompleta: true, motivoLeitura: motivo, textoBruto: null };
  }
  const emLance = FASES_COM_LANCE.includes(alvo.fase);
  if (emLance && alvo.melhorLance == null) {
    return { leituraIncompleta: true, motivoLeitura: `fase "${alvo.faseTexto || alvo.fase}" sem o melhor valor do item na tela`, textoBruto: alvo.textoBruto ?? null };
  }
  return { leituraIncompleta: false, motivoLeitura: null, textoBruto: alvo.textoBruto ?? null };
}

/** Mensagem do pregoeiro que convoca/solicita anexo (documentos, proposta ajustada). */
export function pedeAnexo(texto) {
  const t = String(texto || '');
  return /anexo|documenta[cç][aã]o|proposta (ajustada|atualizada|readequada)/i.test(t)
    && /convoc|solicit|envi[ae]|encaminh|apresent|prazo/i.test(t);
}

/** Roda DENTRO da página: cada item da disputa com os marcadores data-test. */
function lerItensNaPagina(s) {
  const txt = (el, q) => (el.querySelector(q)?.innerText || '').replace(/\s+/g, ' ').trim();
  return [...document.querySelectorAll(s.linhaItem)].map((el) => ({
    titulo: txt(el, s.itemTitulo), situacao: txt(el, s.fase), tempo: txt(el, s.tempo),
    melhorTexto: txt(el, s.melhorLance), nossoTexto: txt(el, s.nossoLance), temCampo: !!el.querySelector(s.campoLance),
    intervaloTexto: (el.innerText.match(/Intervalo m[ií]nimo entre lances:?\s*(R\$\s*[\d.,]+)/i) || [])[1] || '',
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
      // O app novo guarda a sessão ao terminar de abrir: espera a lista "Compras eletrônicas" antes de navegar.
      await p.getByText("Compras eletrônicas").first().waitFor({ timeout: 30_000 }).catch(() => {});
      await p.waitForTimeout(1_500);
    }
    await p.goto(this.sel.sala.url(id));
    const r = await Promise.race([
      p.waitForSelector(this.sel.sala.pronta, { state: 'attached', timeout: 30_000 }).then(() => 'ok'),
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
    await this.irParaEmDisputa();
  }

  /** Os itens ficam em abas (Aguardando / Em disputa / Encerrados): o robô acompanha "Em disputa". */
  async irParaEmDisputa() {
    const aba = this.sel.sala.abaEmDisputa;
    if (!aba) return;
    const t = this.pagina.locator(aba).first();
    if ((await t.count().catch(() => 0)) && (await t.getAttribute('aria-selected').catch(() => null)) !== 'true') {
      await t.click({ timeout: 5_000 }).catch(() => {}); // só troca de aba: não envia nada
    }
  }

  /**
   * Mensagens do pregoeiro: abre o painel, lê a 1ª página (as 10 mais novas) e fecha.
   * O painel cobre a sala, então só lê a cada 15 s; entre uma leitura e outra devolve a última.
   */
  async lerMensagens({ intervaloMs = 15_000, agora = Date.now() } = {}) {
    const m = this.sel.sala.mensagens;
    if (!m) return [];
    if (this.mensagensEm && agora - this.mensagensEm < intervaloMs) return this.ultimasMensagens || [];
    this.mensagensEm = agora;
    const p = this.pagina;
    const botao = p.locator(m.abrir).first();
    if (!(await botao.isVisible().catch(() => false))) return this.ultimasMensagens || [];
    // LANCE_MANUAL_V3 (Etapa C): toast do portal por cima (10:08 de 83/2026) não pode tirar o robô
    // da sala. Espera o toast sumir (até 6 s); se não sumir, pula as mensagens neste ciclo.
    if (manualV3PC()) {
      if (!(await this.esperarSemToast())) return this.ultimasMensagens || [];
      try { return await this.lerMensagensAgora(botao, m); } catch { return this.ultimasMensagens || []; }
    }
    return this.lerMensagensAgora(botao, m);
  }

  /** true quando não há toast visível (ou ele sumiu em até maxMs). Nunca clica no toast. */
  async esperarSemToast(maxMs = 6_000) {
    const q = this.sel.sala.toast || '[data-test=toast-msgs] .p-toast-message';
    const t = this.pagina.locator(q).first();
    if (!(await t.isVisible().catch(() => false))) return true;
    return t.waitFor({ state: 'hidden', timeout: maxMs }).then(() => true).catch(() => false);
  }

  async lerMensagensAgora(botao, m) {
    const p = this.pagina;
    try {
      await botao.click({ timeout: 3_000 });
      await p.locator(m.card).first().waitFor({ state: 'visible', timeout: 4_000 }).catch(() => {});
      const lidas = await p.evaluate((q) => [...document.querySelectorAll(q.card)].map((c) => {
        const t = (s) => (c.querySelector(s)?.innerText || '').replace(/\s+/g, ' ').trim();
        return { autor: t(q.autor).replace(/^Mensagem d[oa]\s+/i, '') || 'Pregoeiro', item: t(q.item) || null, texto: t(q.texto), hora: t(q.hora) || null };
      }), m);
      this.ultimasMensagens = lidas.filter((x) => x.texto).reverse() // mais antiga primeiro
        .map((x) => (pedeAnexo(x.texto) ? { ...x, texto: `ATENÇÃO, ANEXO SOLICITADO (envie você no Compras.gov.br, dentro do prazo): ${x.texto}` } : x));
    } finally {
      await p.locator(m.fechar).first().click({ timeout: 3_000 }).catch(() => p.keyboard.press('Escape').catch(() => {}));
      await p.locator(m.painel).first().waitFor({ state: 'hidden', timeout: 3_000 }).catch(() => {});
    }
    return this.ultimasMensagens;
  }

  /** Texto da janela do portal aberta agora (aviso ou confirmação), ou null. */
  async textoDoAviso() {
    const q = this.sel.sala.aviso;
    if (!q) return null;
    const el = this.pagina.locator(q).first();
    if (!(await el.isVisible().catch(() => false))) return null;
    return (await el.innerText().catch(() => '')).replace(/\s+/g, ' ').trim() || null;
  }

  exigirSala() {
    const s = this.sel.sala;
    const faltam = ['pronta', 'identificacao', 'linhaItem', 'itemTitulo', 'fase', 'tempo', 'melhorLance', 'nossoLance'].filter((k) => !s[k]);
    if (faltam.length) throw new ErroAdaptador(`Sala do Compras.gov.br incompleta no mapa (faltam: ${faltam.join(', ')}).`, 'seletores_pendentes', faltam);
    this.exigir([], 'leitura');
  }

  async lerSala() {
    const linhas = await this.pagina.evaluate(lerItensNaPagina, { ...Object.fromEntries(Object.entries(this.sel.sala).filter(([, v]) => typeof v !== "function")), campoLance: this.sel.lance.campo });
    const sala = salaDoItem(lerItensComprasnet(linhas, this.sel.sala.fases), this.itemAlvo);
    // Aviso do portal aberto: só repassa o texto. NUNCA clica (a mesma janela confirma lance).
    const aviso = await this.textoDoAviso();
    if (aviso) sala.mensagens = [...(sala.mensagens || []), { autor: 'portal', texto: aviso }];
    else sala.mensagens = [...(sala.mensagens || []), ...(await this.lerMensagens())];
    // Nenhum item na aba aberta (ex.: o portal abriu em "Encerrados"): volta para "Em disputa".
    if (!linhas.length && !aviso) await this.irParaEmDisputa();
    return sala;
  }

  /**
   * Lance (BLOQUEADO enquanto comprasnet.validado = false). Passos: acha o item certo,
   * digita o valor, confere o que ficou no campo, clica "Enviar lance" e espera o retorno.
   */
  /** Etapa 4: lê SÓ o item alvo (mesma leitura de lerSala, sem mensagens). */
  async lerItemAlvo() {
    const linhas = await this.pagina.evaluate(lerItensNaPagina, { ...Object.fromEntries(Object.entries(this.sel.sala).filter(([, v]) => typeof v !== 'function')), campoLance: this.sel.lance.campo });
    const alvo = lerItensComprasnet(linhas, this.sel.sala.fases).find((i) => String(i.item) === String(this.itemAlvo ?? ''));
    return alvo ? { fase: alvo.fase, faseTexto: alvo.faseTexto ?? null, melhor: alvo.melhorLance, nosso: alvo.nossoLance } : null;
  }

  /**
   * LANCE_MANUAL_V2 (opção local do PC): conferência do lance MANUAL confirmado pela pessoa.
   * Duas leituras do item: mesma fase, fase de lance (aberta, prorrogação, encerramento aleatório
   * ou lance final FECHADO), piso/teto. Nas fases abertas o valor ainda precisa cobrir a sala
   * RELIDA (<= melhor/nosso − passo); se a praça mudou e o valor continua válido, envia.
   */
  async conferirManualV2(valor, opcoes = {}) {
    const a1 = await this.lerItemAlvo();
    const a2 = await this.lerItemAlvo();
    const r = avaliarLanceManualV2(valor, a1, a2, opcoes);
    if (!r.ok) throw new ErroAdaptador(r.motivo, 'lance');
    return r;
  }

  /**
   * LANCE_MANUAL_V3: mesma regra do servidor (lance-regras.js), com a sala RELIDA 2x no PC.
   * Fase precisa bater nas 2 leituras; intermediário vale; na fechada só 1 lance.
   */
  async conferirManualV3(valor, opcoes = {}) {
    const a1 = await this.lerItemAlvo();
    const a2 = await this.lerItemAlvo();
    if (!a1 || !a2) throw new ErroAdaptador('Lance não enviado: o item desta sessão não foi achado na sala.', 'lance');
    const f1 = normalizarFase(a1.fase, a1.faseTexto);
    const fase = normalizarFase(a2.fase, a2.faseTexto);
    if (f1 !== fase) throw new ErroAdaptador(`Lance não enviado: a fase mudou entre as leituras (${f1} -> ${fase}). Confira e confirme de novo.`, 'lance');
    const r = validarLanceManual({ fase, valor, meuUltimo: a2.nosso ?? null, melhor: a2.melhor ?? null, piso: opcoes.piso ?? null, teto: opcoes.teto ?? null,
      regras: { intervalo: opcoes.passo, lanceFechadoDado: fase === 'fechada' && !!this.fechadoDado } });
    if (!r.ok) throw new ErroAdaptador(`Lance não enviado: ${r.motivo}${r.sugestao != null ? ` Sugestão: R$ ${reaisV3(r.sugestao)}.` : ''}`, 'lance');
    return r;
  }

  /**
   * Etapas 4/5: conferências IMEDIATAMENTE antes do clique (dupla leitura e 3ª trava de piso/teto
   * x sala relida). Separado do clique para o ensaio no simulador rodar exatamente este código.
   */
  async conferirAntesDoClique(valor, opcoes = {}) {
    if (manualV3Ativo(opcoes)) { this.ultimaConferenciaV2 = await this.conferirManualV3(valor, opcoes); return; }
    if (lanceManualV2Ligado()) { this.ultimaConferenciaV2 = await this.conferirManualV2(valor, opcoes); return; }
    if (opcoes.duplaLeitura) {
      const t0 = Date.now();
      const a1 = await this.lerItemAlvo();
      const a2 = await this.lerItemAlvo();
      this.ultimaDuplaMs = Date.now() - t0;
      const r = compararLeituras(a1, a2, opcoes.esperadoMelhor === null ? undefined : opcoes.esperadoMelhor);
      if (!r.ok) throw new ErroAdaptador(`LEITURA_DIVERGENTE: ${r.motivo}`, 'lance');
    }
    // Etapa 5 (comando com token): 3ª trava de piso/teto e valor x leitura NO PC, imediatamente antes de digitar.
    if (opcoes.piso != null && opcoes.teto != null) {
      const c = (v) => Math.round(Number(v) * 100);
      if (c(valor) < c(opcoes.piso) || c(valor) > c(opcoes.teto)) throw new ErroAdaptador(`Trava no PC: ${reaisParaCampo(valor)} fora do piso/teto. Lance não enviado.`, 'lance');
      const lido = await this.lerItemAlvo();
      const passo = Number(opcoes.passo) || 0.01;
      const lim = [lido?.melhor, lido?.nosso].filter((v) => v != null);
      if (lim.length && c(valor) > c(Math.min(...lim)) - c(passo)) throw new ErroAdaptador(`LEITURA_DIVERGENTE: valor ${reaisParaCampo(valor)} não cobre a sala atual (${reaisParaCampo(Math.min(...lim))}, passo ${reaisParaCampo(passo)})`, 'lance');
    }
  }

  /**
   * @param {number} valor
   * @param {{ duplaLeitura?: boolean, esperadoMelhor?: number|null }} [opcoes] Etapa 4 (flag no servidor):
   *   lê o item 2x logo antes do clique; divergência (ou praça diferente da decisão) = não envia.
   */
  async placeBid(valor, opcoes = {}) {
    if (!this.sel.validado) throw new ErroAdaptador('Lance bloqueado no Compras.gov.br: falta a autorização do responsável e a conferência do primeiro lance real (seletores.js -> comprasnet.validado).', 'seletores_pendentes');
    const s = this.sel.sala;
    const l = this.sel.lance;
    const p = this.pagina;
    const item = String(this.itemAlvo ?? '');
    if (manualV3Ativo(opcoes) && !(await this.esperarSemToast())) throw new ErroAdaptador('Lance não enviado: uma mensagem do portal (toast) continua por cima da sala.', 'lance');
    const avisoAntes = await this.textoDoAviso();
    if (avisoAntes) throw new ErroAdaptador(`Há uma janela do portal aberta ("${avisoAntes.slice(0, 120)}"). Lance não enviado.`, 'lance');
    const marca = this.cronometro(manualV3Ativo(opcoes));
    await this.conferirAntesDoClique(valor, opcoes);
    marca('conferencia');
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
    marca('digitacao');
    await linhas.first().locator(l.enviar).click();
    marca('clique');
    if (l.confirmacao) {
      // Se o portal pedir confirmação, só confirma quando a janela mostra o MESMO valor.
      const janela = p.locator(l.confirmacao).first();
      // V3 (Etapa D): não espera 3 s fixos por uma janela que o portal não mostrou em 83/2026:
      // para no 1º sinal (janela, toast de sucesso/erro).
      const abriu = manualV3Ativo(opcoes)
        ? await this.primeiroSinal([l.confirmacao, l.sucesso, l.erro], 3_000).then((i) => i === 0)
        : await janela.waitFor({ state: 'visible', timeout: 3_000 }).then(() => true).catch(() => false);
      if (abriu) {
        const t = (await janela.innerText().catch(() => '')).replace(/\s+/g, ' ');
        const valores = (t.match(/\d{1,3}(?:\.\d{3})*,\d{2,4}|\d+,\d{2,4}/g) || []).map(lerReais);
        const bate = valores.some((v) => v != null && Math.round(v * 100) === Math.round(Number(valor) * 100));
        if (!bate) {
          await p.locator(l.fecharConfirmacao).first().click({ timeout: 3_000 }).catch(() => {});
          throw new ErroAdaptador(`A confirmação do portal não mostra o valor ${texto} ("${t.trim().slice(0, 120)}"). Lance não confirmado.`, 'lance');
        }
        await p.locator(l.confirmar).first().click({ timeout: 5_000 });
      } else if (lanceManualV2Ligado() || manualV3Ativo(opcoes)) {
        // Janela de confirmação genérica (não mapeada): só clica 1 vez se ela mostrar o MESMO valor.
        const generica = p.locator('[role=dialog]:visible, .p-dialog:visible, .modal.show, .p-confirm-dialog:visible').first();
        if (await generica.count().catch(() => 0)) {
          const t = (await generica.innerText().catch(() => '')).replace(/\s+/g, ' ');
          const valores = (t.match(/\d{1,3}(?:\.\d{3})*,\d{2,4}|\d+,\d{2,4}/g) || []).map(lerReais);
          if (!valores.some((v) => v != null && Math.round(v * 100) === Math.round(Number(valor) * 100))) {
            throw new ErroAdaptador(`INCERTO: janela do portal sem o valor ${texto} ("${t.trim().slice(0, 120)}"). Nada confirmado: confira no portal.`, 'lance');
          }
          await generica.getByRole('button', { name: /^\s*(confirmar|sim|ok)\s*$/i }).first().click({ timeout: 5_000 });
        }
      }
    }
    if (manualV3Ativo(opcoes)) {
      marca('confirmacao');
      await this.resultadoManualV2(valor, texto, 150).finally(() => marca('resultado'));
      if (this.ultimaConferenciaV2?.classe === 'fechado') this.fechadoDado = true;
      return;
    }
    if (lanceManualV2Ligado()) return this.resultadoManualV2(valor, texto);
    const r = await Promise.race([
      p.waitForSelector(l.sucesso, { state: 'visible', timeout: 15_000 }).then(() => 'ok'),
      p.waitForSelector(l.erro, { state: 'visible', timeout: 15_000 }).then(() => 'erro'),
    ]).catch(() => 'tempo');
    if (r === 'ok') return;
    const msg = r === 'erro' ? (await p.locator(l.erro).first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim() : '';
    if (r === 'tempo') throw new ErroAdaptador('O Compras.gov.br não confirmou o lance a tempo. Confira a sala antes de tentar de novo.', 'lance');
    throw new ErroAdaptador(`O Compras.gov.br não aceitou o lance: ${msg || 'sem detalhe'}`, 'lance');
  }

  /**
   * LANCE_MANUAL_V2: depois do clique, ACEITO (o valor consta como nosso na sala relida),
   * RECUSADO (mensagem de erro do portal) ou INCERTO (confira no portal). Nunca reenvia.
   */
  /** Etapa D: tempos de cada passo do lance (ms), guardados em this.ultimosTempos. */
  cronometro(ligado) {
    const t0 = Date.now(); let antes = t0;
    this.ultimosTempos = ligado ? {} : null;
    return (passo) => { if (!this.ultimosTempos) return; const t = Date.now(); this.ultimosTempos[passo] = t - antes; this.ultimosTempos.total = t - t0; antes = t; };
  }

  /** Índice do 1º seletor que ficou visível (ou -1 no prazo). Consulta a cada 100 ms. */
  async primeiroSinal(seletores, maxMs) {
    const fim = Date.now() + maxMs;
    while (Date.now() < fim) {
      for (let i = 0; i < seletores.length; i++) {
        if (seletores[i] && await this.pagina.locator(seletores[i]).first().isVisible().catch(() => false)) return i;
      }
      await new Promise((r) => { setTimeout(r, 100); });
    }
    return -1;
  }

  async resultadoManualV2(valor, texto, passoMs = 500) {
    const p = this.pagina;
    const l = this.sel.lance;
    const c = (v) => Math.round(Number(v) * 100);
    const fim = Date.now() + 10_000;
    while (Date.now() < fim) {
      const erro = await p.locator(l.erro).first().isVisible().catch(() => false);
      if (erro) {
        const msg = (await p.locator(l.erro).first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
        throw new ErroAdaptador(`RECUSADO pelo Compras.gov.br: ${msg || 'sem detalhe'}`, 'lance');
      }
      const lido = await this.lerItemAlvo().catch(() => null);
      if (lido?.nosso != null && c(lido.nosso) === c(valor)) return { resultado: 'ACEITO' };
      await p.waitForTimeout(passoMs);
    }
    throw new ErroAdaptador(`INCERTO: o lance de ${texto} não apareceu na sala em 10 s. Confira no portal antes de qualquer novo lance (o robô não reenvia).`, 'lance');
  }

  // ---------------- Proposta (robô local: preenche, PARA, e só salva depois da confirmação) ----------------
  // A tela tem um bloco por item (botão btn-expandir-proposta). O termo de aceite e as declarações
  // de desempate são do RESPONSÁVEL: o robô nunca marca; só confere e pede para a pessoa marcar.

  /** Cartão do item n na tela de cadastro (o 1º span do título é só o número do item). */
  blocoDoItem(numero) {
    const p = this.pagina;
    const pr = this.sel.proposta;
    const n = String(numero).replace(/\D/g, '');
    return p.locator(pr.blocoItem).filter({ has: p.locator(pr.itemNumero, { hasText: new RegExp(`^\\s*${n}\\s*$`) }) });
  }

  async abrirCadastroProposta(idCompra) {
    const p = this.pagina;
    const pr = this.sel.proposta;
    if (!/^\d{17}$/.test(String(idCompra))) throw new ErroAdaptador('Pregão inválido para o Compras.gov.br (informe a UASG e o número).', 'proposta');
    if (!/cnetmobile/.test(p.url())) {
      await p.goto(this.sel.sala.entradaApp);
      await p.evaluate(() => { const f = document.forms[0]; if (f) { f.target = '_self'; f.submit(); } }).catch(() => {});
      await p.waitForURL(/cnetmobile/, { timeout: 30_000 }).catch(() => {});
      // O app novo guarda a sessão ao terminar de abrir: espera a lista "Compras eletrônicas" antes de navegar.
      await p.getByText("Compras eletrônicas").first().waitFor({ timeout: 30_000 }).catch(() => {});
      await p.waitForTimeout(1_500);
    }
    // Se a tela do pregão já está aberta com os itens, usa como está: recarregar com o robô
    // conectado faz o captcha invisível do portal devolver a lista de itens vazia.
    const jaAberta = p.url().includes(`cadastro-propostas?compra=${idCompra}`) && (await p.locator(pr.abrirItem).count().catch(() => 0)) > 0;
    if (!jaAberta) await p.goto(pr.url(idCompra));
    const r = await Promise.race([
      p.locator(pr.abrirItem).first().waitFor({ state: 'visible', timeout: 30_000 }).then(() => 'ok'),
      p.waitForURL(/acesso-nao-autorizado|sso\.acesso\.gov\.br/, { timeout: 30_000 }).then(() => 'login'),
    ]).catch(() => 'tempo');
    if (r === 'login') throw new ErroAdaptador('A sessão do gov.br expirou: entre de novo no Chrome do robô.', 'login');
    if (r !== 'ok') {
      // Tela aberta mas sem itens: o captcha invisível recusou a carga com o robô conectado.
      const semItens = /cadastro-propostas/.test(p.url()) && (await p.locator('app-cadastro-propostas-itens').count().catch(() => 0)) > 0
        && (await p.locator(pr.blocoItem).count().catch(() => 0)) === 0;
      if (semItens) throw new ErroAdaptador('A tela de proposta abriu sem os itens.', 'itens_vazios');
      const motivo = (await p.locator('body').innerText().catch(() => '')).match(/prazo[^.]{0,80}encerrad[^.]*|n[aã]o est[aá] (mais )?dispon[ií]vel[^.]*/i)?.[0];
      throw new ErroAdaptador(motivo ? `O Compras.gov.br não abriu o cadastro da proposta: ${motivo}.` : 'A tela de cadastro de proposta do Compras.gov.br não carregou.', 'proposta');
    }
    this.idCompra = idCompra;
  }

  /** O termo e as declarações já foram respondidos pela pessoa? (o robô só lê) */
  async declaracoesPendentes() {
    const pr = this.sel.proposta;
    const p = this.pagina;
    const pendentes = [];
    const termo = p.locator(pr.termo).first();
    if ((await termo.count()) && !(await termo.evaluate((el) => el.classList.contains('p-checkbox-checked') || !!el.querySelector('.p-checkbox-box.p-highlight, input:checked')).catch(() => false))) {
      pendentes.push('o termo de aceite');
    }
    // Cada declaração é um par Sim/Não (data-test btn-declarar-sim-<x> / btn-declarar-nao-<x>).
    const grupos = await p.locator(pr.declaracao).count().catch(() => 0);
    for (let i = 0; i < grupos; i += 1) {
      const respondida = await p.locator(pr.declaracao).nth(i).evaluate((sim) => {
        const marcado = (el) => !!el && (el.classList.contains('p-radiobutton-checked') || !!el.querySelector('input:checked, .p-radiobutton-checked'));
        const chave = sim.getAttribute('data-test').replace('btn-declarar-sim-', '');
        return marcado(sim) || marcado(document.querySelector(`[data-test="btn-declarar-nao-${chave}"]`));
      }).catch(() => true);
      if (!respondida) pendentes.push(`a declaração ${i + 1}`);
    }
    return pendentes;
  }

  /**
   * Envio automático (a pessoa autorizou no LicitaHub): aceita o termo de aceitação e responde
   * "Não" nas declarações de desempate do art. 60 (o padrão de quem não tem esses programas).
   * Fecha a janela do termo que o portal abre ao marcar.
   */
  async marcarDeclaracoes() {
    const pr = this.sel.proposta;
    const p = this.pagina;
    const fecharModal = async () => {
      const modal = p.locator('modal-container');
      // Janela "Termo de aceitação das declarações" (modo automático, aceite autorizado): marca todas e confirma.
      if ((await modal.count()) && /Termo de aceita[cç][aã]o/i.test(await modal.first().innerText().catch(() => ''))) {
        const todas = modal.locator('#marcarTodas');
        if ((await todas.count()) && !(await todas.isChecked().catch(() => false))) await modal.locator('label[for=marcarTodas]').first().click().catch(() => {});
        await p.waitForTimeout(400);
        await modal.locator('button', { hasText: /^\s*Confirmar\s*$/ }).first().click().catch(() => {});
        await modal.first().waitFor({ state: 'detached', timeout: 5_000 }).catch(() => {});
      }
      if (await modal.count()) {
        await modal.locator('button', { hasText: /^\s*Fechar\s*$/ }).first().click().catch(() => {});
        await modal.first().waitFor({ state: 'detached', timeout: 5_000 }).catch(() => {});
      }
    };
    await fecharModal();
    const pend = await this.declaracoesPendentes();
    if (pend.includes('o termo de aceite')) {
      await p.locator(pr.termo).first().locator('input, .p-checkbox-box').first().click();
      await p.waitForTimeout(800);
      // Alguns pregões abrem o termo numa janela com "Confirmar" (aceite autorizado no modo automático).
      const ok = p.locator('modal-container button', { hasText: /^\s*Confirmar\s*$/ }).first();
      if (await ok.count()) {
        await ok.click().catch(() => {});
        await p.locator('modal-container').first().waitFor({ state: 'detached', timeout: 5_000 }).catch(() => {});
      }
      await fecharModal();
    }
    const grupos = await p.locator(pr.declaracao).count().catch(() => 0);
    if (grupos) {
      const cab = p.locator('button.header', { hasText: /desempate/i }).first();
      if ((await cab.count()) && !(await p.locator(pr.declaracao).first().isVisible().catch(() => false))) await cab.click().catch(() => {});
    }
    for (let i = 0; i < grupos; i += 1) {
      const chave = (await p.locator(pr.declaracao).nth(i).getAttribute('data-test')).replace('btn-declarar-sim-', '');
      const nao = p.locator(`[data-test="btn-declarar-nao-${chave}"]`);
      const marcado = await nao.evaluate((el) => el.classList.contains('p-radiobutton-checked') || !!el.querySelector('input:checked, .p-radiobutton-checked')).catch(() => false);
      const sim = await p.locator(pr.declaracao).nth(i).evaluate((el) => el.classList.contains('p-radiobutton-checked') || !!el.querySelector('input:checked, .p-radiobutton-checked')).catch(() => false);
      if (!marcado && !sim) { await nao.locator('input, .p-radiobutton-box').first().click(); await p.waitForTimeout(300); }
    }
    await fecharModal();
    return this.declaracoesPendentes();
  }

  /**
   * Preenche valor, marca e modelo de cada item SEM salvar e relê o que ficou nos campos.
   * itens: [{ numero, valorUnidades, valorTexto, marca, modelo }] (prepararEnvio, 2 casas).
   */
  async preencherProposta({ idCompra, itens, marcarTermo = false }) {
    if (!this.sel.proposta.blocoItem) throw new ErroAdaptador('O bloco de item da proposta do Compras.gov.br ainda não foi mapeado.', 'seletores_pendentes');
    await this.abrirCadastroProposta(idCompra);
    if (marcarTermo) await this.marcarDeclaracoes();
    const pr = this.sel.proposta;
    const lidos = [];
    for (const item of itens) {
      const bloco = await this.acharBloco(item.numero);
      if ((await bloco.count()) !== 1) throw new ErroAdaptador(`Não achei o item ${item.numero} na tela de proposta do Compras.gov.br. Nada foi salvo.`, 'proposta');
      const valor = bloco.locator(pr.valor);
      if (!(await valor.isVisible().catch(() => false))) await bloco.locator(pr.abrirItem).first().click();
      await valor.waitFor({ state: 'visible', timeout: 10_000 });
      // Máscara de moeda: só aceita tecla real. Limpa, digita e confere.
      const texto = reaisParaCampo(item.valorUnidades / 100);
      await valor.click();
      await valor.press('Control+a');
      await valor.press('Backspace');
      await valor.pressSequentially(texto, { delay: 40 });
      // Itens cadastrados como serviço não têm marca/modelo na tela: só preenche o que existir.
      if (await bloco.locator(pr.marca).count()) await bloco.locator(pr.marca).fill(String(item.marca || ''));
      if (item.modelo && (await bloco.locator(pr.modelo).count())) await bloco.locator(pr.modelo).fill(String(item.modelo));
      const lido = await this.lerItemProposta(bloco, item.numero);
      // Sem campo de marca/modelo no portal não há o que conferir: vale o que a proposta informa.
      if (!(await bloco.locator(pr.marca).count())) lido.marca = String(item.marca || '');
      if (!(await bloco.locator(pr.modelo).count())) lido.modelo = String(item.modelo || '');
      lidos.push(lido);
    }
    return { lidos, pendentes: await this.declaracoesPendentes() };
  }

  /** A lista de itens da proposta é paginada (10 por página): procura o item página a página. */
  async acharBloco(numero) {
    const p = this.pagina;
    let bloco = this.blocoDoItem(numero);
    if ((await bloco.count()) === 1) return bloco;
    const prox = p.locator('.p-paginator-next').first();
    if (!(await prox.count())) return bloco;
    const primeira = p.locator('.p-paginator-first:not(.p-disabled)').first();
    if (await primeira.count()) { await primeira.click(); await p.waitForTimeout(800); }
    for (let i = 0; i < 50; i += 1) {
      bloco = this.blocoDoItem(numero);
      if ((await bloco.count()) === 1) return bloco;
      if (await prox.evaluate((el) => el.classList.contains('p-disabled') || el.disabled)) break;
      await prox.click();
      await p.waitForTimeout(800);
    }
    return bloco;
  }

  async lerItemProposta(bloco, numero) {
    const pr = this.sel.proposta;
    const v = await bloco.locator(pr.valor).inputValue().catch(() => '');
    return {
      numero,
      valor: lerReais(v),
      marca: (await bloco.locator(pr.marca).inputValue().catch(() => '')).trim(),
      modelo: (await bloco.locator(pr.modelo).inputValue().catch(() => '')).trim(),
    };
  }

  /** Salva item a item (SÓ depois da confirmação da pessoa) e espera o "Meu valor (unitário)". */
  async salvarProposta({ itens }) {
    const pr = this.sel.proposta;
    const p = this.pagina;
    const pendentes = await this.declaracoesPendentes();
    if (pendentes.length) throw new ErroAdaptador(`Falta marcar ${pendentes.join(' e ')} no Chrome do robô (é decisão sua, o robô não marca). Nada foi salvo.`, 'declaracoes');
    const resultado = [];
    for (const item of itens) {
      const bloco = await this.acharBloco(item.numero);
      await bloco.locator(pr.salvar).first().click();
      const r = await Promise.race([
        bloco.locator(pr.sucesso).first().waitFor({ state: 'visible', timeout: 20_000 }).then(() => 'ok'),
        p.locator(pr.erro).first().waitFor({ state: 'visible', timeout: 20_000 }).then(() => 'erro'),
      ]).catch(() => 'tempo');
      const msg = r === 'erro' ? (await p.locator(pr.erro).first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim() : '';
      resultado.push({ numero: item.numero, ok: r === 'ok', texto: r === 'ok' ? 'Salvo.' : r === 'erro' ? `Recusado: ${msg}` : 'Sem confirmação do portal (confira).' });
      if (r !== 'ok') break; // para no primeiro problema: a pessoa confere antes de seguir
    }
    return resultado;
  }

  /** Relê a proposta gravada (recarrega a tela). */
  async lerPropostaCadastrada() {
    if (!this.idCompra) throw new ErroAdaptador('Abra o cadastro da proposta antes de conferir.', 'proposta');
    await this.abrirCadastroProposta(this.idCompra);
    const pr = this.sel.proposta;
    const blocos = this.pagina.locator(pr.blocoItem);
    const n = await blocos.count();
    const lidos = [];
    for (let i = 0; i < n; i += 1) {
      const texto = (await blocos.nth(i).innerText().catch(() => '')).replace(/\s+/g, ' ');
      const numero = (await blocos.nth(i).locator(pr.itemNumero).first().innerText().catch(() => '')).trim().match(/^\d+$/)?.[0];
      const valor = texto.match(/Meu valor \(unit[aá]rio\)\s*R?\$?\s*([\d.,]+)/i)?.[1];
      if (numero && valor) lidos.push({ numero, valor: lerReais(valor) });
    }
    return lidos;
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
