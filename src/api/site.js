// Copyright (c) 2026 Uso LicitaHub (CNPJ 56.582.179/0001-97). Todos os direitos reservados. Software proprietário: cópia e distribuição proibidas.
// Entrega o site (pasta site/) pelo mesmo servidor da API. Assim o navegador
// fala com um endereço só: sem problemas de CORS e com a volta do Mercado Pago
// (/assinatura/sucesso, /precos, /painel) caindo no lugar certo.
//
//   GET /config.js           configuração PÚBLICA do site (URL do Supabase e chave publicável)
//   GET /vendor/supabase.js  biblioteca do Supabase para o navegador (do node_modules)
//   GET /assinatura/sucesso  volta da página de pagamento  -> /app.html#/perfil?assinatura=sucesso
//   GET /precos              pagamento cancelado          -> /app.html#/perfil
//   GET /painel              atalho para o painel        -> /app.html#/home
//   GET /*                   arquivos do site (index.html = apresentação, app.html = painel)
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { serveStatic } from '@hono/node-server/serve-static';

export const PASTA_SITE = fileURLToPath(new URL('../../site', import.meta.url));

/** Caminho do arquivo da biblioteca do Supabase para navegador (UMD). */
export function caminhoSupabaseNavegador() {
  const require = createRequire(import.meta.url);
  return require.resolve('@supabase/supabase-js/dist/umd/supabase.js');
}

/** true se a chave for SECRETA (sb_secret_... ou JWT com role service_role). */
export function ehChaveSecreta(chave = '') {
  if (chave.startsWith('sb_secret_')) return true;
  try {
    const dados = JSON.parse(Buffer.from(chave.split('.')[1] ?? '', 'base64url').toString('utf8'));
    return dados.role === 'service_role';
  } catch {
    return false;
  }
}

/**
 * @param {import('hono').Hono} app
 * @param {object} opcoes
 * @param {string} [opcoes.pasta]  pasta do site
 * @param {{ supabaseUrl: string, supabaseChave: string, siteUrl?: string }} opcoes.publico  só valores que podem ir ao navegador
 * @param {string} [opcoes.bibliotecaSupabase]  caminho do supabase.js (UMD)
 */
// Páginas legais com endereço limpo (públicas, sem login; a Meta e o Google leem sem JavaScript).
export const ROTAS_LEGAIS = ['privacidade', 'termos', 'cookies', 'exclusao-de-dados', 'cancelamento', 'licencas'];

/**
 * Dados da EMPRESA DONA que só o dono sabe (razão social, endereço, e-mails): vêm do ambiente
 * (Render -> Environment). Sem a variável, o site público NÃO mostra "[PREENCHER]": a frase sai sem
 * o dado (contato pelo WhatsApp do site) e o aviso aparece só no painel ADM (/api/adm/empresa-pendente).
 */
export const CAMPOS_EMPRESA = [
  ['EMPRESA_RAZAO_SOCIAL', 'razão social'], ['EMPRESA_ENDERECO', 'endereço completo com CEP'], ['EMPRESA_EMAIL', 'e-mail de contato'],
  ['EMPRESA_DPO_NOME', 'nome do encarregado (DPO)'], ['EMPRESA_DPO_EMAIL', 'e-mail do encarregado'], ['EMPRESA_FORO', 'cidade/UF da sede (foro)'],
];
export const empresaPendente = (env = process.env) => CAMPOS_EMPRESA.filter(([k]) => !String(env[k] ?? '').trim()).map(([k, nome]) => ({ variavel: k, campo: nome }));

