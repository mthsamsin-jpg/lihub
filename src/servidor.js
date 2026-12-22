// Copyright (c) 2026 Uso LicitaHub (CNPJ 56.582.179/0001-97). Todos os direitos reservados. Software proprietário: cópia e distribuição proibidas.
// Servidor do Uso LicitaHub: API de análise de editais (Claude) + sincronização
// automática com o PNCP. Rode com: npm run servidor
import { serve } from '@hono/node-server';
import { criarApp } from './api/app.js';
import { criarRepositorio } from './api/repositorio.js';
import { ligarSite } from './api/site.js';
import { ligarAdm } from './api/adm.js';
import { config } from './config.js';
import { analisarEdital, provedorDaIa } from './ia/analisar-edital.js';
import { maxBytesPdf, obterEditalDoPncp } from './ia/documento.js';
import { criarPagamentos, modoDoToken } from './pagamentos/mercadopago.js';
import { criarDetalhes } from './pncp/detalhes.js';
import { sincronizarPncp } from './pncp/sincronizar.js';
import { executarColeta, situacaoColeta } from './services/collectors/index.js';
import { agendarCron } from './services/collectors/cron.js';
import { emHorarioDePico } from './pico.js';
import { configCiclo, roboLiberado } from './pagamentos/ciclo.js';
import { criarLogEstruturado } from './services/collectors/log.js';
import { fecharAbandonadas } from './services/collectors/execucoes.js';
import { timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { atualizarCapag } from './capag/atualizar.js';
import { criarClienteAdmin, criarClienteDoUsuario } from './supabase.js';
import { criarLog } from './util.js';
import { criarCofre } from './cofre.js';
import { ligarModoReal } from './api/modo-real.js';
import { ligarPdfProposta } from './api/pdf-proposta.js';
import { ligarEnvioProposta } from './api/proposta-envio.js';
import { ligarPropostaLocal } from './api/proposta-local.js';
import { ligarPncpAoVivo } from './api/pncp-ao-vivo.js';
import { criarGerenciador } from '../worker/gerenciador.js';
import { criarVigiaPropostas } from '../worker/vigia-propostas.js';
import { BllAdapter } from '../worker/adaptadores/BllAdapter.js';
import { criarAdaptador } from '../worker/adaptadores/index.js';
import { criarNavegadorRemoto } from '../worker/navegador-remoto.js';
import { canaisDoAmbiente } from '../worker/notificacoes.js';
import { coletarResultados } from './mercado/coletar.js';
import { descobrirRetro, dentroDaJanela, termosRetro } from './mercado/retro.js';
import { avisarRadares, enviadorDoAmbiente } from './radar/avisos.js';
import { canaisDoAmbiente as canaisDeEmail, enviarEmail } from '../worker/notificacoes.js';
import { lerEditaisAutomaticamente } from './ia/leitura-automatica.js';
import { prepararVigiaChat } from './vigia-chat/servidor.js';

const log = criarLog('servidor');

let admin;
try {
  admin = criarClienteAdmin();
  criarClienteDoUsuario('verificacao'); // confere se a chave pública também está configurada
} catch (e) {
  log.erro(e.message);
  process.exit(1);
}
let ia;
try {
  ia = provedorDaIa();
} catch (e) {
  log.erro(e.message);
  process.exit(1);
}
if (ia.chaveConfigurada) log.info(`Leitura de edital: ${ia.nome}, modelo ${ia.modelo}.`);
else log.aviso(`${ia.variavelChave} não definida: o servidor sobe, mas as análises de edital (${ia.nome}) vão falhar.`);

const repositorio = criarRepositorio({ admin, criarClienteDoUsuario });

let pagamentos = null;
if (config.mercadoPago.token) {
  pagamentos = criarPagamentos({
    token: config.mercadoPago.token, segredoWebhook: config.mercadoPago.segredoWebhook,
    urlSite: config.site.url, repositorio, log: criarLog('pagamentos'),
  });
  const modo = modoDoToken(config.mercadoPago.token);
  log.info(`Assinaturas: Mercado Pago em ${modo === 'real' ? 'MODO REAL (cobra de verdade)' : 'modo de teste'}.`);
  if (!config.mercadoPago.segredoWebhook) log.aviso('MP_WEBHOOK_SECRET não definida: a assinatura dos avisos não é conferida (os pagamentos continuam sendo reconsultados na API).');
} else {
  log.aviso('MP_ACCESS_TOKEN não definida: assinaturas desligadas.');
}

// Planos pagos vencidos (15 dias sem novo pagamento) voltam ao Free. Isentas nunca.
async function expirarPlanos() {
  try {
    const n = await repositorio.expirarPlanos();
    if (n) log.info(`Planos: ${n} organização(ões) voltaram ao Free (prazo pago terminou).`);
  } catch (e) { log.erro(`Planos: ${e.message}`); }
}
setTimeout(expirarPlanos, 30_000).unref();
setInterval(expirarPlanos, 60 * 60_000).unref();

const app = criarApp({
  repositorio,
  analisar: (entrada) => analisarEdital(entrada),
  obterEdital: obterEditalDoPncp,
  pagamentos,
  detalhes: criarDetalhes({ baseIntegracao: config.pncp.urlIntegracao }),
  opcoes: {
    origens: config.servidor.origens,
    analisesSimultaneas: config.servidor.analisesSimultaneas,
    textoMaxCaracteres: config.servidor.textoMaxCaracteres,
    pdfMaxBytes: maxBytesPdf(),
  },
  log: criarLog('api'),
  // Comprovante de cancelamento por e-mail (só se o Resend estiver configurado).
  enviarRecibo: canaisDeEmail().email ? (m) => enviarEmail(m, canaisDeEmail().email) : null,
});

// O site (pasta site/) sai pelo mesmo endereço da API.
// Busca ao vivo no PNCP (por palavra) e itens de cada compra.
ligarPncpAoVivo(app);


// Robô Turbo 2.0, modo real: cofre de credenciais + sessões com Playwright.
let cofre = null;
if (config.roboReal.chaveCofre) {
  try { cofre = criarCofre(config.roboReal.chaveCofre); } catch (e) { log.erro(e.message); }
} else {
  log.aviso('CREDENCIAIS_CHAVE não definida: cofre de credenciais e modo real do robô desligados.');
}
const gerenciadorReal = cofre ? criarGerenciador({
  admin, cofre, maxSessoes: config.roboReal.maxSessoes, maxSessoesServidor: config.roboReal.maxSessoesServidor, permitirNaoValidado: config.roboReal.permitirNaoValidado,
  headless: config.roboReal.headless, executavel: config.roboReal.executavel, log: criarLog('robo-real'),
  limiteInicial: config.roboReal.limiteInicial, sessoesMinimas: config.roboReal.sessoesIniciais,
  lancesLocais: process.env.ROBO_LOCAL_LANCES === 'permitir', // desligado por padrão
}) : null;
// Vigia do Chat (VIGIA_CHAT=1 e "ligado" na organização). Desligado: null, e nada abaixo muda.
const vigiaChat = prepararVigiaChat(app, { admin, log: criarLog('vigia-chat') });
ligarModoReal(app, {
  admin, cofre, gerenciador: gerenciadorReal, aoLerSala: vigiaChat?.aoLerSala,
  navegadorDisponivel: async () => { try { await import('playwright'); return true; } catch { return false; } },
});
// Envio da proposta ao portal (Fase 2 · Parte 9): simulação liberada; real bloqueado até validar.
ligarEnvioProposta(app, {
  admin, cofre, fabricaAdaptador: criarAdaptador, headless: config.roboReal.headless, executavel: config.roboReal.executavel, log: criarLog('proposta-envio'), aoSalvar: vigiaChat?.aoSalvarProposta,
});
// 5c: PDF da proposta direto (sem diálogo de impressão), atrás de PROPOSTA_PDF_DIRETO=1.
ligarPdfProposta(app, { executavel: config.roboReal.executavel });
// Compras.gov.br: proposta preenchida pelo robô local (PC do usuário), salva só após a confirmação.
ligarPropostaLocal(app, { admin, log: criarLog('proposta-local'), aoSalvar: vigiaChat?.aoSalvarProposta });

// Durabilidade (Fase 4): no boot, sessões que ficaram "ativas" no banco são fantasmas
// (o processo que as tocava morreu no reinício). Reconcilia: marca erro e libera o item.
if (gerenciadorReal) {
  gerenciadorReal.reconciliarAoIniciar()
    .then((n) => { if (n) log.aviso(`Robô: ${n} sessão(ões) interrompida(s) por reinício foram reconciliadas.`); })
    .catch((e) => log.erro(`Robô (reconciliar no boot): ${e.message}`));
  // Flags do robô no boot (só 0/1 e nomes; nenhum segredo): confere o que está ligado após cada deploy.
  log.info(`Robô flags: ${['ROBO_LEITURA_V2', 'ROBO_EXECUTOR_V2', 'ROBO_LEASE_V2', 'ROBO_MOTOR_V2', 'ROBO_RETENTATIVA_V2', 'ROBO_COMPARAR_MOTORES'].map((k) => `${k}=${process.env[k] === '1' ? '1' : '0'}`).join(' ')}`);
  // Etapa 6 (ROBO_LEASE_V2=1): renova o lease das sessões deste servidor e varre órfãs de lease vencido
  // (sessões de um servidor que morreu). Sem a flag, os timers não fazem nada.
  setInterval(() => { gerenciadorReal.renovarLeases().catch(() => {}); }, 15_000).unref?.();
  setInterval(() => { if (process.env.ROBO_LEASE_V2 === '1') gerenciadorReal.reconciliarAoIniciar().catch(() => {}); }, 60_000).unref?.();
}

// Janela do Robô Turbo 2.0: a cada minuto, fecha as sessões reais de quem saiu da janela
// (src/pagamentos/ciclo.js). A API e o banco também recusam o robô fora da janela.
if (gerenciadorReal) {
  setInterval(async () => {
    try {
      const n = await gerenciadorReal.encerrarSemAcesso(async (orgId) => {
        const { data } = await admin.from('organizacoes').select('plano, isento, plano_ate, robo_de, robo_ate').eq('id', orgId).maybeSingle();
        return roboLiberado(data);
      });
      if (n) log.info(`Robô: ${n} sessão(ões) encerrada(s) no fim da janela do ciclo.`);
    } catch (e) { log.erro(`Robô (janela do ciclo): ${e.message}`); }
  }, 60_000).unref();
}

// Vigia de propostas (ROBO_VIGIA_PROPOSTAS=sim): lê a página "Propostas" da BLL de cada
// credencial credencial_ok e avisa por e-mail quando uma disputa está marcada, chegando ou começou.
// Só leitura do portal. Horário: ROBO_VIGIA_CRON (padrão a cada 15 min, 6h-21h, seg-sáb).
if (cofre && (process.env.ROBO_VIGIA_PROPOSTAS || '').toLowerCase() === 'sim') {
  const logVigia = criarLog('vigia');
  const vigia = criarVigiaPropostas({
    admin, cofre, canais: canaisDoAmbiente(), log: logVigia,
    arquivoEstado: fileURLToPath(new URL('../.dados/vigia-propostas.json', import.meta.url)),
    criarAdaptador: (credencial) => new BllAdapter({
      credencial, carregarPlaywright: () => import('playwright'), headless: true,
      executavel: config.roboReal.executavel, log: logVigia,
    }),
  });
  agendarCron(process.env.ROBO_VIGIA_CRON || '*/15 6-21 * * 1-6', () => vigia.verificar(), { log: logVigia });
  logVigia.info('Vigia de propostas ligado (BLL).');
}

const logColeta = criarLogEstruturado('coleta');

// Modo ADM do site (/adm): login com ADMIN_LOGIN_EMAIL + senha, conteúdo editável.
const { sessaoAdm } = ligarAdm(app, { supabase: admin, log: criarLog('adm'), producao: config.site.url.startsWith('https://') });

// Navegador remoto (Compras.gov.br · Parte 0, só ADM): a pessoa faz o login do gov.br na
// tela do servidor. Só abre endereços do Compras.gov.br / gov.br.
const navegadorRemoto = criarNavegadorRemoto({ executavel: config.roboReal.executavel, log: criarLog('navegador-remoto') });
const HOSTS_REMOTOS = /(^|\.)gov\.br$/; // comprasnet, acesso (gov.br), serpro...
const urlPermitida = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && HOSTS_REMOTOS.test(x.hostname); } catch { return false; } };
const soAdm = (fn) => async (c) => {
  if (!sessaoAdm(c)) return c.json({ erro: 'Entre no modo ADM.' }, 401);
  if (c.req.method !== 'GET' && c.req.header('x-lh-adm') !== '1') return c.json({ erro: 'Pedido recusado.' }, 403);
  try { return await fn(c); } catch (e) { return c.json({ erro: e.message }, e.status || 500); }
};
app.post('/api/adm/navegador/abrir', soAdm(async (c) => {
  const { url = 'https://www.comprasnet.gov.br/seguro/loginPortalUASG.asp' } = await c.req.json().catch(() => ({}));
  if (!urlPermitida(url)) return c.json({ erro: 'Só endereços do Compras.gov.br / gov.br.' }, 400);
  return c.json(await navegadorRemoto.abrir(url));
}));
app.get('/api/adm/navegador/tela', soAdm(async (c) => new Response(await navegadorRemoto.tela(), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store' } })));
app.get('/api/adm/navegador/estado', soAdm(async (c) => c.json(await navegadorRemoto.estado())));
app.post('/api/adm/navegador/agir', soAdm(async (c) => {
  const acao = await c.req.json().catch(() => ({}));
  if (acao?.tipo === 'ir' && !urlPermitida(acao.url)) return c.json({ erro: 'Só endereços do Compras.gov.br / gov.br.' }, 400);
  return c.json(await navegadorRemoto.agir(acao || {}));
}));
app.post('/api/adm/navegador/conferir-sessao', soAdm(async (c) => c.json(await navegadorRemoto.conferirSessao())));
app.post('/api/adm/navegador/fechar', soAdm(async (c) => { await navegadorRemoto.fechar(); return c.json({ ok: true }); }));

// Disparo manual protegido: Authorization: Bearer <SCRAPER_ADMIN_TOKEN> ou sessão ADM.
function tokenConfere(c) {
  if (sessaoAdm(c)) return true;
  const esperado = config.coletores.tokenAdmin;
  const recebido = (c.req.header('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!esperado || !recebido) return false;
  const a = Buffer.from(recebido); const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}
app.get('/api/admin/coleta', (c) => (tokenConfere(c) ? c.json(situacaoColeta()) : c.json({ erro: 'Não autorizado.' }, 401)));
app.post('/api/admin/coleta', async (c) => {
  if (!tokenConfere(c)) return c.json({ erro: 'Não autorizado.' }, 401);
  const corpo = await c.req.json().catch(() => ({}));
  const permitidos = ['fontes', 'ufs', 'desde', 'ate', 'diasAtras', 'modo', 'modalidades', 'maxPaginas', 'simular'];
  const opcoes = Object.fromEntries(Object.entries(corpo || {}).filter(([k]) => permitidos.includes(k)));
  if (situacaoColeta().emExecucao) return c.json({ erro: 'Já existe uma coleta em andamento.', ...situacaoColeta() }, 409);
  const execucao = executarColeta(opcoes, { supabase: admin, log: logColeta, sinal: controleSync.signal });
  // erros de validação aparecem na hora; o resto roda em segundo plano
  const resultado = await Promise.race([execucao.then(() => null, (e) => e), new Promise((r) => setTimeout(() => r(null), 50))]);
  if (resultado instanceof Error) return c.json({ erro: resultado.message }, 400);
  execucao.catch((e) => logColeta.erro('manual.falhou', { erro: e.message }));
  return c.json({ iniciada: true, ...situacaoColeta() }, 202);
});

ligarSite(app, { publico: { supabaseUrl: config.supabase.url, supabaseChave: config.supabase.chavePublica, siteUrl: config.site.url, assinatura: configCiclo(), vigiaChat: !!vigiaChat },
  registrarCookies: async (r) => { const { error } = await admin.from('consentimentos_cookies').insert(r); if (error) throw error; } });

// No Render (variável RENDER=true), localhost nos links é sempre engano.
if (process.env.RENDER && /localhost|127\.0\.0\.1/.test(config.site.url)) {
  log.erro(`SITE_URL está como ${config.site.url}. Os links de e-mail e do Mercado Pago vão apontar para localhost. `
    + 'Defina SITE_URL=https://usolicitahub.com.br nas variáveis do Render.');
}

const servidor = serve({ fetch: app.fetch, port: config.servidor.porta }, (info) => {
  log.info(`Site do Uso LicitaHub em http://localhost:${info.port}  (API em /api, teste: /saude)`);
  log.info(`Endereço público (SITE_URL), usado nos e-mails e no Mercado Pago: ${config.site.url}`);
  log.info(`Origens liberadas (CORS): ${config.servidor.origens.join(', ')}`);
});
servidor.on('error', (erro) => {
  if (erro.code === 'EADDRINUSE') {
    log.erro(`A porta ${config.servidor.porta} já está em uso: o Uso LicitaHub provavelmente já está aberto em outra janela. `
      + 'Use a janela que já está aberta (http://localhost:' + config.servidor.porta + ') ou feche-a antes de abrir de novo.');
    process.exit(1);
  }
  throw erro;
});

// Faxina: análises presas (ex.: servidor reiniciado no meio de uma análise).
setInterval(async () => {
  try {
    const n = await repositorio.encerrarTravadas(30);
    if (n) log.aviso(`${n} análise(s) presa(s) marcada(s) como erro.`);
  } catch (e) {
    log.erro(e.message);
  }
}, 10 * 60_000).unref();

// CAPAG do Tesouro: confere 1x por dia; só baixa de novo se o cache tiver mais de 7 dias.
async function capagAgora() {
  try { await atualizarCapag({ supabase: admin, log: criarLog('capag') }); } catch (e) { log.erro(`CAPAG: ${e.message}`); }
}
if (config.servidor.syncIntervaloMin > 0) {
  setTimeout(capagAgora, 60_000).unref();
  setInterval(capagAgora, 24 * 60 * 60_000).unref();
}

// Sincronização automática (incremental) com o PNCP.
const controleSync = new AbortController();
let sincronizando = false;
async function sincronizarAgora() {
  if (sincronizando) return;
  sincronizando = true;
  try {
    const r = await sincronizarPncp({ modo: 'atualizacao' }, { supabase: admin, log: criarLog('pncp'), sinal: controleSync.signal });
    log.info(`PNCP: ${r.gravados} licitação(ões) gravada(s), ${r.ignorados} ignorada(s), ${r.falhas.length} falha(s).`);
    if (r.status !== 'concluida') logColeta.erro('ALERTA_COLETA', { origem: 'sincronizador-antigo', status: r.status, falhas: r.falhas.length, gravados: r.gravados, primeiraFalha: r.interrompido || r.falhas[0]?.mensagem });
  } catch (e) {
    if (e.codigo === 'em_andamento') log.aviso(`Sincronização com o PNCP pulada: ${e.message}`);
    else if (!controleSync.signal.aborted) logColeta.erro('ALERTA_COLETA', { origem: 'sincronizador-antigo', status: 'erro', primeiraFalha: e.message });
  } finally {
    sincronizando = false;
  }
}
// Coletores próprios (src/services/collectors). Com ENABLE_SCRAPER_CRON ligado, o cron
// assume a sincronização incremental e o laço antigo (SYNC_INTERVALO_MIN) fica desligado.
async function coletarAgendado() {
  try {
    await executarColeta({ limpar: true }, { supabase: admin, log: logColeta, sinal: controleSync.signal });
  } catch (e) {
    if (e.codigo === 'em_andamento') logColeta.aviso('cron.pulado', { motivo: e.message });
    else if (!controleSync.signal.aborted) logColeta.erro('cron.falhou', { erro: e.message });
  }
}
// Na subida: fecha execuções que ficaram "executando" porque o servidor anterior caiu.
setTimeout(async () => {
  try {
    const n = await fecharAbandonadas(admin);
    if (n) logColeta.aviso('execucoes.abandonadas_fechadas', { quantidade: n });
  } catch (e) { logColeta.aviso('execucoes.abandonadas_falhou', { erro: e.message }); }
}, 5_000).unref();

if (config.coletores.cron) {
  if (config.servidor.syncIntervaloMin > 0) logColeta.info('sincronizador_antigo.desligado', { motivo: 'ENABLE_SCRAPER_CRON ligado: o coletor novo assume' });
  try {
    agendarCron(config.coletores.agenda, coletarAgendado, { log: logColeta });
    logColeta.info('cron.ligado', { agenda: config.coletores.agenda, fontes: config.coletores.fontes, ufs: config.coletores.ufs.length ? config.coletores.ufs : 'todas', modo: config.coletores.modo });
  } catch (e) {
    log.erro(`SCRAPER_CRON_SCHEDULE inválido: ${e.message}`);
  }
}

if (config.servidor.syncIntervaloMin > 0 && !config.coletores.cron) {
  setTimeout(sincronizarAgora, 15_000).unref();
  setInterval(sincronizarAgora, config.servidor.syncIntervaloMin * 60_000).unref();
  log.info(`Sincronização automática com o PNCP a cada ${config.servidor.syncIntervaloMin} min.`);
}

// Inteligência de mercado: resultados homologados do PNCP (vencedores e preços).
// MERCADO_INTERVALO_MIN=0 desliga. Cada rodada consulta até MERCADO_LOTE compras.
const mercadoMin = Number(process.env.MERCADO_INTERVALO_MIN ?? 30);
const mercadoLote = Number(process.env.MERCADO_LOTE ?? 25);
let coletando = false;
const retroLigada = process.env.MERCADO_RETRO !== '0';
const retroHoras = process.env.MERCADO_RETRO_HORAS ?? '0-6';
const retroMeses = Number(process.env.MERCADO_RETRO_MESES ?? 12);
const retroLimiteMb = Number(process.env.MERCADO_LIMITE_MB ?? 400);
const retroTermosExtras = (process.env.MERCADO_RETRO_TERMOS || '').split(',').map((t) => t.trim()).filter(Boolean);
let ultimaDescoberta = 0;
async function coletarMercado() {
  if (coletando) return;
  // Horário de pico (noite e fim de semana): a coleta pesada espera; a madrugada retroativa segue.
  if (emHorarioDePico() && !(retroLigada && dentroDaJanela(retroHoras))) return;
  coletando = true;
  try {
    // Fase 3: de madrugada (MERCADO_RETRO_HORAS), descobre compras antigas dos termos dos
    // clientes (no máximo 1 vez por hora) e completa os lotes com a fila retroativa.
    const noturno = retroLigada && dentroDaJanela(retroHoras);
    if (noturno && Date.now() - ultimaDescoberta >= 60 * 60_000) {
      ultimaDescoberta = Date.now();
      const termos = await termosRetro(admin, { extras: retroTermosExtras });
      const d = await descobrirRetro({ termos, meses: retroMeses, limiteMb: retroLimiteMb }, { supabase: admin, log: criarLog('mercado'), sinal: controleSync.signal });
      if (d.parado) logColeta.erro('ALERTA_COLETA', { origem: 'mercado-retro', status: 'parado', primeiraFalha: d.parado });
      else if (d.paginas) log.info(`Mercado retro: ${d.termos} termo(s), ${d.paginas} página(s), ${d.enfileiradas} compra(s) nova(s) na fila.`);
    }
    const r = await coletarResultados({ lote: noturno ? mercadoLote * 2 : mercadoLote, retro: noturno }, { supabase: admin, log: criarLog('mercado'), sinal: controleSync.signal });
    if (r.compras || r.erros) {
      log.info(`Mercado: ${r.compras} compra(s) consultada(s) (${r.retro} retroativa(s)), ${r.resultados} resultado(s) gravado(s), ${r.semResultado} ainda sem resultado, ${r.erros} erro(s).`);
    }
  } catch (e) {
    if (!controleSync.signal.aborted) log.erro(`Mercado: ${e.message}`);
  } finally {
    coletando = false;
  }
}
if (mercadoMin > 0) {
  setTimeout(coletarMercado, 5 * 60_000).unref();
  setInterval(coletarMercado, mercadoMin * 60_000).unref();
  log.info(`Inteligência de mercado: coleta de resultados do PNCP a cada ${mercadoMin} min.`);
}

// Aviso por e-mail dos NOVOS editais de cada radar (resumo diário).
// RADAR_AVISO=0 desliga; RADAR_AVISO_CRON muda o horário (Brasília; padrão 7h).
if (process.env.RADAR_AVISO !== '0') {
  const canaisEmail = canaisDeEmail();
  const enviarRadar = enviadorDoAmbiente(canaisEmail);
  if (!enviarRadar) {
    log.aviso('RESEND_API_KEY não definida: avisos do Radar por e-mail desligados.');
  } else {
    const agendaRadar = process.env.RADAR_AVISO_CRON || '0 7 * * *';
    let avisando = false;
    try {
      agendarCron(agendaRadar, async () => {
        if (avisando) return;
        avisando = true;
        try {
          const r = await avisarRadares({ supabase: admin, enviar: enviarRadar, site: canaisEmail.site, log: criarLog('radar') });
          log.info(`Radar: ${r.emails} e-mail(s) enviado(s), ${r.licitacoes} licitação(ões) nova(s) em ${r.comNovidade} de ${r.radares} radar(es), ${r.falhas} falha(s).`);
          if (r.falhas) logColeta.erro('ALERTA_COLETA', { origem: 'radar-avisos', status: 'parcial', falhas: r.falhas, emails: r.emails });
        } catch (e) {
          logColeta.erro('ALERTA_COLETA', { origem: 'radar-avisos', status: 'erro', primeiraFalha: e.message });
        } finally { avisando = false; }
      }, { log: logColeta });
      log.info(`Avisos do Radar por e-mail: ${agendaRadar} (horário de Brasília).`);
    } catch (e) { log.erro(`RADAR_AVISO_CRON inválido: ${e.message}`); }
  }
}

// Leitura automática de editais (só organizações que ligaram a opção; respeita a cota).
const leituraMin = Number(process.env.LEITURA_AUTOMATICA_MIN ?? 20);
async function lerAutomaticamente() {
  if (!ia.chaveConfigurada) return;
  try {
    const r = await lerEditaisAutomaticamente({}, { supabase: admin, analisar: app.analisarAutomaticamente, log: criarLog('ia-auto') });
    if (r.iniciadas || r.semCota) {
      log.info(`Leitura automática: ${r.iniciadas} análise(s) iniciada(s)${r.semCota ? `, ${r.semCota} organização(ões) sem cota` : ''}.`);
    }
  } catch (e) { log.erro(e.message); }
}
if (leituraMin > 0) {
  setTimeout(lerAutomaticamente, 2 * 60_000).unref();
  setInterval(lerAutomaticamente, leituraMin * 60_000).unref();
}

function encerrar(sinal) {
  log.info(`Encerrando (${sinal})...`);
  controleSync.abort(new Error('Servidor encerrando.'));
  gerenciadorReal?.encerrarTudo().catch(() => {});
  servidor.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5_000).unref();
}
process.once('SIGINT', () => encerrar('SIGINT'));
process.once('SIGTERM', () => encerrar('SIGTERM'));
