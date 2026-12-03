// Roda no usolicitahub.com.br: avisa a página que a extensão está instalada e repassa ao
// serviço da extensão a chave da sessão quando a pessoa clica em "Acompanhar pelo Chrome".
// Só aceita mensagens da PRÓPRIA página (mesma janela e mesma origem).
(function () {
  document.documentElement.dataset.licitahubRobo = chrome.runtime.getManifest().version;
  window.addEventListener('message', async (ev) => {
    if (ev.source !== window || ev.origin !== location.origin) return;
    const m = ev.data;
    if (!m || m.de !== 'licitahub' || !['robo-local:iniciar', 'robo-local:parar'].includes(m.tipo)) return;
    let r;
    try {
      r = await chrome.runtime.sendMessage(m.tipo === 'robo-local:iniciar'
        ? { tipo: 'iniciar', chave: String(m.chave || '').slice(0, 200) }
        : { tipo: 'parar' });
    } catch (e) { r = { ok: false, erro: e.message }; }
    window.postMessage({ de: 'licitahub-robo', tipo: `${m.tipo}:resposta`, ...r }, location.origin);
  });
}());
