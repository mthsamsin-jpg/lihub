// Etapa D: modelo do painel BLL (melhor, meu, posição, fase, cronômetro, intervalo, sugestões, alertas).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modeloPainelBll, painelBllHtml } from '../site/js/dominio/painel-bll.js';

const base = {
  agora: 100_000, leituraEm: 98_000, fase: 'aberta', fimEm: 160_000, intervalo: 0.01, piso: 0.30, teto: 0.45,
  lances: [{ valor: 0.44, quem: 'outro' }, { valor: 0.445, quem: 'outro' }], meuUltimo: 0.46, casas: 2,
};

test('painel: melhor, meu, posição, cronômetro e sugestões', () => {
  const m = modeloPainelBll(base);
  assert.equal(m.leitura, 'ok');
  assert.equal(m.melhor, 0.44);
  assert.equal(m.meu, 0.46);
  assert.equal(m.posicao, 3);
  assert.equal(m.restanteS, 60);
  assert.equal(m.sugestoes.cobreMelhor, 0.43);
  assert.equal(m.sugestoes.intermediario, 0.45); // abaixo do meu, acima do melhor (não empata)
  assert.equal(m.copiar, '0,43');
  assert.equal(m.automaticoPausado, false);
});

test('painel: leitura velha -> LEITURA INDISPONÍVEL, sem sugestão, automático pausado', () => {
  const m = modeloPainelBll({ ...base, leituraEm: 80_000 });
  assert.equal(m.leitura, 'indisponivel');
  assert.equal(m.sugestoes, null);
  assert.equal(m.copiar, null);
  assert.equal(m.automaticoPausado, true);
  assert.match(painelBllHtml(m), /LEITURA INDISPONÍVEL/);
});

test('painel: sem intervalo conhecido -> bloqueia lance e diz o porquê', () => {
  const m = modeloPainelBll({ ...base, intervalo: null });
  assert.equal(m.sugestoes, null);
  assert.ok(m.alertas.some((a) => a.icone === '⚠' && /intervalo/i.test(a.texto)));
  assert.equal(m.podeLancar, false);
});

test('painel: já somos o melhor -> esperar, sem sugestão de cobrir a nós', () => {
  const m = modeloPainelBll({ ...base, lances: [{ valor: 0.40, quem: 'nosso' }, { valor: 0.44, quem: 'outro' }], meuUltimo: 0.40 });
  assert.equal(m.posicao, 1);
  assert.equal(m.sugestoes.cobreMelhor, null);
  assert.ok(m.alertas.some((a) => a.icone === '✔'));
});

test('painel: cobrir exige abaixo do piso -> sem sugestão de cobrir', () => {
  const m = modeloPainelBll({ ...base, lances: [{ valor: 0.30, quem: 'outro' }] });
  assert.equal(m.sugestoes.cobreMelhor, null);
  assert.ok(m.alertas.some((a) => /piso/.test(a.texto)));
});

test('painel: alertas de fase, captcha e logout', () => {
  assert.ok(modeloPainelBll({ ...base, fase: 'prorrogacao' }).alertas.some((a) => a.icone === '⏳'));
  assert.ok(modeloPainelBll({ ...base, fase: 'fechada' }).alertas.some((a) => a.icone === '🔒'));
  assert.ok(modeloPainelBll({ ...base, fase: 'encerrada' }).alertas.some((a) => a.icone === '🏁'));
  const c = modeloPainelBll({ ...base, captcha: true });
  assert.ok(c.alertas.some((a) => a.icone === '🧩'));
  assert.equal(c.automaticoPausado, true);
  const l = modeloPainelBll({ ...base, logout: true });
  assert.ok(l.alertas.some((a) => a.icone === '🔑'));
  assert.equal(l.leitura, 'indisponivel');
  const d = modeloPainelBll({ ...base, fase: 'desconhecida' });
  assert.equal(d.automaticoPausado, true);
  assert.ok(d.alertas.some((a) => a.icone === '⚠'));
});

test('painel: 4 casas no copiar e lance desconhecido em aberto', () => {
  const m = modeloPainelBll({ ...base, casas: 4, intervalo: 0.0001, lances: [{ valor: 0.4412, quem: 'outro' }] });
  assert.equal(m.copiar, '0,4411');
  const u = modeloPainelBll({ ...base, ultimoComando: { estado: 'desconhecido', valor: 0.43 } });
  assert.equal(u.automaticoPausado, true);
  assert.ok(u.alertas.some((a) => /DESCONHECIDO/.test(a.texto)));
});

test('painel: html escapa texto e tem os 3 botões', () => {
  const h = painelBllHtml(modeloPainelBll({ ...base, lances: [{ valor: 0.44, quem: 'outro', autor: '<b>x</b>' }] }));
  assert.doesNotMatch(h, /<b>x<\/b>/);
  assert.match(h, /data-bll-lance/);
  assert.match(h, /data-bll-auto/);
  assert.match(h, /data-bll-parar/);
});
