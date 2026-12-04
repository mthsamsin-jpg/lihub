// Teste VISUAL (04/12/2026): as janelas "Enviar ao portal", "Enviar para o Robô" e "Conectar ao
// pregão real" em tela estreita (360 a 400 px) não podem passar da largura da tela, e os botões
// do pé precisam ficar visíveis e clicáveis. Usa o Chromium do Playwright com os CSS reais do
// site e a mesma estrutura de janela de LH.modal (site/js/nucleo.js). Sem Chromium: pula.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// O CSS vai DENTRO da página (o Chrome não carrega file:// numa página about:blank).
const css = `<style>${['base.css', 'layout.css', 'componentes.css', 'modulos.css', 'suporte.css']
  .map((f) => readFileSync(resolve('site/css', f), 'utf8').replace(/@import[^;]+;/g, '')).join(' ')}</style>`;
const LINK = 'https://bllcompras.com/Process/ProcessView?param1=%5Bgkz%5Dv6tHWiARc4_OvJ1d26bjNb9vLn7%2FgS_FvpuRbN2Q8n76Yl_%2FJUzDMKAM0d_SXfnEHxWrnm8AlmPzHXXWQ_aXScpibliQ1XaqRe8IRBLQA7g%3D';
const DESC = 'SACO INFECTANTE LARANJA 100 L PARA RESIDUOS QUIMICOS CONFORME NBR 9191 COM SIMBOLOGIA DE SUBSTANCIA INFECTANTE';

const janela = (titulo, corpo, botoes) => `<div class="modal-fundo"><div class="modal card--vidro" role="dialog">
  <h2>${titulo}</h2><div class="modal__corpo">${corpo}</div>
  <div class="modal__acoes">${botoes.map((b, i) => `<button type="button" class="btn ${i ? 'btn--primario' : 'btn--fantasma'}">${b}</button>`).join('')}</div></div></div>`;

const linhasConferencia = ['valor', 'marca', 'modelo', 'descricao'].map((c) => `<tr><td>1</td><td>${c}</td><td>${c === 'descricao' ? DESC : c === 'valor' ? '1,20' : 'SACO INFECTANTE 100 L DESCARPACK'}</td><td>${c === 'descricao' ? DESC : '1,20'}</td><td><span class="selo selo--sucesso">igual</span> <small>Na BLL vale a descrição do edital (o robô não envia descrição)</small></td></tr>`).join('');

const JANELAS = {
  'Enviar ao portal': janela('Enviar ao portal', `<div data-envio>
    <fieldset class="campo envio-modo"><legend class="campo__rotulo">Modo</legend>
      <label class="campo--check"><input type="radio" checked> <span><b>Real</b></span></label>
      <label class="campo"><span class="campo__rotulo">Link do processo na BLL (página do processo ou da proposta)</span><input type="url" value="${LINK}"></label>
      <p class="fraco">O nº de cada item desta proposta deve ser o <b>nº do lote</b> na BLL. Lotes que não estão aqui ficam fora.</p>
      <fieldset class="campo"><legend class="campo__rotulo">Declaração de enquadramento (vale para a proposta toda)</legend>
        <label class="campo--check"><input type="radio" checked> <span>A empresa é <b>ME, EPP ou equiparada</b> e quer o tratamento da LC 123/2006</span></label></fieldset>
      <p class="nota nota--alerta"><span>Ao enviar, a proposta é <b>salva na BLL</b> e a empresa <b>declara cumprir os requisitos de habilitação</b> e a conformidade com o edital.</span></p>
      <label class="campo"><span class="campo__rotulo">Para confirmar, digite o número da proposta (PROP-2026-002)</span><input></label>
    </fieldset>
    <p class="nota">Conferência ok: a BLL gravou exatamente o que foi enviado.</p>
    <div class="tabela-rolagem envio-conferencia"><table class="tabela"><thead><tr><th>Item</th><th>Campo</th><th>Enviado</th><th>No portal</th><th>Conferência</th></tr></thead><tbody>${linhasConferencia}</tbody></table></div>
  </div>`, ['Fechar', 'Enviar à BLL (real)']),
  'Enviar para o Robô': janela('Enviar para o Robô Turbo 2.0', `<p>Portal <b>BLL Compras</b> · pregão 15194/2026 · disputa 16/12/2026 09:00 · link ${LINK}</p>
    <label class="campo"><span class="campo__rotulo">Margem mínima sobre o custo (%)</span><input type="number" value="10"></label>
    <div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Item</th><th>Lote</th><th>Descrição</th><th>Partida</th><th>Piso sugerido</th><th>Conta do piso</th></tr></thead>
    <tbody><tr><td>1</td><td>2</td><td>${DESC}</td><td>1,20</td><td>0,99</td><td>custo 0,90 + 10% = 0,99</td></tr></tbody></table></div>
    <label class="campo--check"><input type="checkbox"> <span>Confirmo o piso de cada item (o menor valor que aceito)</span></label>`, ['Cancelar', 'Enviar para o Robô']),
  'Conectar ao pregão real': janela('Conectar ao pregão real', `<form class="form" onsubmit="return false">
    <div class="cofre__form-topo"><b>${DESC}</b></div>
    <label class="campo"><span class="campo__rotulo">Empresa (Cadastro de Fornecedor)</span><select><option>SARAY LIMA GIVIGI · 60.320.593/0001-03</option></select></label>
    <div class="form__linha"><label class="campo"><span class="campo__rotulo">Nº do pregão / processo no portal</span><input value="15194/2026"></label>
      <label class="campo"><span class="campo__rotulo">Lote / item</span><input value="2"></label></div>
  </form>`, ['Cancelar', 'Conectar (só monitorar)']),
};

