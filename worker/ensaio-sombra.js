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

/**
 * Exe 1.5.0: ensaio de LANCES no simulador (sem portal, sem rede). Liga ROBO_LEITURA_V2 e
 * ROBO_EXECUTOR_V2 só durante o ensaio. O "PC" roda o executarLance real e as conferências reais
 * do ComprasnetAdapter (dupla leitura + 3ª trava) contra uma sala roteirizada; o clique é SIMULADO:
 * nada sai do processo. Mostra: leituras, decisões, dupla leitura barrando divergência, watchdog,
 * alerta de layout, alerta de faixa e 0 lances enviados ao portal.
 */
export const ROTEIRO_LANCES = [
  { tipo: 'sala', fase: 'aberta', melhorLance: 15.95, nossoLance: 16, divergir: true, nota: 'concorrente 15,95 · o PC vai ler a sala DIVERGENTE na dupla leitura' },
  { tipo: 'sala', fase: 'aberta', melhorLance: 15.9, nossoLance: 16, nota: 'concorrente 15,90 · dupla leitura coerente' },
  { tipo: 'silencio', nota: 'sala muda (nenhuma leitura) por mais que o watchdog' },
  { tipo: 'layout', nota: 'nenhum item reconhecido na tela (layout mudou?)' },
  { tipo: 'sala', fase: 'aberta', melhorLance: 3, nossoLance: 15.85, nota: 'praça R$ 3,00 (fora da faixa plausível)' },
  { tipo: 'sala', fase: 'encerrada', melhorLance: 15.85, nossoLance: 15.85, nota: 'item encerrado' },
];