const escHtml = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** Troca as marcas [PREENCHER] das páginas pelos dados do ambiente (ou tira o trecho, sem inventar nada). */
export function empresaNoHtml(html, env = process.env) {
  if (!html.includes('[PREENCHER')) return html;
  const v = (k) => (String(env[k] ?? '').trim() ? escHtml(String(env[k]).trim()) : null);
  const WHATS = 'WhatsApp (48) 99145-4256';
  const M = (rotulo) => new RegExp(`<mark class="preencher">\\[PREENCHER: ${rotulo}[^\\]]*\\]</mark>`, 'g');
  const rs = v('EMPRESA_RAZAO_SOCIAL'); const end = v('EMPRESA_ENDERECO'); const email = v('EMPRESA_EMAIL');
  const dpoN = v('EMPRESA_DPO_NOME'); const dpoE = v('EMPRESA_DPO_EMAIL') || email; const foro = v('EMPRESA_FORO');
  let h = html.replace(/\s*<p class="legal__aviso">[\s\S]*?<\/p>/g, '');
  const end_ = M('endereço');
  h = h.replace(new RegExp(` · ${end_.source}`, 'g'), end ? ` · ${end}` : '');
  h = h.replace(new RegExp(`, endereço ${end_.source}`, 'g'), end ? `, endereço ${end}` : '');
  h = h.replace(new RegExp(`Contato: ${M('e-mail de contato').source} · `, 'g'), email ? `Contato: ${email} · ` : 'Contato: ');
  h = h.replace(new RegExp(`<p>${M('e-mail de contato').source} · `, 'g'), email ? `<p>${email} · ` : '<p>');
  h = h.replace(new RegExp(`escreva para ${M('e-mail de contato').source}`, 'g'), email ? `escreva para ${email}` : `fale conosco pelo ${WHATS}`);
  h = h.replace(new RegExp(`Nome: ${M('nome do encarregado').source} · E-mail: ${M('e-mail do encarregado').source}`, 'g'),
    `Nome: ${dpoN || 'Encarregado de dados do Uso LicitaHub'} · Contato: ${dpoE || WHATS}`);
  h = h.replace(new RegExp(`pelo e-mail ${M('e-mail do encarregado').source}`, 'g'), dpoE ? `pelo e-mail ${dpoE}` : `pelo ${WHATS}`);
  h = h.replace(new RegExp(`Escreva para ${M('e-mail do encarregado').source}`, 'g'), dpoE ? `Escreva para ${dpoE}` : `Fale conosco pelo ${WHATS}`);
  h = h.replace(new RegExp(`comarca de ${M('cidade/UF da sede').source}`, 'g'), foro ? `comarca de ${foro}` : 'comarca da sede da empresa');
  if (rs) h = h.replace(M('razão social'), rs);
  else {
    h = h.replace(new RegExp(`<b>${M('razão social').source}</b>, nome de marca <b>Uso LicitaHub</b>`, 'g'), '<b>Uso LicitaHub</b>');
    h = h.replace(new RegExp(`${M('razão social').source} \\(Uso LicitaHub\\)`, 'g'), 'Uso LicitaHub');
    h = h.replace(M('razão social'), 'Uso LicitaHub');
  }
  // Qualquer marca que sobrar sai do site público (nunca mostra "[PREENCHER]").
  return h.replace(/<mark class="preencher">\[PREENCHER[^\]]*\]<\/mark>/g, '');
}

/** Política de conteúdo mínima: só o próprio site, Supabase, fontes do Google, Mercado Pago e (se ligado) Meta Pixel. */
export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://connect.facebook.net",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://www.facebook.com https://connect.facebook.net",
  "frame-src 'self' https://*.mercadopago.com.br https://*.mercadopago.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self' https://*.mercadopago.com.br https://*.mercadopago.com",
].join('; ');

