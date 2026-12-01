import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertasDasPropostas, criarVigiaPropostas, dataBrasilia, lerPropostasBll, montarEmailProposta } from '../worker/vigia-propostas.js';

const linha = (processo, situacao, disputa) => ['', 'MUNICIPIO DE BARIRI', processo, 'PREGÃO ELETRÔNICO', 'BARIRI-SP', situacao, '30/11/2026 13:00', disputa, '30/11/2026 09:00', '', ''];

test('dataBrasilia lê o horário de Brasília', () => {
  assert.equal(dataBrasilia('30/11/2026 14:00').toISOString(), '2026-11-30T17:00:00.000Z');
  assert.equal(dataBrasilia('amanhã'), null);
});

test('lerPropostasBll ignora cabeçalho e linhas vazias', () => {
  const p = lerPropostasBll([['Promotor', 'Processo'], linha('58/2026', 'RECEPÇÃO DE PROPOSTAS', '30/11/2026 14:00'), []]);
  assert.equal(p.length, 1);
  assert.equal(p[0].situacao, 'RECEPCAO DE PROPOSTAS');
  assert.equal(p[0].processo, '58/2026');
});

test('alertas: agendada, em breve, disputa e encerradas', () => {
  const agora = new Date('2026-11-30T12:00:00-03:00');
  const ps = lerPropostasBll([
    linha('1/2026', 'RECEPÇÃO DE PROPOSTAS', '02/12/2026 09:00'),
    linha('2/2026', 'AGUARDANDO DISPUTA', '30/11/2026 12:40'),
    linha('3/2026', 'DISPUTA', '30/11/2026 09:00'),
    linha('4/2026', 'HOMOLOGADO', '30/11/2026 12:30'),
    linha('5/2026', 'HABILITAÇÃO', '09/11/2026 09:00'),
  ]);
  const a = alertasDasPropostas(ps, { agora });
  assert.deepEqual(a.map((x) => [x.proposta.processo, x.motivo]), [['1/2026', 'agendada'], ['2/2026', 'em_breve'], ['3/2026', 'disputa']]);
  assert.match(a[1].texto, /em 40 minutos/);
  // já avisados não repetem
  assert.equal(alertasDasPropostas(ps, { agora, avisados: new Set(a.map((x) => x.chave)) }).length, 0);
});

test('e-mail escapa HTML e traz o processo no assunto', () => {
  const [a] = alertasDasPropostas(lerPropostasBll([linha('58/2026', 'DISPUTA', '30/11/2026 09:00')]), { agora: new Date('2026-11-30T10:00:00-03:00') });
  const m = montarEmailProposta(a, { empresa: '<SARAY>' });
  assert.match(m.assunto, /Disputa começou · 58\/2026/);
  assert.ok(m.html.includes('&lt;SARAY&gt;'));
});

test('verificar: lê, envia uma vez e fecha o navegador', async (t) => {
  const dir = await import('node:fs/promises').then((f) => f.mkdtemp(`${(process.env.TEMP || '/tmp')}/vigia-`));
  const enviados = []; let fechou = 0;
  const admin = {
    from: () => ({ select: () => ({ eq: () => ({ eq: async () => ({ data: [{ user_id: 'u1', segredo_cifrado: 'x' }], error: null }) }) }) }),
    auth: { admin: { getUserById: async () => ({ data: { user: { email: 'a@b.com' } } }) } },
  };
  const adaptador = {
    pagina: { locator: () => ({ last: () => ({ innerText: async () => 'SARAY' }) }) },
    abrir: async () => {}, login: async () => {}, close: async () => { fechou += 1; },
    listarPropostas: async () => [linha('58/2026', 'DISPUTA', '30/11/2026 09:00')],
  };
  const vigia = criarVigiaPropostas({
    admin, cofre: { decifrar: () => ({ login: 'x', senha: '1' }) }, criarAdaptador: () => adaptador,
    canais: { email: {}, site: 'https://x' }, log: {}, arquivoEstado: `${dir}/estado.json`,
    enviar: async (m) => enviados.push(m), agora: () => new Date('2026-11-30T10:00:00-03:00'),
  });
  assert.equal((await vigia.verificar()).alertas, 1);
  assert.equal((await vigia.verificar()).alertas, 0);
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].para, 'a@b.com');
  assert.equal(fechou, 2);
});
