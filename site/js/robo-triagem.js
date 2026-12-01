/* =============================================================================
   Uso LicitaHub · Triagem do chat da Sala de pregão (Parte 2)
   Liga o domínio (dominio/mensagens.js + dominio/alertas.js) ao estado global do
   robô (robo-ao-vivo.js). Fica ATIVA fora da tela do robô: o som toca mesmo se o
   operador estiver em outro módulo.
     - Classifica cada mensagem oficial: crítico (me chamaram) / geral / lido.
     - Guarda o que foi lido e o apelido da empresa por disputa (persistência local).
     - Decide o alerta sonoro (anti-spam, silenciar) e a notificação do navegador (opcional).
   A "disputa" é o item do robô (as mensagens da sala trazem itemId).
   TODO(integração): lida -> chat_mensagens.lida; apelido -> vir do portal/worker.
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  const D = LH.dominio;
  const vivo = LH.roboAoVivo;
  if (!D?.mensagens || !D?.alertas || !vivo) return;

  // Mensagens do próprio robô (lances nossos, decisões, previsões) não são do pregão: sem selo.
  const AUTORES_INTERNOS = new Set(['Robô (nós)', 'Robô · decisão', 'Robô (decisão)', 'Robô (modo real)', 'Previsão do robô', 'Preço mínimo atingido']);
  // Lances aparecem com o selo verde, mas NÃO entram nos contadores nem no filtro "Não lidas"
  // (numa sala movimentada seriam centenas de "avisos"). Decisão da Parte 5.
  const ehLance = (m) => m.valor != null;
  const ehInterna = (m) => AUTORES_INTERNOS.has(m.autor) || /robo-chat__msg--(nos|decisao|previsao)/.test(m.tipo || '');

  const usuario = () => LH.nuvem?.usuario?.id || 'local';
  let persist = null;
  let donoPersist = null;
  const p = () => {
    if (donoPersist !== usuario()) { donoPersist = usuario(); persist = D.util.persistenciaLocal(donoPersist); leitura = null; alertas = null; }
    return persist;
  };
  let leitura = null;
  let alertas = null;
  const ler = () => (p(), leitura ??= D.mensagens.criarLeitura(persist));
  const alerta = () => (p(), alertas ??= D.alertas.criarAlertas({ persistencia: persist, tocar: () => LH.somAlerta?.tocar() ?? false }));

  const ouvintes = new Set();
  // Cache da triagem por mensagem; muda a versão quando leitura, apelido ou empresa mudam.
  let versao = 0;
  const cache = new WeakMap();
  const emitir = (tipo, dado) => {
    if (tipo === 'leitura') versao += 1;
    ouvintes.forEach((fn) => { try { fn(tipo, dado); } catch (e) { console.error(e); } });
  };

  const disputaDe = (m) => String(m.itemId || 'sala');
  const apelidos = (disputa) => p().obter(`apelidos:${disputa}`, []) || [];

  /** Mensagem da sala -> { evento, nivel, motivo } (ou null para mensagens internas do robô). */
  function triar(m) {
    if (!m || ehInterna(m)) return null;
    const empresa = LH.repo?.empresaPerfil?.() || {};
    const chave = `${versao}|${usuario()}|${empresa.cnpj}|${empresa.razao}|${empresa.fantasia}`;
    const c = cache.get(m);
    if (c && c.chave === chave) return c.t;
    const disputa = disputaDe(m);
    const evento = ler().aplicar(D.adaptadores.eventoDaSala(m, disputa));
    const motivo = D.mensagens.motivoClassificacao(evento, D.adaptadores.identidadeDeEmpresa(empresa, apelidos(disputa)));
    const t = { evento, nivel: motivo.nivel, motivo };
    cache.set(m, { chave, t });
    return t;
  }

  const todas = () => vivo.mensagens().map((m) => ({ m, t: triar(m) })).filter((x) => x.t);

  function contadores(disputa) {
    const c = { criticos: 0, gerais: 0, naoLidos: 0 };
    for (const { m, t } of todas()) {
      if (disputa != null && disputaDe(m) !== String(disputa)) continue;
      if (ehLance(m)) continue;
      if (t.nivel === 'critico') c.criticos += 1;
      if (t.nivel === 'geral') c.gerais += 1;
      if (t.nivel !== 'lido') c.naoLidos += 1;
    }
    return c;
  }

  const prefs = () => p().obter('alertas:navegador', false);

  // Chegou mensagem: classifica e decide o alerta.
  vivo.ouvir((tipo, m) => {
    if (tipo !== 'chat') return;
    const t = triar(m);
    if (!t || t.nivel !== 'critico') return;
    // Reenviada na reconexão (modo real): histórico, marca como notificada sem tocar.
    const r = alerta().avaliar([{ id: t.evento.id, nivel: t.nivel }], { inicial: !!m.historico });
    if (r.novos) {
      emitir('critico', { m, ...t });
      if (prefs() && document.visibilityState !== 'visible') LH.notificar?.('Chamaram a sua empresa no pregão', m.texto.slice(0, 140));
    }
    if (!r.tocou && alerta().bloqueado()) emitir('som', 'bloqueado');
    // Chamada com prazo ("envie em 2 horas", "até 16:00"): sugere o prazo de envio da disputa.
    const quando = D.realinhada?.extrairPrazo(m.texto, new Date());
    if (quando && !m.historico) { prazos()?.sugerir(disputaDe(m), quando.toISOString(), m.texto); emitir('prazo', disputaDe(m)); }
  });

  // --- Prazo de envio (Fase 2 · Parte 6) -------------------------------------------------
  // TODO(integração): robo_pos_disputa.prazo; hoje fica neste navegador, por usuário.
  let prazosInst = null;
  let donoPrazos = null;
  const prazos = () => {
    if (!D.realinhada) return null;
    if (donoPrazos !== usuario() || !prazosInst) { donoPrazos = usuario(); prazosInst = D.realinhada.criarPrazos(p()); }
    return prazosInst;
  };
  // A cada 20 s: prazo confirmado que ficou crítico (< 30 min) ou venceu toca UMA vez
  // (mesmo anti-spam e botão de silenciar das mensagens).
  setInterval(() => {
    const todos = prazos()?.todos() || {};
    for (const [id, v] of Object.entries(todos)) {
      if (!v.confirmado) continue;
      const c = D.realinhada.contagemRegressiva(v.confirmado);
      if (c.nivel !== 'critico' && c.nivel !== 'vencido') continue;
      const r = alerta().avaliar([{ id: `prazo-${id}-${c.nivel}-${v.confirmado}`, nivel: 'critico' }]);
      if (r.novos) {
        const nome = vivo.item(id)?.descricao || 'disputa';
        LH.aviso(c.nivel === 'vencido' ? `Prazo de envio vencido · ${nome}` : `Prazo de envio: ${c.texto} · ${nome}`, 'perigo', 9000);
        if (prefs()) LH.notificar?.('Prazo de envio', `${c.texto} · ${nome}`);
        emitir('prazo', id);
      }
    }
  }, 20_000);
  // Mensagens que já estavam na sala quando a triagem começou: histórico, não toca.
  alerta().avaliar(todas().map(({ t }) => ({ id: t.evento.id, nivel: t.nivel })), { inicial: true });
  LH.somAlerta?.aoLiberar(() => emitir('som', 'liberado'));

  LH.roboTriagem = {
    ouvir(fn) { ouvintes.add(fn); return () => ouvintes.delete(fn); },
    triar,
    contadores,
    nivelDe: (disputa) => D.mensagens.nivelMaisAlto(contadores(disputa)),
    marcarLido(m) {
      const t = triar(m);
      if (t && ler().marcarComoLido(t.evento)) emitir('leitura', disputaDe(m));
    },
    /** Marca como lidas as mensagens da disputa (ou de todas, sem disputa). */
    marcarTodos(disputa = null) {
      const grupos = new Map();
      for (const { m, t } of todas()) {
        const d = disputaDe(m);
        if (disputa != null && d !== String(disputa)) continue;
        if (!grupos.has(d)) grupos.set(d, []);
        grupos.get(d).push(t.evento);
      }
      let n = 0;
      grupos.forEach((evs, d) => { n += ler().marcarTodosComoLidos(d, evs); });
      if (n) emitir('leitura', disputa);
      return n;
    },
    apelidos,
    /** Apelido da empresa nesta disputa ("fornecedor 06"). Vazio apaga. */
    salvarApelido(disputa, texto) {
      const lista = String(texto || '').split(/[,;]/).map((s) => s.trim()).filter(Boolean).slice(0, 5);
      p().salvar(`apelidos:${disputa}`, lista);
      emitir('leitura', String(disputa));
    },
    /** Prazos de envio por disputa: obter, sugerir, confirmar, remover. */
    prazos: {
      obter: (id) => prazos()?.obter(String(id)) || null,
      confirmar(id, iso, origem) { const v = prazos().confirmar(String(id), iso, origem); emitir('prazo', String(id)); return v; },
      remover(id) { prazos()?.remover(String(id)); emitir('prazo', String(id)); },
    },
    som: {
      silenciado: () => alerta().silenciado(),
      alternar: () => { const s = alerta().alternarSilencio(); emitir('som', s ? 'silenciado' : 'ligado'); return s; },
      bloqueado: () => alerta().bloqueado() || !(LH.somAlerta?.liberado() ?? false),
    },
    navegador: {
      ativo: () => !!prefs() && typeof Notification !== 'undefined' && Notification.permission === 'granted',
      /** Liga/desliga a notificação do navegador. Só pede permissão ao ligar. */
      async alternar() {
        if (prefs()) { p().salvar('alertas:navegador', false); return false; }
        if (typeof Notification === 'undefined') return false;
        const perm = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
        const ok = perm === 'granted';
        p().salvar('alertas:navegador', ok);
        return ok;
      },
    },
  };
}());
