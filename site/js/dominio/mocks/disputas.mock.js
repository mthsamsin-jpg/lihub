/* =============================================================================
   Uso LicitaHub · MOCK de desenvolvimento/testes (NÃO carregar no app.html)
   Dados claramente fictícios para as Partes 2 a 4 do Robô / Disputas.
   TODO(integração): substituir por chat_mensagens (gatilhos/lida), resultado e
   preço final por item (robo_itens) e apelido da empresa por pregão.
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  /** @type {import('../tipos.js').IdentidadeEmpresa} */
  const identidade = {
    cnpj: '11222333000181', // CNPJ de exemplo (fictício)
    razaoSocial: 'Comércio Exemplo Ficticio Ltda',
    nomeFantasia: 'Exemplo Distribuidora',
    apelidosDisputa: ['fornecedor 06'],
  };

  const licitacoes = [
    { id: 'mock-a', orgao: 'Prefeitura Exemplo A', objeto: 'Material de escritório (EXEMPLO)', portal: 'bll', compraRef: 'PE 900/2099' },
    { id: 'mock-b', orgao: 'Prefeitura Exemplo B', objeto: 'Material de limpeza (EXEMPLO)', portal: 'comprasnet', compraRef: 'PE 901/2099' },
    { id: 'mock-c', orgao: 'Câmara Exemplo C', objeto: 'Gêneros alimentícios (EXEMPLO)', portal: 'pcp', compraRef: 'DE 902/2099' },
  ];

  // Valores em centavos. Alguns ganhos, perdidos, sem custo, em disputa e sem lance.
  const itens = [
    { id: 'a1', licitacaoId: 'mock-a', numero: '1', descricao: 'Papel A4 75 g, resma 500 folhas', quantidade: 200, marca: 'Marca Exemplo', referenciaCentavos: 3200, minimoCentavos: 2450, precoFinalCentavos: 2590, custoCentavos: 2100, resultado: 'ganho' },
    { id: 'a2', licitacaoId: 'mock-a', numero: '2', descricao: 'Caneta esferográfica azul, caixa 50 un', quantidade: 40, marca: 'Marca Exemplo', referenciaCentavos: 4500, minimoCentavos: 3000, precoFinalCentavos: 2890, custoCentavos: 2700, resultado: 'perdido' },
    { id: 'a3', licitacaoId: 'mock-a', numero: '3', descricao: 'Grampeador de mesa 26/6', quantidade: 15, marca: null, referenciaCentavos: 3990, minimoCentavos: 2500, precoFinalCentavos: 2510, custoCentavos: null, resultado: 'ganho' },
    { id: 'b1', licitacaoId: 'mock-b', numero: '1', descricao: 'Detergente neutro 500 ml', quantidade: 1000, marca: 'Limpa Exemplo', referenciaCentavos: 289, minimoCentavos: 199, precoFinalCentavos: null, custoCentavos: 160, resultado: 'em_disputa' },
    { id: 'b2', licitacaoId: 'mock-b', numero: '2', descricao: 'Água sanitária 1 L', quantidade: 600, marca: null, referenciaCentavos: 450, minimoCentavos: 300, precoFinalCentavos: null, custoCentavos: null, resultado: 'sem_lance' },
    { id: 'c1', licitacaoId: 'mock-c', numero: '1', descricao: 'Arroz tipo 1, pacote 5 kg', quantidade: 300, marca: 'Grão Exemplo', referenciaCentavos: 2890, minimoCentavos: 2300, precoFinalCentavos: 2310, custoCentavos: 2250, resultado: 'ganho' },
  ];

  const m = (id, licitacaoId, hora, autor, texto, caso, lido = false) => ({
    id, licitacaoId, dataHora: `2099-03-10T${hora}:00.000Z`, autor, texto, lido, origem: 'mock', caso,
  });

  // "caso" documenta o que cada mensagem testa (as Partes 2+ usam como gabarito).
  const eventos = [
    m('e01', 'mock-a', '09:00', 'Pregoeiro', 'Bom dia, senhores fornecedores. Declaro aberta a sessão pública.', 'generica'),
    m('e02', 'mock-a', '09:05', 'Sistema', 'Iniciada a fase de lances do item 1.', 'mudanca_fase'),
    m('e03', 'mock-a', '09:06', 'Fornecedor 16', 'Lance de R$ 29,90 registrado.', 'lance_outro_16'),
    m('e04', 'mock-a', '09:07', 'Fornecedor 60', 'Lance de R$ 28,50 registrado.', 'lance_outro_60'),
    m('e05', 'mock-a', '09:20', 'Sistema', 'Encerrada a fase de lances do item 1.', 'mudanca_fase'),
    m('e06', 'mock-a', '09:31', 'Pregoeiro', 'Fornecedor 06, favor enviar a proposta ajustada e os documentos de habilitação no prazo de 2 horas.', 'apelido_com_zero_e_prazo'),
    m('e07', 'mock-a', '09:40', 'Pregoeiro', 'Fornecedor 6, confirma o lance do item 3?', 'apelido_sem_zero'),
    m('e08', 'mock-a', '09:41', 'Pregoeiro', 'Fornecedor 16, sua proposta foi recusada por não atender ao item 2.', 'apelido_outro_16'),
    m('e09', 'mock-a', '09:42', 'Pregoeiro', 'Fornecedor 600, aguarde.', 'apelido_outro_600'),
    m('e10', 'mock-b', '10:00', 'Pregoeiro', 'Senhores fornecedores, a sessão será suspensa e retomada às 14:00.', 'generica_com_horario'),
    m('e11', 'mock-b', '10:05', 'Pregoeiro', 'A empresa de CNPJ 11.222.333/0001-81 está convocada a anexar a proposta realinhada até 16:00.', 'cnpj_com_mascara'),
    m('e12', 'mock-b', '10:06', 'Pregoeiro', 'CNPJ 11222333000181: aguardamos a contraproposta.', 'cnpj_sem_mascara'),
    m('e13', 'mock-b', '10:07', 'Pregoeiro', 'A empresa de CNPJ 99.888.777/0001-66 foi inabilitada.', 'cnpj_de_outra_empresa'),
    m('e14', 'mock-b', '10:08', 'Pregoeiro', 'Todos os licitantes: prazo de 30 minutos para intenção de recurso.', 'acao_sem_mencao'),
    m('e15', 'mock-b', '10:09', 'Pregoeiro', 'COMERCIO EXEMPLO FICTÍCIO LTDA, envie os anexos em 2 horas.', 'razao_social_caixa_acento'),
    m('e16', 'mock-c', '11:00', 'Pregoeiro', 'Exemplo Distribuidora, a diligência do item 1 está aberta.', 'nome_fantasia'),
    m('e17', 'mock-c', '11:01', 'Sistema', 'Item 1 em fase de aceitação.', 'mudanca_fase'),
    m('e18', 'mock-c', '11:02', 'Fornecedor 06', 'Lance de R$ 23,10 registrado.', 'lance_proprio'),
    m('e19', 'mock-c', '11:03', 'Pregoeiro', 'Licitante 6, favor enviar o catálogo do produto até 15:30.', 'apelido_licitante'),
    m('e20', 'mock-c', '11:04', 'Pregoeiro', 'Fornecedor 06, obrigado. Documentos recebidos.', 'apelido_ja_lido', true),
  ];

  LH.mocks = LH.mocks || {};
  LH.mocks.disputas = { identidade, licitacoes, itens, eventos };
}());
