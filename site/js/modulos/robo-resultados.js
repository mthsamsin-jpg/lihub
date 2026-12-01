/* =============================================================================
   Uso LicitaHub · Robô Turbo 2.0 · Resultados (Parte 3)
   Janela com o que ganhou e perdeu, valor ganho, margem, preços em risco,
   exportação CSV e o histórico de ações. Só exibe: a conta está em
   js/dominio/apuracao.js e o histórico em js/dominio/historico.js.
   Fontes: itens do robô (robo-ao-vivo) + fechamentos (robo_historico no modo real;
   na sala simulada, os fechamentos guardados neste navegador).
   TODO(integração): marca do item não existe em robo_itens (aparece "—").
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  const { esc, icone } = LH;
  const D = () => LH.dominio;
  const moeda = (c) => D().util.formatarMoedaBRL(c);
  const pct = (v) => D().util.formatarPercentual(v);
  const dataHora = (iso) => { try { return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }); } catch { return iso; } };

  /** Monta os ItemLicitacao (centavos) com o resultado aplicado. */
  async function montarItens() {
    const vivo = LH.roboAoVivo;
    const { adaptadores, apuracao, util } = D();
    await vivo.carregar();
    const real = await (LH.repo.roboFechamentos?.() ?? []);
    const sim = vivo.modo() === 'simulada' ? vivo.fechamentosSimulados() : [];
    const fechamentos = [...real, ...sim];
    const porItem = apuracao.fechamentoPorItem(fechamentos);
    const lista = vivo.lista();
    const ids = new Set(lista.map((i) => String(i.id)));
    const itens = lista.map((i) => {
      const base = { ...adaptadores.itemDoRobo(i), lanceAtualCentavos: util.paraCentavos(i.nossoLance) };
      const f = porItem.get(String(i.id));
      return apuracao.resultadoDoItem(base, f ? { vencemos: f.vencemos, precoFechamentoCentavos: util.paraCentavos(f.precoFechamento) } : null);
    });
    // Fechamento cujo item foi apagado: entra no resumo, sem custo (não inventa).
    fechamentos.filter((f) => !f.roboItemId || !ids.has(String(f.roboItemId))).forEach((f, k) => {
      itens.push(apuracao.resultadoDoItem({
        id: `fech-${k}`, licitacaoId: '', numero: '', descricao: `${f.descricao || 'Item removido'} (item apagado)`, quantidade: 1, marca: null,
        referenciaCentavos: util.paraCentavos(f.teto), minimoCentavos: null, precoFinalCentavos: null, custoCentavos: null, resultado: 'sem_lance',
      }, { vencemos: f.vencemos, precoFechamentoCentavos: util.paraCentavos(f.precoFechamento) }));
    });
    return itens;
  }

  const SELO = { ganho: 'robo-res--ganho', perdido: 'robo-res--perdido', em_disputa: 'robo-res--disputa', sem_lance: 'robo-res--sem' };
  const ICONE = { ganho: 'check', perdido: 'fechar', em_disputa: 'relogio', sem_lance: 'info' };

  function resumoHtml(r) {
    const card = (rot, val, nota = '') => `<div class="robo-res__kpi"><span>${rot}</span><strong>${val}</strong>${nota ? `<small>${nota}</small>` : ''}</div>`;
    return `<div class="robo-res__kpis">
      ${card('Ganhos', r.ganhos, `${r.perdidos} perdido(s) · ${r.emDisputa} em disputa`)}
      ${card('Valor ganho', moeda(r.valorGanhoCentavos), 'preço final x quantidade')}
      ${card('Margem média', pct(r.margemMediaPct), r.ganhosSemCusto ? `${r.ganhosSemCusto} ganho(s) sem custo ficaram fora` : 'ponderada pelo valor')}
      ${card('Preço em risco', r.emRisco, 'abaixo do custo, do mínimo ou margem < 5%')}
    </div>`;
  }

  function tabelaHtml(itens) {
    const { apuracao } = D();
    if (!itens.length) return LH.vazio('alvo', 'Nada neste filtro', 'Os itens aparecem aqui conforme as disputas avançam.');
    return `<div class="tabela-rolagem"><table class="tabela robo-res__tabela">
      <thead><tr><th>Item</th><th>Resultado</th><th>Qtd.</th><th>Marca</th><th>Referência</th><th>Mínimo</th><th>Preço final / lance</th><th>Custo</th><th>Margem</th><th>Valor total</th></tr></thead>
      <tbody>${itens.map((i) => {
        const m = apuracao.margemItem(i);
        const r = i.resultado === 'perdido' ? { emRisco: false } : apuracao.riscoPreco(i);
        const preco = apuracao.precoDoItem(i);
        return `<tr${r.emRisco ? ' class="robo-res__risco"' : ''}>
          <td>${esc(i.descricao)}${r.emRisco ? `<br><span class="robo-nivel robo-nivel--critico">${icone('alerta')} Preço em risco: ${esc(apuracao.textoRisco(r.motivos))}</span>` : ''}</td>
          <td><span class="robo-res ${SELO[i.resultado]}">${icone(ICONE[i.resultado])} ${apuracao.ROTULO_RESULTADO[i.resultado]}</span></td>
          <td>${esc(i.quantidade)}</td><td>${i.marca ? esc(i.marca) : '<span class="fraco" title="TODO(integração): marca ainda não vem do cadastro do robô">—</span>'}</td>
          <td>${moeda(i.referenciaCentavos)}</td><td>${moeda(i.minimoCentavos)}</td>
          <td>${moeda(preco)}${i.precoFinalCentavos == null && preco != null ? ' <small class="fraco">(lance atual)</small>' : ''}${i.resultado === 'perdido' ? ' <small class="fraco">(vencedor)</small>' : ''}</td>
          <td>${moeda(i.custoCentavos)}</td><td>${i.resultado === 'perdido' ? '—' : pct(m.margemPct)}</td><td>${i.resultado === 'perdido' ? '—' : moeda(apuracao.valorTotal(i))}</td>
        </tr>`;
      }).join('')}</tbody></table></div>`;
  }

  function historicoHtml(registros) {
    const H = D().historico;
    if (!registros.length) return LH.vazio('relogio', 'Nenhuma ação registrada ainda', 'Iniciar, pausar, mudar o piso, ler mensagens e silenciar o som ficam registrados aqui.');
    return `<div class="tabela-rolagem"><table class="tabela robo-res__tabela">
      <thead><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>Item</th><th>Antes</th><th>Depois</th></tr></thead>
      <tbody>${registros.slice(0, 300).map((r) => {
        const it = LH.roboAoVivo.item(r.licitacaoId);
        return `<tr><td>${esc(dataHora(r.dataHora))}</td><td>${r.origem === 'sistema' ? 'Sistema' : 'Você'}</td><td>${esc(H.ACOES[r.acao] || r.acao)}</td>
          <td>${esc(it?.descricao || r.licitacaoId || '—')}</td><td>${esc(H.resumoValor(r.antes))}</td><td>${esc(H.resumoValor(r.depois))}</td></tr>`;
      }).join('')}</tbody></table></div>
      <p class="fraco" style="font-size:.78rem">${icone('info')} ${LH.repo.modo === 'real' ? 'Histórico da sua organização, guardado no servidor.' : 'Modo demonstração: o histórico fica só neste navegador.'}</p>`;
  }

  function baixar(nome, conteudo) {
    const url = URL.createObjectURL(new Blob([conteudo], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: nome });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const hoje = () => new Date().toISOString().slice(0, 10);

  LH.roboResultados = {
    abrir() {
      LH.modal({
        titulo: 'Resultados do Robô Turbo 2.0',
        html: `<div class="robo-res__janela" data-res>
          <div class="robo-abas" role="tablist" aria-label="Resultados do robô">
            <button type="button" role="tab" class="robo-aba ativo" id="res-aba-resultados" aria-controls="res-painel" aria-selected="true" tabindex="0" data-res-aba="resultados">${icone('grafico')} Ganhos e margem</button>
            <button type="button" role="tab" class="robo-aba" id="res-aba-historico" aria-controls="res-painel" aria-selected="false" tabindex="-1" data-res-aba="historico">${icone('relogio')} Histórico de ações</button>
          </div>
          <div data-res-corpo id="res-painel" role="tabpanel" aria-labelledby="res-aba-resultados" tabindex="0">${LH.carregando('Apurando resultados...')}</div>
        </div>`,
        acoes: [{ rotulo: 'Fechar' }],
      });
      const raiz = document.querySelector('[data-res]');
      raiz.closest('.modal')?.classList.add('modal--largo');
      const corpo = raiz.querySelector('[data-res-corpo]');
      let aba = 'resultados';
      let filtro = '';
      let itens = null;
      let acoesBanco = null;
      if (LH.repo.modo === 'real' && LH.repo.roboAcoes) {
        LH.repo.roboAcoes().then((l) => { acoesBanco = l; if (aba === 'historico') desenhar(); }).catch(() => {});
      }

      const desenhar = () => {
        const { apuracao } = D();
        if (aba === 'historico') {
          // Modo real: o histórico da organização vem do banco (robo_acoes); sem tabela, o local.
          const regs = acoesBanco || D().historico.listar();
          corpo.innerHTML = `<div class="robo-res__barra"><span class="fraco">${regs.length} registro(s)</span>
            <button type="button" class="btn btn--pequeno" data-res-csv="historico" ${regs.length ? '' : 'disabled'}>${icone('baixar')} Exportar CSV</button></div>${historicoHtml(regs)}`;
          return;
        }
        if (!itens) return;
        const visiveis = itens.filter((i) => !filtro
          || (filtro === 'risco' ? i.resultado !== 'perdido' && apuracao.riscoPreco(i).emRisco : i.resultado === filtro));
        corpo.innerHTML = `${resumoHtml(apuracao.resumoGanhos(itens))}
          <div class="robo-res__barra">
            <div class="robo-triagem-filtro" role="group" aria-label="Filtrar resultados">
              ${[['', 'Todos'], ['ganho', 'Ganhos'], ['perdido', 'Perdidos'], ['risco', 'Em risco']].map(([v, r]) => `<button type="button" class="chip-portal${filtro === v ? ' ativo' : ''}" aria-pressed="${filtro === v}" data-res-filtro="${v}">${r}</button>`).join('')}
            </div>
            <button type="button" class="btn btn--pequeno" data-res-csv="itens" ${visiveis.length ? '' : 'disabled'}>${icone('baixar')} Exportar CSV</button>
          </div>
          ${tabelaHtml(visiveis)}
          <p class="fraco" style="font-size:.78rem">${icone('info')} O resultado vem do fechamento da disputa gravado pelo robô${LH.roboAoVivo.modo() === 'simulada' ? ' (na sala simulada, guardado só neste navegador)' : ''}. Sem fechamento, o item aparece como "em disputa" (com o lance atual) ou "sem lance".</p>`;
        corpo._visiveis = visiveis;
      };

      const trocarAba = (a) => {
        aba = a.dataset.resAba;
        raiz.querySelectorAll('[data-res-aba]').forEach((x) => {
          const on = x === a;
          x.classList.toggle('ativo', on);
          x.setAttribute('aria-selected', String(on));
          x.tabIndex = on ? 0 : -1;
        });
        corpo.setAttribute('aria-labelledby', a.id);
        desenhar();
      };
      // Setas esquerda/direita trocam de aba (padrão de abas acessíveis).
      raiz.querySelector('[role="tablist"]').addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const abas = [...raiz.querySelectorAll('[data-res-aba]')];
        const i = abas.findIndex((x) => x.dataset.resAba === aba);
        const prox = abas[(i + (e.key === 'ArrowRight' ? 1 : abas.length - 1)) % abas.length];
        prox.focus();
        trocarAba(prox);
        e.preventDefault();
      });
      raiz.addEventListener('click', (e) => {
        const a = e.target.closest('[data-res-aba]');
        if (a) { trocarAba(a); return; }
        const f = e.target.closest('[data-res-filtro]');
        if (f) { filtro = f.dataset.resFiltro; desenhar(); return; }
        const c = e.target.closest('[data-res-csv]');
        if (c) {
          if (c.dataset.resCsv === 'historico') baixar(`historico-robo-${hoje()}.csv`, D().historico.exportarCsv(acoesBanco || D().historico.listar()));
          else baixar(`resultados-robo-${hoje()}.csv`, D().apuracao.exportarCsv(corpo._visiveis || []));
        }
      });

      montarItens()
        .then((l) => { itens = l; desenhar(); })
        .catch((e) => { if (aba === 'resultados') corpo.innerHTML = LH.erroHtml(e); });
    },
  };
}());
