// Etapa A (P0) da correção da BLL. Regras puras, sem navegador, usadas pelo BllAdapter (servidor)
// e pelo robô do PC. Nada aqui envia lance: só decide se PODE enviar e se um lance foi PROVADO.
//
// Valores sempre em INTEIRO de "unidades": centavos (casas = 2) ou décimos de milésimo (casas = 4).

/**
 * Texto de moeda BR -> inteiro em unidades da sala, ou null se ambíguo/ inválido.
 *   "R$ 1.234" -> 1.234,00 ; "1.234,56" ; "0,4500" (casas 4).
 * Recusa (null): negativos, "1.5" (ponto sem 3 dígitos depois), mais casas do que a sala usa.
 */
export function lerMoedaBll(texto, casas = 2) {
  const t = String(texto ?? '').replace(/R\$|\s| /g, '');
  if (!t || /-/.test(t)) return null;
  const m = t.match(/^(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d+))?$/);
  if (!m) return null;
  const inteiro = m[1].replace(/\./g, '');
  const dec = m[2] ?? '';
  if (dec.length > casas) {
    // aceita zeros sobrando ("0,4500" numa sala de 2 casas), nunca arredonda dígito real
    if (!/^0+$/.test(dec.slice(casas))) return null;
  }
  const frac = (dec.slice(0, casas)).padEnd(casas, '0');
  const n = Number(inteiro) * 10 ** casas + Number(frac || 0);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Inteiro em unidades -> "1.234,56" (formato que a BLL mostra e aceita). */
