// Mapa de seletores HTML de cada portal.
//
// IMPORTANTE: os portais não publicam o HTML das salas de disputa e ele muda sem
// aviso. Nenhum seletor abaixo foi conferido numa sessão real ainda, por isso
// todos os portais estão com validado: false. Enquanto um portal não for
// validado, o worker só o usa com ROBO_SELETORES_NAO_VALIDADOS=permitir (para
// mapear, em ambiente de teste) e NUNCA envia lance nele.
//
// Como mapear um portal (uma vez, com uma conta de verdade):
//   1. npx playwright codegen <url do portal>  (abre o navegador gravando os cliques)
//   2. entre, abra uma sala de disputa e copie os seletores de cada campo abaixo;
//   3. preencha os campos abaixo, rode o teste contra uma sala real em modo
//      "só monitorar" e só então mude validado para true.
// Atalho: npm run mapear (worker/mapear-portal.js) abre o gravador no login do portal.
//
// Campos (null = ainda não mapeado):
//   urlBase                  origem do portal (também usada para o certificado A1)
//   login.url                página de login com usuário e senha
//   login.urlCertificado     página de login com certificado digital (se houver)
//   login.usuario/senha/entrar   campos e botão do login por senha
//   login.botaoCertificado   botão "entrar com certificado"
//   login.logado             algo que só aparece depois de entrar
//   login.erro               mensagem de erro de login
//   login.conta              onde o portal mostra o CNPJ da conta logada (conferência do fornecedor)
//   sala.identificacao       onde a sala mostra o número do pregão (conferência antes do lance)
//   sala.url(pregao, lote)   URL direta da sala (ou null para usar a busca)
//   sala.busca / sala.buscar / sala.resultado   caminho pela busca do portal
//   sala.pronta              algo que aparece quando a sala carregou
//   sala.linhaLance          cada linha da lista de lances
//   sala.lanceValor / lanceAutor / lancePorte / lanceHora   campos dentro da linha
//   sala.lanceNosso          seletor que casa SÓ com as linhas dos nossos lances
//   sala.fase / sala.tempo   texto da fase e do cronômetro
//   sala.fases               [[regex do texto da fase, fase do LicitaHub], ...]
//   sala.linhaMensagem / mensagemAutor / mensagemTexto / mensagemHora   chat do pregoeiro
//   lance.campo / lance.enviar / lance.confirmar   envio do lance
//   lance.sucesso / lance.erro                      retorno do portal após enviar

// etapa: mapeamento -> login -> leitura -> lances (ver worker/fases.js).
// validado: true continua valendo como "lances" (mapas antigos).
const PENDENTE = Object.freeze({
  validado: false,
  etapa: 'mapeamento',
  urlBase: null,
  login: { url: null, urlCertificado: null, usuario: null, senha: null, entrar: null, botaoCertificado: null, logado: null, erro: null, conta: null },
  sala: {
    url: null, busca: null, buscar: null, resultado: null, pronta: null, identificacao: null,
    linhaLance: null, lanceValor: null, lanceAutor: null, lancePorte: null, lanceHora: null, lanceNosso: null,
    fase: null, tempo: null, fases: [],
    linhaMensagem: null, mensagemAutor: null, mensagemTexto: null, mensagemHora: null,
  },
  lance: { campo: null, enviar: null, confirmar: null, sucesso: null, erro: null },
  // Cadastro de proposta (Fase 2 · Parte 9). validado SEPARADO dos lances: nenhum portal
  // recebe proposta de verdade enquanto este bloco não for mapeado numa conta real e
  // marcado validado: true. Campos dentro de cada linha de item:
  //   url(pregao)  tela de cadastro da proposta   linhaItem / itemNumero   cada item e o número
  //   valor / marca / modelo / descricao           campos do item          salvar / sucesso / erro
  proposta: {
    validado: false, url: null, linhaItem: null, itemNumero: null,
    valor: null, marca: null, modelo: null, descricao: null, salvar: null, sucesso: null, erro: null,
  },
});

const pendente = (urlBase, extra = {}) => ({ ...PENDENTE, urlBase, ...extra });

