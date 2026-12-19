// PROPOSTA PELO ROBÔ LOCAL (Compras.gov.br · Robô local Parte 2).
//
// O gov.br não aceita login vindo do servidor, então quem preenche a proposta é o robô no PC
// do usuário (LicitaHub-Robo.exe, Chrome do robô já logado). O servidor só guarda a "tarefa":
//
//   tela  POST /api/propostas/:id/enviar-local  { pregao, uasg? }   -> chave (pr_...) para o robô
//   robô  GET  /api/robo-local/tarefa                               -> o que preencher
//   robô  POST /api/robo-local/tarefa  { evento: 'preenchido', lidos, pendentes }
//   tela  GET  /api/propostas/:id/local                             -> andamento + resumo do que ficou nos campos
//   tela  POST /api/propostas/:id/local/confirmar { confirmacao }   -> SÓ AQUI o robô pode salvar
//   robô  POST /api/robo-local/tarefa  { evento: 'concluido', resultado, lidos } | { evento: 'falhou', erro }
//   tela  POST /api/propostas/:id/local/cancelar
//
// Travas: PROPOSTA_ENVIO_REAL=permitir no servidor; o número da proposta digitado pela pessoa
// DEPOIS de ver o que o robô preencheu; o termo e as declarações são marcados pela pessoa no
// Chrome do robô (o robô só confere). Tarefas vivem na memória e expiram em 2 h.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import * as z from 'zod/v4';
import { prepararEnvio, conferirCadastro, regrasDo } from '../../site/js/dominio/envio-portal.js';
import { idCompraComprasnet } from '../../worker/adaptadores/ComprasnetAdapter.js';
import { conferirVersao, reivindicar } from '../../worker/robo-local-protocolo.js';

const VALIDADE_MS = 2 * 3600_000;
const ESTADOS_ABERTOS = new Set(['aguardando_robo', 'preenchendo', 'preenchido', 'confirmado', 'salvando']);

const PedidoLocal = z.object({
  pregao: z.string().trim().min(3).max(80).optional(),
  // 1.7.1: 'bll' = o robô do PC só PREENCHE na BLL; ME/EPP, Salvar e declarações são da pessoa.
  portal: z.enum(['comprasnet', 'bll']).optional(),
  // Lotes condicionais (BLL): só os lotes marcados vão para o robô. Ausente = todos.
  lotes: z.array(z.string().trim().regex(/^\d{1,4}$/)).min(1).max(200).optional(),
  uasg: z.string().trim().regex(/^\d{6}$/).optional(),
  // Envio automático: se o que o robô preencheu bater com a proposta, salva sem esperar a confirmação na tela.
  automatico: z.boolean().optional(),
});

/** Envio automático: confirma sozinho quando a conferência bate e não falta marcação da pessoa. */
export function autoConfirmar(t, agora = Date.now()) {
  if (!t.automatico || t.estado !== 'preenchido') return false;
  if (!t.preenchido?.conferencia?.ok || (t.preenchido.pendentes || []).length) return false;
  t.estado = 'confirmado';
  t.atualizadaEm = agora;
  return true;
}
const EventoRobo = z.discriminatedUnion('evento', [
  z.object({ evento: z.literal('preenchendo') }),
  z.object({
    evento: z.literal('preenchido'),
    lidos: z.array(z.object({ numero: z.union([z.string(), z.number()]), valor: z.number().nullable(), marca: z.string().max(300).default(''), modelo: z.string().max(300).default('') })).max(200),
    pendentes: z.array(z.string().max(80)).max(20).default([]),
  }),
  z.object({ evento: z.literal('salvando') }),
  z.object({
    evento: z.literal('concluido'),
    resultado: z.array(z.object({ numero: z.union([z.string(), z.number()]), ok: z.boolean(), texto: z.string().max(300) })).max(200),
    lidos: z.array(z.object({ numero: z.union([z.string(), z.number()]), valor: z.number().nullable() })).max(200).default([]),
  }),
  z.object({
    evento: z.literal('conferido'),
    resultado: z.array(z.object({ numero: z.union([z.string(), z.number()]), ok: z.boolean(), texto: z.string().max(300) })).max(200),
  }),
  z.object({ evento: z.literal('falhou'), erro: z.string().max(400), codigo: z.string().max(40).optional() }),
]);

/** Estado da tarefa para a tela (sem a chave). */
export function vistaDaTarefa(t) {
  if (!t) return { estado: null };
  return {
    tipo: t.tipo || 'proposta', estado: t.estado, pregao: t.pregao, idCompra: t.idCompra, itens: t.itens.map(({ numero, valorTexto, marca, modelo }) => ({ numero, valorTexto, marca, modelo })),
    preenchido: t.preenchido || null, resultado: t.resultado || null, erro: t.erro || null, criadaEm: t.criadaEm, atualizadaEm: t.atualizadaEm,
  };
}

