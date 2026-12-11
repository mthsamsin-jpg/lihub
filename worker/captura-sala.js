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

/** Máscara de dados pessoais em texto livre. */
export function mascararTexto(t) {
  return String(t || '')
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, '**.***.***/****-**') // CNPJ
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '***.***.***-**') // CPF
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '***@***') // e-mail
    .replace(/\(?\b\d{2}\)?\s?9?\d{4}-?\d{4}\b/g, '(**) ****-****') // telefone
    .replace(/\b\d{11,}\b/g, (m) => '*'.repeat(m.length)); // números longos (ids, protocolos)
}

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
