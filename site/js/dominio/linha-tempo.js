/* Linha do tempo da disputa (Etapa 1): resumo e métricas a partir das linhas de robo_eventos.
   Função pura (sem DOM, sem rede), testável com vm. */
(function (raiz) {
  'use strict';
  const LH = (raiz.LH = raiz.LH || {});
  const dominio = (LH.dominio = LH.dominio || {});

  const ROTULO_DECISAO = {
    conectar: 'Conectou', leitura: 'Leitura', segurar: 'Segurou', sombra: 'SOMBRA (daria lance)', enviado: 'Lance enviado',
    recusado: 'Recusado pelo portal', bloqueado: 'Bloqueado pelo robô', pausar: 'Pausou', retomar: 'Retomou', fase: 'Fase',
    regra: 'Regra aplicada', bloquear_piso: 'Parou no piso', reconectar: 'Reconectando', reconectado: 'Reconectou', encerrar: 'Encerrou',
  };
  const ALERTA = new Set(['recusado', 'bloqueado', 'bloquear_piso', 'reconectar']);

  /** Métricas da sessão: leituras válidas, latência, recusas por categoria, tempo em DESCONHECIDO. */
  function metricas(linhas) {
    const ls = linhas || [];
    const leituras = ls.filter((l) => l.confianca != null);
    const validas = leituras.filter((l) => l.confianca === 'alta' || l.confianca === 'media').length;
    const enviados = ls.filter((l) => l.decisao === 'enviado' && l.latencia_ms != null).map((l) => l.latencia_ms).sort((a, b) => a - b);
    const recusas = {};
    for (const l of ls) if (l.decisao === 'recusado' || l.decisao === 'bloqueado') recusas[l.categoria_recusa || 'sem_categoria'] = (recusas[l.categoria_recusa || 'sem_categoria'] || 0) + 1;
    let msDesconhecido = 0; let desde = null;
    for (const l of ls) {
      const t = Date.parse(l.ts);
      if (l.estado_depois === 'DESCONHECIDO' && desde == null) desde = t;
      else if (desde != null && l.estado_depois && l.estado_depois !== 'DESCONHECIDO') { msDesconhecido += t - desde; desde = null; }
    }
    if (desde != null && ls.length) msDesconhecido += Date.parse(ls[ls.length - 1].ts) - desde;
    return {
      eventos: ls.length,
      taxaLeituraValida: leituras.length ? validas / leituras.length : null,
      latenciaMedianaMs: enviados.length ? enviados[Math.floor(enviados.length / 2)] : null,
      lancesEnviados: ls.filter((l) => l.decisao === 'enviado').length,
      decisoesSombra: ls.filter((l) => l.decisao === 'sombra').length,
      recusas,
      msDesconhecido,
    };
  }

  /** Filtra por texto (pregão, item, decisão, motivo) e por "só o que importa". */
  function filtrar(linhas, { texto = '', soImportante = false } = {}) {
    const q = String(texto || '').toLowerCase().trim();
    return (linhas || []).filter((l) => {
      if (soImportante && l.decisao === 'leitura') return false;
      if (!q) return true;
      return [l.decisao, l.motivo, l.estado_antes, l.estado_depois, l.fase_sala, l.categoria_recusa, l.texto_bruto_lido].some((v) => String(v || '').toLowerCase().includes(q));
    });
  }

  dominio.linhaTempo = { metricas, filtrar, ROTULO_DECISAO, ehAlerta: (l) => ALERTA.has(l.decisao) || l.estado_depois === 'DESCONHECIDO' };
})(typeof window !== 'undefined' ? window : globalThis);
