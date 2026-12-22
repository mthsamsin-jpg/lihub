// Vigia do Chat: texto, identidade da mensagem e máscara de dados pessoais (funções puras).
import { createHash } from 'node:crypto';

export const normalizar = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
export const digitos = (t) => String(t ?? '').replace(/\D/g, '');
/** CNPJ/CPF limpo (o CNPJ novo pode ter letras). */
export const documentoLimpo = (t) => String(t ?? '').replace(/[^0-9a-z]/gi, '').toUpperCase();

/**
 * Identidade da mensagem: portal, pregão, lote, autor, texto normalizado e horário do PORTAL.
 * A mesma mensagem lida de novo tem o mesmo hash; a mesma frase em outro horário tem outro.
 */
export function hashMensagem({ portal, ref, lote, autor, texto, horarioPortal }) {
  const partes = [portal, ref, lote, autor, texto, horarioPortal].map(normalizar);
  return createHash('sha256').update(JSON.stringify(partes)).digest('hex');
}

/** Tira CPF, e-mail e telefone antes de gravar ou avisar. O CNPJ fica: é dado público e identifica a empresa chamada. */
export function semDadosPessoais(t) {
  return String(t ?? '')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[e-mail]')
    .replace(/(?<![\d.\/-])\d{3}\.\d{3}\.\d{3}-\d{2}(?![\d.\/-])/g, '[CPF]')
    .replace(/(?<![\d.\/-])\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?![\d.\/-])/g, '[CPF]')
    .replace(/\(\d{2}\)\s?9?\d{4}-?\d{4}\b/g, '[telefone]');
}
