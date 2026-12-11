// Telemetria (Etapa 1): robo_eventos sanitizado, em lote, sem nunca derrubar o robô.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarTelemetria, linhaTelemetria, modoTelemetria } from '../worker/telemetria.js';
import { mascararTexto } from '../worker/sanitizar.js';
import { SessaoReal } from '../worker/sessao.js';

const esperar = (ms) => new Promise((r) => { setTimeout(r, ms); });
const base = { organizacao_id: 'org-1', sessao_id: 's1', robo_item_id: 'i1', portal: 'comprasnet', pregao: 'UASG 1 1/2026', item: '31', modo: 'sombra' };
const PESSOAIS = ['123.456.789-09', '12345678909', '60.320.593/0001-03', '60320593000103', 'ana.souza@empresa.com.br', '98765-4321', 'Maria Aparecida Souza', 'eyJhbGciOi.eyJzdWIiOiIx.c2lnbmF0dXJh', 'abcDEF1234567890ghiJKL7890', 's3nh@F0rte'];

test('telemetria: CPF, CNPJ, e-mail, telefone, nome, token e senha NÃO chegam ao banco', async () => {
  const banco = [];
  const t = criarTelemetria({ base, inserir: async (l) => { banco.push(...l); }, loteMs: 5 });
  const sujo = 'CPF 123.456.789-09 / 12345678909 · CNPJ 60.320.593/0001-03 (60320593000103) · ana.souza@empresa.com.br · (11) 98765-4321 · Usuário: Maria Aparecida Souza · Bearer eyJhbGciOi.eyJzdWIiOiIx.c2lnbmF0dXJh · id abcDEF1234567890ghiJKL7890 · senha=s3nh@F0rte';
  t.registrar({ texto_bruto_lido: sujo, resposta_portal_bruta: sujo, motivo: sujo, regra_aplicada: sujo, decisao: 'leitura', valor_lido: 15.95 });
  await t.fechar();
  assert.equal(banco.length, 1);
  const linha = JSON.stringify(banco[0]);
  for (const p of PESSOAIS) assert.ok(!linha.includes(p), `vazou: ${p}`);
  assert.equal(banco[0].valor_lido, 15.95);
  assert.match(banco[0].texto_bruto_lido, /\*\*\*\.\*\*\*\.\*\*\*-\*\*/);
  assert.match(banco[0].texto_bruto_lido, /Usuário: \[nome\]/);
  assert.ok(banco[0].regra_aplicada.length <= 200 && banco[0].motivo.length <= 500);
});

test('telemetria: valores da disputa continuam legíveis', () => {
  assert.equal(mascararTexto('melhor="R$ 15,95" nosso="R$ 16,00" · Aberto para lances · item 31'), 'melhor="R$ 15,95" nosso="R$ 16,00" · Aberto para lances · item 31');
  assert.equal(mascararTexto('O Lance Ofertado deve atender ao Intervalo Mínimo Entre Lances'), 'O Lance Ofertado deve atender ao Intervalo Mínimo Entre Lances');
});

test('telemetria: só colunas conhecidas, tipos corrigidos, modo e confiança validados', () => {
  const l = linhaTelemetria(base, { decisao: 'x', valor_calculado: '15.904', latencia_ms: -3, confianca: 'talvez', modo: 'qualquer', cookie: 'abc', senha: '1' }, 0);
  assert.equal(l.valor_calculado, 15.9);
  assert.equal(l.latencia_ms, null);
  assert.equal(l.confianca, null);
  assert.equal(l.modo, null);
  assert.ok(!('cookie' in l) && !('senha' in l));
  assert.deepEqual([modoTelemetria({ modo: 'monitorar' }), modoTelemetria({ modo: 'lances', confirmar_cada_lance: true }), modoTelemetria({ modo: 'lances' })], ['sombra', 'assistido', 'automatico']);
});

test('telemetria: banco fora do ar não derruba nada; desligada não grava', async () => {
  const erros = [];
  const t = criarTelemetria({ base, inserir: async () => { throw new Error('banco caiu'); }, loteMs: 1, log: { erro: (m) => erros.push(m) } });
  t.registrar({ decisao: 'a' });
  const r = await t.fechar();
  assert.equal(r.falhas, 1);
  assert.match(erros[0], /banco caiu/);
  const banco = [];
  const off = criarTelemetria({ base, ligada: false, inserir: async (l) => { banco.push(...l); } });
  off.registrar({ decisao: 'a' });
  await off.fechar();
  assert.equal(banco.length, 0);
});

test('telemetria na sessão: SOMBRA, DESCONHECIDO, leitura e encerramento viram linhas', async () => {
  const banco = [];
  const telemetria = criarTelemetria({ base, inserir: async (l) => { banco.push(...l); }, loteMs: 5 });
  let cb = null;
  const adaptador = {
    portal: 'comprasnet', abrir: async () => {}, login: async () => {}, joinAuctionRoom: async () => {},
    lerSala: async () => ({ fase: 'aberta', lances: [{ valor: 99, autor: 'F2', porte: 'demais', nosso: false }], mensagens: [] }),
    watchBids(c) { cb = c; return () => { cb = null; }; }, placeBid: async () => { throw new Error('não deveria enviar'); }, close: async () => {},
  };
  const s = new SessaoReal({
    sessao: { id: 's1', modo: 'monitorar', pregao_ref: 'P', lote_ref: '31' },
    item: { piso: 90, teto: 100, custo: 80, decremento: 0.01, intervaloSeg: 0 },
    adaptador, telemetria, gravar: async () => {}, atualizarSessao: async () => {}, atualizarItem: async () => {}, log: { erro() {} },
  });
  await s.iniciar();
  await esperar(20);
  cb({ tipo: 'desconhecido', motivo: 'sem melhor valor; CPF 123.456.789-09', textoBruto: 'melhor=""' });
  cb({ tipo: 'leitura_ok' });
  await esperar(20);
  await s.encerrar();
  const decisoes = banco.map((l) => l.decisao);
  for (const d of ['conectar', 'sombra', 'pausar', 'retomar', 'encerrar']) assert.ok(decisoes.includes(d), `falta ${d}: ${decisoes}`);
  const sombra = banco.find((l) => l.decisao === 'sombra');
  assert.equal(sombra.valor_calculado, 98.99);
  assert.equal(sombra.categoria_recusa, 'sombra');
  const desc = banco.find((l) => l.estado_depois === 'DESCONHECIDO');
  assert.equal(desc.confianca, 'nula');
  assert.ok(!JSON.stringify(banco).includes('123.456.789-09'));
  assert.ok(banco.every((l) => l.organizacao_id === 'org-1' && l.modo === 'sombra'));
});
