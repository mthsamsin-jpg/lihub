// Vigia do Chat: entrega dos avisos. A tela lê os avisos do banco; aqui saem Telegram e e-mail.
//   URGENTE: na hora e a cada 60 s, no máximo 10 vezes, até "Estou vendo".
//   Sem resposta em 3 min: avisa também o segundo contato (uma vez).
//   ATENÇÃO: uma vez. Avisos do mesmo pregão saem juntos, numa mensagem só.
export const REPETIR_MS = 60_000;
export const MAX_VEZES = 10;
export const SEGUNDO_MS = 3 * 60_000;
const iso = (ms) => new Date(ms).toISOString();
const PORTAL = { comprasnet: 'Compras.gov.br', bll: 'BLL' };
const escHtml = (t) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function montarTexto(pregao, avisos, { site, vez = 1, segundo = false }) {
  const urgente = avisos.some((a) => a.nivel === 'URGENTE');
  // Os urgentes primeiro: se não couber tudo, o que importa aparece.
  const ordem = [...avisos].sort((a, b) => (b.nivel === 'URGENTE') - (a.nivel === 'URGENTE') || String(b.criado_em).localeCompare(String(a.criado_em)));
  return [
    `${urgente ? '🔴 URGENTE' : '🟡 ATENÇÃO'} · Vigia do Chat${vez > 1 ? ` · aviso ${vez} de ${MAX_VEZES}` : ''}`,
    segundo ? 'O primeiro contato ainda não respondeu.' : null,
    `${PORTAL[pregao.portal] || pregao.portal} · ${pregao.titulo || 'pregão'}`,
    ...ordem.slice(0, 5).map((a) => `• ${a.texto.length > 600 ? `${a.texto.slice(0, 450)}… ${a.texto.slice(-140)}` : a.texto}`),
    ordem.length > 5 ? `E mais ${ordem.length - 5} aviso(s) na tela.` : null,
    `Portal: ${pregao.link}`, `"Estou vendo": ${site}/app.html#/vigia-chat`,
  ].filter(Boolean).join('\n');
}

/**
 * @param {object} deps
 *   telegram / enviarEmail nulos = canal desligado: o aviso fica na tela e o canal aparece como "pendente", sem erro.
 */
export function criarAvisador({ repo, telegram = null, enviarEmail = null, site = 'https://usolicitahub.com.br', agora = Date.now, log = console }) {
  let rodando = false;
  const tentar = (p) => p.then(() => 'ok', (e) => { log.aviso?.(`Vigia do Chat: ${e.message}`); return 'falhou'; });
  async function mandar(quem, texto, assunto) {
    const [t, e] = await Promise.all([
      !telegram ? 'pendente' : quem.chat ? tentar(telegram.enviar(quem.chat, texto)) : 'sem contato',
      !enviarEmail ? 'pendente' : quem.email ? tentar(enviarEmail({ para: quem.email, assunto, texto, html: `<pre style="font:15px/1.5 Arial,sans-serif;white-space:pre-wrap">${escHtml(texto)}</pre>` })) : 'sem contato',
    ]);
    return { telegram: t, email: e };
  }

  async function grupo(lista, t) {
    const { organizacao_id: org, vigia_pregao_id: id } = lista[0];
    const cfg = await repo.config(org);
    const pregao = cfg?.ligado ? await repo.pregao(org, id) : null;
    if (!pregao) return 0;
    const meus = [];
    for (const a of lista) {
      const vez = a.tentativas + 1;
      const segundo = a.nivel === 'URGENTE' && !a.segundo_em && t - new Date(a.criado_em).getTime() >= SEGUNDO_MS;
      const campos = { tentativas: vez, proximo_em: a.nivel === 'URGENTE' && vez < MAX_VEZES ? iso(t + REPETIR_MS) : null, ...(segundo ? { segundo_em: iso(t) } : {}) };
      if (await repo.reservar(a, campos)) meus.push({ ...a, vez, segundo });
    }
    if (!meus.length) return 0;
    const contatos = await repo.contatos(org);
    const chat = (papel) => contatos.find((c) => c.papel === papel)?.chat_id ?? null;
    const assunto = `${meus.some((a) => a.nivel === 'URGENTE') ? 'URGENTE' : 'Atenção'}: chat do pregão ${pregao.titulo || ''}`.trim();
    const atrasados = meus.filter((a) => a.segundo);
    const [r, r2] = await Promise.all([
      mandar({ chat: chat('principal'), email: cfg.email_principal }, montarTexto(pregao, meus, { site, vez: Math.max(...meus.map((a) => a.vez)) }), assunto),
      atrasados.length ? mandar({ chat: chat('segundo'), email: cfg.email_segundo }, montarTexto(pregao, atrasados, { site, segundo: true }), assunto) : null,
    ]);
    for (const a of meus) await repo.canais(a, { ...(a.canais || {}), ...r, ...(a.segundo ? { segundo: r2 } : {}) });
    return meus.length;
  }

  return {
    /** Uma volta da fila. tipo: limita (o vigia do vigia usa 'sinal'); sinal: anota que este processo está vivo. */
    async rodada({ tipo = null, sinal = true } = {}) {
      if (rodando) return 0;
      rodando = true;
      try {
        const t = agora();
        const grupos = new Map();
        for (const a of await repo.fila(t, tipo)) {
          const k = `${a.organizacao_id}|${a.vigia_pregao_id}`;
          grupos.set(k, [...(grupos.get(k) || []), a]);
        }
        const r = await Promise.allSettled([...grupos.values()].map((l) => grupo(l, t)));
        const falhas = r.filter((x) => x.status === 'rejected');
        for (const x of falhas) log.erro?.(x.reason.message);
        if (sinal && !falhas.length) await repo.baterSinal(t);
        return r.reduce((s, x) => s + (x.value || 0), 0);
      } finally { rodando = false; }
    },
  };
}
