/* Etapa 7: agenda do pregão — marcos T-60 / T-30 (ensaio) / T-15 / T-5 antes da disputa.
   Função pura (sem DOM, sem rede): a tela chama a cada 30 s e mostra o marco atual; cada marco
   é avisado UMA vez por item (a tela guarda os já avisados). Testável com vm. */
(function (raiz) {
  'use strict';
  const LH = (raiz.LH = raiz.LH || {});
  const dominio = (LH.dominio = LH.dominio || {});

  const MIN = 60_000;
  /** Do mais distante ao mais próximo. */
  const MARCOS = [
    { id: 'T-60', min: 60, texto: 'Falta 1 hora para a disputa: confira o checklist (proposta, teto/piso, empresa, regras do edital) e deixe o robô do PC aberto.' },
    { id: 'T-30', min: 30, texto: 'Faltam 30 min: faça o ENSAIO (LicitaHub-Robo.exe ensaio) e conecte o item em SOMBRA para ver a sala sendo lida.' },
    { id: 'T-15', min: 15, texto: 'Faltam 15 min: o robô do PC deve estar na sala lendo o item. Sem leitura = nenhum lance.' },
    { id: 'T-5', min: 5, texto: 'Faltam 5 min: não mude teto/piso nem publique nada agora. PARAR TUDO fica no topo da tela.' },
  ];

  /**
   * @param {string|number|null} disputaEm  ISO ou ms
   * @param {number} agora ms
   * @returns {{ marco: object|null, faltamMin: number|null }} marco ativo (o mais próximo já alcançado) até a hora da disputa
   */
  function marcoAtual(disputaEm, agora = Date.now()) {
    const t = typeof disputaEm === 'number' ? disputaEm : Date.parse(disputaEm || '');
    if (!Number.isFinite(t)) return { marco: null, faltamMin: null };
    const faltam = t - agora;
    if (faltam <= 0 || faltam > 60 * MIN) return { marco: null, faltamMin: Math.ceil(faltam / MIN) };
    const alcancados = MARCOS.filter((m) => faltam <= m.min * MIN);
    return { marco: alcancados[alcancados.length - 1] || null, faltamMin: Math.ceil(faltam / MIN) };
  }

  /** Marcos novos a avisar (ainda não avisados). avisados: Set de `${itemId}|${marcoId}`. */
  function novosAvisos(itens, agora, avisados) {
    const saida = [];
    for (const i of itens || []) {
      const { marco, faltamMin } = marcoAtual(i.disputaEm, agora);
      if (!marco) continue;
      const chave = `${i.id}|${marco.id}`;
      if (avisados.has(chave)) continue;
      avisados.add(chave);
      saida.push({ itemId: i.id, marco: marco.id, faltamMin, texto: `${i.descricao ? `${i.descricao}: ` : ''}${marco.texto}` });
    }
    return saida;
  }

  dominio.agendaPregao = { MARCOS, marcoAtual, novosAvisos };
})(typeof window !== 'undefined' ? window : globalThis);
