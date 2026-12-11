// Ensaio de SOMBRA sem portal e sem rede (Etapa 0.5): roda dentro do próprio robô do PC
// ("LicitaHub-Robo.exe ensaio") o mesmo caminho de uma disputa real, com a sala SIMULADA:
//   linhas do Compras.gov.br -> salaDoItem -> paraLeitura -> PonteLocalAdapter -> SessaoReal (SOMBRA)
// e um "PC" que buscaria os comandos de lance e os passaria ao SimuladorAdapter (que nunca envia).
// Passa se: lê, entra em DESCONHECIDO na leitura incompleta, decide ("daria lance") e NENHUM
// comando de lance é criado.
import { salaDoItem } from './adaptadores/ComprasnetAdapter.js';
import { LeituraLocal, PonteLocalAdapter } from './adaptadores/PonteLocalAdapter.js';
import { SimuladorAdapter } from './adaptadores/SimuladorAdapter.js';
import { SessaoReal } from './sessao.js';

/** Roteiro da sala simulada (item 31, nosso valor R$ 16,00, intervalo mínimo R$ 0,05). */
export const ROTEIRO = [
  { fase: 'aberta', faseTexto: 'Aberto para lances', melhorLance: null, nossoLance: 16, nota: 'fase aberta SEM o melhor valor (caso de 09/12)' },
  { fase: 'aberta', faseTexto: 'Aberto para lances', melhorLance: 15.95, nossoLance: 16, nota: 'melhor valor lido: 15,95 (concorrente)' },
  { fase: 'aberta', faseTexto: 'Aberto para lances', melhorLance: 15.8, nossoLance: 16, nota: 'concorrente baixa para 15,80' },
  { fase: 'prorrogacao', faseTexto: 'Prorrogação', melhorLance: 15.5, nossoLance: 16, nota: 'prorrogação, 15,50' },
  { fase: 'encerrada', faseTexto: 'Encerrado', melhorLance: 15.5, nossoLance: 16, nota: 'item encerrado' },
];

export async function ensaioSombra({ dizer = console.log, passoMs = 400 } = {}) {
  const esperar = (ms) => new Promise((r) => { setTimeout(r, ms); });
  const feed = [];
  const ponte = new PonteLocalAdapter({ portal: 'comprasnet', lances: false, intervaloMs: 50, silencioMs: 10_000 });
  ponte.registrarVersao?.('1.4.0');
  const portal = new SimuladorAdapter({ log: { info() {}, aviso() {} } });
  const sessao = new SessaoReal({
    sessao: { id: 'ensaio', modo: 'monitorar', pregao_ref: 'ENSAIO 1/2026', lote_ref: '31' },
    item: { teto: 16, piso: 13, custo: 10, decremento: 0.05, intervaloSeg: 0, nossoPorte: 'me', fugirEmpate: false },
    adaptador: ponte,
    gravar: async (ev) => { feed.push(ev); dizer(`  feed · ${ev.tipo}${ev.valor != null ? ` · R$ ${Number(ev.valor).toFixed(2).replace('.', ',')}` : ''}${ev.fase ? ` · ${ev.fase}` : ''}${ev.texto ? ` · ${ev.texto}` : ''}`); },
    atualizarSessao: async () => {}, atualizarItem: async () => {}, log: { erro: (t) => dizer(`  erro · ${t}`), info() {} },
  });
  let comandos = 0;
  let enviadosAoPortal = 0;
  const pc = async () => {
    const c = await ponte.proximoComando(0);
    if (!c) return;
    comandos += 1;
    try { await portal.placeBid(c.valor); enviadosAoPortal += 1; } catch { /* o simulador nunca envia */ }
  };
  const iniciando = sessao.iniciar();
  for (const passo of ROTEIRO) {
    dizer(`Sala simulada: ${passo.nota}`);
    const sala = salaDoItem([{ item: '31', descricao: 'Item de ensaio', restanteMs: 60_000, podeDarLance: true, intervaloMinimo: 0.05, textoBruto: `melhor="${passo.melhorLance ?? ''}" nosso="${passo.nossoLance}"`, ...passo }], '31');
    const { paraLeitura } = await import('./robo-local.js');
    ponte.receber(LeituraLocal.parse(paraLeitura(sala, null, Date.now(), 'na_sala')));
    await esperar(passoMs);
    await pc();
  }
  await iniciando;
  await sessao.encerrar('Ensaio encerrado.');
  const resultado = {
    leituras: ROTEIRO.length,
    desconhecido: feed.some((e) => /DESCONHECIDO/.test(e.texto || '')),
    decisoesSombra: feed.filter((e) => /SOMBRA: o robô daria lance/.test(e.texto || '')).length,
    comandosDeLance: comandos,
    enviadosAoPortal,
  };
  resultado.passou = resultado.desconhecido && resultado.decisoesSombra > 0 && comandos === 0 && enviadosAoPortal === 0;
  return resultado;
}
