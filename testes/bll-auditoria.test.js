// Testes de CARACTERIZAÇÃO da auditoria do código da BLL (docs/licitahub-evolucao/diagnostico-bll/AUDITORIA-CODIGO.md).
// Não corrigem nada: descrevem o comportamento ATUAL. A "página" abaixo é um navegador FALSO e HIPOTÉTICO
// (não é captura da BLL): só reproduz o que o BllAdapter espera ver, para provar o que o código faz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BllAdapter, salaDoLote, lerLotesBll, lerRankingBll, teclasDaSenha, salaAindaFechada } from '../worker/adaptadores/BllAdapter.js';
import { SELETORES } from '../worker/adaptadores/seletores.js';
import { criarDiferenciador, lerReais } from '../worker/adaptadores/playwright.js';
import { lerMoedaBll } from '../worker/bll-lance.js';
import { SalaReal } from '../worker/sessao.js';

const fases = SELETORES.bll.sala.fases;
const NOSSA = 'EMPRESA EXEMPLO COMERCIO LTDA'; // fictícia

/** Navegador falso (HIPOTÉTICO). resposta: 'nada' (captcha/sem retorno), 'esvazia' (campo volta vazio), 'erro'. */
function paginaFalsa({ resposta = 'nada', linhas, ranking = [], travou = false } = {}) {
  const st = { valor: '', cliques: 0, recargas: 0, travou };
  st.linhas = linhas || [{ lote: '1', descricao: 'X', inicio: '', faseTexto: 'DISPUTA', primeiroColocado: 'OUTRA', melhorLanceTexto: '10,00' }];
  const loc = (sel) => ({
    first() { return this; },
    filter() { return { ...loc('__vazio__'), count: async () => 0 }; },
    count: async () => (String(sel).includes('spnPushAlert') && st.travou ? 1 : 0),
    isVisible: async () => sel === '#Value',
    waitFor: async () => {},
    fill: async (t) => { if (sel === '#Value') st.valor = t; },
    inputValue: async () => st.valor,
    innerText: async () => (sel === '#BatchAndProcess' ? 'LOTE: 1 FASE: DISPUTA' : ''),
    click: async () => { if (sel === '#PerformBidBtn') { st.cliques += 1; if (resposta === 'esvazia') st.valor = ''; } },
  });
  const pagina = {
    st,
    locator: loc,
    evaluate: async (fn) => (fn.name === 'lerLotesNaPagina' ? st.linhas : fn.name === 'lerRankingNaPagina' ? ranking : undefined),
    waitForFunction: async () => { if (st.valor !== '') throw new Error('Timeout 15000ms'); },
    waitForSelector: async (s) => { if (resposta === 'erro' && s.includes('errorModal')) return; throw new Error('Timeout 15000ms'); },
    waitForTimeout: async () => {},
    reload: async () => { st.recargas += 1; st.travou = false; },
  };
  return pagina;
}

function adaptador(pagina) {
  const a = new BllAdapter({ credencial: null, carregarPlaywright: async () => ({}), log: {}, razaoSocial: NOSSA, intervaloEdital: 0.01, seletores: { ...SELETORES.bll, validado: true } }); // mapa liberado SÓ no teste
  a.pagina = pagina;
  a.loteAlvo = '1';
  return a;
}

test('F01 CORRIGIDO (Etapa A): sem resposta em 15 s -> ❓ DESCONHECIDO; o reenvio automático é BLOQUEADO até nova confirmação', async () => {
  const p = paginaFalsa({ resposta: 'nada' });
  const sala = new SalaReal({ adaptador: adaptador(p), piso: 1, teto: 100, modo: 'lances' });
  const e1 = await sala.enviarLance(9.5).catch((e) => e);
  assert.equal(e1.codigo, 'lance_desconhecido');
  assert.equal(e1.recuperavel, true);
  assert.match(e1.message, /DESCONHECIDO.*NÃO reenvio/);
  const e2 = await sala.enviarLance(9.5).catch((e) => e); // automático: relê, não acha, pede confirmação
  assert.equal(e2.codigo, 'reconfirmar');
  assert.equal(p.st.cliques, 1); // o mesmo lance NÃO saiu duas vezes
  await sala.enviarLance(9.5, { manual: true }).catch(() => {}); // só com nova confirmação do usuário
  assert.equal(p.st.cliques, 2);
});

