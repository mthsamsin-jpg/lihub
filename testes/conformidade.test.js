// Conformidade legal (LGPD, CDC, Marco Civil, Meta): páginas públicas, rodapé, banner,
// cadastro, aceites, cancelamento, exclusão, cabeçalhos e RLS da migração nova.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { criarApp } from '../src/api/app.js';
import { ligarSite, cabecalhosSeguranca, ROTAS_LEGAIS } from '../src/api/site.js';
import { PAGINAS_COM_RODAPE, comRodape } from '../scripts/gerar-paginas-legais.js';
import { EMPRESA, dado } from '../site/js/dominio/empresa-plataforma.js';

const raiz = new URL('../', import.meta.url);
const ler = (p) => readFile(new URL(p, raiz), 'utf8');
const silencioso = { info() {}, aviso() {}, erro() {} };
const jwt = (d) => `x.${Buffer.from(JSON.stringify(d)).toString('base64url')}.y`;
const USUARIO = { id: randomUUID(), email: 'ana@exemplo.com' };

function montar({ env = {}, repositorio = {}, pagamentos = null, enviarRecibo = null, registrarCookies = null } = {}) {
  const repo = { usuarioDoToken: async (t) => (t === 'ok' ? USUARIO : null), comoUsuario: () => ({ temPapel: async () => true, organizacao: async (id) => ({ id, nome: 'Org' }) }), ...repositorio };
  const app = criarApp({ repositorio: repo, analisar: async () => ({}), obterEdital: async () => ({}), log: silencioso, pagamentos, enviarRecibo });
  ligarSite(app, { publico: { supabaseUrl: 'https://abc.supabase.co', supabaseChave: jwt({ role: 'anon' }) }, bibliotecaSupabase: new URL('package.json', raiz).pathname.replace(/^\/(\w:)/, '$1'), registrarCookies, env });
  return app;
}
const auth = { authorization: 'Bearer ok', 'content-type': 'application/json' };

test('páginas legais abrem SEM login (200), com CNPJ e endereço limpo', async () => {
  const app = montar();
  for (const nome of ROTAS_LEGAIS) {
    const limpo = await app.request(`/${nome}`);
    assert.equal(limpo.status, 301, `/${nome} redireciona`);
    assert.equal(limpo.headers.get('location'), `/${nome}.html`);
    const r = await app.request(`/${nome}.html`);
    assert.equal(r.status, 200, `/${nome}.html sem login`);
    const html = await r.text();
    assert.match(html, /56\.582\.179\/0001-97/);
    assert.match(html, /data-rodape-legal/);
  }
});

test('privacidade tem o conteúdo mínimo da LGPD; termos citam o envio com 1 clique e o foro', async () => {
  const p = await ler('site/privacidade.html');
  for (const t of ['controlador', 'Encarregado', 'Base legal', 'operadores', 'Transferência internacional', 'Por quanto tempo', 'art. 18', 'ANPD', 'Cookies', 'Segurança', 'Incidentes']) assert.match(p, new RegExp(t, 'i'), t);
  const t = await ler('site/termos.html');
  for (const x of ['1 clique', 'inteligência artificial', 'Propriedade intelectual', 'Uso proibido', 'renovação automática', 'arrependimento', 'foro']) assert.match(t, new RegExp(x, 'i'), x);
  assert.match(await ler('site/cancelamento.html'), /7 dias/);
  assert.match(await ler('site/exclusao-de-dados.html'), /Excluir minha conta/);
  assert.match(await ler('site/exclusao-de-dados.html'), /desvinculados/);
  assert.match(p, /desvinculados/);
});

