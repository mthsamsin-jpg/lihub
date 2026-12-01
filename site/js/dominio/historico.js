/* =============================================================================
   Uso LicitaHub · Domínio: histórico de ações (RegistroHistorico)
   PARTE 2: só a interface. Ninguém lê ainda; a Parte 3 implementa a gravação,
   a listagem e a exportação. As chamadas já estão nos pontos certos:
     - dominio/mensagens.js  -> "mensagem_lida", "mensagens_todas_lidas"
     - dominio/alertas.js    -> "som_silenciado", "som_ativado"
   TODO(integração): tabela de histórico no Supabase.
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  let seq = 0;
  LH.dominio = LH.dominio || {};
  if (LH.dominio.historico) return; // a Parte 3 pode carregar a versão completa antes

  LH.dominio.historico = {
    /**
     * Monta o RegistroHistorico. Na Parte 2 não grava nada (interface vazia).
     * @returns {import('./tipos.js').RegistroHistorico}
     */
    registrar({ licitacaoId = '', origem = 'usuario', acao, antes = null, depois = null }) {
      seq += 1;
      return { id: `h-${Date.now().toString(36)}-${seq}`, licitacaoId: String(licitacaoId), dataHora: new Date().toISOString(), origem, acao, antes, depois };
    },
  };
}());