let chromium = null;
try { ({ chromium } = await import('playwright')); } catch { /* sem Playwright */ }

test('Janelas em tela estreita (360–400 px): sem corte, sem rolagem horizontal, botões visíveis', { timeout: 120_000 }, async (t) => {
  let navegador;
  // Chromium do Playwright; sem ele, o Chrome instalado no computador.
  for (const opcoes of [{}, { channel: 'chrome' }]) {
    try { navegador = await chromium.launch({ headless: true, ...opcoes }); break; } catch { /* tenta o próximo */ }
  }
  if (!navegador) { t.skip('Nenhum Chromium/Chrome disponível para o teste visual.'); return; }
  try {
    for (const largura of [360, 375, 400]) {
      const pagina = await navegador.newPage({ viewport: { width: largura, height: 720 } });
      for (const [nome, html] of Object.entries(JANELAS)) {
        await pagina.setContent(`<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width, initial-scale=1">${css}</head><body>${html}</body></html>`, { waitUntil: 'load' });
        assert.equal(await pagina.evaluate(() => getComputedStyle(document.querySelector('.modal-fundo')).position), 'fixed', 'CSS do site carregado');
        const m = await pagina.evaluate(() => {
          const modal = document.querySelector('.modal').getBoundingClientRect();
          const corpo = document.querySelector('.modal__corpo');
          const botoes = [...document.querySelectorAll('.modal__acoes .btn')].map((b) => {
            const r = b.getBoundingClientRect();
            const alvo = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return { dentro: r.left >= 0 && r.right <= innerWidth + 0.5 && r.top >= 0 && r.bottom <= innerHeight + 0.5, clicavel: alvo === b || b.contains(alvo) };
          });
          return {
            paginaLarga: document.documentElement.scrollWidth > innerWidth,
            modalDireita: modal.right, modalEsquerda: modal.left, largura: innerWidth,
            corpoTransborda: corpo.scrollWidth > corpo.clientWidth + 1,
            botoes,
          };
        });
        const rotulo = `${nome} @ ${largura}px`;
        assert.equal(m.paginaLarga, false, `${rotulo}: a página rola na horizontal`);
        assert.ok(m.modalEsquerda >= 0 && m.modalDireita <= m.largura + 0.5, `${rotulo}: a janela passa da tela (${m.modalEsquerda}..${m.modalDireita})`);
        assert.equal(m.corpoTransborda, false, `${rotulo}: o conteúdo da janela é cortado à direita`);
        m.botoes.forEach((b, i) => {
          assert.ok(b.dentro, `${rotulo}: botão ${i + 1} fora da tela`);
          assert.ok(b.clicavel, `${rotulo}: botão ${i + 1} coberto por outro elemento`);
        });
      }
      await pagina.close();
    }
  } finally { await navegador.close(); }
});
