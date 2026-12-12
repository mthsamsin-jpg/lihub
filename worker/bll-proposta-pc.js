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
