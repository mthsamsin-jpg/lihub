// Vigia do Chat: nível da mensagem por REGRAS FIXAS (função pura, sem rede e sem banco).
//   URGENTE      cita a nossa empresa, ou convoca/pede algo sem dizer que é só para outro fornecedor
//   ATENCAO      suspensão, reabertura, mudança de fase, recurso, palavra do cliente, dúvida
//   INFORMATIVO  só o que é reconhecido como inofensivo (sem som)
// Na dúvida, sobe: lista de palavras não cobre tudo, então texto desconhecido do pregoeiro sempre avisa. Quem cita SÓ outro fornecedor, claramente, não vira URGENTE.
import { digitos, documentoLimpo, normalizar } from './texto.js';

export const NIVEIS = Object.freeze(['INFORMATIVO', 'ATENCAO', 'URGENTE']);
export const peso = (n) => NIVEIS.indexOf(n);
export const maior = (a, b) => (peso(b) > peso(a) ? b : a);

const GENERICAS = new Set(['comercio', 'comercial', 'servicos', 'servico', 'industria', 'distribuidora', 'distribuidor', 'empresa', 'produtos', 'solucoes', 'grupo', 'brasil', 'materiais', 'representacoes', 'importacao', 'exportacao', 'engenharia', 'construtora', 'tecnologia', 'de', 'da', 'do', 'das', 'dos', 'e', 'em']);
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const temPalavra = (t, p) => new RegExp(`(^|[^a-z0-9])${esc(p)}(?![a-z0-9])`).test(t);
const limpo = (t) => normalizar(t).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Jeitos de escrever o nome: inteiro, sem sufixo societário e as 2 primeiras palavras (quando distinguem). */
export function formasDoNome(nome) {
  const base = limpo(nome).replace(/\b(ltda|eireli|epp|mei|me|s a|sa|cia)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (base.length < 4) return [];
  const p = base.split(' ').filter((x) => !/^\d+$/.test(x)); // MEI: "11.222.333 FULANO..."
  const formas = new Set();
  if (p.join(' ').length >= 4 && p.some((x) => !GENERICAS.has(x))) formas.add(p.join(' '));
  const inicio = p.slice(0, 2);
  if (inicio.length === 2 && inicio.some((x) => !GENERICAS.has(x) && x.length >= 3)) formas.add(inicio.join(' '));
  return [...formas];
}

const PEDIDO = [
  /\bconvoc\w*/, /\bsolicit(o|a|amos|a-se|am|ar|ado|ada|ados|adas)\b/, /\b(envie|enviem|enviar|envio d[aeo]s?)\b/, /\b(encaminhe|encaminhem|encaminhar)\b/,
  /\b(anexe|anexem|anexar)\b/, /\b(apresente|apresentem|apresentar)\b/, /\b(reenvie|reenviem|reenviar)\b/, /\bdiligenci\w*/, /\bamostras?\b/, /\bdesempat\w*/, /\bempate ficto\b/,
  /\bnegocia\w*/, /\bcontraproposta\b/, /\bproposta (ajustada|atualizada|readequada|realinhada|adequada|final)\b/, /\b(reduzir|melhorar|redu[cz]\w*) (o|a|seu|sua|do|no)?\s*(valor|preco|lance|oferta|proposta)\b/,
  /\b(manifeste|manifestem|manifestar|confirme|confirmem|responda|respondam|comprove|comprovem|regularize|regularizem|declare|esclareca|esclarecam|favor)\b/,
  /\b(mande|mandem|mandar|preciso|precisamos|necessito|falta|faltam|faltou|desconto)\b/, /\binteresse em\b/,
  /\?/, // pergunta do pregoeiro sem dizer para quem: pode ser para nós
];
const PEDIDO_FRACO = [/\bdocument\w*/, /\bplanilha\w*/, /\bcatalogo\w*/, /\bficha tecnica\b/, /\blaudo\w*/, /\bcertid\w*/, /\bprazo\b/, /\banexo\w*/, /\baguard\w*/];
// Frases comprovadamente sem pedido. Só valem se a mensagem INTEIRA for feita delas.
const INOFENSIVO = /\b(bom dia|boa tarde|boa noite|ola|obrigad[oa]s?|grat[oa]s?|agradec\w*|(sejam )?bem[- ]vind[oa]s?|boa sorte|desejo|bons? (trabalho|negocios|disputa)|recebid[oa]s?|ciente|certo|ok|(estamos|estou|esta|estao|seguimos) (\w+ )?(analisando|verificando|conferindo|avaliando)( \w+){0,4}|(em )?analise|muito|pel[ao] (atencao|participacao|presenca|compreensao)|a (participacao|presenca|atencao|compreensao)( de todos)?|tenham?( todos)?( uma?)?( otim[oa])?|a? ?todos|senhor(es|as|a)?|sr[as]?s?|prezad[oa]s|sejam|todos|licitantes|fornecedor(es)?|participantes|um|uma|e|a|o|as|os|de|da|do|equipe( de apoio)?)\b/g;
const DATA_OU_ITEM = /\b(\d{1,2}\/\d{1,2}(\/\d{2,4})?|\d{1,2}(:|h)\d{0,2}|(itens|item|lotes?|grupos?) \d+|amanha|hoje|segunda|terca|quarta|quinta|sexta|feira|as|dia)\b/g;
const soInofensivo = (t) => !/[a-z0-9]/.test(t.replace(INOFENSIVO, ' ').replace(DATA_OU_ITEM, ' '));
/** Separa por pontuação (menos a de horário, data e número), para um pedido não se esconder atrás de "sessão suspensa". */
const frases = (t) => t.split(/[,;:!?]+\s|\.(?!\d)\s*|\b(?:mas|porem|para)\b/).filter((x) => /[a-z0-9]/.test(x));
const ATENCAO = [
  /\bintervalo\b/, /\balmoco\b/, /\bvolt(amos|aremos|arei|a)\b/, /\bprorrogad[oa]\b/, /\b(sessao|certame|disputa|pregao)\b.{0,30}\b(seguira|continua\w*|comeca\w*)\b/, /\bqueda de (energia|internet|conexao)\b/, /\bproblemas? tecnicos?\b/,
  /\bsuspen\w*/, /\breab(e|r)\w*/, /\breabert\w*/, /\bretom\w*/, /\bretorn(o|a|am|ara|arao|amos|aremos|arei)\b/, /\badiad\w*/, /\bremarc\w*/, /\breagend\w*/, /\b(fase|etapa) (de|da|do|aberta|fechada|encerrada|iniciada)\b/,
  /\b(inici|encerr)\w* (a|da|o|do)?\s*(fase|etapa|sessao|disputa|lances|item|lote|prazo)\b/, /\b(sessao|disputa|fase|etapa|lote|item)\b.{0,40}\b(encerrad|iniciad|abert)\w*/, /\brecurs\w*/, /\brecorrer\b/, /\bcontrarraz\w*/, /\b(in|h)abilita\w*/, /\bdesclassific\w*/,
  /\b(aceit|recus)(o|a|ad[oa]s?|acao|e)\b/, /\badjudic\w*/, /\bhomolog\w*/, /\brevog\w*/, /\banula(d|c)\w*/, /\bcancela(d|m)\w*/, /\bfracass\w*/, /\bdesert[oa]\b/,
];
// "todos", "demais", "senhores licitantes": fala com todo mundo, inclusive nós.
const GERAL = /\b(todos|todas|demais|ambos|ambas|cada (licitante|fornecedor|empresa|participante)|(senhores|srs\.?|prezados)(\s*\(?as?\)?)?\s*,?\s*(licitantes|fornecedores|participantes)?|(os|aos) (licitantes|fornecedores|participantes)|licitantes|fornecedores|participantes|empresas|classificados|(primeir|segund|terceir|quart|proxim)[oa]s?( classificad[oa]s?| colocad[oa]s?)|o proximo|a proxima|remanescentes)\b/;
const PREFIXO_NUMERO = /\b(?:fornecedor|licitante|empresa|participante|proponente|arrematante)\s*(?:n(?:o|r)?\.?\s*)?(\d{1,4})(?!\d|[.\/-]\d)/g;
const RE_CNPJ = /(?<![0-9a-z])[0-9a-z]{2}\.?[0-9a-z]{3}\.?[0-9a-z]{3}\/?[0-9a-z]{4}-?\d{2}(?![0-9a-z])/gi;

/** Papel de quem escreveu, pelo nome mostrado no portal. Desconhecido conta como pregoeiro (na dúvida, sobe). */
export function papelDoAutor(autor) {
  const a = normalizar(autor);
  if (/pregoeir|agente de contrata|comissao|autoridade|condutor|leiloeir|promotor/.test(a)) return 'pregoeiro';
  if (/sistema|portal|automatic/.test(a)) return 'sistema';
  if (/^(fornecedor|licitante|participante|proponente)\b/.test(a) || /^\d{2}\.?\d{3}\.?\d{3}/.test(a)) return 'fornecedor';
  return 'outro';
}

/** Quem a mensagem cita. */
export function quemCita(texto, empresa = {}) {
  const t = normalizar(texto);
  const lt = limpo(texto);
  const nossos = new Set();
  const docs = (empresa.documentos || []).map(documentoLimpo).filter((d) => d.length === 14 || d.length === 11);
  const cnpjs = (String(texto ?? '').match(RE_CNPJ) || []).map(documentoLimpo).filter((d) => /\d{6}/.test(d));
  const so = documentoLimpo(texto);
  for (const d of docs) {
    if (cnpjs.includes(d) || (d.length === 11 && digitos(texto).includes(d)) || (d.length === 14 && so.includes(d))) nossos.add('documento');
    // Mesma raiz ("11.222.333"), sozinha ou com outra filial: é a mesma empresa.
    if (d.length === 14 && (cnpjs.some((c) => c.slice(0, 8) === d.slice(0, 8)) || new RegExp(`(?<!\\w)${d.slice(0, 2)}\\.${d.slice(2, 5)}\\.${d.slice(5, 8)}(?!\\d)`, 'i').test(String(texto ?? '')))) nossos.add('raiz_documento');
  }
  for (const n of empresa.nomes || []) if (formasDoNome(n).some((f) => temPalavra(lt, f))) nossos.add('nome');
  const meusNumeros = new Set((empresa.numeros || []).map((x) => Number(digitos(x))).filter(Number.isFinite));
  const numeros = [...t.matchAll(PREFIXO_NUMERO)].map((m) => Number(m[1]));
  if (numeros.some((n) => meusNumeros.has(n))) nossos.add('numero');

  // Outro fornecedor, com clareza: CNPJ que não é nosso, nome com sufixo societário, ou número quando sabemos o nosso.
  const outros = new Set();
  const conhecemos = docs.length > 0 || (empresa.nomes || []).some((n) => formasDoNome(n).length);
  if (docs.length && cnpjs.some((c) => c.length === 14 && !docs.some((d) => d.slice(0, 8) === c.slice(0, 8)))) outros.add('documento');
  const SUF = /\bs\s?[./]\s?a\b/.test(t) ? '(?:ltda|eireli|s a)' : '(?:ltda|eireli)';
  if (conhecemos) {
    const semNos = (empresa.nomes || []).flatMap(formasDoNome).reduce((a, f) => a.split(f).join(' '), lt);
    if (!nossos.has('nome') || new RegExp(`[a-z]{3,} ${SUF}\\b.*\\b[a-z]{3,} ${SUF}\\b`).test(lt)) {
      const m = new RegExp(`(?:^| )([a-z0-9]{2,}(?: [a-z0-9]+){0,5}) ${SUF}(?: |$)`).exec(semNos);
      if (m && m[1].split(' ').some((x) => x.length >= 3 && !GENERICAS.has(x))) outros.add('nome');
    }
  }
  const numeroDesconhecido = numeros.length > 0 && !meusNumeros.size;
  if (meusNumeros.size && numeros.some((n) => !meusNumeros.has(n))) outros.add('numero');
  return { nos: [...nossos], outros: [...outros], geral: GERAL.test(t), numeroDesconhecido, conhecemos };
}

/**
 * @param {{ texto: string, autor?: string }} msg
 * @param {{ documentos?: string[], nomes?: string[], numeros?: (string|number)[], palavras?: string[], ignorar?: string[] }} empresa
 * @returns {{ nivel: string, motivos: string[], duvida: boolean }}
 */
export function classificar(msg, empresa = {}) {
  const t = normalizar(msg?.texto);
  const motivos = [];
  if (!t) return { nivel: 'INFORMATIVO', motivos, duvida: false };
  const papel = papelDoAutor(msg.autor);
  const cita = quemCita(msg.texto, empresa);
  const pedido = PEDIDO.some((re) => re.test(t));
  const fraco = !pedido && PEDIDO_FRACO.some((re) => re.test(t));
  const atencao = ATENCAO.some((re) => re.test(t));
  const palavra = palavraDoCliente(t, empresa);

  let nivel = 'INFORMATIVO';
  let duvida = false;
  const subir = (n, motivo) => { nivel = maior(nivel, n); motivos.push(motivo); };
  if (atencao) subir('ATENCAO', 'andamento da sessão');
  if (palavra) subir('ATENCAO', `palavra "${palavra}"`);

  if (cita.nos.length) {
    subir('URGENTE', 'citou a sua empresa');
    if (pedido) motivos.push('pediu ou convocou');
    return { nivel, motivos, duvida: false };
  }
  const soOutro = cita.outros.length > 0 && !cita.geral;
  if (papel === 'fornecedor') { // concorrente escrevendo: não é convocação
    if (pedido || fraco) { duvida = true; motivos.push('mensagem de outro participante'); }
    return { nivel, motivos, duvida };
  }
  if (pedido) {
    if (soOutro) motivos.push('pedido só para outro fornecedor');
    else {
      subir('URGENTE', 'convocação ou pedido');
      if (cita.numeroDesconhecido) motivos.push('cita um número de fornecedor: confira se é o seu');
    }
  } else if (soOutro) motivos.push('fala só de outro fornecedor');
  else if (cita.numeroDesconhecido) { subir('ATENCAO', 'cita um número de fornecedor: confira se é o seu'); duvida = true; }
  // Daqui para baixo: o pregoeiro falou e nenhuma regra disse o que é. Na dúvida, sobe.
  else if (papel === 'sistema') { if (fraco) { subir('ATENCAO', 'pode ser um pedido'); duvida = true; } }
  else if (frases(t).some((x) => !soInofensivo(x) && !ATENCAO.some((re) => re.test(x)))) subir('URGENTE', 'o pregoeiro pode estar pedindo algo: confira');
  else if (fraco) duvida = true;
  return { nivel, motivos, duvida };
}

/** Palavra cadastrada pelo cliente, depois de tirar os termos a ignorar. Ignorar NUNCA baixa o que as regras acharam. */
function palavraDoCliente(t, { palavras = [], ignorar = [] }) {
  let resto = ` ${t} `;
  for (const i of ignorar.map(normalizar).filter((x) => x.length >= 2)) resto = resto.split(i).join(' ');
  return palavras.map((p) => String(p).trim()).find((p) => normalizar(p).length >= 2 && resto.includes(normalizar(p))) || null;
}

