/* =============================================================================
   Uso LicitaHub · Envio da proposta ao portal (Fase 2 · Parte 9)
   Módulo ESM ÚNICO, usado pelo servidor (worker/adaptadores/SimuladorAdapter.js e
   src/api/proposta-envio.js) e pelo navegador (<script type="module">, que expõe em
   window.LH.dominio.envioPortal). Funções puras:
     prepararEnvio(proposta, regras)   o que vai para o portal, item a item, e os bloqueios
     conferirCadastro(enviado, lido)   o que o portal gravou x o que foi enviado, campo a campo
     simularPortal(dados, defeitos)    "portal de mentira" (testes e modo simulação)
   SEGURANÇA: nada aqui acessa portal. O envio real fica bloqueado no servidor até o
   cadastro de proposta do portal ser mapeado e validado (worker/adaptadores/seletores.js).
   Testes: testes/envio-portal.test.js
   ============================================================================= */

/**
 * Regras de cada portal para o cadastro da proposta.
 * TODO(mapeamento): conferir no portal real (casas decimais do valor, tamanho dos campos).
 * Até lá vale o PADRÃO CONSERVADOR: 2 casas, marca obrigatória, textos com limite folgado.
 */
export const REGRAS_PORTAL = Object.freeze({
  padrao: Object.freeze({ nome: 'Padrão conservador', casasDecimais: 2, maxDescricao: 4000, maxMarca: 200, maxModelo: 200, exigeMarca: true, conferido: false }),
  // Compras.gov.br: a descrição é a do edital (o fornecedor informa valor, marca e modelo).
  // Campo de valor com máscara; o robô local digita 2 casas e confere relendo. A conferir no 1º envio.
  comprasnet: Object.freeze({ nome: 'Compras.gov.br', casasDecimais: 2, maxDescricao: 4000, maxMarca: 200, maxModelo: 200, exigeMarca: true, conferido: false, descricaoDoEdital: true }),
  bll: Object.freeze({ nome: 'BLL Compras', casasDecimais: 2, maxDescricao: 4000, maxMarca: 200, maxModelo: 200, exigeMarca: true, conferido: true, descricaoDoEdital: true }), // conferido em 03/12/2026 (CASAS DECIMAIS: 2)
});
export const regrasDo = (portal) => REGRAS_PORTAL[portal] || REGRAS_PORTAL.padrao;

