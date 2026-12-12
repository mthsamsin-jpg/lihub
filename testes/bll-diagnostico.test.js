// Testes de CARACTERIZAÇÃO do diagnóstico da BLL (docs/licitahub-evolucao/diagnostico-bll).
// Não mudam código de produção: provam o comportamento ATUAL que o relatório aponta como causa.
// Quando a correção vier (atrás de flag), o teste da causa corrigida deve ser invertido.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BllAdapter, salaDoLote, lerLotesBll, FASES_DE_LANCE_BLL } from '../worker/adaptadores/BllAdapter.js';
import { SELETORES } from '../worker/adaptadores/seletores.js';
import { lerFase, reaisParaCampo } from '../worker/adaptadores/playwright.js';
import { PORTAIS_ROBO_LOCAL } from '../worker/gerenciador.js';

const fases = SELETORES.bll.sala.fases;
const fonte = readFileSync(new URL('../worker/adaptadores/BllAdapter.js', import.meta.url), 'utf8');

test('C1: placeBid da BLL ignora { manual } e não usa a regra única V3 (validarLanceManual)', () => {
  assert.equal(BllAdapter.prototype.placeBid.length, 1); // assinatura placeBid(valor)
  assert.doesNotMatch(fonte, /validarLanceManual|lance-regras/);
  assert.doesNotMatch(fonte, /manualV3|LANCE_MANUAL_V3|ROBO_LANCE_MANUAL_V3/);
});

test('C2: robô do PC não atende a BLL; o lance BLL só pode sair do servidor (Playwright headless)', () => {
  assert.deepEqual([...PORTAIS_ROBO_LOCAL], ['comprasnet']);
});

test('C3: lista de lotes nunca marca o NOSSO lance (primeiro colocado = nossa razão social -> nosso:false)', () => {
  const lotes = lerLotesBll([{ lote: '1', descricao: 'X', faseTexto: 'DISPUTA', primeiroColocado: 'EMPRESA EXEMPLO LTDA', melhorLanceTexto: '10,00' }], fases);
  const sala = salaDoLote(lotes, '1');
  assert.equal(sala.fase, 'aberta');
  assert.equal(sala.lances.length, 1);
  assert.equal(sala.lances[0].nosso, false); // mesmo sendo nós: o motor acha que há concorrente na frente
});

test('C4: a leitura da sala BLL não devolve intervaloMinimo (o passo do portal nunca é aplicado)', () => {
  const sala = salaDoLote(lerLotesBll([{ lote: '1', faseTexto: 'DISPUTA', melhorLanceTexto: '10,00' }], fases), '1');
  assert.equal('intervaloMinimo' in sala, false);
  assert.equal(sala.fimEm, null); // cronômetro também não é lido
});

test('C5: textos de fase REAIS vistos na BLL (abas, 02/12/2026) mapeiam assim hoje', () => {
  assert.equal(lerFase('AGUARDANDO DISPUTA', fases), null);
  assert.equal(lerFase('RECEPÇÃO DE PROPOSTAS', fases), null);
  assert.equal(lerFase('DISPUTA', fases), 'aberta');
  assert.equal(lerFase('PRORROGAÇÃO AUTOMÁTICA', fases), 'prorrogacao');
  assert.equal(lerFase('DESEMPATE FINAL', fases), 'desempate');
  assert.equal(lerFase('REGIONALIDADE', fases), 'desempate');
  assert.equal(lerFase('JULGAMENTO', fases), 'habilitacao');
});

test('C6 [HIPÓTESE de texto]: etapa fechada/aleatória do modo aberto-fechado não vira fase de lance', () => {
  // Textos NÃO confirmados na BLL (PENDENTE de captura). O teste prova só o que o mapa faria com eles.
  assert.equal(lerFase('DISPUTA FECHADA', fases), 'encerrada'); // /fechad/ -> sessão seria ENCERRADA
  assert.equal(lerFase('LANCE FECHADO', fases), 'encerrada');
  assert.equal(lerFase('TEMPO ALEATÓRIO', fases), null);
  assert.equal(lerFase('ENCERRAMENTO ALEATÓRIO', fases), null);
  assert.equal(FASES_DE_LANCE_BLL.includes('fechada'), false);
  assert.equal(fases.some(([, f]) => f === 'fechada'), false);
});

test('C7: valor do lance vai com 2 casas (processo BLL pode ter 4 casas: 1,2345 -> "1,23")', () => {
  assert.equal(reaisParaCampo(1.2345), '1,23');
});

test('C8 CORRIGIDO (12/12): sem lance conferido ao vivo, o mapa da BLL fica em leitura (validado: false)', () => {
  assert.equal(SELETORES.bll.conferido.sala, null);
  assert.equal(SELETORES.bll.conferido.lance, null);
  assert.equal(SELETORES.bll.validado, false);
});
