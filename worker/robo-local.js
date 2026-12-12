// ROBÔ LOCAL do Compras.gov.br: roda no computador do usuário.
//
// Por quê: o gov.br recusa qualquer login vindo do servidor (testado em 06/12/2026: senha,
// QR code e certificado A1, até com a pessoa digitando). Aqui o robô usa o "Chrome do robô"
// no PC da própria pessoa, onde ELA entra no gov.br (CPF e senha, QR code ou o certificado
// digital instalado no Windows). Nenhuma senha passa por aqui.
//
// Uso (um clique): LicitaHub-Robo.exe  ->  cole a chave do Robô Turbo 2.0 e aperte Enter.
// Ou no terminal: npm run robo-local -- <chave>
// O programa abre o Chrome do robô sozinho, espera o login no gov.br e acompanha a sala.
// Variáveis opcionais: LICITAHUB_URL (padrão https://usolicitahub.com.br), CHROME_ROBO_PORTA (9333).
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { ComprasnetAdapter } from './adaptadores/ComprasnetAdapter.js';
import { capturarSala, INTERVALO_CAPTURA_MS, modoCapturaLigado, deveCapturarFase, lerParaCaptura, salvarCapturaFase } from './captura-sala.js';
import { LINK_DOWNLOAD, VERSAO_ROBO_LOCAL } from './robo-local-protocolo.js';
import { criarLimitadorManual, esperaReentradaMs, pertoDaAbertura, normalizarFase } from './lance-regras.js';
import { formatoCodigo } from './pareamento.js';
import { criarRoboBll, INTERVALO_BLL_MS } from './robo-local-bll.js';

const URL_BASE = (process.env.LICITAHUB_URL || 'https://usolicitahub.com.br').replace(/\/$/, '');
const PORTA = Number(process.env.CHROME_ROBO_PORTA || 9333);
const INTERVALO_MS = 3_000;
const INTERVALO_LANCES_MS = 1_000; // dando lances: a sala é lida a cada segundo
const ESPERA_LOGIN_MS = 10_000;
const ESPERA_SALA_MS = 60_000;
const LOGIN_URL = 'https://www.comprasnet.gov.br/seguro/loginPortalUASG.asp';
const AREA_FORNECEDOR = 'https://www.comprasnet.gov.br/intro.htm';

const ESPERA_REDE_MS = 3_000; // internet caiu: tenta de novo logo (numa disputa, 60 s é tempo demais)
const INSTANCIA = randomBytes(8).toString('hex'); // esta execução do programa (um robô por sessão)
const PASTA = join(process.env.LOCALAPPDATA || '.', 'LicitaHub');
const ARQUIVO_LOG = join(PASTA, 'robo-local.log');
const PASTA_CAPTURAS = join(PASTA, 'capturas'); // SOMBRA: HTML sanitizado + imagem do item

/** Hora de capturar? Na 1ª leitura, quando a fase muda e a cada INTERVALO_CAPTURA_MS. */
export function deveCapturar(ultima, sala, agoraMs = Date.now()) {
  if (!sala) return false;
  if (!ultima) return true;
  if ((sala.fase ?? null) !== ultima.fase) return true;
  if (sala.leituraIncompleta && !ultima.incompleta) return true; // o caso que precisamos ver (C2)
  return agoraMs - ultima.em >= INTERVALO_CAPTURA_MS;
}

const agora = () => new Date().toLocaleTimeString('pt-BR');
const dizer = (t) => console.log(`[${agora()}] ${t}`);
/** Registro no PC (lances e propostas): sem senha, sem chave. */
function registrar(texto) {
  try { mkdirSync(PASTA, { recursive: true }); appendFileSync(ARQUIVO_LOG, `${new Date().toISOString()} ${texto}\n`); } catch { /* registro nunca derruba o robô */ }
}
/** Erros que encerram o robô (chave inválida, programa duplicado, versão velha). */
export const ehFatal = (e) => [401, 409, 426].includes(e?.status);
const esperar = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Converte a foto da sala do adaptador no formato que o servidor aceita (LeituraLocal). */
export function paraLeitura(sala, aviso = null, agoraMs = Date.now(), conexao = null) {
  return {
    fase: sala?.fase ?? null,
    faseTexto: sala?.faseTexto ? String(sala.faseTexto).slice(0, 120) : null,
    restanteMs: sala?.fimEm == null ? null : Math.max(0, Math.round(sala.fimEm - agoraMs)),
    lances: (sala?.lances || []).slice(0, 50).map((l) => ({ valor: l.valor, autor: String(l.autor || 'Concorrente').slice(0, 80), porte: l.porte || 'demais', nosso: !!l.nosso })),
    item: sala?.item?.item ?? null,
    intervaloMinimo: sala?.intervaloMinimo ?? null,
    leituraIncompleta: sala ? !!sala.leituraIncompleta : null,
    motivoLeitura: sala?.motivoLeitura ? String(sala.motivoLeitura).slice(0, 200) : null,
    textoBruto: sala?.textoBruto ? String(sala.textoBruto).slice(0, 200) : null,
    mensagens: (sala?.mensagens || []).filter((m) => m?.texto).slice(-20).map((m) => ({
      autor: String(m.autor || 'Pregoeiro').slice(0, 80),
      texto: String(m.item ? `${m.item}: ${m.texto}` : m.texto).slice(0, 1000),
      hora: m.hora ? String(m.hora).slice(0, 40) : null,
    })),
    aviso: aviso ? String(aviso).slice(0, 300) : null,
    conexao,
  };
}

const LIMITADOR_MANUAL = criarLimitadorManual();
const reaisTexto = (v) => Number(v).toFixed(2).replace('.', ',');

/**
 * Executa um lance mandado pelo LicitaHub, com a 4ª trava (aqui no PC): comando dentro da
 * validade, robô na sala, valor entre o piso e o teto. Qualquer dúvida: NÃO envia.
 */