export async function ensaioLances({ dizer = console.log, passoMs = 400, watchdogMs = 1500 } = {}) {
  const { ComprasnetAdapter } = await import('./adaptadores/ComprasnetAdapter.js');
  const { executarLance, paraLeitura } = await import('./robo-local.js');
  const esperar = (ms) => new Promise((r) => { setTimeout(r, ms); });
  const brl = (v) => Number(v).toFixed(4).replace('.', ',');
  const antes = { l: process.env.ROBO_LEITURA_V2, e: process.env.ROBO_EXECUTOR_V2 };
  process.env.ROBO_LEITURA_V2 = '1';
  process.env.ROBO_EXECUTOR_V2 = '1';
  const feed = [];
  const tele = [];
  const pc = { leituras: [], decisoes: [], barradosDupla: 0, conferidosOk: 0, cliquesSimulados: 0 };
  let enviadosAoPortal = 0;
  let salaPC = null;
  let divergir = false;
  try {
    const ponte = new PonteLocalAdapter({ portal: 'comprasnet', lances: true, limites: { piso: 13, teto: 16 }, leituraV2: true, executorV2: true, passoMinimo: 0.05, proposta: 16, intervaloMs: 50, silencioMs: 10_000, watchdogMs });
    ponte.registrarVersao?.('1.5.0');
    const sessao = new SessaoReal({
      sessao: { id: 'ensaio-lances', modo: 'lances', confirmar_cada_lance: false, pregao_ref: 'ENSAIO 2/2026', lote_ref: '31' },
      item: { teto: 16, piso: 13, custo: 10, decremento: 0.05, intervaloSeg: 0, nossoPorte: 'me', fugirEmpate: false },
      adaptador: ponte,
      gravar: async (ev) => { feed.push(ev); dizer(`  feed · ${ev.tipo}${ev.valor != null ? ` · R$ ${Number(ev.valor).toFixed(2).replace('.', ',')}` : ''}${ev.texto ? ` · ${ev.texto}` : ''}`); },
      telemetria: { ligada: true, estado: {}, base: {}, registrar: (t) => { tele.push(t); }, fechar: async () => ({}) },
      atualizarSessao: async () => {}, atualizarItem: async () => {}, log: { erro: (t) => dizer(`  erro · ${t}`), info() {} },
    });
    // O "PC": mesma conferência do ComprasnetAdapter, lendo a sala roteirizada; o clique é simulado.
    const adaptadorPC = {
      itemAlvo: '31',
      lerItemAlvo: async () => {
        if (!salaPC) return null;
        if (divergir) { divergir = false; return { ...salaPC, melhor: salaPC.melhor - 0.1 }; }
        return { ...salaPC };
      },
      conferirAntesDoClique: ComprasnetAdapter.prototype.conferirAntesDoClique,
      async placeBid(valor, opcoes) {
        await this.conferirAntesDoClique(valor, opcoes);
        pc.conferidosOk += 1;
        pc.cliquesSimulados += 1; // NADA é enviado: não existe portal neste ensaio
        dizer(`  PC · conferências OK para R$ ${valor.toFixed(2).replace('.', ',')} → clique SIMULADO (nada enviado)`);
      },
    };
    const fencing = { maior: 0 };
    const rodarPC = async () => {
      const c = await ponte.proximoComando(0);
      if (!c) return;
      pc.decisoes.push(c.valor);
      dizer(`  PC · comando ${c.id ?? ''} R$ ${Number(c.valor).toFixed(2).replace('.', ',')} (token ${c.token ?? '-'}, dupla leitura ${c.duplaLeitura ? 'sim' : 'não'})`);
      const r = await executarLance(adaptadorPC, c, { naSala: true, recebido: Date.now(), fencing });
      if (!r.ok) {
        if (/LEITURA_DIVERGENTE/.test(r.erro)) pc.barradosDupla += 1;
        dizer(`  PC · NÃO enviado: ${r.erro}`);
      }
      ponte.resultadoComando({ id: c.id, ...r });
    };
    const iniciando = sessao.iniciar();
    for (const passo of ROTEIRO_LANCES) {
      dizer(`Sala simulada: ${passo.nota}`);
      if (passo.tipo === 'silencio') { await esperar(watchdogMs * 3); continue; }
      const linhas = passo.tipo === 'layout' ? [] : [{ item: '31', descricao: 'Item de ensaio', restanteMs: 60_000, podeDarLance: true, intervaloMinimo: 0.05, faseTexto: passo.fase === 'encerrada' ? 'Encerrado' : 'Aberto para lances', textoBruto: `melhor="R$ ${brl(passo.melhorLance)}" nosso="R$ ${brl(passo.nossoLance)}"`, fase: passo.fase, melhorLance: passo.melhorLance, nossoLance: passo.nossoLance }];
      salaPC = passo.tipo === 'layout' ? null : { fase: passo.fase, melhor: passo.melhorLance, nosso: passo.nossoLance };
      divergir = !!passo.divergir;
      pc.leituras.push(passo.nota);
      ponte.receber(LeituraLocal.parse(paraLeitura(salaDoItem(linhas, '31'), null, Date.now(), 'na_sala')));
      await esperar(passoMs);
      await rodarPC();
      await esperar(100);
    }
    await sessao.encerrar('Ensaio de lances encerrado.');
    await Promise.race([iniciando, esperar(2000)]);
  } finally {
    for (const [k, v] of [['ROBO_LEITURA_V2', antes.l], ['ROBO_EXECUTOR_V2', antes.e]]) { if (v == null) delete process.env[k]; else process.env[k] = v; }
  }
  const textos = [...feed.map((e) => e.texto || ''), ...tele.map((t) => `${t.decisao || ''} ${t.motivo || ''}`)];
  const r = {
    leituras: pc.leituras.length,
    decisoes: pc.decisoes,
    duplaLeituraBarrou: pc.barradosDupla,
    conferidosOk: pc.conferidosOk,
    watchdog: feed.some((e) => e.tipo === 'alerta' && /watchdog/i.test(e.texto || '')),
    alertaLayout: feed.some((e) => e.tipo === 'alerta' && /layout do portal pode ter mudado/i.test(e.texto || '')),
    alertaFaixa: feed.some((e) => e.tipo === 'alerta' && /fora da faixa plausível/i.test(e.texto || '')),
    enviadosAoPortal,
  };
  r.passou = r.decisoes.length > 0 && r.duplaLeituraBarrou > 0 && r.watchdog && r.alertaLayout && r.alertaFaixa && enviadosAoPortal === 0;
  return r;
}
