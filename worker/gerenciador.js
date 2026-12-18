// Gerenciador das sessões do modo real (roda dentro do servidor da API).
// Cria a sessão no banco, abre a credencial do cofre, escolhe o adaptador do
// portal e liga tudo. As escritas usam o cliente admin (service role): as
// tabelas do modo real não aceitam escrita vinda do navegador.
import { travaSessaoBll } from './bll-flags.js';
import { criarAdaptador, situacaoDosPortais } from './adaptadores/index.js';
import { criarTelemetria, modoTelemetria } from './telemetria.js';
import { SessaoReal, leituraV2Ligada, executorV2Ligado } from './sessao.js';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { PonteLocalAdapter } from './adaptadores/PonteLocalAdapter.js';

// Portais acompanhados pelo ROBÔ LOCAL (o login do gov.br barra o servidor com captcha).
// BLL (Etapa C, 12/12): o robô do PC lê a sala no Chrome da pessoa. Lance BLL pelo servidor segue travado
// (travaSessaoBll: ROBO_BLL_LANCE=0 e etapa 'leitura'); o lance com confirmação sai no próprio PC (BLL_LANCE=1).
export const PORTAIS_ROBO_LOCAL = Object.freeze(['comprasnet', 'bll']);
import { canaisDoAmbiente, criarNotificador } from './notificacoes.js';
import { criarPareamento } from './pareamento.js';
import { cautelaInicial, classificarFalhaLogin, conferirFornecedor, podeConectar, snapshotFornecedor } from './fases.js';

