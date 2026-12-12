// BLL_PROPOSTA (padrão 0): no PC, com a BLL aberta e logada PELA PESSOA na tela de proposta,
// preenche valor/marca/modelo dos lotes pedidos e PARA. Nunca clica "Salvar", nunca responde
// declarações, nunca marca ME/EPP (só informa o que está marcado). Campo/lote não achado → não
// preenche e devolve o valor para a pessoa digitar. Depois que a pessoa salvar: conferirSalva().
export const bllPropostaLigada = (env = process.env) => env.BLL_PROPOSTA === '1';

export const valorBll = (v) => {
  const n = Math.round(Number(v) * 10000);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`valor inválido: ${v}`);
  return `${Math.floor(n / 10000)},${String(n % 10000).padStart(4, '0')}`;
};
const lerValor = (t) => { const s = String(t || '').replace(/\./g, '').replace(',', '.'); const n = Number(s); return s && Number.isFinite(n) ? n : null; };

/** Roda DENTRO da página (page.evaluate) ou com um document falso no teste. Nada de clique. */
export function preencherNoDocumento(doc, { itens, sel }) {
  const linhas = [...doc.querySelectorAll(sel.linhaItem)];
  const porLote = new Map(linhas.map((tr) => [String(tr.innerText || tr.textContent || '').trim().split(/\s+/)[0], tr]));
  const feitos = [], manuais = [];
  for (const it of itens) {
    const tr = porLote.get(String(it.lote));
    if (!tr) { manuais.push({ lote: it.lote, motivo: 'lote não encontrado na tela', ...it }); continue; }
    for (const [campo, valor] of [['valor', it.valorTexto], ['marca', it.marca], ['modelo', it.modelo]]) {
      const el = tr.querySelector(sel[campo]);
      if (!el) { manuais.push({ lote: it.lote, campo, valor, motivo: 'campo não encontrado' }); continue; }
      el.value = valor;
      el.dispatchEvent?.(new Event('input', { bubbles: true }));
      el.dispatchEvent?.(new Event('change', { bubbles: true }));
      feitos.push({ lote: it.lote, campo, valor, ficou: el.value });
    }
  }
  const me = doc.querySelector(sel.me)?.checked ? true : doc.querySelector(sel.naoMe)?.checked ? false : null;
  return { feitos, manuais, me, divergentes: feitos.filter((f) => f.ficou !== f.valor) };
}

export async function preencherSemSalvar(pagina, { itens, sel, env = process.env }) {
  if (!bllPropostaLigada(env)) throw new Error('BLL_PROPOSTA desligado (set BLL_PROPOSTA=1).');
  const lista = itens.map((i) => ({ lote: String(i.lote), valorTexto: valorBll(i.valor), marca: i.marca || '', modelo: i.modelo || '' }));
  const s = { linhaItem: sel.linhaItem, valor: sel.valor, marca: sel.marca, modelo: sel.modelo, me: sel.me, naoMe: sel.naoMe };
  return pagina.evaluate(`(${preencherNoDocumento.toString()})(document, ${JSON.stringify({ itens: lista, sel: s })})`);
}

/** Releitura depois que a PESSOA salvou: compara campo a campo. lidos = lerPropostaCadastrada(). */
export function conferirSalva(itens, lidos) {
  const porLote = new Map(lidos.map((l) => [String(l.numero ?? l.lote), l]));
  return itens.map((i) => {
    const l = porLote.get(String(i.lote));
    if (!l) return { lote: String(i.lote), ok: false, motivo: 'lote não aparece como salvo' };
    const v = typeof l.valor === 'number' ? l.valor : lerValor(l.valor);
    const dif = [];
    if (Math.round((v ?? -1) * 10000) !== Math.round(Number(i.valor) * 10000)) dif.push(`valor ${v} ≠ ${i.valor}`);
    if ((l.marca || '') !== (i.marca || '')) dif.push(`marca "${l.marca}" ≠ "${i.marca}"`);
    if ((l.modelo || '') !== (i.modelo || '')) dif.push(`modelo "${l.modelo}" ≠ "${i.modelo}"`);
    return { lote: String(i.lote), ok: !dif.length, dif };
  });
}

