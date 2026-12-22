// Vigia do Chat: rotas. Só existem com VIGIA_CHAT=1 no servidor E "ligado" na organização.
// Nenhuma rota escreve no portal: aqui só se cadastra o que vigiar e se marca "Estou vendo".
import { bodyLimit } from 'hono/body-limit';
import * as z from 'zod/v4';
import { ADAPTADORES, reconhecerLink } from '../vigia-chat/adaptadores.js';
import { vigiaLigado } from '../vigia-chat/motor.js';

const uuid = z.uuid();
const termos = z.array(z.string().trim().min(2).max(60)).max(50);
const email = z.union([z.literal(''), z.email({ error: 'E-mail inválido.' }).max(254)]).transform((v) => v || null);
const Config = z.object({ palavras: termos, ignorar: termos, email_principal: email, email_segundo: email });
const Novo = z.object({
  link: z.string().trim().max(1000), empresa_id: z.uuid({ error: 'Escolha a empresa.' }),
  numeros: z.array(z.string().trim().regex(/^\d{1,4}$/, 'O número do fornecedor tem só dígitos.')).max(10).default([]),
});
const Visto = z.object({ avisos: z.array(uuid).min(1).max(200) });
const Papel = z.object({ papel: z.enum(['principal', 'segundo'], { error: 'Contato inválido.' }) });

export function ligarVigiaChat(app, { repo, telegram = null, emailPronto = false, ambiente = process.env, agora = Date.now, log = console }) {
  const naoAchei = (c) => c.json({ erro: 'Não encontrado.' }, 404);
  app.use('/api/vigia/*', bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ erro: 'Pedido grande demais.' }, 413) }));

  /** Porta única: flag do servidor, formato dos ids, membro da organização e flag da organização. */
  const rota = (fn) => async (c) => {
    try {
      const org = c.req.param('org'); const id = c.req.param('id'); const usuario = c.get('usuario')?.id;
      if (!vigiaLigado(ambiente) || !uuid.safeParse(org).success || (id && !uuid.safeParse(id).success)) return naoAchei(c);
      if (!usuario || !(await repo.ehMembro(org, usuario))) return naoAchei(c);
      const cfg = await repo.config(org);
      if (!cfg?.ligado) return c.json({ erro: 'O Vigia do Chat ainda não está ligado nesta conta.', codigo: 'vigia_desligado' }, 403);
      const pregao = id ? await repo.pregao(org, id) : null;
      if (id && !pregao) return naoAchei(c);
      return await fn(c, { org, id, pregao, usuario, cfg });
    } catch (e) {
      if (e instanceof z.ZodError) return c.json({ erro: e.issues[0]?.message || 'Pedido inválido.' }, 400);
      if (e instanceof SyntaxError) return c.json({ erro: 'Pedido inválido.' }, 400);
      log.erro?.(e.message);
      return c.json({ erro: 'Não consegui concluir agora. Tente de novo.' }, 500);
    }
  };

  app.get('/api/vigia/:org', rota(async (c, { org, cfg }) => {
    const [pregoes, avisos, contatos, empresas] = await Promise.all([repo.pregoes(org), repo.avisos(org), repo.contatos(org), repo.empresas(org)]);
    const tg = (papel) => (!telegram ? 'pendente' : contatos.some((x) => x.papel === papel) ? 'conectado' : 'desconectado');
    return c.json({
      agora: new Date(agora()).toISOString(),
      empresas: empresas.map((e) => ({ id: e.id, nome: e.nome_fantasia || e.razao_social })),
      pregoes: pregoes.map((p) => ({ ...p, pendente: ADAPTADORES[p.portal]?.pendente || null })),
      avisos,
      config: { palavras: cfg.palavras, ignorar: cfg.ignorar, email_principal: cfg.email_principal, email_segundo: cfg.email_segundo },
      canais: { telegram: tg('principal'), telegram_segundo: tg('segundo'), email: !emailPronto ? 'pendente' : cfg.email_principal ? 'conectado' : 'desconectado' },
    });
  }));

  app.post('/api/vigia/:org/pregoes', rota(async (c, { org, usuario }) => {
    const p = Novo.parse(await c.req.json());
    const l = reconhecerLink(p.link);
    if (!l.ok) return c.json({ erro: l.motivo }, 400);
    if (!(await repo.empresas(org)).some((e) => e.id === p.empresa_id)) return c.json({ erro: 'Escolha uma empresa desta conta.' }, 400);
    const novo = await repo.criarPregao({ organizacao_id: org, empresa_id: p.empresa_id, portal: l.portal, ref: l.ref, link: l.link, titulo: l.titulo, numeros: p.numeros, criado_por: usuario });
    return novo ? c.json({ pregao: novo }, 201) : c.json({ erro: 'Este pregão já está na lista desta empresa.' }, 409);
  }));

  app.get('/api/vigia/:org/pregoes/:id/mensagens', rota(async (c, { org, id }) => c.json({ mensagens: await repo.mensagens(org, id) })));

  // Só os avisos que a pessoa tinha na tela: um que chegou no mesmo segundo continua tocando.
  app.post('/api/vigia/:org/pregoes/:id/visto', rota(async (c, { org, id, usuario }) => {
    const { avisos } = Visto.parse(await c.req.json());
    const v = await repo.marcarVisto(org, id, usuario, agora(), avisos);
    // Viu que o vigia parou ou está sem sinal: para de cobrar até o robô voltar a ler.
    if (v.some((a) => a.tipo !== 'mensagem')) await repo.mudarPregao(org, id, { em_sessao: false });
    return c.json({ ok: true, vistos: v.length });
  }));

  app.post('/api/vigia/:org/pregoes/:id/encerrar', rota(async (c, { org, id, pregao, usuario }) => {
    if (pregao.situacao === 'vigiando') await repo.mudarPregao(org, id, { situacao: 'encerrado', encerrado_em: new Date(agora()).toISOString(), em_sessao: false });
    await repo.marcarVisto(org, id, usuario, agora());
    return c.json({ ok: true });
  }));

  app.put('/api/vigia/:org/config', rota(async (c, { org }) => { await repo.salvarConfig(org, Config.parse(await c.req.json())); return c.json({ ok: true }); }));

  app.post('/api/vigia/:org/telegram', rota(async (c, { org }) => {
    if (!telegram) return c.json({ erro: 'O Telegram ainda não foi configurado no servidor.', codigo: 'pendente' }, 409);
    return c.json(await telegram.criarCodigo(repo, org, Papel.parse(await c.req.json()).papel), 201);
  }));
  app.delete('/api/vigia/:org/telegram/:papel', rota(async (c, { org }) => { await repo.tirarContato(org, Papel.parse({ papel: c.req.param('papel') }).papel); return c.json({ ok: true }); }));
}
