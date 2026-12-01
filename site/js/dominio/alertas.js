/* =============================================================================
   Uso LicitaHub · Domínio: quando tocar o alerta sonoro (lógica pura)
   - Só toca para crítico NOVO (ainda não notificado). Nunca no histórico inicial.
   - Anti-spam: no máximo 1 som por intervalo (padrão 10 s); vários juntos = 1 som.
   - Silenciar persiste e vai para o histórico.
   O som em si (Web Audio) fica em js/som-alerta.js: aqui só a decisão.
   Testes: testes/dominio-alertas.test.js
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  /**
   * @param {Object} o
   * @param {{ obter: Function, salvar: Function }} o.persistencia
   * @param {() => boolean} o.tocar        Toca o som; devolve false se o navegador bloqueou.
   * @param {() => number} [o.agora]
   * @param {number} [o.intervaloMs]
   * @param {number} [o.limiteIds]
   */
  function criarAlertas({ persistencia, tocar, agora = () => Date.now(), intervaloMs = 10_000, limiteIds = 300 }) {
    const notificados = new Set(persistencia.obter('alertas:notificados', []) || []);
    let silenciado = !!persistencia.obter('alertas:silenciado', false);
    let ultimo = -Infinity;
    let bloqueado = false;

    const guardar = () => persistencia.salvar('alertas:notificados', [...notificados].slice(-limiteIds));

    return {
      silenciado: () => silenciado,
      bloqueado: () => bloqueado,
      /** Liga/desliga o som. Devolve o novo estado (true = silenciado). */
      alternarSilencio(valor = !silenciado) {
        if (valor === silenciado) return silenciado;
        silenciado = !!valor;
        persistencia.salvar('alertas:silenciado', silenciado);
        LH.dominio.historico?.registrar?.({ origem: 'usuario', acao: silenciado ? 'som_silenciado' : 'som_ativado', antes: !silenciado, depois: silenciado });
        return silenciado;
      },
      /**
       * Avalia eventos já classificados ({ id, nivel }).
       * @param {{ inicial?: boolean }} [opc]  inicial = carga do histórico: marca como notificado e não toca.
       * @returns {{ tocou: boolean, novos: number }}
       */
      avaliar(eventos, { inicial = false } = {}) {
        const novos = (eventos || []).filter((e) => e.nivel === 'critico' && !notificados.has(String(e.id)));
        if (!novos.length) return { tocou: false, novos: 0 };
        novos.forEach((e) => notificados.add(String(e.id)));
        guardar();
        if (inicial || silenciado) return { tocou: false, novos: novos.length };
        const t = agora();
        if (t - ultimo < intervaloMs) return { tocou: false, novos: novos.length };
        ultimo = t;
        bloqueado = tocar() === false;
        return { tocou: !bloqueado, novos: novos.length };
      },
    };
  }

  LH.dominio = LH.dominio || {};
  LH.dominio.alertas = { criarAlertas };
}());