const normalizar = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Número em reais (aceita "1.234,56") -> { inteiro em 10^-casas, exato } ou null. */
function paraUnidades(v, casas) {
  if (v == null || v === '') return null;
  let s = typeof v === 'number' ? String(v) : String(v).replace(/[R$\s ]/g, '');
  if (typeof v !== 'number' && s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  if (/e/i.test(s)) s = Number(s).toFixed(10);
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const [int, dec = ''] = s.split('.');
  const exato = dec.replace(/0+$/, '').length <= casas;
  const unidades = Number(int) * 10 ** casas + Number((dec + '0'.repeat(casas)).slice(0, casas) || 0);
  return { unidades, exato };
}
/** Unidades (10^-casas) -> "1234,56" (formato que os portais costumam aceitar). */
export const unidadesParaTexto = (u, casas) => (u / 10 ** casas).toFixed(casas).replace('.', ',');

/**
 * Prepara a proposta para o portal. Bloqueia (não arredonda nem corta por conta própria):
 * valor vazio/zero, valor com mais casas do que o portal aceita, marca obrigatória vazia,
 * texto acima do limite, quantidade inválida, número de item repetido.
 * @param {{ numero?: string, itens: object[] }} proposta  itens como em propostas.itens (reais)
 * @returns {{ itens: object[], bloqueios: { numero, campo, texto }[], avisos: string[], regras: object }}
 */
export function prepararEnvio(proposta, regras = REGRAS_PORTAL.padrao) {
  const r = { ...REGRAS_PORTAL.padrao, ...regras };
  const itens = [];
  const bloqueios = [];
  const avisos = [];
  const vistos = new Set();
  const lotesVistos = new Set();
  const bloquear = (numero, campo, texto) => bloqueios.push({ numero, campo, texto });
  for (const i of proposta?.itens || []) {
    const descricao = String(i.descricao || '').trim();
    if (!descricao) continue;
    const numero = String(i.numero ?? '').trim() || String(itens.length + 1);
    if (vistos.has(numero)) bloquear(numero, 'numero', `Item ${numero} aparece mais de uma vez.`);
    vistos.add(numero);
    const marca = String(i.marca || '').trim();
    const modelo = String(i.modelo || '').trim();
    const v = paraUnidades(i.unitario, r.casasDecimais);
    if (!v || v.unidades <= 0) bloquear(numero, 'valor', `Item ${numero}: sem valor unitário.`);
    else if (!v.exato) bloquear(numero, 'valor', `Item ${numero}: o valor tem mais de ${r.casasDecimais} casas decimais, e o portal aceita ${r.casasDecimais}. Ajuste o valor (o sistema não arredonda sozinho).`);
    if (r.exigeMarca && !marca) bloquear(numero, 'marca', `Item ${numero}: informe a marca (o portal exige).`);
    if (marca.length > r.maxMarca) bloquear(numero, 'marca', `Item ${numero}: a marca passa de ${r.maxMarca} caracteres.`);
    if (modelo.length > r.maxModelo) bloquear(numero, 'modelo', `Item ${numero}: o modelo passa de ${r.maxModelo} caracteres.`);
    if (descricao.length > r.maxDescricao) bloquear(numero, 'descricao', `Item ${numero}: a descrição passa de ${r.maxDescricao} caracteres.`);
    // Nº do lote NO PORTAL (BLL): separado do nº do item da proposta. Sem ele, vale o nº do item.
    const lote = String(i.lote ?? '').trim() || numero;
    if (String(i.lote ?? '').trim() && lotesVistos.has(lote)) bloquear(numero, 'lote', `O lote ${lote} aparece em mais de um item.`);
    lotesVistos.add(lote);
    if (!/^\d{1,4}$/.test(lote)) bloquear(numero, 'lote', `Item ${numero}: o nº do lote na BLL deve ser só número (ex.: 2).`);
    const qtd = Number(i.quantidade);
    if (!(qtd > 0)) bloquear(numero, 'quantidade', `Item ${numero}: quantidade inválida.`);
    itens.push({
      numero, lote, descricao, marca, modelo, unidade: String(i.unidade || 'UN').trim(), quantidade: qtd > 0 ? qtd : null,
      valorUnidades: v?.unidades ?? null, valorTexto: v ? unidadesParaTexto(v.unidades, r.casasDecimais) : '',
    });
  }
  if (!itens.length) bloqueios.push({ numero: null, campo: 'itens', texto: 'A proposta não tem itens com descrição.' });
  if (!r.conferido) avisos.push(`As regras de ${r.nome} ainda não foram conferidas no portal real: valem as regras conservadoras.`);
  return { itens, bloqueios, avisos, regras: r };
}

/**
 * Conferência campo a campo: o que foi enviado x o que o portal mostra depois de salvar.
 * @param {object[]} enviados  itens de prepararEnvio
 * @param {{ numero, valor, marca, modelo, descricao }[]} lidos  valor em reais (número ou texto)
 * @returns {{ ok: boolean, itens: { numero, campos: { campo, enviado, lido, ok, texto? }[] }[], sobrando: string[] }}
 */
export function conferirCadastro(enviados, lidos, regras = REGRAS_PORTAL.padrao) {
  const r = { ...REGRAS_PORTAL.padrao, ...regras };
  const casas = r.casasDecimais;
  const porNumero = new Map((lidos || []).map((l) => [String(l.numero).trim(), l]));
  const itens = (enviados || []).map((e) => {
    const l = porNumero.get(String(e.numero));
    if (!l) return { numero: e.numero, campos: [{ campo: 'item', enviado: e.descricao, lido: null, ok: false, texto: 'O item não aparece no portal.' }] };
    const campos = [];
    const lv = paraUnidades(l.valor, 6);
    const lidoUn = lv == null ? null : Math.round(lv.unidades / 10 ** (6 - casas));
    const valorOk = lidoUn === e.valorUnidades && (lv?.unidades % 10 ** (6 - casas) === 0);
    // Mesmo formato nas duas colunas (1,20): a comparação é por número; o texto é só para mostrar.
    const lidoTexto = l.valor == null || l.valor === '' ? null : lv && lv.unidades % 10 ** (6 - casas) === 0 ? unidadesParaTexto(lidoUn, casas) : String(l.valor).replace('.', ',');
    campos.push({
      campo: 'valor', enviado: e.valorTexto, lido: lidoTexto, ok: valorOk,
      texto: valorOk ? undefined : lv == null ? 'O portal não mostra o valor.' : 'O valor gravado é diferente do enviado (o portal pode ter arredondado).',
    });
    for (const campo of ['marca', 'modelo', 'descricao']) {
      // Descrição na BLL: o texto é o do EDITAL (o robô não envia descrição). A linha aparece
      // sempre, mas é só informativa: não muda o resultado da conferência (valor, marca, modelo).
      if (campo === 'descricao' && r.descricaoDoEdital) {
        const lida = l.descricao == null || String(l.descricao).trim() === '' ? null : String(l.descricao).replace(/\s+/g, ' ').trim();
        const a = normalizar(e.descricao); const b = normalizar(lida);
        const parecida = !!lida && (a === b || b.includes(a) || a.includes(b));
        campos.push({
          campo, enviado: e.descricao || '', lido: lida, ok: parecida, informativo: true,
          texto: lida == null ? 'Não lida na BLL: a descrição não foi conferida.' : parecida ? undefined : 'Na BLL vale a descrição do edital (o robô não envia descrição): confira se é o mesmo produto.',
        });
        continue;
      }
      // Vazio dos dois lados: a linha aparece mesmo assim (as 4 linhas sempre na tela).
      if (!e[campo] && !l[campo]) { campos.push({ campo, enviado: '', lido: l[campo] ?? '', ok: true }); continue; }
      if (!(campo in l)) {
        // O portal não mostra este campo: a linha aparece como "não lido" (não é omitida).
        if (e[campo]) campos.push({ campo, enviado: e[campo], lido: null, ok: false, naoLido: true, texto: 'Não lido no portal: não foi conferido.' });
        continue;
      }
      const a = normalizar(e[campo]);
      const b = normalizar(l[campo]);
      const ok = a === b;
      const cortado = !ok && b && a.startsWith(b);
      campos.push({
        campo, enviado: e[campo] || '', lido: l[campo] ?? null, ok,
        texto: ok ? undefined : cortado ? `O portal cortou o texto em ${String(l[campo]).length} caracteres.` : l[campo] == null ? 'O portal não mostra este campo.' : 'O texto gravado é diferente do enviado.',
      });
    }
    return { numero: e.numero, campos };
  });
  const enviadosSet = new Set((enviados || []).map((e) => String(e.numero)));
  const sobrando = [...porNumero.keys()].filter((n) => !enviadosSet.has(n));
  // Linhas informativas (descrição do edital na BLL) não decidem a conferência.
  return { ok: !sobrando.length && itens.every((i) => i.campos.every((c) => c.ok || c.informativo)), itens, sobrando };
}

/**
 * Portal simulado: grava o que recebeu, com defeitos opcionais para testar a conferência.
 * defeitos: { casasDecimais?: n (arredonda o valor), cortarMarca?: n, recusar?: [numero], semModelo?: true }
 * @returns {{ numero, valor: string, marca, modelo, descricao }[]}  o que o portal "mostra"
 */
export function simularPortal(itens, defeitos = {}, regras = REGRAS_PORTAL.padrao) {
  const casas = ({ ...REGRAS_PORTAL.padrao, ...regras }).casasDecimais;
  const recusar = new Set((defeitos.recusar || []).map(String));
  return (itens || []).filter((i) => !recusar.has(String(i.numero))).map((i) => {
    let valor = i.valorUnidades / 10 ** casas;
    if (Number.isInteger(defeitos.casasDecimais)) valor = Math.round(valor * 10 ** defeitos.casasDecimais) / 10 ** defeitos.casasDecimais;
    return {
      numero: i.numero,
      valor: valor.toFixed(casas).replace('.', ','),
      marca: defeitos.cortarMarca ? String(i.marca).slice(0, defeitos.cortarMarca) : i.marca,
      modelo: defeitos.semModelo ? null : i.modelo,
      descricao: i.descricao,
    };
  });
}

const api = { REGRAS_PORTAL, regrasDo, prepararEnvio, conferirCadastro, simularPortal, unidadesParaTexto };
if (typeof window !== 'undefined') {
  window.LH = window.LH || {};
  window.LH.dominio = window.LH.dominio || {};
  window.LH.dominio.envioPortal = api;
}
export default api;
