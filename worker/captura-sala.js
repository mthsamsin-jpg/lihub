// Capturas sanitizadas da sala (Etapa 0.5): no modo SOMBRA o robô do PC guarda, na pasta
// %LOCALAPPDATA%\LicitaHub\capturas, o HTML sanitizado dos itens da disputa (e a imagem do item
// alvo SÓ com "captura completa" ligada pela pessoa no pregão). As capturas NUNCA saem do PC:
// nada daqui é enviado ao servidor, ao Storage, ao GitHub nem à telemetria.
// Serve para montar o fixture REAL da fase aberta do Compras.gov.br (lacuna da C2).
//
// Segurança: só o bloco dos itens (nunca a página inteira, cabeçalho ou cookies). Antes de
// salvar: sem <script>/<iframe>, sem valores de campos, sem atributos de token/sessão, sem
// query string em links, e CPF/CNPJ/e-mail/telefone/números longos mascarados.
import { mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { mascararTexto } from './sanitizar.js';

export const MAX_CAPTURAS = 200; // por pasta: não enche o disco numa disputa longa
export const INTERVALO_CAPTURA_MS = 60_000;

/** Tira do HTML tudo o que pode identificar a pessoa ou a sessão. Função pura (testada). */
export function sanitizarHtml(html) {
  let h = String(html || '');
  h = h.replace(/<(script|noscript|iframe|object|embed|template)\b[\s\S]*?<\/\1\s*>/gi, '');
  h = h.replace(/<(script|iframe|object|embed|link|meta)\b[^>]*\/?>/gi, '');
  // Atributos perigosos: valores de campos, eventos, tokens/sessão/cookies, dados de usuário.
  h = h.replace(/\s(value|on\w+|[\w:-]*(token|csrf|session|sessao|cookie|auth|jwt|bearer|cpf|cnpj|email|usuario|user)[\w:-]*)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // Links e imagens sem query string (pode carregar ids de sessão).
  h = h.replace(/\s(href|src|action)\s*=\s*("|')([^"']*?)\?[^"']*\2/gi, ' $1=$2$3$2');
  return mascararTexto(h);
}

// Máscara de dados pessoais: a MESMA da telemetria (worker/sanitizar.js).
export { mascararTexto };

/** Nome do arquivo: data-hora, fase e item (sem nada da pessoa). */
export function nomeCaptura(agora, fase, item) {
  const d = new Date(agora);
  const p = (n) => String(n).padStart(2, '0');
  const ts = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  const limpo = (s) => String(s ?? 'x').replace(/[^\w-]/g, '').slice(0, 20) || 'x';
  return `${ts}-${limpo(fase)}-item${limpo(item)}`;
}

/**
 * Captura o bloco dos itens (HTML sanitizado) e a imagem do item alvo.
 * @returns {Promise<string|null>} caminho base salvo, ou null se nada foi salvo
 */
export async function capturarSala(pagina, { linhaItem, item, fase, pasta, imagem = false, agora = Date.now() }) {
  mkdirSync(pasta, { recursive: true });
  if (readdirSync(pasta).length >= MAX_CAPTURAS * 2) return null;
  const blocos = await pagina.evaluate((sel) => [...document.querySelectorAll(sel)].map((el) => el.outerHTML), linhaItem).catch(() => []);
  if (!blocos.length) return null;
  const base = join(pasta, nomeCaptura(agora, fase, item));
  const html = `<!doctype html><meta charset="utf-8"><!-- Captura sanitizada LicitaHub (${new Date(agora).toISOString()}), fase ${fase ?? '?'}, item ${item ?? '?'} -->\n${blocos.map(sanitizarHtml).join('\n')}`;
  writeFileSync(`${base}.html`, html, 'utf8');
  // Imagem: DESLIGADA por padrão (não dá para mascarar). Só com "captura completa" ligada
  // pela pessoa neste pregão, e só da linha do item alvo (nunca da página inteira).
  if (!imagem) return base;
  const linhas = pagina.locator(linhaItem);
  const n = await linhas.count().catch(() => 0);
  for (let i = 0; i < n; i += 1) {
    const l = linhas.nth(i);
    const titulo = (await l.innerText({ timeout: 2_000 }).catch(() => '')).trim();
    if (item == null || new RegExp(`^${String(item).replace(/\D/g, '')}\\b`).test(titulo)) {
      await l.screenshot({ path: `${base}.png`, timeout: 5_000 }).catch(() => {});
      break;
    }
  }
  return base;
}

// ---------------- Modo captura (pós-83/2026, MODO_CAPTURA=1 no PC, só em SOMBRA) ----------------
// Para mapear o que ainda é PENDENTE ("apto SIM/NÃO", prazo da fechada, "LANCE ÚNICO REGISTRADO",
// CPF/CNPJ logado): salva a PÁGINA INTEIRA sanitizada UMA vez por fase (e quando aparece o
// "lance único"), mais um mapa de ONDE cada texto alvo aparece (caminho CSS + data-test), com o
// texto mascarado. Nada sai do PC. Nenhum clique, nenhum lance.
export const modoCapturaLigado = (env = process.env) => env.MODO_CAPTURA === '1';
export const ALVOS_CAPTURA = Object.freeze({
  apto: /\bapt[oa]\b/i,
  lanceUnico: /lance\s+[uú]nico\s+registrado/i,
  melhorEtapaAberta: /melhor\s+valor\s+da\s+etapa\s+aberta/i,
  meuValor: /meu\s+valor/i,
  prazo: /tempo\s+restante|prazo|encerra(?:-se)?\s+em/i,
  documentoLogado: /\bCPF\b|\bCNPJ\b/,
});

/** Esta leitura pede captura? 1 por fase nova (pelo texto) e 1 quando aparece "lance único". */
export function deveCapturarFase(vistas, faseNormal, textoPagina = '') {
  const chaves = [];
  if (faseNormal && !vistas.has(`fase:${faseNormal}`)) chaves.push(`fase:${faseNormal}`);
  if (ALVOS_CAPTURA.lanceUnico.test(textoPagina) && !vistas.has('lanceUnico')) chaves.push('lanceUnico');
  return chaves;
}

/**
 * Página inteira sanitizada: além de sanitizarHtml, troca em TODO o documento os nomes que a
 * própria página mostra como usuário logado (lidos do cabeçalho) por "FORNECEDOR TESTE".
 */
export function sanitizarPagina(html, nomesLogado = []) {
  let h = String(html || '');
  for (const n of nomesLogado.map((x) => String(x || '').trim()).filter((x) => x.length > 3)) {
    const esc = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    h = h.replace(new RegExp(esc, 'gi'), 'FORNECEDOR TESTE');
    for (const parte of n.split(/\s+/).filter((x) => x.length > 2)) h = h.replace(new RegExp(`\\b${parte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), 'TESTE');
  }
  return sanitizarHtml(h);
}

/** Roda NA PÁGINA: nomes do usuário logado + mapa de onde cada alvo aparece. */
function lerPaginaParaCaptura(alvos) {
  const nomes = [...document.querySelectorAll('[class*=ellipsis-text], .avatarUsuario[title], .bg-tag[title], [class*=usuario] [title]')]
    .map((e) => (e.getAttribute('title') || e.textContent || '').trim()).filter((t) => t && !/\d{3}\.\d{3}/.test(t));
  const caminho = (el) => {
    const partes = [];
    for (let e = el; e && e.nodeType === 1 && partes.length < 8; e = e.parentElement) {
      const dt = e.getAttribute('data-test');
      partes.unshift(dt ? `[data-test=${dt}]` : `${e.tagName.toLowerCase()}${e.classList.length ? `.${[...e.classList].filter((c) => !/^ng-|^p-element$/.test(c)).slice(0, 2).join('.')}` : ''}`);
      if (dt) break;
    }
    return partes.join(' > ');
  };
  const mapa = {};
  for (const [nome, fonte] of Object.entries(alvos)) {
    const re = new RegExp(fonte[0], fonte[1]);
    const achados = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n && achados.length < 6; n = w.nextNode()) {
      if (re.test(n.nodeValue) && n.parentElement) achados.push({ caminho: caminho(n.parentElement), texto: n.nodeValue.trim().slice(0, 120) });
    }
    mapa[nome] = achados;
  }
  return { html: document.documentElement.outerHTML, texto: document.body.innerText.slice(0, 20000), nomes: [...new Set(nomes)], mapa };
}

/** Lê a página (sem clicar em nada) e devolve o necessário para decidir e salvar. */
export async function lerParaCaptura(pagina) {
  const alvos = Object.fromEntries(Object.entries(ALVOS_CAPTURA).map(([k, re]) => [k, [re.source, re.flags]]));
  return pagina.evaluate(lerPaginaParaCaptura, alvos);
}

/** Salva página sanitizada + mapa (texto mascarado). Devolve o caminho base. */
export function salvarCapturaFase({ lida, chaves, pasta, item, agora = Date.now() }) {
  mkdirSync(pasta, { recursive: true });
  if (readdirSync(pasta).length >= MAX_CAPTURAS * 2) return null;
  const base = join(pasta, `${nomeCaptura(agora, chaves.join('+').replace(/[:]/g, '-'), item)}-pagina`);
  const html = sanitizarPagina(lida.html, lida.nomes);
  const mapa = JSON.parse(sanitizarPagina(JSON.stringify(lida.mapa), lida.nomes));
  writeFileSync(`${base}.html`, `<!doctype html><!-- Captura de fase sanitizada LicitaHub (${new Date(agora).toISOString()}) ${chaves.join(', ')} -->\n${html}`, 'utf8');
  writeFileSync(`${base}.mapa.json`, JSON.stringify({ em: new Date(agora).toISOString(), chaves, mapa }, null, 2), 'utf8');
  return base;
}