/** Cabeçalhos de segurança. Flag CABECALHOS_SEGURANCA: padrão ligado; "0" desliga (rollback). */
export function cabecalhosSeguranca(env = process.env) {
  if (env.CABECALHOS_SEGURANCA === '0') return {};
  const h = { 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()' };
  // HSTS só em produção (HTTPS); em localhost quebraria o teste.
  if (env.RENDER || env.NODE_ENV === 'production') h['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  // CSP_MODO=aplicar bloqueia; padrão é só relatar (não quebra nada até ser conferida em produção).
  h[env.CSP_MODO === 'aplicar' ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only'] = CSP;
  return h;
}

export function ligarSite(app, { pasta = PASTA_SITE, publico, bibliotecaSupabase = caminhoSupabaseNavegador(), registrarCookies = null, env = process.env }) {
  // Nunca deixar escapar uma chave secreta por engano (service_role / sb_secret_).
  if (ehChaveSecreta(publico.supabaseChave)) {
    throw new Error('A chave do site precisa ser a PÚBLICA do Supabase (SUPABASE_PUBLISHABLE_KEY).');
  }
  const configJs = `window.LH_CONFIG = ${JSON.stringify({
    supabaseUrl: publico.supabaseUrl,
    supabaseChave: publico.supabaseChave,
    // Base dos links dos e-mails (cadastro e senha). Vem do SITE_URL.
    siteUrl: (publico.siteUrl ?? '').replace(/\/+$/, ''),
    // Ciclo da assinatura e janela do robô (dias), para os textos da tela.
    assinatura: publico.assinatura ?? null,
    ...(publico.vigiaChat ? { vigiaChat: true } : {}), // Vigia do Chat: só aparece com VIGIA_CHAT=1
    // Banner de cookies (CONSENTIMENTO_COOKIES=0 desliga) e Meta Pixel (só carrega após aceite de marketing).
    consentimentoCookies: env.CONSENTIMENTO_COOKIES !== '0',
    metaPixelId: /^\d{5,20}$/.test(env.META_PIXEL_ID ?? '') ? env.META_PIXEL_ID : null,
  })};\n`;

  app.get('/config.js', (c) => {
    c.header('Content-Type', 'application/javascript; charset=utf-8');
    c.header('Cache-Control', 'no-store');
    return c.body(configJs);
  });

  let biblioteca;
  app.get('/vendor/supabase.js', async (c) => {
    biblioteca ??= await readFile(bibliotecaSupabase);
    c.header('Content-Type', 'application/javascript; charset=utf-8');
    c.header('Cache-Control', 'public, max-age=86400');
    return c.body(biblioteca);
  });

  app.get('/assinatura/sucesso', (c) => c.redirect('/app.html#/perfil?assinatura=sucesso', 302));
  app.get('/precos', (c) => c.redirect('/app.html#/perfil', 302));
  app.get('/painel', (c) => c.redirect('/app.html#/home', 302));

  // Prova do aceite de cookies: data, IP, versão e escolhas. Sem dado pessoal além do IP.
  app.post('/api/site/consentimento-cookies', async (c) => {
    let corpo = {};
    try { corpo = await c.req.json(); } catch { return c.json({ erro: 'JSON inválido' }, 400); }
    const cat = corpo?.categorias ?? {};
    const registro = {
      versao: String(corpo?.versao ?? '').slice(0, 40),
      funcional: cat.funcional === true, analise: cat.analise === true, marketing: cat.marketing === true,
      ip: (c.req.header('x-forwarded-for') ?? '').split(',')[0].trim().slice(0, 64) || null,
      user_agent: (c.req.header('user-agent') ?? '').slice(0, 300) || null,
    };
    if (!registro.versao) return c.json({ erro: 'versão ausente' }, 400);
    try { await registrarCookies?.(registro); } catch { /* tabela ainda não criada: o aceite vale no navegador */ }
    return c.json({ ok: true }, 202);
  });

  for (const nome of ROTAS_LEGAIS) app.get(`/${nome}`, (c) => c.redirect(`/${nome}.html`, 301));

  const seguranca = cabecalhosSeguranca(env);
  app.use('/*', async (c, next) => {
    for (const [k, v] of Object.entries(seguranca)) c.header(k, v);
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    await next();
    // Sem isto o navegador guarda HTML/JS/CSS por conta própria e o usuário segue vendo
    // a versão antiga depois de um deploy. "no-cache" = pode guardar, mas confere antes
    // (Last-Modified): se nada mudou, a resposta é um 304 rápido.
    if (!c.res.headers.has('Cache-Control')) c.res.headers.set('Cache-Control', /\.(png|svg|ico|woff2?|jpe?g|webp|mp4|webm)$/i.test(c.req.path) ? 'public, max-age=86400' : 'no-cache');
  });
  // Páginas HTML: dados da empresa dona vindos do ambiente (sem "[PREENCHER]" no site público).
  app.use('/*', async (c, next) => {
    await next();
    if (!/text\/html/i.test(c.res.headers.get('content-type') || '') || c.res.status !== 200) return;
    const texto = await c.res.text();
    const novo = empresaNoHtml(texto, env);
    const headers = new Headers(c.res.headers);
    headers.delete('content-length');
    const status = c.res.status;
    c.res = undefined; // senão o Hono copia de volta o content-length antigo e o navegador fica esperando bytes que não existem
    c.res = new Response(novo, { status, headers });
  });
  app.use('/*', serveStatic({ root: pasta }));
  return app;
}
