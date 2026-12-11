/* =============================================================================
   Uso LicitaHub · Robô Turbo 2.0 ao vivo (estado global + mini player)
   Guarda as disputas, os itens e o chat da sala FORA da tela do robô, para os
   robôs continuarem rodando quando o operador navega para outros módulos.
   A tela (js/modulos/robo.js) e o mini player flutuante só "ouvem" este estado.
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  const INTERVALO_SIMULACAO_MS = 1500; // na sala simulada o intervalo é acelerado
  const MAX_MSGS = 200;
  const VIVOS = ['running', 'paused', 'stopped_at_floor'];

  const ouvintes = new Set();
  const disputas = new Map(); // id -> LH.robo.Disputa
  const chat = [];
  let itens = null;
  let carregando = null;
  // Modo da sala: "simulada" (concorrentes fictícios) ou "real" (portal de verdade).
  // É uma preferência deste navegador.
  const CHAVE_MODO = 'lh-robo-modo';
  let modo = 'simulada';
  try { if (localStorage.getItem(CHAVE_MODO) === 'real') modo = 'real'; } catch { /* sem armazenamento */ }
  // Lances dos concorrentes na sala simulada: a cada 3 a 7 segundos.
  const PASSO_SIMULACAO = { passoMinMs: 3000, passoMaxMs: 7000 };

  const moeda = (v) => (v == null ? '—' : LH.fmt.moeda(v));
  const item = (id) => (itens || []).find((i) => i.id === id);
  const emitir = (tipo, dado) => {
    ouvintes.forEach((fn) => { try { fn(tipo, dado); } catch (e) { console.error(e); } });
    mini.atualizar();
  };

  const gravar = (() => {
    const pendentes = new Map();
    return (id) => {
      clearTimeout(pendentes.get(id));
      pendentes.set(id, setTimeout(() => {
        pendentes.delete(id);
        const i = item(id);
        if (i) LH.repo.roboEstado(id, { status: i.status, nossoLance: i.nossoLance, melhorLance: i.melhorLance, fase: i.fase ?? null }).catch((e) => LH.aviso(e.message, 'perigo'));
      }, 300));
    };
  })();

  const mudar = (id, campos, salvar = true) => {
    const i = item(id);
    if (!i) return;
    Object.assign(i, campos);
    emitir('item', id);
    if (salvar) gravar(id);
  };

  // --- Camada preditiva (LH.roboAnalise): um monitor por item em disputa -------------
  // Todo lance (simulado ou real) passa por falar(); dali alimenta o perfil dos
  // concorrentes e a previsão de fechamento, que vai para o item (painel em foco).
  const preditivos = new Map(); // itemId -> MonitorPreditivo
  let historico = null; // fechamentos da organização (robo_historico), lidos uma vez
  const AUTOR_NOS = 'Robô (nós)';
  const pisoEfetivo = (i) => {
    const m = Number(i.margemMinPct);
    if (i.custo == null || !Number.isFinite(m) || m <= 0) return i.piso;
    return Math.max(i.piso, Math.ceil(i.custo * (100 + m)) / 100);
  };
  const parecidos = (descricao) => {
    const pal = (t) => new Set(String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !/^\d+$/.test(w)));
    const alvo = pal(descricao);
    return (historico || []).filter((h) => {
      const p = pal(h.descricao);
      let comum = 0;
      for (const w of alvo) if (p.has(w)) comum += 1;
      return alvo.size && comum / Math.min(alvo.size, p.size || 1) >= 0.4;
    });
  };
  function novoPreditivo(id) {
    const i = item(id);
    if (!i || !LH.roboAnalise || !i.teto || !i.piso) return null;
    const m = new LH.roboAnalise.MonitorPreditivo({ teto: i.teto, piso: pisoEfetivo(i), custo: i.custo ?? null, decremento: i.decremento ?? 0.01, historico: parecidos(i.descricao) });
    preditivos.set(id, m);
    mudar(id, { previsao: null }, false);
    return m;
  }
  function alimentarPreditivo(autor, extra) {
    const id = extra?.itemId;
    if (!id || extra.valor == null) return;
    const m = preditivos.get(id) || novoPreditivo(id);
    if (!m) return;
    const r = autor === AUTOR_NOS ? m.nosso(extra.valor) : m.concorrente(autor, extra.valor, extra.porte);
    if (r.previsao) mudar(id, { previsao: r.previsao }, false);
    // No modo real o alerta vem do worker (feed e e-mail); aqui só na sala simulada.
    if (r.alerta && modo !== 'real') falar('Previsão do robô', r.alerta.texto, 'robo-chat__msg--previsao', { itemId: id });
  }

  /** extra (lances): { porte, posicao, valor, quantidade, itemId } para o feed mostrar posição, ME/EPP e unitário x total. */
  const falar = (autor, texto, tipo = '', extra = null) => {
    const msg = { autor, texto, tipo, hora: new Date().toLocaleTimeString('pt-BR'), ...(extra || {}) };
    chat.push(msg);
    if (chat.length > MAX_MSGS) chat.shift();
    emitir('chat', msg);
    alimentarPreditivo(autor, extra);
  };

  // --- Histórico de ações (Parte 3) e fechamentos da sala simulada -----------------
  const registrar = (dados) => { try { LH.dominio?.historico?.registrar(dados); } catch { /* histórico nunca quebra o robô */ } };
  // Sala simulada: o fechamento fica neste navegador (no modo real o worker grava em robo_historico).
  const persistSim = () => LH.dominio?.util?.persistenciaLocal(LH.nuvem?.usuario?.id || 'local');
  function guardarFechamentoSimulado(i, vencemos) {
    const preco = vencemos ? i.nossoLance : (i.melhorLance ?? i.nossoLance);
    if (preco == null) return;
    const f = { roboItemId: i.id, descricao: i.descricao, teto: i.teto, precoFechamento: preco, vencemos, encerradoEm: new Date().toISOString(), simulado: true };
    const p = persistSim();
    if (p) p.salvar('robo:fechamentos-simulados', [...(p.obter('robo:fechamentos-simulados', []) || []).filter((x) => x.roboItemId !== i.id), f].slice(-200));
    registrar({ licitacaoId: i.id, origem: 'sistema', acao: 'disputa_encerrada', antes: null, depois: { vencemos, preco, simulada: true } });
  }

  // --- Segurança (Fase 2 · Parte 10): auditoria local e simulação antes do real ----------
  const SR = () => LH.dominio?.segurancaRobo;
  let segDono = null; let ensaiosInst = null; let auditoriaInst = null;
  const seg = () => {
    const p = persistSim();
    const dono = LH.nuvem?.usuario?.id || 'local';
    if (!SR() || !p) return null;
    if (segDono !== dono) { segDono = dono; ensaiosInst = SR().criarEnsaios(p); auditoriaInst = SR().criarAuditoria(p); }
    return { ensaios: ensaiosInst, auditoria: auditoriaInst };
  };
  const auditar = (id, linha) => { try { seg()?.auditoria.registrar(id, linha); } catch { /* auditoria nunca derruba o robô */ } };

  const api = {
    INTERVALO_SIMULACAO_MS,
    /** Linhas de auditoria locais do item (mais recente primeiro). */
    auditoria: (id) => seg()?.auditoria.listar(id) || [],
    /** Simulação antes do real: { ok, motivo }. */
    ensaio: (i) => seg()?.ensaios.situacao(i) || { ok: true },
    /**
     * PARADA DE EMERGÊNCIA: pausa (ou para) todos os robôs desta tela e, no modo real,
     * todas as sessões da organização no servidor. Devolve quantos foram afetados aqui.
     */
    async emergencia(acao = 'pausar') {
      const alvo = api.vivos().filter((x) => x.status === 'running' || (acao === 'parar' && x.status === 'paused'));
      for (const x of alvo) {
        if (acao === 'parar') api.parar(x.id); else api.pausar(x.id);
        auditar(x.id, { tipo: 'emergencia', texto: acao === 'parar' ? 'parada de emergência: robô parado' : 'parada de emergência: robô pausado' });
      }
      registrar({ licitacaoId: '', acao: acao === 'parar' ? 'emergencia_parar' : 'emergencia_pausar', depois: { afetados: alvo.length } });
      let servidor = null;
      if (LH.repo?.modo === 'real' && LH.nuvem?.api) {
        try { servidor = await LH.nuvem.api('/api/robo/emergencia', { metodo: 'POST', corpo: { acao } }); } catch (e) { servidor = { erro: e.message }; }
      }
      return { locais: alvo.length, servidor };
    },
    /** Fechamentos guardados da sala simulada (só deste navegador). */
    fechamentosSimulados: () => persistSim()?.obter('robo:fechamentos-simulados', []) || [],
    ouvir(fn) { ouvintes.add(fn); return () => ouvintes.delete(fn); },
    modo: () => modo,
    /** Troca o modo da sala. Só com todos os robôs parados. */
    mudarModo(novo) {
      if (novo === modo) return true;
      if (api.vivos().some((i) => i.status === 'running' || i.status === 'paused')) return false;
      modo = novo === 'real' ? 'real' : 'simulada';
      try { localStorage.setItem(CHAVE_MODO, modo); } catch { /* sem armazenamento */ }
      emitir('modo', modo);
      return true;
    },
    lista: () => itens || [],
    item,
    mensagens: () => chat,
    disputa: (id) => disputas.get(id),
    /** Ranking da praça do item: [{ autor, valor, porte, posicao }] ("nos" = nós). */
    ranking: (id) => disputas.get(id)?.ranking() || [],
    /** Situação da LC 123 no ranking atual do item. */
    preferencia: (id) => LH.robo.preferenciaLC123(api.ranking(id)),
    falar,

    /** Carrega os itens uma vez por sessão. "Ativo" de outra visita vira "pausado". */
    carregar() {
      if (itens) return Promise.resolve(itens);
      carregando ??= LH.repo.roboItens()
        .then((lista) => { itens = lista.map((i) => (i.status === 'running' ? { ...i, status: 'paused' } : i)); emitir('lista'); return itens; })
        .finally(() => { carregando = null; });
      return carregando;
    },
    adicionar(salvo) { (itens ||= []).push(salvo); emitir('lista'); },
    atualizar(id, campos) { mudar(id, campos, false); },
    async remover(id) {
      await LH.repo.excluirRoboItem(id);
      disputas.get(id)?.parar();
      disputas.delete(id);
      itens = (itens || []).filter((x) => x.id !== id);
      emitir('lista');
    },
    atualizarLimites(id, limites) {
      disputas.get(id)?.atualizarLimites(limites);
      const i = item(id);
      if (i) preditivos.get(id)?.limites({ piso: pisoEfetivo({ ...i, ...limites }), teto: limites.teto ?? i.teto });
    },
    /** Previsão atual do item (fechamento, chance de vitória, margem, perfis). */
    previsao: (id) => preditivos.get(id)?.previsao || null,

    /** opcoes.pedido (modo real): { pregao, lote, modo } para conectar sem perguntar. */
    iniciar(id, portal = '', opcoes = {}) {
      const i = item(id);
      if (!i) return;
      const existente = disputas.get(id);
      if (existente && existente.status === 'paused') { existente.retomar(); registrar({ licitacaoId: id, acao: 'robo_iniciado', antes: { status: 'paused' }, depois: { status: 'running' } }); return; }
      registrar({ licitacaoId: id, acao: 'robo_iniciado', antes: { status: i.status }, depois: { status: 'running', modo, piso: i.piso, teto: i.teto } });
      // Disputa nova: previsão do zero (com o histórico de fechamentos da organização).
      novoPreditivo(id);
      if (historico == null) {
        historico = [];
        LH.repo.roboHistorico?.().then((h) => { historico = h || []; const m = preditivos.get(id); if (m) m.historico = parecidos(i.descricao); }).catch(() => {});
      }
      if (modo === 'real') {
        // Modo real: o worker do servidor abre o portal; os eventos chegam pelo Realtime.
        LH.roboReal?.iniciar(i, {
          mudar, falar,
          prender: (itemId, d) => disputas.set(itemId, d),
          soltar: (itemId, d) => { if (disputas.get(itemId) === d) disputas.delete(itemId); },
        }, opcoes.pedido || null);
        return;
      }
      const nome = i.descricao;
      // Concorrentes da simulação: param entre ~95% do custo e ~5% acima do piso.
      const custo = i.custo ?? i.piso * 0.9;
      const minimo = custo * 0.95 + Math.random() * (i.piso * 1.05 - custo * 0.95);
      const sala = new LH.robo.SalaSimulada({ inicial: i.teto * 1.03, minimoConcorrentes: Math.round(minimo * 100) / 100, abertaMs: 60000, prorrogacaoMs: 15000, ...PASSO_SIMULACAO });
      const qtd = i.quantidade || 1;
      const monitorando = opcoes.pedido?.modo === 'monitorar' || (i.piso != null && i.piso === i.teto);
      const posicaoDe = (autor) => d.ranking().find((x) => x.autor === autor)?.posicao ?? null;
      const d = new LH.robo.Disputa({
        sala, piso: i.piso, teto: i.teto, custo: i.custo, decremento: i.decremento,
        reducaoTipo: i.reducaoTipo || 'minima', reducaoValor: i.reducaoValor ?? null,
        intervaloMs: Math.min(i.intervaloSeg * 1000, INTERVALO_SIMULACAO_MS), nossoLance: null,
        nossoPorte: i.nossoPorte || 'demais', fugirEmpate: !!i.fugirEmpate,
        sniperMs: (i.sniperSeg || 0) * 1000, margemMinPct: i.margemMinPct ?? null,
        motorV2: !!(LH.config && LH.config.motorV2), // flag da Etapa 2 (padrão: desligada)
        // "Monitorar" (feed) ou piso = teto: a sala simulada roda, mas o robô não dá lances.
        observar: monitorando,
        aoFase: (fase, ev) => {
          auditar(id, { tipo: 'fase', texto: `fase: ${fase}` });
          mudar(id, { fase, fimEm: ev.fimEm ?? null });
          if (fase === 'negociacao' && d.ranking()[0]?.autor === 'nos') {
            LH.aviso(`Negociação aberta: o pregoeiro pede contraproposta · ${nome}`, 'alerta');
            LH.notificar?.('Negociação com o pregoeiro', nome);
          }
        },
        aoEncerrada: () => falar('Sistema', `Disputa encerrada · ${nome}. O robô tinha parado no preço mínimo de segurança.`, 'robo-chat__msg--sistema', { itemId: id }),
        aoAviso: (texto) => falar('Robô (nós)', texto, 'robo-chat__msg--alerta', { itemId: id }),
        // Fase 1: transparência da decisão — por que o robô não está cobrindo agora.
        aoDecisao: (motivo) => {
          auditar(id, { tipo: 'decisao', motivo, piso: pisoEfetivo(item(id) || i), teto: i.teto });
          const textos = {
            vencendo: `Em 1º lugar: aguardando alguém cobrir para responder · ${nome}`,
            sem_concorrente: `Sem concorrência ainda: o robô aguarda para reagir · ${nome}`,
            fase: `Fora da fase de lances: o robô aguarda a disputa abrir · ${nome}`,
            empate_inevitavel: `ME/EPP na faixa de 5% e o piso não deixa sair: aguardando o desempate · ${nome}`,
          };
          falar('Robô · decisão', textos[motivo] || `Aguardando (${motivo}) · ${nome}`, 'robo-chat__msg--decisao', { itemId: id });
        },
        aoStatus: (status, motivo) => {
          mudar(id, { status });
          if (motivo === 'encerrada') {
            const x = item(id);
            const venceu = x && x.nossoLance != null && x.nossoLance <= (x.melhorLance ?? Infinity);
            if (x) guardarFechamentoSimulado(x, !!venceu);
            // Simulação completa com o robô disputando de verdade (não só observando): libera o real.
            if (x && !monitorando) { try { seg()?.ensaios.registrar(x); } catch { /* sem armazenamento */ } }
            auditar(id, { tipo: 'status', texto: `disputa encerrada (${venceu ? 'terminamos na frente' : 'não ficamos com o melhor lance'})` });
            falar('Sistema', `Disputa encerrada · ${nome}. ${venceu ? 'Terminamos na frente.' : 'Não ficamos com o melhor lance.'}`, 'robo-chat__msg--sistema', { itemId: id });
          }
        },
        aoLance: (v, motivo) => {
          auditar(id, { tipo: 'lance', valor: v, piso: pisoEfetivo(item(id) || i), teto: i.teto, motivo: motivo || null });
          mudar(id, { nossoLance: v });
          falar('Robô (nós)', motivo === 'fuga_empate' ? `Lance para sair da faixa de 5% da ME/EPP · ${nome}` : nome, 'robo-chat__msg--nos',
            { porte: i.nossoPorte || 'demais', posicao: posicaoDe('nos'), valor: v, quantidade: qtd, itemId: id });
        },
        aoConcorrente: (v, autor, porte) => {
          auditar(id, { tipo: 'concorrente', valor: v, autor });
          mudar(id, { melhorLance: d.melhorConcorrente });
          falar(autor, nome, '', { porte: porte || 'demais', posicao: posicaoDe(autor), valor: v, quantidade: qtd, itemId: id });
        },
        aoMensagem: (m) => falar(m.autor, m.texto, m.autor === 'Sistema' ? 'robo-chat__msg--sistema' : 'robo-chat__msg--oficial', { itemId: id }),
        aoAlerta: (texto) => {
          mudar(id, { alertaPiso: texto }, false);
          falar('Preço mínimo atingido', texto, 'robo-chat__msg--alerta', { itemId: id });
          LH.aviso(`Preço mínimo atingido · ${nome}`, 'perigo', 7000);
          LH.notificar?.('Preço mínimo atingido', texto);
        },
      });
      disputas.set(id, d);
      mudar(id, { nossoLance: null, melhorLance: null, fase: 'aberta', fimEm: null, alertaPiso: null, monitorando });
      falar('Sistema', `Robô ligado · ${portal ? `${portal} · ` : ''}${nome}. Piso ${moeda(i.piso)}, teto ${moeda(i.teto)}.`, 'robo-chat__msg--sistema', { itemId: id });
      d.iniciar().catch((e) => { LH.aviso(e.message, 'perigo'); mudar(id, { status: 'stopped_at_floor' }); });
    },
    pausar(id) {
      const d = disputas.get(id);
      if (d?.status !== 'running') return;
      d.pausar();
      registrar({ licitacaoId: id, acao: 'robo_pausado', antes: { status: 'running' }, depois: { status: 'paused' } });
      falar('Sistema', `Robô pausado · ${item(id)?.descricao}`, 'robo-chat__msg--sistema', { itemId: id });
    },
    /** Pausa de emergência: pausa todos os robôs ativos. */
    pausarTodos() {
      const ativos = [...disputas].filter(([, d]) => d.status === 'running');
      ativos.forEach(([id]) => api.pausar(id));
      return ativos.length;
    },
    parar(id) {
      const d = disputas.get(id);
      registrar({ licitacaoId: id, acao: 'robo_parado', antes: { status: item(id)?.status ?? null }, depois: { status: 'idle' } });
      if (d) d.parar(); else mudar(id, { status: 'idle' });
      disputas.delete(id);
    },
    /** Item mais importante para o mini player: ativo > parado no piso > pausado. */
    destaque() {
      const ordem = { running: 0, stopped_at_floor: 1, paused: 2 };
      return [...disputas.keys()].map(item).filter((i) => i && VIVOS.includes(i.status))
        .sort((a, b) => ordem[a.status] - ordem[b.status])[0] || null;
    },
    /** Ao sair da conta: para tudo e esquece os itens e o chat. */
    encerrar() {
      disputas.forEach((d) => d.status !== 'idle' && d.parar());
      disputas.clear();
      chat.length = 0;
      itens = null;
      emitir('lista');
    },
    vivos: () => [...disputas.keys()].map(item).filter((i) => i && VIVOS.includes(i.status)),
  };
  LH.roboAoVivo = api;

  // ---------------------------------------------------------------------------
  // Mini player flutuante: aparece fora da tela do Robô Turbo 2.0 enquanto houver
  // disputa (CRM, leitor de edital, documentos...). Os dados chegam do mesmo estado
  // global (sala simulada ou Supabase Realtime no modo real), que segue rodando.
  // ---------------------------------------------------------------------------
  const ROTULO = { running: 'Ativo', paused: 'Pausado', stopped_at_floor: 'Preço mínimo atingido' };
  const CLASSE = { running: 'ativo', paused: 'pausado', stopped_at_floor: 'piso' };
  const FASE = { aberta: 'Fase aberta', prorrogacao: 'Prorrogação', desempate: 'Desempate ME/EPP', negociacao: 'Negociação', habilitacao: 'Habilitação', encerrada: 'Encerrada' };
  const CHAVE_RECOLHIDO = 'lh-robo-mini-recolhido';
  let el = null;
  let relogio = null;
  let dispensadoEm = null; // assinatura do estado quando o operador fechou o balão
  let recolhido = false;
  try { recolhido = localStorage.getItem(CHAVE_RECOLHIDO) === '1'; } catch { /* sem armazenamento */ }

  const naTelaDoRobo = () => location.hash.replace(/^#\/?/, '').split('?')[0] === 'robo';
  const assinatura = (vivos) => vivos.map((i) => `${i.id}:${i.status}`).join('|');
  const tempoRestante = (i) => {
    if (!i.fimEm || !['aberta', 'prorrogacao'].includes(i.fase)) return '';
    const s = Math.max(0, Math.ceil((i.fimEm - Date.now()) / 1000));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };
  const rotulo = (i) => {
    if (i.status === 'running' && i.fase && !['aberta', 'prorrogacao'].includes(i.fase)) return 'Acompanhando';
    if (i.status === 'running' && (i.monitorando || i.real?.modo === 'monitorar')) return 'Monitorando';
    return ROTULO[i.status];
  };

  function criar() {
    const { icone } = LH;
    el = document.createElement('aside');
    el.className = 'robo-mini';
    el.hidden = true;
    el.setAttribute('aria-label', 'Robô Turbo 2.0 em segundo plano');
    el.innerHTML = `
      <header class="robo-mini__topo">
        <span class="robo-mini__status" data-m="status"><i aria-hidden="true"></i><b></b></span>
        <span class="robo-mini__tempo" data-m="tempo" title="Tempo restante da etapa de lances"></span>
        <span class="robo-mini__mais" data-m="mais"></span>
        <button type="button" class="robo-mini__x robo-mini__abrir" data-m-acao="abrir" aria-label="Abrir a sala em tela completa" title="Tela completa">${icone('externo')}</button>
        <button type="button" class="robo-mini__x" data-m-acao="recolher" aria-label="Recolher o mini player">${icone('setaBaixo')}</button>
        <button type="button" class="robo-mini__x" data-m-acao="fechar" aria-label="Esconder o mini player">${icone('fechar')}</button>
      </header>
      <p class="robo-mini__item" data-m="item"></p>
      <div class="robo-mini__corpo">
        <div class="robo-mini__portal" data-m="portal"></div>
        <div class="robo-mini__placar">
          <div><span>Praça</span><strong data-m="praca"></strong></div>
          <div data-m="nos-caixa"><span>Nosso lance</span><strong data-m="nos"></strong></div>
        </div>
        <p class="robo-mini__ultima" data-m="ultima" aria-live="polite"></p>
        <div class="robo-mini__acoes">
          <button type="button" class="btn btn--pequeno btn--perigo" data-m-acao="pausar">${icone('relogio')} <span>Pausar</span></button>
          <button type="button" class="btn btn--pequeno btn--primario" data-m-acao="abrir">${icone('externo')} Tela completa</button>
        </div>
      </div>`;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-m-acao]');
      if (!b) return;
      const acao = b.dataset.mAcao;
      if (acao === 'abrir') LH.ir('robo');
      if (acao === 'fechar') { dispensadoEm = assinatura(api.vivos()); mini.atualizar(); }
      if (acao === 'recolher') {
        recolhido = !recolhido;
        try { localStorage.setItem(CHAVE_RECOLHIDO, recolhido ? '1' : '0'); } catch { /* sem armazenamento */ }
        mini.atualizar();
      }
      if (acao === 'pausar') {
        const ativos = api.vivos().filter((x) => x.status === 'running').length;
        if (ativos) {
          const n = api.pausarTodos();
          if (n) LH.aviso(n > 1 ? `${n} disputas pausadas.` : 'Disputa pausada.', 'sucesso');
        } else {
          const pausado = api.vivos().find((x) => x.status === 'paused');
          if (pausado) { api.iniciar(pausado.id); LH.aviso('Disputa retomada.', 'sucesso'); }
        }
      }
    });
    document.body.append(el);
  }

  const mini = {
    atualizar() {
      const vivos = itens ? api.vivos() : [];
      const sinal = assinatura(vivos);
      if (dispensadoEm != null && sinal !== dispensadoEm) dispensadoEm = null; // mudou algo: volta a aparecer
      const mostrar = vivos.length > 0 && !naTelaDoRobo() && !document.body.classList.contains('sem-login') && dispensadoEm == null;
      if (!mostrar) {
        if (el) el.hidden = true;
        clearInterval(relogio);
        relogio = null;
        return;
      }
      if (!el) criar();
      // Cronômetro: atualiza o tempo restante a cada segundo enquanto o balão estiver à vista.
      if (!relogio) relogio = setInterval(() => mini.atualizar(), 1000);
      const i = api.destaque();
      const q = (k) => el.querySelector(`[data-m="${k}"]`);
      el.hidden = false;
      el.className = `robo-mini robo-mini--${CLASSE[i.status]}${recolhido ? ' robo-mini--recolhido' : ''}`;
      q('status').querySelector('b').textContent = rotulo(i);
      const tempo = tempoRestante(i);
      q('tempo').textContent = tempo ? `⏱ ${tempo}` : '';
      q('tempo').hidden = !tempo;
      q('mais').textContent = vivos.length > 1 ? `+${vivos.length - 1}` : '';
      q('mais').title = vivos.length > 1 ? `${vivos.length} disputas ativas` : '';
      el.querySelector('[data-m-acao="recolher"]').setAttribute('aria-label', recolhido ? 'Expandir o mini player' : 'Recolher o mini player');
      q('portal').innerHTML = `${LH.portaisRobo?.selo(i.plataforma) || ''}<span>${FASE[i.fase] || ''}</span>`;
      q('item').textContent = i.descricao;
      q('item').title = i.descricao;
      q('praca').textContent = moeda(i.melhorLance);
      q('nos').textContent = moeda(i.nossoLance);
      const vencendo = i.nossoLance != null && (i.melhorLance == null || i.nossoLance < i.melhorLance);
      q('nos-caixa').className = i.nossoLance == null ? '' : vencendo ? 'robo-mini--vencendo' : 'robo-mini--coberto';
      // Último lance do item em destaque (ou a última mensagem da sala).
      const doItem = chat.filter((m) => !m.itemId || m.itemId === i.id);
      const ultimoLance = [...doItem].reverse().find((m) => m.valor != null);
      const ultima = doItem[doItem.length - 1];
      q('ultima').textContent = ultimoLance
        ? `Último lance: ${ultimoLance.autor} · ${moeda(ultimoLance.valor)} (${ultimoLance.hora})`
        : ultima ? `${ultima.autor}: ${ultima.texto}` : 'Aguardando o primeiro lance da praça...';
      const algumAtivo = vivos.some((x) => x.status === 'running');
      const algumPausado = vivos.some((x) => x.status === 'paused');
      const botao = el.querySelector('[data-m-acao="pausar"]');
      botao.disabled = !algumAtivo && !algumPausado;
      botao.classList.toggle('btn--perigo', algumAtivo);
      botao.classList.toggle('btn--primario', !algumAtivo && algumPausado);
      botao.querySelector('span').textContent = algumAtivo
        ? (vivos.filter((x) => x.status === 'running').length > 1 ? 'Pausar todos' : 'Pausar')
        : 'Retomar';
    },
  };

  window.addEventListener('hashchange', () => mini.atualizar());
  // Fechar ou recarregar a aba encerra a sala simulada: avisa se houver robô ativo.
  window.addEventListener('beforeunload', (e) => {
    if ([...disputas.values()].some((d) => d.status === 'running')) { e.preventDefault(); e.returnValue = ''; }
  });
}());