test('rodapé legal em TODAS as páginas públicas, com links, preferências de cookies e ©', async () => {
  for (const arq of PAGINAS_COM_RODAPE) {
    const html = await ler(`site/${arq}`);
    assert.equal(html.match(/<!-- rodape-legal:inicio -->/g)?.length, 1, `${arq}: um rodapé só`);
    for (const href of ['/privacidade', '/termos', '/cookies', '/exclusao-de-dados', '/cancelamento']) assert.ok(html.includes(`href="${href}"`), `${arq} ${href}`);
    assert.match(html, /data-preferencias-cookies/);
    assert.match(html, /Todos os direitos reservados/);
    assert.match(html, /js\/consentimento\.js/);
    assert.doesNotMatch(html, /00\.000\.000\/0001-00/, `${arq}: CNPJ falso sumiu`);
  }
  // gerar de novo não duplica
  const uma = comRodape('<html><body>x</body></html>');
  assert.equal(comRodape(uma), uma);
});

test('[PREENCHER] aparece destacado e nada inventado', () => {
  assert.match(dado(EMPRESA.razaoSocial), /<mark class="preencher">/);
  assert.equal(dado(EMPRESA.cnpj), '56.582.179/0001-97');
  for (const k of ['razaoSocial', 'endereco', 'email', 'dpoNome', 'dpoEmail', 'metaVerificacao']) assert.match(EMPRESA[k], /^\[PREENCHER/, k);
});

test('banner: 3 botões iguais, nada marcado, scripts opcionais só depois do aceite', async () => {
  const js = await ler('site/js/consentimento.js');
  for (const b of ['Aceitar todos', 'Recusar não essenciais', 'Personalizar']) assert.ok(js.includes(b), b);
  assert.match(js, /script\[type="text\/plain"\]\[data-categoria\]/);
  assert.match(js, /cat\.marketing && cfg\.metaPixelId/);
  // na personalização, só o "necessário" vem marcado (e travado)
  assert.equal(js.match(/checked disabled/g)?.length, 1);
  assert.match(js, /\(atual\[c\[0\]\] \? ' checked' : ''\)/);
  const css = await ler('site/css/legal.css');
  assert.match(css, /MESMO destaque/);
});

test('flag CONSENTIMENTO_COOKIES e META_PIXEL_ID chegam ao navegador pelo config.js', async () => {
  const lig = await (await montar().request('/config.js')).text();
  assert.match(lig, /"consentimentoCookies":true/);
  assert.match(lig, /"metaPixelId":null/);
  const des = await (await montar({ env: { CONSENTIMENTO_COOKIES: '0', META_PIXEL_ID: 'abc<script>' } }).request('/config.js')).text();
  assert.match(des, /"consentimentoCookies":false/);
  assert.match(des, /"metaPixelId":null/, 'ID inválido nunca vai para a página');
});

test('aceite de cookies é registrado com IP e versão; sem tabela ainda, não quebra', async () => {
  const gravados = [];
  const app = montar({ registrarCookies: async (r) => gravados.push(r) });
  const r = await app.request('/api/site/consentimento-cookies', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '200.1.2.3, 10.0.0.1' }, body: JSON.stringify({ versao: '2026-12-14', categorias: { analise: true, marketing: false } }) });
  assert.equal(r.status, 202);
  assert.deepEqual({ ...gravados[0], user_agent: null }, { versao: '2026-12-14', funcional: false, analise: true, marketing: false, ip: '200.1.2.3', user_agent: null });
  const sem = montar({ registrarCookies: async () => { throw new Error('relation does not exist'); } });
  assert.equal((await sem.request('/api/site/consentimento-cookies', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"versao":"x"}' })).status, 202);
});

test('cadastro: caixa obrigatória, desmarcada, links em nova aba; marketing separado e opcional', async () => {
  const js = await ler('site/js/acesso.js');
  const termos = js.match(/<input type="checkbox" name="termos"[^>]*>/)[0];
  assert.match(termos, /required/);
  assert.doesNotMatch(termos, /checked/);
  assert.match(js, /href="\/termos" target="_blank"/);
  assert.match(js, /href="\/privacidade" target="_blank"/);
  const mkt = js.match(/<input type="checkbox" name="marketing"[^>]*>/)[0];
  assert.doesNotMatch(mkt, /required|checked/);
  assert.match(await ler('site/js/nuvem.js'), /VERSAO_TERMOS = '2026-12-14'/);
});

test('aceite registrado com usuário, IP e versão; termos novos pedem aceite, mas nunca com robô ativo', async () => {
  const gravados = [];
  let robo = false;
  const repositorio = {
    versaoTermosAceita: async () => '2026-11',
    roboAtivoDoUsuario: async () => robo,
    registrarConsentimentos: async (id, linhas, meta) => gravados.push({ id, linhas, meta }),
  };
  const app = montar({ repositorio });
  let r = await (await app.request('/api/consentimentos/pendente', { headers: auth })).json();
  assert.equal(r.pendente, true);
  robo = true;
  r = await (await app.request('/api/consentimentos/pendente', { headers: auth })).json();
  assert.deepEqual([r.pendente, r.adiado], [false, true], 'disputa em andamento: fica para depois');
  const ok = await app.request('/api/consentimentos', { method: 'POST', headers: { ...auth, 'x-forwarded-for': '177.0.0.9' }, body: JSON.stringify({ aceites: [{ tipo: 'termos_uso', aceito: true }, { tipo: 'invalido', aceito: true }] }) });
  assert.equal(ok.status, 200);
  assert.equal(gravados[0].id, USUARIO.id);
  assert.deepEqual(gravados[0].linhas, [{ tipo: 'termos_uso', aceito: true, versao: '2026-12-14' }]);
  assert.equal(gravados[0].meta.ip, '177.0.0.9');
  assert.equal((await app.request('/api/consentimentos/pendente')).status, 401, 'sem login, nada');
});

test('cancelar assinatura: 1 clique + confirmação, comprovante por e-mail com protocolo', async () => {
  const conta = await ler('site/js/modulos/conta.js');
  const bloco = conta.slice(conta.indexOf("if (acao === 'cancelar')"), conta.indexOf("if (acao === 'arrependimento')"));
  assert.equal(bloco.match(/LH\.confirmar\(/g)?.length, 1, 'exatamente uma confirmação = 2 cliques');
  const emails = [];
  const pagamentos = { cancelar: async () => ({ cancelado: true, ate: '2027-01-10T00:00:00Z' }) };
  const app = montar({ pagamentos, enviarRecibo: async (m) => emails.push(m) });
  const org = randomUUID();
  const r = await app.request('/api/assinaturas/cancelar', { method: 'POST', headers: auth, body: JSON.stringify({ organizacao_id: org }) });
  assert.equal(r.status, 200);
  const corpo = await r.json();
  assert.match(corpo.recibo, /^CANC-\d{8}-/);
  assert.equal(emails[0].para, USUARIO.email);
  assert.match(emails[0].texto, /Não haverá novas cobranças/);
});

test('arrependimento: até 7 dias cancela e registra; depois disso, recusa com explicação', async () => {
  let inicio = new Date().toISOString();
  const emails = [];
  const pagamentos = { cancelar: async () => ({ cancelado: true, ate: null }) };
  const app = montar({ pagamentos, enviarRecibo: async (m) => emails.push(m), repositorio: { inicioAssinatura: async () => inicio } });
  const pedir = () => app.request('/api/assinaturas/arrependimento', { method: 'POST', headers: auth, body: JSON.stringify({ organizacao_id: randomUUID() }) });
  const ok = await pedir();
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).arrependimento, true);
  assert.match(emails[0].texto, /CDC art\. 49/);
  inicio = new Date(Date.now() - 8 * 864e5).toISOString();
  assert.equal((await pedir()).status, 409);
});

