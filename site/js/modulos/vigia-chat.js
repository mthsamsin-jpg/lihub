/* =============================================================================
   Uso LicitaHub · Vigia do Chat
   Mostra os pregões vigiados, o último aviso, o prazo correndo e a última leitura boa.
   Só leitura: daqui nada é respondido nem enviado ao portal.
   Dados: GET /api/vigia/:org (o servidor responde 404/403 enquanto estiver desligado).
   ============================================================================= */
window.LH = window.LH || {};
LH.vistas = LH.vistas || {};

(function () {
  const { esc, icone } = LH;
  const NIVEL = { URGENTE: ['selo--perigo', 'Urgente'], ATENCAO: ['selo--alerta', 'Atenção'], INFORMATIVO: ['', 'Informativo'] };
  const PORTAL = { comprasnet: 'Compras.gov.br', bll: 'BLL' };
  const CANAL = { conectado: ['selo--sucesso', 'conectado'], desconectado: ['selo--alerta', 'não conectado'], pendente: ['', 'pendente'] };
  const quando = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : 'nenhuma ainda');
  const selo = ([classe, texto]) => `<span class="selo ${classe}">${texto}</span>`;

  /** Contagem regressiva. ms negativo = vencido. */
  function falta(ms) {
    if (ms <= 0) return 'prazo vencido';
    const s = Math.floor(ms / 1000); const z = (n) => String(n).padStart(2, '0');
    const h = Math.floor(s / 3600);
    return h >= 24 ? `faltam ${Math.floor(h / 24)} d ${h % 24} h` : `faltam ${h ? `${h}:` : ''}${z(Math.floor((s % 3600) / 60))}:${z(s % 60)}`;
  }

  LH.vistas['vigia-chat'] = {
    titulo: 'Vigia do Chat',
    render: () => `
      ${LH.cabecalho({ titulo: 'Vigia do Chat', texto: 'Cole o link do pregão. Quando o pregoeiro chamar a sua empresa ou pedir algo, você é avisado na hora.' })}
      <p class="nota nota--alerta" style="margin-bottom:18px">${icone('alerta')} O vigia ajuda, mas não substitui olhar o portal. Ele só lê com o robô do PC ligado e você logado. Nunca responde no chat.</p>
      <div data-vigia>${LH.carregando()}</div>`,

    montar(raiz) {
      const caixa = raiz.querySelector('[data-vigia]');
      if (LH.repo.modo !== 'real') { caixa.innerHTML = LH.vazio('chat', 'Entre na sua conta', 'O Vigia do Chat funciona só com a conta conectada.'); return undefined; }
      const org = LH.nuvem.ctx.organizacao.id;
      const api = (caminho = '', o) => LH.nuvem.api(`/api/vigia/${org}${caminho}`, o);
      const tocados = new Map(); // aviso -> quantas vezes já tocou aqui
      let dados = null; let diferenca = 0; let relogio = null; let vivo = true; let montada = false;
      const agora = () => Date.now() + diferenca; // relógio do servidor: o do PC pode estar atrasado

      const abertos = (id) => dados.avisos.filter((a) => a.vigia_pregao_id === id && !a.visto_em);
      const pior = (id) => abertos(id).sort((a, b) => (b.nivel === 'URGENTE') - (a.nivel === 'URGENTE'))[0];

      function cartao(p) {
        const av = abertos(p.id); const topo = pior(p.id);
        const leitura = p.pendente ? `<span class="selo">leitura pendente</span> ${esc(p.pendente)}`
          : `Última leitura boa: <b>${quando(p.ultima_leitura_boa)}</b>${p.ultima_leitura_boa && !p.leitura_confirmada ? ' <span class="fraco">(o robô leu a sala; esta versão dele não confirma se o chat abriu)</span>' : ''}`;
        return `<article class="card" data-pregao="${p.id}" style="margin-bottom:14px${topo?.nivel === 'URGENTE' ? ';border-color:var(--perigo)' : ''}">
          <div class="card__titulo"><h2>${esc(PORTAL[p.portal])} · ${esc(p.titulo)}</h2>
            ${p.situacao === 'encerrado' ? '<span class="selo">encerrado</span>' : topo ? selo(NIVEL[topo.nivel]) : '<span class="selo selo--sucesso">sem aviso aberto</span>'}</div>
          <p class="fraco" style="margin:4px 0 10px">${esc(dados.empresas.find((e) => e.id === p.empresa_id)?.nome || '')} · ${leitura}</p>
          ${p.ultima_falha && !p.pendente ? `<p class="nota nota--alerta">${icone('alerta')} ${esc(p.ultima_falha)}</p>` : ''}
          ${av.slice(0, 5).map((a) => `<p style="white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0">${selo(NIVEL[a.nivel])} ${esc(a.texto)}</p>`).join('')}
          ${av.length > 5 ? `<p class="fraco">E mais ${av.length - 5} aviso(s).</p>` : ''}
          <p data-prazo="${p.id}" style="font-weight:700"></p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
            ${av.length ? `<button class="btn btn--primario" type="button" data-visto="${p.id}">Estou vendo</button>` : ''}
            <a class="btn" href="${esc(p.link)}" target="_blank" rel="noopener noreferrer">Abrir o portal</a>
            <button class="btn" type="button" data-mensagens="${p.id}">Ver mensagens</button>
            ${p.situacao === 'vigiando' ? `<button class="btn" type="button" data-encerrar="${p.id}">Parar de vigiar</button>` : ''}
          </div></article>`;
      }

      function desenharLista() {
        raiz.querySelector('[data-lista]').innerHTML = dados.pregoes.length ? dados.pregoes.map(cartao).join('') : LH.vazio('chat', 'Nenhum pregão vigiado', 'Cole o link de um pregão para começar.');
        const c = dados.canais;
        raiz.querySelector('[data-canais]').innerHTML = [
          ['Tela com som', 'conectado', ''],
          ['Telegram', c.telegram, 'principal'], ['Telegram do 2º contato', c.telegram_segundo, 'segundo'], ['E-mail', c.email, ''],
        ].map(([nome, estado, papel]) => `<li style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0"><span>${nome}</span><span>${selo(CANAL[estado])}
          ${papel && estado === 'desconectado' ? `<button class="btn btn--pequeno" type="button" data-telegram="${papel}">Conectar</button>` : ''}
          ${papel && estado === 'conectado' ? `<button class="btn btn--pequeno" type="button" data-desligar="${papel}">Desligar</button>` : ''}</span></li>`).join('');
      }

      function desenharTela() {
        const g = dados.config;
        caixa.innerHTML = `<div class="grade grade--lateral"><section><form class="card form" data-novo style="margin-bottom:14px">
            <label class="campo"><span class="campo__rotulo">Link do pregão</span><input name="link" required maxlength="1000" placeholder="https://..." autocomplete="off"></label>
            <div class="form__linha"><label class="campo"><span class="campo__rotulo">Empresa</span><select name="empresa" required>${dados.empresas.map((e) => `<option value="${e.id}">${esc(e.nome)}</option>`).join('')}</select></label>
            <label class="campo"><span class="campo__rotulo">Seu número nesta disputa (se souber)</span><input name="numero" inputmode="numeric" maxlength="4" placeholder="ex.: 12"></label></div>
            <button class="btn btn--primario" type="submit" style="justify-self:start">Vigiar este pregão</button></form><div data-lista></div></section>
          <aside style="display:grid;gap:14px;align-content:start"><section class="card"><h2>Onde avisar</h2><ul data-canais style="list-style:none;padding:0;margin:8px 0 0"></ul></section>
          <form class="card form" data-config><h2>Ajustes</h2>
            <label class="campo"><span class="campo__rotulo">Palavras que também avisam</span><input name="palavras" value="${esc(g.palavras.join(', '))}" placeholder="separe por vírgula"></label>
            <label class="campo"><span class="campo__rotulo">Trechos a ignorar nessas palavras</span><input name="ignorar" value="${esc(g.ignorar.join(', '))}"></label>
            <p class="fraco">Ignorar nunca esconde uma mensagem que cita a sua empresa.</p>
            <label class="campo"><span class="campo__rotulo">E-mail para avisos</span><input name="email_principal" type="email" value="${esc(g.email_principal || '')}"></label>
            <label class="campo"><span class="campo__rotulo">E-mail do 2º contato (após 3 min sem resposta)</span><input name="email_segundo" type="email" value="${esc(g.email_segundo || '')}"></label>
            <button class="btn" type="submit">Salvar ajustes</button></form></aside></div>`;
        montada = true;
      }

      /** Prazo mais próximo entre os avisos abertos e o toque a cada 60 s (até 10), como no Telegram. */
      function passo() {
        if (!dados || !montada) return;
        for (const p of dados.pregoes) {
          const el = raiz.querySelector(`[data-prazo="${p.id}"]`);
          if (!el) continue;
          const prazos = abertos(p.id).map((a) => a.prazo_em).filter(Boolean).sort();
          const duvida = abertos(p.id).some((a) => /confira o prazo no portal/.test(a.texto));
          el.textContent = [prazos[0] ? falta(new Date(prazos[0]) - agora()) : '', duvida ? 'Confira o prazo no portal.' : ''].filter(Boolean).join(' · ');
        }
      }
      function alertar() {
        let novo = null;
        for (const a of dados.avisos) {
          if (a.visto_em || a.nivel !== 'URGENTE' || (a.tentativas === 0 && !a.proximo_em)) continue;
          const vez = Math.min(10, Math.floor(Math.max(0, agora() - new Date(a.criado_em)) / 60_000) + 1);
          if (vez > (tocados.get(a.id) || 0) && !((tocados.get(a.id) || 0) === 0 && agora() - new Date(a.criado_em) > 600_000)) { tocados.set(a.id, vez); novo ||= a; }
        }
        if (!novo) return;
        LH.somAlerta?.tocar();
        LH.notificar('URGENTE: chat do pregão', novo.texto.slice(0, 140));
      }

      async function atualizar() {
        try {
          const ida = Date.now(); const r = await api('', { limiteMs: 15_000 });
          if (!vivo) return;
          diferenca = new Date(r.agora).getTime() - (ida + Date.now()) / 2;
          dados = r;
          if (!montada) desenharTela();
          desenharLista(); passo(); alertar();
        } catch (e) {
          if (!vivo) return;
          if ([403, 404].includes(e.status)) { clearInterval(relogio); caixa.innerHTML = LH.vazio('chat', 'Vigia do Chat desligado', 'Esta função ainda não foi ligada para a sua conta.'); return; }
          if (!montada) LH.erroComTentar(caixa, e, atualizar);
          else raiz.querySelector('[data-lista]').insertAdjacentHTML('afterbegin', raiz.querySelector('[data-sem-servidor]') ? '' : `<p class="nota nota--alerta" data-sem-servidor>${icone('alerta')} Sem resposta do LicitaHub. O que está aqui pode estar velho: olhe o portal.</p>`);
        }
      }
      const agir = async (botao, fn) => {
        if (botao) botao.disabled = true;
        try { await fn(); await atualizar(); } catch (e) { LH.aviso(e.message, 'perigo'); } finally { if (botao?.isConnected) botao.disabled = false; }
      };

      LH.ao(raiz, 'click', '[data-visto]', (e, b) => agir(b, () => api(`/pregoes/${b.dataset.visto}/visto`, { metodo: 'POST', corpo: { avisos: abertos(b.dataset.visto).map((a) => a.id) } })));
      LH.ao(raiz, 'click', '[data-encerrar]', (e, b) => LH.modal({ titulo: 'Parar de vigiar?', html: '<p>Você não recebe mais avisos deste pregão. As mensagens são apagadas depois de 90 dias.</p>', acoes: [{ rotulo: 'Voltar' }, { rotulo: 'Parar de vigiar', classe: 'btn--perigo', acao: (fechar) => { fechar(); agir(b, () => api(`/pregoes/${b.dataset.encerrar}/encerrar`, { metodo: 'POST' })); } }] }));
      LH.ao(raiz, 'click', '[data-mensagens]', (e, b) => agir(b, async () => {
        const { mensagens } = await api(`/pregoes/${b.dataset.mensagens}/mensagens`);
        LH.modal({ titulo: 'Mensagens do chat', html: mensagens.length ? mensagens.map((m) => `<div style="padding:8px 0;border-bottom:1px solid var(--borda)"><p class="fraco">${selo(NIVEL[m.nivel])} ${esc(m.autor || 'Pregoeiro')} · portal: ${esc(m.horario_portal || 'sem horário')} · lida: ${quando(m.lida_em)}</p><p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(m.texto)}</p></div>`).join('') : '<p>Nenhuma mensagem lida ainda.</p>' });
      }));
      LH.ao(raiz, 'click', '[data-telegram]', (e, b) => agir(b, async () => {
        const r = await api('/telegram', { metodo: 'POST', corpo: { papel: b.dataset.telegram } });
        LH.modal({ titulo: 'Conectar o Telegram', html: `<ol style="margin-left:18px"><li>Abra o link no celular que vai receber os avisos.</li><li>Toque em <b>Iniciar</b>.</li></ol><p><a class="btn btn--primario" href="${esc(r.link)}" target="_blank" rel="noopener noreferrer">Abrir o Telegram</a></p><p class="fraco">O link vale ${Number(r.minutos)} minutos e só funciona uma vez.</p>` });
      }));
      LH.ao(raiz, 'click', '[data-desligar]', (e, b) => agir(b, () => api(`/telegram/${b.dataset.desligar}`, { metodo: 'DELETE' })));
      LH.ao(raiz, 'submit', '[data-novo]', (e, f) => { e.preventDefault(); agir(f.querySelector('[type=submit]'), async () => { await api('/pregoes', { metodo: 'POST', corpo: { link: f.link.value, empresa_id: f.empresa.value, numeros: f.numero.value.trim() ? [f.numero.value.trim()] : [] } }); f.link.value = ''; f.numero.value = ''; LH.aviso('Pregão na lista do vigia.', 'sucesso'); }); });
      LH.ao(raiz, 'submit', '[data-config]', (e, f) => { e.preventDefault(); const lista = (t) => [...new Set(t.split(',').map((x) => x.trim()).filter(Boolean))]; agir(f.querySelector('[type=submit]'), async () => { await api('/config', { metodo: 'PUT', corpo: { palavras: lista(f.palavras.value), ignorar: lista(f.ignorar.value), email_principal: f.email_principal.value.trim(), email_segundo: f.email_segundo.value.trim() } }); LH.aviso('Ajustes salvos.', 'sucesso'); }); });

      atualizar();
      relogio = setInterval(atualizar, 5_000);
      const segundo = setInterval(passo, 1_000);
      return () => { vivo = false; clearInterval(relogio); clearInterval(segundo); };
    },
  };
})();
