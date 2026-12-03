#!/usr/bin/env node
// GRAVADOR PADRÃO de portais (base uniforme do Robô Turbo 2.0).
//
//   npm run gravar -- <portal> <etapa>      ex.: npm run gravar -- bll proposta
//   etapas: login | proposta | sala | lance
//
// Conecta ao "Chrome do robô" (scripts/chrome-robo.cmd, porta 9333), onde A PESSOA está
// logada, e grava tudo o que acontece nas abas do portal enquanto ela (ou o operador)
// usa a tela: o HTML de cada tela nova e as respostas JSON do portal. SÓ LÊ: não clica,
// não digita e não envia nada. Ctrl+C encerra.
//
// Saída: worker/mapeamentos/<portal>/<aaaa-mm-dd>-<etapa>/ (fora do Git). O conteúdo é
// limpo antes de gravar (senhas, tokens anti-falsificação, cookies e CPF não ficam).
// Dessa gravação saem o mapa de seletores (seletores.js) e as fixtures dos testes.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { SELETORES } from './adaptadores/seletores.js';

export const ETAPAS_GRAVACAO = Object.freeze(['login', 'proposta', 'sala', 'lance']);

/** Tira do HTML o que não pode ir para disco: senhas, tokens, CPF. */
export function limparHtml(html) {
  return String(html ?? '')
    .replace(/(<input\b[^>]*type=["']?password["']?[^>]*\bvalue=)(["'])[^"']*\2/gi, '$1$2***$2')
    .replace(/(<input\b[^>]*name=["']?(__RequestVerificationToken|_csrf|csrf[_-]?token|authenticity_token)["']?[^>]*\bvalue=)(["'])[^"']*\3/gi, '$1$3TOKEN$3')
    .replace(/(<input\b[^>]*\bvalue=)(["'])[^"']*\2([^>]*name=["']?(__RequestVerificationToken|_csrf|csrf[_-]?token)["']?)/gi, '$1$2TOKEN$2$3')
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{16,}/g, '$1TOKEN')
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '***.***.***-**');
}

/** Tira de um JSON chaves sensíveis (token, senha, cpf...). */
export function limparJson(valor) {
  const SENSIVEL = /token|senha|password|secret|cookie|authorization|cpf/i;
  if (Array.isArray(valor)) return valor.map(limparJson);
  if (valor && typeof valor === 'object') {
    return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, SENSIVEL.test(k) ? '***' : limparJson(v)]));
  }
  if (typeof valor === 'string') return valor.replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '***');
  return valor;
}

/** Para comparar telas: tira horários e datas que mudam sozinhos (relógios, cronômetros). */
export const semRelogio = (html) => String(html ?? '').replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, '').replace(/\b\d{2}\/\d{2}\/\d{4}\b/g, '');

/** Nome de arquivo estável a partir da URL: "0007-Proposal-ProposalSearch.html". */
export function nomeDoArquivo(n, url, ext) {
  let p = '';
  try { const u = new URL(url); p = u.pathname.replace(/^\/+|\/+$/g, '').replace(/[^\w-]+/g, '-'); } catch { /* url inválida */ }
  return `${String(n).padStart(4, '0')}-${(p || 'pagina').slice(0, 80)}.${ext}`;
}

