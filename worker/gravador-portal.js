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

  const { chromium } = await import('playwright');
  const porta = Number(process.env.CHROME_ROBO_PORTA || 9333);
  const navegador = await chromium.connectOverCDP(`http://127.0.0.1:${porta}`).catch(() => {
    console.error(`Não achei o Chrome do robô na porta ${porta} (abra scripts\\chrome-robo.cmd).`); process.exit(1);
  });
  let n = 0;
  const vistos = new Map(); // pagina -> último html (evita gravar a mesma tela duas vezes)
  const log = (t) => console.log(`[${new Date().toLocaleTimeString('pt-BR')}] ${t}`);
  const indice = [];
  const gravarIndice = () => writeFileSync(path.join(pasta, 'indice.json'), JSON.stringify(indice, null, 2));

  async function fotografar(pagina, motivo) {
    if (pagina.isClosed() || !doPortal(pagina.url())) return;
    const html = limparHtml(await pagina.content().catch(() => ''));
    if (!html || vistos.get(pagina) === html) return;
    vistos.set(pagina, html);
    const arq = nomeDoArquivo(++n, pagina.url(), 'html');
    writeFileSync(path.join(pasta, arq), html);
    indice.push({ n, tipo: 'tela', arquivo: arq, url: pagina.url().replace(/([?&](token|key|chave)=)[^&]+/gi, '$1***'), motivo, em: new Date().toISOString() });
    gravarIndice();
    log(`tela ${arq} (${motivo})`);
  }

  function vigiar(pagina) {
    let timer = null;
    const depois = (motivo) => { clearTimeout(timer); timer = setTimeout(() => fotografar(pagina, motivo), 1200); };
    pagina.on('load', () => depois('carregou'));
    pagina.on('framenavigated', (f) => { if (f === pagina.mainFrame()) depois('navegou'); });
    pagina.on('response', async (r) => {
      const tipo = r.headers()['content-type'] || '';
      if (!doPortal(r.url()) || !/json/.test(tipo)) return;
      const corpo = await r.json().catch(() => null);
      if (corpo == null) return;
      const arq = nomeDoArquivo(++n, r.url(), 'json');
      writeFileSync(path.join(pasta, arq), JSON.stringify({ metodo: r.request().method(), status: r.status(), url: r.url().split('?')[0], resposta: limparJson(corpo) }, null, 2));
      indice.push({ n, tipo: 'api', arquivo: arq, metodo: r.request().method(), url: r.url().split('?')[0], em: new Date().toISOString() });
      gravarIndice();
      depois('resposta da API'); // a tela costuma mudar depois de uma resposta
    });
    // Mudanças sem navegação (apps de página única): confere a tela a cada 5 s.
    const relogio = setInterval(() => (pagina.isClosed() ? clearInterval(relogio) : fotografar(pagina, 'mudou na tela')), 5000);
    fotografar(pagina, 'aberta');
  }

  for (const ctx of navegador.contexts()) {
    ctx.pages().forEach(vigiar);
    ctx.on('page', vigiar);
  }
  log(`Gravando ${portal} · etapa "${etapa}" em ${pasta}. Use o portal normalmente; Ctrl+C encerra. (Só lê: nada é clicado ou enviado.)`);
  process.on('SIGINT', () => { gravarIndice(); log(`Fim: ${indice.length} registros.`); process.exit(0); });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  principal().catch((e) => { console.error(`Gravador: ${e.message}`); process.exit(1); });
}