test('F02 CORRIGIDO (Etapa A): campo vazio sem o nosso no ranking -> DESCONHECIDO, nunca "enviado"', async () => {
  const p = paginaFalsa({ resposta: 'esvazia', ranking: [] });
  const tentativas = [];
  const sala = new SalaReal({ adaptador: adaptador(p), piso: 1, teto: 100, modo: 'lances' });
  sala.aoTentativa = (t) => tentativas.push(t);
  await sala.enviarLance(9.5).catch(() => {});
  assert.equal(tentativas[0].ok, false);
  await assert.rejects(adaptador(paginaFalsa({ resposta: 'esvazia' })).placeBid(9.5), (e) => e.codigo === 'lance_desconhecido');
});

test('F03 CORRIGIDO (Etapa A): o nosso lance na LISTA é reconhecido como nosso', () => {
  const eventos = [];
  const novidade = criarDiferenciador((e) => eventos.push(e));
  const foto = (autor, v) => salaDoLote(lerLotesBll([{ lote: '1', faseTexto: 'DISPUTA', primeiroColocado: autor, melhorLanceTexto: v }], fases), '1', { razao: NOSSA });
  novidade(foto('OUTRA', '10,00'));
  novidade(foto(NOSSA, '9,50'));
  const nosso = eventos.filter((e) => e.tipo === 'lance' && e.valor === 9.5)[0];
  assert.equal(nosso.nosso, true);
});

test('F04 CORRIGIDO (Etapa A): nome abreviado/mascarado vira DÚVIDA (quem: desconhecido), não concorrente', () => {
  const r = lerRankingBll([{ autor: 'EMPRESA EXEMPLO COMERCIO', valorTexto: '9,50' }, { autor: 'Licitante 2', valorTexto: '9,60' }], NOSSA);
  assert.equal(r[0].nosso, true); // só sufixo (LTDA) é ignorado...
  const r2 = lerRankingBll([{ autor: 'EMPRESA EXEMPLO COM', valorTexto: '9,50' }], NOSSA);
  assert.equal(r2[0].nosso, false);
  assert.equal(r2[0].quem, 'desconhecido'); // CORRIGIDO (Etapa A): abreviação = dúvida, não "concorrente"
});

test('F05 CORRIGIDO (Etapa A): a sala da BLL usa lerMoedaBll (inteiro); lerReais fica só no legado', () => {
  assert.equal(lerMoedaBll('R$ 1.234'), 123400);
  assert.equal(lerMoedaBll('1,2345', 4), 12345);
  assert.equal(lerLotesBll([{ lote: '1', faseTexto: 'DISPUTA', melhorLanceTexto: 'R$ 1.234' }], fases)[0].melhorLance, 1234);
  assert.equal(lerReais('1.234,56'), 1234.56);
  assert.equal(lerReais('R$ 1.234'), 1.23); // "mil duzentos e trinta e quatro" lido como R$ 1,23
  assert.equal(lerReais('1,2345'), 1.23); // 4 casas arredondadas para 2
});

test('F06 CORRIGIDO (Etapa A): lote "01" casa com o lote "1" da lista', async () => {
  const p = paginaFalsa();
  const a = adaptador(p);
  a.loteAlvo = '01';
  await assert.rejects(a.placeBid(9.5), (e) => e.codigo === 'lance_desconhecido'); // passou do lote; sem prova -> ❓
  assert.equal(p.st.cliques, 1);
});

test('F07 CORRIGIDO (12/12): erro do teclado virtual NÃO revela dígito da senha', () => {
  assert.throws(() => teclasDaSenha('7', ['1 ou 2', '3 ou 4']), (e) => !/\d/.test(e.message));
});

test('F08 (P1): sem cronômetro, o diferenciador nunca emite "tempo" (motor cego para prorrogação/fim)', () => {
  const eventos = [];
  const novidade = criarDiferenciador((e) => eventos.push(e));
  for (let i = 0; i < 3; i += 1) novidade(salaDoLote(lerLotesBll([{ lote: '1', faseTexto: 'PRORROGAÇÃO AUTOMÁTICA', melhorLanceTexto: '10,00' }], fases), '1'));
  assert.equal(eventos.some((e) => e.tipo === 'tempo'), false);
  assert.equal(eventos.find((e) => e.tipo === 'fase').fimEm, null);
});