test('preço, renovação e próxima cobrança aparecem ANTES de pagar', async () => {
  const conta = await ler('site/js/modulos/conta.js');
  assert.match(conta, /data-aviso-preco/);
  assert.match(conta, /próxima cobrança será em/);
});

test('exclusão de conta funciona e o CSV dos dados é gerado', async () => {
  const excluidos = [];
  const app = montar({ repositorio: { excluirUsuario: async (id) => excluidos.push(id) } });
  assert.equal((await app.request('/api/conta', { method: 'DELETE', headers: auth })).status, 200);
  assert.deepEqual(excluidos, [USUARIO.id]);
  // LH.dadosParaCsv (nucleo.js) roda no navegador; aqui avaliamos só a função.
  const nucleo = await ler('site/js/nucleo.js');
  const fonte = nucleo.slice(nucleo.indexOf('LH.dadosParaCsv = '), nucleo.indexOf('  LH.esc = '));
  const LH = {};
  new Function('LH', fonte)(LH);
  const csv = LH.dadosParaCsv({ perfil: { nome: 'Ana; "A"' }, empresas: [{ id: 1 }, { id: 2 }] });
  assert.equal(csv.split('\n').length, 4);
  assert.match(csv, /"Ana; ""A"""/);
});

test('cabeçalhos de segurança: HSTS em produção, X-Frame-Options, CSP; flag desliga', async () => {
  const h = cabecalhosSeguranca({ RENDER: 'true' });
  assert.match(h['Strict-Transport-Security'], /max-age=31536000/);
  assert.equal(h['X-Frame-Options'], 'DENY');
  assert.match(h['Content-Security-Policy-Report-Only'], /frame-ancestors 'none'/);
  assert.match(h['Content-Security-Policy-Report-Only'], /supabase\.co/);
  assert.ok(cabecalhosSeguranca({ CSP_MODO: 'aplicar' })['Content-Security-Policy']);
  assert.equal(cabecalhosSeguranca({}).hasOwnProperty('Strict-Transport-Security'), false, 'sem HSTS em localhost');
  assert.deepEqual(cabecalhosSeguranca({ CABECALHOS_SEGURANCA: '0' }), {});
  const r = await montar().request('/privacidade.html');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
});

