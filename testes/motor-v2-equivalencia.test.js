// Etapa 2: EQUIVALÊNCIA entre o motor antigo (decidir) e o motor V2 (decidirV2).
// Mesmos cenários nos dois; toda diferença precisa cair numa correção intencional listada
// em JUSTIFICADAS. Diferença sem justificativa = bug (o teste falha e mostra o caso).
// Replay de 09/12: ainda não há gravação no repositório (vem na Etapa 9).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { decidir, centavos } from '../src/robo/motor.js';
import { decidirV2, mesmaDecisao } from '../src/robo/motor-v2.js';

const CTX = { estado: 'DECIDINDO', confianca: 'alta', modo: 'automatico' };
const base = { piso: 90, teto: 100, decremento: 0.01 };

// Todos os cenários de decisão dos testes atuais (robo.test.js e seguranca-robo.test.js).
const praca = { ...base, melhorConcorrente: 95, nossoLance: 96 };
const fuga = { piso: 90, teto: 120, decremento: 0.01, nossoLance: 100, melhorConcorrente: 104, melhorMeEpp: 104, fugirEmpate: true };
const red = { piso: 90, teto: 100, decremento: 0.01, melhorConcorrente: 95, nossoLance: 96 };
export const CENARIOS = [
  { ...base },
  { ...base, melhorConcorrente: 95.5, nossoLance: 100 },
  { ...base, melhorConcorrente: 95.5, nossoLance: 95.49 },
  { ...base, melhorConcorrente: 120 },
  { piso: 0.1, teto: 1, decremento: 0.1, melhorConcorrente: 0.3, nossoLance: 0.4 },
  { ...base, melhorConcorrente: 90, nossoLance: 91 },
  { ...base, decremento: 0.05, melhorConcorrente: 90.01, nossoLance: 92 },
  { ...base, melhorConcorrente: 89.5, nossoLance: 90 },
  ...['aberta', 'prorrogacao', 'desempate', 'negociacao', 'habilitacao', 'encerrada'].map((fase) => ({ ...praca, fase })),
  fuga, { ...fuga, fugirEmpate: false }, { ...fuga, nossoPorte: 'me' }, { ...fuga, piso: 99.5 }, { ...fuga, melhorMeEpp: 106 },
  red, { ...red, reducaoTipo: 'percentual', reducaoValor: 2 }, { ...red, reducaoTipo: 'valor_fixo', reducaoValor: 0.5 },
  { ...red, reducaoTipo: 'percentual', reducaoValor: 0.0001 }, { ...red, reducaoTipo: 'percentual', reducaoValor: 50 },
  { ...red, reducaoTipo: 'percentual', reducaoValor: null },
  { melhorConcorrente: 0.1 + 0.2, nossoLance: null, piso: 0.3, teto: 0.3, decremento: 0.01, fase: 'aberta' },
  { melhorConcorrente: 100, nossoLance: null, piso: 100, teto: 100, decremento: 0.01, fase: 'aberta' },
  // C2 (leitura quebrada) e intervalo mínimo no piso: casos-limite conhecidos.
  { ...base, fase: 'aberta', melhorConcorrente: 'abc', nossoLance: 96 },
  { ...base, fase: 'aberta', melhorConcorrente: 95, nossoLance: NaN },
  // Contraexemplo do fast-check (seed 20261211): fuga da faixa da ME/EPP acima do teto.
  { teto: 0.02, piso: 0.01, decremento: 0.01, melhorConcorrente: null, nossoLance: 0.04, fase: 'aberta', nossoPorte: 'demais', melhorMeEpp: 0.04, fugirEmpate: true },
];

/**
 * Correções intencionais do V2. Cada uma diz quando se aplica; se nenhuma se aplica, é bug.
 * @returns {string|null}
 */
