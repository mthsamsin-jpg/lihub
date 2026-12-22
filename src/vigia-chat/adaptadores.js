// Vigia do Chat: adaptadores por portal. Interface única:
//   { portal, nome, leitura, pendente, lerMensagens(fonte), analisar(bruto) -> [{ autor, texto, horarioPortal, lote }] }
// O servidor NUNCA entra no portal: só recebe o que o robô do PC leu na sessão aberta pelo cliente.
import { idCompraComprasnet } from '../../worker/adaptadores/ComprasnetAdapter.js';

export class PendenteDeProva extends Error {
  constructor(m) { super(m); this.codigo = 'pendente'; }
}

// Prefixo que o NOSSO robô põe no texto: sai antes de classificar (senão "ANEXO SOLICITADO" conta como pedido).
const NOSSO_AVISO = /ATENÇÃO, ANEXO SOLICITADO \([^)]*\): /;

/** Mensagens no formato do robô do PC (LeituraLocal). */
function doRobo(bruto) {
  return (bruto?.mensagens || [])
    .filter((m) => m?.texto && m.autor !== 'portal') // "portal" = janela de aviso da tela, não é chat
    .map((m) => ({ autor: m.autor || null, texto: String(m.texto).replace(NOSSO_AVISO, '').trim(), horarioPortal: m.hora || null, lote: null }))
    .filter((m) => m.texto);
}

const BLL_PENDENTE = 'A leitura do chat da BLL ainda não existe: falta uma captura real de uma mensagem.';
export const ADAPTADORES = Object.freeze({
  comprasnet: {
    portal: 'comprasnet', nome: 'Compras.gov.br', leitura: 'robo_pc', pendente: null,
    analisar: doRobo,
    async lerMensagens(fonte) { return doRobo(await fonte()); },
  },
  bll: {
    portal: 'bll', nome: 'BLL', leitura: 'robo_pc', pendente: BLL_PENDENTE,
    analisar() { throw new PendenteDeProva(BLL_PENDENTE); },
    async lerMensagens() { throw new PendenteDeProva(BLL_PENDENTE); },
  },
});

const AINDA_NAO = [
  [/(^|\.)portaldecompraspublicas\.com\.br$/, 'Portal de Compras Públicas'], [/(^|\.)licitanet\.com\.br$/, 'Licitanet'],
  [/(^|\.)bnccompras\.com$/, 'BNC'], [/(^|\.)licitardigital\.com\.br$/, 'Licitar Digital'],
];
const decodificar = (p) => { try { return decodeURIComponent(p); } catch { return p; } };

/**
 * Link colado -> portal e pregão. Não acessa a internet.
 * @returns {{ ok: true, portal: string, ref: string, link: string, titulo: string } | { ok: false, motivo: string }}
 */
export function reconhecerLink(texto) {
  let u;
  try { u = new URL(String(texto ?? '').trim()); } catch { return { ok: false, motivo: 'Cole o link completo do pregão, começando com https://.' }; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return { ok: false, motivo: 'O link precisa começar com https:// e ser do próprio portal.' };
  const h = u.hostname.toLowerCase();
  if (h === 'cnetmobile.estaleiro.serpro.gov.br') {
    const id = u.searchParams.get('compra') || '';
    if (!/^\d{17}$/.test(id) || idCompraComprasnet(id) !== id) return { ok: false, motivo: 'Este link do Compras.gov.br não mostra qual é a compra. Abra o pregão e copie o endereço de lá.' };
    return { ok: true, portal: 'comprasnet', ref: id, link: `https://${h}${u.pathname}?compra=${id}`, titulo: `UASG ${id.slice(0, 6)} · ${Number(id.slice(8, 13))}/${id.slice(13)}` };
  }
  if (h === 'bllcompras.com' || h === 'www.bllcompras.com') {
    const p = /[?&]param1=([^&#]+)/.exec(u.search)?.[1];
    if (!/^\/Process\/ProcessView\/?$/i.test(u.pathname) || !p || p.length > 400) return { ok: false, motivo: 'Na BLL, abra a página do processo e copie o endereço de lá.' };
    return { ok: true, portal: 'bll', ref: decodificar(p), link: `https://bllcompras.com/Process/ProcessView?param1=${p}`, titulo: 'Processo BLL' };
  }
  const nome = AINDA_NAO.find(([re]) => re.test(h))?.[1];
  return { ok: false, motivo: nome ? `${nome} ainda não é vigiado. Está na lista para depois.` : 'Não reconheci este portal. Hoje: Compras.gov.br e BLL.' };
}

/**
 * Espera até a próxima leitura: 15 s em sessão, 5 min fora. Erro dobra a espera (até 10 min);
 * 429 espera pelo menos 2 min, ou o que o portal pedir.
 */
export function proximaEspera({ emSessao = false, falhas = 0, status = null, pedirMs = null } = {}) {
  const base = emSessao ? 15_000 : 300_000;
  if (!falhas) return base;
  const dobro = Math.min(600_000, base * 2 ** Math.min(falhas, 6));
  const castigo = status === 429 ? Math.max(120_000, Number(pedirMs) || 0) : 0;
  return Math.max(base, dobro, castigo);
}
