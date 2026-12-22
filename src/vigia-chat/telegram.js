// Vigia do Chat: Telegram pela Bot API oficial. O token só existe na variável de ambiente
// e nunca entra em erro, log ou resposta. Guardamos só o número da conversa (chat_id).
import { createHash, randomBytes } from 'node:crypto';

const VALIDADE_MS = 10 * 60_000;
const hashDo = (c) => createHash('sha256').update(c).digest('hex');
const esperar = (ms) => new Promise((r) => { setTimeout(r, ms); });

export function configTelegram(env = process.env) {
  const token = env.TELEGRAM_BOT_TOKEN?.trim(); const nome = env.TELEGRAM_BOT_NOME?.trim().replace(/^@/, '');
  return token && /^\w{5,32}$/.test(nome || '') ? { token, nome } : null;
}

export function criarTelegram(cfg, { fetch: f = fetch, agora = Date.now, dormir = esperar, log = console } = {}) {
  const livreEm = new Map(); // conversa -> próximo instante permitido (cerca de 1 mensagem por segundo)
  let offset = 0;
  async function chamar(metodo, corpo) {
    let r;
    try {
      r = await f(`https://api.telegram.org/bot${cfg.token}/${metodo}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(15_000) });
    } catch { throw new Error('Telegram não respondeu.'); } // o erro original pode trazer o endereço com o token
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(`Telegram respondeu ${r.status}.`), { status: r.status, esperarMs: (Number(j?.parameters?.retry_after) || 0) * 1000 });
    return j.result;
  }
  const api = {
    nome: cfg.nome,
    async enviar(chatId, texto) {
      const t = agora(); const livre = livreEm.get(chatId) || 0;
      if (livre - t > 10_000) throw new Error('Telegram pediu para esperar.'); // a próxima repetição tenta de novo
      livreEm.set(chatId, Math.max(livre, t) + 1_100);
      if (livre > t) await dormir(livre - t);
      try { await chamar('sendMessage', { chat_id: chatId, text: texto.slice(0, 4000), disable_web_page_preview: true }); } catch (e) {
        if (e.status === 429) livreEm.set(chatId, agora() + Math.max(1_100, e.esperarMs));
        throw e;
      }
    },
    /** Código de uso único (10 min). No banco fica só o hash. */
    async criarCodigo(repo, org, papel) {
      const codigo = randomBytes(16).toString('hex');
      await repo.criarCodigo({ hash: hashDo(codigo), organizacao_id: org, papel, valido_ate: new Date(agora() + VALIDADE_MS).toISOString() });
      return { link: `https://t.me/${cfg.nome}?start=${codigo}`, minutos: VALIDADE_MS / 60_000 };
    },
    /** Lê quem apertou "Iniciar" no robô e liga a conversa à conta. Só conversa particular. */
    async conectarNovos(repo) {
      const lista = await chamar('getUpdates', { offset, timeout: 0, allowed_updates: ['message'] });
      let n = 0;
      for (const u of lista || []) {
        const codigo = /^\/start ([0-9a-f]{32})$/.exec(u.message?.text || '')?.[1];
        const chat = u.message?.chat;
        if (codigo && chat?.type === 'private') {
          const dono = await repo.usarCodigo(hashDo(codigo), agora());
          if (dono) { await repo.salvarContato(dono.organizacao_id, dono.papel, chat.id); n += 1; }
          await api.enviar(chat.id, dono ? 'Pronto! Os avisos do Vigia do Chat do Uso LicitaHub vão chegar aqui.' : 'Este código já foi usado ou venceu. Gere outro na tela Vigia do Chat.').catch((e) => log.aviso?.(`Vigia do Chat: ${e.message}`));
        }
        offset = Math.max(offset, u.update_id + 1); // só avança depois de tratar
      }
      return n;
    },
  };
  return api;
}
