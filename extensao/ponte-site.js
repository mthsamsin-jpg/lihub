// Roda no usolicitahub.com.br: avisa a página que a extensão está instalada e repassa ao
// serviço da extensão a chave da sessão quando a pessoa conecta um item do Compras.gov.br.
// Só aceita mensagens da PRÓPRIA página (mesma janela e mesma origem).
// Também é injetado pelo serviço logo depois da instalação, nas abas já abertas (sem F5).
(function () {
  if (window.__licitahubRoboPonte === chrome.runtime.id) return; // já está nesta aba
  window.__licitahubRoboPonte = chrome.runtime.id;
  const versao = chrome.runtime.getManifest().version;
  const anunciar = () => {
    document.documentElement.dataset.licitahubRobo = versao;
    window.dispatchEvent(new CustomEvent('licitahub-robo:pronto', { detail: { versao } }));
  };
  if (document.documentElement) anunciar(); else document.addEventListener('DOMContentLoaded', anunciar);
  window.addEventListener('message', async (ev) => {
    if (ev.source !== window || ev.origin !== location.origin) return;
    if (!chrome.runtime?.id) return; // extensão recarregada: este script ficou órfão, quem responde é o novo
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