// Textos de fase comuns nos portais (modo aberto) -> fases do LicitaHub.
const FASES_COMUNS = [
  [/prorroga/i, 'prorrogacao'],
  [/desempate|me\/?epp|lc\s*123|empate ficto/i, 'desempate'],
  [/negocia/i, 'negociacao'],
  [/habilita|aceita/i, 'habilitacao'],
  [/encerrad|finalizad|fechad/i, 'encerrada'],
  [/aberta|em disputa|lances/i, 'aberta'],
];

export const SELETORES = {
  // BLL Compras: primeiro adaptador. Login com campos genéricos (usuário/senha);
  // a sala de disputa ainda precisa ser mapeada numa sessão real.
  bll: {
    ...PENDENTE,
    // Provas reais de cada etapa (checklist uniforme, worker/fases.js -> checklistDoPortal).
    conferido: {
      login: '2026-12-03 · "Testar login" pelo servidor com a conta da SARAY: Login OK',
      proposta: '2026-12-03 · Santos 15194/2026, lote 2 (R$ 1,20, DESCARPACK): salva com "Proposta Salva" e conferida recarregando a página',
      sala: null, // sala lida em 02/12, mas a disputa não chegou a abrir na gravação
      lance: null, // nenhum lance real confirmado ainda
    },
    // LIBERADO pelo responsável em 02/12/2026 (lances reais e robô de lance autorizados, ciente do
    // reCAPTCHA da BLL), SEM um lance real de teste antes: o 1º lance real é o teste. Proposta segue travada.
    // BLOQUEADO em 12/12/2026 (auditoria do código, docs/licitahub-evolucao/diagnostico-bll): o modal de
    // lance nunca foi capturado e o caminho tem falhas P0 (cobrir a si mesmo, reenvio, aceite falso).
    // Volta para 'leitura' (só SOMBRA). Lance na BLL só pelo robô do PC, com captura e pré-voo ARMADO.
    // Rollback: validado: true + etapa: 'lances' (NÃO fazer sem a Etapa G do plano).
    validado: false,
    etapa: 'leitura',
    urlBase: 'https://bllcompras.com',
    login: {
      ...PENDENTE.login,
      url: 'https://bllcompras.com/Home/Login', // conferido: 200 em 18/11/2026
      // Conferido na página pública em 18/11/2026: #Email, teclado virtual ("1 ou 5")
      // e o botão "Entrar" (sem atributo type, por isso o seletor é pelo texto).
      usuario: '#Email',
      senha: '#Contador', // campo visível do teclado virtual; quem digita é o BllAdapter
      tecladoVirtual: 'input[type="button"][name*=" ou "]',
      entrar: 'button:has-text("Entrar")',
      // Conferidos em 29/11/2026 (perfil REPRESENTANTE LEGAL, /Representant/Participants):
      logado: 'a[href="/Home/Logout"]', // link "Desconectar": só existe logado
      conta: 'table.table-data', // tabela de participantes com razão social e CNPJ
      // Conferido em 29/11/2026: depois do login a BLL abre o modal "Escolha de perfil";
      // cada perfil ATIVO tem um link para /Home/ProfileChooser (inativos ficam ocultos).
      perfil: 'a[href*="/Home/ProfileChooser"]',
      erro: '.validation-summary-errors, .alert-danger, .text-danger',
    },
    // Sala (/BatchList?param1=...): lida ao vivo em 02/12/2026 (Sertãozinho 0000123/2026,
    // perfil OPERADOR, só leitura). A página carrega uma LISTA DE LOTES (DataTables
    // #tableUnique, ou #tablePrimary/#tableSecondary quando há lotes "vencendo"), uma linha
    // <tr id="row<lote>"> por lote, atualizada por SignalR. Lances, ranking e o botão de
    // lance ficam num MODAL aberto pelo botão "Lances e informações do lote"
    // (#ButtonBidAndInfo button -> #BatchAndProcess, #Ranking, #divBidButton, ver
    // Dispute-1.0.3.js). A disputa não chegou a abrir na gravação (a tela travou em
    // "AGUARDANDO DISPUTA"), por isso linhaLance/lance* seguem null.
    sala: {
      ...PENDENTE.sala,
      pronta: '#tableUnique, #tablePrimary',
      identificacao: 'text=/PROCESSO:\\s*\\d+\\/\\d{4}/',
      linhaLote: 'tr[id^="row"]',
      loteNumero: '#BatchNumber',
      loteDescricao: '#Title',
      loteInicio: '#CurrentStatusTime', // horário de início da fase atual (dd/mm/aaaa hh:mm:ss)
      fase: '#CurrentStatusName',
      melhorLance: '#WinnerBidValue', // "0,00" sem lances
      primeiroColocado: '#WinnerBidderId', // "SEM VENCEDOR" sem lances
      abrirLote: '#ButtonBidAndInfo button', // abre o modal de lances (NÃO dá lance)
      ranking: '#Ranking',
      linhaMensagem: '#tableMessageItems tr',
      abrirMensagens: '#ButtonMessage button',
      // Aviso real visto em 02/12: a conexão ao vivo caiu e a tela parou. O robô deve
      // tratar como "sala desatualizada" e recarregar (com autorização) em vez de ler.
      semAtualizacao: '#spnPushAlert:not([hidden])',
      // "AGUARDANDO DISPUTA" não é fase do LicitaHub: lerFase devolve null (sala ainda fechada).
      // Textos de fase da BLL vistos na sala (abas: JULGAMENTO, HABILITAÇÃO, EM ADJUDICAÇÃO, ADJUDICADO,
      // HOMOLOGADO, CANCELADO, FRACASSADO). JULGAMENTO = lances encerrados, pregoeiro analisando.
      // Fases da BLL (abas da sala): RECEPÇÃO DE PROPOSTAS (sem lance), DISPUTA, PRORROGAÇÃO AUTOMÁTICA, DESEMPATE FINAL,
      // DESEMPATE, REGIONALIDADE (lance), JULGAMENTO, HABILITAÇÃO, ADJUDICAÇÃO... (sem lance). 'DISPUTA' sozinha é fase de lances.
      fases: [[/julgamento/i, 'habilitacao'], [/adjudica|homologad|cancelad|fracassad|desert|encerrad|arrematad/i, 'encerrada'], [/fechad/i, 'fechada'], [/aleat[oó]ri/i, 'aberta_aleatorio'], ...FASES_COMUNS, [/regionalidade/i, 'desempate'], [/^\s*(em\s+)?disputa\s*$/i, 'aberta']],
      // Modal do lote, lido em 02/12/2026 (aberto pelo RESPONSÁVEL, à mão; o botão usa
      // reCAPTCHA v3 "genAction"). Ranking: tabela Razão Social | Melhor Lance | ME (checkbox).
      // Mostra o NOME da empresa: o "nosso" lance é a linha com a razão social do fornecedor
      // (não há seletor próprio), por isso lanceNosso fica null.
      // O nosso lance é reconhecido pelo NOME (mesmaEmpresa no BllAdapter) e a sala é achada pela
      // busca de propostas (/Proposal/ProposalSearch, joinAuctionRoom): sem seletor nem URL próprios.
      nossoPorNome: true,
      entradaPropria: true,
      linhaLance: '#Ranking tr:has(td)',
      lanceAutor: 'td:nth-child(1)',
      lanceValor: 'td:nth-child(2)',
      lancePorte: 'td:nth-child(3) input:checked', // marcado = ME/EPP
      dadosLote: '#BatchAndProcess', // LOTE, FASE, Val. Referência, Tipo de Lance (UNITÁRIO), Intervalo mínimo
    },
    // Lance (modal do lote, lido em 02/12/2026, NUNCA acionado). "Efetuar" chama
    // ExecPerformBid(): pede um token reCAPTCHA v3 ("performBid") e faz POST em
    // /BatchListParticipant/PerformBid?batchId=..&value=..&token=..
    // Retorno: sucesso = #Value volta vazio; recusa = #errorModal; aviso = #infoModal.
    // ATENÇÃO: o reCAPTCHA mostra que a BLL controla automação no lance. Antes de
    // validado: true, conferir os termos de uso da BLL sobre lances automáticos.
    lance: {
      ...PENDENTE.lance,
      area: '#divBidButton',
      campo: '#Value',
      enviar: '#PerformBidBtn',
      sucessoCampoVazio: '#Value',
      erro: '#errorModal.show #errorContentModal',
      aviso: '#infoModal.show #infoContentModal',
      cancelarUltimo: '[title="Cancelar seu último Lance"]', // NUNCA usado pelo robô
    },
    // Cadastro de proposta: lido em 02/12/2026 (perfil OPERADOR, Dispensa 2026.11.27.1,
    // SEM salvar). A tela é /Proposal/Proposal?param1=<token do processo>, aberta pelo
    // link "Proposta" da busca (/Participant/ProcessSearch) ou de /Proposal/ProposalSearch.
    // Cada item: <tr id="batchItemProp<n>">, colunas Lote | Item | Descrição | Unid. | Quant. |
    // Valor Ref. | ME | Local | Regional | Proposta. Valor com vírgula e 4 casas ("0,0000");
    // o processo informa CASAS DECIMAIS no cabeçalho. Serviços não têm marca/modelo.
    // "Salvar" JÁ REGISTRA a proposta (declara habilitação e conformidade). CONFERIDO num envio
    // real autorizado em 03/12/2026 (Santos 15194/2026, lote 2): Salvar -> confirmação "Ao salvar
    // a proposta o licitante declara o cumprimento dos requisitos para a habilitação..." (Não/Sim)
    // -> "Proposta Salva"; recarregando, os campos voltam preenchidos e #saveMsg fica oculto.
    // "Remover" da linha (RemoveBatchProposalItem) só ESVAZIA os campos: linha vazia não entra.
    proposta: {
      ...PENDENTE.proposta,
      validado: true,
      // Documentos da proposta (HTML real 03/12/2026: modal #DocumentModal, tabela #tableDocumentsAttached,
      // campo ServerFileName por linha e a função da página AddLastDocuments() = puxa da biblioteca).
      // Linhas com documento nunca foram gravadas (aquele processo não pedia): "Obrigatório" ambíguo = obrigatório.
      // 21/12/2026 (leitura real, proposta salva à mão): linhas com id, "Expira em" na 4ª coluna, "SIM"/"NÃO".
      // A aba "Documentos" do PROCESSO (botão abaixo) lista o que o edital exige; a janela tem id aleatório.
      documentos: { linha: '#tableDocumentsAttached tbody tr', arquivo: "input[name*='ServerFileName']", colunaArquivo: 1, colunaExpira: 3, colunaObrigatorio: 4, puxarDaBiblioteca: 'AddLastDocuments', botaoExigidos: 'button[title="Documentos exigidos no processo"]' },
      urlProcesso: (link) => {
        const u = new URL(String(link || ''), 'https://bllcompras.com');
        if (u.hostname !== 'bllcompras.com' || !u.searchParams.get('param1')) throw new Error('Link do processo da BLL inválido.');
        return `https://bllcompras.com/Process/ProcessView?param1=${encodeURIComponent(u.searchParams.get('param1'))}`;
      },
      // Link do processo (ProcessView ou Proposal, o param1 é o mesmo) -> tela de proposta.
      url: (link) => {
        const u = new URL(String(link || ''), 'https://bllcompras.com');
        if (u.hostname !== 'bllcompras.com' || !u.searchParams.get('param1')) throw new Error('Link do processo da BLL inválido.');
        return `https://bllcompras.com/Proposal/Proposal?param1=${encodeURIComponent(u.searchParams.get('param1'))}`;
      },
      cabecalho: 'text=/Nº EDITAL:/', // PROMOTOR, Nº EDITAL, FASE, CASAS DECIMAIS
      marca: 'input[name$="].Brand"]',
      modelo: 'input[name$="].Model"]',
      me: '#optionsRadios1', // "Declaro ... estar enquadrado como ME, EPP ou equiparada"
      naoMe: '#optionsRadios2', // "Tenho outro enquadramento"
      // A confirmação do Salvar NÃO é um .modal: é <div class="overlay"><div class="popup">
      // ... <button>Não</button><button class="btn btn-primary">Sim</button> (gravação 03/12, 0139).
      // Descrição do lote na linha (3ª coluna: nº, item, DESCRIÇÃO, unidade...), conferida na gravação de 03/12.
      descricao: 'td:nth-of-type(3)',
      janelaConfirmacao: '.overlay .popup',
      confirmar: '.overlay .popup button.btn-primary:has-text("Sim")',
      // Resposta da BLL: #infoModal "Proposta Salva" (e a página vai para /Base/ErrorView?model=Proposta%20Salva).
      sucesso: '#infoModal:has-text("Proposta Salva")',
      linhaItem: 'tr[id^="batchItemProp"]',
      itemNumero: 'td:nth-child(3)', // 1ª e 2ª colunas visíveis: lote e item (input hidden vem antes)
      valor: 'input[name$="].ProposalValue"]',
      enquadramentoMe: 'input[name="IsMe"]', // radio: ME/EPP (LC 123) ou outro enquadramento
      salvar: '#btnSaveProposal',
      remover: '#removeProposal',
      naoSalva: 'text=Sua proposta não está salva',
    },
  },
  // Endereços de login conferidos em 18/11/2026 (HTTP 200 ou bloqueio anti-robô 403,
  // que abre normalmente no navegador). Os campos da sala ainda precisam ser mapeados.
  // Compras.gov.br: lido em 02/12/2026 numa conta real (fornecedor PF credenciado no SICAF),
  // só leitura. Login SÓ pelo gov.br (SSO): fornecedor sem credenciamento no SICAF cai em
  // /seguro/ajudaSicaf.asp. Depois do login: área antiga (frames, comprasnet.gov.br) ->
  // menu Compras > "Licitação e Dispensa (novo)" -> app Angular em cnetmobile.estaleiro.serpro.gov.br.
  // O app usa uma API JSON (melhor que ler a tela):
  //   GET comprasnet-fase-externa/api/v1/compras?captcha=<hCaptcha>&tamanhoPagina&pagina&filtro={...}
  //   GET comprasnet-fase-externa/api/v1/compras/<uasg+mod+num+ano>/participacao
  //   GET comprasnet-disputa/api/v1/enums | datahorabrasilia | compras/<id>/itens/qtdes
  // ATENÇÃO: a busca leva token hCaptcha (passivo) e a sala só abre para quem registrou
  // proposta ("Não houve registro de proposta"). Sala e lance ainda NÃO mapeados.
  // Sala lida AO VIVO em 03/12/2026 (UNESP Pregão 54/2026, item 7, etapa aberta, só leitura):
  // marcadores data-test por item (ver ComprasnetAdapter.js). Etapa "leitura": o robô
  // acompanha; lance segue BLOQUEADO (validado: false) até a autorização do responsável.
  comprasnet: pendente('https://www.comprasnet.gov.br', {
    // Lances liberados pelo responsável em 07/12/2026 (1º lance real: INC 115/2026, item 8, 08/12),
    // sempre dentro do piso confirmado; campo/botão/confirmação mapeados ao vivo (ver "lance" abaixo).
    etapa: 'lances',
    validado: true,
    // O gov.br pede o certificado A1 neste endereço (TLS com certificado do cliente).
    origemCertificado: 'https://certificado.sso.acesso.gov.br',
    conferido: {
      login: null, // o gov.br recusa o login vindo do servidor; pela extensão, ainda não testado
      proposta: null, // envio real feito à mão em 02/12 (910/2027), mas não pelo robô
      sala: null, // sala lida ao vivo em 03/12 (UNESP 54/2026), mas o robô ainda não acompanhou
      lance: null,
    },
    login: {
      ...PENDENTE.login,
      url: 'https://www.comprasnet.gov.br/seguro/loginPortalUASG.asp', // conferido em 03/12/2026
      govbr: true,
      semCredenciamento: '/seguro/ajudaSicaf.asp',
      perfilFornecedor: 'button.fornecedor', // botão redondo "Fornecedor" (tela nova, conferida em 06/12/2026)
      entrarGovbr: 'button.is-primary:has-text("Entrar com Gov.br")',
      usuario: '#accountId', // CPF (gov.br, conferido em 03/12/2026)
      continuar: '#enter-account-id',
      senha: '#password',
      entrar: '#submit-button',
      // "Seu certificado digital" na tela do gov.br (a conferir no teste de 06/12/2026).
      govbrCertificado: '#login-certificate, button:has-text("certificado digital"), a:has-text("certificado digital")',
      duasEtapas: 'text=/c[oó]digo de acesso|verifica[cç][aã]o em duas etapas|autentica[cç][aã]o em duas/i',
      erro: '.br-message.danger, #login-error, .error-message',
      logado: 'text=Compras eletrônicas',
    },
    sala: {
      ...PENDENTE.sala,
      // 11/12: "Etapa Fechada" é o LANCE FINAL FECHADO do modo aberto e fechado (Manual do Pregão
      // Eletrônico, p. 40; IN 73/2022, art. 24 §2º). Antes era tratada como prorrogação.
      fases: [[/etapa fechada|lance final|fechad/i, 'fechada'], ...FASES_COMUNS],
      entradaPropria: true, // a sala vem do id da compra (UASG + modalidade + número + ano)
      nossoPorNome: true, // o portal mostra "Meu valor": não há linha de lance com nome
      app: 'https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/seguro/fornecedor',
      entradaApp: 'https://www.comprasnet.gov.br/assinadas/dispensa_eletronica.asp', // cria a sessão do app novo
      listaCompras: '.cp-itens-card',
      acompanhar: 'button[aria-label="Acompanhar compra"]',
      url: (idCompra) => `https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/seguro/fornecedor/disputa?compra=${idCompra}`,
      urlSala: (idCompra) => `https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/seguro/fornecedor/disputa?compra=${idCompra}`,
      semProposta: 'text=Não houve registro de proposta',
      pronta: '.breadcrumb-compra',
      identificacao: 'body',
      linhaItem: '.cp-itens-disputa',
      // Mapeado em 06/12/2026 (UNESP 54/2026, depois da disputa): os itens ficam em 3 abas p-tab
      // (Aguardando disputa / Em disputa / Encerrados (n)) e só a aba ativa aparece na tela.
      abaEmDisputa: 'p-tab:has-text("Em disputa")',
      // Janela própria do portal (app-dialog-confirmacao), usada para avisos E confirmações.
      aviso: '[data-test=confirmacao]',
      // Mensagens (mapeado em 06/12/2026, UNESP 54/2026): painel lateral p-drawer aberto pelo ícone
      // de envelope do cabeçalho; 10 por página, a mais nova primeiro; sem campo de resposta (o
      // fornecedor só escreve quando o pregoeiro abre o chat com ele). O painel tem máscara e cobre
      // a sala: o robô abre, lê e fecha, fora dos lances.
      mensagens: {
        abrir: 'app-botoes-cabecalho-compra app-botao-mensagens-da-compra button',
        painel: '.p-drawer',
        card: '.p-drawer .mensagem-card',
        autor: '.mensagens-remetente',
        item: '.mensagens-item',
        texto: '.mensagens-texto',
        hora: '.mensagens-data',
        fechar: '.p-drawer-close-button button',
      },
      avisoOk: '[data-test=confirmacao] [data-test=btn-confirmar]',
      itemTitulo: '.cp-texto-item-08',
      fase: '[data-test=situacao-item]',
      tempo: '[data-test=tempo-restante]',
      melhorLance: '[data-test=valor-geral]',
      nossoLance: '[data-test=valor-fornec]',
      // Compatibilidade com o mapa genérico (camposPendentes): a "linha" é o item.
      linhaLance: '.cp-itens-disputa',
      lanceValor: '[data-test=valor-geral]',
      lanceAutor: '[data-test=valor-fornec]',
    },
    // Lance: campo e botão por item, lidos ao vivo. Confirmação/retorno ainda NÃO conferidos.
    lance: {
      ...PENDENTE.lance,
      campo: 'input[data-test=lance]',
      enviar: 'button[data-test=btn-enviar-lance]',
      // Mesma janela dos avisos: o robô só confirma se o texto trouxer o valor exato do lance.
      confirmacao: '[data-test=confirmacao]',
      confirmar: '[data-test=confirmacao] [data-test=btn-confirmar]',
      fecharConfirmacao: '[data-test=confirmacao] button.close',
      sucesso: '[data-test=toast-msgs] .p-toast-message-success',
      erro: '[data-test=toast-msgs] .p-toast-message-error, [data-test=toast-msgs] .p-toast-message-warn',
      excluir: '[data-test=btn-excluir-lance]', // o robô NUNCA usa
    },
    // Proposta: conferida em 02/12/2026 com um envio REAL autorizado (Pregão 910/2027, item 1).
    // Tela fornecedor/cadastro-propostas?compra=<id>: aceite do termo (p-checkbox) e 2 declarações
    // de desempate (radios Sim=false/Não=true) feitas PELO RESPONSÁVEL; botão btn-expandir-proposta
    // abre o item. Valor com máscara de moeda (currencymask): só aceita teclas reais e lê os
    // dígitos como REAIS inteiros ("150" -> 150,0000). Salvar -> POST
    // comprasnet-fase-externa/api/v1/compras/<id>/itens/<n>/participacao
    //   { quantidadeOfertada, valor, marcaFabricante, modeloVersao, declaracaoConteudoNacional, modificado }
    // validado continua false: termo e declarações são do fornecedor, não do robô.
    proposta: {
      ...PENDENTE.proposta,
      validado: false,
      url: (idCompra) => `https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/seguro/fornecedor/cadastro-propostas?compra=${idCompra}`,
      abrirItem: 'button[data-test=btn-expandir-proposta]',
      valor: '[data-test=input-valor-proposta]',
      marca: '[data-test=input-marca-fabricante]',
      modelo: '[data-test=input-modelo-versao]',
      salvar: 'button.br-button:has-text("Salvar")',
      sucesso: 'text=Meu valor (unitário)',
      // Mapeado AO VIVO em 06/12/2026 (Pregão 910/2027, só leitura): um cartão .cp-itens-card por
      // item dentro de app-cadastro-propostas-itens (p-dataview com paginador); o número do item é
      // o 1º <span> do título ("1" + "Bola Basquetebol"), sem a palavra "Item". Termo = p-checkbox
      // data-test=btn-aceitar-declaracoes (fica travado depois de aceito). Declarações = pares
      // p-radiobutton data-test=btn-declarar-sim-<x> / btn-declarar-nao-<x>. Salvar é POR ITEM.
      blocoItem: 'app-cadastro-propostas-itens .cp-itens-card',
      itemNumero: 'app-identificacao-item .cp-texto-item-08 > span:first-child',
      termo: 'p-checkbox[data-test=btn-aceitar-declaracoes]',
      declaracao: '[data-test^=btn-declarar-sim-]',
      erro: '.p-toast-message-error, .p-toast-message-warn, .br-message.danger',
      // Anexos (mapeado em 06/12/2026 pelo código do app, sem convocação real para ver na tela).
      // Aparecem no cartão do item em "Seleção de fornecedores" (acompanhamento-compra) quando o
      // pregoeiro convoca: "Data limite para o envio de anexos" + "Justificativa...". Passos:
      // 1) ciência do acesso irrestrito (obrigatória antes do upload); 2) arquivo (máx. 30 MB, nome
      // com extensão até 150 caracteres, vários permitidos); 3) "Encerrar envio de anexos" (sem
      // arquivo pede confirmação). API: POST/DELETE comprasnet-fase-externa/v1/compras/<id>/itens/
      // <n>/participacao/<cnpjcpf>/anexos. O ROBÔ NÃO ENVIA ANEXO: os documentos e a ciência são do
      // responsável; o robô só avisa da convocação (mensagem do pregoeiro) e do prazo.
      anexos: {
        expandir: 'button[data-test=btn-expandir-anexos]',
        ciencia: '[data-test=ciencia-anexo-participante-item]',
        arquivo: 'input[data-test=input-upload-anexo]',
        botaoArquivo: '[data-test=botao-upload-anexo]',
        encerrar: 'button[data-test=btn-encerrar-envio-anexos]',
        prazo: 'text=Data limite para o envio de anexos',
        limiteMb: 30,
        limiteNome: 150,
      },
      // Retirar (antes do prazo): ícone lixeira (button[data-test=botao-icone] .fa-trash-alt) ->
      // "Confirma a exclusão da proposta para o Item n?" -> Confirmar -> DELETE .../itens/<n>/participacao
      excluir: 'button[data-test=botao-icone]:has(.fa-trash-alt)',
    },
  }),
  licitanet: pendente('https://licitanet.com.br', { login: { ...PENDENTE.login, url: 'https://licitanet.com.br' }, sala: { ...PENDENTE.sala, fases: FASES_COMUNS } }),
  pcp: pendente('https://www.portaldecompraspublicas.com.br', { login: { ...PENDENTE.login, url: 'https://operacao.portaldecompraspublicas.com.br' }, sala: { ...PENDENTE.sala, fases: FASES_COMUNS } }),
  // BNC usa a mesma tela de login (/Home/Login) da BLL.
  bnc: pendente('https://bnccompras.com', { login: { ...PENDENTE.login, url: 'https://bnccompras.com/Home/Login' }, sala: { ...PENDENTE.sala, fases: FASES_COMUNS } }),
  licitar: pendente('https://licitardigital.com.br', { login: { ...PENDENTE.login, url: 'https://licitardigital.com.br' }, sala: { ...PENDENTE.sala, fases: FASES_COMUNS } }),
  bbmnet: pendente('https://sala.bbmnet.com.br', { login: { ...PENDENTE.login, url: 'https://sala.bbmnet.com.br' }, sala: { ...PENDENTE.sala, fases: FASES_COMUNS } }),
  'licitacoes-e': pendente('https://www.licitacoes-e.com.br', { login: { ...PENDENTE.login, url: 'https://www.licitacoes-e.com.br/aop/index.jsp' }, sala: { ...PENDENTE.sala, fases: FASES_COMUNS } }),
  comprasbr: pendente('https://comprasbr.com.br', { login: { ...PENDENTE.login, url: 'https://comprasbr.com.br' }, sala: { ...PENDENTE.sala, fases: FASES_COMUNS } }),
  licitamais: pendente(null, { sala: { ...PENDENTE.sala, fases: FASES_COMUNS } }),
  petronect: pendente('https://www.petronect.com.br', { sala: { ...PENDENTE.sala, fases: FASES_COMUNS } }),
};

/** Lista dos campos ainda não mapeados (para avisar o operador e travar o envio). */
export function camposPendentes(sel, grupos = ['login', 'sala', 'lance']) {
  const faltam = [];
  if (!sel?.urlBase) faltam.push('urlBase');
  const exigidos = {
    login: ['url', 'usuario', 'senha', 'entrar', 'logado'],
    sala: ['pronta', 'linhaLance', 'lanceValor', 'lanceAutor', 'lanceNosso', 'fase'],
    lance: ['campo', 'enviar'],
    proposta: ['url', 'linhaItem', 'itemNumero', 'valor', 'marca', 'salvar'],
  };
  for (const g of grupos) for (const k of exigidos[g] || []) {
    if (g === 'sala' && k === 'lanceNosso' && sel?.sala?.nossoPorNome) continue; // reconhecido pelo nome da empresa
    if (!sel?.[g]?.[k]) faltam.push(`${g}.${k}`);
  }
  if (grupos.includes('sala') && !sel?.sala?.entradaPropria && !sel?.sala?.url && !(sel?.sala?.busca && sel?.sala?.buscar && sel?.sala?.resultado)) faltam.push('sala.url (ou busca/buscar/resultado)');
  return faltam;
}
