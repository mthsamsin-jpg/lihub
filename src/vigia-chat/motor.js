// Vigia do Chat: recebe o que foi lido, classifica, grava e cria os avisos. Não fala com portal nenhum.
import { ADAPTADORES } from './adaptadores.js';
import { classificar } from './classificar.js';
import { extrairPrazo, horarioDoPortal, partesSP } from './prazo.js';
import { hashMensagem, semDadosPessoais } from './texto.js';

export const vigiaLigado = (env = process.env) => env.VIGIA_CHAT === '1';
const iso = (ms) => new Date(ms).toISOString();
const ANTIGA_MS = 24 * 3_600_000; // mensagem de mais de 1 dia e sem prazo correndo aparece na tela, mas não toca
const MAX_FUTURO_MS = 2 * 60_000;

export const horaSP = (quando) => {
  if (!quando) return 'nenhuma';
  const p = partesSP(quando); const z = (n) => String(n).padStart(2, '0');
  return `${z(p.dia)}/${z(p.mes)}/${p.ano} às ${z(p.hora)}:${z(p.minuto)}:${z(p.segundo)}`;
};

export function criarVigia({ repo, ia = null, agora = Date.now, paradoMs = 60_000 }) {
  async function perfil(p, cfg) {
    const e = (await repo.empresas(p.organizacao_id)).find((x) => x.id === p.empresa_id);
    return { documentos: [e?.cnpj].filter(Boolean), nomes: [e?.razao_social, e?.nome_fantasia].filter(Boolean), numeros: p.numeros || [], palavras: cfg.palavras || [], ignorar: cfg.ignorar || [] };
  }

  async function avisar(p, m, t) {
    const base = horarioDoPortal(m.horario_portal);
    const antiga = base && t - base.getTime() > ANTIGA_MS && !(m.prazo_em && new Date(m.prazo_em).getTime() > t);
    const adiantado = base && base.getTime() - t > MAX_FUTURO_MS;
    await repo.criarAviso({
      organizacao_id: p.organizacao_id, vigia_pregao_id: p.id, mensagem_id: m.id, tipo: 'mensagem', nivel: m.nivel,
      texto: `${m.autor || 'Pregoeiro'}${m.horario_portal ? ` (${m.horario_portal})` : ''}: ${m.texto.slice(0, 900)}`
        + (m.prazo_texto ? `\nPrazo: ${m.prazo_texto}` : '') + `\nMotivo: ${(m.motivos || []).join(', ')}`.slice(0, 300)
        + (adiantado ? '\nAtenção: o relógio do nosso servidor está diferente do portal. Confira o prazo no portal.' : ''),
      criado_em: iso(t), proximo_em: antiga ? null : iso(t),
    });
    await repo.marcarAvisada(p.organizacao_id, m.id, t);
  }

  async function registrar(p, cfg, lidas) {
    const t = agora();
    const empresa = await perfil(p, cfg);
    const porHash = new Map(); // a mesma mensagem duas vezes na mesma leitura conta uma vez
    for (const m of lidas) {
      const base = horarioDoPortal(m.horarioPortal);
      const r = classificar(m, empresa);
      const prazo = extrairPrazo(m.texto, { base });
      const hash = hashMensagem({ portal: p.portal, ref: p.ref, lote: m.lote, autor: m.autor, texto: m.texto, horarioPortal: m.horarioPortal });
      porHash.set(hash, { m, r, linha: {
        organizacao_id: p.organizacao_id, vigia_pregao_id: p.id, portal: p.portal,
        compra_ref: p.id, // duas empresas da mesma conta no mesmo pregão têm caixas separadas
        fonte: 'robo', autor: m.autor ? semDadosPessoais(m.autor).slice(0, 200) : null, lote: m.lote ? String(m.lote).slice(0, 40) : null,
        texto: semDadosPessoais(m.texto).slice(0, 4000), horario_portal: m.horarioPortal ? String(m.horarioPortal).slice(0, 40) : null,
        enviada_em: base ? base.toISOString() : iso(t), lida_em: iso(t), hash,
        nivel: r.nivel, motivos: r.motivos, relevante: r.nivel !== 'INFORMATIVO',
        prazo_em: prazo?.em ? prazo.em.toISOString() : null, prazo_texto: prazo?.texto ?? null,
      } });
    }
    const novas = await repo.gravarMensagens([...porHash.values()].map((x) => x.linha));
    // Avisa primeiro o que as regras acharam. Parte do banco, então se o servidor cair entre gravar
    // e avisar, a próxima leitura completa o que faltou.
    const avisarPendentes = async () => { for (const m of await repo.semAviso(p.organizacao_id, p.id)) await avisar(p, m, t); };
    const duvidosas = ia ? novas.filter((n) => porHash.get(n.hash).r.duvida) : [];
    for (const n of duvidosas) {
      const { m, r } = porHash.get(n.hash);
      const opiniao = await ia(m, r, empresa); // tem limite de tempo; só sobe o nível
      if (opiniao.nivel !== r.nivel) await repo.mudarNivel(p.organizacao_id, n.id, opiniao.nivel, opiniao.motivos);
    }
    await avisarPendentes();
    return novas.length;
  }

  return {
    /**
     * Leitura que veio do robô do PC (ou do simulador). Só vale para pregão que o cliente cadastrou.
     * @param {{ organizacaoId: string, portal: string, ref: string, bruto?: object, naSala?: boolean, chatLido?: boolean|null, falha?: string|null }} l
     *   chatLido: true = o leitor garante que abriu o chat; null = robô antigo, que não informa.
     */
    async receber({ organizacaoId, portal, ref, bruto = null, naSala = false, chatLido = null, falha = null }) {
      const cfg = await repo.config(organizacaoId);
      if (!cfg?.ligado) return { ignorado: 'desligado' };
      const alvos = await repo.vigiando(organizacaoId, portal, ref);
      if (!alvos.length) return { ignorado: 'nao_cadastrado' };
      const t = agora();
      let novas = 0;
      for (const p of alvos) {
        const campos = { ultimo_sinal: iso(t) };
        let erro = falha || (chatLido === false ? 'O robô não conseguiu abrir o chat.' : null);
        if (!erro && naSala) {
          try {
            novas += await registrar(p, cfg, ADAPTADORES[portal].analisar(bruto));
            Object.assign(campos, { em_sessao: true, ultima_leitura_boa: iso(t), leitura_confirmada: chatLido === true, falhas: 0, ultima_falha: null });
            await repo.fecharSaude(organizacaoId, p.id, 'parou', t);
          } catch (e) { if (e.codigo !== 'pendente') throw e; erro = e.message; }
        }
        if (erro) Object.assign(campos, { falhas: (p.falhas || 0) + 1, ultima_falha: semDadosPessoais(erro).slice(0, 200) });
        await repo.mudarPregao(organizacaoId, p.id, campos);
        await repo.fecharSaude(organizacaoId, p.id, 'sinal', t);
        // Parou de ler: já tinha lido bem nesta sessão e faz tempo que não consegue.
        if (erro && p.em_sessao && t - new Date(p.ultima_leitura_boa || 0).getTime() >= paradoMs) {
          await repo.criarAviso({ organizacao_id: organizacaoId, vigia_pregao_id: p.id, tipo: 'parou', nivel: 'URGENTE', criado_em: iso(t), proximo_em: iso(t),
            texto: `VIGIA PAROU DE LER. Última leitura boa: ${horaSP(p.ultima_leitura_boa)}. Olhe o chat direto no portal. Motivo: ${campos.ultima_falha}` });
        }
      }
      return { novas };
    },
  };
}
