// 11/12: etapa de LANCE FINAL FECHADO (aberto e fechado) nunca é automática; faixa plausível com motivo próprio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decidir, Disputa, SalaSimulada } from '../src/robo/motor.js';
import { decidirV2 } from '../src/robo/motor-v2.js';
import { SessaoReal } from '../worker/sessao.js';
import { LeituraLocal, PonteLocalAdapter } from '../worker/adaptadores/PonteLocalAdapter.js';
import { lerItensComprasnet } from '../worker/adaptadores/ComprasnetAdapter.js';
import { validarObservacao } from '../worker/leitura-confiavel.js';

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const praca = { piso: 90, teto: 100, decremento: 0.01, melhorConcorrente: 95, nossoLance: 96 };

test('fechada: motor antigo e V2 nunca decidem lance na etapa fechada', () => {
  assert.deepEqual(decidir({ ...praca, fase: 'fechada' }), { acao: 'aguardar', motivo: 'fase' });
  assert.equal(decidirV2({ ...praca, fase: 'fechada', estado: 'DECIDINDO', confianca: 'alta' }).acao, 'aguardar');
  assert.equal(lerItensComprasnet([{ titulo: '31 CINTO', situacao: 'Etapa fechada', tempo: '04:10', melhorTexto: 'R$ 15,9500', nossoTexto: 'R$ 16,0000', temCampo: true }])[0].fase, 'fechada');
});

test('fechada: a Disputa nunca chama a sala (nem com lances ligados)', async () => {
  const enviados = [];
  const sala = new SalaSimulada({ inicial: 100, minimoConcorrentes: 80, eventos: [{ tipo: 'fase', fase: 'fechada' }, { tipo: 'lance', autor: 'F2', valor: 95 }, { tipo: 'lance', autor: 'F2', valor: 94 }] });
  sala.enviarLance = async (v) => { enviados.push(v); };
  const d = new Disputa({ sala, piso: 90, teto: 100 });
  d.fase = 'fechada';
  await d.iniciar();
  assert.deepEqual(enviados, []);
});

test('fechada: ponte corrige o robô 1.4.0 (que manda "prorrogacao") pelo texto, e fase desconhecida vira DESCONHECIDO', () => {
  const p = new PonteLocalAdapter({ portal: 'comprasnet', lances: true, limites: { piso: 13, teto: 16 } });
  const base = { restanteMs: 60_000, item: '31', leituraIncompleta: false, lances: [{ valor: 15.95, autor: 'Concorrente', nosso: false }] };
  p.receber(LeituraLocal.parse({ ...base, fase: 'prorrogacao', faseTexto: 'Etapa fechada' }));
  assert.equal(p.ultima.sala.fase, 'fechada');
  p.receber(LeituraLocal.parse({ ...base, fase: null, faseTexto: 'Etapa misteriosa' }));
  assert.equal(p.ultima.sala.leituraIncompleta, true);
  assert.match(p.ultima.sala.motivoLeitura, /fase não reconhecida/);
});

test('fechada: sessão vai para ACAO_HUMANA, sugere o valor e não envia', async () => {
  let cb; const avisos = []; const eventos = [];
  const adaptador = {
    abrir: async () => {}, login: async () => {}, joinAuctionRoom: async () => {},
    lerSala: async () => ({ fase: 'fechada', lances: [{ valor: 95, autor: 'F2', porte: 'demais', nosso: false }], mensagens: [] }),
    watchBids(c) { cb = c; return () => { cb = null; }; }, placeBid: async () => { throw new Error('não deveria enviar'); }, close: async () => {},
  };
  const s = new SessaoReal({
    sessao: { id: 's1', modo: 'lances', confirmar_cada_lance: false, pregao_ref: 'P', lote_ref: '31' },
    item: { piso: 90, teto: 100, custo: 80, decremento: 0.01, intervaloSeg: 0 },
    adaptador, telemetria: { registrar: (e) => eventos.push(e), fechar: async () => {} },
    gravar: async (e) => avisos.push(e), atualizarSessao: async () => {}, atualizarItem: async () => {}, log: { erro() {} },
  });
  s.adaptador.placeBid = async () => { throw new Error('não deveria enviar'); };
  await s.iniciar();
  await esperar(20);
  if (!cb) throw new Error(`sem watchBids: estado=${s.estado} avisos=${JSON.stringify(avisos.map((a) => a.texto))}`);
  cb({ tipo: 'lance', autor: 'F2', valor: 94.5, porte: 'demais' }); // praça mexe: mesmo assim nada sai
  await esperar(30);
  assert.equal(s.estado, 'ACAO_HUMANA');
  const alerta = avisos.find((a) => /LANCE FINAL FECHADO/.test(a.texto || ''));
  assert.ok(alerta, JSON.stringify(avisos.map((a) => a.texto)));
  assert.match(alerta.texto, /Valor sugerido: R\$ 94,99/);
  assert.ok(!avisos.some((a) => a.tipo === 'lance' && a.autor === 'nos'), 'nenhum lance nosso');
  assert.notEqual(s.estado, 'ENCERRADO', 'placeBid nunca foi chamado (ele derrubaria a sessão)');
  await s.encerrar();
});

test('faixa plausível: motivo próprio com valores e limites configuráveis por item', () => {
  const obs = { textoMelhor: 'R$ 3,0000', melhor: 3, fase: 'prorrogacao', seletor: 'x', em: 0 };
  const r = validarObservacao(obs, { teto: 16 });
  assert.equal(r.categoria, 'faixa');
  assert.equal(r.motivo, 'valor da praça fora da faixa plausível (R$ 3,00, faixa R$ 4,80–R$ 24,00)');
  assert.equal(validarObservacao(obs, { teto: 16, faixaMinPct: 10 }).confianca, 'alta', 'item com faixa 10%: aceita');
  const p = new PonteLocalAdapter({ portal: 'comprasnet', lances: true, limites: { piso: 13, teto: 16 }, leituraV2: true });
  p.receber(LeituraLocal.parse({ fase: 'prorrogacao', faseTexto: 'Prorrogação', restanteMs: 60_000, item: '31', leituraIncompleta: false, textoBruto: 'melhor="R$ 3,0000" nosso=""', lances: [{ valor: 3, autor: 'C', nosso: false }] }));
  assert.match(p.ultima.sala.motivoLeitura, /^valor da praça fora da faixa plausível \(R\$ 3,00/);
});
