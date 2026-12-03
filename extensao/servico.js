// Serviço da extensão LicitaHub Robô (Manifest V3).
// Guarda a sessão (chave + sala), abre a aba da sala e manda as leituras ao LicitaHub.
// A chave só vale para UMA sessão e só envia leituras (nenhum lance, nenhuma senha).
const SERVIDOR = 'https://usolicitahub.com.br';
const SALA = (id) => `https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/seguro/fornecedor/disputa?compra=${id}`;

const lerEstado = async () => (await chrome.storage.session.get('robo')).robo || null;
const gravarEstado = (robo) => chrome.storage.session.set({ robo });
const icone = (texto, cor) => { chrome.action.setBadgeText({ text: texto }); chrome.action.setBadgeBackgroundColor({ color: cor }); };

async function api(chave, caminho, corpo) {
  const r = await fetch(`${SERVIDOR}${caminho}`, {
    method: corpo ? 'POST' : 'GET',
    headers: { 'x-robo-local': chave, ...(corpo ? { 'content-type': 'application/json' } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.erro || `HTTP ${r.status}`), { status: r.status });
  return j;
}

/** Garante uma aba na sala (reaproveita a que já existe). */
async function abrirSala(robo) {
  const abas = await chrome.tabs.query({ url: 'https://cnetmobile.estaleiro.serpro.gov.br/*' });
  const naSala = abas.find((t) => t.url?.includes(`compra=${robo.idCompra}`));
  if (naSala) return naSala.id;
  const aba = abas[0] ? await chrome.tabs.update(abas[0].id, { url: SALA(robo.idCompra) }) : await chrome.tabs.create({ url: SALA(robo.idCompra), active: false });
  return aba.id;
}

async function iniciar(chave) {
  const info = await api(chave, '/api/robo-local/sessao');
  if (info.portal !== 'comprasnet' || !info.id_compra) throw new Error('Esta sessão não é de um pregão do Compras.gov.br que a extensão saiba abrir.');
  const robo = { chave, sessaoId: info.sessao_id, pregao: info.pregao, lote: info.lote || null, idCompra: info.id_compra, ultimaEm: null, aviso: null };
  await gravarEstado(robo);
  await abrirSala(robo);
  chrome.alarms.create('vigia', { periodInMinutes: 1 });
  icone('ON', '#1f7a3f');
  return { ok: true, pregao: robo.pregao };
}

async function parar(motivo = null) {
  await chrome.storage.session.remove('robo');
  chrome.alarms.clear('vigia');
  icone(motivo ? '!' : '', '#9a3b1c');
  return { ok: true };
}

async function enviarLeitura(leitura) {
  const robo = await lerEstado();
  if (!robo) return { ok: false };
  try {
    await api(robo.chave, '/api/robo-local/leitura', leitura);
    await gravarEstado({ ...robo, ultimaEm: Date.now(), aviso: leitura.aviso || null });
    icone(leitura.aviso ? '!' : 'ON', leitura.aviso ? '#b7791f' : '#1f7a3f');
    return { ok: true };
  } catch (e) {
    if (e.status === 401) await parar('A sessão foi encerrada no LicitaHub.');
    return { ok: false, erro: e.message };
  }
}

chrome.runtime.onMessage.addListener((m, remetente, responder) => {
  (async () => {
    // Só aceita comandos dos scripts da própria extensão (o do site repassa a chave).
    if (remetente.id !== chrome.runtime.id) return { ok: false };
    if (m?.tipo === 'iniciar') return iniciar(m.chave);
    if (m?.tipo === 'parar') return parar();
    if (m?.tipo === 'estado') { const r = await lerEstado(); return r ? { ativo: true, pregao: r.pregao, lote: r.lote, ultimaEm: r.ultimaEm, aviso: r.aviso } : { ativo: false }; }
    if (m?.tipo === 'qual-sala') { const r = await lerEstado(); return r ? { idCompra: r.idCompra, lote: r.lote } : null; }
    if (m?.tipo === 'leitura' && remetente.tab) return enviarLeitura(m.leitura);
    return { ok: false };
  })().then(responder, (e) => responder({ ok: false, erro: e.message }));
  return true; // resposta assíncrona
});

// A cada minuto: a sala continua aberta? (a pessoa pode ter fechado a aba)
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name !== 'vigia') return;
  const robo = await lerEstado();
  if (!robo) return;
  if (!robo.ultimaEm || Date.now() - robo.ultimaEm > 60_000) await abrirSala(robo).catch(() => {});
});

// Logo depois de instalar (ou atualizar): apresenta a extensão às abas do LicitaHub que já
// estavam abertas, para o site reconhecer na hora, sem a pessoa recarregar a página.
chrome.runtime.onInstalled.addListener(async () => {
  const abas = await chrome.tabs.query({ url: 'https://usolicitahub.com.br/*' }).catch(() => []);
  for (const aba of abas) {
    chrome.scripting.executeScript({ target: { tabId: aba.id }, files: ['ponte-site.js'] }).catch(() => {});
  }
});
