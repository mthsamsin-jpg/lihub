// Gerenciador das sessões do modo real (roda dentro do servidor da API).
// Cria a sessão no banco, abre a credencial do cofre, escolhe o adaptador do
// portal e liga tudo. As escritas usam o cliente admin (service role): as
// tabelas do modo real não aceitam escrita vinda do navegador.
import { criarAdaptador, situacaoDosPortais } from './adaptadores/index.js';
import { SessaoReal } from './sessao.js';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { PonteLocalAdapter } from './adaptadores/PonteLocalAdapter.js';

// Portais acompanhados pelo ROBÔ LOCAL (o login do gov.br barra o servidor com captcha).
export const PORTAIS_ROBO_LOCAL = Object.freeze(['comprasnet']);
import { canaisDoAmbiente, criarNotificador } from './notificacoes.js';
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
  disputaEm: r.disputa_em ?? null,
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
  const falhas = [];
  for (const s of alvo) {
    try {
      if (acao === 'parar') await s.encerrar('Parada de emergência acionada pelo operador.');
      else await s.pausar();
    } catch (e) { falhas.push({ sessao: s.sessao.id, erro: e.message }); }
  }
  return { afetadas: alvo.length - falhas.length, falhas };
}

export function criarGerenciador({
  admin, cofre, carregarPlaywright = () => import('playwright'), fabricaAdaptador = criarAdaptador,
  maxSessoes = 10, maxSessoesServidor = 60, permitirNaoValidado = false, headless = true, executavel = null, log = console, canais = canaisDoAmbiente(),
  limiteInicial = 2000, sessoesMinimas = 3, intervaloTesteMs = 90_000, tempoTesteMs = 90_000,
  lancesLocais = false, // ROBO_LOCAL_LANCES=permitir: lances pelo robô local (além de comprasnet.validado)
}) {
  const ativas = new Map(); // sessao_id -> SessaoReal
  const locais = new Map(); // sessao_id -> { chave, adaptador }: ponte com o robô local
  // Chave do robô local que SOBREVIVE a reconexões: o segredo fica ligado ao usuário + item, e uma
  // sessão nova do mesmo item herda o segredo. Assim "Parar tudo" / "Conectar" de novo na tela não
  // deixam o programa preso a uma sessão encerrada (queda de 08/12/2026, Ceará 568/2026).
  const segredosLocais = new Map(); // segredo -> { usuarioId, itemId, sessaoId, em }
  const VALIDADE_SEGREDO_MS = 12 * 3600_000;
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
    async iniciar({ usuario, item: linhaItem, pregao, lote = null, modo = 'monitorar', empresaId = null, origem = 'servidor', confirmarCada = true }) {
      const local = origem === 'local';
      // Limite POR USUÁRIO (antes era o servidor inteiro com 3): várias salas de portais diferentes ao mesmo tempo.
      const doUsuario = [...ativas.values()].filter((s) => s.donoId === usuario?.id).length;
      if (doUsuario >= maxSessoes) throw new ErroModoReal(`Você já tem ${maxSessoes} sessões reais abertas. Encerre uma em "Sessões abertas" antes.`, 429, 'limite');
      if (ativas.size >= maxSessoesServidor) throw new ErroModoReal(`O servidor está no limite de ${maxSessoesServidor} sessões reais. Tente em instantes.`, 429, 'limite_servidor');
      for (const s of ativas.values()) {
        if (s.sessao.robo_item_id === linhaItem.id) throw new ErroModoReal('Este item já está conectado a uma sala.', 409, 'ja_conectado');
      }
      const item = itemDoBanco(linhaItem);
      if (item.plataforma === 'pncp') throw new ErroModoReal('O PNCP só publica as compras: conecte o item ao portal onde a disputa acontece.', 400, 'portal');
      // Nunca lance sem o piso CONFIRMADO pela pessoa (o piso pode ter vindo de uma sugestão).
      if (modo === 'lances' && !confirmarCada && linhaItem.piso_confirmado === false) {
        throw new ErroModoReal('Confirme o piso deste item (o menor valor que você aceita) antes de deixar o robô dar lances. Edite o item no Robô Turbo 2.0.', 409, 'piso_nao_confirmado');
      }
      if (local) {
        if (!PORTAIS_ROBO_LOCAL.includes(item.plataforma)) throw new ErroModoReal('O robô local só atende o Compras.gov.br por enquanto.', 400, 'portal');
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

      const adaptador = local ? new PonteLocalAdapter({ portal: item.plataforma, log, lances: modo === 'lances', limites: { piso: item.piso, teto: item.teto } }) : vigiarLogin(fabricaAdaptador(item.plataforma, { credencial, carregarPlaywright, permitirNaoValidado, headless, executavel, log, cnpjEsperado: fornecedor.cnpj, razaoSocial: fornecedor.razao_social }), usuario.id, item.plataforma);
      // Camada preditiva: histórico de fechamentos parecidos com o item.
      const { data: linhasHist } = await admin.from('robo_historico').select('descricao, desagio_pct')
        .eq('organizacao_id', item.organizacaoId).order('encerrado_em', { ascending: false }).limit(500);
      const historico = historicoParecido(item.descricao, linhasHist || []);
      // Alertas por e-mail para quem conectou o robô (se a pessoa pediu no perfil).
      const { data: perfil } = await admin.from('perfis').select('alerta_email').eq('id', usuario.id).maybeSingle();
      const notificar = criarNotificador({ email: usuario.email || null, alertaEmail: !!perfil?.alerta_email }, canais, { log });
      const base = { sessao_id: sessao.id, organizacao_id: item.organizacaoId, robo_item_id: item.id };
      sessao.confirmar_cada_lance = modo === 'lances' && confirmarCada; // só em memória
      const s = new SessaoReal({
        sessao, item, adaptador, log, fornecedor,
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
      let segredo = null;
      if (local) {
        for (const [k, v] of segredosLocais) {
          if (Date.now() - v.em > VALIDADE_SEGREDO_MS) { segredosLocais.delete(k); continue; }
          if (v.usuarioId === usuario?.id && v.itemId === linhaItem.id) segredo = k;
        }
        segredo ||= randomBytes(24).toString('base64url');
        segredosLocais.set(segredo, { usuarioId: usuario?.id, itemId: linhaItem.id, sessaoId: sessao.id, em: Date.now() });
      }
      const chaveLocal = local ? `${sessao.id}.${segredo}` : null;
      if (local) locais.set(sessao.id, { chave: chaveLocal, adaptador });
      const fim = s.encerrar.bind(s);
      s.encerrar = async (...args) => { try { await fim(...args); } finally { ativas.delete(sessao.id); locais.delete(sessao.id); } };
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
        return { ok: false, situacao: c?.situacao || linha.situacao || 'nao_testada', detalhe: c?.detalhe || e.message, codigo: e.codigo || 'erro' };
      } finally {
        clearTimeout(relogio);
        try { await adaptador.close?.(); } catch { /* navegador já fechado */ }
      }
    },

    marcarSituacao,

    /** Robô local: a chave vale para qual sessão? Devolve { sessao, adaptador } ou lança 401. */
    pontePorChave(chave) {
      const [idDaChave, segredo = ''] = String(chave || '').split('.');
      const ligado = segredosLocais.get(segredo);
      if (ligado && ligado.sessaoId !== idDaChave && Date.now() - ligado.em < VALIDADE_SEGREDO_MS) {
        // Chave de uma sessão anterior do mesmo item: segue para a sessão atual, se houver.
        const atual = locais.get(ligado.sessaoId);
        if (atual && ativas.get(ligado.sessaoId)) return { sessao: ativas.get(ligado.sessaoId).sessao, adaptador: atual.adaptador };
        throw new ErroModoReal('Nenhuma sessão conectada para este item agora. O robô continua esperando: conecte de novo pelo Robô Turbo 2.0.', 503, 'sem_sessao');
      }
      if (ligado && !locais.get(idDaChave)) throw new ErroModoReal('Nenhuma sessão conectada para este item agora. O robô continua esperando: conecte de novo pelo Robô Turbo 2.0.', 503, 'sem_sessao');
      const id = idDaChave;
      const p = locais.get(id);
      const a = Buffer.from(String(chave || '')); const b = Buffer.from(p?.chave || '');
      if (!p || a.length !== b.length || !timingSafeEqual(a, b)) throw new ErroModoReal('Chave do robô local inválida ou sessão encerrada. Conecte de novo pelo Robô Turbo 2.0.', 401, 'chave_local');
      return { sessao: ativas.get(id).sessao, adaptador: p.adaptador };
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
    async reconciliarAoIniciar() {
      const ativosNoBanco = ['iniciando', 'conectado', 'reconectando', 'pausado'];
      const { data: orfas, error } = await admin.from('robo_sessoes').select('id, robo_item_id').in('status', ativosNoBanco);
      if (error) { log.erro?.(`Robô (reconciliar no boot): ${error.message}`); return 0; }
      if (!orfas?.length) return 0;
      const agora = new Date().toISOString();
      await admin.from('robo_sessoes')
        .update({ status: 'erro', erro: 'O servidor reiniciou durante a sessão. Reconecte o robô para continuar.', encerrado_em: agora })
        .in('id', orfas.map((o) => o.id));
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
