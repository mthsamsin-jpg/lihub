// Central de Disputas — nova tela do Robô Turbo 2.0 (painel + sala de disputa ao vivo).
// Visual inspirado na análise da plataforma concorrente, reescrito para o LicitaHub.
// Lê os itens reais do robô (LH.repo.roboItens); sem itens, mostra uma demonstração rotulada.
// O feed ao vivo real (auction_live_bids via Realtime) já existe em robo-real.js e entra
// numa próxima etapa; aqui o SIMULADOR deixa testar todos os estados na hora.
(function () {
  'use strict';
  LH.vistas = LH.vistas || {};

  const brl = (v) => (v == null ? '—' : 'R$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const hora = () => new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const STATUS = {
    ativa: { rotulo: 'Em disputa', classe: 'b-ativa' },
    prorrogacao: { rotulo: 'Prorrogação automática', classe: 'b-prorrog' },
    aguardando: { rotulo: 'Aguardando início', classe: 'b-aguardando' },
    encerrada: { rotulo: 'Encerrada', classe: 'b-encerrada' },
  };
  const nomePortal = (p) => (LH.portaisRobo && LH.portaisRobo[p] && LH.portaisRobo[p].nome) || (p ? String(p).toUpperCase() : '—');

  // ----- Demonstração (quando não há itens reais) -----
  function demo() {
    return [
      {
        id: 'demo1', proc: 'Pregão 90/2026', org: 'Prefeitura de Ribeirão Preto · SP', demo: true,
        item: 'Item 1 · Notebook 15,6" i5, 16 GB, SSD 512 GB', unidade: 'unidade', quantidade: 30,
        status: 'prorrogacao', teto: 4890, piso: 4150, decremento: 1.00,
        melhorLance: 4312, melhorAutor: 'FORNEC. 07', meuLance: 4311, liderando: true, segundos: 42, prorrogando: true, robo: 'lances',
        eventos: [
          { t: 'lance', who: 'FORNEC. 07', val: 4312, min: 3 }, { t: 'lance', who: 'nos', val: 4311, min: 3 },
          { t: 'decisao', who: 'Robô', txt: 'Em 1º lugar com R$ 4.311,00: aguardando alguém cobrir para responder.', min: 2 },
          { t: 'mensagem', who: 'Pregoeiro', txt: 'Lote em prorrogação automática nos 2 min finais.', min: 1 },
        ],
      },
      {
        id: 'demo2', proc: 'Pregão 58/2026', org: 'Município de Macuco · RJ', demo: true,
        item: 'Item 3 · Monitor 24" Full HD IPS', unidade: 'unidade', quantidade: 120,
        status: 'ativa', teto: 1180, piso: 990, decremento: 0.50,
        melhorLance: 1024.5, melhorAutor: 'FORNEC. 03', meuLance: 1031, liderando: false, segundos: 268, prorrogando: false, robo: 'lances',
        eventos: [
          { t: 'lance', who: 'nos', val: 1031, min: 5 }, { t: 'lance', who: 'FORNEC. 03', val: 1024.5, min: 2 },
          { t: 'decisao', who: 'Robô', txt: 'Fui coberto por R$ 1.024,50. Vou cobrir respeitando o piso de R$ 990,00.', min: 1 },
        ],
      },
      {
        id: 'demo3', proc: 'Pregão 44/2026', org: 'Município de Jales · SP', demo: true,
        item: 'Item 2 · Cadeira de escritório ergonômica', unidade: 'unidade', quantidade: 60,
        status: 'aguardando', teto: 920, piso: 760, decremento: 1.00,
        melhorLance: null, melhorAutor: null, meuLance: null, liderando: null, segundos: 0, prorrogando: false, inicioEm: 'amanhã, 09:00', robo: 'monitorar',
        eventos: [{ t: 'mensagem', who: 'Sistema', txt: 'Proposta registrada. A disputa começa amanhã às 09:00.', min: 0 }],
      },
      {
        id: 'demo4', proc: 'Pregão 12/2026', org: 'Prefeitura de Bariri · SP', demo: true,
        item: 'Item 5 · Impressora multifuncional laser', unidade: 'unidade', quantidade: 15,
        status: 'encerrada', teto: 2400, piso: 1980, decremento: 1.00,
        melhorLance: 2015, melhorAutor: 'nos', meuLance: 2015, liderando: true, venceu: true, segundos: 0, prorrogando: false, robo: 'lances',
        eventos: [
          { t: 'lance', who: 'FORNEC. 09', val: 2040, min: 9 }, { t: 'lance', who: 'nos', val: 2015, min: 8 },
          { t: 'mensagem', who: 'Pregoeiro', txt: 'Item encerrado. Arrematante em 1º lugar. Habilitação a seguir.', min: 1 },
        ],
      },
    ];
  }

  // Item real do robô -> cartão de disputa (mapeamento aproximado; a disputa ao vivo real
  // vem da sessão). bid_status: idle | running | paused | stopped_at_floor.
  function doItemReal(i) {
    const st = i.status === 'running' || i.status === 'paused' || i.status === 'stopped_at_floor' ? 'ativa' : (i.pregaoRef ? 'aguardando' : 'aguardando');
    const lider = i.nossoLance != null && i.melhorLance != null ? i.nossoLance <= i.melhorLance : null;
    return {
      id: i.id, proc: i.pregaoRef ? 'Pregão ' + i.pregaoRef : (i.descricao || 'Item do robô').slice(0, 40),
      org: nomePortal(i.plataforma), item: i.descricao || '—', unidade: 'unidade', quantidade: i.quantidade || 1,
      status: st, teto: i.teto, piso: i.piso, decremento: i.decremento || 0.01,
      melhorLance: i.melhorLance ?? null, melhorAutor: i.melhorLance != null ? '—' : null,
      meuLance: i.nossoLance ?? null, liderando: lider, segundos: 0, prorrogando: false,
      robo: 'lances', eventos: [], real: true,
    };
  }

  // Estilos da tela (injetados uma vez). Escopados em #cd-app; seguem o tema do app.
  const CSS = `
  #cd-app{--cd-surface:#fff;--cd-surface2:#f4f6fa;--cd-border:#dde3ec;--cd-fg:#121826;--cd-dim:#5a6578;--cd-faint:#8b95a7;--cd-accent:#0a66c2;--cd-accent-soft:#e4effb;--cd-ok:#0a8f52;--cd-ok-soft:#e0f3e9;--cd-warn:#c47a04;--cd-warn-soft:#fbf0d9;--cd-crit:#cc2f3b;--cd-crit-soft:#fbe4e6;--cd-robo:#7a3fb8;--cd-robo-soft:#efe6f8;--cd-shadow:0 1px 2px rgba(18,24,38,.06),0 6px 20px rgba(18,24,38,.06);--cd-radius:14px}
  @media (prefers-color-scheme:dark){:root:not([data-theme="light"]) #cd-app{--cd-surface:#151a24;--cd-surface2:#1b212d;--cd-border:#2a3140;--cd-fg:#eaeef6;--cd-dim:#a3adbf;--cd-faint:#6f7a8d;--cd-accent:#4f9be8;--cd-accent-soft:#15283c;--cd-ok:#3fc07f;--cd-ok-soft:#10281d;--cd-warn:#e0a942;--cd-warn-soft:#2e2512;--cd-crit:#f0616d;--cd-crit-soft:#2e161a;--cd-robo:#b98ae6;--cd-robo-soft:#241832;--cd-shadow:0 1px 2px rgba(0,0,0,.3),0 6px 20px rgba(0,0,0,.35)}}
  :root[data-theme="dark"] #cd-app{--cd-surface:#151a24;--cd-surface2:#1b212d;--cd-border:#2a3140;--cd-fg:#eaeef6;--cd-dim:#a3adbf;--cd-faint:#6f7a8d;--cd-accent:#4f9be8;--cd-accent-soft:#15283c;--cd-ok:#3fc07f;--cd-ok-soft:#10281d;--cd-warn:#e0a942;--cd-warn-soft:#2e2512;--cd-crit:#f0616d;--cd-crit-soft:#2e161a;--cd-robo:#b98ae6;--cd-robo-soft:#241832;--cd-shadow:0 1px 2px rgba(0,0,0,.3),0 6px 20px rgba(0,0,0,.35)}
  #cd-app{color:var(--cd-fg)}
  #cd-app .num{font-variant-numeric:tabular-nums}
  #cd-app .cd-demo-nota{background:var(--cd-warn-soft);color:var(--cd-warn);border:1px solid color-mix(in srgb,var(--cd-warn) 30%,transparent);border-radius:10px;padding:10px 14px;font-size:13px;font-weight:600;margin-bottom:16px;display:flex;gap:9px;align-items:center}
  #cd-app .cd-main{display:grid;grid-template-columns:minmax(290px,350px) 1fr;gap:18px;align-items:start}
  @media (max-width:900px){#cd-app .cd-main{grid-template-columns:1fr}}
  #cd-app .cd-panel,#cd-app .cd-card{background:var(--cd-surface);border:1px solid var(--cd-border);border-radius:var(--cd-radius);box-shadow:var(--cd-shadow)}
  #cd-app .cd-panel{overflow:hidden}
  #cd-app .cd-ph{padding:16px;border-bottom:1px solid var(--cd-border)}
  #cd-app .cd-ph h2{font-size:16px;margin:0;display:flex;justify-content:space-between;align-items:center}
  #cd-app .cd-ph .count{font-size:12px;font-weight:600;color:var(--cd-dim);background:var(--cd-surface2);padding:2px 9px;border-radius:999px}
  #cd-app .cd-search{margin-top:12px}
  #cd-app .cd-search input{width:100%;padding:10px 12px;border:1px solid var(--cd-border);border-radius:10px;background:var(--cd-surface2);color:var(--cd-fg);font:inherit;font-size:14px}
  #cd-app .cd-filters{display:flex;flex-wrap:wrap;gap:7px;margin-top:12px}
  #cd-app .cd-chip{font:inherit;font-size:12.5px;font-weight:600;padding:6px 11px;border-radius:999px;border:1px solid var(--cd-border);background:var(--cd-surface);color:var(--cd-dim);cursor:pointer}
  #cd-app .cd-chip[aria-pressed="true"]{background:var(--cd-accent);border-color:var(--cd-accent);color:#fff}
  #cd-app .cd-list{max-height:min(70vh,720px);overflow-y:auto}
  #cd-app .cd-ditem{width:100%;text-align:left;background:none;border:none;border-bottom:1px solid var(--cd-border);padding:13px 16px;display:grid;gap:7px;color:inherit;cursor:pointer;font:inherit}
  #cd-app .cd-ditem:hover{background:var(--cd-surface2)}
  #cd-app .cd-ditem[aria-current="true"]{background:var(--cd-accent-soft);box-shadow:inset 3px 0 0 var(--cd-accent)}
  #cd-app .cd-dtop{display:flex;justify-content:space-between;gap:8px;align-items:center}
  #cd-app .cd-dtop .proc{font-weight:600;font-size:13.5px}
  #cd-app .cd-dorg{font-size:12.5px;color:var(--cd-dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #cd-app .cd-dbot{display:flex;justify-content:space-between;gap:8px;font-size:12px;color:var(--cd-dim)}
  #cd-app .cd-dbot b{color:var(--cd-fg)}
  #cd-app .badge{font-size:11px;font-weight:700;padding:3px 8px;border-radius:999px;text-transform:uppercase;letter-spacing:.02em;display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
  #cd-app .badge::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
  #cd-app .b-ativa{color:var(--cd-ok);background:var(--cd-ok-soft)}
  #cd-app .b-prorrog{color:var(--cd-warn);background:var(--cd-warn-soft)}
  #cd-app .b-prorrog::before{animation:cdpulse 1.1s infinite}
  @keyframes cdpulse{50%{opacity:.25}}
  #cd-app .b-aguardando{color:var(--cd-accent);background:var(--cd-accent-soft)}
  #cd-app .b-encerrada{color:var(--cd-dim);background:var(--cd-surface2)}
  #cd-app .cd-room{display:grid;gap:16px}
  #cd-app .cd-rhead{padding:18px;display:grid;gap:14px}
  #cd-app .cd-rtop{display:flex;justify-content:space-between;gap:14px;flex-wrap:wrap}
  #cd-app .cd-rproc{display:grid;gap:3px;min-width:0}
  #cd-app .cd-rproc h1{font-size:20px;margin:0}
  #cd-app .cd-rproc .org{color:var(--cd-dim);font-size:13.5px}
  #cd-app .cd-rproc .lote{font-size:13px;margin-top:3px}
  #cd-app .cd-rproc .lote b{color:var(--cd-accent)}
  #cd-app .cd-clock{text-align:right;display:grid;gap:6px;justify-items:end}
  #cd-app .cd-clock .fase{font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.03em}
  #cd-app .cd-timer{font-size:34px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1}
  #cd-app .cd-timer.low{color:var(--cd-crit)}
  #cd-app .cd-timer.prorrog{color:var(--cd-warn)}
  #cd-app .cd-clock .hint{font-size:11.5px;color:var(--cd-dim)}
  #cd-app .cd-prorrog{display:none;align-items:center;gap:10px;background:var(--cd-warn-soft);color:var(--cd-warn);border:1px solid color-mix(in srgb,var(--cd-warn) 35%,transparent);border-radius:10px;padding:10px 14px;font-size:13px;font-weight:600}
  #cd-app .cd-prorrog.show{display:flex}
  #cd-app .cd-metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:1px;background:var(--cd-border);border-top:1px solid var(--cd-border);border-bottom:1px solid var(--cd-border)}
  @media (max-width:560px){#cd-app .cd-metrics{grid-template-columns:repeat(2,1fr)}}
  #cd-app .cd-metric{background:var(--cd-surface);padding:14px 16px;display:grid;gap:4px}
  #cd-app .cd-metric .k{font-size:11.5px;color:var(--cd-dim);text-transform:uppercase;letter-spacing:.03em;font-weight:600}
  #cd-app .cd-metric .v{font-size:21px;font-weight:700;font-variant-numeric:tabular-nums}
  #cd-app .cd-metric .sub{font-size:11.5px;color:var(--cd-faint)}
  #cd-app .cd-metric.me .v{color:var(--cd-accent)}
  #cd-app .cd-metric.lider .v{color:var(--cd-ok)}
  #cd-app .cd-stripe{padding:11px 18px;font-size:13px;font-weight:600;display:flex;gap:9px;align-items:center}
  #cd-app .cd-stripe.lider{background:var(--cd-ok-soft);color:var(--cd-ok)}
  #cd-app .cd-stripe.fora{background:var(--cd-crit-soft);color:var(--cd-crit)}
  #cd-app .cd-stripe.neutro{background:var(--cd-surface2);color:var(--cd-dim)}
  #cd-app .cd-bid{padding:18px;display:grid;gap:13px}
  #cd-app .cd-bid h3{font-size:13px;text-transform:uppercase;letter-spacing:.03em;color:var(--cd-dim);font-weight:700;margin:0}
  #cd-app .cd-bidrow{display:flex;gap:10px;flex-wrap:wrap}
  #cd-app .cd-bidin{flex:1 1 180px;min-width:0;position:relative;display:flex;align-items:center}
  #cd-app .cd-bidin .cur{position:absolute;left:13px;color:var(--cd-dim);font-weight:600}
  #cd-app .cd-bidin input{width:100%;padding:13px 13px 13px 38px;font-size:20px;font-variant-numeric:tabular-nums;border:1.5px solid var(--cd-border);border-radius:11px;background:var(--cd-surface2);color:var(--cd-fg);font-weight:700;font-family:inherit}
  #cd-app .cd-bidin input:focus{border-color:var(--cd-accent);outline:none;background:var(--cd-surface)}
  #cd-app .cd-bidin.invalid input{border-color:var(--cd-crit);background:var(--cd-crit-soft)}
  #cd-app .cd-send{flex:0 0 auto;padding:0 22px;border:none;border-radius:11px;background:var(--cd-accent);color:#fff;font-weight:700;font-size:15px;cursor:pointer;font-family:inherit}
  #cd-app .cd-send:disabled{opacity:.5;cursor:not-allowed}
  #cd-app .cd-send.ok{background:var(--cd-ok)}
  #cd-app .cd-quick{display:flex;gap:8px;flex-wrap:wrap}
  #cd-app .cd-quick button{background:var(--cd-surface2);border:1px solid var(--cd-border);color:var(--cd-fg);padding:8px 13px;border-radius:9px;font-size:13px;font-weight:600;cursor:pointer;font-variant-numeric:tabular-nums;font-family:inherit}
  #cd-app .cd-quick button:hover{border-color:var(--cd-accent);color:var(--cd-accent)}
  #cd-app .cd-bidmsg{font-size:12.5px;min-height:17px}
  #cd-app .cd-bidmsg.err{color:var(--cd-crit);font-weight:600}
  #cd-app .cd-bidmsg.hint{color:var(--cd-dim)}
  #cd-app .cd-limits{display:flex;gap:16px;font-size:12px;color:var(--cd-dim);flex-wrap:wrap}
  #cd-app .cd-limits b{color:var(--cd-fg);font-variant-numeric:tabular-nums}
  #cd-app .cd-robo{padding:14px 18px;display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:var(--cd-robo-soft);border-radius:0 0 var(--cd-radius) var(--cd-radius)}
  #cd-app .cd-robo .ico{width:34px;height:34px;border-radius:9px;background:var(--cd-robo);color:#fff;display:grid;place-items:center;flex:none;font-weight:700}
  #cd-app .cd-robo .txt{font-size:12.5px;color:var(--cd-dim);flex:1 1 200px;min-width:0}
  #cd-app .cd-robo .txt b{color:var(--cd-fg)}
  #cd-app .cd-switch{display:inline-flex;background:var(--cd-surface);border:1px solid var(--cd-border);border-radius:9px;padding:3px;gap:3px}
  #cd-app .cd-switch button{border:none;background:none;color:var(--cd-dim);font-size:12.5px;font-weight:700;padding:6px 12px;border-radius:7px;cursor:pointer;font-family:inherit}
  #cd-app .cd-switch button[aria-pressed="true"]{background:var(--cd-robo);color:#fff}
  #cd-app .cd-fhead{display:flex;align-items:center;gap:10px;padding:14px 18px;border-bottom:1px solid var(--cd-border)}
  #cd-app .cd-fhead h3{font-size:15px;margin:0}
  #cd-app .cd-fhead .live{margin-left:auto;font-size:11px;font-weight:700;color:var(--cd-crit);text-transform:uppercase}
  #cd-app .cd-feed{max-height:420px;overflow-y:auto;padding:8px 0;display:flex;flex-direction:column-reverse}
  #cd-app .cd-ev{padding:9px 18px;display:grid;grid-template-columns:auto 1fr auto;gap:10px;align-items:baseline;font-size:13.5px;border-left:3px solid transparent}
  #cd-app .cd-ev .who{font-weight:600}
  #cd-app .cd-ev .val{font-variant-numeric:tabular-nums;font-weight:700;white-space:nowrap}
  #cd-app .cd-ev .time{font-size:11px;color:var(--cd-faint);font-variant-numeric:tabular-nums}
  #cd-app .cd-ev.nos{border-left-color:var(--cd-accent);background:var(--cd-accent-soft)}
  #cd-app .cd-ev.nos .who{color:var(--cd-accent)}
  #cd-app .cd-ev.decisao{border-left-color:var(--cd-robo);background:var(--cd-robo-soft)}
  #cd-app .cd-ev.decisao .who{color:var(--cd-robo)}
  #cd-app .cd-ev.alerta{border-left-color:var(--cd-warn)}
  #cd-app .cd-ev.alerta .who{color:var(--cd-warn)}
  #cd-app .cd-ev.mensagem{border-left-color:var(--cd-faint);background:var(--cd-surface2)}
  #cd-app .cd-ev.mensagem .who{color:var(--cd-dim)}
  #cd-app .cd-ev .txt{grid-column:2/-1;color:var(--cd-dim);font-size:12.5px}
  #cd-app .cd-ev.novo{animation:cdslide .4s ease}
  @keyframes cdslide{from{opacity:0;transform:translateY(-6px)}}
  #cd-app .cd-sim{background:var(--cd-surface2);border:1px dashed var(--cd-border);border-radius:var(--cd-radius);padding:14px 16px}
  #cd-app .cd-sim h3{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--cd-dim);margin:0 0 10px}
  #cd-app .cd-simrow{display:flex;gap:8px;flex-wrap:wrap}
  #cd-app .cd-simrow button{background:var(--cd-surface);border:1px solid var(--cd-border);color:var(--cd-fg);padding:8px 13px;border-radius:9px;font-size:12.5px;font-weight:600;cursor:pointer;font-family:inherit}
  #cd-app .cd-simrow button.on{background:var(--cd-accent);border-color:var(--cd-accent);color:#fff}
  #cd-app .cd-empty{padding:50px 20px;text-align:center;color:var(--cd-dim)}
  @media (prefers-reduced-motion:reduce){#cd-app *{animation:none!important}}
  `;

  function injetarCss() {
    if (document.getElementById('cd-estilos')) return;
    const s = document.createElement('style');
    s.id = 'cd-estilos'; s.textContent = CSS;
    document.head.appendChild(s);
  }

  LH.vistas.disputas = {
    titulo: 'Central de Disputas',
    trilha: 'Robô Turbo 2.0 / Central de Disputas',
    render: () => `${LH.cabecalho ? LH.cabecalho({ titulo: 'Central de Disputas', texto: 'Acompanhe e dispute os seus pregões em tempo real.' }) : '<h1>Central de Disputas</h1>'}
      <div id="cd-app">${LH.carregando ? LH.carregando('Carregando disputas...') : 'Carregando...'}</div>`,

    montar(raiz) {
      injetarCss();
      const app = raiz.querySelector('#cd-app');
      let disputas = [];
      let filtro = 'todas', busca = '', selId = null;
      let timer = null, simBids = null;

      Promise.resolve(LH.repo && LH.repo.roboItens ? LH.repo.roboItens() : []).then((itens) => {
        const reais = (itens || []).map(doItemReal);
        disputas = reais.length ? reais : demo();
        selId = disputas[0] && disputas[0].id;
        montarTela(!reais.length);
      }).catch(() => { disputas = demo(); selId = disputas[0].id; montarTela(true); });

      const filtros = [['todas', 'Todas'], ['ativa', 'Em disputa'], ['prorrogacao', 'Prorrogação'], ['aguardando', 'Agendadas'], ['encerrada', 'Encerradas']];

      function montarTela(ehDemo) {
        app.innerHTML = `${ehDemo ? '<div class="cd-demo-nota">⚠ Demonstração: você ainda não tem itens no Robô Turbo 2.0. Cadastre um item para ver os seus pregões reais aqui.</div>' : ''}
          <div class="cd-main">
            <section class="cd-panel" aria-label="Painel de disputas">
              <div class="cd-ph">
                <h2>Minhas Disputas <span class="count" id="cd-count"></span></h2>
                <div class="cd-search"><input id="cd-busca" type="search" placeholder="Buscar por órgão, nº ou item…" aria-label="Buscar"></div>
                <div class="cd-filters" id="cd-filtros" role="group" aria-label="Filtrar por status"></div>
              </div>
              <div class="cd-list" id="cd-lista"></div>
            </section>
            <section class="cd-room" id="cd-room" aria-live="polite"></section>
          </div>`;
        app.querySelector('#cd-busca').oninput = (e) => { busca = e.target.value; renderLista(); };
        renderFiltros(); renderLista(); renderSala();
      }

      function renderFiltros() {
        const el = app.querySelector('#cd-filtros'); if (!el) return;
        el.innerHTML = filtros.map(([k, lbl]) => {
          const n = k === 'todas' ? disputas.length : disputas.filter((d) => d.status === k).length;
          return `<button class="cd-chip" data-f="${k}" aria-pressed="${filtro === k}">${lbl} ${n}</button>`;
        }).join('');
        el.querySelectorAll('.cd-chip').forEach((b) => { b.onclick = () => { filtro = b.dataset.f; renderFiltros(); renderLista(); }; });
      }

      function visiveis() {
        const q = busca.trim().toLowerCase();
        return disputas.filter((d) => (filtro === 'todas' || d.status === filtro)
          && (!q || (d.proc + ' ' + d.org + ' ' + d.item).toLowerCase().includes(q)));
      }
      function posTxt(d) {
        if (d.status === 'aguardando') return 'Inicia ' + (d.inicioEm || 'em breve');
        if (d.status === 'encerrada') return d.venceu ? 'Arrematado em 1º' : 'Encerrado';
        return d.liderando ? 'Você em <b>1º lugar</b>' : (d.liderando === false ? 'Você <b>fora</b> do 1º' : 'Aguardando lances');
      }
      function renderLista() {
        const arr = visiveis();
        app.querySelector('#cd-count').textContent = arr.length;
        const el = app.querySelector('#cd-lista');
        if (!arr.length) { el.innerHTML = '<div class="cd-empty">Nenhuma disputa encontrada.</div>'; return; }
        el.innerHTML = arr.map((d) => {
          const s = STATUS[d.status];
          return `<button class="cd-ditem" data-id="${d.id}" aria-current="${d.id === selId}">
            <div class="cd-dtop"><span class="proc">${esc(d.proc)}</span><span class="badge ${s.classe}">${s.rotulo}</span></div>
            <div class="cd-dorg">${esc(d.org)}</div>
            <div class="cd-dbot"><span>${posTxt(d)}</span><span>${d.melhorLance != null ? 'Melhor ' + brl(d.melhorLance) : '—'}</span></div>
          </button>`;
        }).join('');
        el.querySelectorAll('.cd-ditem').forEach((b) => { b.onclick = () => { selId = b.dataset.id; pararSim(); renderLista(); renderSala(); }; });
      }

      function atual() { return disputas.find((d) => d.id === selId); }

      function renderSala() {
        const d = atual(); const room = app.querySelector('#cd-room'); if (!room) return;
        if (timer) { clearInterval(timer); timer = null; }
        if (!d) { room.innerHTML = '<div class="cd-card cd-empty">Selecione uma disputa.</div>'; return; }
        const s = STATUS[d.status];
        const ativa = d.status === 'ativa' || d.status === 'prorrogacao';
        const faseCor = d.status === 'prorrogacao' ? 'var(--cd-warn)' : d.status === 'encerrada' ? 'var(--cd-dim)' : d.status === 'aguardando' ? 'var(--cd-accent)' : 'var(--cd-ok)';
        room.innerHTML = `
          <div class="cd-card cd-rhead">
            <div class="cd-rtop">
              <div class="cd-rproc"><h1>${esc(d.proc)}</h1><div class="org">${esc(d.org)}</div><div class="lote">${esc(d.item)} · <b>${d.quantidade} ${d.unidade}${d.quantidade > 1 ? 's' : ''}</b></div></div>
              <div class="cd-clock"><span class="fase" style="color:${faseCor}">${s.rotulo}</span>
                <span class="cd-timer num" id="cd-timer">${ativa ? fmt(d.segundos) : (d.status === 'aguardando' ? '—' : '00:00')}</span>
                <span class="hint" id="cd-hint">${ativa ? 'tempo restante da etapa' : d.status === 'aguardando' ? 'início ' + (d.inicioEm || 'a definir') : 'disputa finalizada'}</span></div>
            </div>
            <div class="cd-prorrog ${d.status === 'prorrogacao' ? 'show' : ''}">⏱ Prorrogação automática: cada novo lance nos minutos finais reabre o cronômetro.</div>
          </div>
          <div class="cd-card">
            <div class="cd-metrics">
              <div class="cd-metric lider"><span class="k">Melhor lance</span><span class="v">${brl(d.melhorLance)}</span><span class="sub">${d.melhorAutor ? (d.melhorAutor === 'nos' ? 'você' : d.melhorAutor) : 'sem lances'}</span></div>
              <div class="cd-metric me"><span class="k">Meu último lance</span><span class="v">${brl(d.meuLance)}</span><span class="sub">${d.meuLance != null ? 'robô' : '—'}</span></div>
              <div class="cd-metric"><span class="k">Intervalo mínimo</span><span class="v">${brl(d.decremento)}</span><span class="sub">decremento</span></div>
              <div class="cd-metric"><span class="k">Quantidade</span><span class="v num">${d.quantidade}</span><span class="sub">${d.unidade}${d.quantidade > 1 ? 's' : ''}</span></div>
            </div>
            ${stripe(d)}
            ${ativa ? bidHtml(d) : ''}
            ${roboHtml(d)}
          </div>
          <div class="cd-card">
            <div class="cd-fhead"><h3>Lances e mensagens</h3>${ativa ? '<span class="live">● ao vivo</span>' : ''}</div>
            <div class="cd-feed" id="cd-feed"></div>
          </div>
          ${simHtml(d)}`;
        renderFeed(d);
        if (ativa) relogio(d);
        ligarBid(d); ligarSim(d);
      }

      function stripe(d) {
        if (d.status === 'aguardando') return '<div class="cd-stripe neutro">⏳ Proposta registrada. O robô entra sozinho no início da disputa.</div>';
        if (d.status === 'encerrada') return d.venceu ? `<div class="cd-stripe lider">✓ Arrematado em 1º lugar por ${brl(d.meuLance)}.</div>` : '<div class="cd-stripe fora">Disputa encerrada. Você não arrematou.</div>';
        return d.liderando ? `<div class="cd-stripe lider" id="cd-stripe">▲ Você está em 1º lugar por ${brl(d.meuLance)}.</div>` : `<div class="cd-stripe fora" id="cd-stripe">▼ Você foi coberto. Melhor lance: ${brl(d.melhorLance)}.</div>`;
      }
      function bidHtml(d) {
        return `<div class="cd-bid"><h3>Enviar lance manual</h3>
          <div class="cd-bidrow"><div class="cd-bidin" id="cd-bw"><span class="cur">R$</span><input id="cd-bi" type="text" inputmode="decimal" autocomplete="off" aria-label="Valor do lance"></div>
          <button class="cd-send" id="cd-bs">Enviar lance</button></div>
          <div class="cd-quick" id="cd-quick"><button data-op="dec1">− ${brl(d.decremento)}</button><button data-op="dec5">− ${brl(d.decremento * 5)}</button><button data-op="pct1">− 1% do melhor</button><button data-op="cobrir">Cobrir melhor</button></div>
          <div class="cd-bidmsg hint" id="cd-bm"></div>
          <div class="cd-limits"><span>Piso: <b>${brl(d.piso)}</b></span><span>Teto: <b>${brl(d.teto)}</b></span><span>O robô nunca passa desses limites.</span></div></div>`;
      }
      function roboHtml(d) {
        const ml = d.robo === 'lances';
        return `<div class="cd-robo"><div class="ico">◆</div><div class="txt">Robô Turbo <b>${ml ? 'dando lances' : 'só monitorando'}</b> — cobre por ${brl(d.decremento)}, entre ${brl(d.piso)} e ${brl(d.teto)}.</div>
          <div class="cd-switch" role="group" aria-label="Modo do robô"><button data-modo="monitorar" aria-pressed="${!ml}">Monitorar</button><button data-modo="lances" aria-pressed="${ml}">Dar lances</button></div></div>`;
      }
      function simHtml(d) {
        if (d.status === 'encerrada' || d.status === 'aguardando') return '';
        return `<div class="cd-sim"><h3>⚙ Simulador (para testar os estados ao vivo)</h3>
          <div class="cd-simrow" id="cd-sim"><button data-sim="auto">▶ Lances automáticos</button><button data-sim="cobrir">Concorrente me cobre</button><button data-sim="prorrog">Forçar prorrogação</button><button data-sim="encerrar">Encerrar</button></div></div>`;
      }

      function renderFeed(d) { const f = app.querySelector('#cd-feed'); if (f) f.innerHTML = d.eventos.map((e) => evHtml(e)).join(''); }
      function evHtml(e, novo) {
        const cls = e.t === 'lance' ? (e.who === 'nos' ? 'lance nos' : 'lance') : e.t;
        const quando = e.hora || (e.min != null ? `há ${e.min} min` : hora());
        if (e.t === 'lance') return `<div class="cd-ev ${cls} ${novo ? 'novo' : ''}"><span class="who">${e.who === 'nos' ? 'Você (robô)' : esc(e.who)}</span><span></span><span class="val">${brl(e.val)}</span><span class="time">${quando}</span></div>`;
        const who = e.t === 'decisao' ? 'Robô · decisão' : esc(e.who);
        return `<div class="cd-ev ${cls} ${novo ? 'novo' : ''}"><span class="who">${who}</span><span class="time" style="grid-column:3">${quando}</span><span class="txt">${esc(e.txt)}</span></div>`;
      }
      function addEv(d, e) { d.eventos.push(e); const f = app.querySelector('#cd-feed'); if (f) f.insertAdjacentHTML('afterbegin', evHtml(e, true)); }

      function fmt(s) { s = Math.max(0, s | 0); return String((s / 60) | 0).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); }
      function relogio(d) {
        const el = app.querySelector('#cd-timer');
        el && el.classList.toggle('prorrog', d.prorrogando);
        timer = setInterval(() => {
          d.segundos = Math.max(0, d.segundos - 1);
          if (el) { el.textContent = fmt(d.segundos); el.classList.toggle('low', d.segundos <= 15 && !d.prorrogando); }
          if (d.segundos <= 0) { clearInterval(timer); timer = null; const h = app.querySelector('#cd-hint'); if (h) h.textContent = 'etapa encerrada'; }
        }, 1000);
      }

      function parse(t) { const n = parseFloat(String(t).replace(/\./g, '').replace(',', '.').replace(/[^\d.]/g, '')); return Number.isFinite(n) ? n : null; }
      function ligarBid(d) {
        const input = app.querySelector('#cd-bi'); if (!input) return;
        const wrap = app.querySelector('#cd-bw'), msg = app.querySelector('#cd-bm'), btn = app.querySelector('#cd-bs');
        input.value = Math.max(d.piso, +(d.melhorLance - d.decremento).toFixed(2)).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
        function validar() {
          const v = parse(input.value); let erro = null;
          if (v == null) erro = 'Informe um valor.';
          else if (v < d.piso) erro = `Abaixo do piso (${brl(d.piso)}). O robô bloqueia.`;
          else if (v > d.teto) erro = `Acima do teto (${brl(d.teto)}).`;
          else if (d.melhorLance != null && v >= d.melhorLance) erro = `Precisa cobrir por pelo menos ${brl(d.decremento)} (máx. ${brl(d.melhorLance - d.decremento)}).`;
          wrap.classList.toggle('invalid', !!erro); btn.disabled = !!erro;
          if (erro) { msg.className = 'cd-bidmsg err'; msg.textContent = erro; } else { msg.className = 'cd-bidmsg hint'; msg.textContent = `Pronto: ${brl(v)} — ${brl(d.melhorLance - v)} abaixo do melhor.`; }
          return erro ? null : v;
        }
        input.oninput = validar;
        app.querySelector('#cd-quick').querySelectorAll('button').forEach((b) => { b.onclick = () => {
          const base = d.melhorLance; let v;
          if (b.dataset.op === 'dec1') v = base - d.decremento; else if (b.dataset.op === 'dec5') v = base - d.decremento * 5; else if (b.dataset.op === 'pct1') v = base * 0.99; else v = base - d.decremento;
          input.value = Math.max(d.piso, +v.toFixed(2)).toLocaleString('pt-BR', { minimumFractionDigits: 2 }); validar();
        }; });
        btn.onclick = () => {
          const v = validar(); if (v == null) return;
          d.meuLance = v; d.melhorLance = v; d.melhorAutor = 'nos'; d.liderando = true;
          if (d.prorrogando) d.segundos += 60;
          addEv(d, { t: 'lance', who: 'nos', val: v, hora: hora() }); metricas(d);
          btn.classList.add('ok'); btn.textContent = '✓ Enviado'; LH.aviso && LH.aviso('Lance de ' + brl(v) + ' enviado.', 'sucesso');
          setTimeout(() => { btn.classList.remove('ok'); btn.textContent = 'Enviar lance'; }, 1400);
        };
        app.querySelectorAll('.cd-switch button').forEach((b) => { b.onclick = () => { d.robo = b.dataset.modo; renderSala(); LH.aviso && LH.aviso(d.robo === 'lances' ? 'Robô vai dar lances neste item.' : 'Robô só vai monitorar.'); }; });
        validar();
      }

      function metricas(d) {
        const vs = app.querySelectorAll('#cd-room .cd-metric .v');
        if (vs[0]) vs[0].textContent = brl(d.melhorLance);
        if (vs[1]) vs[1].textContent = brl(d.meuLance);
        const subs = app.querySelectorAll('#cd-room .cd-metric .sub');
        if (subs[0]) subs[0].textContent = d.melhorAutor === 'nos' ? 'você' : d.melhorAutor;
        const st = app.querySelector('#cd-stripe');
        if (st) { st.className = 'cd-stripe ' + (d.liderando ? 'lider' : 'fora'); st.innerHTML = d.liderando ? `▲ Você está em 1º lugar por ${brl(d.meuLance)}.` : `▼ Você foi coberto. Melhor lance: ${brl(d.melhorLance)}.`; }
        renderLista();
      }

      function pararSim() { if (simBids) { clearInterval(simBids); simBids = null; } }
      function ligarSim(d) {
        const row = app.querySelector('#cd-sim'); if (!row) return;
        row.querySelectorAll('button').forEach((b) => { b.onclick = () => {
          if (b.dataset.sim === 'auto') {
            if (simBids) { pararSim(); b.classList.remove('on'); b.textContent = '▶ Lances automáticos'; return; }
            b.classList.add('on'); b.textContent = '⏸ Parar'; simBids = setInterval(() => concorrente(d), 3200);
          } else if (b.dataset.sim === 'cobrir') concorrente(d);
          else if (b.dataset.sim === 'prorrog') { d.status = 'prorrogacao'; d.prorrogando = true; d.segundos = 60; renderFiltros(); renderLista(); renderSala(); LH.aviso && LH.aviso('Prorrogação automática ativada.'); }
          else if (b.dataset.sim === 'encerrar') encerrar(d);
        }; });
      }
      function concorrente(d) {
        if (d.status === 'encerrada') return;
        const nomes = ['FORNEC. 03', 'FORNEC. 07', 'FORNEC. 12', 'FORNEC. 21'];
        const base = d.melhorLance != null ? d.melhorLance : d.teto;
        let v = +(base - d.decremento * (1 + Math.floor(Math.random() * 4))).toFixed(2);
        if (v < d.piso) v = d.piso;
        const who = nomes[Math.floor(Math.random() * nomes.length)];
        d.melhorLance = v; d.melhorAutor = who; d.liderando = false;
        if (d.prorrogando) d.segundos += 60;
        addEv(d, { t: 'lance', who, val: v, hora: hora() }); metricas(d);
        if (d.robo === 'lances') {
          const alvo = Math.max(d.piso, +(v - d.decremento).toFixed(2));
          setTimeout(() => {
            if (alvo >= v) { addEv(d, { t: 'decisao', who: 'Robô', txt: `Não dá para cobrir ${brl(v)} sem furar o piso de ${brl(d.piso)}. Robô parado por segurança.`, hora: hora() }); LH.aviso && LH.aviso('Robô parou no piso.', 'perigo'); return; }
            d.meuLance = alvo; d.melhorLance = alvo; d.melhorAutor = 'nos'; d.liderando = true;
            if (d.prorrogando) d.segundos += 60;
            addEv(d, { t: 'decisao', who: 'Robô', txt: `Fui coberto por ${brl(v)}. Cobri para ${brl(alvo)} (acima do piso de ${brl(d.piso)}).`, hora: hora() });
            addEv(d, { t: 'lance', who: 'nos', val: alvo, hora: hora() }); metricas(d);
          }, 900);
        } else {
          setTimeout(() => addEv(d, { t: 'decisao', who: 'Robô', txt: `Só monitorando: registrei o lance de ${who}, mas não vou responder.`, hora: hora() }), 600);
        }
      }
      function encerrar(d) {
        pararSim(); d.status = 'encerrada'; d.prorrogando = false; d.segundos = 0; d.venceu = d.liderando;
        addEv(d, { t: 'mensagem', who: 'Pregoeiro', txt: d.venceu ? 'Item encerrado. Você arrematou em 1º lugar.' : 'Item encerrado.', hora: hora() });
        LH.aviso && LH.aviso(d.venceu ? 'Disputa encerrada — você venceu!' : 'Disputa encerrada.', d.venceu ? 'sucesso' : 'info');
        renderFiltros(); renderLista(); renderSala();
      }

      // Limpeza ao sair da view (o roteador chama a função devolvida).
      return () => { if (timer) clearInterval(timer); pararSim(); };
    },
  };
})();
