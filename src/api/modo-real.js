// Rotas do MODO REAL do Robô Turbo 2.0 (todas exigem login, pelo middleware /api/* do app.js):
//   GET    /api/robo/real/estado                 o servidor tem cofre e navegador? quais portais estão mapeados?
//   GET    /api/portais/credenciais              credenciais salvas (só metadados: nunca o segredo)
//   PUT    /api/portais/credenciais/:portal      salva/troca a credencial (cifrada no servidor)
//   DELETE /api/portais/credenciais/:portal      apaga a credencial
//   POST   /api/portais/credenciais/:portal/testar     FASE 1: testa só o login (sem pregão)
//   POST   /api/portais/credenciais/:portal/situacao   o usuário avisa: conta em análise no portal (ou desfaz)
//   POST   /api/robo/sessoes                     conecta um item a um pregão real (monitorar ou dar lances)
//   POST   /api/robo/sessoes/:id/:acao           pausar | retomar | parar | limites
//   GET    /api/robo-local/sessao                ROBÔ LOCAL (chave X-Robo-Local): qual pregão/item acompanhar
//   POST   /api/robo-local/leitura               ROBÔ LOCAL: manda a leitura da sala (só acompanha)
//   POST   /api/robo/emergencia                  { acao: 'pausar' | 'parar' } TODAS as sessões das organizações do usuário
import { bodyLimit } from 'hono/body-limit';
import * as z from 'zod/v4';
import { ErroCofre, erroLoginPortal, mascararLogin, validarCertificado } from '../cofre.js';
import { ErroModoReal } from '../../worker/gerenciador.js';
import { LeituraLocal } from '../../worker/adaptadores/PonteLocalAdapter.js';
import { idCompraComprasnet } from '../../worker/adaptadores/ComprasnetAdapter.js';
import { conferirVersao, conferirVersaoLances, reivindicar } from '../../worker/robo-local-protocolo.js';
import { automaticoLiberado } from '../../worker/leitura-confiavel.js';
import { manualV3Servidor } from '../../worker/lance-regras.js';
import { bllLanceServidor } from '../../worker/bll-flags.js';
import { pareamentoLigado } from '../../worker/pareamento.js';
import { streamSSE } from 'hono/streaming';
const pushLigado = (env = process.env) => env.ROBO_PUSH === '1';

const PORTAIS = ['comprasnet', 'licitacoes-e', 'bbmnet', 'bnc', 'pcp', 'bll', 'licitanet', 'licitar', 'licitamais', 'comprasbr', 'petronect', 'outros'];
const MAX_PFX = 64 * 1024;

const PedidoCredencial = z.discriminatedUnion('tipo', [
  z.object({
    tipo: z.literal('senha'),
    login: z.string().trim().min(1, 'Informe o login.').max(200),
    senha: z.string().min(1, 'Informe a senha.').max(200),
  }),
  z.object({
    tipo: z.literal('certificado'),
    certificado_base64: z.string().min(10).max(Math.ceil(MAX_PFX * 1.4)),
    certificado_nome: z.string().trim().max(200).optional(),
    senha_certificado: z.string().min(1, 'Informe a senha do certificado.').max(200),
    login: z.string().trim().max(200).optional(),
  }),
], { error: 'tipo deve ser "senha" ou "certificado".' });

