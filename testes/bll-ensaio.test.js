// Etapa E: ensaio no SIMULADOR HIPOTÉTICO da BLL (testes/apoio/simulador-bll.js). Nada aqui toca portal real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BllAdapter } from '../worker/adaptadores/BllAdapter.js';
import { SELETORES } from '../worker/adaptadores/seletores.js';
import { decidirAutomaticoBll } from '../worker/bll-lance.js';
import { criarSalaBll } from './apoio/simulador-bll.js';

const NOSSA = 'EMPRESA EXEMPLO COMERCIO LTDA'; // fictícia
function robo(pagina, extra = {}) {
  const a = new BllAdapter({ credencial: null, carregarPlaywright: async () => ({}), log: { aviso() {}, info() {} }, razaoSocial: NOSSA, seletores: { ...SELETORES.bll, validado: true }, ...extra });
  a.pagina = pagina; a.loteAlvo = '1';
  return a;
}

test('ensaio: 1º lance MANUAL provado aprende o apelido; depois o automático reconhece o nosso', async () => {
  const p = criarSalaBll({ ranking: [{ autor: 'PARTICIPANTE 12', unidades: 4500 }] });
  const a = robo(p);
  const r = await a.placeBid(44.0, undefined, { manual: true });
  assert.equal(r.status, 'aceito');
  assert.equal(a.apelido, 'PARTICIPANTE 397');
  const sala = await a.lerSala();
  assert.equal(sala.lances.find((l) => l.unidades === 4400).nosso, true);
  assert.equal(a.tipoLance, 'unitario');
});

test('ensaio: automático sem apelido (antes do 1º manual) NÃO lança', async () => {
  const p = criarSalaBll({ ranking: [{ autor: 'PARTICIPANTE 12', unidades: 4500 }] });
  await assert.rejects(robo(p).placeBid(44.0), (e) => e.codigo === 'nosso_desconhecido');
  assert.equal(p.st.cliques, 0);
});

test('ensaio: automático vs 2 concorrentes até o piso, nunca cobre a si mesmo, nunca abaixo do piso', async () => {
  const p = criarSalaBll({ intervalo: 1, ranking: [{ autor: 'PARTICIPANTE 12', unidades: 5000 }, { autor: 'PARTICIPANTE 55', unidades: 5100 }] });
  const a = robo(p);
  const piso = 4000; const teto = 5000; const dec = 10;
  await a.placeBid(49.9, undefined, { manual: true }); // pré-voo: 1º manual
  const conc = ['PARTICIPANTE 12', 'PARTICIPANTE 55'];
  let rodada = 0; let enviados = 0; let esperas = 0; let fim = null;
  while (rodada < 400 && !fim) {
    rodada += 1;
    // concorrente da vez cobre o melhor se ainda tiver margem (pisos deles: 4100 e 4050)
    const c = conc[rodada % 2]; const pisoC = c === 'PARTICIPANTE 12' ? 4100 : 4050;
    const melhorAgora = Math.min(...p.st.ranking.map((x) => x.unidades));
    if (melhorAgora - 7 >= pisoC && rodada % 3 !== 0) p.st.concorrente(c, melhorAgora - 7);
    const sala = await a.lerSala();
    const melhor = [...sala.lances].sort((x, y) => x.unidades - y.unidades)[0];
    const meuU = sala.lances.filter((l) => l.nosso).map((l) => l.unidades)[0] ?? null;
    const d = decidirAutomaticoBll({ fase: sala.fase, melhor, meuU, pisoU: piso, tetoU: teto, decU: dec, intU: 1, ctx: a.ctxNosso(), ultimoComando: a.comandos.ultimo({ sessao: a.sessaoId, item: '1' }) });
    if (d.acao === 'lance') {
      assert.ok(d.unidades >= piso, 'nunca abaixo do piso');
      assert.notEqual(melhor.quem, 'nosso', 'nunca cobre a si mesmo');
      const r = await a.placeBid(d.unidades / 100);
      assert.equal(r.status, 'aceito');
      enviados += 1;
    } else if (d.acao === 'esperar') {
      esperas += 1;
      if (melhor.quem === 'nosso' && melhor.unidades - 7 < 4050) fim = 'ganhando';
    } else fim = d.acao;
  }
  assert.ok(enviados > 5);
  assert.ok(esperas > 0);
  assert.ok(Math.min(...p.st.lancesNossos) >= piso);
  assert.equal(new Set(p.st.lancesNossos).size, p.st.lancesNossos.length, 'nenhum lance repetido');
  const melhorFinal = [...p.st.ranking].sort((x, y) => x.unidades - y.unidades)[0];
  assert.equal(melhorFinal.autor, 'PARTICIPANTE 397');
  assert.ok(['ganhando', 'piso'].includes(fim) || fim === null);
});

