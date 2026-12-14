// Banner de cookies (LGPD). Nada opcional roda antes do "Aceitar".
// Scripts opcionais ficam como <script type="text/plain" data-categoria="analise|marketing|funcional">
// e só viram script de verdade depois do consentimento daquela categoria.
// Desligar: CONSENTIMENTO_COOKIES=0 no servidor (o banner some e NADA opcional carrega).
// Copyright (c) 2026 LicitaHub. Todos os direitos reservados. Software proprietário.
(function () {
  'use strict';
  var CHAVE = 'lh-consentimento';
  var VERSAO = '2026-12-14';
  var CATEGORIAS = [
    ['funcional', 'Funcionais', 'lembram suas preferências de tela'],
    ['analise', 'Análise', 'medem o uso do site'],
    ['marketing', 'Marketing', 'medem anúncios (ex.: Meta)'],
  ];
  var cfg = window.LH_CONFIG || {};
  var ligado = cfg.consentimentoCookies !== false;

  function ler() {
    try {
      var s = JSON.parse(localStorage.getItem(CHAVE) || 'null');
      return s && s.versao === VERSAO ? s : null;
    } catch (e) { return null; }
  }

  function ativarScripts(cat) {
    var lista = document.querySelectorAll('script[type="text/plain"][data-categoria]');
    for (var i = 0; i < lista.length; i++) {
      var velho = lista[i];
      if (!cat[velho.getAttribute('data-categoria')]) continue;
      var novo = document.createElement('script');
      for (var j = 0; j < velho.attributes.length; j++) {
        var a = velho.attributes[j];
        if (a.name !== 'type' && a.name !== 'data-categoria') novo.setAttribute(a.name, a.value);
      }
      novo.text = velho.text;
      velho.parentNode.replaceChild(novo, velho);
    }
    // Meta Pixel: só com ID configurado E marketing aceito. Nenhum dado sensível é enviado (só PageView).
    if (cat.marketing && cfg.metaPixelId && !window.fbq) {
      var id = String(cfg.metaPixelId).replace(/\D/g, '');
      var s = document.createElement('script');
      s.text = "!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','" + id + "');fbq('track','PageView');";
      document.head.appendChild(s);
    }
  }

  function salvar(cat) {
    var registro = { versao: VERSAO, data: new Date().toISOString(), categorias: cat };
    try { localStorage.setItem(CHAVE, JSON.stringify(registro)); } catch (e) { /* modo privado */ }
    // Prova do consentimento no servidor (sem dado pessoal; o servidor anota data, IP e versão).
    try {
      fetch('/api/site/consentimento-cookies', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
        body: JSON.stringify(registro),
      }).catch(function () {});
    } catch (e) { /* sem rede */ }
    fechar();
    ativarScripts(cat);
  }

  function fechar() {
    var b = document.getElementById('cookies-banner');
    if (b) b.parentNode.removeChild(b);
  }

  function abrir(personalizar) {
    fechar();
    var atual = (ler() || {}).categorias || {};
    var d = document.createElement('div');
    d.id = 'cookies-banner';
    d.className = 'cookies-banner';
    d.setAttribute('role', 'dialog');
    d.setAttribute('aria-label', 'Preferências de cookies');
    var html = '<p><b>Cookies.</b> Usamos só os necessários para o site funcionar. Os outros ficam desligados até você escolher. <a href="/cookies">Saiba mais</a>.</p>';
    if (personalizar) {
      html += '<fieldset><label><input type="checkbox" checked disabled> Necessários (sempre ligados)</label>';
      for (var i = 0; i < CATEGORIAS.length; i++) {
        var c = CATEGORIAS[i];
        html += '<label><input type="checkbox" data-cat="' + c[0] + '"' + (atual[c[0]] ? ' checked' : '') + '> ' + c[1] + ' — ' + c[2] + '</label>';
      }
      html += '</fieldset><div class="cookies-banner__botoes"><button type="button" data-acao="salvar">Salvar escolhas</button><button type="button" data-acao="recusar">Recusar não essenciais</button></div>';
    } else {
      html += '<div class="cookies-banner__botoes"><button type="button" data-acao="aceitar">Aceitar todos</button><button type="button" data-acao="recusar">Recusar não essenciais</button><button type="button" data-acao="personalizar">Personalizar</button></div>';
    }
    d.innerHTML = html;
    d.addEventListener('click', function (ev) {
      var acao = ev.target && ev.target.getAttribute('data-acao');
      if (acao === 'aceitar') salvar({ necessario: true, funcional: true, analise: true, marketing: true });
      else if (acao === 'recusar') salvar({ necessario: true, funcional: false, analise: false, marketing: false });
      else if (acao === 'personalizar') abrir(true);
      else if (acao === 'salvar') {
        var cat = { necessario: true };
        var caixas = d.querySelectorAll('input[data-cat]');
        for (var k = 0; k < caixas.length; k++) cat[caixas[k].getAttribute('data-cat')] = caixas[k].checked;
        salvar(cat);
      }
    });
    document.body.appendChild(d);
  }

  window.LH_CONSENTIMENTO = { ler: ler, abrir: abrir, VERSAO: VERSAO, ligado: ligado };
  document.addEventListener('click', function (ev) {
    var el = ev.target && ev.target.closest && ev.target.closest('[data-preferencias-cookies]');
    if (!el || !ligado) return;
    ev.preventDefault();
    abrir(true);
  });

  function iniciar() {
    if (!ligado) return;
    var s = ler();
    if (s) ativarScripts(s.categorias || {});
    else abrir(false);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
