// Replay do pregão 83/2026 (fixture sanitizada) contra a regra única e o parser de fases.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validarLanceManual, faseDoTexto } from '../worker/lance-regras.js';

const fx = JSON.parse(readFileSync(new URL('./fixtures/comprasnet-83-2026.json', import.meta.url), 'utf8'));

test('fixture: todo texto de fase real vira a fase certa', () => {
  for (const [texto, fase] of Object.entries(fx.textos.fases)) assert.equal(faseDoTexto(texto), fase, texto);
  // Rótulo da fechada contém "etapa aberta": não pode confundir se vier como texto de fase.
  assert.equal(faseDoTexto(`Etapa fechada ${fx.textos.fechada.melhorRotulo}`), 'fechada');
});

test('replay: cada lance do dia dá o resultado esperado com a regra única', () => {
  let sala = null; let fechadoDado = false;
  for (const p of fx.linhaDoTempo) {
    if (p.fase) { sala = p; continue; }
    if (p.acao !== 'lance') continue;
    const r = validarLanceManual({ fase: sala.fase, valor: p.valor, meuUltimo: sala.nosso, melhor: sala.melhor, ...fx.limites, regras: { intervalo: fx.limites.intervalo, lanceFechadoDado: fechadoDado } });
    assert.equal(r.ok, p.esperado.ok, `${p.hora}: ${r.motivo}`);
    if (p.esperado.classe) assert.equal(r.classe, p.esperado.classe);
    if (r.ok && r.classe === 'fechado') fechadoDado = true;
    if (r.ok) sala = { ...sala, nosso: p.valor };
  }
});

test('replay: nada abaixo de R$ 3.100 passa em nenhuma fase', () => {
  for (const f of ['aberta', 'aberta_aleatorio', 'prorrogacao', 'fechada']) assert.equal(validarLanceManual({ fase: f, valor: 3099.99, meuUltimo: 3400, melhor: 2669.99, ...fx.limites }).ok, false);
});

test('B: alertas de fase (⏳ 🔒 🏁) e ✔ lance único', async () => {
  const { alertaDeFase, lanceUnicoRegistrado } = await import('../worker/lance-regras.js');
  assert.match(alertaDeFase('aberta', 'aberta_aleatorio'), /^⏳/);
  assert.match(alertaDeFase('aberta_aleatorio', 'fechada', { piso: 3100, melhor: 3091.3 }), /^🔒.*3\.091,30/);
  assert.match(alertaDeFase('fechada', 'encerrada'), /^🏁/);
  assert.equal(alertaDeFase('aberta', 'aberta'), null);
  assert.equal(lanceUnicoRegistrado(fx.textos.fechada.lanceUnico), true);
});

test('B (servidor): fila de alertas da ponte segue a linha do tempo real', async () => {
  const { LeituraLocal, PonteLocalAdapter } = await import('../worker/adaptadores/PonteLocalAdapter.js');
  process.env.ROBO_LANCE_MANUAL_V3 = '1';
  try {
    const p = new PonteLocalAdapter({ portal: 'comprasnet', lances: true, limites: { piso: 3100, teto: 3500 } });
    const vistos = [];
    for (const e of fx.linhaDoTempo.filter((x) => x.fase && x.fase !== 'encerrada')) {
      p.receber(LeituraLocal.parse({ fase: e.fase, faseTexto: e.faseTexto, item: '1', leituraIncompleta: false, lances: [{ valor: e.melhor, autor: 'c', nosso: false }, { valor: e.nosso, autor: 'n', nosso: true }] }));
      if (p.avisoPendente) { vistos.push([...p.avisoPendente][0]); p.avisoPendente = null; }
    }
    assert.deepEqual(vistos, ['⏳', '🔒']);
  } finally { delete process.env.ROBO_LANCE_MANUAL_V3; }
});
