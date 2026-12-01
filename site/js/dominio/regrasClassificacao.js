/* =============================================================================
   Uso LicitaHub · Domínio: regras de classificação das mensagens da disputa
   Configuração pura (edite aqui, sem mexer na lógica de dominio/mensagens.js).
   Tudo já NORMALIZADO (minúsculas, sem acento), como sai de normalizarTexto.
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  LH.dominio = LH.dominio || {};
  LH.dominio.regrasClassificacao = Object.freeze({
    /** Palavras que antecedem o número do apelido na disputa ("fornecedor 06"). */
    prefixosApelido: Object.freeze(['fornecedor', 'licitante', 'empresa', 'participante', 'proponente', 'arrematante']),

    /** Termos de ação/prazo (radicais; casam no início de palavra). */
    termosAcao: Object.freeze([
      'convoca', 'convocad', 'envi', 'anex', 'document', 'proposta ajustada', 'proposta realinhada',
      'proposta atualizada', 'realinhad', 'diligencia', 'habilitacao', 'inabilita', 'recurso',
      'negocia', 'contraproposta', 'catalogo', 'amostra', 'prazo',
    ]),

    /** Padrões de prazo ("prazo de 30 minutos", "em 2 horas", "até 16:00", "até as 14h30"). */
    padroesPrazo: Object.freeze([
      /\bprazo de \d+ ?(min|minutos?|h|horas?|dias?)\b/,
      /\bem \d+ ?(min|minutos?|horas?)\b/,
      /\bate (as )?\d{1,2}(:|h)\d{2}\b/,
    ]),

    /** Nomes curtos demais geram falso positivo: abaixo disso são ignorados. */
    tamanhoMinimoNome: 4,
  });
}());