export function justificar(e, velho, novo) {
  const informadoInvalido = (v) => v !== null && v !== undefined && centavos(v) == null;
  if ((informadoInvalido(e.melhorConcorrente) || informadoInvalido(e.nossoLance)) && novo.motivo === 'leitura_invalida') {
    return 'C2: valor lido não numérico não vira "sem lance" (o antigo entrava com o teto ou cobria)';
  }
  if (e.fase == null && novo.motivo === 'fase_desconhecida') return 'fase nula: o V2 não presume fase de lance (o antigo presumia "aberta")';
  if (velho.acao === 'lance' && centavos(velho.valor) > centavos(e.teto)) {
    return 'teto: o antigo dava lance de fuga (LC 123) acima do teto quando o nosso lance já estava acima dele';
  }
  if (velho.acao === 'lance') {
    const m = centavos(e.melhorConcorrente); const n = centavos(e.nossoLance); const d = centavos(e.decremento ?? 0.01);
    const ref = m == null ? n : n == null ? m : Math.min(m, n);
    if (ref != null && centavos(velho.valor) > ref - d && (novo.acao === 'parar' || novo.motivo === 'empate_inevitavel' || (novo.acao === 'lance' && centavos(novo.valor) <= ref - d))) {
      return 'intervalo mínimo: o antigo cobria a menos de 1 decremento do melhor valor (o portal recusaria)';
    }
  }
  return null;
}

function comparar(e) {
  const velho = decidir(e);
  const novo = decidirV2({ ...e, ...CTX });
  if (mesmaDecisao(velho, novo)) return { igual: true };
  return { igual: false, velho, novo, porque: justificar(e, velho, novo) };
}

test('equivalência: cenários dos testes atuais — iguais ou com correção justificada', () => {
  const diferencas = [];
  for (const e of CENARIOS) {
    // fase omitida: o antigo tratava como "aberta"; compara também com a fase explícita.
    for (const caso of e.fase === undefined ? [e, { ...e, fase: 'aberta' }] : [e]) {
      const r = comparar(caso);
      if (r.igual) continue;
      assert.ok(r.porque, `DIFERENÇA SEM JUSTIFICATIVA: ${JSON.stringify({ caso, velho: r.velho, novo: r.novo })}`);
      diferencas.push({ caso, velho: r.velho, novo: r.novo, porque: r.porque });
    }
  }
  // Com a fase explícita, só podem sobrar as duas correções conhecidas (C2 e intervalo).
  const comFase = diferencas.filter((x) => x.caso.fase != null);
  assert.deepEqual(comFase.map((x) => x.porque.split(':')[0]).sort(), ['C2', 'C2', 'intervalo mínimo', 'teto']);
  const piso = comFase.find((x) => x.porque.startsWith('intervalo'));
  assert.deepEqual(piso.velho, { acao: 'lance', valor: 90 }, 'antigo: 90,00 contra 90,01 com decremento 0,05');
  assert.equal(piso.novo.acao, 'parar');
});

test('equivalência: 20.000 praças aleatórias (seed fixa) — toda diferença justificada', () => {
  const reaisArb = (min, max) => fc.integer({ min: Math.round(min * 100), max: Math.round(max * 100) }).map((c) => c / 100);
  const arb = fc.record({
    teto: reaisArb(0.02, 5000),
    pisoFr: fc.double({ min: 0.01, max: 1, noNaN: true }),
    decremento: fc.constantFrom(0.01, 0.05, 0.1, 1, 10),
    melhor: fc.option(reaisArb(0.01, 7500), { nil: null }),
    nosso: fc.option(reaisArb(0.01, 5000), { nil: null }),
    fase: fc.constantFrom('aberta', 'prorrogacao', 'desempate', 'negociacao'),
    nossoPorte: fc.constantFrom('demais', 'me'),
    melhorMeEpp: fc.option(reaisArb(0.01, 5000), { nil: null }),
    fugirEmpate: fc.boolean(),
    reducaoTipo: fc.constantFrom('minima', 'percentual', 'valor_fixo'),
    reducaoValor: fc.option(reaisArb(0.01, 50), { nil: null }),
  });
  const contagem = {};
  fc.assert(fc.property(arb, (x) => {
    const piso = Math.max(0.01, Math.round(x.teto * x.pisoFr * 100) / 100);
    const e = { ...x, piso, melhorConcorrente: x.melhor, nossoLance: x.nosso };
    const r = comparar(e);
    if (r.igual) return true;
    if (!r.porque) return false;
    contagem[r.porque] = (contagem[r.porque] || 0) + 1;
    return true;
  }), { seed: 20261211, numRuns: 20000 });
  // Só as correções de intervalo e teto aparecem aqui (todas as entradas são numéricas e com fase).
  assert.ok(Object.keys(contagem).every((k) => k.startsWith('intervalo') || k.startsWith('teto')), JSON.stringify(contagem));
  console.log('# diferenças justificadas (20.000 praças):', JSON.stringify(contagem));
});
