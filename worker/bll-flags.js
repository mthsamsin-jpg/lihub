// Flags da BLL por portal (12/12/2026, plano "BLL — correção completa"). Padrão: TUDO DESLIGADO.
//   Servidor: ROBO_BLL_LANCE (lance na BLL pelo robô do PC), ROBO_BLL_AUTO (automático na BLL).
//   PC:       BLL_LANCE, BLL_AUTO (as mesmas travas, conferidas de novo no robô do PC).
// O Chrome sem tela do servidor (Render) NUNCA dá lance na BLL, mesmo com as flags em 1.
// Mesmo com as flags em 1, nada sai sem o pré-voo ARMADO (Etapa G).
// Rollback: as flags em 0 (ou ausentes) bloqueiam tudo; nada mais a desfazer.

export const bllLanceServidor = (env = process.env) => env.ROBO_BLL_LANCE === '1';
export const bllAutoServidor = (env = process.env) => env.ROBO_BLL_AUTO === '1';
export const bllLancePC = (env = process.env) => env.BLL_LANCE === '1';
export const bllAutoPC = (env = process.env) => env.BLL_AUTO === '1';

/**
 * Pode abrir uma sessão da BLL neste modo? (servidor)
 * @returns {{ ok: boolean, codigo?: string, mensagem?: string }}
 */
export function travaSessaoBll({ modo, confirmarCada = true, origem = 'servidor', env = process.env }) {
  if (modo !== 'lances') return { ok: true };
  if (origem !== 'local') return { ok: false, codigo: 'bll_servidor_sem_lance', mensagem: 'Na BLL, o lance sai só pelo robô do PC, no seu Chrome. O servidor só acompanha (SOMBRA).' };
  if (!bllLanceServidor(env)) return { ok: false, codigo: 'bll_lance_desligado', mensagem: 'Lance na BLL ainda desligado neste servidor (ROBO_BLL_LANCE). Use SOMBRA.' };
  if (!confirmarCada && !bllAutoServidor(env)) return { ok: false, codigo: 'bll_auto_desligado', mensagem: 'Automático na BLL desligado neste servidor (ROBO_BLL_AUTO). Use lance com confirmação.' };
  return { ok: true };
}