/** Transições permitidas (o robô não pula a confirmação). */
export function aplicarEvento(t, ev, regras, agora = Date.now()) {
  const pode = {
    preenchendo: ['aguardando_robo', 'preenchendo'],
    preenchido: ['aguardando_robo', 'preenchendo'],
    salvando: ['confirmado'],
    concluido: ['salvando', 'confirmado'],
    conferido: ['preenchido'],
    falhou: [...ESTADOS_ABERTOS],
  }[ev.evento];
  if (!pode.includes(t.estado)) throw Object.assign(new Error(`Evento "${ev.evento}" fora de hora (tarefa ${t.estado}).`), { status: 409 });
  if (ev.evento === 'preenchido') {
    const lidos = ev.lidos.map((l) => ({ ...l, numero: String(l.numero), descricao: null }));
    t.preenchido = { lidos, pendentes: ev.pendentes, conferencia: conferirCadastro(t.itens, lidos, regras) };
  }
  if (ev.evento === 'concluido') {
    const lidos = ev.lidos.map((l) => ({ numero: String(l.numero), valor: l.valor }));
    const todos = ev.resultado.length === t.itens.length && ev.resultado.every((r) => r.ok);
    const valoresOk = t.itens.every((i) => { const l = lidos.find((x) => x.numero === String(i.numero)); return l && Math.round(Number(l.valor) * 100) === i.valorUnidades; });
    t.resultado = { itens: ev.resultado, lidos, ok: todos && valoresOk, conferidoPelaReleitura: valoresOk };
  }
  if (ev.evento === 'conferido') {
    if (t.tipo !== 'proposta_bll') throw Object.assign(new Error('Evento "conferido" é só da proposta da BLL.'), { status: 409 });
    t.resultado = { itens: ev.resultado, lidos: [], ok: ev.resultado.length === t.itens.length && ev.resultado.every((r) => r.ok), conferidoPelaReleitura: true };
  }
  if (ev.evento === 'falhou') t.erro = { texto: ev.erro, codigo: ev.codigo || null, depoisDoSalvar: t.estado === 'salvando' };
  t.estado = ev.evento;
  t.atualizadaEm = agora;
  return t;
}

