// Janela da extensão: mostra o que está sendo acompanhado e permite parar.
const caixa = document.getElementById('estado');
const texto = (t, classe) => { const p = document.createElement('p'); p.textContent = t; if (classe) p.className = classe; return p; };

async function mostrar() {
  const e = await chrome.runtime.sendMessage({ tipo: 'estado' });
  caixa.replaceChildren();
  if (!e?.ativo) {
    caixa.append(texto('Nenhum pregão sendo acompanhado.'), texto('No Robô Turbo 2.0, conecte um item do Compras.gov.br e escolha "Acompanhar pelo Chrome".', 'fraco'));
    return;
  }
  caixa.append(texto(`Acompanhando o pregão ${e.pregao}${e.lote ? `, item ${e.lote}` : ''}.`));
  caixa.append(texto(e.ultimaEm ? `Última leitura: ${new Date(e.ultimaEm).toLocaleTimeString('pt-BR')}` : 'Aguardando a primeira leitura da sala...', 'fraco'));
  if (e.aviso) caixa.append(texto(`Aviso: ${e.aviso}`));
  const b = document.createElement('button');
  b.textContent = 'Parar de acompanhar';
  b.onclick = async () => { await chrome.runtime.sendMessage({ tipo: 'parar' }); mostrar(); };
  caixa.append(b);
}
mostrar();
