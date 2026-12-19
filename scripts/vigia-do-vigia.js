// VIGIA DO VIGIA: processo separado do site. Confere se o robô do PC e o servidor de avisos
// continuam dando sinal durante uma sessão. Se pararam, avisa por Telegram e e-mail.
// Não entra em portal nenhum. Com VIGIA_CHAT diferente de 1, sai sem fazer nada.
//   node --env-file-if-exists=.env scripts/vigia-do-vigia.js          uma conferência
//   node --env-file-if-exists=.env scripts/vigia-do-vigia.js --laco   a cada 30 s
import { pathToFileURL } from 'node:url';
import { criarAvisador } from '../src/vigia-chat/avisos.js';
import { vigiaLigado } from '../src/vigia-chat/motor.js';

/** Uma conferência. sinal: false = este processo nunca diz que o SITE está vivo. */
export async function conferir({ repo, avisador }) {
  const criados = await repo.conferirSinais();
  const enviados = await avisador.rodada({ tipo: 'sinal', sinal: false });
  return { criados, enviados };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!vigiaLigado()) console.log('VIGIA_CHAT está desligado: nada a conferir.');
  else {
    const [{ criarClienteAdmin }, { criarRepoVigia }, { canaisDoVigia }] = await Promise.all([import('../src/supabase.js'), import('../src/vigia-chat/repo.js'), import('../src/vigia-chat/servidor.js')]);
    const repo = criarRepoVigia(criarClienteAdmin());
    const log = { aviso: console.warn, erro: console.error };
    const avisador = criarAvisador({ repo, ...canaisDoVigia(process.env, log), log });
    const laco = process.argv.includes('--laco');
    do {
      try { const r = await conferir({ repo, avisador }); if (r.criados || r.enviados) console.log(`Vigia do vigia: ${r.criados} novo(s), ${r.enviados} enviado(s).`); } catch (e) { console.error(`Vigia do vigia: ${e.message}`); if (!laco) process.exitCode = 1; }
      if (laco) await new Promise((r) => { setTimeout(r, 30_000); });
    } while (laco);
  }
}
