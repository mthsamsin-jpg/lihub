/* =============================================================================
   Uso LicitaHub · Domínio: proposta -> margem, envio ao Robô e planilha (Fase 2 · Parte 8)
   Itens da tela (propostas.js -> ler()): { numero, descricao, marca, unidade,
   quantidade, unitario, custo?, minimo? } em REAIS (como o formulário). As contas
   são feitas em centavos inteiros.
   Depende de: dominio/util.js, dominio/apuracao.js
   Testes: testes/dominio-proposta.test.js
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  const util = () => LH.dominio.util;
  const ap = () => LH.dominio.apuracao;
  const c = (v) => (v == null || v === '' || !(Number(v) > 0) ? null : util().paraCentavos(Number(v)));

  /** Margem, lucro e riscos do item (preço = unitário da proposta). */
  function itemComCalculos(i) {
    const item = {
      quantidade: Number(i.quantidade) || 1, custoCentavos: c(i.custo), minimoCentavos: c(i.minimo),
      precoFinalCentavos: c(i.unitario),
    };
    const m = ap().margemItem(item);
    const r = ap().riscoPreco(item);
    return { ...item, ...m, riscos: r.motivos, emRisco: r.emRisco };
  }

  /** Texto curto para a linha do formulário: "Margem 12,3%" e/ou o alerta. */
  function resumoLinha(i) {
    const x = itemComCalculos(i);
    const partes = [];
    if (x.margemPct != null) partes.push(`Margem ${util().formatarPercentual(x.margemPct)}`);
    if (x.emRisco) partes.push(ap().textoRisco(x.riscos));
    return { texto: partes.join(' · '), emRisco: x.emRisco };
  }

  const chaveDescricao = (t) => util().normalizarTexto(t).slice(0, 300);

  /**
   * O que o "Enviar para o Robô" vai fazer, sem gravar nada.
   * Casamento: mesma licitação + mesmo número de item; sem licitação, mesma descrição.
   * Preço de partida (teto) = unitário; piso = mínimo (sem mínimo: modo seguro, piso = teto);
   * custo = custo. Item com robô ativo não é alterado (ajuste por "Piso e teto").
   * @returns {{ criar: object[], atualizar: { id: string, dados: object }[], erros: { numero, motivo }[] }}
   */
  /** "15/12/2026" ou "2026-12-15" + "10:00" -> ISO com o fuso de Brasília (ou null). */
  function disputaIso(data, hora) {
    const d = String(data || '').trim();
    const m = d.match(/^(\d{2})\/(\d{2})\/(\d{4})/) || d.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    const [a, me, di] = d.includes('/') ? [m[3], m[2], m[1]] : [m[1], m[2], m[3]];
    const h = String(hora || '').match(/(\d{1,2}):(\d{2})/);
    return `${a}-${me}-${di}T${h ? `${h[1].padStart(2, '0')}:${h[2]}` : '00:00'}:00-03:00`;
  }

  /**
   * Piso sugerido = custo × (1 + margem mínima %), nunca acima do teto. Sem custo: sem sugestão.
   * Devolve { piso, conta } em centavos (conta = texto do cálculo para mostrar à pessoa).
   */
  function pisoSugerido(custoCent, tetoCent, margemPct) {
    if (custoCent == null || margemPct == null || !Number.isFinite(Number(margemPct))) return null;
    const bruto = Math.ceil(Math.round(custoCent * (100 + Number(margemPct)) * 1000) / 100_000); // sem erro de ponto flutuante
    const piso = Math.min(bruto, tetoCent);
    return { piso, conta: `custo ${util().deCentavos(custoCent).toFixed(2).replace('.', ',')} + ${String(margemPct).replace('.', ',')}% = ${(bruto / 100).toFixed(2).replace('.', ',')}${bruto > tetoCent ? ' (acima do valor da proposta: fica no teto)' : ''}` };
  }

  function planoEnvioRobo(proposta, robos = [], { plataforma = 'comprasnet', margemPct = null } = {}) {
    const cab = proposta.licitacao || {};
    const comuns = {
      pregaoRef: String(cab.numero || '').trim() || null,
      linkProcesso: String(proposta.extras?.linkProcesso || '').trim() || null,
      disputaEm: disputaIso(cab.abertura, cab.hora),
      empresaId: proposta.empresaId || proposta.extras?.empresa?.id || null,
    };
    // Porte da empresa proponente -> "Nós" do robô (LC 123). Sem porte no cadastro, não mexe.
    const porteEmpresa = ({ MEI: 'me', ME: 'me', EPP: 'epp', DEMAIS: 'demais' })[String(proposta.extras?.empresa?.porte || proposta.empresa?.porte || '').toUpperCase()];
    if (porteEmpresa) comuns.nossoPorte = porteEmpresa;
    const lic = proposta.licitacaoId != null && proposta.licitacaoId !== '' ? Number(proposta.licitacaoId) : null;
    const plano = { criar: [], atualizar: [], erros: [] };
    for (const i of proposta.itens || []) {
      const descricao = String(i.descricao || '').trim();
      if (!descricao) continue;
      const numero = String(i.numero ?? '').trim();
      const teto = c(i.unitario);
      const custo = c(i.custo);
      const sugestao = c(i.minimo) == null ? pisoSugerido(custo, teto, margemPct) : null;
      const piso = c(i.minimo) ?? sugestao?.piso ?? teto;
      const erro = !teto ? 'sem valor unitário'
        : piso > teto ? 'o mínimo é maior que o valor unitário'
          : custo != null && piso < custo ? 'o mínimo (ou o unitário) está abaixo do custo'
            : null;
      if (erro) { plano.erros.push({ numero, motivo: erro }); continue; }
      const itemNumero = /^\d+$/.test(numero) && Number(numero) > 0 ? Number(numero) : null;
      const dados = {
        descricao: descricao.slice(0, 300), itemNumero, licitacaoId: lic,
        teto: util().deCentavos(teto), piso: util().deCentavos(piso), custo: custo == null ? null : util().deCentavos(custo),
        quantidade: Math.min(100_000_000, Math.max(1, Math.round(Number(i.quantidade) || 1))),
        modoSeguro: c(i.minimo) == null && !sugestao,
        ...comuns, loteRef: String(i.lote || '').trim() || (itemNumero != null ? String(itemNumero) : null),
        pisoConta: c(i.minimo) != null ? 'o seu mínimo do item' : sugestao ? sugestao.conta : 'sem custo nem mínimo: piso = valor da proposta (não desce)',
        pisoConfirmado: false,
      };
      const existente = robos.find((r) => (lic != null
        ? Number(r.licitacaoId) === lic && itemNumero != null && Number(r.itemNumero) === itemNumero
        : r.licitacaoId == null && chaveDescricao(r.descricao) === chaveDescricao(descricao)));
      if (!existente) { plano.criar.push({ ...dados, plataforma }); continue; }
      if (['running', 'paused'].includes(existente.status)) { plano.erros.push({ numero, motivo: 'o robô deste item está em disputa: ajuste por "Piso e teto"' }); continue; }
      plano.atualizar.push({ id: existente.id, dados });
    }
    return plano;
  }

  /** Planilha da proposta (CSV para o Excel em português), com custo, mínimo e margem. */
  function exportarPropostaCsv(proposta) {
    const dec = (v) => (v == null ? '' : (v / 100).toFixed(2).replace('.', ','));
    const num = (v) => (v == null || v === '' ? '' : String(v).replace('.', ','));
    const cab = ['Item', 'Descrição', 'Marca', 'Unidade', 'Quantidade', 'Valor unitário (R$)', 'Valor total (R$)', 'Custo (R$)', 'Mínimo (R$)', 'Margem (%)'];
    const linhas = (proposta.itens || []).filter((i) => String(i.descricao || '').trim()).map((i) => {
      const x = itemComCalculos(i);
      const total = x.precoFinalCentavos == null ? null : Math.round(x.precoFinalCentavos * x.quantidade);
      return [i.numero, i.descricao, i.marca || '', i.unidade || 'UN', num(i.quantidade), dec(x.precoFinalCentavos), dec(total),
        dec(x.custoCentavos), dec(x.minimoCentavos), x.margemPct == null ? '' : x.margemPct.toFixed(1).replace('.', ',')];
    });
    return ap().montarCsv(cab, linhas);
  }

  LH.dominio = LH.dominio || {};
  LH.dominio.proposta = { itemComCalculos, resumoLinha, planoEnvioRobo, exportarPropostaCsv, pisoSugerido, disputaIso };
}());
