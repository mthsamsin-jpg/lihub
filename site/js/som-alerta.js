/* =============================================================================
   Uso LicitaHub · Som de alerta (Web Audio, sem arquivo externo)
   Bipe duplo curto (~0,5 s). Respeita a política de autoplay: o AudioContext só
   é criado/retomado depois da primeira interação do usuário com a página.
   A DECISÃO de tocar fica em js/dominio/alertas.js.
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  let ctx = null;
  let interagiu = false;
  const ouvintes = new Set();

  const criar = () => {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { ctx = new AC(); } catch { ctx = null; }
    return ctx;
  };

  // Primeira interação: libera o áudio (exigência dos navegadores).
  const liberar = () => {
    interagiu = true;
    const c = criar();
    c?.resume?.().catch(() => {});
    ouvintes.forEach((fn) => { try { fn(); } catch { /* nada */ } });
    ['pointerdown', 'keydown'].forEach((ev) => window.removeEventListener(ev, liberar, true));
  };
  ['pointerdown', 'keydown'].forEach((ev) => window.addEventListener(ev, liberar, true));

  function bipe(c, inicio, freq) {
    const osc = c.createOscillator();
    const ganho = c.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    ganho.gain.setValueAtTime(0.0001, inicio);
    ganho.gain.exponentialRampToValueAtTime(0.25, inicio + 0.02);
    ganho.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.2);
    osc.connect(ganho).connect(c.destination);
    osc.start(inicio);
    osc.stop(inicio + 0.22);
  }

  LH.somAlerta = {
    /** true se o navegador já permite tocar. */
    liberado: () => interagiu && !!ctx && ctx.state !== 'suspended',
    /** Avisa quando o som for liberado (para esconder o "Clique para ativar o som"). */
    aoLiberar(fn) { ouvintes.add(fn); return () => ouvintes.delete(fn); },
    /** Toca o alerta. Devolve false se o navegador ainda bloqueia (sem interação). */
    tocar() {
      if (!interagiu) return false;
      const c = criar();
      if (!c || c.state === 'suspended') { c?.resume?.().catch(() => {}); return false; }
      const t = c.currentTime;
      bipe(c, t, 880);
      bipe(c, t + 0.25, 1175);
      return true;
    },
  };
}());
