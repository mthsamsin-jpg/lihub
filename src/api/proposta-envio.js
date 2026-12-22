// Envio da proposta ao portal (Fase 2 · Parte 9). Exige login (middleware /api/* do app.js).
//   GET  /api/propostas/envio/estado      por portal: o envio real está liberado? se não, por quê
//   POST /api/propostas/:id/conferir-portal  pré-checagem real (login, processo, lotes, proposta existente): nada é enviado
//   POST /api/propostas/:id/enviar        { portal, modo: 'simulacao' | 'real', confirmacao?, defeitos? }
//
// SEGURANÇA (VISAO.md):
// - modo "simulacao": usa o SimuladorAdapter; nenhum portal é acessado.
// - modo "real": BLOQUEADO até as TRÊS condições valerem juntas:
//     1. o cadastro de proposta do portal está mapeado e validado (seletores.js -> proposta.validado);
//     2. o servidor liberou (PROPOSTA_ENVIO_REAL=permitir no ambiente; desligado por padrão);
//     3. o usuário confirmou digitando o número da proposta.
//   Mesmo liberado, a credencial só sai do cofre no servidor (nunca vai ao navegador).
//   BLL: cadastro conferido num envio real autorizado em 03/12/2026 (Santos 15194/2026).
//   No real, pede também o link do processo na BLL e a declaração ME/EPP (decisão da pessoa).
// - Toda tentativa vai para o histórico (robo_acoes), quando a tabela existir.
import * as z from 'zod/v4';
import { prepararEnvio, conferirCadastro, regrasDo } from '../../site/js/dominio/envio-portal.js';
import { SimuladorAdapter } from '../../worker/adaptadores/SimuladorAdapter.js';
import { SELETORES, camposPendentes } from '../../worker/adaptadores/seletores.js';

const Pedido = z.object({
  portal: z.enum(['bll'], { error: 'Por enquanto só a BLL Compras.' }),
  modo: z.enum(['simulacao', 'real']).default('simulacao'),
  confirmacao: z.string().trim().max(60).optional(),
  // Só no modo real (BLL): link do processo na BLL e a declaração de enquadramento ME/EPP.
  link_processo: z.string().trim().max(600).optional(),
  me: z.boolean().optional(),
  // Declaração de habilitação/conformidade que a BLL pede ao salvar: SÓ a pessoa marca (nunca o robô sozinho).
  declaracao: z.boolean().optional(),
  // Só na simulação: imita problemas do portal para mostrar a conferência funcionando.
  defeitos: z.object({
    casasDecimais: z.number().int().min(0).max(6).optional(),
    cortarMarca: z.number().int().min(1).max(500).optional(),
    recusar: z.array(z.string().max(20)).max(50).optional(),
    semModelo: z.boolean().optional(),
  }).optional(),
});

/** Por que o envio real está bloqueado (lista vazia = liberado). */
export function motivosBloqueioReal(portal, { ambiente = process.env } = {}) {
  const motivos = [];
  const sel = SELETORES[portal];
  if (!sel?.proposta?.validado) {
    const faltam = sel ? camposPendentes(sel, ['proposta']) : ['portal desconhecido'];
    motivos.push(`O cadastro de proposta deste portal ainda não foi mapeado e validado numa conta real${faltam.length ? ` (faltam: ${faltam.join(', ')})` : ''}.`);
  }
  if (ambiente.PROPOSTA_ENVIO_REAL !== 'permitir') motivos.push('O envio real está desligado neste servidor (PROPOSTA_ENVIO_REAL).');
  return motivos;
}

/**
 * @param {import('hono').Hono} app
 * @param {{ admin: object, ambiente?: object }} deps  admin = cliente Supabase com a chave secreta
 */
