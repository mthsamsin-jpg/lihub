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
import { LINK_DOWNLOAD, VERSAO_ROBO_LOCAL } from './robo-local-protocolo.js';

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
    mensagens: (sala?.mensagens || []).filter((m) => m?.texto).slice(-20).map((m) => ({
      autor: String(m.autor || 'Pregoeiro').slice(0, 80),
      texto: String(m.item ? `${m.item}: ${m.texto}` : m.texto).slice(0, 1000),
      hora: m.hora ? String(m.hora).slice(0, 40) : null,
    })),
    aviso: aviso ? String(aviso).slice(0, 300) : null,
    conexao,
  };
}

const reaisTexto = (v) => Number(v).toFixed(2).replace('.', ',');

/**
 * Executa um lance mandado pelo LicitaHub, com a 4ª trava (aqui no PC): comando dentro da
 * validade, robô na sala, valor entre o piso e o teto. Qualquer dúvida: NÃO envia.
 */
export async function executarLance(adaptador, comando, { naSala, recebido, agora = Date.now } = {}) {
  const centavos = (v) => Math.round(Number(v) * 100);
  if (!naSala) return { ok: false, erro: 'o robô ainda não está na sala' };
  if (!(comando.validoPorMs > 0) || agora() - recebido > comando.validoPorMs) return { ok: false, erro: 'comando vencido (chegou atrasado)' };
  const v = centavos(comando.valor);
  if (!(v > 0) || comando.piso == null || comando.teto == null) return { ok: false, erro: 'comando sem valor, piso ou teto' };
  if (v < centavos(comando.piso) || v > centavos(comando.teto)) return { ok: false, erro: `trava: ${reaisTexto(comando.valor)} fora do piso/teto` };
  if (comando.item != null && adaptador.itemAlvo != null && String(comando.item) !== String(adaptador.itemAlvo)) return { ok: false, erro: `item ${comando.item} não é o desta sessão` };
  try {
    await adaptador.placeBid(comando.valor);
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

/** Espera a pessoa entrar no gov.br no Chrome do robô. Avisa o LicitaHub enquanto isso. */
async function esperarLogin(pagina, chave, { proposta = false } = {}) {
  let avisou = false;
  for (;;) {
    if (!/comprasnet\.gov\.br|cnetmobile|sso\.acesso\.gov\.br/.test(pagina.url())) await pagina.goto(AREA_FORNECEDOR, { waitUntil: 'domcontentloaded' }).catch(() => {});
    // A área antiga do Compras.gov.br é montada em frames: lê o texto de todos.
    const partes = await Promise.all(pagina.frames().map((f) => f.locator('body').innerText({ timeout: 5000 }).catch(() => '')));
    const texto = partes.join(' ');
    if (pareceLogado(pagina.url(), texto)) { dizer('gov.br: logado.'); return; }
    if (!avisou) {
      dizer('Entre no gov.br na janela do Chrome do robô (Fornecedor Brasileiro -> Entrar com Gov.br).');
      dizer('Pode usar CPF e senha, o QR code do app gov.br ou "Seu certificado digital".');
      if (!/sso\.acesso\.gov\.br|loginPortal/.test(pagina.url())) await pagina.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' }).catch(() => {});
      await pagina.bringToFront().catch(() => {});
      avisou = true;
    }
    if (!proposta) await api(chave, '/api/robo-local/leitura', paraLeitura(null, null, Date.now(), 'sem_login')).catch((e) => { if (ehFatal(e)) throw e; });
    else await api(chave, '/api/robo-local/tarefa').catch((e) => { if (ehFatal(e)) throw e; }); // tarefa ainda vale?
    await esperar(ESPERA_LOGIN_MS);
    // Depois do login o gov.br volta para o Compras.gov.br; se a pessoa parou noutra tela, confere a área.
    if (!/sso\.acesso\.gov\.br|loginPortal/.test(pagina.url())) await pagina.goto(AREA_FORNECEDOR, { waitUntil: 'domcontentloaded' }).catch(() => {});
  }
}

/** Abre o Chrome do robô e devolve uma aba do Compras.gov.br (ou nova). */
async function abrirChromeDoRobo() {
  const { chromium } = await import('playwright-core');
  const navegador = await conectarChrome(chromium);
  const contexto = navegador.contexts()[0];
  // Pop-ups de aviso do Compras.gov.br (popup.asp) não servem: prefere a aba principal.
  const abas = contexto.pages().filter((p) => !/\/popup\//i.test(p.url()));
  return abas.find((p) => /cnetmobile|comprasnet\.gov\.br|sso\.acesso/.test(p.url())) || abas[0] || await contexto.newPage();
}

/**
 * PROPOSTA (chave pr_...): preenche os campos, PARA, espera a confirmação no LicitaHub e só
 * então salva. Termo e declarações: a pessoa marca no Chrome do robô (o robô só confere).
 */
async function modoProposta(chave) {
  let t = await api(chave, '/api/robo-local/tarefa');
  dizer(`Proposta ${t.numero} · pregão ${t.pregao} · ${t.itens.length} item(ns).`);
  const pagina = await abrirChromeDoRobo();
  const adaptador = new ComprasnetAdapter({ credencial: null, log: { info: dizer, aviso: dizer } });
  adaptador.pagina = pagina;
  const evento = (corpo) => api(chave, '/api/robo-local/tarefa', corpo);
  try {
    await esperarLogin(pagina, chave, { proposta: true });
    if (['aguardando_robo', 'preenchendo'].includes(t.estado)) {
      await evento({ evento: 'preenchendo' });
      dizer('Preenchendo a proposta (nada é salvo ainda)...');
      const { lidos, pendentes } = await adaptador.preencherProposta({ idCompra: t.idCompra, itens: t.itens });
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

async function principal() {
  console.log(`=== LicitaHub Robô · Compras.gov.br · versão ${VERSAO_ROBO_LOCAL} ===\n`);
  let chave = process.argv[2] || process.env.ROBO_LOCAL_CHAVE;
  if (!chave) chave = await perguntar('Cole a chave do LicitaHub e aperte Enter: ');
  if (!chave) throw new Error('Sem a chave não dá para começar. Copie a chave no LicitaHub.');
  if (chave.startsWith('pr_')) return modoProposta(chave);
  const info = await api(chave, '/api/robo-local/sessao');
  if (info.portal !== 'comprasnet') throw new Error(`Esta sessão é do portal ${info.portal}: o robô local só atende o Compras.gov.br.`);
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
  let ativo = true;
  if (lances) {
    (async () => {
      while (ativo) {
        let comando = null;
        try {
          ({ comando } = await api(chave, '/api/robo-local/comando?espera=20000'));
        } catch (e) {
          if (ehFatal(e)) { ativo = false; break; }
          await esperar(2_000);
          continue;
        }
        if (!comando) continue;
        const recebido = Date.now();
        const r = await naVez(() => executarLance(adaptador, comando, { naSala, recebido }));
        dizer(r.ok ? `Lance de R$ ${reaisTexto(comando.valor)} enviado.` : `Lance de R$ ${reaisTexto(comando.valor)} NÃO enviado: ${r.erro}`);
        registrar(`pregão ${info.pregao} item ${comando.item ?? '-'}: lance R$ ${reaisTexto(comando.valor)} ${r.ok ? 'ENVIADO' : `não enviado (${r.erro})`}`);
        await api(chave, '/api/robo-local/comando', { id: comando.id, ok: r.ok, erro: r.erro || null }).catch(() => {});
      }
    })();
  }

  for (;;) {
    try {
      await garantirChrome();
      if (!naSala) {
        await esperarLogin(pagina, chave);
        await adaptador.joinAuctionRoom({ pregao: info.pregao, lote: info.lote });
        naSala = true;
        dizer('Na sala. Mandando leituras ao LicitaHub... (deixe esta janela e o Chrome do robô abertos)');
      }
      if (/acesso-nao-autorizado|sso\.acesso\.gov\.br/.test(pagina.url())) throw Object.assign(new Error('A sessão do gov.br expirou: entre de novo no Chrome do robô.'), { codigo: 'login' });
      const sala = await naVez(() => adaptador.lerSala());
      await api(chave, '/api/robo-local/leitura', paraLeitura(sala, null, Date.now(), 'na_sala'));
      await esperar(lances ? INTERVALO_LANCES_MS : INTERVALO_MS);
    } catch (e) {
      if (e.status === 401) { ativo = false; dizer('A sessão foi encerrada no LicitaHub. Robô local parado.'); break; }
      if (ehFatal(e)) { ativo = false; throw e; }
      if (e.rede) { dizer(`${e.message} Tentando de novo em ${ESPERA_REDE_MS / 1000} s.`); await esperar(ESPERA_REDE_MS); continue; } // a sala continua aberta
      naSala = false;
      const espera = e.codigo === 'login' ? 0 : ESPERA_SALA_MS;
      dizer(`Aviso: ${e.message}${espera ? ` Tentando de novo em ${espera / 1000} s.` : ''}`);
      await api(chave, '/api/robo-local/leitura', paraLeitura(null, e.message, Date.now(), e.codigo === 'login' ? 'sem_login' : 'logado')).catch(() => {});
      await esperar(espera);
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
