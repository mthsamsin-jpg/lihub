// Etapa 10: trava de deploy. Publicar (push na main = deploy no Render) só quando:
//   1) nenhuma sessão de robô ativa no banco; 2) nenhum pregão de 30 min atrás até 2 h à frente;
//   3) testes verdes (exceto em --verificar, usado pelo hook pre-push, que só confere a agenda).
// Sem acesso ao banco = BLOQUEIA (falha fechada). Nunca imprime chaves.
//
//   node --env-file-if-exists=.env scripts/deploy-seguro.js            confere tudo (agenda + testes)
//   node --env-file-if-exists=.env scripts/deploy-seguro.js --push     confere tudo e faz o git push
//   node --env-file-if-exists=.env scripts/deploy-seguro.js --verificar só a agenda (hook pre-push)
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const STATUS_ATIVOS = ['iniciando', 'conectado', 'reconectando', 'pausado'];
export const ANTES_MS = 2 * 60 * 60_000;
export const DEPOIS_MS = 30 * 60_000;

/** Decisão pura. */
export function avaliarJanela({ sessoesAtivas, proximas, testesOk = true, erroBanco = null }) {
  const motivos = [];
  if (erroBanco) motivos.push(`não consegui conferir a agenda no banco (${erroBanco}): bloqueado por segurança`);
  if (sessoesAtivas > 0) motivos.push(`${sessoesAtivas} sessão(ões) de robô ativa(s)`);
  if (proximas.length) motivos.push(`pregão(ões) entre 30 min atrás e 2 h à frente: ${proximas.map((p) => `${p.pregao_ref || p.id} às ${new Date(p.disputa_em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`).join('; ')}`);
  if (!testesOk) motivos.push('testes vermelhos');
  return { pode: motivos.length === 0, motivos };
}

async function lerAgenda({ url = process.env.SUPABASE_URL, chave = process.env.SUPABASE_SECRET_KEY, agora = Date.now(), f = fetch } = {}) {
  if (!url || !chave) throw new Error('SUPABASE_URL/SUPABASE_SECRET_KEY ausentes');
  const h = { apikey: chave, authorization: `Bearer ${chave}` };
  const get = async (caminho) => {
    const r = await f(`${url}/rest/v1/${caminho}`, { headers: h });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  };
  const sessoes = await get(`robo_sessoes?select=id&status=in.(${STATUS_ATIVOS.join(',')})`);
  const de = new Date(agora - DEPOIS_MS).toISOString();
  const ate = new Date(agora + ANTES_MS).toISOString();
  const proximas = await get(`robo_itens?select=id,pregao_ref,disputa_em&disputa_em=gte.${encodeURIComponent(de)}&disputa_em=lte.${encodeURIComponent(ate)}`);
  return { sessoesAtivas: sessoes.length, proximas };
}

async function principal(args) {
  const soAgenda = args.includes('--verificar');
  let agenda; let erroBanco = null;
  try { agenda = await lerAgenda(); } catch (e) { erroBanco = e.message; agenda = { sessoesAtivas: 0, proximas: [] }; }
  let testesOk = true;
  if (!soAgenda) {
    console.log('Rodando os testes...');
    testesOk = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['test'], { stdio: 'ignore', shell: process.platform === 'win32' }).status === 0;
  }
  const r = avaliarJanela({ ...agenda, testesOk, erroBanco });
  if (!r.pode) {
    console.error(`DEPLOY BLOQUEADO:\n - ${r.motivos.join('\n - ')}`);
    process.exit(1);
  }
  console.log(`Janela livre: 0 sessões ativas, nenhum pregão nas próximas 2 h${soAgenda ? '' : ', testes verdes'}.`);
  if (args.includes('--push')) {
    const p = spawnSync('git', ['push'], { stdio: 'inherit', env: { ...process.env, DEPLOY_SEGURO: '1' } });
    process.exit(p.status ?? 1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) principal(process.argv.slice(2));
