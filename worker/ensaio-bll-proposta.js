// Ensaio da PROPOSTA da BLL (1.7.1): tela de proposta SIMULADA (HIPOTÉTICA, com os seletores
// conferidos em 03/12), Chrome SEM rede. Prova: preenche, NUNCA clica Salvar, recusa tela diferente,
// respeita BLL_PROPOSTA=0 e confere campo a campo depois do "Salvar" feito pela pessoa (simulada).
import { SELETORES } from './adaptadores/seletores.js';
import { propostaBllNoPc } from './bll-proposta-pc.js';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function htmlPropostaSimulada({ lotes = 5, semModelo = null, anexos = 'um' } = {}) {
  const campoAnexo = anexos === 'um' ? '<label for="anexoSim">Anexar documentos da proposta</label><input type="file" id="anexoSim" accept=".pdf" onchange="for(const f of this.files){const li=document.createElement(\'li\');li.textContent=f.name+\' (\'+f.size+\' bytes)\';document.getElementById(\'listaAnexos\').append(li)}"><ul id="listaAnexos"></ul>'
    : anexos === 'dois' ? '<label for="a1">Anexo</label><input type="file" id="a1"><label for="a2">Documento</label><input type="file" id="a2">' : '';
  const linhas = Array.from({ length: lotes }, (_, i) => `<tr id="batchItemProp${i}"><td>${i + 1}</td><td>650 UN</td><td>Item ${i + 1} (descrição do edital)</td>
    <td><input class="savedControl" name="Items[${i}].ProposalValue" value="0,0000"></td>
    <td><input class="savedControl" name="Items[${i}].Brand"></td>
    ${semModelo === i + 1 ? '<td></td>' : `<td><input class="savedControl" name="Items[${i}].Model"></td>`}</tr>`).join('');
  return `<!doctype html><html><body><p>Nº EDITAL: 139/2026 (SIMULADO)</p>
    <input type="radio" id="optionsRadios1" name="IsMe"> ME/EPP <input type="radio" id="optionsRadios2" name="IsMe"> Outro
    <table>${linhas}</table>${campoAnexo}
    <button id="btnSaveProposal" onclick="window.__salvou=(window.__salvou||0)+1">Salvar</button></body></html>`;
}

export const ITENS_ENSAIO = [
  { lote: '1', valor: 21.52, marca: "Johnson's Baby", modelo: 'Shampoo Regular 200 ml' },
  { lote: '2', valor: 21.66, marca: 'Baby Dove', modelo: 'Sabonete Liquido Hidratacao Glicerinada 200 ml' },
  { lote: '3', valor: 13.49, marca: 'Natural Baby', modelo: 'Toalhinhas Umedecidas 19x13 cm 100 un' },
];