const PedidoSessao = z.object({
  robo_item_id: z.uuid({ error: 'robo_item_id inválido.' }),
  pregao: z.string().trim().min(1, 'Informe o número do pregão.').max(120),
  lote: z.string().trim().max(40).optional().transform((v) => v || null),
  modo: z.enum(['monitorar', 'lances']).default('monitorar'),
  // Empresa do Cadastro de Fornecedor que disputa (opcional se o item já tem uma vinculada).
  empresa_id: z.union([z.uuid({ error: 'empresa_id inválido.' }), z.literal('pf')]).optional(), // 'pf' = pessoa física (robô local)
  confirmo_lances_reais: z.boolean().optional(),
  // Padrão: cada lance real só sai com o clique em "Confirmar lance" (o robô não lança sozinho).
  confirmar_cada_lance: z.boolean().default(true),
  // 'local': a sala é lida pelo robô local no computador do usuário (Compras.gov.br).
  origem: z.enum(['servidor', 'local']).default('servidor'),
  // Captura completa (inclui IMAGEM, que não é mascarada): só neste pregão, ligada pela pessoa.
  captura_imagem: z.boolean().default(false),
}).refine((p) => p.modo !== 'lances' || p.confirmo_lances_reais === true, {
  error: 'Para o robô dar lances de verdade, confirme que entende que os lances serão enviados ao portal.',
});

const PedidoLanceManual = z.object({
  valor: z.number({ error: 'Informe o valor do lance.' }).positive('O lance precisa ser maior que zero.').max(1e12),
  confirmo_lance_real: z.literal(true, { error: 'Confirme que este lance será enviado ao portal de verdade.' }),
});

/**
 * @param {import('hono').Hono} app
 * @param {object} deps
 * @param {object} deps.admin     cliente Supabase com a chave secreta
 * @param {ReturnType<import('../cofre.js').criarCofre>|null} deps.cofre
 * @param {ReturnType<import('../../worker/gerenciador.js').criarGerenciador>|null} deps.gerenciador
 */
