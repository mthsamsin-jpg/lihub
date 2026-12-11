// Sanitização única (capturas da sala e telemetria): tira dados pessoais e segredos de
// QUALQUER texto antes de salvar. Na dúvida, mascara: perder um pedaço de diagnóstico é
// aceitável; gravar um CPF ou um token, não.
//
// Cobre: CPF, CNPJ, e-mail, telefone, números longos (ids/protocolos), tokens (Bearer, JWT,
// sequências longas de letras+números), senha=..., e nome de pessoa quando identificável
// (depois de rótulos como "Nome:", "Usuário:", "Razão social:", "Pregoeiro:").

const ROTULOS_NOME = '(?:nome(?:\\s+completo)?|usu[aá]rio|raz[aã]o\\s+social|representante(?:\\s+legal)?|respons[aá]vel|pregoeir[oa](?:\\(a\\))?|licitante|titular|operador)';
// Palavra de nome: começa com maiúscula (inclui acentos); conectivos da/de/do/dos/das/e.
const NOME = "[A-ZÀ-ÖØ-Þ][\\p{L}'.-]+(?:\\s+(?:(?:d[aeo]s?|e)\\s+)?[A-ZÀ-ÖØ-Þ][\\p{L}'.-]+){0,6}";
const RE_NOME_ROTULADO = new RegExp(`(${ROTULOS_NOME}\\s*[:：\\-–]\\s*)(${NOME})`, 'giu');

/** Mascara dados pessoais e segredos num texto livre. Nunca lança. */
export function mascararTexto(t) {
  if (t == null) return t;
  return String(t)
    .replace(/\bBearer\s+[\w.~+/=-]+/gi, 'Bearer [token]')
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]') // JWT
    .replace(/\b(senha|password|pass|pwd|token|cookie|sess(?:ion|ao)|secret|apikey|api_key)\s*[:=]\s*("[^"]*"|'[^']*'|\S+)/gi, '$1=[oculto]')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '***@***') // e-mail
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, '**.***.***/****-**') // CNPJ
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '***.***.***-**') // CPF
    .replace(/\(?\b\d{2}\)?\s?9?\d{4}-?\d{4}\b/g, '(**) ****-****') // telefone
    .replace(/\b\d{11,}\b/g, (m) => '*'.repeat(m.length)) // números longos (ids, protocolos)
    .replace(/\b(?=[A-Za-z0-9_\-+/]*\d)(?=[A-Za-z0-9_\-+/]*[A-Za-z])[A-Za-z0-9_\-+/]{24,}={0,2}/g, '[token]') // segredo longo
    .replace(RE_NOME_ROTULADO, '$1[nome]');
}

/** Sanitiza e corta no tamanho da coluna (o banco recusaria texto maior). */
export function textoSeguro(t, max) {
  if (t == null || t === '') return null;
  const s = mascararTexto(String(t)).replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}