export class ErroModoReal extends Error {
  constructor(mensagem, status = 400, codigo = 'modo_real') {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

const num = (v) => (v == null ? null : Number(v));

// Palavras que identificam o produto (sem acentos, sem palavras curtas e sem medidas soltas).
const palavras = (t) => new Set(String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !['item', 'lote', 'para', 'com', 'tipo', 'unidade'].includes(w)));

/** Fechamentos parecidos com a descrição do item (pelo menos 40% das palavras em comum). */
export function historicoParecido(descricao, linhas, minimo = 0.4) {
  const alvo = palavras(descricao);
  if (!alvo.size) return [];
  return linhas.filter((h) => {
    const p = palavras(h.descricao);
    let comum = 0;
    for (const w of alvo) if (p.has(w)) comum += 1;
    return comum / Math.min(alvo.size, p.size || 1) >= minimo;
  }).map((h) => ({ desagioPct: num(h.desagio_pct), descricao: h.descricao }));
}
const itemDoBanco = (r) => ({
  id: r.id, organizacaoId: r.organizacao_id, plataforma: r.plataforma, descricao: r.descricao,
  teto: num(r.max_price), custo: num(r.supplier_cost), piso: num(r.min_floor_price), decremento: num(r.decremento) ?? 0.01,
  reducaoTipo: r.reducao_tipo || 'minima', reducaoValor: num(r.reducao_valor),
  intervaloSeg: r.intervalo_seg ?? 20, nossoPorte: r.nosso_porte || 'demais', fugirEmpate: !!r.fugir_empate, quantidade: r.quantidade || 1,
  sniperSeg: r.sniper_seg ?? 0, margemMinPct: num(r.margem_min_pct), empresaId: r.empresa_id ?? null,
  disputaEm: r.disputa_em ?? null, regrasEdital: r.regras_edital ?? null,
  faixaMinPct: num(r.faixa_min_pct), faixaMaxPct: num(r.faixa_max_pct), maxLancesMinuto: r.max_lances_minuto ?? null,
});

/** Porte do Cadastro de Fornecedor -> porte do item do robô (LC 123). */
export const porteDoItem = (porte) => ({ MEI: 'me', ME: 'me', EPP: 'epp' })[String(porte || '').toUpperCase()] || null;

/**
 * @param {object} deps
 * @param {object} deps.admin             cliente Supabase com a chave secreta
 * @param {ReturnType<import('../src/cofre.js').criarCofre>|null} deps.cofre
 * @param {() => Promise<object>} [deps.carregarPlaywright]
 * @param {(portal: string, deps: object) => object} [deps.fabricaAdaptador]  troca nos testes
 */
/**
 * Parada de emergência (Fase 2 · Parte 10): pausa (ou encerra) TODAS as sessões ativas das
 * organizações informadas. Uma falha não impede as outras. Devolve { afetadas, falhas }.
 * @param {Iterable<{ sessao: { id, organizacao_id }, pausar: Function, encerrar: Function }>} sessoes
 */
export async function emergenciaNasSessoes(sessoes, organizacoes, acao = 'pausar') {
  const orgs = new Set([...organizacoes].map(String));
  const alvo = [...sessoes].filter((s) => orgs.has(String(s.sessao?.organizacao_id)));
  // Etapa 8 (PARAR TUDO < 1 s): todas as sessões ao MESMO tempo. pausar() trava o motor e cancela os
  // comandos na fila de forma síncrona; só a gravação no banco é esperada (em paralelo, não em fila).
  const resultados = await Promise.allSettled(alvo.map((s) => {
    try {
      return Promise.resolve(acao === 'parar' ? s.encerrar('Parada de emergência acionada pelo operador.') : s.pausar());
    } catch (e) { return Promise.reject(e); }
  }));
  const falhas = resultados.map((r, i) => (r.status === 'rejected' ? { sessao: alvo[i].sessao.id, erro: r.reason?.message || String(r.reason) } : null)).filter(Boolean);
  return { afetadas: alvo.length - falhas.length, falhas };
}

// Etapa 6 (flag ROBO_LEASE_V2, padrão DESLIGADA): lease da sessão no banco. Cada servidor renova
// robo_sessoes.atualizado_em das sessões que toca; sessão "ativa" com lease vencido = órfã (o processo
// morreu). Dois servidores ao mesmo tempo (deploy do Render sobrepõe instâncias) não tomam a sessão
// um do outro, e o mesmo item não conecta em dois servidores.
export const leaseV2Ligado = () => process.env.ROBO_LEASE_V2 === '1';
export const LEASE_MS = 60_000;
export const RENOVAR_LEASE_MS = 15_000;
export const STATUS_ATIVOS = ['iniciando', 'conectado', 'reconectando', 'pausado'];
/** Lease vencido? (sem data = vencido) */
export function leaseVencido(atualizadoEm, agora = Date.now(), leaseMs = LEASE_MS) {
  const t = Date.parse(atualizadoEm || '');
  return !Number.isFinite(t) || agora - t > leaseMs;
}
/** Texto da órfã: lances NUNCA retomam sozinhos depois de um reinício. */
export function motivoOrfa(modo) {
  return modo === 'lances'
    ? 'O servidor reiniciou durante a sessão de LANCES. Por segurança o robô NÃO retoma lances sozinho: confira a sala e reconecte.'
    : 'O servidor reiniciou durante a sessão. Reconecte o robô para continuar (o robô do PC segue aberto e reconecta sozinho).';
}

export function criarGerenciador({
  admin, cofre, carregarPlaywright = () => import('playwright'), fabricaAdaptador = criarAdaptador,
  maxSessoes = 10, maxSessoesServidor = 60, permitirNaoValidado = false, headless = true, executavel = null, log = console, canais = canaisDoAmbiente(),
  limiteInicial = 2000, sessoesMinimas = 3, intervaloTesteMs = 90_000, tempoTesteMs = 90_000,
  lancesLocais = false, // ROBO_LOCAL_LANCES=permitir: lances pelo robô local (além de comprasnet.validado)
}) {
  const ativas = new Map(); // sessao_id -> SessaoReal
  const locais = new Map(); // sessao_id -> { chave, adaptador }: ponte com o robô local
  const pareamento = criarPareamento(); // Etapa G: códigos curtos (2 min, 1 uso)
  // Chave do robô local que SOBREVIVE a reconexões E a reinícios do servidor: o segredo é calculado
  // (HMAC de usuário + item com a chave do servidor), não sorteado. Uma sessão nova do mesmo item tem
  // o mesmo segredo, então o programa já aberto segue sozinho (quedas de 08/12/2026, Ceará 568/2026).
  const chaveServidor = process.env.ROBO_LOCAL_SEGREDO || process.env.CREDENCIAIS_CHAVE || process.env.SUPABASE_SECRET_KEY || randomBytes(32).toString('hex');
  const segredoDe = (usuarioId, itemId) => createHmac('sha256', chaveServidor).update(`robo-local|${usuarioId}|${itemId}`).digest('base64url');
  const testes = new Map(); // "user|portal" -> instante do último teste de login (evita bloquear a conta no portal)

  async function falhaBanco(promessa, texto) {
    const { data, error } = await promessa;
    if (error) throw new ErroModoReal(`${texto}: ${error.message}`, 500, 'banco');
    return data;
  }

  async function linhaCredencial(userId, portal) {
    if (!cofre) throw new ErroModoReal('O cofre de credenciais não está configurado no servidor (CREDENCIAIS_CHAVE).', 503, 'sem_cofre');
    const linha = await falhaBanco(admin.from('portal_credentials').select('id, segredo_cifrado, situacao, login_mascarado').eq('user_id', userId).eq('portal', portal).maybeSingle(), 'Falha ao ler o cofre');
    if (!linha) throw new ErroModoReal('Salve a credencial deste portal no cofre antes de conectar.', 409, 'sem_credencial');
    return linha;
  }
  async function abrirSegredo(linha, userId, portal) {
    const segredo = cofre.decifrar(linha.segredo_cifrado, { dono: userId, portal });
    await admin.from('portal_credentials').update({ ultimo_uso_em: new Date().toISOString() }).eq('id', linha.id);
    return segredo;
  }
  /** Grava a situação da credencial (nunca derruba a operação se o banco falhar). */
  async function marcarSituacao(userId, portal, situacao, detalhe = null, testado = false) {
    const agora = new Date().toISOString();
    const { error } = await admin.from('portal_credentials')
      .update({ situacao, situacao_detalhe: detalhe ? String(detalhe).slice(0, 500) : null, situacao_em: agora, ...(testado ? { testado_em: agora } : {}) })
      .eq('user_id', userId).eq('portal', portal);
    if (error) log.erro?.(`Falha ao gravar a situação da credencial: ${error.message}`);
  }
  /** Cada login (teste ou conexão) atualiza a situação da credencial. */
  function vigiarLogin(adaptador, userId, portal, testado = false) {
    const original = adaptador.login.bind(adaptador);
    adaptador.login = async (...args) => {
      try {
        const r = await original(...args);
        await marcarSituacao(userId, portal, 'credencial_ok', null, testado);
        return r;
      } catch (e) {
        const c = classificarFalhaLogin(e);
        if (c) await marcarSituacao(userId, portal, c.situacao, c.detalhe, testado);
        throw e;
      }
    };
    return adaptador;
  }
  const etapaDe = (portal) => situacaoDosPortais()[portal]?.etapa || 'mapeamento';

  return {
    situacao: () => ({ ativas: ativas.size, maxSessoes, maxSessoesServidor, lancesLocais, portais: situacaoDosPortais() }),

    /** Sessões vivas das organizações dadas (lista "Sessões abertas" com o botão Encerrar). */
    listar: (organizacoes) => [...ativas.values()].filter((s) => organizacoes.includes(s.sessao.organizacao_id)).map((s) => ({ ...s.sessao, robo_item_id: s.sessao.robo_item_id })),

    /** Conecta um item do robô a um pregão real. Quem chama já conferiu que o usuário é membro da organização. */
    async iniciar({ usuario, item: linhaItem, pregao, lote = null, modo = 'monitorar', empresaId = null, origem = 'servidor', confirmarCada = true, capturaImagem = false }) {
      const local = origem === 'local';
      // Limite POR USUÁRIO (antes era o servidor inteiro com 3): várias salas de portais diferentes ao mesmo tempo.
      const doUsuario = [...ativas.values()].filter((s) => s.donoId === usuario?.id).length;
      if (doUsuario >= maxSessoes) throw new ErroModoReal(`Você já tem ${maxSessoes} sessões reais abertas. Encerre uma em "Sessões abertas" antes.`, 429, 'limite');
      if (ativas.size >= maxSessoesServidor) throw new ErroModoReal(`O servidor está no limite de ${maxSessoesServidor} sessões reais. Tente em instantes.`, 429, 'limite_servidor');
      for (const s of ativas.values()) {
        if (s.sessao.robo_item_id === linhaItem.id) throw new ErroModoReal('Este item já está conectado a uma sala.', 409, 'ja_conectado');
      }
      if (leaseV2Ligado()) {
        // Sessão única ENTRE servidores: outra sessão ativa do item com lease vivo = outro servidor a toca.
        const { data: vivas } = await admin.from('robo_sessoes').select('id, atualizado_em').eq('robo_item_id', linhaItem.id).in('status', STATUS_ATIVOS);
        if ((vivas || []).some((v) => !ativas.has(v.id) && !leaseVencido(v.atualizado_em))) {
          throw new ErroModoReal('Este item já está conectado a uma sala em outro servidor (deploy em andamento?). Aguarde 1 minuto e tente de novo.', 409, 'ja_conectado_outro');
        }
      }
      const item = itemDoBanco(linhaItem);
      if (item.plataforma === 'pncp') throw new ErroModoReal('O PNCP só publica as compras: conecte o item ao portal onde a disputa acontece.', 400, 'portal');
      // Nunca lance sem o piso CONFIRMADO pela pessoa (o piso pode ter vindo de uma sugestão).
      if (modo === 'lances' && !confirmarCada && linhaItem.piso_confirmado === false) {
        throw new ErroModoReal('Confirme o piso deste item (o menor valor que você aceita) antes de deixar o robô dar lances. Edite o item no Robô Turbo 2.0.', 409, 'piso_nao_confirmado');
      }
      if (item.plataforma === 'bll') {
        const bll = travaSessaoBll({ modo, confirmarCada, origem });
        if (!bll.ok) throw new ErroModoReal(bll.mensagem, 409, bll.codigo);
      }
      if (local) {
        if (!PORTAIS_ROBO_LOCAL.includes(item.plataforma)) throw new ErroModoReal('O robô local só atende o Compras.gov.br e a BLL por enquanto.', 400, 'portal');
        if (modo !== 'monitorar' && !lancesLocais) throw new ErroModoReal('Pelo robô local o Compras.gov.br está só acompanhando: lances ainda não autorizados neste servidor (ROBO_LOCAL_LANCES).', 409, 'somente_monitorar');
      }
      // Travas das fases: situação da credencial + etapa do portal (+ cautela nos primeiros lances).
      // Robô local: o login é feito pela pessoa no Chrome dela (nenhuma credencial do cofre é usada).
      const linhaCred = local ? { situacao: 'credencial_ok', login_mascarado: null } : await linhaCredencial(usuario.id, item.plataforma);
      const pode = podeConectar({ etapaPortal: etapaDe(item.plataforma), situacaoCredencial: linhaCred.situacao || 'nao_testada', modo, permitirNaoValidado });
      if (!pode.ok) throw new ErroModoReal(pode.mensagem, pode.status, pode.codigo);
      // Cadastro de Fornecedor: a empresa que disputa (do pedido ou já vinculada ao item).
      // Pessoa física (Compras.gov.br pelo robô local): disputa com o CPF do login gov.br da própria
      // pessoa; sem empresa do cadastro. O CPF não é guardado: só o rótulo.
      const pf = local && empresaId === 'pf';
      const idEmpresa = pf ? null : (empresaId || item.empresaId);
      const empresa = pf ? { id: null, organizacao_id: item.organizacaoId, cnpj: '', razao_social: 'Pessoa física (login gov.br)', nome_fantasia: null, porte: null, ativo: true } : idEmpresa ? await falhaBanco(admin.from('empresas')
        .select('id, organizacao_id, cnpj, razao_social, nome_fantasia, porte, ativo')
        .eq('id', idEmpresa).eq('organizacao_id', item.organizacaoId).maybeSingle(), 'Falha ao ler a empresa') : null;
      const forn = pf ? { ok: true } : conferirFornecedor({ empresa, item, modo });
      if (!forn.ok) throw new ErroModoReal(forn.mensagem, forn.status, forn.codigo);
      // Cautela inicial: só quando o servidor pede (ROBO_REAL_CAUTELA=1). O modo automático é escolha
      // explícita da pessoa, com piso confirmado; a trava de valor total bloqueava o 1º uso real.
      if (modo === 'lances' && !confirmarCada && process.env.ROBO_REAL_CAUTELA === '1') {
        const { count } = await admin.from('robo_sessoes').select('id', { count: 'exact', head: true })
          .eq('organizacao_id', item.organizacaoId).eq('modo', 'lances').eq('status', 'encerrada').is('erro', null);
        const cautela = cautelaInicial({ teto: item.teto, quantidade: item.quantidade, sessoesConcluidas: count ?? 0, limite: limiteInicial, sessoesMinimas });
        if (!cautela.ok) throw new ErroModoReal(cautela.mensagem, cautela.status, cautela.codigo);
      }
      const credencial = local ? null : await abrirSegredo(linhaCred, usuario.id, item.plataforma);

      const fornecedor = snapshotFornecedor(empresa, { situacaoCredencial: linhaCred.situacao || 'nao_testada', loginMascarado: linhaCred.login_mascarado || null });
      // "Nós: ME/EPP" vem do porte da empresa cadastrada (antes ficava "Demais").
      const porte = porteDoItem(empresa.porte);
      if (porte) item.nossoPorte = porte;
      await falhaBanco(admin.from('robo_itens').update({ pregao_ref: pregao, lote_ref: lote, empresa_id: empresa.id, ...(porte ? { nosso_porte: porte } : {}) }).eq('id', item.id), 'Falha ao gravar o pregão no item');
      const sessao = await falhaBanco(admin.from('robo_sessoes').insert({
        organizacao_id: item.organizacaoId, robo_item_id: item.id, user_id: usuario.id, portal: item.plataforma,
        pregao_ref: pregao, lote_ref: lote, modo, empresa_id: empresa.id, empresa_snapshot: fornecedor,
      }).select('*').single(), 'Falha ao criar a sessão');

      const adaptador = local ? new PonteLocalAdapter({ portal: item.plataforma, log, lances: modo === 'lances', limites: { piso: item.piso, teto: item.teto }, leituraV2: leituraV2Ligada(), executorV2: executorV2Ligado(), passoMinimo: item.decremento ?? 0.01, faixa: { minPct: item.faixaMinPct ?? null, maxPct: item.faixaMaxPct ?? null } }) : vigiarLogin(fabricaAdaptador(item.plataforma, { credencial, carregarPlaywright, permitirNaoValidado, headless, executavel, log, cnpjEsperado: fornecedor.cnpj, razaoSocial: fornecedor.razao_social }), usuario.id, item.plataforma);
      // Camada preditiva: histórico de fechamentos parecidos com o item.
      const { data: linhasHist } = await admin.from('robo_historico').select('descricao, desagio_pct')
        .eq('organizacao_id', item.organizacaoId).order('encerrado_em', { ascending: false }).limit(500);
      const historico = historicoParecido(item.descricao, linhasHist || []);
      // Alertas por e-mail para quem conectou o robô (se a pessoa pediu no perfil).
      const { data: perfil } = await admin.from('perfis').select('alerta_email').eq('id', usuario.id).maybeSingle();
      const notificar = criarNotificador({ email: usuario.email || null, alertaEmail: !!perfil?.alerta_email }, canais, { log });
      const base = { sessao_id: sessao.id, organizacao_id: item.organizacaoId, robo_item_id: item.id };
      sessao.confirmar_cada_lance = modo === 'lances' && confirmarCada; // só em memória
      sessao.captura_imagem = !!capturaImagem && modo !== 'lances'; // só em memória; só SOMBRA, só esta sessão
      // Telemetria (Etapa 1): robo_eventos, sanitizada; ROBO_TELEMETRIA=0 desliga.
      const telemetria = criarTelemetria({
        ligada: process.env.ROBO_TELEMETRIA !== '0', log,
        inserir: (linhas) => falhaBanco(admin.from('robo_eventos').insert(linhas), 'Falha ao gravar a telemetria'),
        base: {
          organizacao_id: item.organizacaoId, sessao_id: sessao.id, robo_item_id: item.id, portal: item.plataforma,
          pregao: pregao, item: lote, modo: modoTelemetria(sessao), flags: { origem, telemetria: true },
        },
      });
      const s = new SessaoReal({
        sessao, item, adaptador, log, fornecedor, telemetria,
        gravar: (ev) => falhaBanco(admin.from('auction_live_bids').insert({
          ...base, tipo: ev.tipo, autor: ev.autor ?? null, porte: ev.porte ?? null, valor: ev.valor ?? null, fase: ev.fase ?? null, texto: ev.texto ?? null,
        }), 'Falha ao gravar o evento'),
        atualizarSessao: (campos) => falhaBanco(admin.from('robo_sessoes').update(campos).eq('id', sessao.id), 'Falha ao atualizar a sessão'),
        atualizarItem: (campos) => falhaBanco(admin.from('robo_itens').update(campos).eq('id', item.id), 'Falha ao atualizar o item'),
        historico,
        notificar,
        salvarFechamento: ({ preco, vencemos, lances }) => falhaBanco(admin.from('robo_historico').insert({
          organizacao_id: item.organizacaoId, robo_item_id: item.id, origem: 'disputa', portal: item.plataforma,
          descricao: item.descricao, teto: item.teto, preco_fechamento: preco, vencemos, lances,
        }), 'Falha ao gravar o histórico'),
        salvarPerfis: async (perfis) => {
          for (const c of perfis) {
            const identificador = c.cnpj || c.autor;
            const { data: atual } = await admin.from('robo_concorrentes').select('disputas, lances')
              .eq('organizacao_id', item.organizacaoId).eq('portal', item.plataforma).eq('identificador', identificador).maybeSingle();
            await falhaBanco(admin.from('robo_concorrentes').upsert({
              organizacao_id: item.organizacaoId, portal: item.plataforma, identificador, cnpj: c.cnpj || null,
              disputas: (atual?.disputas || 0) + 1, lances: (atual?.lances || 0) + c.lances,
              resposta_mediana_ms: c.respostaMedianaMs, agressividade_pct: c.agressividadePct, perfil: c.perfil,
              atualizado_em: new Date().toISOString(),
            }, { onConflict: 'organizacao_id,portal,identificador' }), 'Falha ao gravar o perfil');
          }
        },
      });
      s.donoId = usuario?.id;
      ativas.set(sessao.id, s);
      // Chave do robô local: só vale para ESTA sessão, só envia leituras e morre com ela.
      const segredo = local ? segredoDe(usuario?.id, linhaItem.id) : null;
      const chaveLocal = local ? `${sessao.id}.${segredo}` : null;
      if (local) { adaptador.disputaEm = linhaItem.disputa_em ?? null; locais.set(sessao.id, { chave: chaveLocal, adaptador, segredo }); }
      const fim = s.encerrar.bind(s);
      s.encerrar = async (...args) => { try { await fim(...args); } finally { ativas.delete(sessao.id); locais.delete(sessao.id); pareamento.revogarSessao(sessao.id); } };
      s.iniciar(); // segue em segundo plano; o andamento chega pela tabela robo_sessoes
      return local ? { ...sessao, chave_local: chaveLocal } : sessao;
    },

    /**
     * FASE 1: testa só o login com a credencial do cofre (sem pregão, sem sala, sem lance).
     * Devolve { ok, situacao, detalhe }. Um teste por portal a cada intervaloTesteMs.
     */
    async testarLogin({ usuario, portal }) {
      if (portal === 'pncp' || portal === 'outros') throw new ErroModoReal('Este portal não tem login de disputa.', 400, 'portal');
      if (etapaDe(portal) === 'mapeamento' && !permitirNaoValidado) {
        throw new ErroModoReal('O login deste portal ainda não foi mapeado no Robô Turbo 2.0. A credencial fica guardada até lá.', 409, 'login_nao_mapeado');
      }
      const chave = `${usuario.id}|${portal}`;
      const ultimo = testes.get(chave) || 0;
      if (Date.now() - ultimo < intervaloTesteMs) {
        throw new ErroModoReal(`Aguarde ${Math.ceil((intervaloTesteMs - (Date.now() - ultimo)) / 1000)} s para testar de novo (muitas tentativas seguidas podem bloquear a conta no portal).`, 429, 'teste_recente');
      }
      testes.set(chave, Date.now());
      const linha = await linhaCredencial(usuario.id, portal);
      const credencial = await abrirSegredo(linha, usuario.id, portal);
      // O teste usa a etapa "login": não precisa de sala mapeada.
      const adaptador = vigiarLogin(fabricaAdaptador(portal, { credencial, carregarPlaywright, permitirNaoValidado, headless, executavel, log }), usuario.id, portal, true);
      let relogio;
      try {
        await Promise.race([
          (async () => { await adaptador.abrir(); await adaptador.login(); })(),
          new Promise((_, falha) => { relogio = setTimeout(() => falha(Object.assign(new Error('O portal demorou demais para responder.'), { codigo: 'tempo' })), tempoTesteMs); }),
        ]);
        return { ok: true, situacao: 'credencial_ok', detalhe: 'O robô entrou no portal com a sua credencial.' };
      } catch (e) {
        const c = classificarFalhaLogin(e);
        log.aviso?.(`Teste de login ${portal}: ${e.codigo || 'erro'} ${e.message}`);
        const detalhe = e.codigo === 'bll_servidor_desligado'
          ? 'O teste de login da BLL está desligado no servidor (ROBO_BLL_SERVIDOR=0). A sua senha não foi testada: peça para ligar o teste de login e tente de novo.'
          : c?.detalhe || e.message;
        return { ok: false, situacao: c?.situacao || linha.situacao || 'nao_testada', detalhe, codigo: e.codigo || 'erro' };
      } finally {
        clearTimeout(relogio);
        try { await adaptador.close?.(); } catch { /* navegador já fechado */ }
      }
    },

    marcarSituacao,

    /** Etapa G: código curto (2 min, 1 uso) para o robô do PC buscar a chave desta sessão. */
    codigoPareamento(sessaoId) {
      if (!locais.get(sessaoId) || !ativas.get(sessaoId)) throw new ErroModoReal('Esta sessão não está aberta para o robô do PC.', 404, 'sem_sessao');
      return pareamento.gerar(sessaoId);
    },
    /** Robô do PC: troca o código pela chave (só sessão viva). */
    trocarCodigo(codigo) {
      const r = pareamento.trocar(codigo);
      if (r?.erro === 'limite') throw new ErroModoReal('Muitas tentativas de código. Espere 1 minuto.', 429, 'limite');
      const chave = r && ativas.get(r.sessaoId) ? locais.get(r.sessaoId)?.chave : null;
      if (!chave) throw new ErroModoReal('Código inválido ou vencido (vale 2 min, uma vez). Gere outro na tela do LicitaHub.', 401, 'codigo');
      return chave;
    },

    /** Robô local: a chave vale para qual sessão? Devolve { sessao, adaptador } ou lança 401. */
    pontePorChave(chave) {
      const [, segredo = ''] = String(chave || '').split('.');
      const b = Buffer.from(segredo);
      for (const [id, p] of locais) {
        const a = Buffer.from(p.segredo || '');
        if (a.length === b.length && b.length && timingSafeEqual(a, b) && ativas.get(id)) return { sessao: ativas.get(id).sessao, adaptador: p.adaptador };
      }
      // Sem sessão conectada para esta chave agora (parada, servidor reiniciou ou chave errada): o robô
      // espera e tenta de novo, e volta sozinho quando o item for conectado de novo na tela.
      throw new ErroModoReal('Nenhuma sessão conectada para este robô agora. Ele continua esperando: conecte o item de novo no Robô Turbo 2.0.', 503, 'sem_sessao');
    },

    sessao: (id) => ativas.get(id) || null,

    /** Parada de emergência: todas as sessões das organizações do usuário. */
    emergencia: (organizacoes, acao) => emergenciaNasSessoes(ativas.values(), organizacoes, acao),
    async pausar(id) { await this.exigir(id).pausar(); },
    async retomar(id) { await this.exigir(id).retomar(); },
    async parar(id) {
      const s = ativas.get(id);
      if (s) { await s.encerrar('Robô desconectado pelo operador.'); return; }
      // Sessão presa no banco (o processo já não a toca): encerra a linha para deixar de contar.
      await admin.from('robo_sessoes').update({ status: 'encerrada', encerrado_em: new Date().toISOString() }).eq('id', id).in('status', ['iniciando', 'conectado', 'reconectando', 'pausado']);
    },
    async lanceManual(id, valor) {
      try { return await this.exigir(id).lanceManual(valor); } catch (e) {
        if (e instanceof ErroModoReal) throw e;
        throw new ErroModoReal(e?.message || 'O portal não aceitou o lance.', 422, e?.codigo || 'lance');
      }
    },
    async atualizarLimites(id, linhaItem) {
      const i = itemDoBanco(linhaItem);
      this.exigir(id).atualizarLimites({ piso: i.piso, teto: i.teto });
      const ponte = locais.get(id)?.adaptador;
      if (ponte) ponte.limites = { piso: i.piso, teto: i.teto }; // a 4ª trava (no PC) usa os limites novos
    },
    exigir(id) {
      const s = ativas.get(id);
      if (!s) throw new ErroModoReal('Esta sessão não está mais ativa no servidor.', 404, 'sem_sessao');
      return s;
    },
    /**
     * Fecha as sessões das organizações que perderam o robô (fim da janela do ciclo,
     * plano vencido). liberado(orgId) -> Promise<boolean>. Devolve quantas fechou.
     */
    async encerrarSemAcesso(liberado) {
      let n = 0;
      for (const s of [...ativas.values()]) {
        const org = s.sessao.organizacao_id;
        if (org && !(await liberado(org))) {
          await s.encerrar('O período do Robô Turbo 2.0 deste ciclo terminou: sessão encerrada.');
          n += 1;
        }
      }
      return n;
    },
    /** Desligamento do servidor: fecha os navegadores. */
    async encerrarTudo() {
      await Promise.all([...ativas.values()].map((s) => s.encerrar('Servidor reiniciado: sessão encerrada.')));
    },

    /**
     * No boot, nenhuma sessão pode estar viva (o processo que a tocava morreu no reinício/queda):
     * sessões ainda "ativas" no banco são fantasmas. Marca-as como erro, libera o item e avisa.
     * Pressupõe um único servidor por banco (o deploy atual). Devolve quantas reconciliou.
     */
    /** Etapa 6: renova o lease das sessões deste servidor (chamar a cada RENOVAR_LEASE_MS). */
    async renovarLeases({ agora = Date.now() } = {}) {
      if (!leaseV2Ligado() || !ativas.size) return 0;
      const ids = [...ativas.keys()];
      const { error } = await admin.from('robo_sessoes').update({ atualizado_em: new Date(agora).toISOString() }).in('id', ids).in('status', STATUS_ATIVOS);
      if (error) { log.erro?.(`Robô (lease): ${error.message}`); return 0; }
      return ids.length;
    },

    async reconciliarAoIniciar({ agora: relogio = Date.now() } = {}) {
      const lease = leaseV2Ligado();
      const { data: linhas, error } = await admin.from('robo_sessoes').select(lease ? 'id, robo_item_id, modo, atualizado_em' : 'id, robo_item_id').in('status', STATUS_ATIVOS);
      if (error) { log.erro?.(`Robô (reconciliar no boot): ${error.message}`); return 0; }
      // Etapa 6: com lease, só é órfã a sessão que NÃO é deste servidor e cujo lease venceu.
      const orfas = lease ? (linhas || []).filter((o) => !ativas.has(o.id) && leaseVencido(o.atualizado_em, relogio)) : linhas;
      if (!orfas?.length) return 0;
      const agora = new Date(relogio).toISOString();
      if (lease) {
        for (const modo of ['lances', 'monitorar']) {
          const ids = orfas.filter((o) => (o.modo === 'lances') === (modo === 'lances')).map((o) => o.id);
          if (ids.length) await admin.from('robo_sessoes').update({ status: 'erro', erro: motivoOrfa(modo), encerrado_em: agora }).in('id', ids);
        }
      } else {
        await admin.from('robo_sessoes')
          .update({ status: 'erro', erro: 'O servidor reiniciou durante a sessão. Reconecte o robô para continuar.', encerrado_em: agora })
          .in('id', orfas.map((o) => o.id));
      }
      // Libera os itens dessas sessões (sem apagar o sinal de "parou no piso").
      const itens = [...new Set(orfas.map((o) => o.robo_item_id).filter(Boolean))];
      if (itens.length) {
        await admin.from('robo_itens').update({ bid_status: 'idle' }).in('id', itens).neq('bid_status', 'stopped_at_floor');
      }
      log.info?.(`Robô: ${orfas.length} sessão(ões) órfã(s) reconciliada(s) no boot.`);
      return orfas.length;
    },
  };
}
