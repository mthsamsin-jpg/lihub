// Roda nas páginas do Compras.gov.br (cnetmobile). Se esta aba é a sala que o robô está
// acompanhando, lê a tela a cada 3 s e entrega a leitura ao serviço da extensão.
// Só LÊ: nenhum clique, nenhum campo preenchido.
(function () {
  const INTERVALO_MS = 3000;
  const compraDaUrl = () => new URLSearchParams(location.search).get('compra');

  async function ciclo() {
    let alvo;
    try { alvo = await chrome.runtime.sendMessage({ tipo: 'qual-sala' }); } catch { return; }
    if (!alvo?.idCompra) return; // nenhuma sessão ativa: não faz nada
    const naSala = /\/fornecedor\/disputa/.test(location.pathname) && compraDaUrl() === alvo.idCompra;
    let aviso = null;
    if (/acesso-nao-autorizado/.test(location.pathname)) aviso = 'A sessão do gov.br expirou ou não está aberta: entre no Compras.gov.br neste Chrome.';
    else if (/situacao-compra-nao-permite/.test(location.pathname)) aviso = (document.body.innerText.match(/A sessão pública ainda não foi aberta|Não houve registro de proposta/i)?.[0] || 'O portal ainda não liberou a sala.');
    else if (!naSala) return; // outra página do portal: deixa a pessoa usar em paz
    const leitura = aviso ? LeitorComprasnet.montarLeitura([], null, aviso) : LeitorComprasnet.montarLeitura(LeitorComprasnet.lerLinhas(document), alvo.lote);
    chrome.runtime.sendMessage({ tipo: 'leitura', leitura }).catch(() => {});
  }

  setInterval(ciclo, INTERVALO_MS);
  ciclo();
}());
