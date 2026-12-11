// Linha do tempo (Etapa 1): métricas e filtro a partir de robo_eventos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = {}; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(readFileSync(new URL('../site/js/dominio/linha-tempo.js', import.meta.url), 'utf8'), ctx);
const { metricas, filtrar, ehAlerta } = ctx.LH.dominio.linhaTempo;
const t = (s) => `2026-12-09T12:25:${String(s).padStart(2, '0')}Z`;
const linhas = [
  { ts: t(0), decisao: 'conectar', estado_depois: 'OBSERVANDO', confianca: 'alta' },
  { ts: t(1), decisao: 'pausar', estado_antes: 'OBSERVANDO', estado_depois: 'DESCONHECIDO', confianca: 'nula' },
  { ts: t(11), decisao: 'retomar', estado_antes: 'DESCONHECIDO', estado_depois: 'OBSERVANDO', confianca: 'alta' },
  { ts: t(12), decisao: 'leitura', estado_depois: 'OBSERVANDO', confianca: 'alta', valor_lido: 15.95 },
  { ts: t(13), decisao: 'recusado', estado_depois: 'OBSERVANDO', categoria_recusa: 'lance' },
  { ts: t(14), decisao: 'enviado', estado_depois: 'OBSERVANDO', latencia_ms: 800 },
  { ts: t(15), decisao: 'sombra', estado_depois: 'OBSERVANDO' },
];

test('linha do tempo: métricas (leitura válida, latência, recusas, tempo em DESCONHECIDO)', () => {
  const m = metricas(linhas);
  assert.equal(m.eventos, 7);
  assert.equal(m.taxaLeituraValida, 3 / 4);
  assert.equal(m.latenciaMedianaMs, 800);
  assert.equal(m.lancesEnviados, 1);
  assert.equal(m.decisoesSombra, 1);
  assert.equal(m.recusas.lance, 1);
  assert.equal(m.msDesconhecido, 10_000);
  assert.equal(metricas([]).taxaLeituraValida, null);
});

test('linha do tempo: filtro e destaque de alertas', () => {
  assert.equal(filtrar(linhas, { soImportante: true }).length, 6);
  assert.deepEqual(filtrar(linhas, { texto: 'desconhecido' }).map((l) => l.decisao), ['pausar', 'retomar']);
  assert.equal(ehAlerta(linhas[1]), true);
  assert.equal(ehAlerta(linhas[4]), true);
  assert.equal(ehAlerta(linhas[3]), false);
});