// ---------------- 1.7.1: proposta da BLL pelo LicitaHub (tarefa pr_ do tipo proposta_bll) ----------------
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const PASTA_PADRAO = 'C:\\Users\\Samsung\\Documents\\Pregao-Itaipulandia-2026';
export const MSG_CLIQUES = 'Tudo preenchido. Confira e clique: [ME/EPP] → [Salvar] → [declarações]. Esses 3 cliques são seus.';

/** Arquivos da pasta (nome + tamanho) — só lista; o campo de anexo da BLL ainda não foi mapeado. */
export function arquivosDaPasta(pasta) {
  try {
    return readdirSync(pasta).filter((n) => /\.(pdf|png|jpe?g)$/i.test(n)).map((nome) => ({ nome, bytes: statSync(join(pasta, nome)).size }));
  } catch { return []; }
}

/** "Modo captura": lê a tela real e confirma que cada lote pedido tem as 3 caixas. Nada é preenchido aqui. */
export async function inspecionarTela(pagina, itens, sel) {
  return pagina.evaluate(({ itens, s }) => {
    const linhas = [...document.querySelectorAll(s.linhaItem)];
    const porLote = new Map(linhas.map((tr) => [tr.innerText.trim().split(/\s+/)[0], tr]));
    const faltando = [];
    for (const it of itens) {
      const tr = porLote.get(String(it.lote));
      if (!tr) { faltando.push({ lote: String(it.lote), campo: 'lote' }); continue; }
      for (const c of ['valor', 'marca', 'modelo']) if (!tr.querySelector(s[c])) faltando.push({ lote: String(it.lote), campo: c });
    }
    return {
      linhas: linhas.length, faltando, arquivos: document.querySelectorAll('input[type=file]').length,
      salvar: !!document.querySelector(s.salvar),
      ids: Object.fromEntries(itens.map((i) => [String(i.lote), porLote.get(String(i.lote))?.id || null])),
    };
  }, { itens: itens.map((i) => ({ lote: String(i.lote) })), s: { linhaItem: sel.linhaItem, valor: sel.valor, marca: sel.marca, modelo: sel.modelo, salvar: sel.salvar } });
}

/** Digita como uma pessoa (a BLL usa máscara/savedControl) e relê cada caixa. NUNCA clica Salvar. */
export async function preencherPorDigitacao(pagina, itens, sel, ids) {
  const digitar = async (loc, texto) => { await loc.click(); await loc.press('Control+A'); await loc.press('Backspace'); if (texto) await loc.pressSequentially(texto, { delay: 25 }); await loc.blur(); };
  const res = [];
  for (const it of itens) {
    const linha = pagina.locator(`#${ids[String(it.lote)]}`);
    const pedido = { valor: valorBll(it.valor), marca: it.marca || '', modelo: it.modelo || '' };
    await digitar(linha.locator(sel.valor), pedido.valor);
    await digitar(linha.locator(sel.marca), pedido.marca);
    await digitar(linha.locator(sel.modelo), pedido.modelo);
    const ficou = { valor: await linha.locator(sel.valor).inputValue(), marca: await linha.locator(sel.marca).inputValue(), modelo: await linha.locator(sel.modelo).inputValue() };
    const vOk = Math.round((lerValor(ficou.valor) ?? -1) * 10000) === Math.round(Number(it.valor) * 10000);
    res.push({ lote: String(it.lote), ok: vOk && ficou.marca === pedido.marca && ficou.modelo === pedido.modelo, pedido, ficou });
  }
  return res;
}

export async function lerSalvaNaTela(pagina, sel) {
  return pagina.evaluate((s) => [...document.querySelectorAll(s.linhaItem)].map((tr) => ({
    numero: tr.innerText.trim().split(/\s+/)[0], valor: tr.querySelector(s.valor)?.value || '', marca: tr.querySelector(s.marca)?.value || '', modelo: tr.querySelector(s.modelo)?.value || '',
  })).filter((i) => i.valor && !/^0+(,0+)?$/.test(i.valor)), { linhaItem: sel.linhaItem, valor: sel.valor, marca: sel.marca, modelo: sel.modelo });
}

/**
 * Fluxo completo no PC. itens = [{ lote, valor (reais), marca, modelo }] vindos da tarefa do LicitaHub.
 * esperarSalvo(): resolve quando a pessoa avisa (Enter) que clicou ME/EPP → Salvar → declarações.
 * recarregar(): relê a tela (F5 autorizado). Nunca clica Salvar/declarações/ME-EPP.
 */
