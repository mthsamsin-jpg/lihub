// Extensão LicitaHub Robô (Chrome, MV3): leitura da sala, permissões mínimas e travas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { SELETORES } from '../worker/adaptadores/seletores.js';
import { LeituraLocal } from '../worker/adaptadores/PonteLocalAdapter.js';

const arq = (n) => readFileSync(new URL(`../extensao/${n}`, import.meta.url), 'utf8');
const ctx = {};
vm.runInNewContext(arq('leitor.js'), ctx);
const L = ctx.LeitorComprasnet;
const linha = { titulo: '7 COPO DESCARTÁVEL', situacao: 'Etapa aberta', tempo: '09:51', melhorTexto: 'R$ 9,0000', nossoTexto: 'R$ 9,0700' };

test('extensão: mesmos marcadores do mapa do servidor', () => {
  const s = SELETORES.comprasnet.sala;
  for (const k of ['linhaItem', 'itemTitulo', 'fase', 'tempo', 'melhorLance', 'nossoLance']) assert.equal(L.SEL[k], s[k], k);
});

test('extensão: leitura da sala no formato que o servidor aceita', () => {
  const r = LeituraLocal.parse(JSON.parse(JSON.stringify(L.montarLeitura([linha], '7'))));
  assert.equal(r.fase, 'aberta');
  assert.equal(r.restanteMs, 591_000);
  assert.deepEqual(r.lances.map((l) => [l.valor, l.autor, l.nosso]), [[9, 'Concorrente', false], [9.07, 'nos', true]]);
  const ganhando = L.montarLeitura([{ ...linha, nossoTexto: 'R$ 9,0000' }], '7');
  assert.deepEqual(JSON.parse(JSON.stringify(ganhando.lances.map((l) => l.autor))), ['nos']);
  assert.equal(L.montarLeitura([linha], '3').aviso, 'O item 3 não está em disputa nesta tela.');
  assert.equal(L.fase('Etapa fechada'), 'fechada'); // lance final fechado: nunca prorrogação (11/12)
  assert.equal(LeituraLocal.parse(JSON.parse(JSON.stringify(L.montarLeitura([], null, 'A sessão do gov.br expirou.')))).aviso, 'A sessão do gov.br expirou.');
});

test('extensão: permissões mínimas (só os dois sites, sem acesso a todas as páginas)', () => {
  const m = JSON.parse(arq('manifest.json'));
  assert.equal(m.manifest_version, 3);
  assert.deepEqual([...m.host_permissions].sort(), ['https://cnetmobile.estaleiro.serpro.gov.br/*', 'https://usolicitahub.com.br/*']);
  assert.deepEqual([...m.permissions].sort(), ['alarms', 'scripting', 'storage']);
  assert.ok(!JSON.stringify(m).includes('<all_urls>'));
  assert.ok(!m.externally_connectable);
});

test('extensão: só lê a sala (nenhum clique, campo ou lance) e confere a origem das mensagens', () => {
  for (const n of ['sala.js', 'leitor.js', 'servico.js']) {
    const c = arq(n);
    assert.doesNotMatch(c, /\.click\(|\.value\s*=|btn-enviar-lance|data-test=lance|placeBid/, n);
  }
  const ponte = arq('ponte-site.js');
  assert.match(ponte, /ev\.source !== window \|\| ev\.origin !== location\.origin/);
  assert.match(arq('servico.js'), /remetente\.id !== chrome\.runtime\.id/);
  assert.match(arq('servico.js'), /chrome\.storage\.session/); // a chave some quando o Chrome fecha
});

test('extensão: o zip para download traz todos os arquivos da pasta extensao/', async () => {
  const { readdirSync } = await import('node:fs');
  const zip = readFileSync(new URL('../site/downloads/licitahub-robo.zip', import.meta.url));
  for (const n of readdirSync(new URL('../extensao/', import.meta.url))) assert.ok(zip.includes(Buffer.from(n)), `${n} fora do zip (rode npm run extensao:zip)`);
});

test('cofre: Compras.gov.br oferece a instalação da extensão (sem pedir senha)', () => {
  const js = readFileSync(new URL('../site/js/robo-real.js', import.meta.url), 'utf8');
  assert.match(js, /if \(p\.chave === 'comprasnet'\) return linhaExtensao/);
  assert.match(js, /data-cofre-extensao/);
  assert.match(js, /\/downloads\/licitahub-robo\.zip/);
});
