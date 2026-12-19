// Vigia do Chat: banco (cliente service_role do servidor). Ele ignora o RLS, por isso TODA
// consulta daqui leva organizacao_id, menos a fila de avisos, que é do servidor inteiro.
const ok = ({ data, error }, oque) => { if (error) throw new Error(`Vigia do Chat: ${oque}: ${error.message}`); return data; };
const iso = (ms) => new Date(ms).toISOString();

export function criarRepoVigia(db) {
  return {
    async config(org) { return ok(await db.from('vigia_config').select('*').eq('organizacao_id', org).maybeSingle(), 'ler configuração'); },
    async salvarConfig(org, { palavras, ignorar, email_principal, email_segundo }) { // "ligado" nunca vem da tela
      ok(await db.from('vigia_config').update({ palavras, ignorar, email_principal, email_segundo, atualizado_em: iso(Date.now()) }).eq('organizacao_id', org), 'salvar configuração');
    },
    async ehMembro(org, usuario) { return !!ok(await db.from('membros').select('user_id').eq('organizacao_id', org).eq('user_id', usuario).maybeSingle(), 'conferir acesso'); },
    async empresas(org) { return ok(await db.from('empresas').select('id, cnpj, razao_social, nome_fantasia').eq('organizacao_id', org).eq('ativo', true), 'ler empresas') || []; },

    async pregoes(org) { return ok(await db.from('vigia_pregoes').select('*').eq('organizacao_id', org).order('criado_em', { ascending: false }).limit(100), 'ler pregões') || []; },
    async pregao(org, id) { return ok(await db.from('vigia_pregoes').select('*').eq('organizacao_id', org).eq('id', id).maybeSingle(), 'ler pregão'); },
    async vigiando(org, portal, ref) { return ok(await db.from('vigia_pregoes').select('*').eq('organizacao_id', org).eq('portal', portal).eq('ref', ref).eq('situacao', 'vigiando'), 'achar pregão') || []; },
    /** null = já estava na lista. */
    async criarPregao(p) {
      const r = ok(await db.from('vigia_pregoes').upsert([p], { onConflict: 'organizacao_id,empresa_id,portal,ref', ignoreDuplicates: true }).select('*'), 'cadastrar pregão');
      return r?.[0] || null;
    },
    async mudarPregao(org, id, campos) { ok(await db.from('vigia_pregoes').update(campos).eq('organizacao_id', org).eq('id', id), 'atualizar pregão'); },

    /** Devolve só as novas: a mesma mensagem lida de novo é ignorada pelo banco. */
    async gravarMensagens(linhas) {
      if (!linhas.length) return [];
      return ok(await db.from('chat_mensagens').upsert(linhas, { onConflict: 'organizacao_id,portal,compra_ref,hash', ignoreDuplicates: true }).select('id, hash'), 'gravar mensagens') || [];
    },
    async mudarNivel(org, id, nivel, motivos) { ok(await db.from('chat_mensagens').update({ nivel, motivos, relevante: nivel !== 'INFORMATIVO' }).eq('organizacao_id', org).eq('id', id), 'mudar nível'); },
    async semAviso(org, pregaoId) {
      const msgs = ok(await db.from('chat_mensagens').select('id, autor, texto, nivel, motivos, horario_portal, prazo_em, prazo_texto').eq('organizacao_id', org).eq('vigia_pregao_id', pregaoId).is('alertada_em', null).eq('relevante', true).order('id', { ascending: true }).limit(200), 'ler mensagens sem aviso') || [];
      return msgs;
    },
    async marcarAvisada(org, id, agora) { ok(await db.from('chat_mensagens').update({ alertada_em: iso(agora) }).eq('organizacao_id', org).eq('id', id), 'anotar aviso'); },
    async mensagens(org, pregaoId, limite = 100) {
      return ok(await db.from('chat_mensagens').select('id, autor, texto, nivel, motivos, horario_portal, lida_em, prazo_em, prazo_texto').eq('organizacao_id', org).eq('vigia_pregao_id', pregaoId).order('id', { ascending: false }).limit(limite), 'ler mensagens') || [];
    },

    /** Já existe um aberto igual (índice único)? Fica o primeiro. */
    async criarAviso(a) {
      const { error } = await db.from('vigia_avisos').insert([a]);
      if (error && error.code !== '23505') throw new Error(`Vigia do Chat: criar aviso: ${error.message}`);
      return !error;
    },
    async avisos(org, limite = 50) { return ok(await db.from('vigia_avisos').select('*').eq('organizacao_id', org).order('criado_em', { ascending: false }).limit(limite), 'ler avisos') || []; },
    /** "Estou vendo": para a repetição. ids = só os avisos que a pessoa tinha na tela. */
    async marcarVisto(org, pregaoId, usuario, agora, ids = null) {
      let q = db.from('vigia_avisos').update({ visto_em: iso(agora), visto_por: usuario, proximo_em: null })
        .eq('organizacao_id', org).eq('vigia_pregao_id', pregaoId).is('visto_em', null);
      if (ids) q = q.in('id', ids);
      return ok(await q.select('id, tipo'), 'marcar como visto') || [];
    },
    async fecharSaude(org, pregaoId, tipo, agora) {
      ok(await db.from('vigia_avisos').update({ visto_em: iso(agora), proximo_em: null }).eq('organizacao_id', org).eq('vigia_pregao_id', pregaoId).eq('tipo', tipo).is('visto_em', null), 'fechar aviso');
    },
    async fila(agora, tipo = null) {
      let q = db.from('vigia_avisos').select('*').is('visto_em', null).lte('proximo_em', iso(agora));
      if (tipo) q = q.eq('tipo', tipo);
      return ok(await q.order('proximo_em', { ascending: true }).limit(500), 'ler fila') || [];
    },
    /** Reserva o envio: se outro servidor já pegou (tentativas mudou) ou a pessoa viu, devolve false. */
    async reservar(a, campos) {
      const r = ok(await db.from('vigia_avisos').update(campos).eq('id', a.id).eq('organizacao_id', a.organizacao_id).eq('tentativas', a.tentativas).is('visto_em', null).select('id'), 'reservar aviso');
      return !!r?.length;
    },
    async canais(a, canais) { ok(await db.from('vigia_avisos').update({ canais }).eq('id', a.id).eq('organizacao_id', a.organizacao_id), 'anotar canais'); },

    async contatos(org) { return ok(await db.from('vigia_telegram_contatos').select('papel, chat_id').eq('organizacao_id', org), 'ler contatos') || []; },
    async criarCodigo(c) { ok(await db.from('vigia_telegram_codigos').insert([c]), 'criar código'); },
    /** Uso único: só um pedido consegue trocar usado_em de nulo para agora. */
    async usarCodigo(hash, agora) {
      const r = ok(await db.from('vigia_telegram_codigos').update({ usado_em: iso(agora) }).eq('hash', hash).is('usado_em', null).gt('valido_ate', iso(agora)).select('organizacao_id, papel'), 'usar código');
      return r?.[0] || null;
    },
    async salvarContato(org, papel, chatId) { ok(await db.from('vigia_telegram_contatos').upsert([{ organizacao_id: org, papel, chat_id: chatId }], { onConflict: 'organizacao_id,papel' }), 'salvar contato'); },
    async tirarContato(org, papel) { ok(await db.from('vigia_telegram_contatos').delete().eq('organizacao_id', org).eq('papel', papel), 'tirar contato'); },

    async baterSinal(agora) { ok(await db.from('vigia_sinais').upsert([{ nome: 'avisador', em: iso(agora) }], { onConflict: 'nome' }), 'dar sinal de vida'); },
    async conferirSinais() { return ok(await db.rpc('vigia_conferir_sinais'), 'conferir sinais'); },
  };
}