export async function executarLance(adaptador, comando, { naSala, recebido, agora = Date.now, fencing = null, limitadorManual = LIMITADOR_MANUAL } = {}) {
  const centavos = (v) => Math.round(Number(v) * 100);
  // Etapa 5 (comando com token): fencing — comando de uma ponte mais antiga que a última vista é recusado.
  if (comando.token != null && fencing) {
    if (comando.token < fencing.maior) return { ok: false, erro: `token antigo (${comando.token} < ${fencing.maior}): comando de uma sessão anterior` };
    fencing.maior = comando.token;
  }
  if (!naSala) return { ok: false, erro: 'o robô ainda não está na sala' };
  // LANCE_MANUAL_V2 (opção local): lance manual confirmado vale 15 s no PC (o servidor ainda corta em 8 s).
  const manualV2 = process.env.LANCE_MANUAL_V2 === '1';
  // LANCE_MANUAL_V3 (opção local): comando marcado manual pelo servidor = regra única + 20/min + 15 s.
  const manualV3 = !!comando.manual && process.env.LANCE_MANUAL_V3 === '1';
  if (manualV3 && limitadorManual && !limitadorManual.tentar(agora())) return { ok: false, erro: 'limite de 20 lances manuais por minuto atingido' };
  const validade = manualV2 || manualV3 ? Math.max(Number(comando.validoPorMs) || 0, 15_000) : comando.validoPorMs;
  if (!(validade > 0) || agora() - recebido > validade) return { ok: false, erro: 'comando vencido (chegou atrasado)' };
  const v = centavos(comando.valor);
  if (!(v > 0) || comando.piso == null || comando.teto == null) return { ok: false, erro: 'comando sem valor, piso ou teto' };
  if (v < centavos(comando.piso) || v > centavos(comando.teto)) return { ok: false, erro: `trava: ${reaisTexto(comando.valor)} fora do piso/teto` };
  if (comando.item != null && adaptador.itemAlvo != null && String(comando.item) !== String(adaptador.itemAlvo)) return { ok: false, erro: `item ${comando.item} não é o desta sessão` };
  try {
    // Etapa 4: a dupla leitura só roda se o servidor pedir (flag ROBO_LEITURA_V2).
    const opcoes = {
      ...(comando.duplaLeitura ? { duplaLeitura: true, esperadoMelhor: comando.esperadoMelhor ?? null } : {}),
      ...(manualV3 ? { manual: true } : {}),
      ...(comando.token != null || manualV2 || manualV3 ? { piso: comando.piso, teto: comando.teto, passo: comando.passo ?? null } : {}),
    };
    await adaptador.placeBid(comando.valor, opcoes);
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: String(e.message || e).slice(0, 300) };
  }
}

/** Texto da área logada do Compras.gov.br? (sem login o portal volta para a tela de perfis/gov.br) */
export function pareceLogado(url, texto) {
  if (/sso\.acesso\.gov\.br|loginPortal|acesso-nao-autorizado/i.test(String(url))) return false;
  return /Área de Trabalho do Fornecedor|Compras eletrônicas|Sair/i.test(String(texto));
}

/** Onde o Chrome costuma estar no Windows. */
export function acharChrome(env = process.env, existe = existsSync) {
  const bases = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
  return bases.map((b) => join(b, 'Google', 'Chrome', 'Application', 'chrome.exe')).find((c) => existe(c)) || null;
}