test('ensaio: captcha -> ❓ DESCONHECIDO, sem 2º clique; resolvido, a releitura decide', async () => {
  const p = criarSalaBll({ ranking: [{ autor: 'PARTICIPANTE 12', unidades: 4500 }] });
  const a = robo(p);
  p.st.captcha = true;
  await assert.rejects(a.placeBid(44.0, undefined, { manual: true }), (e) => e.codigo === 'lance_desconhecido');
  assert.equal(p.st.cliques, 1);
  // a pessoa resolveu o captcha e o lance entrou
  p.st.captcha = false; p.st.concorrente('PARTICIPANTE 397', 4400);
  await assert.rejects(a.placeBid(43.0, undefined, { manual: true }), (e) => e.codigo === 'ja_aceito');
  assert.equal(p.st.cliques, 1, 'não reenviou');
});

test('ensaio: recusa da BLL (erro) vira ❌ com o texto; aviso sem prova vira ❓', async () => {
  const p = criarSalaBll({ ranking: [{ autor: 'PARTICIPANTE 12', unidades: 4500 }] });
  p.st.recusar = 'Lance inválido.';
  await assert.rejects(robo(p).placeBid(44.0, undefined, { manual: true }), (e) => e.codigo === 'lance' && /Lance inválido/.test(e.message));
  const q = criarSalaBll({ ranking: [{ autor: 'PARTICIPANTE 12', unidades: 4500 }] });
  q.st.aviso = 'Lance registrado.'; // aceito + toast
  assert.equal((await robo(q).placeBid(44.0, undefined, { manual: true })).status, 'aceito');
});

test('ensaio: 4 casas, fases, logout e encerramento', async () => {
  const p = criarSalaBll({ casas: 4, intervalo: 1, ranking: [{ autor: 'PARTICIPANTE 12', unidades: 4500 }] });
  const a = robo(p, { casas: 4 });
  assert.equal((await a.placeBid(0.4499, undefined, { manual: true })).status, 'aceito');
  assert.deepEqual(p.st.lancesNossos, [4499]);
  p.st.fase = 'ETAPA FECHADA';
  assert.equal((await a.lerSala()).fase, 'fechada');
  await assert.rejects(a.placeBid(0.4400), /Fase lida/);
  p.st.fase = 'TEMPO ALEATÓRIO';
  assert.equal((await a.lerSala()).fase, 'aberta_aleatorio');
  p.st.fase = 'DISPUTA ENCERRADA';
  assert.notEqual((await a.lerSala()).fase, 'encerrada');
  assert.equal((await a.lerSala()).fase, 'encerrada');
  p.st.logout = true;
  await assert.rejects(a.lerSala(), (e) => e.codigo === 'sessao_caiu');
});

test('ensaio: nome abreviado no ranking não é tratado como concorrente', async () => {
  const p = criarSalaBll({ nosso: 'EMPRESA EXEMPLO COM', ranking: [{ autor: 'EMPRESA EXEMPLO COM', unidades: 4400 }, { autor: 'OUTRA SA', unidades: 4500 }] });
  await assert.rejects(robo(p).placeBid(43.0), (e) => e.codigo === 'nosso_desconhecido');
  assert.equal(p.st.cliques, 0);
});

test('estratégia: fechada pede confirmação; decremento < intervalo para; ❓ para', () => {
  const base = { melhor: { unidades: 5000, autor: 'X LTDA', quem: 'outro' }, pisoU: 4000, tetoU: 5000, decU: 10, intU: 1, ctx: { razao: NOSSA } };
  assert.equal(decidirAutomaticoBll({ ...base, fase: 'fechada' }).acao, 'confirmar_usuario');
  assert.equal(decidirAutomaticoBll({ ...base, fase: 'aberta', decU: 0 }).acao, 'parar');
  assert.equal(decidirAutomaticoBll({ ...base, fase: 'aberta', ultimoComando: { estado: 'desconhecido' } }).acao, 'parar');
  assert.equal(decidirAutomaticoBll({ ...base, fase: 'desconhecida' }).acao, 'parar');
  assert.deepEqual(decidirAutomaticoBll({ ...base, fase: 'aberta' }), { acao: 'lance', unidades: 4990 });
  assert.deepEqual(decidirAutomaticoBll({ ...base, fase: 'aberta', melhor: { unidades: 4005, quem: 'outro' } }), { acao: 'lance', unidades: 4000 });
  assert.equal(decidirAutomaticoBll({ ...base, fase: 'aberta', melhor: { unidades: 4000, quem: 'outro' } }).acao, 'piso');
});
