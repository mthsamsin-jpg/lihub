// Ensaio da BLL no exe (LicitaHub-Robo ensaio-bll): sala SIMULADA e HIPOTÉTICA (worker/simulador-bll.js),
// API falsa, nenhuma rede, nenhum portal. Prova o fluxo do modo BLL do robô do PC: 0 lances reais.
import { criarSalaBll } from './simulador-bll.js';
import { criarRoboBll } from './robo-local-bll.js';
import { BllPcAdapter } from './adaptadores/BllPcAdapter.js';

const ENV = { BLL_LANCE: '1', BLL_AUTO: '1' };
const INFO = { pregao: '71/2026 (SIMULADO)', lote: '1', piso: 40, teto: 50, decremento: 0.1 };
const paraLeitura = (sala, aviso, _em, conexao) => ({ fase: sala?.fase ?? null, lances: sala?.lances || [], aviso, conexao });

function montar({ env = ENV, info = INFO, sala = {}, respostas = [], lanceServidor = true } = {}) {
  const p = criarSalaBll({ intervalo: 1, ranking: [{ autor: 'PARTICIPANTE 12', unidades: 5000 }], ...sala });
  const leituras = [];
  const falas = [];
  let parar = false;
  const ad = new BllPcAdapter({ envPC: env, log: {}, avisar: (t) => falas.push(t), olharCaptchaMs: 5, esperaCaptchaMs: 2000 });
  const robo = criarRoboBll({
    info, env, adaptador: ad, paraLeitura, dizer: (t) => falas.push(t),
    paginas: async () => [p],
    api: async (caminho, corpo) => { if (caminho.includes('leitura')) leituras.push(corpo); return { ok: true, parar, lanceBll: lanceServidor }; }, // lanceBll = ROBO_BLL_LANCE do servidor (simulado)
    perguntar: async () => respostas.shift() ?? 'n',
  });
  return { p, robo, leituras, falas, pedirParar: () => { parar = true; } };
}

