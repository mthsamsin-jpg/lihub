/* Pré-voo do robô (Etapa 0.5 · pacote mínimo seguro).
   Checklist por item antes de ligar lances AUTOMÁTICOS. Cada linha: { id, estado, texto }.
   estado: 'ok' (verde) | 'falta' (vermelho, bloqueia) | 'ao_conectar' (conferido pela sessão).
   ARMADO = nenhuma linha 'falta'. SOMBRA e "lance com confirmação" não dependem disto.
   Função pura: sem DOM, sem rede (testável com vm). */
(function (raiz) {
  'use strict';
  const LH = (raiz.LH = raiz.LH || {});
  const dominio = (LH.dominio = LH.dominio || {});

  const PROPOSTA_OK = ['Enviada', 'Em análise', 'Aceita'];

  /**
   * @param {object} p
   * @param {object} p.item       item do robô (roboParaTela): teto, piso, pisoConfirmado, licitacaoId, plataforma
   * @param {Array}  [p.propostas] lista de propostas ({ status, licitacao_id })
   * @param {string} [p.empresa]  'pf' (pessoa física) ou id da empresa escolhida
   * @returns {{ armado: boolean, linhas: Array<{id:string, estado:string, texto:string}> }}
   */
  const LEITURA_PENDENTE = { comprasnet: ['aberta'] };

  function avaliar({ item, propostas = null, empresa = '' } = {}) {
    const linhas = [];
    const i = item || {};
    // 1. Proposta enviada para este pregão.
    if (propostas == null) linhas.push({ id: 'proposta', estado: 'falta', texto: 'Não consegui conferir as propostas (abra "Minhas propostas" e tente de novo).' });
    else {
      const daLic = propostas.filter((x) => i.licitacaoId != null && String(x.licitacao_id) === String(i.licitacaoId));
      const enviada = daLic.find((x) => PROPOSTA_OK.includes(x.status));
      linhas.push(enviada
        ? { id: 'proposta', estado: 'ok', texto: `Proposta ${enviada.numero || ''} com situação "${enviada.status}".`.replace('  ', ' ') }
        : { id: 'proposta', estado: 'falta', texto: i.licitacaoId == null ? 'Item do robô sem licitação ligada: não dá para conferir a proposta.' : daLic.length ? `Proposta deste pregão ainda em "${daLic[0].status}": envie ao portal.` : 'Nenhuma proposta deste pregão no LicitaHub.' });
    }
    // 2. Item com teto e piso conferidos.
    const temLimites = Number(i.teto) > 0 && Number(i.piso) > 0 && Number(i.piso) <= Number(i.teto);
    linhas.push(temLimites && i.pisoConfirmado
      ? { id: 'item', estado: 'ok', texto: `Teto R$ ${fmt(i.teto)} e piso R$ ${fmt(i.piso)} conferidos.` }
      : { id: 'item', estado: 'falta', texto: !temLimites ? 'Preencha teto e piso do item (piso ≤ teto).' : 'Confirme o piso do item (piso_confirmado).' });
    // 3. Ponte / robô conectado: só dá para saber depois de conectar (a sessão espera a 1ª leitura).
    linhas.push({ id: 'ponte', estado: 'ao_conectar', texto: i.plataforma === 'comprasnet' ? 'Robô do seu PC na sala: conferido ao conectar (sem leitura, nenhum lance).' : 'Login no portal: conferido ao conectar.' });
    // 4. Conta logada = empresa da sessão.
    if (!empresa) linhas.push({ id: 'conta', estado: 'falta', texto: 'Escolha em nome de quem o robô entra.' });
    else if (empresa === 'pf') linhas.push({ id: 'conta', estado: 'falta', texto: 'Pessoa física: o robô ainda não consegue conferir na tela do portal que o CPF logado é o seu. Use SOMBRA ou lance com confirmação.' });
    else linhas.push({ id: 'conta', estado: 'ao_conectar', texto: 'CNPJ da empresa conferido na tela do portal ao conectar (divergente = sessão encerrada sem lances).' });
    // Etapa 4: leitura da fase aberta PENDENTE_CAPTURA (espelho de worker/leitura-confiavel.js).
    const pend = LEITURA_PENDENTE[i.plataforma || 'comprasnet'];
    if (pend) linhas.push({ id: 'leitura', estado: 'falta', texto: `Leitura da fase ${pend.join(', ')} PENDENTE_CAPTURA neste portal: automático bloqueado até a captura real. Use SOMBRA ou lance com confirmação.` });
    return { armado: !linhas.some((l) => l.estado === 'falta'), linhas };
  }

  function fmt(v) { return Number(v).toFixed(2).replace('.', ','); }

  dominio.prevoo = { avaliar, PROPOSTA_OK, LEITURA_PENDENTE };
})(typeof window !== 'undefined' ? window : globalThis);
