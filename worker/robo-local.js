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
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { ComprasnetAdapter } from './adaptadores/ComprasnetAdapter.js';

const URL_BASE = (process.env.LICITAHUB_URL || 'https://usolicitahub.com.br').replace(/\/$/, '');
const PORTA = Number(process.env.CHROME_ROBO_PORTA || 9333);
const INTERVALO_MS = 3_000;
const ESPERA_LOGIN_MS = 10_000;
const ESPERA_SALA_MS = 60_000;
const LOGIN_URL = 'https://www.comprasnet.gov.br/seguro/loginPortalUASG.asp';
const AREA_FORNECEDOR = 'https://www.comprasnet.gov.br/intro.htm';

const agora = () => new Date().toLocaleTimeString('pt-BR');
const dizer = (t) => console.log(`[${agora()}] ${t}`);
const esperar = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Converte a foto da sala do adaptador no formato que o servidor aceita (LeituraLocal). */
export function paraLeitura(sala, aviso = null, agoraMs = Date.now(), conexao = null) {
  return {
    fase: sala?.fase ?? null,
    faseTexto: sala?.faseTexto ? String(sala.faseTexto).slice(0, 120) : null,
    restanteMs: sala?.fimEm == null ? null : Math.max(0, Math.round(sala.fimEm - agoraMs)),
    lances: (sala?.lances || []).slice(0, 50).map((l) => ({ valor: l.valor, autor: String(l.autor || 'Concorrente').slice(0, 80), porte: l.porte || 'demais', nosso: !!l.nosso })),
    item: sala?.item?.item ?? null,
    aviso: aviso ? String(aviso).slice(0, 300) : null,
    conexao,
  };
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
  const r = await fetch(`${URL_BASE}${caminho}`, {
    method: corpo ? 'POST' : 'GET',
    headers: { 'x-robo-local': chave, ...(corpo ? { 'content-type': 'application/json' } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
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
async function esperarLogin(pagina, chave) {
  let avisou = false;
  for (;;) {
    if (!/comprasnet\.gov\.br|cnetmobile|sso\.acesso\.gov\.br/.test(pagina.url())) await pagina.goto(AREA_FORNECEDOR, { waitUntil: 'domcontentloaded' }).catch(() => {});
    const texto = await pagina.locator('body').innerText({ timeout: 5000 }).catch(() => '');
    if (pareceLogado(pagina.url(), texto)) { dizer('gov.br: logado.'); return; }
    if (!avisou) {
      dizer('Entre no gov.br na janela do Chrome do robô (Fornecedor Brasileiro -> Entrar com Gov.br).');
      dizer('Pode usar CPF e senha, o QR code do app gov.br ou "Seu certificado digital".');
      if (!/sso\.acesso\.gov\.br|loginPortal/.test(pagina.url())) await pagina.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' }).catch(() => {});
      await pagina.bringToFront().catch(() => {});
      avisou = true;
    }
    await api(chave, '/api/robo-local/leitura', paraLeitura(null, null, Date.now(), 'sem_login')).catch((e) => { if (e.status === 401) throw e; });
    await esperar(ESPERA_LOGIN_MS);
    // Depois do login o gov.br volta para o Compras.gov.br; se a pessoa parou noutra tela, confere a área.
    if (!/sso\.acesso\.gov\.br|loginPortal/.test(pagina.url())) await pagina.goto(AREA_FORNECEDOR, { waitUntil: 'domcontentloaded' }).catch(() => {});
  }
}

async function principal() {
  console.log('=== LicitaHub Robô · Compras.gov.br ===\n');
  let chave = process.argv[2] || process.env.ROBO_LOCAL_CHAVE;
  if (!chave) chave = await perguntar('Cole a chave do Robô Turbo 2.0 e aperte Enter: ');
  if (!chave) throw new Error('Sem a chave não dá para começar. Copie a chave no LicitaHub (Robô Turbo 2.0).');
  const info = await api(chave, '/api/robo-local/sessao');
  if (info.portal !== 'comprasnet') throw new Error(`Esta sessão é do portal ${info.portal}: o robô local só atende o Compras.gov.br.`);
  dizer(`Sessão ${info.sessao_id.slice(0, 8)} · pregão ${info.pregao}${info.lote ? ` · item ${info.lote}` : ''} · só acompanhando.`);

  const { chromium } = await import('playwright-core');
  const navegador = await conectarChrome(chromium);
  const contexto = navegador.contexts()[0];
  const pagina = contexto.pages().find((p) => /cnetmobile|comprasnet\.gov\.br|sso\.acesso/.test(p.url())) || contexto.pages()[0] || await contexto.newPage();
  const adaptador = new ComprasnetAdapter({ credencial: null, log: { info: dizer, aviso: dizer } });
  adaptador.pagina = pagina; // usa o Chrome da pessoa (ela faz o login): sem abrir() nem login()

  let naSala = false;
  for (;;) {
    try {
      if (!naSala) {
        await esperarLogin(pagina, chave);
        await adaptador.joinAuctionRoom({ pregao: info.pregao, lote: info.lote });
        naSala = true;
        dizer('Na sala. Mandando leituras ao LicitaHub... (deixe esta janela e o Chrome do robô abertos)');
      }
      if (/acesso-nao-autorizado|sso\.acesso\.gov\.br/.test(pagina.url())) throw Object.assign(new Error('A sessão do gov.br expirou: entre de novo no Chrome do robô.'), { codigo: 'login' });
      const sala = await adaptador.lerSala();
      await api(chave, '/api/robo-local/leitura', paraLeitura(sala, null, Date.now(), 'na_sala'));
      await esperar(INTERVALO_MS);
    } catch (e) {
      if (e.status === 401) { dizer('A sessão foi encerrada no LicitaHub. Robô local parado.'); break; }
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
      if (executavel) await perguntar('\nAperte Enter para fechar.');
      process.exit(1);
    });
}
