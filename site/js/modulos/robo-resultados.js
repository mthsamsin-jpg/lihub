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

  // --- Proposta realinhada e prazo de envio (Fase 2 · Parte 6) ---------------------------
  /** Ganhos agrupados por licitação (ou pelo próprio item, sem licitação). */
  function gruposGanhos(itens) {
    const grupos = new Map();
    for (const i of itens) {
      const raw = i.resultado === 'ganho' ? LH.roboAoVivo.item(i.id) : null;
      if (!raw) continue; // fechamento de item apagado: sem dados para realinhar
      const chave = raw.licitacaoId != null ? `lic:${raw.licitacaoId}` : `item:${raw.id}`;
      if (!grupos.has(chave)) grupos.set(chave, { chave, licitacaoId: raw.licitacaoId ?? null, itens: [] });
      grupos.get(chave).itens.push({ i, raw });
    }
    for (const g of grupos.values()) {
      g.lote = g.itens.find((x) => x.raw.loteRef)?.raw.loteRef || null;
      g.prazoId = String(g.itens[0].raw.id); // prazo de envio vale para a disputa (1º item ganho do grupo)
      g.nome = g.itens.length === 1 ? g.itens[0].raw.descricao : `${g.itens.length} itens ganhos${g.licitacaoId ? ` · licitação ${g.licitacaoId}` : ''}`;
    }
    return [...grupos.values()];
  }

  /** Monta a realinhada do grupo e abre o Gerador de proposta já preenchido. */
  async function gerarRealinhada(g) {
    const { realinhada: R, util } = D();
    let itensProposta = [];
    if (g.licitacaoId != null) {
      const lista = await LH.repo.propostas();
      const base = lista.find((p) => Number(p.licitacaoId) === Number(g.licitacaoId) && p.status !== 'Recusada');
      const completa = base && (await LH.repo.proposta(base.id));
      itensProposta = (completa?.itens || []).map((x) => ({
        numero: x.numero, descricao: x.descricao, unidade: x.unidade, quantidade: Number(x.quantidade) || 0,
        unitarioCentavos: util.paraCentavos(x.unitario) || 0, marca: x.marca || '',
      }));
    }
    const custos = {};
    const minimos = {};
    const ganhos = g.itens.map(({ i, raw }) => {
      const numero = raw.itemNumero ?? i.numero ?? 1;
      if (i.custoCentavos != null) custos[numero] = i.custoCentavos;
      if (i.minimoCentavos != null) minimos[numero] = i.minimoCentavos;
      return { numero, precoFinalCentavos: i.precoFinalCentavos, descricao: raw.descricao, quantidade: raw.quantidade || 1 };
    });
    let r;
    let modo = g.lote ? 'lote' : 'item';
    if (modo === 'lote' && itensProposta.length) {
      // Lance final do lote = preço final x quantidade do item do robô.
      const totalFinal = g.itens.reduce((s, { i, raw }) => s + (i.precoFinalCentavos || 0) * (raw.quantidade || 1), 0);
      r = R.realinharPorLote(itensProposta, totalFinal);
    } else {
      r = R.realinharPorItem(itensProposta, ganhos);
      modo = 'item';
    }
    const avisos = R.conferirRealinhada(r, modo === 'item' ? { custos, minimos } : {});
    if (g.lote && !itensProposta.length) avisos.unshift({ tipo: 'sem_proposta', texto: 'Disputa por lote sem proposta salva: a realinhada usa o item do robô com o lance final. Inclua os itens do lote.' });
    if (!r.itens.length) { LH.aviso(avisos[0]?.texto || 'Nada para realinhar.', 'alerta'); return; }
    LH.propostaPendente = {
      licitacaoId: g.licitacaoId,
      itens: r.itens.map((x) => ({ numero: x.numero, descricao: x.descricao, unidade: x.unidade, quantidade: x.quantidade, marca: x.marca, unitario: util.deCentavos(x.unitarioCentavos) })),
      realinhada: { modo, avisos, observacao: `Proposta realinhada conforme o resultado da disputa${g.lote ? ` (lote ${g.lote})` : ''}.` },
    };
    document.querySelector('.modal-fundo:last-of-type')?.remove();
    LH.ir(g.licitacaoId != null ? `proposta/criar?licitacao=${g.licitacaoId}` : 'proposta/criar');
  }

  const paraCampoData = (iso) => {
    const d = new Date(iso);
    const z = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
  };
  function prazoHtml(g) {
    const pz = LH.roboTriagem?.prazos.obter(g.prazoId);
    const R = D().realinhada;
    const id = esc(g.prazoId);
    if (pz?.confirmado) {
      const c = R.contagemRegressiva(pz.confirmado);
      return `<div class="robo-prazo robo-prazo--${c.nivel}">${icone('relogio')} <span>Envio até <b>${esc(dataHora(pz.confirmado))}</b> · <b data-prazo-envio="${esc(pz.confirmado)}">${esc(c.texto)}</b></span>
        <button type="button" class="link-botao" data-prazo-remover="${id}">Alterar</button></div>`;
    }
    const sugestao = pz?.sugerido ? `<p class="robo-prazo__sugestao">${icone('chat')} O pregoeiro escreveu: “${esc(pz.textoSugestao)}” → <b>${esc(dataHora(pz.sugerido))}</b>
      <button type="button" class="btn btn--pequeno" data-prazo-confirmar="${id}" data-iso="${esc(pz.sugerido)}">Usar este prazo</button></p>` : '';
    return `${sugestao}<div class="robo-prazo robo-prazo--vazio"><label>${icone('relogio')} Prazo de envio
      <input type="datetime-local" data-prazo-campo="${id}" ${pz?.sugerido ? `value="${esc(paraCampoData(pz.sugerido))}"` : ''}></label>
      <button type="button" class="btn btn--pequeno" data-prazo-salvar="${id}">Salvar prazo</button></div>`;
  }
  function realinhadaHtml(itens) {
    const grupos = gruposGanhos(itens);
    if (!grupos.length) return '';
    return `<section class="robo-real" aria-label="Proposta realinhada e prazo de envio">
      <h3>${icone('arquivo')} Proposta realinhada e prazo de envio</h3>
      ${grupos.map((g, k) => `<div class="robo-real__grupo">
        <div class="robo-real__topo"><b>${esc(g.nome)}</b><span class="fraco">${g.lote ? `Lote ${esc(g.lote)} · redução proporcional` : 'Por item · lance final'}</span>
          <button type="button" class="btn btn--pequeno btn--primario" data-realinhar="${k}">${icone('arquivo')} Gerar proposta realinhada</button></div>
        ${prazoHtml(g)}
      </div>`).join('')}
      <p class="fraco" style="font-size:.76rem">${icone('info')} O prazo fica salvo neste navegador. Faltando 30 min, o robô avisa com o alerta sonoro.</p>
    </section>`;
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
            <button type="button" role="tab" class="robo-aba" id="res-aba-auditoria" aria-controls="res-painel" aria-selected="false" tabindex="-1" data-res-aba="auditoria">${icone('escudo')} Auditoria do robô</button>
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
        if (aba === 'auditoria') { desenharAuditoria(); return; }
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
          ${D().realinhada ? realinhadaHtml(itens) : ''}
          <div class="robo-res__barra">
            <div class="robo-triagem-filtro" role="group" aria-label="Filtrar resultados">
              ${[['', 'Todos'], ['ganho', 'Ganhos'], ['perdido', 'Perdidos'], ['risco', 'Em risco']].map(([v, r]) => `<button type="button" class="chip-portal${filtro === v ? ' ativo' : ''}" aria-pressed="${filtro === v}" data-res-filtro="${v}">${r}</button>`).join('')}
            </div>
            <button type="button" class="btn btn--pequeno" data-res-csv="itens" ${visiveis.length ? '' : 'disabled'}>${icone('baixar')} Exportar CSV</button>
          </div>
          ${tabelaHtml(visiveis)}
          <p class="fraco" style="font-size:.78rem">${icone('info')} O resultado vem do fechamento da disputa gravado pelo robô${LH.roboAoVivo.modo() === 'simulada' ? ' (na sala simulada, guardado só neste navegador)' : ''}. Sem fechamento, o item aparece como "em disputa" (com o lance atual) ou "sem lance".</p>`;
        corpo._visiveis = visiveis;
        corpo._grupos = D().realinhada ? gruposGanhos(itens) : [];
      };

      // --- Auditoria (Parte 10): cada decisão, lance, fase e mensagem do item ---
      let auditItem = LH.roboAoVivo.lista()[0]?.id || '';
      let auditLinhas = [];
      const desenharAuditoria = async () => {
        const SR = D().segurancaRobo;
        const itensRobo = LH.roboAoVivo.lista();
        if (!SR || !itensRobo.length) { corpo.innerHTML = LH.vazio('escudo', 'Nada para auditar', 'Os itens do robô aparecem aqui com cada decisão tomada.'); return; }
        corpo.innerHTML = LH.carregando('Lendo a auditoria...');
        const local = LH.roboAoVivo.auditoria(auditItem);
        let real = [];
        if (LH.repo.modo === 'real') { try { real = (await LH.repo.roboEventos(auditItem)).map(SR.deEventoReal); } catch (e) { LH.aviso(e.message, 'alerta'); } }
        auditLinhas = [...real, ...local].sort((a, b) => String(b.dataHora).localeCompare(String(a.dataHora)));
        const dec = (v) => (v == null ? '—' : LH.fmt.moeda(v));
        const linhas = auditLinhas.slice(0, 500).map((l) => `<tr${l.tipo === 'emergencia' ? ' class="robo-res__risco"' : ''}><td>${esc(dataHora(l.dataHora))}</td><td>${esc(SR.ROTULO[l.tipo] || l.tipo)}${l.autor ? ` <small class="fraco">${esc(l.autor)}</small>` : ''}</td><td>${dec(l.valor)}</td><td>${dec(l.piso)}</td><td>${esc(SR.textoMotivo(l.motivo) || l.texto || '')}</td></tr>`).join('');
        corpo.innerHTML = `<div class="robo-res__barra">
            <label class="campo" style="grid-auto-flow:column;align-items:center;gap:8px"><span class="campo__rotulo">Item</span>
              <select data-audit-item>${itensRobo.map((x) => `<option value="${esc(x.id)}"${x.id === auditItem ? ' selected' : ''}>${esc(x.descricao.slice(0, 60))}</option>`).join('')}</select></label>
            <button type="button" class="btn btn--pequeno" data-res-csv="auditoria" ${auditLinhas.length ? '' : 'disabled'}>${icone('baixar')} Exportar CSV</button></div>
          ${auditLinhas.length ? `<div class="tabela-rolagem"><table class="tabela robo-res__tabela"><thead><tr><th>Quando</th><th>Tipo</th><th>Valor</th><th>Piso vigente</th><th>Motivo / texto</th></tr></thead><tbody>${linhas}</tbody></table></div>`
            : LH.vazio('escudo', 'Sem registros para este item', 'Inicie o robô (na Sala Simulada ou no modo real) para registrar as decisões.')}
          <p class="fraco" style="font-size:.76rem">${icone('info')} ${LH.repo.modo === 'real' ? 'Modo real: eventos gravados pelo servidor + registros desta tela.' : 'Sala simulada: registros guardados neste navegador.'}</p>`;
      };
      corpo.addEventListener('change', (e) => { const s = e.target.closest('[data-audit-item]'); if (s) { auditItem = s.value; desenharAuditoria(); } });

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
        const rl = e.target.closest('[data-realinhar]');
        if (rl) {
          const g = corpo._grupos?.[Number(rl.dataset.realinhar)];
          if (!g) return;
          rl.disabled = true;
          gerarRealinhada(g).catch((erro) => LH.aviso(erro.message, 'perigo')).finally(() => { rl.disabled = false; });
          return;
        }
        const pc = e.target.closest('[data-prazo-confirmar]');
        if (pc) { LH.roboTriagem.prazos.confirmar(pc.dataset.prazoConfirmar, pc.dataset.iso, 'chat'); desenhar(); return; }
        const ps = e.target.closest('[data-prazo-salvar]');
        if (ps) {
          const campo = corpo.querySelector(`[data-prazo-campo="${CSS.escape(ps.dataset.prazoSalvar)}"]`);
          try {
            if (!campo?.value) throw new Error('Informe a data e a hora do prazo de envio.');
            LH.roboTriagem.prazos.confirmar(ps.dataset.prazoSalvar, new Date(campo.value).toISOString(), 'manual');
            LH.aviso('Prazo de envio salvo.', 'sucesso');
            desenhar();
          } catch (erro) { LH.aviso(erro.message, 'alerta'); }
          return;
        }
        const pr = e.target.closest('[data-prazo-remover]');
        if (pr) { LH.roboTriagem.prazos.remover(pr.dataset.prazoRemover); desenhar(); return; }
        const c = e.target.closest('[data-res-csv]');
        if (c) {
          if (c.dataset.resCsv === 'auditoria') { baixar(`auditoria-robo-${hoje()}.csv`, D().segurancaRobo.exportarAuditoriaCsv(auditLinhas)); return; }
          if (c.dataset.resCsv === 'historico') baixar(`historico-robo-${hoje()}.csv`, D().historico.exportarCsv(acoesBanco || D().historico.listar()));
          else baixar(`resultados-robo-${hoje()}.csv`, D().apuracao.exportarCsv(corpo._visiveis || []));
        }
      });

      // Contagem regressiva ao vivo enquanto a janela estiver aberta.
      const relogio = setInterval(() => {
        if (!raiz.isConnected) { clearInterval(relogio); return; }
        raiz.querySelectorAll('[data-prazo-envio]').forEach((el) => { el.textContent = D().realinhada.contagemRegressiva(el.dataset.prazoEnvio).texto; });
      }, 1000);
      montarItens()
        .then((l) => { itens = l; desenhar(); })
        .catch((e) => { if (aba === 'resultados') corpo.innerHTML = LH.erroHtml(e); });
    },
  };
}());