async function api(chave, caminho, corpo) {
  let r;
  try {
    r = await fetch(`${URL_BASE}${caminho}`, {
      method: corpo ? 'POST' : 'GET',
      headers: { 'x-robo-local': chave, 'x-robo-versao': VERSAO_ROBO_LOCAL, 'x-robo-instancia': INSTANCIA, ...(corpo ? { 'content-type': 'application/json' } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    throw Object.assign(new Error(`Sem conexão com o LicitaHub (${e.cause?.code || e.name}). Confira a internet.`), { rede: true });
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.erro || `HTTP ${r.status}`), { status: r.status });
  return j;
}

function perguntar(texto) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((ok) => { rl.question(texto, (r) => { rl.close(); ok(r.trim()); }); });
}

/** Liga no Chrome do robô; se não estiver aberto, abre (perfil próprio, controle só nesta máquina). */
async function conectarChrome(chromium) {
  try { return await chromium.connectOverCDP(`http://127.0.0.1:${PORTA}`); } catch { /* abre abaixo */ }
  const exe = acharChrome();
  if (!exe) throw new Error('Não achei o Google Chrome neste computador. Instale o Chrome e abra o robô de novo.');
  const perfil = join(process.env.LOCALAPPDATA || '.', 'LicitaHub', 'chrome-robo');
  spawn(exe, [`--remote-debugging-port=${PORTA}`, '--remote-debugging-address=127.0.0.1', `--user-data-dir=${perfil}`, '--no-first-run', LOGIN_URL], { detached: true, stdio: 'ignore' }).unref();
  dizer('Abrindo o Chrome do robô...');
  for (let i = 0; i < 30; i += 1) {
    await esperar(1000);
    try { return await chromium.connectOverCDP(`http://127.0.0.1:${PORTA}`); } catch { /* ainda abrindo */ }
  }
  throw new Error('O Chrome do robô não respondeu. Feche todas as janelas dele e abra o robô de novo.');
}

/** Abas do Chrome do robô, lidas SEM conectar (endereço de depuração). */
async function abasSemConectar() {
  try { return (await (await fetch(`http://127.0.0.1:${PORTA}/json/list`)).json()).filter((a) => a.type === 'page'); } catch { return []; }
}

/** Solta o Chrome (desconecta o robô; o Chrome continua aberto). */
async function soltar(pagina) {
  await pagina?.context()?.browser()?.close().catch(() => {});
}

/** Recarrega uma aba sem o robô conectado (só o comando de recarregar, por fora). */
export async function recarregarSemConectar(padrao) {
  const aba = (await abasSemConectar()).find((a) => padrao.test(a.url));
  if (!aba?.webSocketDebuggerUrl) return false;
  await new Promise((resolver) => {
    const ws = new WebSocket(aba.webSocketDebuggerUrl);
    const fim = () => { try { ws.close(); } catch { /* já fechou */ } resolver(); };
    ws.onopen = () => { ws.send(JSON.stringify({ id: 1, method: 'Page.reload', params: {} })); setTimeout(fim, 500); };
    ws.onerror = fim;
  });
  return true;
}

/** Pelas abas (sem conectar): já passou do login do gov.br e está no Compras.gov.br? */
export function abasLogadas(abas) {
  const urls = abas.map((a) => String(a.url));
  if (urls.some((u) => /sso\.acesso\.gov\.br|loginPortal|acesso-nao-autorizado/i.test(u))) return false;
  return urls.some((u) => /comprasnet\.gov\.br\/(intro|main|seguro\/(?!loginPortal)|assinadas)|cnetmobile\.estaleiro\.serpro\.gov\.br\/comprasnet-web\/seguro\//i.test(u));
}

/**
 * Espera a pessoa entrar no gov.br no Chrome do robô e devolve a aba (talvez nova).
 * O captcha do gov.br recusa o login quando há um programa conectado ao Chrome: por isso o
 * robô SOLTA o Chrome durante o login e só volta a conectar depois.
 */
async function esperarLogin(pagina, chave, { proposta = false } = {}) {
  if (!/comprasnet\.gov\.br|cnetmobile|sso\.acesso\.gov\.br/.test(pagina.url())) await pagina.goto(AREA_FORNECEDOR, { waitUntil: 'domcontentloaded' }).catch(() => {});
  const textoDe = async (pg) => (await Promise.all(pg.frames().map((f) => f.locator('body').innerText({ timeout: 5000 }).catch(() => '')))).join(' ');
  if (pareceLogado(pagina.url(), await textoDe(pagina))) { dizer('gov.br: logado.'); return pagina; }
  if (!/sso\.acesso\.gov\.br|loginPortal/.test(pagina.url())) await pagina.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await pagina.bringToFront().catch(() => {});
  dizer('Entre no gov.br na janela do Chrome do robô (Fornecedor -> Entrar com Gov.br).');
  dizer('Pode usar o QR code do app gov.br, CPF e senha ou "Seu certificado digital". O robô fica desligado do Chrome até você entrar.');
  await soltar(pagina);
  for (;;) {
    await esperar(ESPERA_LOGIN_MS);
    if (!proposta) await api(chave, '/api/robo-local/leitura', paraLeitura(null, null, Date.now(), 'sem_login')).catch((e) => { if (ehFatal(e)) throw e; });
    else await api(chave, '/api/robo-local/tarefa').catch((e) => { if (ehFatal(e)) throw e; }); // tarefa ainda vale?
    const abas = await abasSemConectar();
    if (!abas.length) throw new Error('O Chrome do robô foi fechado durante o login. Abra o robô de novo.');
    if (!abasLogadas(abas)) continue;
    await esperar(2_000); // deixa a área do fornecedor terminar de abrir
    const nova = await abrirChromeDoRobo();
    if (pareceLogado(nova.url(), await textoDe(nova))) { dizer('gov.br: logado.'); return nova; }
    await soltar(nova); // ainda não: solta de novo e espera
  }
}

/** Abre o Chrome do robô e devolve uma aba do Compras.gov.br (ou nova). */
async function abrirChromeDoRobo() {
  const { chromium } = await import('playwright-core');
  const navegador = await conectarChrome(chromium);
  const contexto = navegador.contexts()[0];
  // Pop-ups de aviso do Compras.gov.br (popup.asp) não servem: prefere a aba principal.
  const abas = contexto.pages().filter((p) => !/\/popup\//i.test(p.url()));
  return abas.find((p) => /cnetmobile/.test(p.url())) || abas.find((p) => /comprasnet\.gov\.br|sso\.acesso/.test(p.url())) || abas[0] || await contexto.newPage();
}

/**
 * BLL (Etapa C): lê a sala na aba da BLL do Chrome do robô (a pessoa entra na BLL e abre a sala) e
 * faz o lance COM CONFIRMAÇÃO digitado nesta janela. O robô nunca digita a senha nem abre outro navegador.
 */
async function modoBll(info, chave) {
  const { chromium } = await import('playwright-core');
  const navegador = await conectarChrome(chromium);
  const contexto = navegador.contexts()[0];
  if (!contexto.pages().some((p) => /bllcompras\.com/i.test(p.url()))) {
    const nova = await contexto.newPage();
    await nova.goto('https://bllcompras.com/Home/Login', { waitUntil: 'domcontentloaded' }).catch(() => {});
    dizer('Abri a BLL no Chrome do robô: entre VOCÊ (perfil OPERADOR) e abra a sala do pregão. O robô não digita a senha.');
  }
  // Uma entrada só: a resposta de "Confirmar? (s/n)" ou um comando (valor, "auto", "p").
  const rl = createInterface({ input: process.stdin });
  let pendente = null;
  const perguntarBll = (texto) => new Promise((r) => { process.stdout.write(texto); pendente = r; });
  const robo = criarRoboBll({
    info, dizer, registrar, perguntar: perguntarBll, paraLeitura,
    paginas: async () => contexto.pages(),
    api: (caminho, corpo) => api(chave, caminho, corpo),
    captura: { ler: lerParaCaptura, deve: deveCapturarFase, salvar: (o) => salvarCapturaFase({ ...o, pasta: PASTA_CAPTURAS }) },
  });
  rl.on('line', (linha) => {
    if (pendente) { const r = pendente; pendente = null; r(linha); return; }
    robo.digitar(linha).catch((e) => dizer(`Aviso: ${e.message}`));
  });
  dizer(`BLL · pregão ${info.pregao} · lote ${info.lote || '1'} · lance ${process.env.BLL_LANCE === '1' ? 'LIGADO (com confirmação)' : 'DESLIGADO (só leitura)'} · automático ${process.env.BLL_AUTO === '1' ? 'permitido (ligue com "auto")' : 'DESLIGADO'}.`);
  for (;;) {
    try {
      await robo.ciclo();
    } catch (e) {
      if (e.status === 401) { dizer('A sessão foi encerrada no LicitaHub. Robô parado.'); break; }
      if (ehFatal(e)) throw e;
      if (e.rede) dizer(`${e.message} Tentando de novo.`);
      else dizer(`Aviso: ${e.message}`);
    }
    await esperar(INTERVALO_BLL_MS);
  }
  rl.close();
}

/**
 * PROPOSTA DA BLL (1.7.1, BLL_PROPOSTA=1): a pessoa entra na BLL no Chrome do robô e abre a tela de
 * Proposta do processo; o robô confere os campos, preenche valor/marca/modelo vindos do LicitaHub e
 * PARA. ME/EPP → Salvar → declarações são da pessoa. Depois do Enter, relê e confere campo a campo.
 */
async function modoPropostaBll(chave, t) {
  const { propostaBllNoPc } = await import('./bll-proposta-pc.js');
  const { SELETORES } = await import('./adaptadores/seletores.js');
  const sel = SELETORES.bll.proposta;
  dizer(`Proposta ${t.numero} · BLL · ${t.itens.length} lote(s) · preenchimento ${process.env.BLL_PROPOSTA === '1' ? 'LIGADO (sem Salvar)' : 'DESLIGADO'}.`);
  const evento = (corpo) => api(chave, '/api/robo-local/tarefa', corpo);
  const { chromium } = await import('playwright-core');
  const navegador = await conectarChrome(chromium);
  const contexto = navegador.contexts()[0];
  const acharTela = async () => {
    for (const p of contexto.pages()) {
      if (!/bllcompras\.com/i.test(p.url())) continue;
      if (await p.locator(sel.linhaItem).count().catch(() => 0)) return p;
    }
    return null;
  };
  let pagina = await acharTela();
  if (!pagina && !contexto.pages().some((p) => /bllcompras\.com/i.test(p.url()))) {
    const nova = await contexto.newPage();
    await nova.goto('https://bllcompras.com/Home/Login', { waitUntil: 'domcontentloaded' }).catch(() => {});
  }
  if (!pagina) dizer('Entre VOCÊ na BLL neste Chrome e abra a tela de Proposta do processo. Esperando...');
  while (!pagina) { await esperar(3_000); pagina = await acharTela(); }
  const rl = createInterface({ input: process.stdin });
  const esperarSalvo = () => new Promise((r) => { process.stdout.write('Depois de clicar ME/EPP → Salvar → declarações, aperte Enter aqui para o robô conferir: '); rl.once('line', () => r()); });
  const recarregar = async () => { await pagina.reload({ waitUntil: 'domcontentloaded' }); await pagina.locator(sel.linhaItem).first().waitFor({ state: 'attached', timeout: 60_000 }); };
  try {
    await evento({ evento: 'preenchendo' }).catch(() => {});
    const itens = t.itens.map((i) => ({ lote: i.lote || i.numero, valor: i.valor, marca: i.marca, modelo: i.modelo }));
    const perguntarLinha = (texto) => new Promise((ok) => { process.stdout.write(texto); rl.once('line', ok); });
    dizer(`Lotes marcados no LicitaHub: ${itens.map((i) => i.lote).join(', ')}.`);
    const r = await propostaBllNoPc({ pagina, itens, sel, dizer, esperarSalvo, recarregar, evento, perguntar: perguntarLinha });
    registrar(`proposta BLL ${t.numero}: ${r.estado}`);
    if (r.estado === 'campos_divergentes') await evento({ evento: 'falhou', erro: 'A tela de proposta da BLL não bateu com o mapa: nada foi preenchido.' }).catch(() => {});
  } catch (e) {
    if (e.status === 401) { dizer('A tarefa foi cancelada ou expirou no LicitaHub.'); return; }
    if (ehFatal(e)) throw e;
    dizer(`Problema: ${e.message}`);
    await evento({ evento: 'falhou', erro: String(e.message).slice(0, 400) }).catch(() => {});
  } finally { rl.close(); }
}

/**
 * PROPOSTA (chave pr_...): preenche os campos, PARA, espera a confirmação no LicitaHub e só
 * então salva. Termo e declarações: a pessoa marca no Chrome do robô (o robô só confere).
 */
async function modoProposta(chave) {
  let t = await api(chave, '/api/robo-local/tarefa');
  if (t.tipo === 'proposta_bll') return modoPropostaBll(chave, t);
  dizer(`Proposta ${t.numero} · pregão ${t.pregao} · ${t.itens.length} item(ns).`);
  let pagina = await abrirChromeDoRobo();
  const adaptador = new ComprasnetAdapter({ credencial: null, log: { info: dizer, aviso: dizer } });
  adaptador.pagina = pagina;
  const evento = (corpo) => api(chave, '/api/robo-local/tarefa', corpo);
  try {
    pagina = await esperarLogin(pagina, chave, { proposta: true });
    adaptador.pagina = pagina;
    if (['aguardando_robo', 'preenchendo'].includes(t.estado)) {
      await evento({ evento: 'preenchendo' });
      dizer('Preenchendo a proposta (nada é salvo ainda)...');
      let preenchido = null;
      for (let tentativa = 1; !preenchido; tentativa += 1) {
        try {
          preenchido = await adaptador.preencherProposta({ idCompra: t.idCompra, itens: t.itens, marcarTermo: !!t.automatico });
        } catch (e) {
          // Itens vazios: o captcha invisível do portal recusou a carga com o robô conectado.
          // Solta o Chrome, recarrega a tela por fora e conecta de novo (até 3 vezes).
          if (e.codigo !== 'itens_vazios' || tentativa >= 3) throw e;
          dizer('A lista de itens veio vazia: recarregando a tela com o robô desligado do Chrome...');
          await soltar(pagina);
          await recarregarSemConectar(/cadastro-propostas/);
          await esperar(12_000);
          pagina = await abrirChromeDoRobo();
          adaptador.pagina = pagina;
        }
      }
      const { lidos, pendentes } = preenchido;
      await evento({ evento: 'preenchido', lidos, pendentes });
      dizer('Preenchido. Confira o resumo no LicitaHub e confirme lá para o robô salvar.');
      if (pendentes.length) dizer(`Antes de confirmar, marque no Chrome do robô: ${pendentes.join(', ')}.`);
    }
    // Espera a confirmação (ou o cancelamento) no LicitaHub.
    for (;;) {
      t = await api(chave, '/api/robo-local/tarefa');
      if (t.estado === 'confirmado') break;
      if (t.estado !== 'preenchido') throw new Error(`A tarefa mudou para "${t.estado}" no LicitaHub. Nada foi salvo.`);
      await esperar(2_000);
    }
    await evento({ evento: 'salvando' });
    dizer('Confirmado no LicitaHub. Salvando no Compras.gov.br...');
    const resultado = await adaptador.salvarProposta({ itens: t.itens });
    const lidos = await adaptador.lerPropostaCadastrada().catch(() => []);
    await evento({ evento: 'concluido', resultado, lidos });
    for (const r of resultado) { dizer(`Item ${r.numero}: ${r.texto}`); registrar(`proposta ${t.numero} pregão ${t.pregao} item ${r.numero}: ${r.ok ? 'salvo' : r.texto}`); }
    dizer('Pronto. Confira o resultado no LicitaHub.');
  } catch (e) {
    if (e.status === 401) { dizer('A tarefa foi cancelada ou expirou no LicitaHub. Nada mais será feito.'); return; }
    if (ehFatal(e)) throw e;
    registrar(`proposta ${t.numero}: falhou (${e.message})`);
    dizer(`Problema: ${e.message}`);
    await evento({ evento: 'falhou', erro: String(e.message).slice(0, 400), codigo: e.codigo }).catch(() => {});
  }
}

/**
 * MANTER LOGADO ("manter" no lugar da chave): o Chrome do robô guarda o login do gov.br no perfil
 * próprio; este modo deixa ele aberto e recarrega a área do fornecedor a cada 10 min, por fora
 * (sem conectar o robô), para a sessão não expirar por inatividade. Se o gov.br pedir login de
 * novo, avisa e espera a pessoa entrar uma vez.
 */
export const RENOVAR_MS = 10 * 60_000;
async function manterLogado() {
  let pagina = await abrirChromeDoRobo();
  if (!/comprasnet\.gov\.br|cnetmobile/.test(pagina.url())) await pagina.goto(AREA_FORNECEDOR, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await esperar(3_000);
  await soltar(pagina);
  dizer('Manter logado: deixe esta janela e o Chrome do robô abertos. A sessão do gov.br é renovada a cada 10 min.');
  for (;;) {
    const abas = await abasSemConectar();
    if (!abas.length) { dizer('O Chrome do robô foi fechado. Abrindo de novo...'); pagina = await abrirChromeDoRobo(); await soltar(pagina); continue; }
    if (abasLogadas(abas)) {
      await recarregarSemConectar(/comprasnet\.gov\.br|cnetmobile/);
      dizer(`gov.br: logado (renovado às ${new Date().toLocaleTimeString('pt-BR')}).`);
    } else dizer('gov.br pediu login de novo: entre uma vez no Chrome do robô. O robô continua esperando.');
    await esperar(RENOVAR_MS);
  }
}

/**
 * Lance de EMERGÊNCIA (oficial, pós-83/2026): 1 lance, no Chrome do robô já logado e NA SALA,
 * pelo MESMO caminho do lance manual V3 (regra única, dupla leitura, toast, resultado relido).
 * Uso: LicitaHub-Robo.exe emergencia <compra> <item> <valor> <piso> <teto> [--seco]
 * Pede "SIM" digitado antes do clique (a menos de --seco, que confere tudo e não clica).
 * Sem retentativa, sem loop. Registro local em robo-local.log (sem dados pessoais).
 */
export async function lanceEmergencia(args, { chromium: cr = null, perguntarFn = perguntar } = {}) {
  const [compra, item, valorTxt, pisoTxt, tetoTxt] = args;
  const seco = args.includes('--seco');
  const valor = Number(String(valorTxt).replace(',', '.'));
  const piso = Number(String(pisoTxt).replace(',', '.')); const teto = Number(String(tetoTxt).replace(',', '.'));
  if (!/^\d{6,20}$/.test(String(compra || '')) || !item || !(valor > 0) || !(piso > 0) || !(teto > 0)) throw new Error('Uso: emergencia <compra> <item> <valor> <piso> <teto> [--seco]');
  process.env.LANCE_MANUAL_V3 = '1';
  const chromium = cr || (await import('playwright-core')).chromium;
  const nav = await chromium.connectOverCDP(`http://127.0.0.1:${PORTA}`);
  const pagina = nav.contexts().flatMap((x) => x.pages()).find((pg) => pg.url().includes(`disputa?compra=${compra}`));
  if (!pagina) { await nav.close().catch(() => {}); throw new Error(`A sala da compra ${compra} não está aberta no Chrome do robô.`); }
  const ad = new ComprasnetAdapter({ credencial: null, log: { info: dizer, aviso: dizer } });
  Object.assign(ad, { pagina, itemAlvo: String(item) });
  const passo = Number(String((await pagina.locator('text=/Intervalo m[ií]nimo entre lances/').first().innerText().catch(() => '')).match(/\d+,\d+/)?.[0] || '0,01').replace(',', '.')) || 0.01;
  try {
    const r0 = await ad.conferirManualV3(valor, { piso, teto, passo });
    dizer(`Conferido: ${r0.motivo}`);
    if (seco) { dizer('(seco) tudo conferido: NADA clicado.'); return { ok: true, seco: true }; }
    const sim = await perguntarFn(`Enviar lance de R$ ${reaisTexto(valor)} no item ${item}? Digite SIM: `);
    if (sim !== 'SIM') { dizer('Cancelado: nada enviado.'); return { ok: false, cancelado: true }; }
    const r = await executarLance(ad, { valor, piso, teto, item: String(item), validoPorMs: 15_000, manual: true, passo }, { naSala: true, recebido: Date.now(), limitadorManual: criarLimitadorManual() });
    const tempos = ad.ultimosTempos ? ` [ms: ${Object.entries(ad.ultimosTempos).map(([k, v]) => `${k}=${v}`).join(' ')}]` : '';
    dizer((r.ok ? `✅ ACEITO: R$ ${reaisTexto(valor)} consta na sala.` : `❌ NÃO enviado/aceito: ${r.erro}`) + tempos);
    registrar(`EMERGÊNCIA compra ${compra} item ${item}: R$ ${reaisTexto(valor)} ${r.ok ? 'ACEITO' : `não (${r.erro})`}${tempos}`);
    return r;
  } finally { await nav.close().catch(() => {}); } // só desconecta; o Chrome do robô continua aberto
}

/**
 * 5b: lê o canal SSE de comandos e chama tratar(comando) para cada um, em ordem.
 * Devolve (ou lança) quando o canal cai; o chamador volta para o polling.
 */
export async function ouvirComandosPush(chave, tratar, vivo = () => true, chamar = fetch, base = URL_BASE) {
  const r = await chamar(`${base}/api/robo-local/comandos/stream`, { headers: { 'x-robo-local': chave, 'x-robo-versao': VERSAO_ROBO_LOCAL, 'x-robo-instancia': INSTANCIA, accept: 'text/event-stream' } });
  if (!r.ok || !r.body) return `indisponível (HTTP ${r.status})`;
  const leitor = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  try {
  while (vivo()) {
    const { value, done } = await Promise.race([leitor.read(), new Promise((_, f) => { setTimeout(() => f(new Error('sem sinal há 40 s')), 40_000); })]);
    if (done) return 'servidor fechou o canal';
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const bloco = buf.slice(0, i); buf = buf.slice(i + 2);
      const evento = /^event: ?(.*)$/m.exec(bloco)?.[1];
      const dados = /^data: ?(.*)$/m.exec(bloco)?.[1];
      if (evento === 'comando' && dados) await tratar(JSON.parse(dados));
    }
  }
  return 'parado';
  } finally { await leitor.cancel().catch(() => {}); }
}

/** Etapa G: troca o código curto pela chave da sessão (a chave nunca aparece na tela). */
export async function trocarCodigoPorChave(codigo, chamar = fetch) {
  const r = await chamar(`${URL_BASE}/api/robo-local/parear`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-robo-versao': VERSAO_ROBO_LOCAL }, body: JSON.stringify({ codigo: String(codigo).toUpperCase().replace(/[\s-]/g, '') }), signal: AbortSignal.timeout(30_000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.chave) throw new Error(j.erro || `Código não aceito (HTTP ${r.status}). Gere outro na tela do LicitaHub.`);
  dizer('Código aceito: robô pareado com a sessão.');
  return j.chave;
}

async function principal() {
  console.log(`=== LicitaHub Robô · Compras.gov.br e BLL · versão ${VERSAO_ROBO_LOCAL}${process.env.LANCE_MANUAL_V2 === "1" ? " · LANCE_MANUAL_V2 ligado" : ""}${process.env.LANCE_MANUAL_V3 === "1" ? " · LANCE_MANUAL_V3 ligado" : ""}${process.env.MODO_CAPTURA === "1" ? " · MODO_CAPTURA (só SOMBRA)" : ""} ===\n`);
  let chave = process.argv[2] || process.env.ROBO_LOCAL_CHAVE;
  if (!chave) chave = await perguntar('Digite o CÓDIGO de 6 letras da tela do LicitaHub (ou cole a chave) e aperte Enter: ');
  // Etapa G: código curto (2 min, 1 uso) -> a chave vem direto do servidor, sem área de transferência.
  if (formatoCodigo(chave)) chave = await trocarCodigoPorChave(chave);
  if (!chave) throw new Error('Sem a chave não dá para começar. Copie a chave no LicitaHub.');
  if (chave.startsWith('pr_')) return modoProposta(chave);
  if (chave === 'manter') return manterLogado();
  if (chave === 'emergencia') return lanceEmergencia(process.argv.slice(3));
  if (chave === 'ensaio-proposta-bll') {
    const { ensaioPropostaBll } = await import('./ensaio-bll-proposta.js');
    const { chromium } = await import('playwright-core');
    dizer('ENSAIO da PROPOSTA da BLL (tela SIMULADA, Chrome SEM rede, o robô nunca clica Salvar)...');
    const r = await ensaioPropostaBll({ dizer, chromium, executablePath: acharChrome() || undefined });
    if (!r.passou) throw new Error('Ensaio da proposta BLL REPROVADO.');
    dizer(`Ensaio da proposta BLL APROVADO: ${r.cenarios.length}/${r.cenarios.length}, Salvar clicado pelo robô: 0.`);
    return;
  }
  if (chave === 'ensaio-bll') {
    // Ensaio da BLL: sala SIMULADA (HIPOTÉTICA), sem rede, sem portal, sem Chrome: 0 lances reais.
    const { ensaioBll } = await import('./ensaio-bll.js');
    dizer('ENSAIO da BLL no simulador (lance com confirmação, prova, captcha, logout, fases, automático até o piso)...');
    const r = await ensaioBll({ dizer });
    for (const c of r.cenarios) dizer(`${c.ok ? '✅' : '❌'} ${c.nome}${c.ok ? '' : ` — ${c.erro}`}`);
    if (!r.passou) throw new Error('Ensaio da BLL REPROVADO.');
    dizer(`Ensaio da BLL APROVADO: ${r.cenarios.length}/${r.cenarios.length} cenários, ${r.lancesReais} lances reais.`);
    return;
  }
  if (chave === 'ensaio') {
    // Ensaio de SOMBRA: sala simulada, sem rede, sem portal, sem Chrome.
    const { ensaioSombra } = await import('./ensaio-sombra.js');
    dizer('ENSAIO de SOMBRA (sala simulada, nada sai deste PC)...');
    const r = await ensaioSombra({ dizer });
    dizer(`Resultado: ${JSON.stringify(r)}`);
    if (!r.passou) throw new Error('Ensaio de SOMBRA REPROVADO.');
    dizer('Ensaio de SOMBRA APROVADO: leu, decidiu, registrou e não enviou nada.');
    const { ensaioLances } = await import('./ensaio-sombra.js');
    dizer('\nENSAIO de LANCES no simulador (dupla leitura, watchdog, layout, faixa; clique SIMULADO, nada sai deste PC)...');
    const r2 = await ensaioLances({ dizer });
    dizer(`Resultado: ${JSON.stringify(r2)}`);
    if (!r2.passou) throw new Error('Ensaio de LANCES REPROVADO.');
    dizer('Ensaio de LANCES APROVADO: decidiu, a dupla leitura barrou a divergência, watchdog/layout/faixa alertaram e 0 lances foram enviados ao portal.');
    // Pós-83/2026: lance manual V3 com o adaptador REAL numa sala simulada (Chrome sem rede).
    const { ensaioLancesV3 } = await import('./ensaio-lances-v3.js');
    const { chromium } = await import('playwright-core');
    dizer('\nENSAIO do LANCE MANUAL V3 (intermediário, cobre-melhor, aleatório, overlay, intervalo, piso, fechada 1x, reentrada; Chrome SEM rede)...');
    const r3 = await ensaioLancesV3({ dizer, chromium, executablePath: acharChrome() || undefined });
    if (r3.medida) dizer(`Tempo do lance no simulador: antes ${(r3.medida.antesV2.ms / 1000).toFixed(1)} s × depois ${(r3.medida.depoisV3.ms / 1000).toFixed(1)} s.`);
    if (!r3.passou) throw new Error('Ensaio do LANCE MANUAL V3 REPROVADO.');
    dizer(`Ensaio do LANCE MANUAL V3 APROVADO: ${r3.resultados.length}/${r3.resultados.length} cenários, 0 lances reais (${r3.requisicoesBloqueadas} requisições bloqueadas).`);
    return;
  }
  // Sem sessão conectada agora (503): espera alguém conectar o item na tela, em vez de fechar.
  let info;
  for (;;) {
    try { info = await api(chave, '/api/robo-local/sessao'); break; } catch (e) {
      if (e.status !== 503 && !e.rede) throw e;
      dizer(`${e.message} Tentando de novo em 15 s.`);
      await esperar(15_000);
    }
  }
  if (info.portal === 'bll') return modoBll(info, chave);
  if (info.portal !== 'comprasnet') throw new Error(`Esta sessão é do portal ${info.portal}: o robô local só atende o Compras.gov.br e a BLL.`);
  const lances = info.modo === 'lances';
  dizer(`Sessão ${info.sessao_id.slice(0, 8)} · pregão ${info.pregao}${info.lote ? ` · item ${info.lote}` : ''} · ${lances ? 'DANDO LANCES (decididos pelo LicitaHub, com piso e teto conferidos aqui também)' : 'só acompanhando'}.`);

  let pagina = await abrirChromeDoRobo();
  const adaptador = new ComprasnetAdapter({ credencial: null, log: { info: dizer, aviso: dizer } });
  adaptador.pagina = pagina; // usa o Chrome da pessoa (ela faz o login): sem abrir() nem login()
  /** Chrome do robô fechado ou travado: reabre (o login do gov.br fica salvo no perfil do robô). */
  const garantirChrome = async () => {
    if (!pagina.isClosed() && pagina.context().browser()?.isConnected() !== false) return;
    dizer('O Chrome do robô foi fechado. Abrindo de novo...');
    pagina = await abrirChromeDoRobo();
    adaptador.pagina = pagina;
    naSala = false;
  };

  // Uma coisa por vez na página: leitura da sala e lance nunca se atropelam.
  let vez = Promise.resolve();
  const naVez = (fn) => { const r = vez.then(fn, fn); vez = r.catch(() => {}); return r; };

  let naSala = false;
  let falhasSeguidas = 0;
  const fasesCapturadas = new Set(); // modo captura: o que já foi salvo neste pregão
  const reentradas = [];
  let ativo = true;
  let avisouSemSessao = false;
  let ultimaCaptura = null;
  const fencing = { maior: 0 }; // Etapa 5: maior token de comando já visto neste robô
  if (lances) {
    const tratar = async (comando) => {
        const recebido = Date.now();
        const r = await naVez(() => executarLance(adaptador, comando, { naSala, recebido, fencing }));
        const tempos = adaptador.ultimosTempos ? ` [tempos ms: ${Object.entries(adaptador.ultimosTempos).map(([k, v]) => `${k}=${v}`).join(' ')}; fila=${Date.now() - recebido - (adaptador.ultimosTempos.total || 0)}]` : '';
        dizer((r.ok ? `Lance de R$ ${reaisTexto(comando.valor)} enviado.` : `Lance de R$ ${reaisTexto(comando.valor)} NÃO enviado: ${r.erro}`) + tempos);
        registrar(`pregão ${info.pregao} item ${comando.item ?? '-'}: lance R$ ${reaisTexto(comando.valor)} ${r.ok ? 'ENVIADO' : `não enviado (${r.erro})`}`);
        await api(chave, '/api/robo-local/comando', { id: comando.id, ok: r.ok, erro: r.erro || null }).catch(() => {});
    };
    (async () => {
      // 5b (LANCE_PUSH=1 no PC + ROBO_PUSH=1 no servidor): canal SSE; se cair ou estiver desligado,
      // volta sozinho para o polling por 60 s e tenta o canal de novo.
      const push = process.env.LANCE_PUSH === '1';
      let pushDe = 0;
      while (ativo) {
        if (push && Date.now() >= pushDe) {
          const motivo = await ouvirComandosPush(chave, tratar, () => ativo).catch((e) => e.message);
          if (!ativo) break;
          dizer(`Canal push: ${motivo || 'fechou'}. Usando o polling por 60 s.`);
          pushDe = Date.now() + 60_000;
        }
        let comando = null;
        try {
          ({ comando } = await api(chave, '/api/robo-local/comando?espera=20000'));
        } catch (e) {
          if (ehFatal(e)) { ativo = false; break; }
          await esperar(2_000);
          continue;
        }
        if (comando) await tratar(comando);
      }
    })();
  }

  for (;;) {
    try {
      await garantirChrome();
      if (!naSala) {
        pagina = await esperarLogin(pagina, chave);
        adaptador.pagina = pagina;
        await adaptador.joinAuctionRoom({ pregao: info.pregao, lote: info.lote });
        naSala = true;
        falhasSeguidas = 0;
        dizer('Na sala. Mandando leituras ao LicitaHub... (deixe esta janela e o Chrome do robô abertos)');
      }
      if (/acesso-nao-autorizado|sso\.acesso\.gov\.br/.test(pagina.url())) throw Object.assign(new Error('A sessão do gov.br expirou: entre de novo no Chrome do robô.'), { codigo: 'login' });
      const sala = await naVez(() => adaptador.lerSala());
      await api(chave, '/api/robo-local/leitura', paraLeitura(sala, null, Date.now(), 'na_sala'));
      // SOMBRA: guarda capturas sanitizadas da sala (fixture real da fase aberta).
      // Também com lances quando nenhum seletor casou (layout mudou): captura sanitizada, só no PC.
      if ((!lances || /nenhum item lido na tela/i.test(sala.motivoLeitura || '')) && deveCapturar(ultimaCaptura, sala)) {
        ultimaCaptura = { em: Date.now(), fase: sala.fase ?? null, incompleta: !!sala.leituraIncompleta };
        const salvo = await naVez(() => capturarSala(pagina, { linhaItem: adaptador.sel.sala.linhaItem, item: info.lote, fase: sala.fase, pasta: PASTA_CAPTURAS, imagem: !lances && !!info.captura_imagem })).catch(() => null);
        if (salvo) dizer(`Captura da sala salva (sem dados pessoais): ${salvo}.html`);
      }
      // Modo captura (MODO_CAPTURA=1, só SOMBRA): página inteira sanitizada 1x por fase + mapa dos alvos.
      if (!lances && modoCapturaLigado()) {
        const lida = await naVez(() => lerParaCaptura(pagina)).catch(() => null);
        const chaves = lida ? deveCapturarFase(fasesCapturadas, normalizarFase(sala.fase, sala.faseTexto), lida.texto) : [];
        if (chaves.length) {
          const base = salvarCapturaFase({ lida, chaves, pasta: PASTA_CAPTURAS, item: info.lote });
          if (base) { chaves.forEach((k) => fasesCapturadas.add(k)); dizer(`📸 Captura de fase (${chaves.join(', ')}) salva sem dados pessoais: ${base}.html`); }
        }
      }
      if (avisouSemSessao) { dizer('Sessão encontrada: seguindo na sala.'); avisouSemSessao = false; }
      await esperar(lances ? INTERVALO_LANCES_MS : INTERVALO_MS);
    } catch (e) {
      if (e.status === 401) { ativo = false; dizer('A sessão foi encerrada no LicitaHub. Robô local parado.'); break; }
      if (ehFatal(e)) { ativo = false; throw e; }
      if (e.rede) { dizer(`${e.message} Tentando de novo em ${ESPERA_REDE_MS / 1000} s.`); await esperar(ESPERA_REDE_MS); continue; } // a sala continua aberta
      // Sem sessão no LicitaHub (alguém parou/reconectou o item): continua NA SALA e procura a
      // sessão nova a cada 3 s. Antes saía da sala e esperava 60 s, e o item fechou nesse meio
      // tempo (09/12/2026, prorrogação).
      if (e.status === 503 || e.codigo === 'sem_sessao') {
        if (!avisouSemSessao) { dizer(`Aviso: ${e.message} Procurando a sessão a cada 3 s, sem sair da sala.`); avisouSemSessao = true; }
        await esperar(3_000); continue;
      }
      naSala = false;
      // LANCE_MANUAL_V3: volta em 5–10 s (jitter, máx. 10/min) em vez de 60 s (83/2026: ~60 s fora após um toast).
      const v3 = process.env.LANCE_MANUAL_V3 === '1';
      if (v3) { reentradas.push(Date.now()); falhasSeguidas += 1; }
      const perto = v3 && pertoDaAbertura(info.disputa_em);
      const espera = e.codigo === 'login' ? 0 : v3 ? esperaReentradaMs(falhasSeguidas, { recentes: reentradas, perto }) : ESPERA_SALA_MS;
      dizer(perto ? `⏳ aguardando sala abrir (${e.message}) — nova tentativa em ${espera / 1000} s.` : `Aviso: ${e.message}${espera ? ` Tentando de novo em ${espera / 1000} s.` : ''}`);
      // Sala ainda fechada (antes do horário) ou fora do ar: avisa o LicitaHub a cada 15 s que o
      // robô segue vivo e esperando, para a sessão não cair por silêncio (queda de 08/12/2026).
      const sinal = () => api(chave, '/api/robo-local/leitura', paraLeitura(null, e.message, Date.now(), e.codigo === 'login' ? 'sem_login' : 'logado')).catch(() => {});
      await sinal();
      for (let falta = espera; falta > 0; falta -= 15_000) { await esperar(Math.min(15_000, falta)); if (falta > 15_000) await sinal(); }
    }
  }
}

const direto = process.argv[1]?.endsWith('robo-local.js') || import.meta.url === `file:///${String(process.argv[1]).replace(/\\/g, '/')}`;
const executavel = !!process.env.LICITAHUB_ROBO_EXE;
if (direto || executavel) {
  principal()
    .then(() => (executavel ? perguntar('\nAperte Enter para fechar.') : null))
    .then(() => process.exit(0)) // não fecha o Chrome da pessoa
    .catch(async (e) => {
      console.error(`\nRobô local: ${e.message}`);
      if (e.status === 426) console.error(`\nBaixe a versão nova: ${LINK_DOWNLOAD}`);
      if (executavel) await perguntar('\nAperte Enter para fechar.');
      process.exit(1);
    });
}
