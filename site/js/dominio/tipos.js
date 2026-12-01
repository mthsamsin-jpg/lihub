/* =============================================================================
   Uso LicitaHub · Domínio (Robô / Disputas / Busca): tipos compartilhados
   Só JSDoc + constantes. Sem tela, sem acesso ao banco.
   Valores em dinheiro: SEMPRE centavos inteiros (campos terminados em "Centavos").
   Testes: testes/dominio-base.test.js
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  /**
   * @typedef {Object} IdentidadeEmpresa
   * @property {string} cnpj              Só dígitos (14).
   * @property {string} razaoSocial
   * @property {string} nomeFantasia
   * @property {string[]} apelidosDisputa  Ex.: ["fornecedor 06"]. TODO(integração): apelido por pregão vindo do portal.
   */

  /** @typedef {'critico' | 'geral' | 'lido'} NivelEvento */

  /**
   * @typedef {Object} EventoDisputa
   * @property {string} id
   * @property {string} licitacaoId   Id da licitação; sem vínculo, "portal:compra_ref".
   * @property {string} dataHora      ISO 8601.
   * @property {string} autor         "Pregoeiro", "Sistema", "Fornecedor 16"...
   * @property {string} texto
   * @property {boolean} lido
   * @property {'publica' | 'robo' | 'manual' | 'sala' | 'mock'} origem
   */

  /** @typedef {'ganho' | 'perdido' | 'em_disputa' | 'sem_lance'} ResultadoItem */

  /**
   * @typedef {Object} ItemLicitacao
   * @property {string} id
   * @property {string} licitacaoId
   * @property {string} numero
   * @property {string} descricao
   * @property {number} quantidade
   * @property {string|null} marca
   * @property {number|null} referenciaCentavos   Preço de referência / teto.
   * @property {number|null} minimoCentavos       Preço mínimo (piso) da empresa.
   * @property {number|null} precoFinalCentavos   Preço com que a disputa fechou.
   * @property {number|null} custoCentavos        Opcional.
   * @property {ResultadoItem} resultado
   */

  /**
   * @typedef {Object} FiltroBusca
   * @property {string} [termo]
   * @property {string[]} [ufs]
   * @property {string[]} [modalidades]
   * @property {string[]} [portais]
   * @property {number|null} [valorMinCentavos]
   * @property {number|null} [valorMaxCentavos]
   * @property {string|null} [aberturaDe]   ISO (data).
   * @property {string|null} [aberturaAte]  ISO (data).
   */

  /**
   * @typedef {Object} FiltroSalvo
   * @property {string} id
   * @property {string} nome
   * @property {FiltroBusca} filtros
   * @property {string} criadoEm  ISO 8601.
   */

  /**
   * @typedef {Object} RegistroHistorico
   * @property {string} id
   * @property {string} licitacaoId
   * @property {string} dataHora  ISO 8601.
   * @property {'usuario' | 'sistema'} origem
   * @property {string} acao      Ex.: "mensagem_lida", "som_silenciado".
   * @property {*} antes
   * @property {*} depois
   */

  LH.dominio = LH.dominio || {};
  LH.dominio.tipos = Object.freeze({
    NIVEIS: Object.freeze(['critico', 'geral', 'lido']),
    RESULTADOS: Object.freeze(['ganho', 'perdido', 'em_disputa', 'sem_lance']),
    ORIGENS_EVENTO: Object.freeze(['publica', 'robo', 'manual', 'sala', 'mock']),
    ORIGENS_HISTORICO: Object.freeze(['usuario', 'sistema']),
  });
}());
