// ROBÔ LOCAL do Compras.gov.br: roda no computador do usuário.
//
// Por quê: o gov.br pede captcha quando o login vem do servidor (nuvem). Aqui o robô usa
// o "Chrome do robô" da própria pessoa, onde ELA entrou no gov.br, lê a sala de disputa
// e manda as leituras ao LicitaHub. Nenhuma senha passa por aqui. Só acompanha: não dá lance.
//
// Uso:
//   1. scripts\chrome-robo.cmd   (abre o Chrome do robô; entre no gov.br/Compras.gov.br nele)
//   2. no Robô Turbo 2.0, "Acompanhar pelo meu computador" -> copie a chave
//   3. npm run robo-local -- <chave>
// Variáveis opcionais: LICITAHUB_URL (padrão https://usolicitahub.com.br), CHROME_ROBO_PORTA (9333).
import { ComprasnetAdapter } from './adaptadores/ComprasnetAdapter.js';

const URL_BASE = (process.env.LICITAHUB_URL || 'https://usolicitahub.com.br').replace(/\/$/, '');
const PORTA = Number(process.env.CHROME_ROBO_PORTA || 9333);
const INTERVALO_MS = 3_000;
const ESPERA_SALA_MS = 60_000;

const agora = () => new Date().toLocaleTimeString('pt-BR');
const dizer = (t) => console.log(`[${agora()}] ${t}`);
const esperar = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Converte a foto da sala do adaptador no formato que o servidor aceita (LeituraLocal). */
export function paraLeitura(sala, aviso = null, agoraMs = Date.now()) {
  return {
    fase: sala?.fase ?? null,
    faseTexto: sala?.faseTexto ? String(sala.faseTexto).slice(0, 120) : null,
    restanteMs: sala?.fimEm == null ? null : Math.max(0, Math.round(sala.fimEm - agoraMs)),
    lances: (sala?.lances || []).slice(0, 50).map((l) => ({ valor: l.valor, autor: String(l.autor || 'Concorrente').slice(0, 80), porte: l.porte || 'demais', nosso: !!l.nosso })),
    item: sala?.item?.item ?? null,
    aviso: aviso ? String(aviso).slice(0, 300) : null,
  };
}

async function api(chave, caminho, corpo) {
  const r = await fetch(`${URL_BASE}${caminho}`, {
    method: corpo ? 'POST' : 'GET',
    headers: { 'x-robo-local': chave, ...(corpo ? { 'content-type': 'application/json' } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.erro || `HTTP ${r.status}`), { status: r.status });
  return j;
}

async function principal() {
  const chave = process.argv[2] || process.env.ROBO_LOCAL_CHAVE;
  if (!chave) { console.error('Informe a chave: npm run robo-local -- <chave do Robô Turbo 2.0>'); process.exit(1); }
  const info = await api(chave, '/api/robo-local/sessao');
  if (info.portal !== 'comprasnet') throw new Error(`Esta sessão é do portal ${info.portal}: o robô local só atende o Compras.gov.br.`);
  dizer(`Sessão ${info.sessao_id.slice(0, 8)} · pregão ${info.pregao}${info.lote ? ` · item ${info.lote}` : ''} · só acompanhando.`);

  const { chromium } = await import('playwright');
  let navegador;
  try { navegador = await chromium.connectOverCDP(`http://127.0.0.1:${PORTA}`); } catch {
    throw new Error(`Não achei o Chrome do robô na porta ${PORTA}. Abra scripts\\chrome-robo.cmd e entre no gov.br nele.`);
  }
  const contexto = navegador.contexts()[0];
  const pagina = contexto.pages().find((p) => /cnetmobile|comprasnet\.gov\.br/.test(p.url())) || await contexto.newPage();
  const adaptador = new ComprasnetAdapter({ credencial: null, log: { info: dizer, aviso: dizer } });
  adaptador.pagina = pagina; // usa a aba do Chrome da pessoa (já logada): sem abrir() nem login()

  let naSala = false;
  for (;;) {
    try {
      if (!naSala) {
        await adaptador.joinAuctionRoom({ pregao: info.pregao, lote: info.lote });
        naSala = true;
        dizer('Na sala. Mandando leituras ao LicitaHub...');
      }
      if (/acesso-nao-autorizado/.test(pagina.url())) throw Object.assign(new Error('A sessão do gov.br expirou: entre de novo no Chrome do robô.'), { codigo: 'sala' });
      const sala = await adaptador.lerSala();
      await api(chave, '/api/robo-local/leitura', paraLeitura(sala));
      await esperar(INTERVALO_MS);
    } catch (e) {
      if (e.status === 401) { dizer('A sessão foi encerrada no LicitaHub. Robô local parado.'); break; }
      naSala = false;
      dizer(`Aviso: ${e.message} Tentando de novo em ${ESPERA_SALA_MS / 1000} s.`);
      await api(chave, '/api/robo-local/leitura', paraLeitura(null, e.message)).catch(() => {});
      await esperar(ESPERA_SALA_MS);
    }
  }
  process.exit(0); // não fecha o Chrome da pessoa
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('robo-local.js')) {
  principal().catch((e) => { console.error(`Robô local: ${e.message}`); process.exit(1); });
}
