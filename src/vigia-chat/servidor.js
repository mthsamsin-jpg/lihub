// Vigia do Chat: liga as peças no servidor. Com VIGIA_CHAT diferente de 1 devolve null:
// nenhuma rota, nenhum relógio, nenhuma consulta ao banco.
import { canaisDoAmbiente, enviarEmail } from '../../worker/notificacoes.js';
import { idCompraComprasnet } from '../../worker/adaptadores/ComprasnetAdapter.js';
import { ligarVigiaChat } from '../api/vigia-chat.js';
import { reconhecerLink } from './adaptadores.js';
import { criarAvisador } from './avisos.js';
import { criarIa, perguntarAoGemini } from './ia.js';
import { criarVigia, vigiaLigado } from './motor.js';
import { criarRepoVigia } from './repo.js';
import { configTelegram, criarTelegram } from './telegram.js';

/** Canais do ambiente: sem chave = null = "pendente" na tela, sem erro. */
export function canaisDoVigia(env = process.env, log = console) {
  const tg = configTelegram(env);
  const { email, site } = canaisDoAmbiente(env);
  return { telegram: tg ? criarTelegram(tg, { log }) : null, enviarEmail: email ? (m) => enviarEmail(m, email) : null, site };
}

export function prepararVigiaChat(app, { admin, env = process.env, log = console, agora = Date.now, relogios = true, canais = null }) {
  if (!vigiaLigado(env)) return null;
  const repo = criarRepoVigia(admin);
  const c = canais || canaisDoVigia(env, log);
  const ia = env.VIGIA_CHAT_IA === '1' ? criarIa({ perguntar: perguntarAoGemini, log }) : null;
  const vigia = criarVigia({ repo, ia, agora });
  const avisador = criarAvisador({ repo, ...c, agora, log });
  ligarVigiaChat(app, { repo, telegram: c.telegram, emailPronto: !!c.enviarEmail, ambiente: env, agora, log });

  const semDerrubar = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { log.erro?.(`Vigia do Chat: ${e.message}`); return null; } };
  const ocupadas = new Map(); // uma leitura por sessão de cada vez; guarda só a mais nova que esperou

  const tratar = semDerrubar(async (sessao, leitura) => {
    if (sessao.portal !== 'comprasnet') return; // a sessão da BLL não traz o chat: falta captura real
    const ref = idCompraComprasnet(sessao.pregao_ref);
    if (!ref) return;
    const naSala = leitura.conexao === 'na_sala';
    const r = await vigia.receber({ organizacaoId: sessao.organizacao_id, portal: sessao.portal, ref, bruto: leitura, naSala, chatLido: leitura.chatLido,
      falha: naSala ? null : leitura.aviso || (leitura.conexao === 'sem_login' ? 'O login no portal expirou.' : 'O robô está fora da sala.') });
    if (r?.novas) await avisador.rodada(); // mensagem nova: avisa já, sem esperar a volta do relógio
  });
  async function aoLerSala(sessao, leitura) {
    const k = sessao.id;
    if (ocupadas.has(k)) { ocupadas.set(k, [sessao, leitura]); return; }
    ocupadas.set(k, null);
    let vez = [sessao, leitura];
    while (vez) { await tratar(...vez); vez = ocupadas.get(k); ocupadas.set(k, null); }
    ocupadas.delete(k);
  }

  const aoSalvarProposta = semDerrubar(async ({ organizacaoId, empresaId, link, usuario }) => {
    const l = reconhecerLink(link);
    if (!l.ok || !empresaId || !(await repo.config(organizacaoId))?.ligado) return;
    await repo.criarPregao({ organizacao_id: organizacaoId, empresa_id: empresaId, portal: l.portal, ref: l.ref, link: l.link, titulo: l.titulo, origem: 'proposta', criado_por: usuario });
  });

  if (relogios) {
    setInterval(semDerrubar(() => avisador.rodada()), 5_000).unref?.();
    if (c.telegram) {
      let lendo = false;
      setInterval(semDerrubar(async () => { if (lendo) return; lendo = true; try { await c.telegram.conectarNovos(repo); } finally { lendo = false; } }), 5_000).unref?.();
    }
  }
  return { repo, vigia, avisador, aoLerSala, aoSalvarProposta };
}
