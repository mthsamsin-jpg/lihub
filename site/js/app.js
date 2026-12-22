// Copyright (c) 2026 Uso LicitaHub (CNPJ 56.582.179/0001-97). Todos os direitos reservados. Software proprietário: cópia e distribuição proibidas.
/* =============================================================================
   Uso LicitaHub · app.js
   Menu lateral (com acordeão), navegação entre os módulos (SPA por #rota),
   menu de celular, busca rápida, notificações, menu do usuário e inicialização
   (modo real com login, ou modo demonstração).
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  const { esc, icone, fmt } = LH;

  // --- Menu: as etapas do trabalho, numeradas na ordem em que acontecem ---------
  // "id" é a rota (#/id) e o nome do módulo em LH.vistas. "etapa" numera o grupo
  // (1 a 6) e os filhos viram 1.1, 1.2... Home, Perfil e Ajuda ficam fora da sequência.
  LH.menu = [
    { id: 'home', rotulo: 'Home', icone: 'home' },
    { etapa: 1, rotulo: 'Prospecção', icone: 'busca', filhos: [
      { id: 'buscar', rotulo: 'Buscar Licitações' },
      { id: 'radar', rotulo: 'Radar de Licitações' },
      { id: 'petronect', rotulo: 'Petronect', tag: 'Beta' },
      { id: 'favoritas', rotulo: 'Licitações favoritas' },
    ] },
    { etapa: 2, id: 'robo', rotulo: 'Robô Turbo 2.0', icone: 'alvo' },
    { etapa: 3, rotulo: 'Análise do edital', icone: 'brilho', filhos: [
      { id: 'ia/leitor', rotulo: 'Leitor de Edital IA' },
      { id: 'ia/dossie', rotulo: 'Dossiê Jurídico IA' },
    ] },
    { etapa: 4, rotulo: 'Acompanhamento', icone: 'kanban', filhos: [
      { id: 'crm', rotulo: 'CRM do Licitante' },
      { id: 'calendario', rotulo: 'Calendário' },
    ] },
    { etapa: 5, rotulo: 'Documentos e habilitação', icone: 'pasta', filhos: [
      { id: 'empresa', rotulo: 'Sua empresa' },
      { id: 'crm/empresa', rotulo: 'Cadastrar Empresa' },
      { id: 'documentos', rotulo: 'Gestor de documentos' },
      { id: 'declaracoes', rotulo: 'Gerador de declarações' },
    ] },
    { etapa: 6, rotulo: 'Preço e proposta', icone: 'arquivo', filhos: [
      { id: 'inteligencia', rotulo: 'Inteligência de Mercado', tag: 'Novo' },
      { id: 'pesquisa-precos', rotulo: 'Pesquisa de Preço' },
      { id: 'ia/cotacao', rotulo: 'Cotação Online IA', tag: 'Beta' },
      { id: 'proposta/criar', rotulo: 'Gerador de proposta' },
      { id: 'proposta/minhas', rotulo: 'Minhas propostas' },
    ] },
    { etapa: 7, rotulo: 'Disputa', icone: 'chat', filhos: [
      { id: 'comprasnet', rotulo: 'Cadastro Comprasnet' },
      { id: 'chat', rotulo: 'Monitoramento de Chat' },
      { id: 'vigia-chat', rotulo: 'Vigia do Chat', tag: 'Novo', oculto: true },
    ] },
    { rotulo: 'Meu Perfil', icone: 'usuario', filhos: [
      { id: 'perfil', rotulo: 'Dados da conta e assinatura' },
    ] },
    { id: 'ajuda', rotulo: 'Ajuda', icone: 'ajuda' },
  ];

  const sidebar = document.getElementById('sidebar');
  const menu = document.getElementById('menu');
  const conteudo = document.getElementById('conteudo');
  const botaoMenu = document.querySelector('.topo__menu');
  const real = () => LH.repo.modo === 'real';

  function montarMenu() {
    const tag = (t) => (t ? `<span class="menu__tag">${esc(t)}</span>` : '');
    // Nome editável pelo modo ADM (data-cms): chave estável por rota ou etapa.
    const chaveMenu = (item) => `menu.${String(item.id || (item.etapa ? `etapa-${item.etapa}` : item.rotulo)).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-')}`;
    const nome = (item) => `<span class="menu__rotulo" data-cms="${chaveMenu(item)}">${esc(item.rotulo)}</span>`;
    menu.innerHTML = `<ul>${LH.menu.map((item, i) => {
      if (!item.filhos) {
        // Etapa com acesso direto (ex.: "2 Robô Turbo 2.0"): número da etapa, sem submenu.
        const marcaDireta = item.etapa ? `<span class="menu__num" aria-hidden="true">${item.etapa}</span>` : icone(item.icone);
        const rotuloDireto = item.etapa ? `<span class="sr-only">Etapa ${item.etapa}: </span>${nome(item)}` : nome(item);
        return `<li class="menu__item${item.etapa ? ' menu__item--etapa' : ''}"><a class="menu__link" href="#/${item.id}" data-rota="${item.id}">
          ${marcaDireta}<span class="menu__texto">${rotuloDireto}</span>${tag(item.tag)}</a></li>`;
      }
      const marca = item.etapa ? `<span class="menu__num" aria-hidden="true">${item.etapa}</span>` : icone(item.icone);
      const rotulo = item.etapa ? `<span class="sr-only">Etapa ${item.etapa}: </span>${nome(item)}` : nome(item);
      return `<li class="menu__item${item.etapa ? ' menu__item--etapa' : ''}">
        <button type="button" class="menu__link" aria-expanded="false" aria-controls="sub-${i}" data-grupo="${i}">
          ${marca}<span class="menu__texto">${rotulo}</span>${icone('setaBaixo', 'menu__seta')}
        </button>
        <div class="menu__sub" id="sub-${i}"><ul>${item.filhos.map((f, j) => `
          <li${f.oculto ? ` hidden data-oculto="${f.id}"` : ''}><a class="menu__link" href="#/${f.id}" data-rota="${f.id}">${item.etapa ? `<span class="menu__subnum">${item.etapa}.${j + 1}</span>` : ''}<span class="menu__texto">${nome(f)}</span>${tag(f.tag)}</a></li>`).join('')}
        </ul></div>
      </li>`;
    }).join('')}</ul>`;
  }

  /** Abre/fecha um grupo do acordeão (abrir um fecha os outros). */
  function alternarGrupo(botao, abrir = botao.getAttribute('aria-expanded') !== 'true') {
    if (abrir) {
      menu.querySelectorAll('[data-grupo][aria-expanded="true"]').forEach((b) => b !== botao && alternarGrupo(b, false));
    }
    botao.setAttribute('aria-expanded', String(abrir));
    document.getElementById(botao.getAttribute('aria-controls')).classList.toggle('aberto', abrir);
  }

  function marcarAtivo(caminho) {
    menu.querySelectorAll('.menu__link.ativo').forEach((a) => { a.classList.remove('ativo'); a.removeAttribute('aria-current'); });
    const link = menu.querySelector(`[data-rota="${CSS.escape(caminho)}"]`);
    if (!link) return;
    link.classList.add('ativo');
    link.setAttribute('aria-current', 'page');
    const sub = link.closest('.menu__sub');
    if (sub) {
      const botao = menu.querySelector(`[aria-controls="${sub.id}"]`);
      botao.classList.add('ativo');
      alternarGrupo(botao, true);
    }
  }

  // --- Menu no celular ----------------------------------------------------------------
  function abrirMenu() {
    sidebar.classList.add('aberta');
    document.body.classList.add('menu-aberto');
    botaoMenu.setAttribute('aria-expanded', 'true');
    menu.querySelector('.menu__link')?.focus();
  }
  function fecharMenu() {
    if (!sidebar.classList.contains('aberta')) return;
    sidebar.classList.remove('aberta');
    document.body.classList.remove('menu-aberto');
    botaoMenu.setAttribute('aria-expanded', 'false');
  }

  // --- Navegação (rotas por #) ----------------------------------------------------------
  let desmontarAtual = null;
  let primeiraVez = true;
  let appIniciado = false;

  function lerRota() {
    const [caminho, consulta] = location.hash.replace(/^#\/?/, '').split('?');
    return { caminho: caminho || 'home', params: Object.fromEntries(new URLSearchParams(consulta || '')) };
  }

  function navegar() {
    if (!appIniciado) return; // ainda na tela de login
    const { caminho, params } = lerRota();
    const vista = LH.vistas[caminho];
    if (!vista) { location.replace('#/home'); return; }

    if (desmontarAtual) { desmontarAtual(); desmontarAtual = null; }
    const textoLocal = typeof vista.local === 'string' ? vista.local : 'Este módulo ainda está em demonstração: os dados ficam só neste navegador.';
    const aviso = real() && vista.local ? `<p class="nota" style="margin-bottom:18px">${icone('info')} ${esc(textoLocal)}</p>` : '';
    // Paywall: módulo fora do plano -> tela bloqueada + convite para o upgrade.
    const liberado = LH.plano.permite(caminho);
    conteudo.innerHTML = `<div class="vista">${liberado ? `${aviso}${vista.render(params)}` : LH.plano.telaBloqueada(caminho, vista.titulo)}</div>`;
    const raiz = conteudo.firstElementChild;
    const limpeza = liberado ? vista.montar?.(raiz, params) : LH.plano.pedirUpgrade(LH.plano.exigido(caminho));
    if (!liberado) LH.tutorialRobo?.ligar(raiz); // tela de bloqueio do robô também mostra o tutorial
    if (typeof limpeza === 'function') desmontarAtual = limpeza;
    LH.revelar(raiz);

    marcarAtivo(caminho);
    LH.plano.marcarMenu();
    document.title = `${vista.titulo} · Uso LicitaHub`;
    document.getElementById('titulo-pagina').textContent = vista.titulo;
    document.getElementById('trilha').textContent = vista.trilha ? `Uso LicitaHub / ${vista.trilha}` : 'Uso LicitaHub';
    fecharMenu();
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (!primeiraVez) conteudo.focus({ preventScroll: true });
    primeiraVez = false;
  }

  /** Vai para uma rota (ex.: LH.ir('ia/leitor?id=1001')). */
  LH.ir = (rota) => {
    const destino = `#/${rota}`;
    if (location.hash === destino) navegar();
    else location.hash = destino;
  };

  // --- Usuário, plano e menu do usuário ----------------------------------------------
  LH.atualizarUsuario = () => {
    setTimeout(() => LH.plano?.marcarMenu());
    let nome;
    let pessoa;
    if (real() && LH.nuvem.ctx) {
      nome = LH.nuvem.ctx.organizacao.nome;
      pessoa = LH.nuvem.ctx.perfil.nome || LH.nuvem.usuario.email;
    } else {
      const e = LH.repo.empresaPerfil();
      nome = e.fantasia || e.razao || 'Minha empresa';
      pessoa = nome;
    }
    document.getElementById('usuario-nome').textContent = nome;
    const iniciais = pessoa.split(/\s+/).filter((p) => p.length > 2 || /^[A-Z]/.test(p)).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
    document.getElementById('avatar').textContent = iniciais || 'LH';

    // Cartão do plano no menu lateral
    const plano = document.querySelector('.sidebar__plano');
    if (real() && LH.nuvem.ctx) {
      const org = LH.nuvem.ctx.organizacao;
      const nivel = LH.plano.nivel();
      const isento = LH.plano.isento();
      const pago = !isento && nivel !== 'free';
      const status = isento ? 'Conta isenta · acesso total' : pago && LH.nuvem.ctx.organizacao.plano_ate ? `Liberado até ${fmt.data(LH.datas.paraIso(new Date(LH.nuvem.ctx.organizacao.plano_ate)))}` : pago ? 'Assinatura ativa' : 'Plano Free';
      plano.innerHTML = `<span class="selo ${isento || pago ? 'selo--sucesso' : 'selo--info'}">${esc(status)}</span>
        <p>Plano <strong>${esc(LH.plano.nomeAtual())}</strong>${pago ? ` · R$ ${LH.plano.PRECOS[nivel]}/mês` : ''}</p>
        ${isento ? '' : `<a class="btn btn--primario btn--bloco btn--pequeno" href="#/perfil">${nivel === 'max' ? 'Ver assinatura' : nivel === 'pro' ? 'Fazer upgrade para o Max' : 'Assinar · Pix, crédito ou débito'}</a>`}`;
    } else {
      plano.innerHTML = `<span class="selo">Modo demonstração</span>
        <p>Dados de exemplo. Plano <strong>Max</strong> · tudo liberado</p>
        <a class="btn btn--primario btn--bloco btn--pequeno" href="#/perfil">Ver assinatura</a>`;
    }
  };

  function menuUsuario(ancora) {
    document.querySelector('.menu-usuario')?.remove();
    const caixa = document.createElement('div');
    caixa.className = 'menu-usuario card--vidro';
    caixa.setAttribute('role', 'menu');
    const r = ancora.getBoundingClientRect();
    caixa.style.top = `${r.bottom + 8}px`;
    caixa.style.right = `${Math.max(12, innerWidth - r.right)}px`;
    caixa.innerHTML = `
      <div class="menu-usuario__cabecalho"><strong>${esc(LH.nuvem.ctx?.perfil?.nome || 'Você')}</strong><span>${esc(LH.nuvem.usuario?.email || '')}</span></div>
      <a href="#/perfil" role="menuitem">${icone('usuario')} Meu perfil e assinatura</a>
      <a href="#/empresa" role="menuitem">${icone('predio')} Sua empresa</a>
      <button type="button" role="menuitem" data-sair>${icone('sair')} Sair</button>`;
    document.body.append(caixa);
    const fechar = (e) => {
      if (e && caixa.contains(e.target) && !e.target.closest('a, button')) return;
      caixa.remove();
      document.removeEventListener('click', fechar, true);
    };
    setTimeout(() => document.addEventListener('click', fechar, true));
    caixa.querySelector('[data-sair]').addEventListener('click', () => LH.nuvem.sair());
  }

  // --- Notificações (sino do topo) -----------------------------------------------------
  async function mostrarNotificacoes() {
    const docs = ((await LH.repo.documentos().catch(() => null))?.lista ?? []).map(LH.situacaoDocumento);
    const vencidos = docs.filter((s) => s.chave === 'vencido').length;
    const aVencer = docs.filter((s) => s.chave === 'avencer').length;
    let hoje = [];
    let novas = null;
    try {
      hoje = (await LH.repo.eventos()).filter((e) => e.data === LH.datas.hoje());
      novas = (await LH.repo.kpis()).novas;
    } catch { /* mostra o que der */ }
    const itens = [
      vencidos && ['alerta', `${vencidos} documento(s) vencido(s)`, 'documentos'],
      aVencer && ['relogio', `${aVencer} documento(s) vencem em até 15 dias`, 'documentos'],
      hoje.length && ['calendario', `${hoje.length} prazo(s) ou compromisso(s) hoje`, 'calendario'],
      novas != null && ['radar', `${fmt.numero(novas)} licitações novas nas últimas 24 horas`, 'buscar'],
    ].filter(Boolean);
    const fechar = LH.modal({
      titulo: 'Notificações',
      html: itens.length ? `<ul class="lista">${itens.map(([i, t, rota]) => `
        <li><a class="lista__item" href="#/${rota}" style="color:inherit"><span class="lista__icone">${icone(i)}</span><span class="lista__texto"><strong style="white-space:normal">${esc(t)}</strong></span></a></li>`).join('')}</ul>`
        : '<p>Nada novo por aqui.</p>',
    });
    document.querySelector('.modal-fundo:last-of-type')?.addEventListener('click', (e) => { if (e.target.closest('a')) fechar(); });
    document.querySelector('.ponto-aviso')?.remove();
  }

  // --- Inicialização ----------------------------------------------------------------------
  /** Liga os ouvintes da página (uma vez só). */
  function preparar() {
    montarMenu();
    botaoMenu.insertAdjacentHTML('afterbegin', icone('menu'));
    document.querySelector('.sidebar__fechar').innerHTML = icone('fechar');
    document.querySelector('.topo__sino').insertAdjacentHTML('afterbegin', icone('sino'));

    menu.addEventListener('click', (e) => {
      // Animação nas letras do item clicado (não interfere na navegação nem no submenu).
      const link = e.target.closest('.menu__link');
      const texto = link?.querySelector('.menu__texto');
      if (texto) {
        texto.classList.remove('menu__texto--anim');
        void texto.offsetWidth; // reinicia a animação mesmo em cliques seguidos
        texto.classList.add('menu__texto--anim');
        texto.addEventListener('animationend', () => texto.classList.remove('menu__texto--anim'), { once: true });
      }
      const grupo = e.target.closest('[data-grupo]');
      if (grupo) alternarGrupo(grupo);
    });
    document.addEventListener('click', (e) => {
      const alvo = e.target.closest('[data-acao]');
      if (alvo?.dataset.acao === 'abrir-menu') abrirMenu();
      if (alvo?.dataset.acao === 'fechar-menu') fecharMenu();
      if (alvo?.dataset.acao === 'notificacoes') mostrarNotificacoes();
      const legal = e.target.closest('[data-legal]');
      if (legal) { e.preventDefault(); LH.abrirLegal(legal.dataset.legal); }
      const usuario = e.target.closest('.topo__usuario');
      if (usuario && real()) { e.preventDefault(); menuUsuario(usuario); }
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharMenu(); });

    const busca = document.getElementById('busca-rapida');
    busca.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      LH.ir(`buscar?q=${encodeURIComponent(busca.value.trim())}`);
      busca.value = '';
    });
    window.addEventListener('hashchange', navegar);
  }

  // --- Pedido vindo da página de apresentação (index.html) --------------------------
  //   app.html?acesso=cadastrar&destino=perfil?assinar=1
  // O destino fica guardado (até 1 dia) para valer também depois de confirmar o
  // e-mail, que costuma abrir noutra aba.
  const CHAVE_DESTINO = 'licitahub:destino';
  function lerPedidoDaApresentacao() {
    const q = new URLSearchParams(location.search);
    const destino = q.get('destino');
    if (destino && /^[a-z/-]+(\?[\w=&-]*)?$/.test(destino) && LH.vistas[destino.split('?')[0]]) {
      try { localStorage.setItem(CHAVE_DESTINO, JSON.stringify({ destino, em: Date.now() })); } catch { /* sem armazenamento */ }
    }
    if (q.has('acesso') || q.has('destino')) history.replaceState(null, '', `${location.pathname}${location.hash}`);
    return { aba: q.get('acesso') };
  }
  function destinoGuardado() {
    try {
      const salvo = JSON.parse(localStorage.getItem(CHAVE_DESTINO) || 'null');
      localStorage.removeItem(CHAVE_DESTINO);
      if (salvo && Date.now() - salvo.em < 86400000) return salvo.destino;
    } catch { /* sem armazenamento */ }
    return null;
  }

  /** Vigia do Chat: o item do menu só aparece quando está ligado no servidor E nesta conta. */
  function mostrarVigia() {
    if (!window.LH_CONFIG?.vigiaChat || !real() || !LH.nuvem.ctx) return;
    LH.nuvem.api(`/api/vigia/${LH.nuvem.ctx.organizacao.id}`).then(() => { menu.querySelector('[data-oculto="vigia-chat"]')?.removeAttribute('hidden'); }).catch(() => {});
  }

  /** Mostra o sistema (depois do login, ou direto na demonstração). */
  LH.iniciarApp = () => {
    appIniciado = true;
    LH.atualizarUsuario();
    const destino = destinoGuardado();
    if (destino) history.replaceState(null, '', `#/${destino}`);
    else if (!location.hash || location.hash === '#') history.replaceState(null, '', '#/home');
    navegar();
    mostrarVigia();
    pedirNovoAceiteSePreciso();
  };

  // Termos mudaram desde o último aceite: pede de novo. Nunca no meio de uma disputa
  // (o servidor responde "adiado" quando há robô ativo e a pergunta fica para o próximo login).
  async function pedirNovoAceiteSePreciso() {
    if (LH.repo?.modo !== 'real' || !LH.nuvem?.usuario) return;
    const r = await LH.nuvem.api('/api/consentimentos/pendente').catch(() => null);
    if (!r?.pendente) return;
    const ok = await LH.confirmar('Atualizamos nossos termos',
      'Para continuar, leia e aceite os novos Termos de uso (/termos) e a Política de privacidade (/privacidade). Os links abrem no rodapé desta página.',
      'Li e aceito', false);
    if (!ok) { LH.aviso('Sem o aceite dos novos termos não é possível continuar. Você saiu da conta.', 'info', 8000); await LH.nuvem.sair().catch(() => {}); return; }
    await LH.nuvem.api('/api/consentimentos', { metodo: 'POST', corpo: { aceites: [
      { tipo: 'termos_uso', aceito: true }, { tipo: 'politica_privacidade', aceito: true },
    ] } }).then(() => LH.aviso('Obrigado! Aceite registrado.', 'sucesso')).catch((e) => LH.aviso(e.message, 'perigo'));
  }

  /** Tela de abertura: "conectando" (com a tentativa) ou falha com "Tentar de novo". Nunca fica em branco. */
  function telaConexao(estado, texto) {
    let tela = document.getElementById('tela-conexao');
    if (estado === 'fechar') { tela?.remove(); return; }
    if (!tela) {
      tela = document.createElement('div');
      tela.id = 'tela-conexao';
      tela.className = 'tela-conexao';
      tela.setAttribute('role', 'status');
      tela.setAttribute('aria-live', 'polite');
      document.body.append(tela);
    }
    tela.innerHTML = estado === 'erro'
      ? `<div class="tela-conexao__caixa"><span class="tela-conexao__icone">${icone('alerta')}</span>
          <h2>Não foi possível carregar</h2><p>${esc(texto)}</p>
          <div class="chips"><button class="btn btn--primario" data-tentar type="button">${icone('atualizar')} Tentar de novo</button>
          ${LH.nuvem.usuario ? '<button class="btn" data-sair type="button">Sair da conta</button>' : ''}</div></div>`
      : `<div class="tela-conexao__caixa"><svg class="tela-conexao__logo" viewBox="0 0 48 48" width="68" height="68" fill="none" stroke-linejoin="round" aria-hidden="true"><g stroke="#22d3ee"><polygon points="24,3 42.19,13.5 42.19,34.5 24,45 5.81,34.5 5.81,13.5" stroke-width="2.2"/><polygon points="24,6.5 39.16,15.25 39.16,32.75 24,41.5 8.84,32.75 8.84,15.25" stroke-width="1.4" opacity=".75"/></g><g stroke="#c084fc"><polygon points="24,11.5 34.83,17.75 34.83,30.25 24,36.5 13.17,30.25 13.17,17.75" stroke-width="2"/><polygon points="24,14.5 32.23,19.25 32.23,28.75 24,33.5 15.77,28.75 15.77,19.25" stroke-width="1.3" opacity=".75"/></g><circle cx="24" cy="24" r="3.6" fill="#fff"/></svg>
          <h2>Carregando o Uso LicitaHub…</h2><p class="fraco">${esc(texto || 'Conectando ao servidor.')}</p></div>`;
    tela.querySelector('[data-tentar]')?.addEventListener('click', () => location.reload());
    tela.querySelector('[data-sair]')?.addEventListener('click', () => LH.nuvem.sair());
  }

  async function iniciar() {
    preparar();
    const pedido = lerPedidoDaApresentacao();
    let ligado = false;
    // Só mostra a tela de carregamento se a conexão demorar (evita piscar quando é rápida).
    const atraso = setTimeout(() => telaConexao('carregando'), 400);
    try {
      ligado = await LH.nuvem.iniciar({
        aoTentar: (n, total) => telaConexao('carregando', `O servidor está acordando… tentativa ${n} de ${total}.`),
      });
      clearTimeout(atraso);
      telaConexao('fechar');
    } catch (e) {
      clearTimeout(atraso);
      // Sem servidor, ou logado mas sem conseguir ler a conta: mostra o erro com
      // "Tentar de novo" (antes caía no modo demonstração ou na tela de login).
      LH.repo = LH.repos.real;
      telaConexao('erro', e.message);
      return;
    }
    // Modo ADM sem cliente logado: abre o app com os dados de DEMONSTRAÇÃO para o ADM
    // navegar pelos módulos e editar os textos fixos (que valem para todos).
    const admSemCliente = ligado && !LH.nuvem.usuario && /(?:^|;\s*)lh_adm_on=1/.test(document.cookie)
      && await fetch('/api/adm/sessao', { credentials: 'same-origin' }).then((r) => r.ok).catch(() => false);
    if (admSemCliente) ligado = false;
    LH.repo = ligado ? LH.repos.real : LH.repos.demo;
    document.body.classList.toggle('modo-demo', !ligado);
    if (ligado && !LH.nuvem.usuario) LH.acesso.mostrar('', pedido.aba);
    else LH.iniciarApp();
    // Volta do link do e-mail (confirmação de cadastro ou senha nova).
    if (LH.nuvem.erroLink) LH.aviso(LH.nuvem.erroLink, 'perigo', 9000);
    else if (LH.nuvem.linkConfirmado) LH.aviso('E-mail confirmado. Bem-vindo ao Uso LicitaHub!', 'sucesso', 6000);
  }

  iniciar();
})();
