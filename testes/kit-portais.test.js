// Base uniforme dos portais: checklist das 4 etapas e gravador padrão (limpeza do que vai a disco).
// Todos os "segredos" abaixo são FALSOS, só para conferir a limpeza.
import test from 'node:test';
import assert from 'node:assert/strict';
import { situacaoDosPortais } from '../worker/adaptadores/index.js';
import { ETAPAS_CHECKLIST, checklistDoPortal } from '../worker/fases.js';
import { ETAPAS_GRAVACAO, limparHtml, limparJson, nomeDoArquivo } from '../worker/gravador-portal.js';

test('checklist: as mesmas 4 etapas em todos os portais', () => {
  assert.deepEqual([...ETAPAS_CHECKLIST], ['login', 'proposta', 'sala', 'lance']);
  assert.deepEqual([...ETAPAS_GRAVACAO], [...ETAPAS_CHECKLIST]);
  for (const [portal, s] of Object.entries(situacaoDosPortais())) {
    assert.deepEqual(Object.keys(s.etapas), [...ETAPAS_CHECKLIST], portal);
  }
});

test('checklist: só conta como conferido com prova real datada', () => {
  const sem = checklistDoPortal({ validado: true, etapa: 'lances' }, () => []);
  assert.equal(sem.completo, false); // liberado não é o mesmo que conferido
  assert.ok(Object.values(sem.etapas).every((e) => !e.conferido && e.mapa));
  const tudo = checklistDoPortal({ conferido: { login: 'a', proposta: 'b', sala: 'c', lance: 'd' } }, () => []);
  assert.equal(tudo.completo, true);
});

test('checklist: situação honesta de 03/12/2026 (BLL: login e proposta conferidos)', () => {
  const s = situacaoDosPortais();
  for (const e of ['login', 'proposta']) assert.equal(s.bll.etapas[e].conferido, true, `bll.${e}`);
  for (const e of ['sala', 'lance']) assert.equal(s.bll.etapas[e].conferido, false, `bll.${e}`);
  for (const e of ETAPAS_CHECKLIST) assert.equal(s.comprasnet.etapas[e].conferido, false, `comprasnet.${e}`);
  assert.ok(Object.values(s).every((p) => !p.completo));
});

test('gravador: senha, token e CPF não vão para o disco', () => {
  const html = '<input type="password" name="Password" value="senha-falsa-99"><input name="__RequestVerificationToken" type="hidden" value="TOKENFALSO123"><p>CPF 111.222.333-44</p><script>h={Authorization:"Bearer abcdefghijklmnopqrstuv"}</script>';
  const limpo = limparHtml(html);
  for (const segredo of ['senha-falsa-99', 'TOKENFALSO123', '111.222.333-44', 'abcdefghijklmnopqrstuv']) assert.ok(!limpo.includes(segredo), segredo);
  assert.deepEqual(limparJson({ token: 'x', dados: [{ cpf: '1', valor: 9.07, nome: 'EMPRESA' }], obs: 'cpf 11122233344' }),
    { token: '***', dados: [{ cpf: '***', valor: 9.07, nome: 'EMPRESA' }], obs: 'cpf ***' });
});

test('gravador: nome de arquivo estável pela URL', () => {
  assert.equal(nomeDoArquivo(7, 'https://bllcompras.com/Proposal/ProposalSearch?x=1', 'html'), '0007-Proposal-ProposalSearch.html');
  assert.equal(nomeDoArquivo(12, 'lixo', 'json'), '0012-pagina.json');
});