const CENARIOS = [
  ['lê a sala e manda a leitura ao LicitaHub', async () => {
    const m = montar(); await m.robo.ciclo();
    if (m.leituras.at(-1)?.fase !== 'aberta') throw new Error('leitura sem fase aberta');
  }],
  ['sem aba da BLL: avisa e não lê nada', async () => {
    const m = montar(); m.robo.adaptador.pagina = null;
    const r = await criarRoboBll({ info: INFO, env: ENV, adaptador: new BllPcAdapter({ envPC: ENV, log: {} }), paraLeitura, dizer() {}, paginas: async () => [], api: async () => ({ ok: true }), perguntar: async () => 'n' }).ciclo();
    if (r !== 'sem_sala') throw new Error(`esperado sem_sala, veio ${r}`);
  }],
  ['BLL_LANCE=0: nada é enviado', async () => {
    const m = montar({ env: {} , respostas: ['s'] }); await m.robo.ciclo();
    if (await m.robo.digitar('49,00') !== 'desligado' || m.p.st.cliques) throw new Error('enviou com BLL_LANCE=0');
  }],
  ['lance com confirmação "n": nada é enviado', async () => {
    const m = montar({ respostas: ['n'] }); await m.robo.ciclo();
    if (await m.robo.digitar('49,00') !== 'cancelado' || m.p.st.cliques) throw new Error('enviou sem confirmação');
  }],
  ['lance com confirmação "s": ✅ com prova e descobre o "PARTICIPANTE N"', async () => {
    const m = montar({ respostas: ['s'] }); await m.robo.ciclo();
    if (await m.robo.digitar('49,00') !== 'aceito') throw new Error(m.falas.at(-1));
    if (m.robo.adaptador.apelido !== 'PARTICIPANTE 397') throw new Error('apelido não aprendido');
  }],
  ['abaixo do piso: recusado pela regra, 0 cliques', async () => {
    const m = montar({ respostas: ['s'] }); await m.robo.ciclo();
    if (await m.robo.digitar('39,00') !== 'recusado_regra' || m.p.st.cliques) throw new Error('passou do piso');
  }],
  ['🧩 captcha: espera a pessoa, relê e decide (sem 2º clique)', async () => {
    const m = montar({ respostas: ['s'] }); await m.robo.ciclo();
    m.p.st.captcha = true;
    setTimeout(() => { m.p.st.captcha = false; m.p.st.concorrente('PARTICIPANTE 397', 4900); }, 60);
    const r = await m.robo.digitar('49,00');
    if (r !== 'aceito' || m.p.st.cliques !== 1) throw new Error(`r=${r} cliques=${m.p.st.cliques}`);
    if (!m.falas.some((t) => /🧩/.test(t))) throw new Error('sem aviso de captcha');
  }],
  ['🔑 logout: avisa, não reloga, automático desliga', async () => {
    const m = montar(); await m.robo.ciclo(); m.p.st.logout = true;
    if (await m.robo.ciclo() !== 'caiu' || !m.falas.some((t) => /🔑/.test(t))) throw new Error('logout não detectado');
  }],
  ['⛔ PARAR TUDO do LicitaHub trava os lances', async () => {
    const m = montar({ respostas: ['s'] }); m.pedirParar(); await m.robo.ciclo();
    if (await m.robo.digitar('49,00') !== 'travado' || m.p.st.cliques) throw new Error('enviou depois do PARAR');
  }],
  ['automático só depois do 1º manual provado', async () => {
    const m = montar(); await m.robo.ciclo();
    if (await m.robo.digitar('auto') !== 'auto_bloqueado') throw new Error('ligou sem apelido');
  }],
  ['automático x 2 concorrentes até o piso: nunca cobre a si mesmo, nunca abaixo do piso', async () => {
    const m = montar({ respostas: ['s'], sala: { ranking: [{ autor: 'PARTICIPANTE 12', unidades: 5000 }, { autor: 'PARTICIPANTE 55', unidades: 5050 }] } });
    await m.robo.ciclo(); await m.robo.digitar('49,90');
    if (await m.robo.digitar('auto') !== 'auto_on') throw new Error('auto não ligou');
    for (let i = 0; i < 300 && m.robo.estado.auto; i += 1) {
      const melhor = Math.min(...m.p.st.ranking.map((x) => x.unidades));
      const lider = m.p.st.ranking.find((x) => x.unidades === melhor).autor;
      const c = i % 2 ? 'PARTICIPANTE 12' : 'PARTICIPANTE 55';
      if (lider === 'PARTICIPANTE 397' && melhor - 13 >= 4100) m.p.st.concorrente(c, melhor - 13);
      await m.robo.ciclo();
      if (lider === 'PARTICIPANTE 397' && melhor - 13 < 4100) break;
    }
    const nossos = m.p.st.lancesNossos;
    if (Math.min(...nossos) < 4000) throw new Error('abaixo do piso');
    if (new Set(nossos).size !== nossos.length) throw new Error('lance repetido');
    const lider = [...m.p.st.ranking].sort((a, b) => a.unidades - b.unidades)[0].autor;
    if (lider !== 'PARTICIPANTE 397') throw new Error(`terminou em ${lider}`);
  }],
  ['🔒 fechada: automático desliga e o lance único pede 2 confirmações', async () => {
    const m = montar({ respostas: ['s', 'n'] }); await m.robo.ciclo();
    m.p.st.fase = 'ETAPA FECHADA'; await m.robo.ciclo();
    const r = await m.robo.digitar('45,00');
    if (r !== 'cancelado' || m.p.st.cliques) throw new Error(`fechada enviou com 1 confirmação (${r})`);
  }],
];

export async function ensaioBll({ dizer = () => {} } = {}) {
  const cenarios = [];
  for (const [nome, fn] of CENARIOS) {
    try { await fn(); cenarios.push({ nome, ok: true }); } catch (e) { cenarios.push({ nome, ok: false, erro: e.message }); }
  }
  dizer(`${cenarios.filter((c) => c.ok).length}/${cenarios.length} cenários verdes.`);
  return { passou: cenarios.every((c) => c.ok), cenarios, lancesReais: 0 };
}