test('F09 CORRIGIDO no adaptador (Etapa B): a função pura continua igual, mas lerSala detecta o login antes dela (teste "🔑 sessao_caiu")', () => {
  const r = salaAindaFechada({ lotes: [], textoPagina: 'Entrar E-mail Senha', disputaEm: new Date(Date.now() + 3_600_000).toISOString() });
  assert.equal(r.fechada, true);
  const depois = salaAindaFechada({ lotes: [], textoPagina: 'Entrar E-mail Senha', disputaEm: null });
  assert.equal(depois.fechada, false); // sem data: vira erro "nenhum lote" e, na 3ª, queda
});

test('F10 CORRIGIDO (Etapa B): placeBid NUNCA recarrega a página (F5) no meio do lance', async () => {
  const p = paginaFalsa({ resposta: 'esvazia', travou: true });
  await adaptador(p).placeBid(9.5).catch(() => {});
  assert.equal(p.st.recargas, 0);
});

test('F11 (P1): fase reconhecida mas fora das de lance -> recusa local com codigo "lance" (recuperável na sala)', async () => {
  const p = paginaFalsa({ linhas: [{ lote: '1', faseTexto: 'TEMPO ALEATÓRIO', melhorLanceTexto: '10,00' }] }); // texto HIPOTÉTICO
  const sala = new SalaReal({ adaptador: adaptador(p), piso: 1, teto: 100, modo: 'lances' });
  const e = await sala.enviarLance(9.5).catch((x) => x);
  assert.match(e.message, /Fase lida no lote 1/);
  assert.equal(e.recuperavel, true);
  assert.equal(p.st.cliques, 0);
});

test('F12 CORRIGIDO (12/12): a trava do AUTOMÁTICO bloqueia a BLL (cadeia PENDENTE_CAPTURA) e o Compras.gov', async () => {
  const { automaticoLiberado } = await import('../worker/leitura-confiavel.js');
  assert.equal(automaticoLiberado('bll').ok, false);
  assert.equal(automaticoLiberado('comprasnet').ok, false);
});

test('F13 CORRIGIDO (Etapa A): a BLL usa lerMoedaBll ("1.234" = 1.234,00 na sala); lerReais/lerValorBR ficam no legado', async () => {
  assert.equal(lerMoedaBll('1.234'), 123400);
  const { lerValorBR } = await import('../worker/leitura-confiavel.js');
  assert.equal(lerValorBR('1.234').ok, false);
  assert.equal(lerReais('1.234'), 1.23);
});

test('Etapa B: sem intervalo (sala/edital/digitado) o lance NÃO sai', async () => {
  const p = paginaFalsa({ resposta: 'esvazia' });
  const a = adaptador(p);
  a.intervaloEdital = null;
  await assert.rejects(a.placeBid(9.5), (e) => e.codigo === 'sem_intervalo');
  assert.equal(p.st.cliques, 0);
});

test('Etapa B: sala sem lotes com tela de login -> 🔑 sessao_caiu (sem relogar)', async () => {
  const p = paginaFalsa({ linhas: [] });
  p.url = () => 'https://bllcompras.com/Home/Login';
  await assert.rejects(adaptador(p).lerSala(), (e) => e.codigo === 'sessao_caiu' && /🔑/.test(e.message));
});

test('Etapa B: "encerrada" só depois de 2 leituras seguidas', async () => {
  const p = paginaFalsa({ linhas: [{ lote: '1', faseTexto: 'DISPUTA', melhorLanceTexto: '10,00' }] });
  const a = adaptador(p);
  assert.equal((await a.lerSala()).fase, 'aberta');
  p.st.linhas = [{ lote: '1', faseTexto: 'DISPUTA ENCERRADA', melhorLanceTexto: '10,00' }];
  assert.equal((await a.lerSala()).fase, 'aberta'); // 1ª leitura: mantém
  assert.equal((await a.lerSala()).fase, 'encerrada'); // 2ª: confirma
});