export async function propostaBllNoPc({ pagina, itens, sel, env = process.env, dizer = () => {}, esperarSalvo, recarregar, pasta = PASTA_PADRAO, evento = async () => {} }) {
  if (!bllPropostaLigada(env)) { dizer('Preenchimento da proposta na BLL DESLIGADO. Feche, rode "set BLL_PROPOSTA=1" e abra o robô de novo.'); return { estado: 'desligado' }; }
  const tela = await inspecionarTela(pagina, itens, sel);
  dizer(`Captura da tela de proposta: ${tela.linhas} lote(s) na BLL, botão Salvar ${tela.salvar ? 'encontrado (o robô NÃO clica)' : 'não encontrado'}, ${tela.arquivos} campo(s) de arquivo.`);
  if (!tela.linhas || tela.faltando.length) {
    for (const f of tela.faltando) { const it = itens.find((i) => String(i.lote) === f.lote); dizer(`❌ Lote ${f.lote}: ${f.campo === 'lote' ? 'lote não encontrado na tela' : `caixa "${f.campo}" não encontrada`} — valor: ${f.campo === 'marca' ? it?.marca : f.campo === 'modelo' ? it?.modelo : valorBll(it?.valor)}`); }
    dizer('Os campos não bateram com o mapa conferido em 03/12: NADA foi preenchido. Confira se é a tela de Proposta do processo certo.');
    return { estado: 'campos_divergentes', tela };
  }
  dizer('Campos conferidos. Preenchendo (nada é salvo)...');
  const preenchidos = await preencherPorDigitacao(pagina, itens, sel, tela.ids);
  for (const p of preenchidos) dizer(`${p.ok ? '✔' : '❌'} Lote ${p.lote}: ${p.ficou.valor} · ${p.ficou.marca} · ${p.ficou.modelo}${p.ok ? '' : ` (pedido: ${p.pedido.valor} · ${p.pedido.marca} · ${p.pedido.modelo})`}`);
  await evento({ evento: 'preenchido', lidos: preenchidos.map((p) => ({ numero: p.lote, valor: lerValor(p.ficou.valor), marca: p.ficou.marca, modelo: p.ficou.modelo })), pendentes: ['ME/EPP', 'Salvar', 'declarações'] });
  if (preenchidos.some((p) => !p.ok)) { dizer('Algum campo ficou diferente: NÃO salve. Corrija na tela ou rode de novo.'); }
  const arqs = arquivosDaPasta(pasta);
  if (arqs.length) {
    dizer(`Anexos (${arqs.length} na pasta): o campo de anexo da proposta da BLL ainda NÃO foi mapeado (PENDENTE) — o robô não anexa. ${tela.arquivos ? `A tela tem ${tela.arquivos} campo(s) de arquivo: anexe estes:` : 'Esta tela não mostra campo de arquivo:'}`);
    for (const a of arqs) dizer(`   · ${a.nome} (${(a.bytes / 1024).toFixed(0)} KB)`);
  }
  dizer(MSG_CLIQUES);
  await esperarSalvo();
  await recarregar();
  const lidos = await lerSalvaNaTela(pagina, sel);
  const conf = conferirSalva(itens, lidos);
  for (const c of conf) dizer(`${c.ok ? '✔' : '❌'} Lote ${c.lote} salvo${c.ok ? ' igual ao LicitaHub' : `: ${c.motivo || c.dif.join('; ')}`}`);
  const extras = lidos.filter((l) => !itens.some((i) => String(i.lote) === String(l.numero)));
  for (const e of extras) dizer(`❌ Lote ${e.numero} aparece salvo na BLL mas não está na proposta do LicitaHub.`);
  const ok = conf.every((c) => c.ok) && !extras.length;
  await evento({ evento: 'conferido', resultado: conf.map((c) => ({ numero: c.lote, ok: c.ok, texto: c.ok ? 'igual ao LicitaHub' : (c.motivo || c.dif.join('; ')).slice(0, 300) })) });
  dizer(ok ? '✔ Proposta salva e conferida campo a campo.' : '❌ Há diferença: confira na BLL antes de 08:59 de segunda.');
  return { estado: ok ? 'conferida' : 'divergente', preenchidos, conf };
}
