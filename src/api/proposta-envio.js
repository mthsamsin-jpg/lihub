// Envio da proposta ao portal (Fase 2 · Parte 9). Exige login (middleware /api/* do app.js).
//   GET  /api/propostas/envio/estado      por portal: o envio real está liberado? se não, por quê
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
  headless = true, executavel = null, log = console,
}) {
  const registrar = async (usuario, organizacaoId, acao, depois) => {
    // Histórico append-only; sem a tabela (ainda não criada), não atrapalha o envio.
    try {
      await admin.from('robo_acoes').insert({ organizacao_id: organizacaoId, user_id: usuario, origem: 'usuario', acao, disputa_ref: depois?.proposta ?? null, depois });
    } catch { /* histórico nunca derruba o envio */ }
  };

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
    const { data: proposta, error } = await admin.from('propostas').select('id, numero, organizacao_id, itens').eq('id', id).maybeSingle();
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
      if (!pedido.link_processo) motivos.push('Informe o link do processo na BLL.');
      if (typeof pedido.me !== 'boolean') motivos.push('Informe se a empresa é ME/EPP (declaração do edital).');
      if (!cofre || !fabricaAdaptador) motivos.push('O cofre de credenciais não está configurado neste servidor.');
      if (motivos.length) {
        await registrar(usuario, proposta.organizacao_id, 'proposta_envio_real_bloqueado', { proposta: proposta.numero, portal: pedido.portal, motivos });
        return c.json({ erro: 'Envio real bloqueado.', motivos }, 403);
      }
      // Credencial do cofre: só abre aqui no servidor, nunca vai ao navegador.
      const { data: linha } = await admin.from('portal_credentials').select('id, segredo_cifrado, situacao')
        .eq('user_id', usuario).eq('portal', pedido.portal).maybeSingle();
      if (!linha) return c.json({ erro: 'Salve a credencial da BLL no cofre antes de enviar.', codigo: 'sem_credencial' }, 409);
      if (linha.situacao !== 'credencial_ok') return c.json({ erro: 'Teste o login da BLL no cofre ("Testar login") antes de enviar.', codigo: 'login_nao_testado' }, 409);
      const credencial = cofre.decifrar(linha.segredo_cifrado, { dono: usuario, portal: pedido.portal });
      const robo = fabricaAdaptador(pedido.portal, { credencial, carregarPlaywright, headless, executavel, log });
      await registrar(usuario, proposta.organizacao_id, 'proposta_envio_real_inicio', { proposta: proposta.numero, portal: pedido.portal, itens: preparado.itens.length, me: pedido.me });
      try {
        await robo.abrir();
        await robo.login();
        const r = await robo.cadastrarProposta({ itens: preparado.itens, regras, linkProcesso: pedido.link_processo, me: pedido.me });
        const lidos = await robo.lerPropostaCadastrada();
        const conferencia = conferirCadastro(preparado.itens, lidos, regras);
        const meOk = robo.meGravado === pedido.me;
        await registrar(usuario, proposta.organizacao_id, 'proposta_enviada_real', { proposta: proposta.numero, portal: pedido.portal, ok: conferencia.ok && meOk, itens: preparado.itens.length, processo: r.cabecalho });
        return c.json({ modo: 'real', portal: pedido.portal, processo: r.cabecalho, me: robo.meGravado, meOk, preparado, lidos, conferencia });
      } catch (e) {
        await registrar(usuario, proposta.organizacao_id, 'proposta_envio_real_falhou', { proposta: proposta.numero, portal: pedido.portal, erro: e.message });
        return c.json({ erro: e.message, codigo: e.codigo || 'proposta' }, 422);
      } finally {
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
