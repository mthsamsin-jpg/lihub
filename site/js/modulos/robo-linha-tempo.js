/* =============================================================================
   Uso LicitaHub · Robô · Linha do tempo da disputa (Etapa 1)
   Escolha uma sessão real (pregão · item) e veja, em ordem: estados, leituras,
   decisões (inclusive SOMBRA), lances, recusas e alertas, com as métricas.
   Fonte: public.robo_eventos (só leitura, RLS por organização). Conta em
   js/dominio/linha-tempo.js.
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  const { esc } = LH;
  const D = () => LH.dominio.linhaTempo;
  const hora = (iso) => { try { return new Date(iso).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo' }); } catch { return iso; } };
  const data = (iso) => { try { return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }); } catch { return iso; } };
  const reais = (v) => (v == null ? '' : `R$ ${Number(v).toFixed(2).replace('.', ',')}`);
  const modoNome = (m) => (m === 'lances' ? 'lances' : 'SOMBRA');

  function tabela(linhas) {
    if (!linhas.length) return '<p class="fraco">Nenhum evento com esse filtro.</p>';
    return `<div class="tabela-rolagem"><table class="tabela robo-res__tabela robo-linha-tempo">
      <thead><tr><th>Hora</th><th>Estado</th><th>Fase</th><th>Decisão</th><th>Lido</th><th>Calculado</th><th>Motivo / resposta</th><th>ms</th></tr></thead>
      <tbody>${linhas.map((l) => `<tr${D().ehAlerta(l) ? ' class="robo-res__risco"' : ''}>
        <td>${esc(hora(l.ts))}</td>
        <td>${esc(l.estado_antes && l.estado_antes !== l.estado_depois ? `${l.estado_antes} → ${l.estado_depois}` : (l.estado_depois || ''))}</td>
        <td>${esc(l.fase_sala || '')}</td>
        <td>${esc(D().ROTULO_DECISAO[l.decisao] || l.decisao || '')}</td>
        <td>${esc(reais(l.valor_lido))}${l.confianca ? ` <small class="fraco">${esc(l.confianca)}</small>` : ''}</td>
        <td>${esc(reais(l.valor_calculado))}</td>
        <td>${esc([l.motivo, l.categoria_recusa ? `[${l.categoria_recusa}]` : '', l.resposta_portal_bruta, l.regra_aplicada, l.texto_bruto_lido ? `lido: ${l.texto_bruto_lido}` : ''].filter(Boolean).join(' · '))}</td>
        <td>${l.latencia_ms ?? ''}</td></tr>`).join('')}</tbody></table></div>`;
  }

  function metricasHtml(m) {
    const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`);
    const recusas = Object.entries(m.recusas).map(([k, n]) => `${esc(k)}: ${n}`).join(', ') || 'nenhuma';
    return `<p class="robo-linha-tempo__metricas">
      <b>${m.eventos}</b> eventos · leitura válida <b>${pct(m.taxaLeituraValida)}</b> · lances enviados <b>${m.lancesEnviados}</b>
      · decisões SOMBRA <b>${m.decisoesSombra}</b> · latência mediana <b>${m.latenciaMedianaMs ?? '—'}${m.latenciaMedianaMs != null ? ' ms' : ''}</b>
      · tempo em DESCONHECIDO <b>${Math.round(m.msDesconhecido / 1000)} s</b> · recusas/bloqueios: ${recusas}</p>`;
  }

  LH.roboLinhaTempo = {
    async abrir() {
      let sessoes = [];
      try { sessoes = await LH.repo.roboSessoesRecentes(); } catch (e) { LH.aviso(e.message, 'erro', 7000); return; }
      LH.modal({
        titulo: 'Linha do tempo da disputa',
        html: `<div class="form">
          <div class="form__linha">
            <label class="campo"><span class="campo__rotulo">Sessão (pregão · item)</span><select data-lt-sessao>
              ${sessoes.length ? sessoes.map((s) => `<option value="${esc(s.id)}">${esc(data(s.iniciado_em))} · ${esc(s.pregao_ref || '—')}${s.lote_ref ? ` · item ${esc(s.lote_ref)}` : ''} · ${modoNome(s.modo)} · ${esc(s.status)}</option>`).join('') : '<option value="">Nenhuma sessão nos últimos 30 dias</option>'}
            </select></label>
            <label class="campo"><span class="campo__rotulo">Filtrar</span><input data-lt-filtro placeholder="ex.: recusado, DESCONHECIDO, prorrogacao"></label>
          </div>
          <label class="campo--check"><input type="checkbox" data-lt-importante checked><span>Esconder as leituras repetidas (mostra decisões, estados, lances e alertas)</span></label>
          <div data-lt-corpo><p class="fraco">Carregando...</p></div>
        </div>`,
      });
      const janela = document.querySelectorAll('.modal-fundo');
      const raiz = janela[janela.length - 1];
      let linhas = [];
      const desenhar = () => {
        const corpo = raiz.querySelector('[data-lt-corpo]');
        if (linhas == null) { corpo.innerHTML = '<p class="fraco">A telemetria ainda não está ligada neste banco.</p>'; return; }
        const f = D().filtrar(linhas, { texto: raiz.querySelector('[data-lt-filtro]').value, soImportante: raiz.querySelector('[data-lt-importante]').checked });
        corpo.innerHTML = metricasHtml(D().metricas(linhas)) + tabela(f);
      };
      const carregar = async () => {
        const id = raiz.querySelector('[data-lt-sessao]').value;
        if (!id) { raiz.querySelector('[data-lt-corpo]').innerHTML = '<p class="fraco">Conecte o robô a um pregão (SOMBRA serve) para ver a linha do tempo.</p>'; return; }
        try { linhas = await LH.repo.roboTelemetria(id); } catch (e) { raiz.querySelector('[data-lt-corpo]').innerHTML = `<p class="texto-perigo">${esc(e.message)}</p>`; return; }
        if (linhas && !linhas.length) { raiz.querySelector('[data-lt-corpo]').innerHTML = '<p class="fraco">Esta sessão é anterior à telemetria (11/12/2026) ou não gravou eventos.</p>'; return; }
        desenhar();
      };
      raiz.querySelector('[data-lt-sessao]').addEventListener('change', carregar);
      raiz.querySelector('[data-lt-filtro]').addEventListener('input', desenhar);
      raiz.querySelector('[data-lt-importante]').addEventListener('change', desenhar);
      carregar();
    },
  };
})();
