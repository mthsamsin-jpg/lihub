/* =============================================================================
   Uso LicitaHub · Domínio: adaptadores (formato atual -> tipos do domínio)
   Não muda o backend: só lê o que repo.js / robo-ao-vivo.js já entregam.
   Depende de: dominio/util.js
   Testes: testes/dominio-base.test.js
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  const u = () => LH.dominio.util;

  /**
   * Empresa da tela (LH.repo.empresaPerfil(): { razao, fantasia, cnpj }) -> IdentidadeEmpresa.
   * TODO(integração): apelidos por pregão ("fornecedor 06") não vêm do backend; o usuário informa.
   */
  function identidadeDeEmpresa(empresa, apelidos = []) {
    const e = empresa || {};
    return {
      cnpj: u().somenteDigitos(e.cnpj),
      razaoSocial: String(e.razao || e.razaoSocial || '').trim(),
      nomeFantasia: String(e.fantasia || e.nomeFantasia || '').trim(),
      apelidosDisputa: [...new Set((apelidos || []).map((a) => String(a).trim()).filter(Boolean))],
    };
  }

  /** Linha de public.chat_mensagens -> EventoDisputa. */
  function eventoDeChat(r) {
    return {
      id: String(r.id),
      licitacaoId: r.licitacao_id != null ? String(r.licitacao_id) : `${r.portal}:${r.compra_ref}`,
      dataHora: r.enviada_em || r.criada_em || new Date(0).toISOString(),
      autor: r.autor || (r.papel === 'sistema' ? 'Sistema' : r.papel === 'pregoeiro' ? 'Pregoeiro' : ''),
      texto: String(r.texto || ''),
      lido: !!r.lida,
      origem: ['publica', 'robo', 'manual'].includes(r.fonte) ? r.fonte : 'publica',
    };
  }

  /** Hash curto e estável (djb2) para dar id às mensagens da sala, que não têm id. */
  function hash(s) {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }

  /**
   * Mensagem da sala do robô (robo-ao-vivo.js: { autor, texto, hora, itemId }) -> EventoDisputa.
   * A sala só guarda "HH:MM:SS"; a data vem de `dia` (padrão: hoje).
   */
  function eventoDaSala(m, licitacaoId, dia = new Date()) {
    const [h = 0, mi = 0, s = 0] = String(m.hora || '').split(':').map(Number);
    const d = new Date(dia);
    d.setHours(h || 0, mi || 0, s || 0, 0);
    return {
      // Com id de origem (evento do banco, modo real) a identidade não depende da hora em que chegou.
      id: m.origemId != null ? `live-${m.origemId}` : `sala-${hash(`${m.itemId || ''}|${m.hora}|${m.autor}|${m.texto}`)}`,
      licitacaoId: String(licitacaoId ?? m.itemId ?? ''),
      dataHora: d.toISOString(),
      autor: String(m.autor || ''),
      texto: String(m.texto || ''),
      lido: false,
      origem: 'sala',
    };
  }

  /**
   * Item do robô (repo.js roboParaTela: { teto, piso, custo, nossoLance, ... }) -> ItemLicitacao.
   * TODO(integração): robo_itens não tem resultado, preço final nem marca.
   */
  function itemDoRobo(i) {
    const c = u().paraCentavos;
    return {
      id: String(i.id),
      licitacaoId: i.licitacaoId != null ? String(i.licitacaoId) : '',
      numero: i.itemNumero != null ? String(i.itemNumero) : '',
      descricao: String(i.descricao || ''),
      quantidade: Number(i.quantidade) || 1,
      marca: i.marca ?? null,
      referenciaCentavos: c(i.teto),
      minimoCentavos: c(i.piso),
      precoFinalCentavos: c(i.precoFinal ?? null),
      custoCentavos: c(i.custo),
      resultado: i.resultado || (i.nossoLance == null ? 'sem_lance' : 'em_disputa'),
    };
  }

  LH.dominio = LH.dominio || {};
  LH.dominio.adaptadores = { identidadeDeEmpresa, eventoDeChat, eventoDaSala, itemDoRobo };
}());