export function formatarMoedaBll(unidades, casas = 2) {
  const s = String(Math.trunc(unidades)).padStart(casas + 1, '0');
  const int = s.slice(0, s.length - casas).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${int},${s.slice(s.length - casas)}`;
}

/** Reais (número) -> unidades inteiras. */
export const reaisParaUnidades = (v, casas = 2) => Math.round(Number(v) * 10 ** casas);

const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
  .replace(/[^A-Z0-9 ]/g, ' ').replace(/\b(LTDA|ME|EPP|EIRELI|S ?A|MEI|SLU)\b/g, ' ').replace(/\s+/g, ' ').trim();
const soDigitos = (t) => String(t || '').replace(/\D/g, '');

/** Janela em que um lance lido com o nosso valor é atribuído ao nosso último envio. */
export const JANELA_ULTIMO_MS = 120_000;

/**
 * De quem é este lance? 'nosso' | 'outro' | 'desconhecido'.
 * Ordem: 1) marcação da própria BLL (marcadoNosso); 2) último lance enviado (valor exato, dentro da
 * janela); 3) razão social ou CNPJ normalizados. Nome abreviado/mascarado = desconhecido.
 */
/** "PARTICIPANTE 397", "Licitante 3", "***": nome mascarado pela sala. */
export const eMascarado = (autor) => /^(LICITANTE|FORNECEDOR|PARTICIPANTE|EMPRESA)\s*\d+$/.test(norm(autor)) || /\*/.test(String(autor || ''));

export function quemE(lance, { razao = '', cnpj = '', ultimoEnviado = null, apelido = null } = {}) {
  if (!lance) return 'desconhecido';
  if (lance.marcadoNosso === true) return 'nosso';
  if (lance.marcadoNosso === false) return 'outro';
  if (ultimoEnviado && lance.unidades === ultimoEnviado.unidades
    && (lance.hora == null || Math.abs(lance.hora - ultimoEnviado.em) <= JANELA_ULTIMO_MS)) return 'nosso';
  const autor = String(lance.autor || '').trim();
  if (!autor) return 'desconhecido';
  // Apelido aprendido no 1º lance PROVADO ("PARTICIPANTE 397"): decide entre mascarados.
  if (apelido && eMascarado(autor)) return norm(autor) === norm(apelido) ? 'nosso' : 'outro';
  const dig = soDigitos(autor);
  if (cnpj && dig.length === 14) return dig === soDigitos(cnpj) ? 'nosso' : 'outro';
  const a = norm(autor);
  const r = norm(razao);
  if (!a || !r) return 'desconhecido';
  if (a === r) return 'nosso';
  if (eMascarado(autor)) return 'desconhecido';
  // prefixo do nosso nome (abreviado pelo portal): pode ser nós, pode não ser
  if (r.startsWith(a) || a.startsWith(r)) return 'desconhecido';
  return 'outro';
}

/** O que fazer diante do melhor lance? 'cobrir' | 'esperar' (é nosso) | 'desconhecido' (não lança). */
export function decidirCobertura({ melhor, ctx }) {
  // já classificado na leitura (quem) vale; senão, classifica agora
  const q = ['nosso', 'outro', 'desconhecido'].includes(melhor?.quem) ? melhor.quem : quemE(melhor, ctx);
  if (q === 'nosso') return { acao: 'esperar', motivo: 'O melhor lance já é nosso: não cobrimos a nós mesmos.' };
  if (q === 'outro') return { acao: 'cobrir' };
  return { acao: 'desconhecido', motivo: 'Não dá para saber se o melhor lance é nosso. Nenhum lance enviado.' };
}

const assinatura = (l) => `${l.unidades}|${norm(l.autorOriginal ?? l.autor)}|${l.hora ?? ''}`;

/**
 * Prova de aceite: compara a foto ANTES com a DEPOIS do envio.
 * 'aceito' só se apareceu entrada NOVA, com o nosso valor exato, que é nossa (ou atribuível ao envio)
 * e, se a hora foi lida, posterior ao envio. Qualquer outra coisa: 'desconhecido'.
 */
export function provarAceite({ antes, depois, unidades, enviadoEm, ctx = {} }) {
  if (!Array.isArray(depois)) return { estado: 'desconhecido', motivo: 'Sem leitura depois do envio.' };
  const vistos = new Map();
  for (const l of antes || []) vistos.set(assinatura(l), (vistos.get(assinatura(l)) || 0) + 1);
  const novos = [];
  for (const l of depois) {
    const k = assinatura(l);
    if (vistos.get(k)) vistos.set(k, vistos.get(k) - 1); else novos.push(l);
  }
  const ctxEnvio = { ...ctx, ultimoEnviado: { unidades, em: enviadoEm } };
  const prova = novos.find((l) => l.unidades === unidades
    && (l.hora == null || l.hora >= enviadoEm)
    && (l.quem === 'nosso' || quemE({ ...l, autor: l.autorOriginal ?? l.autor }, ctxEnvio) === 'nosso'));
  if (prova) return { estado: 'aceito', prova };
  return { estado: 'desconhecido', motivo: novos.length ? 'Apareceu lance novo, mas não o nosso valor exato.' : 'Nenhum lance novo apareceu.' };
}

/**
 * Comandos de lance com chave sessao+item+valor+nonce. Um nonce nunca é reaproveitado.
 * Estados: aberto -> enviando -> aceito | recusado | desconhecido -> (releitura) aceito | nao_encontrado.
 */
export class RegistroComandos {
  constructor() { this.comandos = new Map(); this.porItem = new Map(); }

  abrir({ sessao, item, unidades, nonce }) {
    const chave = `${sessao}|${item}|${unidades}|${nonce}`;
    if (this.comandos.has(chave) || [...this.comandos.values()].some((c) => c.nonce === nonce && c.sessao === sessao)) {
      throw new Error(`Comando de lance ${nonce} já usado: não reenvio o mesmo comando.`);
    }
    const c = { chave, sessao, item: String(item), unidades, nonce, estado: 'aberto', enviadoEm: null };
    this.comandos.set(chave, c);
    this.porItem.set(`${sessao}|${item}`, c);
    return c;
  }

  ultimo({ sessao, item }) { return this.porItem.get(`${sessao}|${item}`) || null; }

  marcarEnviado(chave, em = Date.now()) { const c = this.comandos.get(chave); c.estado = 'enviando'; c.enviadoEm = em; return c; }
  aceito(chave) { this.comandos.get(chave).estado = 'aceito'; }
  recusado(chave) { this.comandos.get(chave).estado = 'recusado'; }
  desconhecido(chave) { this.comandos.get(chave).estado = 'desconhecido'; }

  /** Pode sair um lance NOVO neste item? */
  podeEnviar({ sessao, item, manual = false }) {
    const c = this.ultimo({ sessao, item });
    if (!c) return { ok: true };
    if (c.estado === 'enviando') return { ok: false, codigo: 'em_voo', mensagem: 'Já há um lance em envio neste item. Espere a resposta.' };
    if (c.estado === 'desconhecido') return { ok: false, codigo: 'reler_antes', mensagem: '❓ O último lance ficou DESCONHECIDO. Relendo a sala antes de qualquer novo envio.' };
    if (c.estado === 'nao_encontrado' && !manual) return { ok: false, codigo: 'reconfirmar', mensagem: 'O último lance não apareceu na sala. Um novo envio precisa da sua confirmação.' };
    return { ok: true };
  }

  /** Resolve o DESCONHECIDO com uma releitura (achou = a prova do aceite). */
  resolverComLeitura({ sessao, item, achou }) {
    const c = this.ultimo({ sessao, item });
    if (!c || c.estado !== 'desconhecido') return c;
    c.estado = achou ? 'aceito' : 'nao_encontrado';
    return c;
  }
}

/**
 * Automático CONSERVADOR da BLL (parâmetros da pessoa). Decide UM passo; nunca envia.
 * { acao: 'lance', unidades } | { acao: 'esperar' } | { acao: 'confirmar_usuario' } (fechada) |
 * { acao: 'parar', motivo } (cai para o manual com alerta) | { acao: 'piso', motivo }.
 */
export function decidirAutomaticoBll({ fase, melhor = null, meuU = null, pisoU, tetoU, decU, intU, ctx = {}, ultimoComando = null }) {
  if (!(pisoU > 0) || !(tetoU > 0) || pisoU > tetoU) return { acao: 'parar', motivo: 'Piso/teto não conferidos.' };
  if (!(intU > 0)) return { acao: 'parar', motivo: 'Intervalo mínimo não lido: automático parado.' };
  if (!(decU >= intU)) return { acao: 'parar', motivo: 'Decremento menor que o intervalo mínimo da sala.' };
  if (ultimoComando && ['enviando', 'desconhecido', 'nao_encontrado'].includes(ultimoComando.estado)) return { acao: 'parar', motivo: '❓ Último lance sem prova: automático parado, siga no manual.' };
  if (fase === 'fechada') return { acao: 'confirmar_usuario', motivo: '🔒 Etapa fechada: o lance único é sempre seu.' };
  if (!['aberta', 'prorrogacao'].includes(fase)) return fase === 'desconhecida' || fase == null ? { acao: 'parar', motivo: '⚠ Fase desconhecida: automático parado.' } : { acao: 'esperar' };
  if (!melhor || melhor.unidades == null) return { acao: 'esperar' };
  const d = decidirCobertura({ melhor, ctx });
  if (d.acao === 'esperar') return { acao: 'esperar', motivo: d.motivo };
  if (d.acao !== 'cobrir') return { acao: 'parar', motivo: d.motivo };
  let alvo = Math.min(melhor.unidades - decU, tetoU);
  if (meuU != null) alvo = Math.min(alvo, meuU - intU);
  if (alvo < pisoU) {
    // vai ao piso exato se ele ainda cobre o melhor pelo intervalo; senão para no piso
    if (pisoU <= melhor.unidades - intU && (meuU == null || pisoU <= meuU - intU)) alvo = pisoU;
    else return { acao: 'piso', motivo: 'Cobrir exigiria abaixo do piso: automático parado no piso.' };
  }
  return { acao: 'lance', unidades: alvo };
}