export function ligarPropostaLocal(app, { admin, ambiente = process.env, log = console, agora = () => Date.now(), aoSalvar = null }) {
  const tarefas = new Map(); // propostaId -> tarefa
  const porChave = new Map(); // chave -> propostaId

  const limpar = () => {
    for (const [id, t] of tarefas) {
      if (agora() - t.criadaEm > VALIDADE_MS) { tarefas.delete(id); porChave.delete(t.chave); }
    }
  };
  const registrar = async (t, acao, depois) => {
    try { await admin.from('robo_acoes').insert({ organizacao_id: t.organizacaoId, user_id: t.usuario, origem: 'usuario', acao, disputa_ref: t.numero, depois }); } catch { /* nunca derruba */ }
  };
  const tarefaDaChave = (c) => {
    limpar();
    const chave = String(c.req.header('x-robo-local') || '');
    const id = porChave.get(chave);
    const t = id && tarefas.get(id);
    if (!t) throw Object.assign(new Error('Chave inválida ou tarefa encerrada. Gere uma nova no LicitaHub.'), { status: 401 });
    const a = Buffer.from(chave); const b = Buffer.from(t.chave);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw Object.assign(new Error('Chave inválida.'), { status: 401 });
    conferirVersao(c.req.header('x-robo-versao'));
    reivindicar(t, c.req.header('x-robo-instancia'), { silencioMs: 60_000, agora: agora() });
    return t;
  };
  const propostaDoMembro = async (c) => {
    const id = c.req.param('id');
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw Object.assign(new Error('Proposta inválida.'), { status: 400 });
    const { data: proposta } = await admin.from('propostas').select('id, numero, organizacao_id, itens, extras, empresa_id').eq('id', id).maybeSingle();
    if (!proposta) throw Object.assign(new Error('Proposta não encontrada.'), { status: 404 });
    const { data: membro } = await admin.from('membros').select('user_id').eq('organizacao_id', proposta.organizacao_id).eq('user_id', c.get('usuario').id).maybeSingle();
    if (!membro) throw Object.assign(new Error('Proposta não encontrada.'), { status: 404 });
    return proposta;
  };
  const responder = (c, e) => c.json({ erro: e.message, ...(e.codigo ? { codigo: e.codigo } : {}), ...(e.bloqueios ? { bloqueios: e.bloqueios } : {}) }, e.status || 500);
  const regras = regrasDo('comprasnet');
  const regrasBll = regrasDo('bll');

  app.post('/api/propostas/:id/enviar-local', async (c) => {
    try {
      const proposta = await propostaDoMembro(c);
      const pedido = PedidoLocal.parse(await c.req.json().catch(() => ({})));
      if (pedido.portal === 'bll') return criarTarefaBll(c, proposta, pedido.lotes);
      if (!pedido.pregao) return c.json({ erro: 'Informe a UASG e o número do pregão.' }, 400);
      if (ambiente.PROPOSTA_ENVIO_REAL !== 'permitir') return c.json({ erro: 'O envio real está desligado neste servidor (PROPOSTA_ENVIO_REAL).' }, 403);
      const idCompra = idCompraComprasnet(pedido.pregao, { uasg: pedido.uasg || null });
      if (!idCompra) return c.json({ erro: `Não entendi o pregão "${pedido.pregao}". Informe a UASG e o número, ex.: "UASG 102314 54/2026".` }, 400);
      const preparado = prepararEnvio({ numero: proposta.numero, itens: proposta.itens || [] }, regras);
      if (preparado.bloqueios.length) return c.json({ erro: 'A proposta tem pendências antes do envio.', bloqueios: preparado.bloqueios }, 422);
      const antiga = tarefas.get(proposta.id);
      if (antiga && ['confirmado', 'salvando'].includes(antiga.estado)) return c.json({ erro: 'O robô está salvando esta proposta agora. Espere terminar.' }, 409);
      if (antiga) porChave.delete(antiga.chave);
      const chave = `pr_${randomBytes(24).toString('base64url')}`;
      const t = {
        chave, propostaId: proposta.id, numero: proposta.numero, organizacaoId: proposta.organizacao_id, empresaId: proposta.empresa_id, usuario: c.get('usuario').id,
        pregao: pedido.pregao, idCompra, itens: preparado.itens, automatico: !!pedido.automatico, estado: 'aguardando_robo', criadaEm: agora(), atualizadaEm: agora(),
      };
      tarefas.set(proposta.id, t);
      porChave.set(chave, proposta.id);
      await registrar(t, 'proposta_local_criada', { proposta: t.numero, pregao: t.pregao, itens: t.itens.length });
      return c.json({ chave, ...vistaDaTarefa(t) }, 201);
    } catch (e) { return responder(c, e); }
  });

  // BLL (1.7.1): só preenchimento. Não depende de PROPOSTA_ENVIO_REAL porque o robô nunca salva;
  // a trava fica no PC (BLL_PROPOSTA=1) e os cliques ME/EPP → Salvar → declarações são da pessoa.
  const criarTarefaBll = async (c, proposta, lotes = null) => {
    const link = String(proposta.extras?.linkProcesso || '');
    if (!/^https:\/\/(www\.)?bllcompras\.com\//i.test(link)) return c.json({ erro: 'Falta o link do processo na BLL no cabeçalho da proposta.' }, 400);
    const preparado = prepararEnvio({ numero: proposta.numero, itens: proposta.itens || [] }, regrasBll);
    if (preparado.bloqueios.length) return c.json({ erro: 'A proposta tem pendências antes do envio.', bloqueios: preparado.bloqueios }, 422);
    if (lotes) {
      const desconhecidos = lotes.filter((l) => !preparado.itens.some((i) => i.lote === l));
      if (desconhecidos.length) return c.json({ erro: `Lote(s) ${desconhecidos.join(', ')} não estão na proposta.` }, 400);
      preparado.itens = preparado.itens.filter((i) => lotes.includes(i.lote));
    }
    const antiga = tarefas.get(proposta.id);
    if (antiga) porChave.delete(antiga.chave);
    const chave = `pr_${randomBytes(24).toString('base64url')}`;
    const t = {
      tipo: 'proposta_bll', chave, propostaId: proposta.id, numero: proposta.numero, organizacaoId: proposta.organizacao_id, usuario: c.get('usuario').id,
      pregao: 'BLL', idCompra: null, linkProcesso: link, itens: preparado.itens, automatico: false, estado: 'aguardando_robo', criadaEm: agora(), atualizadaEm: agora(),
    };
    tarefas.set(proposta.id, t);
    porChave.set(chave, proposta.id);
    await registrar(t, 'proposta_local_criada', { proposta: t.numero, portal: 'bll', itens: t.itens.length });
    return c.json({ chave, ...vistaDaTarefa(t) }, 201);
  };

  app.get('/api/propostas/:id/local', async (c) => {
    try { const p = await propostaDoMembro(c); limpar(); return c.json(vistaDaTarefa(tarefas.get(p.id))); } catch (e) { return responder(c, e); }
  });

  app.post('/api/propostas/:id/local/confirmar', async (c) => {
    try {
      const p = await propostaDoMembro(c);
      const t = tarefas.get(p.id);
      if (!t) return c.json({ erro: 'Não há envio em andamento para esta proposta.' }, 404);
      if (t.tipo === 'proposta_bll') return c.json({ erro: 'Na BLL quem salva é você, no Chrome (ME/EPP → Salvar → declarações).' }, 409);
      const { confirmacao } = await c.req.json().catch(() => ({}));
      if (t.estado !== 'preenchido') return c.json({ erro: 'O robô ainda não terminou de preencher. Confira o resumo antes de confirmar.' }, 409);
      if (String(confirmacao || '').trim() !== String(t.numero)) return c.json({ erro: 'Confirme digitando o número da proposta.' }, 400);
      if (!t.preenchido?.conferencia?.ok) return c.json({ erro: 'O que o robô preencheu não bate com a proposta. Nada será salvo: confira e gere de novo.' }, 409);
      t.estado = 'confirmado';
      t.atualizadaEm = agora();
      await registrar(t, 'proposta_local_confirmada', { proposta: t.numero, pregao: t.pregao });
      return c.json(vistaDaTarefa(t));
    } catch (e) { return responder(c, e); }
  });

  app.post('/api/propostas/:id/local/cancelar', async (c) => {
    try {
      const p = await propostaDoMembro(c);
      const t = tarefas.get(p.id);
      if (t && t.estado === 'salvando') return c.json({ erro: 'O robô já está salvando. Espere terminar e confira no portal.' }, 409);
      if (t) { tarefas.delete(p.id); porChave.delete(t.chave); await registrar(t, 'proposta_local_cancelada', { proposta: t.numero }); }
      return c.json({ ok: true });
    } catch (e) { return responder(c, e); }
  });

  // --- Robô local (chave pr_...) ---
  app.get('/api/robo-local/tarefa', (c) => {
    try {
      const t = tarefaDaChave(c);
      if (t.tipo === 'proposta_bll') return c.json({ tipo: 'proposta_bll', estado: t.estado, numero: t.numero, linkProcesso: t.linkProcesso, itens: t.itens.map(({ numero, lote, valorUnidades, marca, modelo }) => ({ numero, lote, valor: valorUnidades / 100, marca, modelo })) });
      return c.json({ tipo: 'proposta', automatico: !!t.automatico, estado: t.estado, numero: t.numero, pregao: t.pregao, idCompra: t.idCompra, itens: t.itens.map(({ numero, valorUnidades, marca, modelo }) => ({ numero, valorUnidades, marca, modelo })) });
    } catch (e) { return responder(c, e); }
  });

  app.post('/api/robo-local/tarefa', async (c) => {
    try {
      const t = tarefaDaChave(c);
      const ev = EventoRobo.parse(await c.req.json().catch(() => ({})));
      if (t.tipo === 'proposta_bll' && ['salvando', 'concluido'].includes(ev.evento)) throw Object.assign(new Error('Na BLL o robô não salva.'), { status: 409 });
      aplicarEvento(t, ev, t.tipo === 'proposta_bll' ? regrasBll : regras, agora());
      if (autoConfirmar(t, agora())) await registrar(t, 'proposta_local_confirmada', { proposta: t.numero, pregao: t.pregao, automatico: true });
      if (['concluido', 'falhou', 'conferido'].includes(ev.evento)) {
        await registrar(t, ev.evento === 'conferido' ? 'proposta_bll_conferida' : ev.evento === 'concluido' ? 'proposta_local_salva' : 'proposta_local_falhou', { proposta: t.numero, pregao: t.pregao, resultado: t.resultado, erro: t.erro });
        if (ev.evento === 'concluido' && t.resultado?.ok && t.idCompra) aoSalvar?.({ organizacaoId: t.organizacaoId, empresaId: t.empresaId, link: `https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/seguro/fornecedor/disputa?compra=${t.idCompra}`, usuario: t.usuario });
        log.info?.(`Proposta ${t.numero} (robô local): ${ev.evento}.`);
      }
      return c.json({ ok: true, estado: t.estado });
    } catch (e) { return responder(c, e instanceof z.ZodError ? Object.assign(new Error('Evento inválido.'), { status: 400 }) : e); }
  });

  return { tarefas };
}