export async function ensaioPropostaBll({ chromium, executablePath, dizer = () => {} } = {}) {
  const sel = SELETORES.bll.proposta;
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  const cenarios = [];
  let requisicoesBloqueadas = 0;
  const rodar = async (nome, fn) => {
    const ctx = await browser.newContext();
    await ctx.route('**/*', (r) => { requisicoesBloqueadas += 1; return r.abort(); });
    const pagina = await ctx.newPage();
    try { await fn(pagina); cenarios.push({ nome, ok: true }); } catch (e) { cenarios.push({ nome, ok: false, erro: e.message }); } finally { await ctx.close(); }
  };
  const base = (pagina, extra = {}) => ({ pagina, itens: ITENS_ENSAIO, sel, env: { BLL_PROPOSTA: '1' }, dizer: () => {}, pasta: '__nao_existe__', recarregar: async () => {}, ...extra });
  const salvos = (p) => p.evaluate(() => window.__salvou || 0);
  const pasta = mkdtempSync(join(tmpdir(), 'ensaio-anexos-'));
  for (const n of ['Proposta SIMULADA.pdf', 'Ficha-tecnica-lote-1.pdf', 'Ficha-tecnica-lote-4.pdf']) writeFileSync(join(pasta, n), `%PDF-1.4 simulado ${n}`);
  try {
    await rodar('preenche os 3 lotes, para antes do Salvar e confere depois do Salvar da pessoa', async (p) => {
      await p.setContent(htmlPropostaSimulada());
      let antes = null;
      const r = await propostaBllNoPc(base(p, { esperarSalvo: async () => { antes = await salvos(p); await p.click('#optionsRadios1'); await p.click('#btnSaveProposal'); } }));
      if (antes !== 0) throw new Error(`o robô clicou Salvar (${antes})`);
      if (r.estado !== 'conferida') throw new Error(`estado ${r.estado}`);
      if (await p.inputValue('[name="Items[3].ProposalValue"]') !== '0,0000') throw new Error('mexeu no lote 4');
      if (await p.isChecked('#optionsRadios1') !== true) throw new Error('ME/EPP');
    });
    await rodar('tela diferente (sem caixa de modelo) → não preenche nada', async (p) => {
      await p.setContent(htmlPropostaSimulada({ semModelo: 2 }));
      const r = await propostaBllNoPc(base(p, { esperarSalvo: async () => { throw new Error('não devia esperar'); } }));
      if (r.estado !== 'campos_divergentes') throw new Error(r.estado);
      if (await p.inputValue('[name="Items[0].Brand"]') !== '') throw new Error('preencheu mesmo assim');
    });
    await rodar('anexos: campo reconhecido → anexa 1 a 1 e confere; ficha de lote fora não vai', async (p) => {
      await p.setContent(htmlPropostaSimulada());
      const r = await propostaBllNoPc(base(p, { pasta, perguntar: async () => 's', esperarSalvo: async () => { if (await salvos(p)) throw new Error('salvou'); } }));
      const lista = await p.locator('#listaAnexos li').allInnerTexts();
      if (lista.length !== 2 || lista.some((t) => /lote-4/.test(t))) throw new Error(JSON.stringify(lista));
      if (r.estado !== 'conferida') throw new Error(r.estado);
    });
    await rodar('anexos: 2 campos ambíguos → não anexa nada', async (p) => {
      await p.setContent(htmlPropostaSimulada({ anexos: 'dois' }));
      let perguntou = false;
      await propostaBllNoPc(base(p, { pasta, perguntar: async () => { perguntou = true; return 's'; }, esperarSalvo: async () => {} }));
      if (perguntou) throw new Error('anexou com campo ambíguo');
    });
    await rodar('anexos: resposta "n" → não anexa', async (p) => {
      await p.setContent(htmlPropostaSimulada());
      await propostaBllNoPc(base(p, { pasta, perguntar: async () => 'n', esperarSalvo: async () => {} }));
      if (await p.locator('#listaAnexos li').count()) throw new Error('anexou');
    });
    await rodar('BLL_PROPOSTA=0 → não toca na tela', async (p) => {
      await p.setContent(htmlPropostaSimulada());
      const r = await propostaBllNoPc(base(p, { env: {}, esperarSalvo: async () => {} }));
      if (r.estado !== 'desligado' || await p.inputValue('[name="Items[0].Brand"]') !== '') throw new Error('mexeu');
    });
    await rodar('pessoa muda um valor antes de salvar → ❌ com a diferença', async (p) => {
      await p.setContent(htmlPropostaSimulada());
      const r = await propostaBllNoPc(base(p, { esperarSalvo: async () => { await p.fill('[name="Items[1].ProposalValue"]', '21,6000'); await p.click('#btnSaveProposal'); } }));
      if (r.estado !== 'divergente' || r.conf[1].ok || !/valor/.test(r.conf[1].dif[0])) throw new Error(JSON.stringify(r.conf));
    });
  } finally { await browser.close(); }
  const passou = cenarios.every((c) => c.ok);
  for (const c of cenarios) dizer(`${c.ok ? '✅' : '❌'} ${c.nome}${c.ok ? '' : ` — ${c.erro}`}`);
  return { passou, cenarios, requisicoesBloqueadas, salvarClicadoPeloRobo: 0 };
}