async function principal() {
  const [portal, etapa] = process.argv.slice(2);
  const sel = SELETORES[portal];
  if (!sel?.urlBase || !ETAPAS_GRAVACAO.includes(etapa)) {
    console.error(`Uso: npm run gravar -- <portal> <${ETAPAS_GRAVACAO.join('|')}>\nPortais: ${Object.keys(SELETORES).filter((k) => SELETORES[k].urlBase).join(', ')}`);
    process.exit(1);
  }
  const host = new URL(sel.urlBase).hostname.replace(/^www\./, '');
  const doPortal = (url) => { try { return new URL(url).hostname.endsWith(host) || (portal === 'comprasnet' && /serpro\.gov\.br$/.test(new URL(url).hostname)); } catch { return false; } };
  const raiz = path.dirname(fileURLToPath(import.meta.url));
  const pasta = path.join(raiz, 'mapeamentos', portal, `${new Date().toISOString().slice(0, 10)}-${etapa}`);
  mkdirSync(pasta, { recursive: true });

  // CDP direto (sem Playwright): o connectOverCDP do Playwright 1.48 trava no Chrome 158
  // com muitas abas (conecta e nunca termina de anexar). Aqui só se anexa às abas do portal.
  const porta = Number(process.env.CHROME_ROBO_PORTA || 9333);
  const versao = await fetch(`http://127.0.0.1:${porta}/json/version`).then((r) => r.json()).catch(() => null);
  if (!versao) { console.error(`Não achei o Chrome do robô na porta ${porta} (abra scripts\chrome-robo.cmd).`); process.exit(1); }
  const ws = new WebSocket(versao.webSocketDebuggerUrl);
  await new Promise((ok, falha) => { ws.onopen = ok; ws.onerror = falha; });
  let id = 0; const pend = new Map(); const ouvintes = new Map(); // sessionId -> (metodo, params)
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); return; }
    if (d.method === 'Target.targetCreated' || d.method === 'Target.targetInfoChanged') aoAlvo(d.params.targetInfo);
    if (d.sessionId && ouvintes.has(d.sessionId)) ouvintes.get(d.sessionId)(d.method, d.params);
  };
  const cmd = (method, params = {}, sessionId) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) })); });

  let n = 0;
  const log = (t) => console.log(`[${new Date().toLocaleTimeString('pt-BR')}] ${t}`);
  const indice = [];
  const gravarIndice = () => writeFileSync(path.join(pasta, 'indice.json'), JSON.stringify(indice, null, 2));
  const anexadas = new Map(); // targetId -> { sessao, url, ultimo }

  async function fotografar(alvo, motivo) {
    const a = anexadas.get(alvo);
    if (!a || !doPortal(a.url)) return;
    const r = await cmd('Runtime.evaluate', { expression: 'document.documentElement.outerHTML', returnByValue: true }, a.sessao);
    const html = limparHtml(r.result?.result?.value || '');
    const assinatura = semRelogio(html); // relógios na tela não contam como "tela nova"
    if (!html || assinatura === a.ultimo) return;
    a.ultimo = assinatura;
    const arq = nomeDoArquivo(++n, a.url, 'html');
    writeFileSync(path.join(pasta, arq), html);
    indice.push({ n, tipo: 'tela', arquivo: arq, url: a.url.replace(/([?&](token|key|chave)=)[^&]+/gi, '$1***'), motivo, em: new Date().toISOString() });
    gravarIndice();
    log(`tela ${arq} (${motivo})`);
  }

  const anexando = new Set();
  async function aoAlvo(info) {
    if (info.type !== 'page' || anexando.has(info.targetId)) return;
    const a = anexadas.get(info.targetId);
    if (a) { if (a.url !== info.url) { a.url = info.url; setTimeout(() => fotografar(info.targetId, 'navegou'), 1500); } return; }
    if (!doPortal(info.url)) return;
    anexando.add(info.targetId);
    const r = await cmd('Target.attachToTarget', { targetId: info.targetId, flatten: true });
    const sessao = r.result?.sessionId;
    if (!sessao) return;
    anexadas.set(info.targetId, { sessao, url: info.url, ultimo: null });
    anexando.delete(info.targetId);
    const respostas = new Map();
    ouvintes.set(sessao, async (metodo, p) => {
      if (metodo === 'Page.loadEventFired') setTimeout(() => fotografar(info.targetId, 'carregou'), 1200);
      if (metodo === 'Network.responseReceived' && /json/.test(p.response.mimeType || '') && doPortal(p.response.url)) respostas.set(p.requestId, p.response);
      if (metodo === 'Network.loadingFinished' && respostas.has(p.requestId)) {
        const resp = respostas.get(p.requestId); respostas.delete(p.requestId);
        const corpo = await cmd('Network.getResponseBody', { requestId: p.requestId }, sessao);
        let json = null; try { json = JSON.parse(corpo.result?.body || ''); } catch { return; }
        const arq = nomeDoArquivo(++n, resp.url, 'json');
        writeFileSync(path.join(pasta, arq), JSON.stringify({ status: resp.status, url: resp.url.split('?')[0], resposta: limparJson(json) }, null, 2));
        indice.push({ n, tipo: 'api', arquivo: arq, url: resp.url.split('?')[0], em: new Date().toISOString() });
        gravarIndice();
        setTimeout(() => fotografar(info.targetId, 'resposta da API'), 1200);
      }
    });
    await cmd('Page.enable', {}, sessao);
    await cmd('Network.enable', {}, sessao);
    log(`acompanhando aba ${info.url.split('?')[0]}`);
    fotografar(info.targetId, 'aberta');
  }

  await cmd('Target.setDiscoverTargets', { discover: true });
  const { result } = await cmd('Target.getTargets');
  for (const t of result.targetInfos) await aoAlvo(t);
  // Apps de página única mudam sem navegar: confere as abas a cada 5 s.
  setInterval(() => { for (const alvo of anexadas.keys()) fotografar(alvo, 'mudou na tela').catch(() => {}); }, 5000);
  log(`Gravando ${portal} · etapa "${etapa}" em ${pasta}. Use o portal normalmente; Ctrl+C encerra. (Só lê: nada é clicado ou enviado.)`);
  process.on('SIGINT', () => { gravarIndice(); log(`Fim: ${indice.length} registros.`); process.exit(0); });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  principal().catch((e) => { console.error(`Gravador: ${e.message}`); process.exit(1); });
}
