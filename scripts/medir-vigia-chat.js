// Mede o Vigia do Chat no conjunto rotulado: URGENTES perdidos e alarmes falsos. Sem rede.
//   node scripts/medir-vigia-chat.js
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { classificar, peso } from '../src/vigia-chat/classificar.js';

export function medir() {
  const { empresa, mensagens } = JSON.parse(readFileSync(new URL('../testes/fixtures/vigia-chat/mensagens-rotuladas.json', import.meta.url), 'utf8'));
  const lidas = mensagens.map((m) => ({ ...m, deu: classificar(m, empresa).nivel }));
  const urgentes = lidas.filter((m) => m.nivel === 'URGENTE');
  const outras = lidas.filter((m) => m.nivel !== 'URGENTE');
  return {
    total: lidas.length, urgentes: urgentes.length,
    perdidas: urgentes.filter((m) => m.deu !== 'URGENTE'),
    falsos: outras.filter((m) => m.deu === 'URGENTE'), naoUrgentes: outras.length,
    baixadas: lidas.filter((m) => peso(m.deu) < peso(m.nivel)), acimaDoEsperado: lidas.filter((m) => peso(m.deu) > peso(m.nivel)),
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = medir();
  console.log(`Mensagens simuladas: ${r.total}\nURGENTES: ${r.urgentes} · perdidas: ${r.perdidas.length}\nAlarmes falsos (viraram URGENTE sem precisar): ${r.falsos.length} de ${r.naoUrgentes}\nAcima do esperado (qualquer nível): ${r.acimaDoEsperado.length}`);
  for (const [t, l] of [['Nível abaixo', r.baixadas], ['Nível acima', r.acimaDoEsperado]]) for (const m of l) console.log(`  ${t}: esperado ${m.nivel}, deu ${m.deu}: ${m.texto}`);
  if (r.perdidas.length) process.exitCode = 1;
}