export function ligarModoReal(app, { admin, cofre, gerenciador, navegadorDisponivel = async () => false, aoLerSala = null }) {
  const responderErro = (c, e) => {
    if (e instanceof ErroModoReal) return c.json({ erro: e.message, codigo: e.codigo }, e.status);
    if (e instanceof ErroCofre) return c.json({ erro: e.message, codigo: e.codigo }, e.codigo === 'sem_chave' ? 503 : 400);
    if (e instanceof z.ZodError) return c.json({ erro: e.issues[0]?.message || 'Pedido inválido.' }, 400);
    throw e;
  };
  const exigirCofre = () => { if (!cofre) throw new ErroModoReal('O cofre de credenciais não está configurado no servidor (CREDENCIAIS_CHAVE).', 503, 'sem_cofre'); };
  const exigirGerenciador = () => { if (!gerenciador) throw new ErroModoReal('O modo real está desligado neste servidor.', 503, 'desligado'); };
  const portalValido = (portal) => { if (!PORTAIS.includes(portal)) throw new ErroModoReal('Portal desconhecido.', 400, 'portal'); };
  const lerJson = async (c, esquema) => {
    let corpo;
    try { corpo = await c.req.json(); } catch { throw new ErroModoReal('Corpo do pedido não é JSON.', 400); }
    return esquema.parse(corpo);
  };

  app.get('/api/robo/real/estado', async (c) => c.json({
    cofre: !!cofre,
    navegador: await navegadorDisponivel(),
    lanceManualV3: manualV3Servidor(),
    pareamento: pareamentoLigado(),
    ...(gerenciador ? gerenciador.situacao() : { ativas: 0, maxSessoes: 0, portais: {} }),
  }));

  // --- Cofre de credenciais ---
  app.get('/api/portais/credenciais', async (c) => {
    const { data, error } = await admin.from('portal_credentials')
      .select('portal, tipo, login_mascarado, certificado_nome, atualizado_em, ultimo_uso_em, situacao, situacao_detalhe, situacao_em, testado_em')
      .eq('user_id', c.get('usuario').id).order('portal');
    if (error) return c.json({ erro: `Falha ao ler o cofre: ${error.message}` }, 500);
    return c.json({ credenciais: data });
  });

  app.put('/api/portais/credenciais/:portal', bodyLimit({ maxSize: 160 * 1024, onError: (c) => c.json({ erro: 'Certificado grande demais (máx. 64 KB).' }, 413) }), async (c) => {
    try {
      exigirCofre();
      const portal = c.req.param('portal');
      portalValido(portal);
      const p = await lerJson(c, PedidoCredencial);
      const dono = c.get('usuario').id;
      const erroLogin = erroLoginPortal(portal, p.tipo, p.login);
      if (erroLogin) return c.json({ erro: erroLogin, codigo: 'login_formato' }, 400);
      let segredo; let extra;
      if (p.tipo === 'senha') {
        segredo = { tipo: 'senha', login: p.login, senha: p.senha };
        extra = { login_mascarado: mascararLogin(p.login), certificado_nome: null };
      } else {
        const pfx = Buffer.from(p.certificado_base64, 'base64');
        if (!pfx.length || pfx.length > MAX_PFX) throw new ErroModoReal('Certificado vazio ou grande demais (máx. 64 KB).', 400, 'certificado');
        validarCertificado(pfx, p.senha_certificado);
        segredo = { tipo: 'certificado', pfx: pfx.toString('base64'), senhaCertificado: p.senha_certificado, login: p.login || null };
        extra = { login_mascarado: mascararLogin(p.login), certificado_nome: p.certificado_nome || 'certificado.pfx' };
      }
      const { error } = await admin.from('portal_credentials').upsert({
        user_id: dono, portal, tipo: p.tipo, ...extra, segredo_cifrado: cofre.cifrar(segredo, { dono, portal }),
        // Credencial nova ou trocada: precisa ser testada de novo.
        situacao: 'nao_testada', situacao_detalhe: null, situacao_em: new Date().toISOString(),
      }, { onConflict: 'user_id,portal' });
      if (error) return c.json({ erro: `Falha ao salvar no cofre: ${error.message}` }, 500);
      return c.json({ ok: true, portal, tipo: p.tipo, ...extra });
    } catch (e) { return responderErro(c, e); }
  });

  app.delete('/api/portais/credenciais/:portal', async (c) => {
    try {
      portalValido(c.req.param('portal'));
      const { error } = await admin.from('portal_credentials').delete().eq('user_id', c.get('usuario').id).eq('portal', c.req.param('portal'));
      if (error) return c.json({ erro: `Falha ao apagar: ${error.message}` }, 500);
      return c.json({ ok: true });
    } catch (e) { return responderErro(c, e); }
  });

  // FASE 1: teste de login com a credencial do cofre (sem pregão, sem sala, sem lance).
  app.post('/api/portais/credenciais/:portal/testar', async (c) => {
    try {
      exigirCofre();
      exigirGerenciador();
      const portal = c.req.param('portal');
      portalValido(portal);
      return c.json(await gerenciador.testarLogin({ usuario: c.get('usuario'), portal }));
    } catch (e) { return responderErro(c, e); }
  });

  // O usuário avisa que a conta ainda está em análise no portal (ou desfaz o aviso).
  app.post('/api/portais/credenciais/:portal/situacao', async (c) => {
    try {
      const portal = c.req.param('portal');
      portalValido(portal);
      const { situacao } = await lerJson(c, z.object({ situacao: z.enum(['aguardando_validacao', 'nao_testada'], { error: 'Situação inválida.' }) }));
      const { data, error } = await admin.from('portal_credentials')
        .update({ situacao, situacao_detalhe: situacao === 'aguardando_validacao' ? 'Informado pelo usuário: cadastro em análise no portal.' : null, situacao_em: new Date().toISOString() })
        .eq('user_id', c.get('usuario').id).eq('portal', portal).select('portal');
      if (error) return c.json({ erro: `Falha ao gravar: ${error.message}` }, 500);
      if (!data?.length) return c.json({ erro: 'Salve a credencial deste portal no cofre primeiro.', codigo: 'sem_credencial' }, 404);
      return c.json({ ok: true, situacao });
    } catch (e) { return responderErro(c, e); }
  });

  // --- Sessões ---
  async function itemDoMembro(c, id) {
    const { data, error } = await admin.from('robo_itens').select('*').eq('id', id).maybeSingle();
    if (error) throw new ErroModoReal(`Falha ao ler o item: ${error.message}`, 500);
    if (!data || !(await c.get('db').ehMembro(data.organizacao_id))) throw new ErroModoReal('Item não encontrado.', 404, 'sem_item');
    return data;
  }
  async function sessaoDoMembro(c, id) {
    const { data, error } = await admin.from('robo_sessoes').select('*').eq('id', id).maybeSingle();
    if (error) throw new ErroModoReal(`Falha ao ler a sessão: ${error.message}`, 500);
    if (!data || !(await c.get('db').ehMembro(data.organizacao_id))) throw new ErroModoReal('Sessão não encontrada.', 404, 'sem_sessao');
    return data;
  }

  // Sessões abertas do usuário (vivas no servidor), para a lista com o botão "Encerrar".
  app.get('/api/robo/sessoes', async (c) => {
    try {
      if (!gerenciador) return c.json({ sessoes: [] });
      const { data, error } = await admin.from('membros').select('organizacao_id').eq('user_id', c.get('usuario').id);
      if (error) return c.json({ erro: 'Não consegui ler as suas organizações.' }, 500);
      const orgs = (data || []).map((x) => x.organizacao_id);
      const vivas = gerenciador.listar(orgs);
      const ids = new Set(vivas.map((s) => s.id));
      // Presas no banco (abertas lá, mas sem processo): aparecem para poder encerrar.
      const { data: banco } = await admin.from('robo_sessoes').select('*').in('organizacao_id', orgs.length ? orgs : ['-']).in('status', ['iniciando', 'conectado', 'reconectando', 'pausado']);
      const presas = (banco || []).filter((s) => !ids.has(s.id)).map((s) => ({ ...s, presa: true }));
      return c.json({ sessoes: [...vivas, ...presas], limite: gerenciador.situacao().maxSessoes });
    } catch (e) { return responderErro(c, e); }
  });

  app.post('/api/robo/sessoes', async (c) => {
    try {
      exigirGerenciador();
      const p = await lerJson(c, PedidoSessao);
      const item = await itemDoMembro(c, p.robo_item_id);
      // Etapa 4: AUTOMATICO só com a leitura de todas as fases de lance confirmada (captura real).
      if (p.modo === 'lances' && !p.confirmar_cada_lance) {
        const lib = automaticoLiberado(item.plataforma || 'comprasnet');
        if (!lib.ok) return c.json({ erro: `Automático bloqueado: ${lib.motivo}. Use SOMBRA ou lance com confirmação.` }, 409);
      }
      const sessao = await gerenciador.iniciar({ usuario: c.get('usuario'), item, pregao: p.pregao, lote: p.lote, modo: p.modo, empresaId: p.empresa_id || null, origem: p.origem, confirmarCada: p.confirmar_cada_lance, capturaImagem: p.captura_imagem });
      return c.json({ sessao }, 201);
    } catch (e) { return responderErro(c, e); }
  });

  // Etapa G (ROBO_PAREAMENTO=1): código curto para o robô do PC, sem copiar a chave.
  app.post('/api/robo/sessoes/:id/parear', async (c) => {
    try {
      if (!pareamentoLigado()) return c.json({ erro: 'Pareamento por código desligado.' }, 404);
      exigirGerenciador();
      const s = await sessaoDoMembro(c, c.req.param('id'));
      return c.json(gerenciador.codigoPareamento(s.id));
    } catch (e) { return responderErro(c, e); }
  });

  // --- Robô local (autenticação própria: a chave da sessão, não o login do cliente) ---
  // Robô local: chave da sessão + versão mínima + UM programa por sessão (Parte 4).
  const comoErroModoReal = (fn) => { try { fn(); } catch (e) { throw new ErroModoReal(e.message, e.status || 400, e.codigo); } };
  const ponte = (c) => {
    exigirGerenciador();
    const versao = c.req.header('x-robo-versao');
    comoErroModoReal(() => conferirVersao(versao));
    const p = gerenciador.pontePorChave(c.req.header('x-robo-local'));
    // Robô do PC < 1.4.0 (sem conferência de leitura): avisa a tela e só aceita SOMBRA.
    p.adaptador.registrarVersao?.(versao);
    if (p.sessao.modo === 'lances') comoErroModoReal(() => conferirVersaoLances(versao));
    comoErroModoReal(() => reivindicar(p.adaptador, c.req.header('x-robo-instancia'), { silencioMs: p.adaptador.silencioMs }));
    return p;
  };
  // Etapa G: o robô do PC troca o código (2 min, 1 uso) pela chave. Sem login: o código é a prova.
  app.post('/api/robo-local/parear', async (c) => {
    try {
      if (!pareamentoLigado()) return c.json({ erro: 'Pareamento por código desligado.' }, 404);
      exigirGerenciador();
      const { codigo } = await lerJson(c, z.object({ codigo: z.string().min(6).max(12) }));
      return c.json({ chave: gerenciador.trocarCodigo(codigo) });
    } catch (e) { return responderErro(c, e); }
  });
  app.get('/api/robo-local/sessao', (c) => {
    try {
      const { sessao, adaptador } = ponte(c);
      return c.json({
        disputa_em: adaptador.disputaEm ?? null, // 5a: o PC tenta a sala a cada 5 s a partir de T-2 min
        sessao_id: sessao.id, portal: sessao.portal, pregao: sessao.pregao_ref, lote: sessao.lote_ref, modo: sessao.modo,
        captura_imagem: !!sessao.captura_imagem, // só o PC usa; a captura nunca sai do PC
        // BLL (Etapa C): o lance com confirmação sai no PC e confere piso/teto/decremento do item.
        ...(sessao.portal === 'bll' ? { piso: adaptador.limites?.piso ?? null, teto: adaptador.limites?.teto ?? null, decremento: adaptador.passoMinimo ?? null } : {}),
        id_compra: sessao.portal === 'comprasnet' ? idCompraComprasnet(sessao.pregao_ref) : null, // a extensão abre a sala por ele
      });
    } catch (e) { return responderErro(c, e); }
  });
  app.post('/api/robo-local/leitura', bodyLimit({ maxSize: 32 * 1024, onError: (c) => c.json({ erro: 'Leitura grande demais.' }, 413) }), async (c) => {
    try {
      const { adaptador, sessao } = ponte(c);
      const leitura = await lerJson(c, LeituraLocal);
      adaptador.receber(leitura);
      aoLerSala?.(sessao, leitura); // Vigia do Chat: só lê a cópia; não espera e nunca derruba a leitura do robô
      return c.json({ ok: true, ...(adaptador.portal === 'bll' ? { parar: !!adaptador.pararPedido, lanceBll: bllLanceServidor() } : {}) });
    } catch (e) { return responderErro(c, e); }
  });

  // Lances pelo robô local (Parte 3): o PC busca o próximo comando (espera até 20 s) e responde.
  app.get('/api/robo-local/comando', async (c) => {
    try {
      const { adaptador } = ponte(c);
      const comando = await adaptador.proximoComando(Math.min(20_000, Math.max(0, Number(c.req.query('espera')) || 20_000)));
      return c.json({ comando });
    } catch (e) { return responderErro(c, e); }
  });
  // 5b (ROBO_PUSH=1): os comandos de lance chegam por SSE numa conexão só (sem nova requisição por
  // comando). Mesma fila e mesmas travas do long-poll (proximoComando). Sem a flag: 404 -> o PC usa o polling.
  app.get('/api/robo-local/comandos/stream', async (c) => {
    try {
      if (!pushLigado()) return c.json({ erro: 'Canal push desligado.' }, 404);
      const { adaptador } = ponte(c);
      return streamSSE(c, async (stream) => {
        let aberto = true;
        stream.onAbort(() => { aberto = false; });
        while (aberto) {
          const comando = await adaptador.proximoComando(15_000);
          if (!aberto) { if (comando) adaptador.resultadoComando({ id: comando.id, ok: false, erro: 'canal push fechou antes da entrega' }); break; }
          await stream.writeSSE(comando ? { event: 'comando', data: JSON.stringify(comando) } : { event: 'ping', data: '{}' });
        }
      });
    } catch (e) { return responderErro(c, e); }
  });
  app.post('/api/robo-local/comando', async (c) => {
    try {
      const { adaptador } = ponte(c);
      const r = await lerJson(c, z.object({ id: z.string().min(4).max(40), ok: z.boolean(), erro: z.string().max(300).nullable().optional() }));
      return c.json({ aceito: adaptador.resultadoComando(r) });
    } catch (e) { return responderErro(c, e); }
  });

  // Parada de emergência (Parte 10). Sem o modo real ligado, responde 0 afetadas (nada a parar).
  app.post('/api/robo/emergencia', async (c) => {
    try {
      const { acao } = await lerJson(c, z.object({ acao: z.enum(['pausar', 'parar']).default('pausar') }));
      if (!gerenciador) return c.json({ afetadas: 0, falhas: [] });
      const { data, error } = await admin.from('membros').select('organizacao_id').eq('user_id', c.get('usuario').id);
      if (error) return c.json({ erro: 'Não consegui ler as suas organizações.' }, 500);
      const r = await gerenciador.emergencia((data || []).map((m) => m.organizacao_id), acao);
      for (const m of data || []) {
        try { await admin.from('robo_acoes').insert({ organizacao_id: m.organizacao_id, user_id: c.get('usuario').id, origem: 'usuario', acao: acao === 'parar' ? 'emergencia_parar' : 'emergencia_pausar', depois: { afetadas: r.afetadas } }); } catch { /* histórico opcional */ }
      }
      return c.json(r);
    } catch (e) { return responderErro(c, e); }
  });

  // Lance manual (botão "Dar lance agora"): exige confirmação explícita; as travas ficam no servidor.
  app.post('/api/robo/sessoes/:id/lance', async (c) => {
    try {
      exigirGerenciador();
      const sessao = await sessaoDoMembro(c, c.req.param('id'));
      const p = await lerJson(c, PedidoLanceManual);
      if (sessao.modo !== 'lances') throw new ErroModoReal('Esta sessão está só monitorando: conecte em "dar lances" para enviar lance.', 409, 'somente_monitorar');
      const r = await gerenciador.lanceManual(sessao.id, p.valor);
      try { await admin.from('robo_acoes').insert({ organizacao_id: sessao.organizacao_id, user_id: c.get('usuario').id, origem: 'usuario', acao: 'lance_manual', depois: { valor: p.valor, sessao_id: sessao.id } }); } catch { /* histórico opcional */ }
      return c.json(r);
    } catch (e) { return responderErro(c, e); }
  });

  app.post('/api/robo/sessoes/:id/:acao', async (c) => {
    try {
      exigirGerenciador();
      const sessao = await sessaoDoMembro(c, c.req.param('id'));
      const acao = c.req.param('acao');
      if (acao === 'pausar') await gerenciador.pausar(sessao.id);
      else if (acao === 'retomar') await gerenciador.retomar(sessao.id);
      else if (acao === 'parar') await gerenciador.parar(sessao.id);
      else if (acao === 'limites') await gerenciador.atualizarLimites(sessao.id, await itemDoMembro(c, sessao.robo_item_id));
      else return c.json({ erro: 'Ação desconhecida.' }, 400);
      return c.json({ ok: true });
    } catch (e) { return responderErro(c, e); }
  });
}