test('RLS: migração nova é idempotente; navegador não lê aceites de cookies nem aceites de outra pessoa', async () => {
  const db = await PGlite.create({ extensions: { unaccent } });
  await db.exec(await ler('testes/supabase-simulado.sql'));
  const schema = await ler('supabase/schema.sql');
  await db.exec(schema);
  const mig = await ler('supabase/conformidade/2026-12-14-consentimentos.sql');
  await db.exec(mig);
  await db.exec(mig);
  const novo = async (email) => (await db.query(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`, [email, JSON.stringify({ telefone: '(11) 98765-4321', nome: email, versao_termos: 'v', versao_privacidade: 'v' })])).rows[0].id;
  const a = await novo('a@x.com');
  const b = await novo('b@x.com');
  await db.query(`insert into public.consentimentos_cookies (versao, ip) values ('v', '1.2.3.4')`);
  await db.query(`insert into public.consentimentos (user_id, tipo, versao, aceito, ip) values ($1, 'termos_uso', 'v2', true, '1.1.1.1')`, [a]);
  const como = (id, sql) => db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [id]);
    await tx.exec('set local role authenticated');
    return tx.query(sql);
  });
  assert.equal((await como(a, 'select * from public.consentimentos_cookies')).rows.length, 0, 'cookies: só o servidor');
  assert.equal((await como(b, `select * from public.consentimentos where user_id = '${a}'`)).rows.length, 0, 'aceites de outra pessoa: invisíveis');
  assert.ok((await como(a, 'select * from public.consentimentos')).rows.length >= 1, 'a pessoa vê os próprios');
  // Excluir a conta: aceites FICAM, sem vínculo (user_id null), com data/IP/versão.
  const antes = (await db.query(`select count(*)::int n from public.consentimentos where user_id = $1`, [a])).rows[0].n;
  await db.query(`delete from auth.users where id = $1`, [a]);
  const resto = (await db.query(`select user_id, versao, ip, criado_em, conta_excluida_em from public.consentimentos where user_id is null`)).rows;
  assert.equal(resto.length, antes, 'nenhum aceite apagado');
  assert.ok(resto.every((r) => r.conta_excluida_em && r.criado_em), 'marcados como de conta excluída');
  assert.ok(resto.some((r) => r.ip === '1.1.1.1' && r.versao === 'v2'), 'IP e versão preservados');
  const cols = (await db.query(`select column_name from information_schema.columns where table_schema='public' and table_name='consentimentos'`)).rows.map((r) => r.column_name);
  assert.ok(!cols.some((c) => /nome|email/.test(c)), 'sem nome nem e-mail');
  assert.equal((await como(b, 'select * from public.consentimentos where user_id is null')).rows.length, 0, 'ninguém do navegador vê os desvinculados');
  // Limpeza só apaga o que passou de 5 anos.
  await db.query(`update public.consentimentos set conta_excluida_em = now() - interval '6 years' where versao = 'v2' and user_id is null`);
  const apagados = (await db.query('select public.limpar_consentimentos_vencidos() n')).rows[0].n;
  assert.equal(apagados, 1);
  assert.equal((await db.query(`select count(*)::int n from public.consentimentos where user_id is null`)).rows[0].n, antes - 1);
  await db.close();
});

// ---- 18/12/2026: site profissional (sem [PREENCHER] público), marcas, /licencas, sem terceiros antes do aceite ----
import { empresaNoHtml, empresaPendente } from '../src/api/site.js';

test('site público: nenhum "[PREENCHER]" visível; dados da empresa vêm do ambiente; nada inventado', async () => {
  const app = montar();
  for (const nome of [...ROTAS_LEGAIS, 'index']) {
    const html = await (await app.request(`/${nome}.html`)).text();
    assert.doesNotMatch(html.replace(/<!--[\s\S]*?-->/g, ''), /PREENCHER|<mark class="preencher"/, nome);
    assert.match(html, /CNPJ 56\.582\.179\/0001-97/, nome);
    assert.doesNotMatch(html, /60\.320\.593|60320593/, `${nome}: CNPJ de cliente não aparece`);
  }
  const comDados = await (await montar({ env: { EMPRESA_RAZAO_SOCIAL: 'EMPRESA TESTE LTDA', EMPRESA_EMAIL: 'contato@teste.invalid', EMPRESA_DPO_EMAIL: 'dpo@teste.invalid' } }).request('/privacidade.html')).text();
  assert.match(comDados, /EMPRESA TESTE LTDA/);
  assert.match(comDados, /dpo@teste\.invalid/);
  assert.equal(empresaNoHtml('<p>sem marcas</p>', {}), '<p>sem marcas</p>');
  assert.deepEqual(empresaPendente({ EMPRESA_RAZAO_SOCIAL: 'X' }).map((p) => p.variavel), ['EMPRESA_ENDERECO', 'EMPRESA_EMAIL', 'EMPRESA_DPO_NOME', 'EMPRESA_DPO_EMAIL', 'EMPRESA_FORO']);
});

test('rodapé: © com CNPJ, aviso de marcas (não afiliado) e link /licencas em TODAS as páginas públicas', async () => {
  for (const arq of PAGINAS_COM_RODAPE) {
    const html = await ler(`site/${arq}`);
    assert.match(html, /© 2026 [\s\S]{0,200}CNPJ 56\.582\.179\/0001-97[\s\S]{0,40}Todos os direitos reservados/, arq);
    assert.match(html, /não é afiliado, parceiro nem canal oficial/, arq);
    assert.match(html, /href="\/licencas"/, arq);
    assert.match(html, /data-preferencias-cookies/, arq);
  }
  const lic = await ler('site/licencas.html');
  for (const t of ['Leaflet', 'OpenStreetMap', 'ODbL', 'Apache-2.0', 'MIT', 'não é afiliado']) assert.ok(lic.includes(t), t);
});

test('nada de terceiros antes do aceite: sem Google Fonts e sem logotipos de portais', async () => {
  for (const arq of ['index.html', 'app.html', 'disputas-demo.html', ...PAGINAS_COM_RODAPE]) {
    assert.doesNotMatch(await ler(`site/${arq}`), /fonts\.(googleapis|gstatic)\.com/, arq);
  }
  assert.match(await ler('site/js/modulos/propostas.js'), /const COM_LOGO = new Set\(\);/);
});