export function ligarEnvioProposta(app, {
  admin, ambiente = process.env, cofre = null, fabricaAdaptador = null, carregarPlaywright = () => import('playwright'),
  headless = true, executavel = null, log = console, aoSalvar = null,
}) {
  const registrar = async (usuario, organizacaoId, acao, depois) => {
    // Histórico append-only; sem a tabela (ainda não criada), não atrapalha o envio.
    try {
      await admin.from('robo_acoes').insert({ organizacao_id: organizacaoId, user_id: usuario, origem: 'usuario', acao, disputa_ref: depois?.proposta ?? null, depois });
    } catch { /* histórico nunca derruba o envio */ }
  };

  // Enquadramento ME/EPP: o que a pessoa escolheu na janela ou, se não escolheu, o porte da empresa da proposta.
  const enquadramentoDe = async (proposta, escolhido) => {
    if (typeof escolhido === 'boolean') return escolhido;
    const empresaId = proposta.empresa_id || proposta.extras?.empresa?.id;
    if (!empresaId) return null;
    const { data } = await admin.from('empresas').select('porte').eq('id', empresaId).maybeSingle();
    const porte = String(data?.porte || '').toUpperCase();
    if (['MEI', 'ME', 'EPP'].includes(porte)) return true;
    if (porte === 'DEMAIS') return false;
    return null;
  };
  // Credencial do cofre: só abre aqui no servidor, nunca vai ao navegador.
  const abrirRobo = async (usuario, portal) => {
    const { data: linha } = await admin.from('portal_credentials').select('id, segredo_cifrado, situacao').eq('user_id', usuario).eq('portal', portal).maybeSingle();
    if (!linha) return { erro: { erro: 'Salve a credencial da BLL no cofre antes de enviar.', codigo: 'sem_credencial' } };
    if (linha.situacao !== 'credencial_ok') return { erro: { erro: 'Teste o login da BLL no cofre ("Testar login") antes de enviar.', codigo: 'login_nao_testado' } };
    const credencial = cofre.decifrar(linha.segredo_cifrado, { dono: usuario, portal });
    return { robo: fabricaAdaptador(portal, { credencial, carregarPlaywright, headless, executavel, log }) };
  };
  // Erro para a tela: frase simples + etapa + detalhe técnico (botão "Ver detalhes") + foto da tela.
  const ETAPAS = {
    abrir: 'abrir o navegador', login: 'entrar na BLL', 'abrir processo': 'abrir o processo', 'localizar lote': 'localizar o lote', preencher: 'preencher a proposta',
    'documentos do edital': 'ler os documentos exigidos no edital', 'anexar documentos': 'conferir os documentos da proposta', salvar: 'salvar', 'responder declaração': 'responder a declaração', 'aguardando a BLL': 'aguardar a BLL', confirmar: 'confirmar o salvamento', conferir: 'conferir o que ficou gravado',
  };
  // Andamento ao vivo do envio real (a tela pergunta a cada 1,5 s): proposta -> { robo, inicio }.
  const andamentos = new Map();
  const falhaParaTela = (e, robo) => {
    const etapa = e?.etapa || robo?.etapa || null;
    return {
      erro: `Parou na etapa "${ETAPAS[etapa] || etapa || 'desconhecida'}": ${e?.message || 'erro'}${e?.depoisDoSalvar && !/NÃO reenvie/.test(e?.message || '') ? ' NÃO reenvie: confira a proposta na BLL.' : ''}`,
      codigo: e?.codigo || 'proposta', etapa,
      depoisDoSalvar: !!e?.depoisDoSalvar,
      documentos: e?.documentos || null,
      detalhes: String(e?.detalhes || e?.stack || e?.message || '').slice(0, 4000),
      captura: e?.captura || null,
    };
  };
  // A BLL identifica os itens pelo LOTE: volta para o nº do item da proposta antes de conferir.
  const paraNumeroDoItem = (lidos, itens) => {
    const porLote = new Map(itens.map((i) => [String(i.lote ?? i.numero), i.numero]));
    return (lidos || []).filter((l) => porLote.has(String(l.lote ?? l.numero))).map((l) => ({ ...l, numero: porLote.get(String(l.lote ?? l.numero)) }));
  };

  // PRÉ-CHECAGEM (nada é enviado): BLL acessível? login do cofre OK? processo abre? lotes existem? já há proposta?
  app.post('/api/propostas/:id/conferir-portal', async (c) => {
    const usuario = c.get('usuario').id;
    const id = c.req.param('id');
    if (!/^[0-9a-f-]{36}$/i.test(id)) return c.json({ erro: 'Proposta inválida.' }, 400);
    const corpo = await c.req.json().catch(() => ({}));
    const { data: proposta } = await admin.from('propostas').select('id, numero, organizacao_id, itens, extras, empresa_id').eq('id', id).maybeSingle();
    if (!proposta) return c.json({ erro: 'Proposta não encontrada.' }, 404);
    const { data: membro } = await admin.from('membros').select('user_id').eq('organizacao_id', proposta.organizacao_id).eq('user_id', usuario).maybeSingle();
    if (!membro) return c.json({ erro: 'Proposta não encontrada.' }, 404);
    if (!cofre || !fabricaAdaptador) return c.json({ erro: 'O cofre de credenciais não está configurado neste servidor.' }, 503);
    const link = String(corpo.link_processo || proposta.extras?.linkProcesso || '');
    if (!link) return c.json({ erro: 'Falta o link do processo na BLL: preencha "Link do processo" no cabeçalho da proposta.', campo: 'linkProcesso' }, 422);
    const preparado = prepararEnvio({ numero: proposta.numero, itens: proposta.itens || [] }, regrasDo('bll'));
    const aberto = await abrirRobo(usuario, 'bll');
    if (aberto.erro) return c.json(aberto.erro, 409);
    const { robo } = aberto;
    try {
      await robo.abrir();
      robo.etapa = 'login';
      await robo.login();
      const r = await robo.conferirAntesDeEnviar({ itens: preparado.itens, linkProcesso: link });
      return c.json({ ok: !r.faltando.length, acessivel: true, login: true, ...r, me: await enquadramentoDe(proposta, undefined) });
    } catch (e) {
      return c.json(falhaParaTela(e, robo), 422);
    } finally {
      await robo.close().catch(() => {});
    }
  });

  // Etapa atual do envio real desta proposta (só quem é da organização vê: o id é da proposta dela
  // e o texto não tem dado sensível). Sem envio em andamento: { etapa: null }.
  app.get('/api/propostas/:id/envio-andamento', (c) => {
    const a = andamentos.get(c.req.param('id'));
    if (!a || a.usuario !== c.get('usuario').id) return c.json({ etapa: null });
    const etapa = a.robo.etapa || 'abrir';
    return c.json({ etapa, texto: ETAPAS[etapa] || etapa, segundos: Math.round((Date.now() - a.inicio) / 1000), captcha: !!a.robo.captcha });
  });

  // CAPTCHA: enquanto o robô espera, a pessoa vê a tela dele e clica (só durante a verificação).
  app.get('/api/propostas/:id/envio-tela', async (c) => {
    const a = andamentos.get(c.req.param('id'));
    if (!a || a.usuario !== c.get('usuario').id || !a.robo.captcha) return c.json({ erro: 'Nenhuma verificação esperando agora.' }, 409);
    return c.json({ imagem: await a.robo.capturar(), largura: 1280, altura: 720 });
  });
  app.post('/api/propostas/:id/envio-clique', async (c) => {
    const a = andamentos.get(c.req.param('id'));
    if (!a || a.usuario !== c.get('usuario').id || !a.robo.captcha) return c.json({ erro: 'Nenhuma verificação esperando agora.' }, 409);
    const { x, y } = await c.req.json().catch(() => ({}));
    if (!(Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0 && x <= 1280 && y <= 720)) return c.json({ erro: 'Clique inválido.' }, 400);
    try { await a.robo.cliqueDaPessoa(x, y); return c.json({ ok: true }); } catch (e) { return c.json({ erro: e.message }, 409); }
  });

  app.get('/api/propostas/envio/estado', (c) => c.json({
    portais: { bll: { real: motivosBloqueioReal('bll', { ambiente }).length === 0, motivos: motivosBloqueioReal('bll', { ambiente }), regras: regrasDo('bll') } },
  }));

  app.post('/api/propostas/:id/enviar', async (c) => {
    const usuario = c.get('usuario').id;
    let pedido;
    try { pedido = Pedido.parse(await c.req.json()); } catch (e) {
      return c.json({ erro: e instanceof z.ZodError ? e.issues[0]?.message || 'Pedido inválido.' : 'Corpo do pedido não é JSON.' }, 400);
    }
    const id = c.req.param('id');
    if (!/^[0-9a-f-]{36}$/i.test(id)) return c.json({ erro: 'Proposta inválida.' }, 400);

    // A proposta precisa ser de uma organização da qual o usuário é membro.
    const { data: proposta, error } = await admin.from('propostas').select('id, numero, organizacao_id, itens, extras, empresa_id').eq('id', id).maybeSingle();
    if (error) return c.json({ erro: 'Não consegui ler a proposta.' }, 500);
    if (!proposta) return c.json({ erro: 'Proposta não encontrada.' }, 404);
    const { data: membro } = await admin.from('membros').select('user_id').eq('organizacao_id', proposta.organizacao_id).eq('user_id', usuario).maybeSingle();
    if (!membro) return c.json({ erro: 'Proposta não encontrada.' }, 404);

    const regras = regrasDo(pedido.portal);
    const preparado = prepararEnvio({ numero: proposta.numero, itens: proposta.itens || [] }, regras);
    if (preparado.bloqueios.length) return c.json({ erro: 'A proposta tem pendências antes do envio.', bloqueios: preparado.bloqueios, preparado }, 422);

    if (pedido.modo === 'real') {
      const motivos = motivosBloqueioReal(pedido.portal, { ambiente });
      if (pedido.confirmacao !== proposta.numero) motivos.push('Confirme digitando o número da proposta.');
      const link = pedido.link_processo || proposta.extras?.linkProcesso || '';
      if (!link) motivos.push('Falta o link do processo na BLL: preencha "Link do processo" no cabeçalho da proposta.');
      // Declarações são da PESSOA, na tela: nada vem marcado do cadastro (o porte só sugere).
      const me = typeof pedido.me === 'boolean' ? pedido.me : null;
      if (me === null) motivos.push('Escolha na tela se a empresa é ME/EPP (declaração sua: o robô não marca sozinho).');
      if (pedido.declaracao !== true) motivos.push('Marque a declaração de habilitação e conformidade com o edital (a BLL pede ao salvar).');
      if (!cofre || !fabricaAdaptador) motivos.push('O cofre de credenciais não está configurado neste servidor.');
      if (motivos.length) {
        await registrar(usuario, proposta.organizacao_id, 'proposta_envio_real_bloqueado', { proposta: proposta.numero, portal: pedido.portal, motivos });
        return c.json({ erro: 'Envio real bloqueado.', motivos }, 403);
      }
      const aberto = await abrirRobo(usuario, pedido.portal);
      if (aberto.erro) return c.json(aberto.erro, 409);
      const { robo } = aberto;
      robo.captchaHumano = true; // captcha: a pessoa resolve pela tela do LicitaHub (o robô nunca contorna)
      // "Confirmo: este edital não exige documentos": só vale com o clique da pessoa, registrado (quem, quando, qual proposta).
      if (pedido.sem_documentos_confirmado === true) {
        await registrar(usuario, proposta.organizacao_id, 'proposta_sem_documentos_confirmado', { proposta: proposta.numero, portal: pedido.portal, confirmadoEm: new Date().toISOString() });
        robo.semDocumentosConfirmado = true;
      }
      await registrar(usuario, proposta.organizacao_id, 'proposta_envio_real_inicio', { proposta: proposta.numero, portal: pedido.portal, itens: preparado.itens.length, me });
      andamentos.set(id, { robo, usuario, inicio: Date.now() });
      let r = null;
      try {
        robo.etapa = 'abrir';
        await robo.abrir();
        robo.etapa = 'login';
        await robo.login();
        r = await robo.cadastrarProposta({ itens: preparado.itens, regras, linkProcesso: link, me });
        // SEMPRE confere relendo a proposta na BLL (a resposta do popup sozinha não basta).
        robo.etapa = 'conferir';
        const lidos = paraNumeroDoItem(await robo.lerPropostaCadastrada(), preparado.itens);
        const conferencia = conferirCadastro(preparado.itens, lidos, regras);
        const meOk = robo.meGravado === me;
        const ok = conferencia.ok && meOk;
        const lotes = preparado.itens.length > 1 ? `os lotes ${preparado.itens.map((i) => i.lote).join(', ')}` : `o lote ${preparado.itens[0]?.lote}`;
        if (!ok && r.confirmacao !== 'bll') {
          // Nem a BLL disse "Proposta Salva" nem a releitura bate: não dá para afirmar nada.
          throw Object.assign(new Error(`Não consegui confirmar. NÃO reenvie. Confira ${lotes} na BLL.`), { etapa: 'conferir', depoisDoSalvar: true, codigo: 'nao_confirmado', detalhes: JSON.stringify({ resposta: r.resposta, conferencia, meGravado: robo.meGravado, me }, null, 1), captura: await robo.capturar?.() });
        }
        const situacao = !ok ? 'divergente' : r.confirmacao === 'bll' ? 'salva_conferida' : 'salva_pela_releitura';
        const titulo = situacao === 'salva_conferida' ? 'Proposta salva na BLL (conferida).'
          : situacao === 'salva_pela_releitura' ? 'Salvou (confirmado pela releitura).'
            : 'A BLL disse "Proposta Salva", mas o que ficou gravado é diferente do enviado: confira no portal (NÃO reenvie sem conferir).';
        // Lote que já tinha proposta da empresa: substituiu (gravado = enviado) ou manteve?
        const substituicao = (r.anterior || []).map((a) => {
          const item = preparado.itens.find((i) => String(i.lote) === String(a.lote));
          const lido = lidos.find((l) => String(l.numero) === String(item?.numero));
          const novo = lido && item && Math.round(Number(lido.valor) * 100) === item.valorUnidades;
          return { lote: a.lote, anterior: a, substituiu: !!novo, texto: novo ? `Substituiu a proposta que já existia no lote ${a.lote}.` : `A proposta que já existia no lote ${a.lote} continua lá (não foi substituída).` };
        });
        await registrar(usuario, proposta.organizacao_id, 'proposta_enviada_real', { proposta: proposta.numero, portal: pedido.portal, ok, situacao, resposta: r.resposta, itens: preparado.itens.length, processo: r.cabecalho });
        aoSalvar?.({ organizacaoId: proposta.organizacao_id, empresaId: proposta.empresa_id, link, usuario }); // Vigia do Chat
        return c.json({ modo: 'real', portal: pedido.portal, situacao, titulo, processo: r.cabecalho, salvaEm: r.salvaEm || null, documentos: r.documentos || null, anterior: r.anterior || [], substituicao, me: robo.meGravado, meOk, preparado, lidos, conferencia });
      } catch (e) {
        if (r && !e.depoisDoSalvar) e.depoisDoSalvar = true; // a falha veio na conferência, depois do Salvar
        const f = falhaParaTela(e, robo);
        await registrar(usuario, proposta.organizacao_id, 'proposta_envio_real_falhou', { proposta: proposta.numero, portal: pedido.portal, etapa: f.etapa, erro: e.message, depoisDoSalvar: f.depoisDoSalvar });
        return c.json(f, 422);
      } finally {
        andamentos.delete(id);
        await robo.close().catch(() => {});
      }
    }

    const portal = new SimuladorAdapter({ defeitos: pedido.defeitos || {} });
    try {
      await portal.abrir();
      await portal.login();
      await portal.cadastrarProposta({ itens: preparado.itens, regras });
      const lidos = await portal.lerPropostaCadastrada();
      const conferencia = conferirCadastro(preparado.itens, lidos, regras);
      await registrar(usuario, proposta.organizacao_id, 'proposta_enviada_simulacao', { proposta: proposta.numero, portal: pedido.portal, ok: conferencia.ok, itens: preparado.itens.length });
      return c.json({ modo: 'simulacao', portal: pedido.portal, preparado, lidos, conferencia });
    } finally {
      await portal.close();
    }
  });
}
