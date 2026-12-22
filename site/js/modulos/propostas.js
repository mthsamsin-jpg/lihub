/* =============================================================================
   Uso LicitaHub · Propostas e declarações
   Gerador de proposta (Criar proposta / Minhas propostas; no modo real, tabela
   propostas) e Gerador de declarações (modelos da Lei nº 14.133/2021).
   ============================================================================= */
window.LH = window.LH || {};
LH.vistas = LH.vistas || {};

(function () {
  const { esc, icone, fmt } = LH;
  const regras = LH.propostasRegras;
  const { declaracoesPadrao, declaracoesDe, totalLinha, totalProposta } = regras;
  // Preço unitário pode ter mais de 2 casas (até 6): mostra o que foi digitado.
  const fmtUnitario = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 6 });
  const fmtQtd = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 6 });
  const quebravel = (v) => v.replace(/\u00a0/g, ' '); // permite quebrar só depois do "R$"
  const NUMERO_PENDENTE = 'Número gerado ao salvar ou baixar';
  const STATUS = ['Rascunho', 'Enviada', 'Em análise', 'Aceita', 'Recusada'];
  const AVISO_RESPONSABILIDADE = `<p class="nota nota--alerta nao-imprimir">${icone('alerta')} Revise a proposta e o edital antes de enviar. O Uso LicitaHub ajuda a montar o documento, mas a responsabilidade final pela proposta é sua.</p>`;

  const empresa = () => LH.repo.empresaPerfil();
  // Plataforma da disputa: a logo do portal sai no topo da proposta (site/img/portais).
  const PORTAIS = [
    ['comprasnet', 'Compras.gov.br (Comprasnet)'], ['bll', 'BLL Compras'], ['pcp', 'Portal de Compras Públicas'], ['licitacoes-e', 'Licitações-e (Banco do Brasil)'],
    ['bnc', 'BNC'], ['bbmnet', 'BBMNET'], ['licitar', 'Licitar Digital'], ['licitamais', 'Licita Mais Brasil'], ['comprasbr', 'ComprasBR'],
    ['petronect', 'Petronect'], ['licitanet', 'Licitanet'],
  ];
  // 18/12/2026: logotipos dos portais são marcas de terceiros sem licença de uso: a proposta mostra só o NOME do portal.
  const COM_LOGO = new Set();
  const nomePortal = (k) => PORTAIS.find(([c]) => c === k)?.[1] || '';
  const logosPortal = new Map(); // chave -> data URL (o Word precisa da imagem embutida)
  /** Logo do portal como data URL (null se não houver). */
  async function logoPortal(k) {
    if (!COM_LOGO.has(k)) return null;
    if (!logosPortal.has(k)) {
      logosPortal.set(k, fetch(`img/portais/${k}.png`).then((r) => (r.ok ? r.blob() : null)).then((b) => (b ? new Promise((ok) => {
        const leitor = new FileReader(); leitor.onload = () => ok(leitor.result); leitor.onerror = () => ok(null); leitor.readAsDataURL(b);
      }) : null)).catch(() => null));
    }
    return logosPortal.get(k);
  }
  /** Portal salvo na proposta, ou o da licitação (nome do PNCP). */
  const portalDe = (p) => p.extras?.plataforma ?? '';
  const numeroCurto = (n) => String(n ?? '').split(' ').pop();
  /** Licitação da proposta: o resumo salvo junto, ou a que está em memória. */
  const licitacaoDe = (p) => p.licitacao || LH.licitacaoEmCache(p.licitacaoId) || null;

  // --- Criar proposta ------------------------------------------------------------
  // Cabeçalho da licitação (preenchido sozinho e editável), empresa proponente,
  // itens com Item / Qtd / Unid. / Descrição / Marca / Valor unitário, totais em
  // tempo real e exportação em PDF (impressão) ou Word (.doc).
  const UNIDADES = ['UN', 'SV', 'CX', 'PCT', 'KG', 'G', 'L', 'ML', 'M', 'M²', 'M³', 'RL', 'FD', 'GL', 'PÇ', 'PAR', 'JG', 'KIT', 'RESMA', 'DZ', 'HORA', 'DIÁRIA', 'MÊS', 'ANO'];
  const CAMPOS_LIC = ['orgao', 'uf', 'municipio', 'modalidade', 'numero', 'processo', 'objeto', 'publicacao', 'abertura', 'hora', 'limite', 'horaLimite', 'idPncp'];

  /** Licitação da tela -> cabeçalho da proposta. */
  const cabecalhoDe = (l) => (l ? {
    orgao: l.orgao || '', uf: l.uf && l.uf !== '—' ? l.uf : '', municipio: l.municipio || '', modalidade: l.modalidade || '',
    numero: l.edital || numeroCurto(l.numero) || '', processo: l.processo || '', objeto: l.objeto || '',
    publicacao: l.publicada || '', abertura: l.brasilia?.data || l.abertura || '', hora: l.brasilia?.hora || l.hora || '',
    // O PNCP informa o fim do recebimento das propostas, que costuma ser a abertura da sessão.
    limite: l.brasilia?.data || l.abertura || '', horaLimite: l.brasilia?.hora || l.hora || '', idPncp: l.numeroControle || l.numero || '',
  } : null);

  /** Empresa da proposta: a cópia salva nela ou a escolhida no cadastro (nunca outra). */
  const empresaDe = (p) => regras.empresaDe(p, LH.repo.empresas?.() || []);

  function linhaItem(item = {}, i = 0) {
    const unit = item.unitario ? numeroTexto(item.unitario) : '';
    return `
      <tr>
        <td class="col-item"><input name="item" inputmode="numeric" value="${esc(item.numero ?? i + 1)}" aria-label="Número do item">
          <input name="lote" inputmode="numeric" value="${esc(item.lote || '')}" placeholder="lote" title="Nº do lote no portal (BLL). Em branco = o nº do item." aria-label="Nº do lote na BLL"></td>
        <td class="col-qtd"><input name="quantidade" inputmode="decimal" value="${esc(numeroTexto(item.quantidade ?? 1))}" aria-label="Quantidade"></td>
        <td class="col-un"><input name="unidade" list="unidades-proposta" value="${esc(item.unidade || 'UN')}" aria-label="Unidade"></td>
        <td class="col-desc"><textarea name="descricao" rows="2" placeholder="Descrição / especificação conforme o edital" required aria-label="Descrição">${esc(item.descricao || '')}</textarea>
          <button type="button" class="link-botao item-preco" data-preco title="Preços homologados de itens parecidos no PNCP">${icone('moeda')} Preço de referência</button></td>
        <td class="col-marca"><input name="marca" value="${esc(item.marca || '')}" placeholder="Marca" aria-label="Marca">
          <input name="modelo" value="${esc(item.modelo || '')}" placeholder="Modelo" aria-label="Modelo" title="Compras.gov.br: no máximo 50 caracteres"></td>
        <td class="col-valor"><input name="unitario" inputmode="decimal" value="${esc(unit)}" placeholder="0,00" aria-label="Valor unitário"></td>
        <td class="col-interno" title="Só para você: não sai na proposta entregue">
          <input name="custo" inputmode="decimal" value="${esc(item.custo ? numeroTexto(item.custo) : '')}" placeholder="custo" aria-label="Seu custo unitário (não sai na proposta)">
          <input name="minimo" inputmode="decimal" value="${esc(item.minimo ? numeroTexto(item.minimo) : '')}" placeholder="mínimo" aria-label="Seu preço mínimo (não sai na proposta)">
          <small class="linha-margem" data-margem aria-live="polite"></small></td>
        <td class="numero col-total" data-total>—</td>
        <td><button class="btn-icone btn-icone--pequeno" type="button" data-remover aria-label="Remover item">${icone('lixeira')}</button></td>
      </tr>`;
  }

  const textoDeclaracao = (texto, p) => String(texto || '')
    .replaceAll('{validade}', String(p.validade || 60))
    .replaceAll('{pagamento}', p.pagamento ? ` (${p.pagamento})` : '');

  /** Dados bancários da proposta: os do cadastro ou os informados só nesta proposta. */
  const { bancoDe, CAMPOS_BANCO, itemDoEdital, numeroTexto } = regras;
  /** Fechamento: cidade, data e responsável (a proposta pode ajustar o que vem do cadastro). */
  const fechamentoDe = (p, e) => {
    const f = p.extras?.fechamento || {};
    const ou = (a, b) => (String(a ?? '').trim() ? String(a).trim() : (b || ''));
    const padrao = regras.fechamentoPadrao(e);
    return { ...Object.fromEntries(Object.keys(padrao).map((k) => [k, ou(f[k], padrao[k])])), data: ou(f.data, LH.datas.hoje()) };
  };
  const dataHora = (d, h) => {
    const hora = h ? `às ${h} (horário de Brasília)` : '';
    return d ? `${fmt.data(d)}${hora ? ` ${hora}` : ''}` : hora;
  };

  /** O que falta ou está incoerente na proposta. */
  function pendenciasDe(p) {
    const e = empresaDe(p);
    return regras.pendencias(p, { empresa: e, banco: bancoDe(p, e), fim: fechamentoDe(p, e) });
  }
  /** Texto com as quebras de linha digitadas. */
  const linhas = (t) => esc(t).replace(/\r?\n/g, '<br>');
  // Lacuna no documento: linha para preencher à mão (nunca "[Cidade]" nem "não informado").
  const LACUNA = '____________________';

  /** Avisa o que falta. Resolve true para seguir ("mesmo assim") e false para corrigir. */
  function conferirPendencias(p, rotuloSeguir) {
    const faltam = pendenciasDe(p);
    if (!faltam.length) return Promise.resolve(true);
    return new Promise((resolver) => {
      LH.modal({
        titulo: 'Confira a proposta',
        html: `<p>Confira estes pontos. O que estiver vazio sai em branco, para preencher à mão:</p>
          <ul class="pendencias-proposta">${faltam.map((f) => `<li>${esc(f.campo)} <span class="fraco">(${{ empresa: 'cadastro da empresa', itens: 'itens', proposta: 'nesta proposta' }[f.onde]})</span></li>`).join('')}</ul>
          ${faltam.some((f) => f.onde === 'empresa') ? `<p>${icone('info')} Complete o cadastro em <a href="#/empresa" data-ir-empresa>Minha empresa</a>.</p>` : ''}`,
        acoes: [
          { rotulo: 'Corrigir', classe: 'btn--fantasma', acao: (f) => { f(); resolver(false); } },
          { rotulo: rotuloSeguir, classe: 'btn--primario', acao: (f) => { f(); resolver(true); } },
        ],
      });
      document.querySelector('[data-ir-empresa]')?.addEventListener('click', () => {
        document.querySelectorAll('.modal-fundo').forEach((m) => m.remove());
        resolver(false);
      });
    });
  }

  /** 5c: monta um HTML completo (CSS e imagens embutidos) e pede o PDF ao servidor. */
  async function htmlCompletoDaPrevia(previa, titulo) {
    const css = (await Promise.all([...document.querySelectorAll('link[rel=stylesheet]')]
      .filter((l) => new URL(l.href, location.href).origin === location.origin)
      .map((l) => fetch(l.href).then((r) => (r.ok ? r.text() : '')).catch(() => '')))).join('\n');
    const copia = previa.cloneNode(true);
    copia.querySelectorAll('.nao-imprimir').forEach((x) => x.remove());
    await Promise.all([...copia.querySelectorAll('img')].map(async (img) => {
      if (/^data:/.test(img.src)) return;
      try { const b = await (await fetch(img.src)).blob(); img.src = await new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(b); }); } catch { img.remove(); }
    }));
    return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>${css}</style></head><body class="imprimindo">${copia.innerHTML}</body></html>`;
  }
  async function baixarPdfDireto(proposta, previa) {
    if (!previa || !LH.nuvem?.token) return false;
    try {
      const nome = `Proposta ${proposta.numero || ''}`.trim();
      const r = await fetch('/api/propostas/pdf', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${await LH.nuvem.token()}` }, body: JSON.stringify({ html: await htmlCompletoDaPrevia(previa, nome), nome }) });
      if (!r.ok) return false;
      const url = URL.createObjectURL(await r.blob());
      const a = Object.assign(document.createElement('a'), { href: url, download: `${nome}.pdf` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      LH.aviso(`PDF ${nome} baixado.`, 'sucesso');
      return true;
    } catch { return false; }
  }

  // Exposto para gerar o PDF direto (5c) e o exemplo com dados fictícios.
  setTimeout(() => { LH.propostasDoc = { folhaProposta: (p, o) => folhaProposta(p, o), estiloPagina: (p) => estiloPagina(p) }; });
  function folhaProposta(p, { documento = false } = {}) {
    const e = empresaDe(p);
    const l = p.licitacao || {};
    const total = totalProposta(p.itens);
    const local = [l.municipio, l.uf].filter(Boolean).join('/');
    const ref = [l.modalidade, l.numero && `nº ${l.numero}`].filter(Boolean).join(' ');
    const temMarca = p.itens.some((it) => it.marca || it.modelo);
    const banco = bancoDe(p, e);
    const fim = fechamentoDe(p, e);
    const prop = regras.proponenteDoc(p, e, fim);
    const decl = declaracoesDe(p).filter((d) => d.ativo && String(d.texto || '').trim());
    const cnpj = e.cnpj ? LH.cnpj.mascara(e.cnpj) : '';
    const sessao = dataHora(l.abertura, l.hora);
    const limite = dataHora(l.limite, l.horaLimite);
    const linhaInfo = (rotulo, valor) => (valor ? `<tr><th scope="row" width="28%">${rotulo}</th><td>${linhas(valor)}</td></tr>` : '');
    const faltam = documento ? [] : pendenciasDe(p);
    // Logo: tamanho em pt (o Word ignora max-width/max-height); o mesmo na tela e no PDF.
    const logo = p.logoSrc ? `<img class="folha__logo" decoding="sync" src="${esc(p.logoSrc)}" alt="${esc(nomePortal(portalDe(p)))}"${p.logoPt ? ` width="${Math.round(p.logoPt.w * 4 / 3)}" height="${Math.round(p.logoPt.h * 4 / 3)}" style="width:${p.logoPt.w}pt;height:${p.logoPt.h}pt"` : ''}>` : '';
    return `
      ${faltam.length ? `<p class="nota nota--alerta nao-imprimir aviso-lacunas">${icone('alerta')} Confira: ${esc(faltam.map((f) => f.campo).join('; '))}. O que estiver vazio sai em branco.${faltam.some((f) => f.onde === 'empresa') ? ' <a href="#/empresa">Completar o cadastro</a>.' : ''}</p>` : ''}
      <div class="folha folha--proposta">
        <table class="folha__topo" role="presentation"><tr>
          ${logo ? `<td class="folha__topo-logo"${p.logoPt ? ` width="${Math.round((p.logoPt.w + 14) * 4 / 3)}"` : ''}>${logo}</td>` : ''}
          <td class="folha__empresa">
            ${prop.pf ? `<div><strong>${esc(prop.titulo || LACUNA)}</strong></div>${prop.documento ? `<div>${esc(prop.documento)}</div>` : ''}<div>Pessoa física</div>` : `<div><strong>${esc(e.razao || LACUNA)}</strong></div>
            ${[cnpj && `CNPJ ${cnpj}`,
              [e.endereco, e.cidade && `${e.cidade}/${e.uf}`, e.cep && `CEP ${e.cep}`].filter(Boolean).join(' · '),
              [e.email, e.telefone].filter(Boolean).join(' · ')].filter(Boolean).map((t) => `<div>${esc(t)}</div>`).join('')}`}
          </td>
        </tr></table>
        <h2>PROPOSTA COMERCIAL</h2>
        <p class="folha__centro" align="center">${esc(p.numero || NUMERO_PENDENTE)}</p>
        <h3>Ao(À) ${esc(l.orgao || LACUNA)}${local ? ` · ${esc(local)}` : ''}</h3>
        <table class="folha__info">
          ${linhaInfo('Referência', l.numero ? ref : [l.modalidade, `nº ${LACUNA}`].filter(Boolean).join(' '))}
          ${linhaInfo('Processo', l.processo)}
          ${linhaInfo('Sessão pública (abertura)', sessao)}
          ${linhaInfo('Envio das propostas até', limite)}
          ${linhaInfo('Objeto', l.objeto || LACUNA)}
        </table>
        <h3>Proponente</h3>
        <table class="folha__info">
          ${prop.pf ? prop.linhas.map(([r, v]) => linhaInfo(r, v || (r === 'Nome' || r === 'CPF' ? LACUNA : ''))).join('') : `
          ${linhaInfo('Razão social', e.razao || LACUNA)}
          ${linhaInfo('CNPJ', cnpj || LACUNA)}
          ${linhaInfo('Inscrições', [e.ie && `IE ${e.ie}`, e.im && `IM ${e.im}`].filter(Boolean).join(' · '))}
          ${linhaInfo('Endereço', [e.endereco, e.cidade && `${e.cidade}/${e.uf}`, e.cep && `CEP ${e.cep}`].filter(Boolean).join(' · ') || LACUNA)}
          ${linhaInfo('Contato', [e.email, e.telefone].filter(Boolean).join(' · '))}`}
        </table>
        <h3>Itens</h3>
        <table class="folha__itens${temMarca ? '' : ' folha__itens--sem-marca'}">
          <colgroup><col class="c-item"><col class="c-desc">${temMarca ? '<col class="c-marca">' : ''}<col class="c-un"><col class="c-qtd"><col class="c-valor"><col class="c-valor"></colgroup>
          <thead><tr><th width="7%">Item</th><th>Descrição / especificação</th>${temMarca ? '<th width="13%">Marca / modelo</th>' : ''}<th width="8%">Un.</th><th class="numero" width="9%">Qtd.</th><th class="numero" width="16%">Valor unitário</th><th class="numero" width="17%">Valor global</th></tr></thead>
          <tbody>${p.itens.map((it, i) => `<tr${String(it.descricao).length > 700 ? ' class="longa" style="page-break-inside:auto"' : ''}><td>${esc(it.numero ?? i + 1)}</td><td class="quebra">${linhas(it.descricao || LACUNA)}</td>${temMarca ? `<td class="quebra">${esc([it.marca, it.modelo].filter(Boolean).join(' · '))}</td>` : ''}<td>${esc(it.unidade)}</td>
            <td class="numero">${fmtQtd.format(it.quantidade)}</td><td class="numero">${quebravel(fmtUnitario.format(it.unitario))}</td><td class="numero">${quebravel(fmt.moeda(totalLinha(it)))}</td></tr>`).join('')}</tbody>
          <tfoot><tr><th colspan="${temMarca ? 6 : 5}" class="numero">Valor global da proposta</th><th class="numero">${fmt.moeda(total)}</th></tr></tfoot>
        </table>
        <p class="folha__extenso"><strong>Valor global:</strong> ${fmt.moeda(total)} (${esc(LH.porExtenso(total))}).</p>
        <h3>Condições</h3>
        <p>Validade da proposta: ${esc(p.validade)} dias a contar da data de abertura da sessão pública.</p>
        <p>Prazo de entrega/execução: ${esc(p.prazo || 'conforme o edital')}.</p>
        <p>Condições de pagamento: ${esc(p.pagamento || 'conforme o edital')}.</p>
        ${p.observacoes ? `<p>${linhas(p.observacoes)}</p>` : ''}
        ${decl.length ? `<h3>Declarações</h3>
        <ol class="folha__declaracoes">${decl.map((d) => `<li><strong>${esc(d.titulo)}.</strong> ${linhas(textoDeclaracao(d.texto, p))}</li>`).join('')}</ol>` : ''}
        <div class="folha__fecho">
        <h3>Dados bancários</h3>
        <table class="folha__info">${linhaInfo('Banco', banco.banco || LACUNA)}${linhaInfo('Agência', banco.agencia || LACUNA)}${linhaInfo(esc(banco.tipoConta), banco.conta || LACUNA)}${linhaInfo('Pix', regras.pixTexto(banco))}${linhaInfo('Titular', (prop.pf ? [prop.titulo, prop.documento] : [e.razao, cnpj && `CNPJ ${cnpj}`]).filter(Boolean).join(' · ') || LACUNA)}</table>
        <p class="folha__local">${esc(fim.cidade || LACUNA)}, ${esc(fmt.dataLonga(fim.data))}.</p>
        <div class="folha__assinatura">${documento ? `<div>${LACUNA}${LACUNA}</div>` : "<span></span>"}
          <div><strong>${esc(fim.representante || LACUNA)}</strong></div>
          <div>${esc([fim.cargo, fim.rg && `RG ${fim.rg}`, `CPF ${(prop.pf ? prop.linhas[1][1] : fim.cpf) || LACUNA}`].filter(Boolean).join(' · '))}</div>
          <div>${esc(e.razao || '')}${cnpj ? ` · CNPJ ${esc(cnpj)}` : ''}</div>
        </div>
        <div class="folha__rodape">
          ${[[e.razao, cnpj && `CNPJ ${cnpj}`], [e.endereco, e.cidade && `${e.cidade}/${e.uf}`, e.telefone, e.email]]
            .map((l) => l.filter(Boolean).join(' · ')).filter(Boolean).map((t) => `<div>${esc(t)}</div>`).join('')}
          <div class="folha__rodape-sistema">Proposta ${esc(p.numero || '(sem número)')} · gerada no Uso LicitaHub em ${esc(fmt.data(p.criada || LH.datas.hoje()))}. Confira com o edital antes de enviar.</div>
        </div>
        </div>
      </div>`;
  }

  /** Rodapé de cada página (PDF e Word). */
  const rodapePagina = (p) => [empresaDe(p).razao, p.numero && `Proposta ${p.numero}`].filter(Boolean).join(' · ');
  /** PDF: rodapé e número em todas as páginas (só existe enquanto a prévia está na tela). */
  const estiloPagina = (p) => {
    const texto = rodapePagina(p).replace(/[\\"<>]/g, ' ').replace(/\s+/g, ' ');
    const letra = 'font: 8pt Arial, sans-serif; color: #5a6b80;';
    return `<style>@page { margin: 14mm 12mm 18mm; @bottom-left { content: "${texto}"; ${letra} } @bottom-right { content: "Página " counter(page) " de " counter(pages); ${letra} white-space: nowrap; } }</style>`;
  };

  /** Tamanho do logo em pt (até 180 × 60 pt, sem ampliar). Null sem logo. */
  async function medirLogo(src) {
    if (!src) return null;
    const img = new Image();
    img.src = src;
    try { await img.decode(); } catch { return null; }
    if (!img.naturalWidth || !img.naturalHeight) return null;
    const escala = Math.min(0.75, 180 / img.naturalWidth, 60 / img.naturalHeight);
    return { w: Math.round(img.naturalWidth * escala), h: Math.round(img.naturalHeight * escala) };
  }

  /** Proposta em Word (.doc): HTML que o Word abre e edita. */
  async function baixarWord(p) {
    const logoPt = await medirLogo(p.logoSrc);
    // Word: só entende uma classe por elemento; seção e rodapé usam as marcas mso-*.
    const estilos = `@page S1{size:595.3pt 841.9pt;margin:42pt 42pt 54pt 42pt;mso-footer-margin:24pt;mso-footer:f1;mso-paper-source:0}div.S1{page:S1}
      body{font-family:Arial,sans-serif;font-size:10.5pt;color:#000}p,div{margin:0 0 4pt}h2,h3{font-family:Arial,sans-serif;font-style:normal;color:#000;page-break-after:avoid}h2{text-align:center;font-size:15pt;margin:0}h3{font-size:12pt;margin:12pt 0 4pt}
      table{border-collapse:collapse;width:100%}th,td{border:1px solid #444;padding:3pt 4pt;font-size:9.5pt;vertical-align:top}th{background:#e8e8e8}tr{page-break-inside:avoid}
      .numero{text-align:right}.folha__assinatura{margin-top:36pt;text-align:center;page-break-inside:avoid}.folha__assinatura div{margin:0}
      table.folha__topo{margin-bottom:10pt}table.folha__topo td{border:none;border-bottom:1.5pt solid #1b2533;vertical-align:middle;padding:0 8pt 6pt 0}.folha__empresa div{font-size:9pt;margin:0}
      .folha__info th{text-align:left}p.vao{font-size:4pt;margin:0}table.folha__itens{table-layout:fixed}.folha__itens th,.folha__itens td{font-size:8pt}.folha__declaracoes li{margin-bottom:4pt;text-align:justify}.folha__local{margin-top:18pt}
      .folha__rodape{margin-top:20pt;border-top:1px solid #444;padding-top:4pt;text-align:center;font-size:8pt;color:#444}.folha__rodape div{margin:0}
      p.MsoFooter{text-align:center;font-size:8pt;color:#444;margin:0}table.so-rodape{margin:0 0 0 900pt;width:1pt;height:1pt;overflow:hidden}`;
    const campo = (nome) => `<!--[if supportFields]><span style='mso-element:field-begin'></span> ${nome} <span style='mso-element:field-end'></span><![endif]-->`;
    const rodape = `<table class="so-rodape" border="0" cellspacing="0" cellpadding="0"><tr><td style="border:none"><div style="mso-element:footer" id="f1"><p class="MsoFooter">${esc(rodapePagina(p))} · Página&nbsp;${campo('PAGE')}&nbsp;de&nbsp;${campo('NUMPAGES')}</p></div></td></tr></table>`;
    // O Word só mantém o fechamento na mesma página com "manter com o próximo" em cada parágrafo.
    const junto = 'page-break-after:avoid';
    const manterJunto = (t) => t
      .replace(/<(t[hd])([^>]*)>([\s\S]*?)<\/\1>/g, (_, x, attr, miolo) => `<${x}${attr}><p style="margin:0;${junto}">${miolo}</p></${x}>`)
      .replace(/<(p|div|h3)((?: class="(?!folha__rodape-sistema)[^"]*")?)>/g, `<$1$2 style="${junto}">`);
    // Itens com largura fixa em pt: palavra sem espaço quebra dentro da coluna em vez de alargá-la.
    const larguras = p.itens.some((it) => it.marca) ? [30, 164, 66, 34, 45, 80, 100] : [30, 230, 34, 45, 80, 100];
    const fixarItens = (t) => t.replace(/<colgroup>[\s\S]*?<\/colgroup>/, '')
      .replace(/(<table class="[^"]*")>/, `$1 width="692" style="width:519pt;table-layout:fixed;mso-table-layout-alt:fixed">`)
      .replace(/<tr[^>]*>[\s\S]*?<\/tr>/g, (tr) => {
        if (tr.includes('colspan')) return tr;
        let n = 0;
        return tr.replace(/<(t[hd])\b([^>]*)>/g, (_, x, attr) => {
          const l = larguras[n++];
          return `<${x}${attr.replace(/ width="[^"]*"/, '')} width="${Math.round(l * 4 / 3)}" style="width:${l}pt">`;
        });
      });
    const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(p.numero)}</title><!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]--><style>${estilos}</style></head><body><div class="S1">${folhaProposta({ ...p, logoPt }, { documento: true }).replace(/<table class="folha__itens[\s\S]*?<\/table>/, fixarItens).replaceAll('</table>', '</table><p class="vao">&nbsp;</p>').replace('<div class="folha__rodape">', '<p class="vao">&nbsp;</p><p class="vao">&nbsp;</p>$&').replace(/<div class="folha__fecho">[\s\S]*/, manterJunto)}${rodape}</div></body></html>`;
    const url = URL.createObjectURL(new Blob(['﻿', html], { type: 'application/msword' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `Proposta-${String(p.numero).replace(/[^\w-]+/g, '_')}.doc` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  /** Janela para escolher quais itens do edital entram na proposta. */
  function escolherItensDoEdital(itens, aoConfirmar) {
    const grupos = LH.termosBusca || [];
    LH.modal({
      titulo: 'Importar itens do edital',
      html: `<p class="fraco">${fmt.numero(itens.length)} item(ns) publicados no PNCP. Marque os que você vai cotar.</p>
        <label class="itens-termo__so" style="margin:6px 0"><input type="checkbox" data-todos checked> Marcar todos</label>
        <ul class="importar-itens">${itens.map((it, k) => `<li><label>
          <input type="checkbox" data-k="${k}" ${regras.itemEncerrado(it) ? '' : 'checked'}>
          <span><b>Item ${esc(it.numero ?? k + 1)}</b> · ${LH.termos.destacar(it.descricao, grupos)}<br>
          <small class="fraco">${it.quantidade == null ? '—' : fmt.numero(it.quantidade)} ${esc(it.unidade || '')}${it.valorUnitario ? ` · estimado ${fmt.moeda(it.valorUnitario)}/un.` : ''}${regras.itemEncerrado(it) ? ` · <b>${esc(it.situacao)}</b>` : ''}</small></span></label></li>`).join('')}</ul>`,
      acoes: [
        { rotulo: 'Cancelar', classe: 'btn--fantasma' },
        {
          rotulo: 'Adicionar à proposta', classe: 'btn--primario',
          acao: (fechar, fundo) => {
            const marcados = [...fundo.querySelectorAll('[data-k]:checked')].map((c) => itens[Number(c.dataset.k)]);
            if (!marcados.length) return LH.aviso('Marque pelo menos um item.', 'alerta');
            fechar();
            aoConfirmar(marcados);
          },
        },
      ],
    });
    const fundo = [...document.querySelectorAll('.modal-fundo')].at(-1);
    fundo.querySelector('[data-todos]').addEventListener('change', (e) => {
      fundo.querySelectorAll('[data-k]').forEach((c) => { c.checked = e.target.checked; });
    });
  }

  LH.vistas['proposta/criar'] = {
    titulo: 'Gerador de proposta',
    trilha: 'Gerador de proposta',
    render: (p) => `
      ${LH.cabecalho({
        titulo: p.id ? 'Proposta' : 'Gerador de proposta',
        texto: 'Escolha a licitação (ou preencha à mão), a empresa e os itens. Totais e valor por extenso são calculados sozinhos; exporte em PDF ou Word.',
        acoes: `<a class="btn" href="#/proposta/minhas">${icone('arquivo')} Minhas propostas</a>`,
      })}
      <form class="grade" id="form-proposta" autocomplete="off">
        <datalist id="unidades-proposta">${UNIDADES.map((u) => `<option value="${u}"></option>`).join('')}</datalist>
        <section class="card spot form">
          <div class="card__titulo"><h2>${icone('predio')} <span class="passo-num">1</span> Empresa e condições</h2><span class="selo" id="numero-proposta">…</span></div>
          <label class="campo"><span class="campo__rotulo">Empresa proponente</span><select name="empresaId"></select></label>
          <p class="fraco empresa-proposta__resumo" id="empresa-resumo"></p>
          <div class="form__linha">
            <label class="campo"><span class="campo__rotulo">Validade da proposta (dias)</span><input name="validade" inputmode="numeric" value="60"></label>
            <label class="campo"><span class="campo__rotulo">Prazo de entrega/execução</span><input name="prazo" maxlength="200" placeholder="ex.: 15 dias após o pedido"></label>
            <label class="campo"><span class="campo__rotulo">Condições de pagamento</span><input name="pagamento" maxlength="200" placeholder="ex.: 30 dias após o aceite"></label>
          </div>
        </section>

        <section class="card spot form">
          <div class="card__titulo"><h2>${icone('arquivo')} <span class="passo-num">2</span> Licitação</h2></div>
          <div class="form__linha">
            <label class="campo"><span class="campo__rotulo">Minhas licitações (favoritas e CRM)</span>
              <select name="licitacaoId"><option value="">Carregando...</option></select></label>
            <label class="campo"><span class="campo__rotulo">ou ID / nº de controle PNCP / link do PNCP</span>
              <span class="campo__com-botao"><input name="codigo" placeholder="ex.: 12345 ou 04628376000104-1-000060/2026">
              <button class="btn" type="button" data-acao="buscar-licitacao">${icone('busca')} Buscar</button></span></label>
          </div>
          <div class="portal-proposta">
            <label class="campo"><span class="campo__rotulo">Plataforma da disputa (a logo sai no topo da proposta)</span>
              <select name="plataforma"><option value="">Sem logo de plataforma</option>${PORTAIS.map(([k, n]) => `<option value="${k}">${esc(n)}${COM_LOGO.has(k) ? '' : ' (sem logo)'}</option>`).join('')}</select></label>
            <div class="portal-proposta__logo" id="portal-logo" aria-live="polite"></div>
          </div>
          <label class="campo"><span class="campo__rotulo">Link do processo no portal da disputa (BLL: a página do processo)</span>
            <input name="linkProcesso" type="url" maxlength="600" placeholder="https://bllcompras.com/Process/ProcessView?param1=..." autocomplete="off"></label>
          <p class="fraco" id="lic-status" aria-live="polite">Os campos abaixo são preenchidos sozinhos e podem ser editados (ou preenchidos à mão).</p>
          <div class="form__linha">
            <label class="campo"><span class="campo__rotulo">Órgão</span><input name="orgao" maxlength="200" placeholder="ex.: Prefeitura Municipal de Campinas"></label>
            <label class="campo"><span class="campo__rotulo">UF</span><select name="uf">${LH.opcoesUf('')}</select></label>
            <label class="campo"><span class="campo__rotulo">Cidade</span><input name="municipio" maxlength="120"></label>
          </div>
          <div class="form__linha">
            <label class="campo"><span class="campo__rotulo">Modalidade</span><input name="modalidade" maxlength="80" placeholder="ex.: Pregão Eletrônico"></label>
            <label class="campo"><span class="campo__rotulo">Nº da compra / edital</span><input name="numero" maxlength="60" placeholder="ex.: 90010/2026"></label>
            <label class="campo"><span class="campo__rotulo">Processo</span><input name="processo" maxlength="80"></label>
          </div>
          <div class="form__linha">
            <label class="campo"><span class="campo__rotulo">Publicação</span><input type="date" name="publicacao"></label>
            <label class="campo"><span class="campo__rotulo">Data da sessão pública</span><input type="date" name="abertura"></label>
            <label class="campo"><span class="campo__rotulo">Horário de abertura da sessão</span><input type="time" name="hora"></label>
          </div>
          <div class="form__linha">
            <label class="campo"><span class="campo__rotulo">Envio das propostas até (data)</span><input type="date" name="limite"></label>
            <label class="campo"><span class="campo__rotulo">Envio das propostas até (hora)</span><input type="time" name="horaLimite"></label>
            <p class="nota nota--alerta" id="nota-horarios" hidden>Envio e abertura estão iguais: o PNCP só informa o fim do recebimento das propostas. Confira o horário da sessão no edital.</p>
          </div>
          <label class="campo"><span class="campo__rotulo">Objeto</span><textarea name="objeto" rows="2" maxlength="2000"></textarea></label>
          <input type="hidden" name="idPncp">
        </section>

        <section class="card spot">
          <div class="card__titulo"><h2>${icone('etiqueta')} <span class="passo-num">3</span> Itens</h2>
            <span class="chips">
              <button class="btn btn--pequeno" type="button" data-acao="importar">${icone('baixar')} Importar itens do edital</button>
              <button class="btn btn--pequeno" type="button" data-acao="planilha">${icone('arquivo')} Colar ou importar planilha</button>
              <button class="btn btn--pequeno" type="button" data-acao="item">${icone('mais')} Adicionar item</button>
            </span></div>
          <div class="tabela-rolagem">
            <table class="tabela itens itens-proposta">
              <thead><tr><th title="Nº do item e, embaixo, o nº do lote no portal (BLL)">Item / lote</th><th>Qtd.</th><th>Unid.</th><th>Descrição / especificação</th><th>Marca / modelo</th><th>Valor unit. (R$)</th><th title="Só para você: não sai na proposta entregue">Custo / mínimo</th><th class="numero">Total</th><th></th></tr></thead>
              <tbody id="itens">${linhaItem({}, 0)}</tbody>
            </table>
          </div>
          <div class="total-geral"><span class="suave">Valor global</span><strong id="total">R$ 0,00</strong></div>
          <p class="fraco" id="extenso" style="text-align:right"></p>
        </section>

        <section class="card spot form">
          <div class="card__titulo"><h2>${icone('arquivoCheck')} <span class="passo-num">4</span> Declarações</h2></div>
          <button type="button" class="decl-toggle" id="decl-toggle" data-acao="decl-toggle" aria-expanded="false" aria-controls="decl-bloco" data-estado="vazio">
            <span class="decl-toggle__icone" aria-hidden="true" data-decl-icone>${icone('info')}</span>
            <span class="decl-toggle__texto"><b>Declarações</b> <span data-decl-resumo>(0 de 0 marcadas)</span></span>
            <span class="selo selo--alerta decl-toggle__aviso" data-decl-aviso hidden></span>
            <span class="decl-toggle__seta" aria-hidden="true">▾</span>
          </button>
          <span class="sr-only" aria-live="polite" data-decl-live></span>
          <div class="decl-bloco" id="decl-bloco" data-aberto="0" inert>
            <div class="decl-bloco__dentro">
              <p class="fraco">Saem completas na proposta. Revise e ajuste cada texto conforme o edital. <b>{validade}</b> e <b>{pagamento}</b> usam os campos acima.
                "Marcar todas" marca só as declarações gerais; as marcadas com <span class="selo selo--alerta">Confirme você mesmo</span> afirmam fatos da empresa e são marcadas uma a uma.</p>
              <div class="decl-acoes">
                <button class="btn btn--pequeno" type="button" data-acao="decl-marcar">${icone('check')} Marcar todas</button>
                <button class="btn btn--pequeno btn--fantasma" type="button" data-acao="decl-desmarcar">Desmarcar todas</button>
                <button class="btn btn--pequeno btn--fantasma" type="button" data-acao="decl-padrao">Restaurar textos padrão</button>
              </div>
              <div class="decl-proposta" id="declaracoes"></div>
            </div>
          </div>
        </section>

        <section class="card spot form">
          <div class="card__titulo"><h2>${icone('moeda')} <span class="passo-num">5</span> Dados bancários e fechamento</h2></div>
          <label class="campo"><span class="campo__rotulo">Dados bancários</span>
            <select name="bancoOrigem"><option value="cadastro">Usar os do cadastro da empresa</option><option value="proposta">Informar outros só nesta proposta</option></select></label>
          <div class="form__linha">
            <label class="campo"><span class="campo__rotulo">Banco</span><input name="banco" maxlength="80"></label>
            <label class="campo"><span class="campo__rotulo">Agência</span><input name="agencia" maxlength="20"></label>
            <label class="campo"><span class="campo__rotulo">Conta</span><input name="conta" maxlength="30"></label>
          </div>
          <div class="form__linha">
            <label class="campo"><span class="campo__rotulo">Tipo de conta</span><select name="tipoConta">${LH.opcoes(regras.TIPOS_CONTA, regras.TIPOS_CONTA[0])}</select></label>
            <label class="campo"><span class="campo__rotulo">Pix (opcional): tipo da chave</span><select name="pixTipo">${LH.opcoes(regras.TIPOS_PIX, '')}</select></label>
            <label class="campo"><span class="campo__rotulo">Chave Pix</span><input name="pix" maxlength="77"></label>
          </div>
          <p class="fraco" id="banco-nota"></p>
          <div class="form__linha">
            <label class="campo"><span class="campo__rotulo">Cidade (local da assinatura)</span><input name="fimCidade" maxlength="120"></label>
            <label class="campo"><span class="campo__rotulo">Data</span><input type="date" name="fimData"></label>
          </div>
          <div class="form__linha">
            <label class="campo"><span class="campo__rotulo">Responsável legal</span><input name="fimRepresentante" maxlength="160"></label>
            <label class="campo"><span class="campo__rotulo">RG</span><input name="fimRg" maxlength="30"></label>
            <label class="campo"><span class="campo__rotulo">CPF</span><input name="fimCpf" maxlength="20" inputmode="numeric"></label>
            <label class="campo"><span class="campo__rotulo">Cargo</span><input name="fimCargo" maxlength="80"></label>
          </div>
          <p class="fraco">Vêm do <a href="#/empresa">cadastro da empresa</a> e podem ser ajustados só nesta proposta.</p>
        </section>

        <section class="card spot form">
          <div class="card__titulo"><h2>${icone('check')} <span class="passo-num">6</span> Observações e gerar</h2></div>
          <label class="campo"><span class="campo__rotulo">Observações (opcional)</span>
            <textarea name="observacoes" maxlength="2000" placeholder="Garantia, assistência técnica, frete..."></textarea></label>
          <div class="card__rodape">
            <button class="btn btn--primario" type="submit">${icone('check')} Salvar proposta</button>
            <button class="btn" type="button" data-acao="previa">${icone('olho')} Pré-visualizar</button>
            <span class="exportar" role="group" aria-label="Exportar">
              <button class="btn" type="button" data-acao="pdf">${icone('impressora')} Baixar PDF</button>
              <button class="btn" type="button" data-acao="word">${icone('arquivo')} Baixar Word</button>
            </span>
            <button class="btn" type="button" data-acao="catalogos">${icone('pasta')} Catálogos dos itens</button>
            <button class="btn" type="button" data-acao="exportar-planilha">${icone('baixar')} Exportar planilha</button>
            <button class="btn" type="button" data-acao="robo">${icone('alvo')} Enviar para o Robô</button>
            <button class="btn" type="button" data-acao="portal">${icone('enviar')} Enviar ao portal</button>
          </div>
          <p class="fraco nao-imprimir">PDF: na janela de impressão, escolha <b>Salvar como PDF</b>. Word: o arquivo .doc abre no Word, LibreOffice ou Google Docs para ajustes finais.</p>
        </section>
      </form>
      ${AVISO_RESPONSABILIDADE}
      <section class="area-impressao" id="previa" style="margin-top:18px"></section>`,
    montar(raiz, p) {
      const form = raiz.querySelector('#form-proposta');
      const corpo = raiz.querySelector('#itens');
      const status = raiz.querySelector('#lic-status');
      let atual = null; // proposta aberta (ao editar)
      let numero = '';
      let lista = []; // licitações do usuário (favoritas/CRM)

      let pronto = false; // só salva/baixa depois de carregar (senão uma proposta aberta viraria outra)
      let sujo = false; // alterações ainda não salvas
      form.addEventListener('input', () => { sujo = true; });
      const aoSair = (e) => {
        if (!form.isConnected) return window.removeEventListener('beforeunload', aoSair);
        if (sujo) e.preventDefault();
      };
      window.addEventListener('beforeunload', aoSair);
      let ocupado = false; // clique duplo não salva nem baixa duas vezes
      const umaVez = (fn) => async (...a) => {
        if (ocupado) return;
        ocupado = true;
        try { await fn(...a); } finally { ocupado = false; }
      };
      const aindaNao = () => {
        if (!pronto) LH.aviso('A proposta ainda está carregando. Se não abrir, recarregue a página.', 'alerta');
        return !pronto;
      };
      let foto = null; // snapshot da empresa salvo na proposta aberta
      /** Empresa do formulário: o snapshot da proposta, enquanto for a mesma empresa. */
      const empresaForm = () => (LH.repo.modo === 'demo' && !form.empresaId.value && !atual ? empresa() : null) || empresaDe({
        empresaId: form.empresaId.value || null,
        extras: foto && form.empresaId.value === String(foto.id) ? { empresa: foto } : {},
      });
      /** Reserva o número só quando o documento vai existir (salvar ou baixar). */
      /**
       * "Enviar para o Robô" (Parte 8): cria ou atualiza os itens do robô a partir da proposta,
       * sem redigitar. Mostra o plano antes de gravar. Regras em dominio/proposta.js.
       */
      const enviarParaRobo = async (d, plataforma, margemPct = 10) => {
        const DP = LH.dominio?.proposta;
        if (!DP || !LH.roboAoVivo) return;
        let robos;
        try { robos = await LH.roboAoVivo.carregar(); } catch (erro) { LH.aviso(erro.message, 'perigo'); return; }
        // Os portais do Gerador são os mesmos aceitos pelo robô; sem portal escolhido, Comprasnet.
        const plano = DP.planoEnvioRobo({ ...d, empresa: { porte: empresaForm()?.porte || null } }, robos, { plataforma: plataforma || 'comprasnet', margemPct });
        if (!plano.criar.length && !plano.atualizar.length) {
          LH.aviso(plano.erros.length ? `Nada para enviar: ${plano.erros.map((e) => `item ${e.numero} ${e.motivo}`).join('; ')}.` : 'Inclua os itens com valor unitário primeiro.', 'alerta', 9000);
          return;
        }
        const li = (t) => `<li>${t}</li>`;
        const moedaR = (v) => (v == null ? '—' : fmt.moeda(v));
        LH.modal({
          titulo: 'Enviar para o Robô Turbo 2.0',
          html: `<p>Preço de partida = o seu valor unitário · mínimo de segurança = o seu mínimo · custo = o seu custo.</p>
            <p class="fraco">Vai junto, sem redigitar: portal ${esc(plataforma || 'comprasnet')} · pregão ${esc(plano.criar[0]?.pregaoRef || plano.atualizar[0]?.dados.pregaoRef || '—')} · link ${plano.criar[0]?.linkProcesso || plano.atualizar[0]?.dados.linkProcesso ? 'ok' : '<b>faltando</b> (preencha no cabeçalho)'} · disputa ${esc(plano.criar[0]?.disputaEm || plano.atualizar[0]?.dados.disputaEm ? new Date(plano.criar[0]?.disputaEm || plano.atualizar[0]?.dados.disputaEm).toLocaleString('pt-BR') : '—')}.</p>
            <label class="campo"><span class="campo__rotulo">Margem mínima sobre o custo para sugerir o piso (%) · mudou? clique em Enviar para recalcular</span><input data-robo-margem inputmode="decimal" value="${esc(String(margemPct).replace('.', ','))}" style="max-width:120px"></label>
            ${plano.criar.length ? `<p><b>Criar ${plano.criar.length} item(ns):</b></p><ul>${plano.criar.map((x) => li(`${esc(x.descricao.slice(0, 70))} · lote ${esc(x.loteRef || '—')} · partida ${moedaR(x.teto)} · <b>piso ${moedaR(x.piso)}</b> <small class="fraco">(${esc(x.pisoConta)})</small>${x.modoSeguro ? ' <span class="selo selo--alerta">modo seguro (não desce de preço)</span>' : ''}`)).join('')}</ul>` : ''}
            ${plano.atualizar.length ? `<p><b>Atualizar ${plano.atualizar.length} item(ns) que já estão no robô:</b></p><ul>${plano.atualizar.map((x) => li(`${esc(x.dados.descricao.slice(0, 70))} · lote ${esc(x.dados.loteRef || '—')} · partida ${moedaR(x.dados.teto)} · <b>piso ${moedaR(x.dados.piso)}</b> <small class="fraco">(${esc(x.dados.pisoConta)})</small>`)).join('')}</ul>` : ''}
            <label class="campo--check"><input type="checkbox" data-robo-piso-ok> <span><b>Confirmo o piso de cada item</b> (o menor valor que aceito vender). Sem essa confirmação o robô só acompanha: não dá lances.</span></label>
            ${plano.erros.length ? `<p class="nota nota--alerta">${icone('alerta')} Ficam de fora: ${esc(plano.erros.map((e) => `item ${e.numero} (${e.motivo})`).join('; '))}.</p>` : ''}
            <p class="fraco">Nada é enviado ao portal agora: o robô só disputa quando você iniciar o item.</p>`,
          acoes: [
            { rotulo: 'Cancelar', classe: 'btn--fantasma' },
            {
              rotulo: 'Enviar para o Robô', classe: 'btn--primario',
              acao: async (fechar, janela) => {
                const margemNova = regras.lerNumero(janela.querySelector('[data-robo-margem]')?.value);
                if (margemNova != null && margemNova !== margemPct) { fechar(); enviarParaRobo(d, plataforma, margemNova); return; }
                const pisoOk = !!janela.querySelector('[data-robo-piso-ok]')?.checked;
                const b = janela.querySelector('.btn--primario');
                b.disabled = true;
                let ok = 0;
                const falhas = [];
                for (const x of plano.criar) {
                  try { const { modoSeguro, pisoConta, ...dados } = x; LH.roboAoVivo.adicionar(await LH.repo.salvarRoboItem({ ...dados, pisoConfirmado: pisoOk, decremento: 0.01, intervaloSeg: 20 })); ok += 1; } catch (erro) { falhas.push(`${x.descricao.slice(0, 40)}: ${erro.message}`); }
                }
                for (const x of plano.atualizar) {
                  try {
                    const atual = LH.roboAoVivo.item(x.id);
                    const { modoSeguro, pisoConta, ...dados } = x.dados;
                    dados.pisoConfirmado = pisoOk;
                    const salvo = await LH.repo.salvarRoboItem({ ...atual, ...dados, plataforma: atual?.plataforma || dados.plataforma });
                    const { id, status, nossoLance, melhorLance, fase, ...campos } = salvo;
                    LH.roboAoVivo.atualizar(x.id, campos);
                    LH.dominio?.historico?.registrar({ licitacaoId: x.id, acao: 'limites_alterados', antes: { piso: atual?.piso, teto: atual?.teto, custo: atual?.custo ?? null }, depois: { piso: salvo.piso, teto: salvo.teto, custo: salvo.custo ?? null } });
                    ok += 1;
                  } catch (erro) { falhas.push(`${x.dados.descricao.slice(0, 40)}: ${erro.message}`); }
                }
                fechar();
                if (falhas.length) LH.aviso(`${ok} item(ns) no robô. Não consegui: ${falhas.join('; ')}`, 'perigo', 12000);
                else LH.aviso(`${ok} item(ns) no Robô Turbo 2.0. Revise e inicie quando quiser.`, 'sucesso');
              },
            },
          ],
        });
      };

      /**
       * "Enviar ao portal" (Parte 9). Simulação: o "portal" é um simulador; mostra o que seria
       * enviado e a conferência campo a campo. Real: bloqueado no servidor até o cadastro de
       * proposta do portal ser mapeado e validado (os motivos aparecem na janela).
       */
      const enviarAoPortal = async () => {
        if (!declaracoesOk()) return; // obrigatória sem marcar: abre o bloco e não segue
        const E = LH.dominio?.envioPortal;
        if (!E) return LH.aviso('O módulo de envio ao portal não carregou. Recarregue a página.', 'alerta');
        const real = LH.repo.modo === 'real';
        if (real && (!atual?.id || sujo)) return LH.aviso('Salve a proposta antes de enviar ao portal (o envio usa a versão salva).', 'alerta', 7000);
        let estado = null;
        if (real) { try { estado = await LH.nuvem.api('/api/propostas/envio/estado'); } catch { /* sem o estado, o real fica desabilitado */ } }
        const bll = estado?.portais?.bll;
        const motivos = bll?.motivos?.length ? bll.motivos : ['O cadastro de proposta da BLL ainda não foi mapeado e validado numa conta real.'];
        const porteCadastro = String(empresaForm()?.porte || '').toUpperCase();
        const meCadastro = ['MEI', 'ME', 'EPP'].includes(porteCadastro) ? true : porteCadastro === 'DEMAIS' ? false : null;
        const fechar = LH.modal({
          titulo: 'Enviar ao portal',
          html: `<div data-envio>
            <label class="campo"><span class="campo__rotulo">Portal</span><select data-envio-portal><option value="bll">BLL Compras</option>${real ? '<option value="bll_local">BLL Compras (robô no seu computador: preenche, você salva)</option><option value="comprasnet">Compras.gov.br (robô no seu computador)</option>' : ''}</select></label>
            <fieldset class="campo envio-modo"><legend class="campo__rotulo">Modo</legend>
              <label class="campo--check"><input type="radio" name="envio-modo" value="simulacao" ${bll?.real ? '' : 'checked'}> <span><b>Simulação</b>: nada vai ao portal; mostra o que seria enviado e confere campo a campo.</span></label>
              <label class="campo--check"><input type="radio" name="envio-modo" value="real" ${bll?.real ? 'checked' : 'disabled'}> <span><b>Salvar na BLL</b> (de verdade, com o login do cofre)${bll?.real ? '' : ' <span class="selo selo--alerta">bloqueado</span>'}</span></label>
              ${bll?.real ? `<div data-envio-real>
                <label class="campo"><span class="campo__rotulo">Link do processo na BLL (página do processo ou da proposta)</span><input data-envio-link type="url" value="${esc(atual?.extras?.linkProcesso || '')}" placeholder="https://bllcompras.com/Process/ProcessView?param1=..." autocomplete="off"></label>
                ${atual?.extras?.linkProcesso ? '<p class="fraco">Link vindo do cabeçalho da proposta. Confira.</p>' : '<p class="texto-perigo">Falta o link do processo: preencha aqui ou no campo "Link do processo" do cabeçalho da proposta.</p>'}
                <p class="fraco">O nº de cada item desta proposta deve ser o <b>nº do lote</b> na BLL. Lotes que não estão aqui ficam fora.</p>
                <fieldset class="campo"><legend class="campo__rotulo">Declaração de enquadramento (vale para a proposta toda)</legend>
                  <label class="campo--check"><input type="radio" name="envio-me" value="sim"> <span>A empresa é <b>ME, EPP ou equiparada</b> e quer o tratamento da LC 123/2006</span></label>
                  <label class="campo--check"><input type="radio" name="envio-me" value="nao"> <span>Outro enquadramento (sem o tratamento da LC 123)</span></label>
                  <small class="fraco">Escolha você (é uma declaração da empresa; nada vem marcado).${meCadastro == null ? '' : ` No cadastro, o porte é ${meCadastro ? 'ME/EPP' : 'Demais'}.`}</small>
                </fieldset>
                <label class="campo--check"><input type="checkbox" data-envio-declaracao> <span>Declaro que a empresa <b>cumpre os requisitos de habilitação</b> e que a proposta está em <b>conformidade com o edital</b> (a BLL pede essa declaração ao salvar).</span></label>
                <p class="fraco">Antes de preencher os itens, o robô confere os documentos que o edital exige na BLL. Faltando ou vencido, nada é preenchido nem salvo e a lista aparece aqui. Vence em até 3 dias: aviso.</p>
                <p><button type="button" class="btn" data-envio-conferir>${icone('busca')} Conferir na BLL (sem enviar nada)</button></p>
                <div data-envio-conferencia aria-live="polite"></div>
                <input type="hidden" data-envio-confirmacao value="${esc(atual?.numero || '')}">
              </div>` : `<p class="fraco">${icone('cadeado')} ${esc(motivos.join(' '))}</p>`}
            </fieldset>
            <label class="campo--check"><input type="checkbox" data-envio-defeitos> <span>Imitar problemas do portal (arredondar o valor e cortar a marca) para ver a conferência apontando a diferença</span></label>
            <div data-envio-resultado aria-live="polite"></div>
          </div>`,
          acoes: [
            { rotulo: 'Fechar', classe: 'btn--fantasma' },
            { rotulo: bll?.real ? 'Salvar na BLL' : 'Enviar (simulação)', classe: 'btn--primario', acao: async (_f, janela) => { await executar(janela); } },
          ],
        });
        void fechar;
        document.querySelector('.modal-fundo:last-of-type')?.addEventListener('click', (ev) => {
          const jan = ev.currentTarget;
          if (ev.target.closest('[data-envio-conferir]')) conferirNaBll(jan);
          if (ev.target.closest('[data-envio-lista]')) enviarParaRobo(ler(), 'bll');
          const img = ev.target.closest('[data-envio-captcha]');
          if (img) {
            // Clique da pessoa na tela do robô (só para resolver a verificação): converte para o tamanho real.
            const r = img.getBoundingClientRect();
            const x = Math.round((ev.clientX - r.left) * (Number(img.dataset.largura) / r.width));
            const y = Math.round((ev.clientY - r.top) * (Number(img.dataset.altura) / r.height));
            LH.nuvem.api(`/api/propostas/${atual.id}/envio-clique`, { metodo: 'POST', corpo: { x, y } }).catch((e) => LH.aviso(e.message, 'alerta'));
          }
          if (ev.target.closest('[data-envio-sem-documentos]')) { jan.dataset.semDocumentos = '1'; executar(jan); return; }
          if (ev.target.closest('[data-copiar-detalhes]')) { const t = ev.target.closest('details')?.querySelector('textarea'); if (t) { navigator.clipboard?.writeText(t.value); LH.aviso('Detalhes copiados.', 'sucesso'); } }
        });
        const janelaEnvio = document.querySelector('.modal-fundo:last-of-type');
        janelaEnvio?.addEventListener('change', (ev) => {
          if (ev.target.matches('[data-envio-portal]') && ev.target.value === 'comprasnet') { fechar?.(); enviarComprasLocal(); return; }
          if (ev.target.matches('[data-envio-portal]') && ev.target.value === 'bll_local') { fechar?.(); enviarComprasLocal(true); return; }
          if (ev.target.name !== 'envio-modo') return;
          const ehReal = ev.target.value === 'real';
          const area = janelaEnvio.querySelector('[data-envio-real]'); if (area) area.hidden = !ehReal;
          const b = janelaEnvio.querySelector('.modal__acoes .btn--primario'); if (b) b.textContent = ehReal ? 'Salvar na BLL' : 'Enviar (simulação)';
        });
        const resultadoHtml = (preparado, conferencia, real = false) => {
          const bloq = preparado?.bloqueios || [];
          if (bloq.length) return `<div class="nota nota--alerta">${icone('alerta')} <div><b>Corrija antes de enviar:</b><ul>${bloq.map((b) => `<li>${esc(b.texto)}</li>`).join('')}</ul></div></div>`;
          const linhas = conferencia.itens.flatMap((it) => it.campos.map((c) => `<tr class="${c.ok ? '' : 'envio-dif'}">
            <td>${esc(it.numero)}</td><td>${esc(c.campo)}</td><td>${esc(c.enviado ?? '—')}</td><td>${esc(c.lido ?? '—')}</td>
            <td>${c.ok ? `<span class="selo selo--sucesso">${icone('check')} igual</span>`
              : c.lido == null && (c.informativo || c.naoLido) ? `<span class="selo">${icone('info')} ${real ? 'não lida na BLL' : 'não lida'}</span> <small>${esc(c.texto || '')}</small>`
                : c.informativo ? `<span class="selo">${icone('info')} só informativo</span> <small>${esc(c.texto || '')}</small>`
                  : `<span class="selo selo--perigo">${icone('fechar')} diferente</span> <small>${esc(c.texto || '')}</small>`}</td></tr>`)).join('');
          // "simulado" só na Simulação; no envio real quem gravou foi a BLL.
          const textoOk = real ? 'Conferência ok: a BLL gravou exatamente o que foi enviado.' : 'Conferência ok: o portal (simulado) gravou exatamente o que foi enviado.';
          const textoDif = real ? 'A BLL gravou diferente do enviado: confira no portal (NÃO reenvie sem conferir).' : 'A conferência encontrou diferenças: revise antes de confiar no cadastro.';
          return `<p class="${conferencia.ok ? 'nota' : 'nota nota--alerta'}">${icone(conferencia.ok ? 'check' : 'alerta')} ${conferencia.ok ? textoOk : textoDif}
              ${conferencia.sobrando?.length ? ` Itens no portal que não estão na proposta: ${esc(conferencia.sobrando.join(', '))}.` : ''}</p>
            ${(preparado.avisos || []).map((a) => `<p class="fraco">${icone('info')} ${esc(a)}</p>`).join('')}
            <div class="tabela-rolagem envio-conferencia"><table class="tabela"><thead><tr><th>Item</th><th>Campo</th><th>Enviado</th><th>No portal</th><th>Conferência</th></tr></thead><tbody>${linhas}</tbody></table></div>`;
        };
        // "Documentos da proposta": status de cada documento (ok / falta / vencido / vence logo), lido da BLL.
        const SIT_DOC = { ok: ['ok', 'selo--sucesso'], vence_hoje: ['VENCE HOJE: pode vencer antes da habilitação', 'selo--perigo'], vence_logo: ['vence logo', 'selo--alerta'], vencido: ['vencido', 'selo--perigo'], falta: ['falta', 'selo--perigo'], sem_validade: ['sem validade legível', 'selo--perigo'], fora_da_tela: ['não aparece na proposta', 'selo--perigo'], opcional_ausente: ['opcional, sem arquivo', ''] };
        const documentosHtml = (itens) => (itens?.length ? `<h4>Documentos da proposta</h4>
            <div class="tabela-rolagem"><table class="tabela" data-documentos-proposta><thead><tr><th>Documento</th><th>Obrigatório</th><th>Arquivo</th><th>Expira em</th><th>Situação</th></tr></thead><tbody>${itens.map((i) => {
              const [t, c] = SIT_DOC[i.situacao] || [i.situacao, 'selo--alerta'];
              return `<tr data-situacao="${esc(i.situacao)}"><td>${esc(i.nome)}</td><td>${i.obrigatorio ? 'sim' : 'não'}</td><td>${esc(i.arquivo || '-')}</td><td>${esc(i.expira || '-')}</td><td><span class="selo ${c}">${esc(t)}</span></td></tr>`;
            }).join('')}</tbody></table></div>` : '');
        // Falha do envio real: frase simples + "Ver detalhes" (copiável) + foto da tela do servidor.
        const falhaHtml = (d) => `<div class="nota nota--alerta">${icone('alerta')} <div><b>${esc(d.erro)}</b>
            ${documentosHtml(d.documentos)}
            ${d.codigo === 'sem_documentos_confirmar' ? '<p><button type="button" class="btn btn--primario" data-envio-sem-documentos>Confirmo: este edital não exige documentos</button></p><p class="fraco">O clique fica registrado (quem, quando e qual proposta). Sem ele, o robô não segue.</p>' : ''}
            ${d.depoisDoSalvar ? '<p>O robô chegou a clicar em <b>Salvar</b> na BLL. Confira a proposta no portal antes de tentar de novo: ele <b>não</b> repete o envio sozinho.</p>' : '<p>Nada foi salvo na BLL.</p>'}
            <details><summary>Ver detalhes</summary><textarea readonly rows="6" style="width:100%">${esc(d.detalhes || '')}</textarea>
            <button type="button" class="btn btn--pequeno" data-copiar-detalhes>Copiar</button>
            ${d.captura ? `<p class="fraco">Tela do servidor no momento do erro:</p><img alt="Tela do servidor no erro" style="max-width:100%;border-radius:8px" src="data:image/jpeg;base64,${d.captura}">` : ''}</details></div></div>`;
        const conferirNaBll = async (janela) => {
          const caixa = janela.querySelector('[data-envio-conferencia]');
          const b = janela.querySelector('[data-envio-conferir]');
          b.disabled = true;
          caixa.innerHTML = LH.carregando('Entrando na BLL com o login do cofre e lendo o processo (nada é enviado)...');
          try {
            const r = await LH.nuvem.api(`/api/propostas/${atual.id}/conferir-portal`, { metodo: 'POST', corpo: { link_processo: janela.querySelector('[data-envio-link]')?.value || '' }, limiteMs: 180_000 });
            const linhas = r.lotes.map((l) => `<li>Lote ${esc(l.lote)}: ${!l.existe ? '<b class="texto-perigo">não existe neste processo</b>' : l.existente ? `<b>já tem proposta da empresa</b> (R$ ${esc(String(l.existente.valor).replace('.', ','))} · ${esc(l.existente.marca || '—')} · ${esc(l.existente.modelo || '—')}): o envio vai <b>substituir</b>` : 'sem proposta ainda'}</li>`).join('');
            caixa.innerHTML = `<div class="${r.ok ? 'nota' : 'nota nota--alerta'}">${icone(r.ok ? 'check' : 'alerta')} <div><b>BLL acessível · login do cofre OK.</b> ${esc(r.processo || '')}<ul>${linhas}</ul></div></div>`;
          } catch (erro) {
            caixa.innerHTML = erro.dados?.erro ? falhaHtml(erro.dados) : LH.erroHtml(erro);
          } finally { b.disabled = false; }
        };
        const executar = async (janela) => {
          const caixa = janela.querySelector('[data-envio-resultado]');
          const comDefeitos = janela.querySelector('[data-envio-defeitos]').checked;
          const defeitos = comDefeitos ? { casasDecimais: 0, cortarMarca: 10 } : undefined;
          const botao = janela.querySelector('.btn--primario');
          botao.disabled = true;
          const semDocumentos = janela.dataset.semDocumentos === '1';
          caixa.innerHTML = LH.carregando(janela.querySelector('[name="envio-modo"]:checked')?.value === 'real' ? 'Entrando na BLL e salvando a proposta (pode levar até 2 minutos)...' : 'Enviando ao portal simulado...');
          try {
            if (!real) {
              // Demonstração: tudo no navegador (sem servidor), com as mesmas regras.
              const regras = E.regrasDo('bll');
              const preparado = E.prepararEnvio(ler(), regras);
              if (preparado.bloqueios.length) { caixa.innerHTML = resultadoHtml(preparado); return; }
              caixa.innerHTML = resultadoHtml(preparado, E.conferirCadastro(preparado.itens, E.simularPortal(preparado.itens, defeitos || {}, regras), regras));
              return;
            }
            const modo = janela.querySelector('[name="envio-modo"]:checked')?.value === 'real' ? 'real' : 'simulacao';
            const corpo = modo === 'real'
              ? { portal: 'bll', modo, confirmacao: janela.querySelector('[data-envio-confirmacao]')?.value || '', link_processo: janela.querySelector('[data-envio-link]')?.value || '',
                declaracao: !!janela.querySelector('[data-envio-declaracao]')?.checked,
                ...(janela.dataset.semDocumentos === '1' ? { sem_documentos_confirmado: true } : {}),
              ...(janela.querySelector('[name="envio-me"]:checked') ? { me: janela.querySelector('[name="envio-me"]:checked').value === 'sim' } : {}) }
              : { portal: 'bll', modo, ...(defeitos ? { defeitos } : {}) };
            // Envio real: mostra a etapa ao vivo (login, abrir processo, ..., aguardando a BLL, conferir).
            let andamento = null;
            if (modo === 'real') {
              const ETAPAS_TELA = ['login', 'documentos do edital', 'abrir processo', 'localizar lote', 'anexar documentos', 'preencher', 'salvar', 'responder declaração', 'aguardando a BLL', 'conferir'];
              const NOMES = { login: 'Entrando na BLL', 'abrir processo': 'Abrindo o processo', 'localizar lote': 'Localizando o lote', preencher: 'Preenchendo', 'documentos do edital': 'Lendo os documentos exigidos no edital', 'anexar documentos': 'Conferindo os documentos da proposta', salvar: 'Salvando', 'responder declaração': 'Respondendo a declaração', 'aguardando a BLL': 'Aguardando a BLL', conferir: 'Conferindo o que ficou gravado' };
              const desenhar = (a) => {
                const atualIdx = ETAPAS_TELA.indexOf(a?.etapa);
                caixa.innerHTML = `<div class="envio-etapas" role="status" aria-live="polite"><b>${esc(NOMES[a?.etapa] || 'Abrindo o navegador do robô')}...</b>${a?.segundos != null ? ` <span class="fraco">${a.segundos} s</span>` : ''}<ol>${ETAPAS_TELA.map((k, n) => `<li class="${n < atualIdx ? 'feito' : n === atualIdx ? 'agora' : ''}">${n < atualIdx ? '✓' : n === atualIdx ? '▸' : '·'} ${esc(NOMES[k])}</li>`).join('')}</ol></div>`;
              };
              desenhar(null);
              andamento = setInterval(() => {
                LH.nuvem.api(`/api/propostas/${atual.id}/envio-andamento`).then(async (a) => {
                  if (!andamento || !a?.etapa) return;
                  if (!a.captcha) { desenhar(a); return; }
                  // Captcha: mostra a tela do robô; a pessoa resolve clicando na imagem.
                  const t = await LH.nuvem.api(`/api/propostas/${atual.id}/envio-tela`).catch(() => null);
                  if (!andamento || !t?.imagem) return;
                  caixa.innerHTML = `<div class="nota nota--alerta">${icone('alerta')} <div><b>A BLL pediu uma verificação (captcha).</b> Resolva clicando na imagem abaixo, como faria na BLL. O robô espera e continua sozinho.</div></div>
                    <img data-envio-captcha data-largura="${t.largura}" data-altura="${t.altura}" alt="Tela da BLL no robô: clique para resolver a verificação" style="max-width:100%;cursor:pointer;border-radius:8px" src="data:image/jpeg;base64,${t.imagem}">`;
                }).catch(() => {});
              }, 1500);
            }
            let r;
            try { r = await LH.nuvem.api(`/api/propostas/${atual.id}/enviar`, { metodo: 'POST', corpo, limiteMs: modo === 'real' ? 300_000 : 60_000 }); } finally { clearInterval(andamento); andamento = null; }
            const okReal = r.situacao === 'salva_conferida' || r.situacao === 'salva_pela_releitura';
            caixa.innerHTML = (r.modo === 'real' ? `<p class="${okReal ? 'nota' : 'nota nota--alerta'}">${icone(okReal ? 'check' : 'alerta')} <span><b>${esc(r.titulo || 'Proposta salva na BLL.')}</b>${r.salvaEm ? ` Proposta Salva às ${esc(new Date(r.salvaEm).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo' }))}.` : ''} ${esc(r.processo || '')}${r.documentos?.anexados?.length ? `<br>Documentos anexados: ${esc(r.documentos.anexados.join('; '))}.` : ''}${(r.documentos?.avisos || []).map((a) => `<br><b>Atenção:</b> ${esc(a)}.`).join('')} · Enquadramento gravado: ${r.me ? 'ME/EPP' : 'outro'}${r.meOk ? '' : ' <b>(diferente do pedido: confira no portal)</b>'}${(r.substituicao || []).map((s) => `<br>${esc(s.texto)}`).join('')}</span></p>` + documentosHtml(r.documentos?.itens) : '') + resultadoHtml(r.preparado, r.conferencia, r.modo === 'real')
              + (r.modo === 'real' && okReal ? `<p><button type="button" class="btn btn--primario" data-envio-lista>${icone('enviar')} Pôr este pregão na lista do Robô</button></p>` : '');
          } catch (erro) {
            caixa.innerHTML = erro.dados?.etapa !== undefined && erro.dados?.erro ? falhaHtml(erro.dados) : erro.dados?.bloqueios ? resultadoHtml({ bloqueios: erro.dados.bloqueios })
              : erro.dados?.motivos ? `<div class="nota nota--alerta">${icone('cadeado')} <div><b>Envio real bloqueado:</b><ul>${erro.dados.motivos.map((m) => `<li>${esc(m)}</li>`).join('')}</ul></div></div>`
                : LH.erroHtml(erro);
          } finally { botao.disabled = false; if (semDocumentos) delete janela.dataset.semDocumentos; } // vale só para este envio
        };
      };

      /**
       * Compras.gov.br pelo ROBÔ LOCAL (o gov.br não aceita login vindo do servidor):
       * 1) gera a chave; 2) o LicitaHub Robô preenche no PC (sem salvar); 3) a pessoa confere
       * o que ficou nos campos e confirma digitando o número; 4) só então o robô salva.
       */
      const enviarComprasLocal = (bll = false) => {
        const DOWNLOAD = 'https://lstyjthunravkwdszbwi.supabase.co/storage/v1/object/public/downloads/LicitaHub-Robo-1.7.2.zip';
        const E = LH.dominio?.envioPortal;
        let relogio = null;
        const parar = () => { clearInterval(relogio); relogio = null; };
        LH.modal({
          titulo: bll ? 'Preencher na BLL (robô no seu computador)' : 'Enviar ao Compras.gov.br (robô no seu computador)',
          html: bll ? `<div data-cl data-cl-bll>
            <p class="fraco">O <b>LicitaHub Robô</b> preenche valor, marca e modelo de cada lote na tela de Proposta da BLL, no Chrome do robô, e <b>para</b>. Os cliques <b>ME/EPP → Salvar → declarações</b> são seus. Depois ele relê e confere.</p>
            <fieldset class="campo"><legend class="campo__rotulo">Lotes que o robô vai preencher (desmarque o que ficar fora)</legend>
              ${(atual?.itens || []).filter((it) => String(it.descricao || '').trim()).map((it) => { const l = esc(String(it.lote || it.numero)); return `<label class="campo--check"><input type="checkbox" data-cl-lote value="${l}" checked> <span>Lote ${l}: ${esc(it.marca || '')} ${esc(it.modelo || '')}</span></label>`; }).join('')}
            </fieldset>
            <p class="fraco">Link do processo: ${atual?.extras?.linkProcesso ? 'vindo do cabeçalho da proposta.' : '<b class="texto-perigo">falta no cabeçalho da proposta.</b>'}</p>
            <p><button type="button" class="btn btn--primario" data-cl-gerar>${icone('enviar')} Gerar chave para o robô</button></p>
            <div data-cl-estado aria-live="polite"></div>
          </div>` : `<div data-cl>
            <p class="fraco">O gov.br não aceita login feito pelo servidor. Quem preenche é o <b>LicitaHub Robô</b> no seu computador, e ele <b>só salva depois que você conferir e confirmar aqui</b>.</p>
            <label class="campo"><span class="campo__rotulo">Pregão no Compras.gov.br (UASG e número)</span><input data-cl-pregao value="${esc(atual?.extras?.pregaoComprasnet || '')}" placeholder="UASG 102314 54/2026" autocomplete="off"></label>
            <label class="campo--check"><input type="checkbox" data-cl-auto checked><span><b>Enviar automaticamente</b>: o robô aceita o termo de aceitação do portal, responde "Não" nas declarações de desempate (art. 60) e, se o que o robô preencher for <b>igual</b> à proposta, ele salva sozinho, sem pedir confirmação aqui. Se algo ficar diferente, ele para e não salva.</span></label>
            <p><button type="button" class="btn btn--primario" data-cl-gerar>${icone('enviar')} Gerar chave para o robô</button></p>
            <div data-cl-estado aria-live="polite"></div>
          </div>`,
          acoes: [{ rotulo: 'Fechar', classe: 'btn--fantasma', acao: () => { parar(); } }],
        });
        // A janela certa é a que acabou de abrir (a última com [data-cl]); ':last-of-type' podia
        // pegar uma janela antiga e a tela parava de atualizar (visto no 1º envio real, 06/12).
        const jan = [...document.querySelectorAll('.modal-fundo [data-cl]')].pop().closest('.modal-fundo');
        const caixa = jan.querySelector('[data-cl-estado]');
        const tabela = (conferencia) => `<div class="tabela-rolagem envio-conferencia"><table class="tabela"><thead><tr><th>Item</th><th>Campo</th><th>Na proposta</th><th>No portal (preenchido)</th><th></th></tr></thead><tbody>${conferencia.itens.flatMap((it) => it.campos.filter((c) => c.campo !== 'descricao').map((c) => `<tr class="${c.ok ? '' : 'envio-dif'}"><td>${esc(it.numero)}</td><td>${esc(c.campo)}</td><td>${esc(c.enviado ?? '—')}</td><td>${esc(c.lido ?? '—')}</td><td>${c.ok ? `<span class="selo selo--sucesso">${icone('check')} igual</span>` : `<span class="selo selo--perigo">${icone('fechar')} diferente</span>`}</td></tr>`)).join('')}</tbody></table></div>`;
        const desenhar = (v) => {
          if (bll && v.estado === 'preenchido') { caixa.querySelector('[data-cl-andamento]').innerHTML = `<p class="nota">${icone('check')} Preenchido (ainda não salvo). No Chrome do robô: <b>ME/EPP → Salvar → declarações</b>; depois aperte Enter no robô.</p>${tabela(v.preenchido.conferencia)}`; return; }
          if (v.estado === 'conferido') { parar(); caixa.querySelector('[data-cl-andamento]').innerHTML = `<p class="${v.resultado?.ok ? 'nota' : 'nota nota--alerta'}">${icone(v.resultado?.ok ? 'check' : 'alerta')} <b>${v.resultado?.ok ? 'Proposta salva na BLL e conferida campo a campo.' : 'Há diferença entre a BLL e o LicitaHub: confira no portal.'}</b></p><ul>${(v.resultado?.itens || []).map((i) => `<li>${i.ok ? '✔' : '❌'} Lote ${esc(i.numero)}: ${esc(i.texto)}</li>`).join('')}</ul>`; return; }
          const passos = { aguardando_robo: 'Esperando o LicitaHub Robô (abra o programa e cole a chave).', preenchendo: 'O robô está preenchendo a proposta no Compras.gov.br (nada é salvo ainda)...', confirmado: 'Conferido e confirmado. O robô vai salvar agora...', salvando: 'O robô está salvando no Compras.gov.br...' };
          if (passos[v.estado]) { caixa.querySelector('[data-cl-andamento]').innerHTML = LH.carregando(passos[v.estado]); return; }
          parar();
          const area = caixa.querySelector('[data-cl-andamento]');
          if (v.estado === 'preenchido') {
            const p = v.preenchido;
            area.innerHTML = `<p class="${p.conferencia.ok ? 'nota' : 'nota nota--alerta'}">${icone(p.conferencia.ok ? 'check' : 'alerta')} ${p.conferencia.ok ? 'O robô preencheu exatamente a sua proposta. <b>Ainda não foi salvo.</b>' : 'O preenchimento ficou diferente da proposta: <b>não confirme</b>. Feche e gere de novo.'}</p>
              ${tabela(p.conferencia)}
              ${p.pendentes?.length ? `<p class="nota nota--alerta">${icone('alerta')} <span>Antes de confirmar, marque no <b>Chrome do robô</b>: ${esc(p.pendentes.join(', '))}. São declarações suas: o robô não marca.</span></p>` : ''}
              ${p.conferencia.ok ? `<p class="nota nota--alerta">${icone('alerta')} <span>Ao confirmar, a proposta é <b>salva no Compras.gov.br</b> e vale como sua proposta neste pregão.</span></p>
              <label class="campo"><span class="campo__rotulo">Para confirmar, digite o número da proposta (${esc(atual?.numero || '')})</span><input data-cl-confirmacao autocomplete="off"></label>
              <p><button type="button" class="btn btn--primario" data-cl-confirmar>Confirmar e salvar no Compras.gov.br</button></p>` : ''}`;
          } else if (v.estado === 'concluido') {
            const r = v.resultado;
            area.innerHTML = `<p class="${r.ok ? 'nota' : 'nota nota--alerta'}">${icone(r.ok ? 'check' : 'alerta')} <b>${r.ok ? 'Proposta salva no Compras.gov.br e conferida relendo a tela.' : 'O robô terminou, mas não deu para confirmar tudo: confira no Compras.gov.br (NÃO reenvie sem conferir).'}</b></p>
              <ul>${r.itens.map((i) => `<li>Item ${esc(i.numero)}: ${esc(i.texto)}</li>`).join('')}</ul>`;
          } else if (v.estado === 'falhou') {
            area.innerHTML = `<div class="nota nota--alerta">${icone('alerta')} <div><b>${esc(v.erro?.texto || 'O robô parou.')}</b><p>${v.erro?.depoisDoSalvar ? 'O robô já tinha começado a salvar: <b>confira no Compras.gov.br</b> antes de tentar de novo.' : 'Nada foi salvo.'}</p></div></div>`;
          }
        };
        const acompanhar = () => {
          parar();
          relogio = setInterval(async () => {
            if (!document.body.contains(jan)) { parar(); return; }
            try { desenhar(await LH.nuvem.api(`/api/propostas/${atual.id}/local`)); } catch { /* tenta de novo */ }
          }, 2000);
        };
        jan.addEventListener('click', async (ev) => {
          if (ev.target.closest('[data-cl-gerar]')) {
            const pregao = jan.querySelector('[data-cl-pregao]')?.value.trim();
            if (!bll && !pregao) { LH.aviso('Informe a UASG e o número do pregão.', 'alerta'); return; }
            if (bll && !jan.querySelector('[data-cl-lote]:checked')) { LH.aviso('Marque pelo menos um lote.', 'alerta'); return; }
            try {
              const r = await LH.nuvem.api(`/api/propostas/${atual.id}/enviar-local`, { metodo: 'POST', corpo: bll ? { portal: 'bll', lotes: [...jan.querySelectorAll('[data-cl-lote]:checked')].map((x) => x.value) } : { pregao, automatico: !!jan.querySelector('[data-cl-auto]')?.checked } });
              caixa.innerHTML = `<ol class="robo-local__passos">
                  <li><a class="btn" href="${DOWNLOAD}" download>Baixar o LicitaHub Robô (Windows)</a> (só na 1ª vez), extraia o .zip e abra o <b>LicitaHub-Robo.exe</b>.</li>
                  <li>Cole esta chave e aperte Enter: <pre class="robo-local__comando" style="white-space:pre-wrap;word-break:break-all;user-select:all">${esc(r.chave)}</pre><button type="button" class="btn btn--pequeno" data-cl-copiar="${esc(r.chave)}">Copiar chave</button></li>
                  <li>${bll ? 'Antes, no Prompt: <code>set BLL_PROPOSTA=1</code>. No Chrome do robô, entre VOCÊ na BLL e abra a tela de <b>Proposta</b> do processo.' : 'No Chrome do robô, entre no gov.br (CPF e senha, QR code ou <b>Seu certificado digital</b>).'}</li>
                </ol><div data-cl-andamento></div>`;
              desenhar(r);
              acompanhar();
            } catch (erro) {
              caixa.innerHTML = erro.dados?.bloqueios ? `<div class="nota nota--alerta">${icone('alerta')} <div><b>Corrija antes de enviar:</b><ul>${erro.dados.bloqueios.map((b) => `<li>${esc(b.texto)}</li>`).join('')}</ul></div></div>` : LH.erroHtml(erro);
            }
          }
          const copiar = ev.target.closest('[data-cl-copiar]');
          if (copiar) { navigator.clipboard?.writeText(copiar.dataset.clCopiar); LH.aviso('Chave copiada. Cole no LicitaHub Robô.', 'sucesso'); }
          if (ev.target.closest('[data-cl-confirmar]')) {
            const b = ev.target.closest('[data-cl-confirmar]');
            b.disabled = true;
            try {
              desenhar(await LH.nuvem.api(`/api/propostas/${atual.id}/local/confirmar`, { metodo: 'POST', corpo: { confirmacao: jan.querySelector('[data-cl-confirmacao]')?.value || '' } }));
              acompanhar();
            } catch (erro) { LH.aviso(erro.message, 'perigo', 7000); b.disabled = false; }
          }
        });
        void E;
      };

      const garantirNumero = async () => {
        numero = numero || await LH.repo.proximoNumeroProposta();
        raiz.querySelector('#numero-proposta').textContent = numero;
        return numero;
      };

      const ler = () => {
        const itens = [...corpo.rows].map((tr, i) => ({
          numero: tr.querySelector("[name=item]").value.trim() || String(i + 1),
          descricao: tr.querySelector('[name=descricao]').value.trim(),
          marca: tr.querySelector('[name=marca]').value.trim(),
          modelo: tr.querySelector('[name=modelo]')?.value.trim() || '',
          lote: tr.querySelector('[name=lote]')?.value.trim() || '',
          unidade: tr.querySelector('[name=unidade]').value.trim() || 'UN',
          quantidade: regras.lerNumero(tr.querySelector('[name=quantidade]').value),
          unitario: regras.lerNumero(tr.querySelector('[name=unitario]').value),
          // Parte 8: só para a empresa (margem e envio ao Robô); não sai no PDF/Word.
          custo: regras.lerNumero(tr.querySelector('[name=custo]')?.value) || null,
          minimo: regras.lerNumero(tr.querySelector('[name=minimo]')?.value) || null,
        }));
        const total = totalProposta(itens);
        const licitacao = Object.fromEntries(CAMPOS_LIC.map((k) => [k, String(form[k].value || '').trim()]));
        const origem = form.bancoOrigem.value;
        const extras = {
          ...(atual?.extras || {}),
          empresa: form.empresaId.value === 'pf' ? null : regras.snapshotEmpresa(empresaForm()),
          pessoa_fisica: form.empresaId.value === 'pf',
          plataforma: form.plataforma.value,
          linkProcesso: String(form.linkProcesso?.value || '').trim(),
          declaracoes: [...raiz.querySelectorAll('[data-decl]')].map((d) => ({
            id: d.dataset.decl, titulo: d.dataset.titulo, ativo: d.querySelector('input[type=checkbox]').checked,
            texto: d.querySelector('textarea').value.trim().slice(0, 2000),
          })),
          banco: origem === 'proposta'
            ? { origem, ...lerBanco() }
            : { origem: 'cadastro' },
          fechamento: {
            cidade: form.fimCidade.value.trim(), data: form.fimData.value || LH.datas.hoje(), representante: form.fimRepresentante.value.trim(),
            rg: form.fimRg.value.trim(), cpf: form.fimCpf.value.trim(), cargo: form.fimCargo.value.trim(),
          },
        };
        return {
          extras,
          id: atual?.id, numero, criada: atual?.criada || LH.datas.hoje(), status: atual?.status || 'Rascunho',
          licitacaoId: Number(form.licitacaoId.value) || atual?.licitacaoId || null,
          licitacao: Object.values(licitacao).some(Boolean) ? licitacao : null,
          empresaId: (form.empresaId.value !== 'pf' && form.empresaId.value) || null,
          validade: form.validade.value || 60, prazo: form.prazo.value.trim(), pagamento: form.pagamento.value.trim(),
          observacoes: form.observacoes.value.trim(), itens, total,
        };
      };
      const recalcular = () => {
        [...corpo.rows].forEach((tr) => {
          const q = regras.lerNumero(tr.querySelector('[name=quantidade]').value);
          const u = regras.lerNumero(tr.querySelector('[name=unitario]').value);
          tr.querySelector('[data-total]').textContent = q && u ? fmt.moeda(totalLinha({ quantidade: q, unitario: u })) : '—';
          const m = tr.querySelector('[data-margem]');
          if (m && LH.dominio?.proposta) {
            const r = LH.dominio.proposta.resumoLinha({
              quantidade: q, unitario: u, custo: regras.lerNumero(tr.querySelector('[name=custo]').value), minimo: regras.lerNumero(tr.querySelector('[name=minimo]').value),
            });
            m.textContent = r.texto;
            m.classList.toggle('linha-margem--risco', r.emRisco);
          }
        });
        const { total } = ler();
        raiz.querySelector('#total').textContent = fmt.moeda(total);
        raiz.querySelector('#extenso').textContent = total ? `(${LH.porExtenso(total)})` : '';
      };
      const previa = () => {
        const caixa = raiz.querySelector('#previa');
        const proposta = { ...ler(), logoSrc: logoAtual };
        caixa.innerHTML = `${estiloPagina(proposta)}<div class="secao__titulo nao-imprimir"><h2>Pré-visualização</h2></div>${folhaProposta(proposta)}`;
        return caixa;
      };
      // Ctrl+P também imprime a proposta atual (sem a prévia, sairia em branco).
      let imprimindo = false;
      const antesDeImprimir = () => {
        if (!raiz.isConnected || !form.isConnected) return window.removeEventListener('beforeprint', antesDeImprimir);
        if (imprimindo) return; // o botão Baixar PDF já preparou a prévia
        previa();
      };
      window.addEventListener('beforeprint', antesDeImprimir);
      const avisarHorarios = () => {
        const iguais = form.abertura.value && form.abertura.value === form.limite.value && form.hora.value === form.horaLimite.value;
        raiz.querySelector('#nota-horarios').hidden = !iguais;
      };
      for (const k of ['abertura', 'hora', 'limite', 'horaLimite']) form[k].addEventListener('input', avisarHorarios);
      const preencherLicitacao = (cab) => {
        if (!cab) return;
        for (const k of CAMPOS_LIC) if (cab[k] != null && form[k]) form[k].value = cab[k];
        avisarHorarios();
      };
      // Plataforma: logo do portal (vem da licitação; o usuário pode trocar).
      let logoAtual = null;
      let portalManual = false;
      const mostrarPortal = async () => {
        const k = form.plataforma.value;
        const caixa = raiz.querySelector('#portal-logo');
        logoAtual = await logoPortal(k);
        if (form.plataforma.value !== k || !form.isConnected) return; // trocou de novo enquanto carregava
        caixa.innerHTML = logoAtual ? `<img src="${logoAtual}" alt="${esc(nomePortal(k))}">`
          : `<span class="fraco">${k ? 'Esta plataforma ainda não tem logo: a proposta sai sem.' : 'Sem logo no topo.'}</span>`;
        if (raiz.querySelector('#previa').innerHTML) previa();
      };
      const escolherPortal = (k) => { form.plataforma.value = k || ''; return mostrarPortal(); };
      form.plataforma.addEventListener('change', () => { portalManual = true; sujo = true; mostrarPortal(); });
      const usarLicitacao = (l) => {
        preencherLicitacao(cabecalhoDe(l));
        if (l && !portalManual && !atual) {
          const k = LH.plataformaDe?.(l.plataforma);
          if (k && k !== 'outros' && PORTAIS.some(([c]) => c === k)) escolherPortal(k);
        }
        if (l?.id && lista.some((x) => x.id === l.id)) form.licitacaoId.value = String(l.id);
        status.textContent = l ? `Dados de "${(l.objeto || '').slice(0, 80)}" preenchidos. Confira e ajuste se precisar.` : '';
      };
      const adicionarItens = (itens) => {
        const vazia = corpo.rows.length === 1 && !corpo.querySelector('[name=descricao]').value.trim();
        if (vazia) corpo.innerHTML = '';
        corpo.insertAdjacentHTML('beforeend', itens.map((it, k) => linhaItem(it, corpo.rows.length + k)).join(''));
        recalcular();
        sujo = true;
        LH.aviso(`${itens.length} item(ns) na proposta. Agora preencha a marca e o seu valor unitário.`, 'sucesso');
      };
      /** Caixa de texto do tamanho do texto (nada cortado). */
      const crescer = (t) => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px`; };
      LH.ao(raiz, 'input', '#declaracoes textarea', (e, t) => crescer(t));
      const aoRedimensionar = () => { if (!raiz.isConnected) return window.removeEventListener('resize', aoRedimensionar); raiz.querySelectorAll('#declaracoes textarea').forEach(crescer); };
      window.addEventListener('resize', aoRedimensionar);
      // Declarações: uma linha por declaração, com o texto completo editável. Desenhadas UMA vez por
      // proposta (o bloco recolhido só esconde); marcar/desmarcar todas mexe só nas caixas, sem redesenhar.
      const lerDeclaracoesTela = () => [...raiz.querySelectorAll('#declaracoes [data-decl]')].map((d) => ({ id: d.dataset.decl, ativo: d.querySelector('input[type=checkbox]').checked }));
      const chaveDecl = () => `lh:decl-aberto:${atual?.id || 'nova'}`;
      let declConfirmouMarcar = false; // aviso do "Marcar todas": 1ª vez em cada proposta
      const abrirDeclaracoes = (abrir, lembrar = true) => {
        const bloco = raiz.querySelector('#decl-bloco');
        const botao = raiz.querySelector('#decl-toggle');
        bloco.dataset.aberto = abrir ? '1' : '0';
        bloco.inert = !abrir;
        botao.setAttribute('aria-expanded', String(abrir));
        if (abrir) raiz.querySelectorAll('#declaracoes textarea').forEach(crescer); // só mede quando aparece
        if (lembrar) try { localStorage.setItem(chaveDecl(), abrir ? '1' : '0'); } catch { /* sem armazenamento: tudo bem */ }
      };
      const atualizarResumoDecl = () => {
        const r = regras.resumoDeclaracoes(lerDeclaracoesTela());
        const botao = raiz.querySelector('#decl-toggle');
        botao.dataset.estado = r.estado;
        const texto = `(${r.marcadas} de ${r.total} marcadas)`;
        botao.querySelector('[data-decl-resumo]').textContent = texto;
        botao.querySelector('[data-decl-icone]').innerHTML = icone(r.pendentes.length ? 'alerta' : r.estado === 'vazio' ? 'info' : 'check');
        const aviso = botao.querySelector('[data-decl-aviso]');
        aviso.hidden = !r.pendentes.length;
        aviso.textContent = r.pendentes.length ? `${r.pendentes.length} obrigatória${r.pendentes.length > 1 ? 's' : ''} sem marcar` : '';
        raiz.querySelector('[data-decl-live]').textContent = `Declarações ${texto}${r.pendentes.length ? `, ${aviso.textContent}` : ''}.`;
        return r;
      };
      const desenharDeclaracoes = (lista) => {
        raiz.querySelector('#declaracoes').innerHTML = lista.map((d) => {
          const fato = regras.ehFato(d.id);
          const obrig = regras.DECL_OBRIGATORIAS.includes(d.id);
          return `
          <div class="decl-proposta__item${fato ? ' decl-proposta__item--fato' : ''}" data-decl="${esc(d.id)}" data-titulo="${esc(d.titulo)}">
            <label class="campo--check decl-proposta__marca"><input type="checkbox" ${d.ativo ? 'checked' : ''}${fato ? ' data-decl-fato' : ''}><span><b>${esc(d.titulo)}</b>${obrig ? '&nbsp;<span class="fraco">(obrigatória)</span>' : ''}</span></label>
            ${fato ? '<span class="selo selo--alerta decl-proposta__selo">Confirme você mesmo</span>' : ''}
            <textarea rows="2" maxlength="2000" aria-label="${esc(d.titulo)}">${esc(d.texto)}</textarea>
          </div>`;
        }).join('');
        declConfirmouMarcar = false;
        let aberto = false;
        try { aberto = localStorage.getItem(chaveDecl()) === '1'; } catch { /* nada */ }
        abrirDeclaracoes(aberto, false);
        atualizarResumoDecl();
      };
      // Um ouvinte só (delegação) para todas as caixas.
      LH.ao(raiz, 'change', '#declaracoes input[type=checkbox]', (e, t) => { t.closest('[data-decl]')?.classList.remove('decl-proposta__item--pendente'); atualizarResumoDecl(); });
      /** Marca/desmarca nas caixas, de uma vez, conforme a lista nova (sem redesenhar). */
      const aplicarDeclaracoes = (lista) => {
        const porId = new Map(lista.map((d) => [d.id, d.ativo]));
        raiz.querySelectorAll('#declaracoes [data-decl]').forEach((el) => { const c = el.querySelector('input[type=checkbox]'); const v = porId.get(el.dataset.decl); if (typeof v === 'boolean' && c.checked !== v) c.checked = v; });
        sujo = true;
        atualizarResumoDecl();
      };
      const marcarTodasDecl = async () => {
        if (!declConfirmouMarcar && !(await LH.confirmar('Marcar as declarações gerais', 'Você está declarando, em nome da empresa, que estas afirmações são verdadeiras. Confirme que revisou.', 'Confirmar'))) return;
        declConfirmouMarcar = true;
        aplicarDeclaracoes(regras.marcarGerais(lerDeclaracoesTela()));
      };
      const desmarcarTodasDecl = async () => {
        const r = regras.resumoDeclaracoes(lerDeclaracoesTela());
        if (r.fatoMarcadas && !(await LH.confirmar('Desmarcar todas', `Isso desmarca também ${r.fatoMarcadas} declaração(ões) que você confirmou uma a uma (fatos da empresa). Desmarcar todas?`, 'Desmarcar todas', true))) return;
        aplicarDeclaracoes(regras.desmarcarTodas(lerDeclaracoesTela()));
      };
      /** Antes de salvar/gerar/enviar: obrigatória sem marcar -> abre o bloco, rola até a 1ª e destaca. Devolve true se pode seguir. */
      const declaracoesOk = () => {
        const r = atualizarResumoDecl();
        if (!r.pendentes.length) return true;
        abrirDeclaracoes(true);
        raiz.querySelectorAll('#declaracoes [data-decl]').forEach((el) => el.classList.toggle('decl-proposta__item--pendente', r.pendentes.includes(el.dataset.decl)));
        const primeira = raiz.querySelector(`#declaracoes [data-decl="${r.pendentes[0]}"]`);
        primeira?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
        primeira?.querySelector('input[type=checkbox]')?.focus({ preventScroll: true });
        LH.aviso(`Marque as declarações obrigatórias (${r.pendentes.length} pendente${r.pendentes.length > 1 ? 's' : ''}). Nada foi salvo.`, 'alerta');
        return false;
      };
      // Banco: com "cadastro", os campos mostram os dados da empresa (só leitura).
      const lerBanco = () => ({ ...Object.fromEntries(CAMPOS_BANCO.map((k) => [k, form[k].value.trim()])), ...(form.pixTipo.value ? {} : { pix: '' }) });
      let bancoDigitado = null; // volta ao alternar cadastro/proposta
      const mostrarBanco = (salvo = null) => {
        const e = empresaForm();
        const daProposta = form.bancoOrigem.value === 'proposta';
        const fonte = daProposta ? salvo || bancoDigitado : e;
        const valores = fonte && bancoDe({}, fonte);
        for (const k of CAMPOS_BANCO) {
          if (form[k].tagName === 'SELECT') form[k].disabled = !daProposta; else form[k].readOnly = !daProposta;
          if (valores) form[k].value = valores[k];
        }
        form.pix.readOnly = !daProposta || !form.pixTipo.value;
        raiz.querySelector('#banco-nota').innerHTML = daProposta ? 'Estes dados valem só para esta proposta; o cadastro da empresa não muda.'
          : (e.banco ? 'Dados do cadastro da empresa.' : `${icone('info')} A empresa não tem dados bancários. <a href="#/empresa">Cadastre</a> ou escolha "Informar outros".`);
      };
      // Fechamento: preenche com o cadastro (ao trocar de empresa ou numa proposta nova).
      const preencherFechamento = (f = null) => {
        const e = empresaForm();
        const v = fechamentoDe({ extras: { fechamento: f || {} } }, e);
        form.fimCidade.value = v.cidade; form.fimData.value = v.data; form.fimRepresentante.value = v.representante;
        form.fimRg.value = v.rg; form.fimCpf.value = v.cpf; form.fimCargo.value = v.cargo;
      };
      const mostrarEmpresa = () => {
        const e = empresaForm();
        if (!empresas.length && !foto) {
          raiz.querySelector('#empresa-resumo').innerHTML = `<span class="nota nota--alerta empresa-proposta__vazia">${icone('alerta')} Nenhuma empresa cadastrada nesta conta. <a class="btn btn--primario btn--pequeno" href="#/empresa">Cadastrar a empresa</a> Os dados (CNPJ, endereço, banco e responsável) entram sozinhos na proposta.</span>`;
          return;
        }
        raiz.querySelector('#empresa-resumo').innerHTML = e.cnpj
          ? `${esc(LH.cnpj.mascara(e.cnpj))}${e.banco ? ` · banco ${esc(e.banco)} ag. ${esc(e.agencia)} ${esc(bancoDe({}, e).tipoConta.toLowerCase())} ${esc(e.conta)}` : ' · <a href="#/empresa">cadastre os dados bancários</a>'}`
          : `${icone('info')} <a href="#/empresa">Complete os dados da empresa</a>: eles entram na proposta.`;
        if (foto && form.empresaId.value === String(foto.id)) {
          const noCadastro = empresas.some((x) => String(x.id) === String(foto.id));
          raiz.querySelector('#empresa-resumo').innerHTML += `<br>Dados congelados quando a proposta foi salva.${noCadastro ? ' <button type="button" class="link-botao" data-acao="atualizar-empresa">Atualizar com o cadastro</button>' : ''}`;
        }
      };

      // Empresas da conta (a ativa vem marcada).
      let empresas = LH.repo.empresas?.() || [];
      const listarEmpresas = (escolhida) => { form.empresaId.innerHTML = empresas.length
        ? LH.opcoes(empresas.map((e) => [e.id, `${e.razao || 'Empresa sem nome'}${e.cnpj ? ` · ${LH.cnpj.mascara(e.cnpj)}` : ''}`]), escolhida)
        : '<option value="">Nenhuma empresa cadastrada</option>';
        // Pessoa física: proposta no CPF de quem entra no gov.br (Compras.gov.br), sem empresa.
        form.empresaId.add(new Option('Pessoa física (meu CPF, login gov.br)', 'pf'));
        if (escolhida === 'pf') form.empresaId.value = 'pf'; };
      listarEmpresas(LH.repo.empresaAtualId?.() || '');
      /** Troca nos campos da assinatura só o que não foi ajustado à mão. */
      const renovarFechamento = (antes) => {
        const f = regras.atualizarFechamento({ cidade: form.fimCidade.value, representante: form.fimRepresentante.value, rg: form.fimRg.value, cpf: form.fimCpf.value, cargo: form.fimCargo.value }, antes, empresaForm());
        form.fimCidade.value = f.cidade; form.fimRepresentante.value = f.representante; form.fimRg.value = f.rg; form.fimCpf.value = f.cpf; form.fimCargo.value = f.cargo;
      };
      /** Relê o cadastro. A proposta salva continua com os dados congelados. */
      const recarregarEmpresas = async () => {
        const antes = empresaForm();
        if (!(await LH.repo.atualizarEmpresas()) || !form.isConnected) return;
        empresas = LH.repo.empresas();
        const id = form.empresaId.value;
        listarEmpresas(id || (atual ? '' : LH.repo.empresaAtualId() || ''));
        if (id && id !== 'pf' && !empresas.some((e) => String(e.id) === id)) {
          if (foto && String(foto.id) === id) form.empresaId.add(new Option(`${foto.razao} (dados salvos na proposta)`, id));
          else form.empresaId.add(new Option('Escolha a empresa', ''), 0);
          form.empresaId.value = foto && String(foto.id) === id ? id : '';
        } else if (!id && atual && !atual.extras?.pessoa_fisica) { form.empresaId.add(new Option('Escolha a empresa', ''), 0); form.empresaId.value = ''; }
        const depois = empresaForm();
        const mudou = JSON.stringify(regras.snapshotEmpresa(antes)) !== JSON.stringify(regras.snapshotEmpresa(depois));
        mostrarEmpresa();
        if (form.bancoOrigem.value === 'cadastro') mostrarBanco();
        if (!mudou) return;
        renovarFechamento(antes);
        if (raiz.querySelector('#previa').innerHTML) previa();
        LH.aviso('O cadastro da empresa mudou: os dados desta proposta foram atualizados. Confira.', 'info');
      };
      /** Antes de salvar ou baixar: rede lenta ou fora do ar não segura o botão. */
      const conferirCadastro = () => Promise.race([recarregarEmpresas().catch(() => {}), new Promise((r) => { setTimeout(r, 4000); })]);
      const aoVoltar = () => {
        if (!form.isConnected) return document.removeEventListener('visibilitychange', aoVoltar);
        if (document.visibilityState === 'visible' && pronto) recarregarEmpresas().catch(() => {});
      };
      document.addEventListener('visibilitychange', aoVoltar);
      form.empresaId.addEventListener('change', () => {
        mostrarEmpresa(); mostrarBanco(); preencherFechamento({ data: form.fimData.value });
        const meepp = raiz.querySelector('[data-decl="meepp"] input[type=checkbox]');
        if (meepp) meepp.checked = false; // outra empresa: precisa ser marcada de novo
      });
      for (const k of CAMPOS_BANCO) {
        form[k].addEventListener('input', () => {
          if (k === 'pixTipo') { form.pix.readOnly = !form.pixTipo.value; if (!form.pixTipo.value) form.pix.value = ''; }
          bancoDigitado = lerBanco();
        });
      }
      form.bancoOrigem.addEventListener('change', () => mostrarBanco());
      mostrarEmpresa();
      desenharDeclaracoes(declaracoesPadrao());
      mostrarPortal();
      mostrarBanco();
      preencherFechamento();

      // Busca a licitação pelo ID, nº de controle ou link do PNCP.
      const buscarCodigo = async () => {
        const codigo = form.codigo.value.trim();
        if (!codigo) return LH.aviso('Informe o ID, o nº de controle ou o link do PNCP.', 'alerta');
        status.textContent = 'Procurando a licitação...';
        try {
          const l = await LH.repo.licitacaoPorCodigo(codigo);
          if (!l) { status.textContent = 'Não achei essa licitação no Uso LicitaHub. Preencha os campos à mão.'; return; }
          if (!lista.some((x) => x.id === l.id)) {
            lista = [l, ...lista];
            form.licitacaoId.innerHTML = LH.opcoes(lista.map((x) => [x.id, `${x.numero} · ${x.objeto.slice(0, 70)}`]), l.id, 'Escolha a licitação');
          }
          usarLicitacao(l);
        } catch (e) { status.textContent = e.message; }
      };

      // Itens do edital (PNCP) da licitação escolhida.
      const importar = async () => {
        const id = Number(form.licitacaoId.value) || atual?.licitacaoId;
        if (!id) return LH.aviso('Escolha ou busque a licitação primeiro.', 'alerta');
        if (LH.repo.modo === 'demo') return LH.aviso('Na demonstração não há itens do governo. Entre com a sua conta.', 'alerta');
        const botao = raiz.querySelector('[data-acao=importar]');
        botao.disabled = true;
        const original = botao.innerHTML;
        botao.textContent = 'Lendo os itens no PNCP...';
        try {
          const { itens } = await LH.nuvem.api(`/api/licitacoes/${id}/itens`, { limiteMs: 50_000 });
          if (!itens?.length) return LH.aviso('O PNCP não tem itens publicados para esta licitação. Adicione à mão.', 'alerta');
          escolherItensDoEdital(itens, (marcados) => adicionarItens(marcados.map(itemDoEdital)));
        } catch (e) { LH.aviso(e.message, 'perigo'); } finally { botao.disabled = false; botao.innerHTML = original; }
      };

      // Planilha: arquivo .csv (Excel: "Salvar como CSV") ou células copiadas e coladas.
      const abrirPlanilha = () => {
        const fechar = LH.modal({
          titulo: 'Colar ou importar planilha de itens',
          html: `<p class="fraco">Copie as linhas no Excel/Google Planilhas e cole abaixo, ou escolha um arquivo .csv. Com cabeçalho, as colunas são reconhecidas pelo nome (Item, Descrição, Unid., Qtd., Valor unit., Marca). Sem cabeçalho, use esta ordem: <b>Item · Descrição · Unidade · Quantidade · Valor unitário · Marca</b>.</p>
            <label class="btn btn--pequeno" style="margin:6px 0">${icone('baixar')} Escolher arquivo .csv<input type="file" accept=".csv,.txt,text/csv,text/plain" data-planilha-arquivo hidden></label>
            <textarea data-planilha-texto rows="8" style="width:100%;font-family:monospace" placeholder="Item	Descrição	Unid.	Qtd.	Valor unit.	Marca"></textarea>
            <p class="fraco" data-planilha-resumo aria-live="polite"></p>`,
          acoes: [
            { rotulo: 'Cancelar', classe: 'btn--fantasma' },
            {
              rotulo: 'Adicionar à proposta', classe: 'btn--primario',
              acao: (f, fundo) => {
                const { itens } = regras.lerPlanilha(fundo.querySelector('[data-planilha-texto]').value);
                if (!itens.length) return LH.aviso('Não encontrei itens com descrição. Confira a planilha.', 'alerta');
                f();
                adicionarItens(itens);
              },
            },
          ],
        });
        const fundo = [...document.querySelectorAll('.modal-fundo')].at(-1);
        const texto = fundo.querySelector('[data-planilha-texto]');
        const resumir = () => {
          const { itens, ignoradas } = regras.lerPlanilha(texto.value);
          fundo.querySelector('[data-planilha-resumo]').textContent = texto.value.trim()
            ? `${itens.length} item(ns) reconhecido(s)${ignoradas ? `; ${ignoradas} linha(s) sem descrição ignorada(s)` : ''}.` : '';
        };
        texto.addEventListener('input', resumir);
        fundo.querySelector('[data-planilha-arquivo]').addEventListener('change', async (e) => {
          const arq = e.target.files[0];
          if (!arq) return;
          if (arq.size > 2_000_000) return LH.aviso('Arquivo grande demais (máx. 2 MB).', 'alerta');
          const bytes = new Uint8Array(await arq.arrayBuffer());
          // CSV do Excel costuma vir em Windows-1252; UTF-8 quando é válido.
          try { texto.value = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { texto.value = new TextDecoder('windows-1252').decode(bytes); }
          resumir();
        });
        return fechar;
      };

      // Carrega a proposta (ao editar) ou o próximo número, e as licitações do usuário.
      (async () => {
        try {
          await recarregarEmpresas().catch((e) => LH.aviso(e.message, 'alerta')); // sem conexão: segue com o que já tem
          if (p.id) {
            atual = await LH.repo.proposta(p.id);
            if (!atual) { LH.aviso('Proposta não encontrada.', 'alerta'); return LH.ir('proposta/minhas'); }
            numero = atual.numero;
            form.validade.value = atual.validade;
            form.prazo.value = atual.prazo;
            form.pagamento.value = atual.pagamento;
            form.observacoes.value = atual.observacoes;
            await escolherPortal(portalDe(atual));
            if (form.linkProcesso) form.linkProcesso.value = atual.extras?.linkProcesso || '';
            foto = atual.extras?.empresa?.razao ? atual.extras.empresa : null;
            const idEmpresa = String(foto?.id || atual.empresaId || '');
            // Empresa excluída do cadastro: continua na proposta, com os dados salvos.
            if (foto && !empresas.some((e) => String(e.id) === idEmpresa)) {
              form.empresaId.add(new Option(`${foto.razao} (dados salvos na proposta)`, idEmpresa));
            }
            if (atual.extras?.pessoa_fisica) form.empresaId.value = 'pf';
            else {
              if (!idEmpresa) form.empresaId.add(new Option('Escolha a empresa', ''), 0);
              form.empresaId.value = idEmpresa;
            }
            mostrarEmpresa();
            desenharDeclaracoes(declaracoesDe(atual));
            form.bancoOrigem.value = atual.extras?.banco?.origem === 'proposta' ? 'proposta' : 'cadastro';
            if (atual.extras?.banco?.origem === 'proposta') bancoDigitado = atual.extras.banco;
            mostrarBanco(atual.extras?.banco);
            preencherFechamento(atual.extras?.fechamento);
            if (atual.itens?.length) corpo.innerHTML = atual.itens.map(linhaItem).join('');
            raiz.querySelector('h1').textContent = `Proposta ${atual.numero}`;
          } else {
            numero = '';
          }
          pronto = true;
          raiz.querySelector('#numero-proposta').textContent = numero || NUMERO_PENDENTE;
          recalcular();
          const escolhida = Number(atual?.licitacaoId || p.licitacao) || null;
          lista = await LH.repo.licitacoesDoUsuario();
          if (escolhida && !lista.some((l) => l.id === escolhida)) lista = [...(await LH.repo.licitacoes([escolhida])), ...lista];
          form.licitacaoId.innerHTML = LH.opcoes(lista.map((l) => [l.id, `${l.numero} · ${l.objeto.slice(0, 70)}`]), escolhida || '',
            lista.length ? 'Escolha a licitação' : 'Nenhuma favorita: busque pelo ID ao lado');
          if (atual?.licitacao) preencherLicitacao({ ...cabecalhoDe(LH.licitacaoEmCache(escolhida)), ...atual.licitacao });
          else if (escolhida) usarLicitacao(LH.licitacaoEmCache(escolhida) || lista.find((l) => l.id === escolhida));
          // Veio da janela "Ver itens" com itens marcados.
          const pendente = LH.propostaPendente;
          if (!p.id && pendente?.realinhada && (Number(pendente.licitacaoId) || null) === escolhida && pendente.itens?.length) {
            // Veio de Resultados > "Gerar proposta realinhada": itens ganhos com o preço final.
            LH.propostaPendente = null;
            adicionarItens(pendente.itens);
            desenharDeclaracoes(declaracoesPadrao()); // nada marcado sozinho (nem a exequibilidade: é fato da empresa)
            if (!form.observacoes.value.trim()) form.observacoes.value = pendente.realinhada.observacao || '';
            const avisos = pendente.realinhada.avisos || [];
            raiz.querySelector('#realinhada-avisos')?.remove();
            form.insertAdjacentHTML('afterbegin', `<div id="realinhada-avisos" class="nota ${avisos.length ? 'nota--alerta' : ''} nao-imprimir">${icone(avisos.length ? 'alerta' : 'info')}
              <div><b>Proposta realinhada</b> (${pendente.realinhada.modo === 'lote' ? 'lote: redução proporcional' : 'por item: lance final'}). Confira os itens e preencha a marca onde faltar.
              ${avisos.length ? `<ul>${avisos.map((a) => `<li>${esc(a.texto)}</li>`).join('')}</ul>` : ''}</div></div>`);
            LH.aviso('Proposta realinhada pronta para conferir.', 'sucesso');
          } else if (!p.id && pendente && Number(pendente.licitacaoId) === escolhida && pendente.itens?.length) {
            LH.propostaPendente = null;
            adicionarItens(pendente.itens.map(itemDoEdital));
          }
        } catch (e) { LH.aviso(e.message, 'perigo'); }
      })();

      form.licitacaoId.addEventListener('change', () => {
        const id = Number(form.licitacaoId.value);
        if (id) usarLicitacao(LH.licitacaoEmCache(id) || lista.find((l) => l.id === id));
      });
      form.codigo.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); buscarCodigo(); } });
      corpo.addEventListener('input', recalcular);
      // Ao sair do campo, mostra como o número foi lido ("1.000" vira "1000").
      corpo.addEventListener('change', (e) => {
        if (!['quantidade', 'unitario', 'custo', 'minimo'].includes(e.target.name)) return;
        const n = regras.lerNumero(e.target.value);
        if (n) e.target.value = numeroTexto(n);
        else if (e.target.value.trim()) LH.aviso('Não entendi esse número. Use, por exemplo, 1.234,56.', 'alerta');
      });
      // Preço de referência: resultados homologados de itens parecidos (palavras principais da descrição).
      LH.ao(raiz, 'click', '[data-preco]', async (e, b) => {
        const tr = b.closest('tr');
        const descricao = tr.querySelector('[name=descricao]').value;
        const termo = LH.termos.grupos(descricao)[0]?.filter((w) => w.length >= 3 && !/^\d+$/.test(w)).slice(0, 3).join(' ') || '';
        if (!termo) return LH.aviso('Escreva a descrição do item primeiro.', 'alerta');
        const fechar = LH.modal({ titulo: `Preço de referência · ${termo}`, html: `<div data-precos>${LH.carregando('Consultando os resultados homologados...')}</div>` });
        const caixa = [...document.querySelectorAll('.modal-fundo [data-precos]')].at(-1);
        try {
          const uf = form.uf.value;
          const p = await LH.repo.mercadoPrecos(termo, { ufs: uf ? [uf] : [], unidade: tr.querySelector('[name=unidade]').value.trim() });
          const semFiltro = !p?.amostras && (uf || tr.querySelector('[name=unidade]').value.trim())
            ? await LH.repo.mercadoPrecos(termo) : null;
          caixa.innerHTML = `${semFiltro ? `<p class="fraco">Sem resultados em ${esc(uf || 'nesta unidade')}; mostrando o Brasil inteiro, todas as unidades.</p>` : ''}${LH.painelPrecos?.(semFiltro || p, termo) || ''}
            ${(semFiltro || p)?.preco_mediano ? `<div class="chips" style="margin-top:10px"><button type="button" class="btn btn--primario" data-usar-preco="${Number((semFiltro || p).preco_mediano)}">Usar a mediana (${fmt.moeda(Number((semFiltro || p).preco_mediano))}) neste item</button></div>` : ''}`;
          caixa.querySelector('[data-usar-preco]')?.addEventListener('click', (ev) => {
            tr.querySelector('[name=unitario]').value = Number(ev.currentTarget.dataset.usarPreco).toFixed(2).replace('.', ',');
            recalcular();
            fechar();
          });
        } catch (erro) { caixa.innerHTML = LH.erroHtml(erro); }
      });
      LH.ao(raiz, 'click', '[data-remover]', (e, b) => {
        if (corpo.rows.length === 1) return LH.aviso('A proposta precisa de pelo menos um item.', 'alerta');
        b.closest('tr').remove();
        recalcular();
      });
      LH.ao(raiz, 'click', '[data-acao]', (e, b) => {
        const acao = b.dataset.acao;
        if (acao === 'item') {
          corpo.insertAdjacentHTML('beforeend', linhaItem({}, corpo.rows.length));
          corpo.rows[corpo.rows.length - 1].querySelector('textarea').focus();
          recalcular();
        }
        if (acao === 'atualizar-empresa') {
          b.disabled = true;
          (async () => {
            try {
              await recarregarEmpresas();
              const antes = empresaForm();
              foto = null;
              mostrarEmpresa(); mostrarBanco(); renovarFechamento(antes);
              sujo = true;
              if (raiz.querySelector('#previa').innerHTML) previa();
              LH.aviso('Dados da empresa atualizados. Salve a proposta para guardar.', 'sucesso');
            } catch (erro) { b.disabled = false; LH.aviso(erro.message, 'perigo'); }
          })();
        }
        if (acao === 'exportar-planilha' && LH.dominio?.proposta) {
          const d = ler();
          if (!d.itens.some((i) => i.descricao)) { LH.aviso('Inclua os itens da proposta primeiro.', 'info'); return; }
          const url = URL.createObjectURL(new Blob([LH.dominio.proposta.exportarPropostaCsv(d)], { type: 'text/csv;charset=utf-8' }));
          const a = Object.assign(document.createElement('a'), { href: url, download: `proposta-${(numero || 'rascunho').replace(/[^\w-]+/g, '-')}.csv` });
          document.body.append(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
        if (acao === 'robo') enviarParaRobo(ler(), form.plataforma.value);
        if (acao === 'portal') enviarAoPortal();
        if (acao === 'catalogos') {
          const d = ler();
          LH.catalogosUI?.dossie({ itens: d.itens, titulo: `Proposta ${numero || ''}`.trim(), objeto: d.licitacao?.objeto || '' });
        }
        if (acao === 'buscar-licitacao') buscarCodigo();
        // Restaurar só troca os TEXTOS; as marcações ficam como estão.
        if (acao === 'decl-padrao') { const marcadas = new Map(lerDeclaracoesTela().map((d) => [d.id, d.ativo])); desenharDeclaracoes(declaracoesPadrao().map((d) => ({ ...d, ativo: !!marcadas.get(d.id) }))); abrirDeclaracoes(true); }
        if (acao === 'decl-toggle') abrirDeclaracoes(raiz.querySelector('#decl-bloco').dataset.aberto !== '1');
        if (acao === 'decl-marcar') marcarTodasDecl();
        if (acao === 'decl-desmarcar') desmarcarTodasDecl();

        if (acao === 'importar') importar();
        if (acao === 'planilha') abrirPlanilha();
        if (acao === 'previa') previa().scrollIntoView({ behavior: 'smooth' });
        if (acao === 'pdf' || acao === 'word') gerar(acao);
      });
      const validadeValida = (proposta) => {
        if (regras.validadeOk(proposta.validade)) return true;
        LH.aviso('A validade da proposta deve ser um número inteiro de 1 a 365 dias.', 'alerta');
        form.validade.focus();
        return false;
      };
      const gerar = umaVez(async (acao) => {
        if (aindaNao() || !form.reportValidity()) return;
        if (!declaracoesOk()) return;
        await conferirCadastro();
        const proposta = ler();
        if (!validadeValida(proposta)) return;
        if (!proposta.total) return LH.aviso('Preencha a quantidade e o valor unitário dos itens.', 'alerta');
        if (!(await conferirPendencias(proposta, 'Baixar mesmo assim'))) return;
        try { proposta.numero = await garantirNumero(); } catch (erro) { return LH.aviso(erro.message, 'perigo'); }
        if (!atual || sujo) LH.aviso('O arquivo não fica guardado aqui: clique em "Salvar proposta" para registrar esta versão.', 'info');
        proposta.logoSrc = logoAtual = await logoPortal(form.plataforma.value);
        if (acao === 'word') return baixarWord(proposta);
        previa();
        await Promise.all([...raiz.querySelectorAll('#previa img')].map((i) => i.decode().catch(() => {}))); // logo pronto antes de imprimir
        // 5c: PDF direto pelo servidor (PROPOSTA_PDF_DIRETO); desligado ou com falha -> impressão de sempre.
        if (await baixarPdfDireto(proposta, raiz.querySelector('#previa'))) return;
        const titulo = document.title;
        document.title = `Proposta ${proposta.numero}`; // nome sugerido do arquivo PDF
        imprimindo = true;
        window.print();
        imprimindo = false;
        setTimeout(() => { document.title = titulo; }, 1000);
      });
      form.addEventListener('submit', (e) => { e.preventDefault(); salvar(); });
      const salvar = umaVez(async () => {
        if (aindaNao()) return;
        if (!declaracoesOk()) return;
        await conferirCadastro();
        const proposta = ler();
        if (!validadeValida(proposta)) return;
        if (!proposta.total) return LH.aviso('Preencha a quantidade e o valor unitário dos itens.', 'alerta');
        if (!(await conferirPendencias(proposta, 'Salvar mesmo assim'))) return;
        // Pós-83/2026: nunca troca o proponente salvo (empresa <-> CPF) sem a pessoa confirmar.
        const troca = regras.mudancaDeProponente(atual, proposta);
        if (troca && !(await LH.confirmar('Proponente diferente do salvo', `${troca} Salvar com o proponente da tela?`, 'Sim, trocar o proponente', true))) return LH.aviso('Nada salvo: o proponente continua o da proposta salva.', 'info');
        const botao = form.querySelector('[type=submit]');
        botao.disabled = true;
        try {
          proposta.numero = await garantirNumero();
          sujo = false; // o que for digitado durante o salvamento volta a marcar
          const id = await LH.repo.salvarProposta(proposta);
          atual = { ...proposta, id };
          foto = proposta.extras.empresa?.razao ? proposta.extras.empresa : null; // pessoa física: sem empresa
          mostrarEmpresa();
          LH.aviso(`Proposta ${proposta.numero} salva em "Minhas propostas".`, 'sucesso');
        } catch (erro) { sujo = true; LH.aviso(erro.message, 'perigo'); }
        botao.disabled = false;
      });
    },
  };

  // --- Minhas propostas ----------------------------------------------------------
  LH.vistas['proposta/minhas'] = {
    titulo: 'Minhas propostas',
    trilha: 'Gerador de proposta',
    render: () => `
      ${LH.cabecalho({
        titulo: 'Minhas propostas',
        texto: 'Propostas salvas, com a situação de cada uma.',
        acoes: `<a class="btn btn--primario" href="#/proposta/criar">${icone('mais')} Criar proposta</a>`,
      })}
      <section class="card spot">
        <div class="tabela-rolagem">
          <table class="tabela">
            <thead><tr><th>Número</th><th>Licitação</th><th>Criada em</th><th>Situação</th><th class="numero">Valor</th><th></th></tr></thead>
            <tbody id="propostas"><tr><td colspan="6">${LH.carregando()}</td></tr></tbody>
          </table>
        </div>
      </section>`,
    montar(raiz) {
      let lista = [];
      const desenhar = async () => {
        try {
          lista = await LH.repo.propostas();
        } catch (e) {
          raiz.querySelector('#propostas').innerHTML = `<tr><td colspan="6">${LH.erroHtml(e)}</td></tr>`;
          return;
        }
        raiz.querySelector('#propostas').innerHTML = lista.length ? lista.map((p) => {
          const l = licitacaoDe(p);
          return `
          <tr>
            <td><strong>${esc(p.numero)}</strong></td>
            <td>${l ? `${esc(l.objeto.slice(0, 60))}…<br><span class="fraco">${esc(l.orgao)}</span>` : '—'}</td>
            <td>${fmt.data(p.criada)}</td>
            <td><select data-status="${esc(p.id)}" aria-label="Situação da proposta ${esc(p.numero)}" style="min-width:140px">${LH.opcoes(STATUS, p.status)}</select></td>
            <td class="numero">${p.total ? fmt.moeda(p.total) : '—'}</td>
            <td style="white-space:nowrap">
              <a class="btn btn--pequeno" href="#/proposta/criar?id=${encodeURIComponent(p.id)}">${icone('lapis')} Abrir</a>
              <button class="btn-icone btn-icone--pequeno" type="button" data-duplicar="${esc(p.id)}" aria-label="Duplicar">${icone('copiar')}</button>
              <button class="btn-icone btn-icone--pequeno" type="button" data-excluir="${esc(p.id)}" aria-label="Excluir">${icone('lixeira')}</button>
            </td>
          </tr>`;
        }).join('') : `<tr><td colspan="6">${LH.vazio('arquivo', 'Nenhuma proposta ainda', '', '<a class="btn btn--primario" href="#/proposta/criar">Criar a primeira</a>')}</td></tr>`;
      };
      LH.ao(raiz, 'change', '[data-status]', async (e, s) => {
        try {
          await LH.repo.mudarStatusProposta(s.dataset.status, s.value);
          LH.aviso('Situação atualizada.', 'sucesso');
        } catch (erro) { LH.aviso(erro.message, 'perigo'); }
      });
      LH.ao(raiz, 'click', '[data-duplicar]', async (e, b) => {
        try {
          const original = await LH.repo.proposta(b.dataset.duplicar);
          if (!original) throw new Error('Proposta não encontrada.');
          await LH.repo.atualizarEmpresas();
          const copia = regras.duplicar(original, { numero: await LH.repo.proximoNumeroProposta(), hoje: LH.datas.hoje(), empresas: LH.repo.empresas() });
          await LH.repo.salvarProposta({ ...copia, total: totalProposta(copia.itens) });
          LH.aviso('Proposta duplicada.', 'sucesso');
          desenhar();
        } catch (erro) { LH.aviso(erro.message, 'perigo'); }
      });
      LH.ao(raiz, 'click', '[data-excluir]', async (e, b) => {
        if (!(await LH.confirmar('Excluir proposta', 'A proposta será apagada.', 'Excluir', true))) return;
        try {
          await LH.repo.removerProposta(b.dataset.excluir);
          desenhar();
        } catch (erro) { LH.aviso(erro.message, 'perigo'); }
      });
      desenhar();
    },
  };

  // --- Gerador de declarações ---------------------------------------------------------
  const MODELOS = regras.LEGAIS.map((d) => ({ ...d, texto: (x) => regras.textoLegal(d, 'DECLARA', x.porte) }));

  LH.vistas.declaracoes = {
    titulo: 'Gerador de declarações',
    render: () => {
      const e = empresa();
      return `
      ${LH.cabecalho({
        titulo: 'Gerador de declarações',
        texto: 'Modelos de declaração conforme a Lei nº 14.133/2021, preenchidos com os dados da sua empresa.',
      })}
      <div class="grade grade--lateral">
        <section class="grade" style="align-content:start">
          <div class="card spot">
            <div class="card__titulo"><h2>${icone('arquivoCheck')} Modelo</h2></div>
            <div class="lista" role="radiogroup" aria-label="Modelo de declaração">
              ${MODELOS.map((m, i) => `
                <label class="lista__item" style="cursor:pointer">
                  <input type="radio" name="modelo" value="${m.id}" ${i ? '' : 'checked'} style="accent-color:var(--azul)">
                  <span class="lista__texto"><strong style="white-space:normal">${esc(m.titulo)}</strong><span>${esc(m.ref)}</span></span>
                </label>`).join('')}
            </div>
          </div>
        </section>
        <form class="card spot form" id="form-decl" autocomplete="off">
          <div class="card__titulo"><h2>${icone('lapis')} Dados</h2></div>
          <div class="form__linha">
            <label class="campo"><span class="campo__rotulo">Razão social</span><input name="razao" value="${esc(e.razao)}"></label>
            <label class="campo"><span class="campo__rotulo">CNPJ</span><input name="cnpj" value="${esc(e.cnpj ? LH.cnpj.mascara(e.cnpj) : '')}" placeholder="00.000.000/0000-00"></label>
          </div>
          <div class="form__linha">
            <label class="campo"><span class="campo__rotulo">Representante legal</span><input name="rep" value="${esc(e.representante)}"></label>
            <label class="campo"><span class="campo__rotulo">CPF do representante</span><input name="cpf" value="${esc(e.cpfRepresentante)}"></label>
            <label class="campo"><span class="campo__rotulo">Cargo</span><input name="cargo" value="${esc(e.cargo)}"></label>
          </div>
          <div class="form__linha">
            <label class="campo"><span class="campo__rotulo">Órgão</span><input name="orgao" placeholder="ex.: Prefeitura Municipal de Campinas"></label>
            <label class="campo"><span class="campo__rotulo">Licitação</span><input name="edital" placeholder="ex.: Pregão Eletrônico nº 90010/2026"></label>
          </div>
          <div class="form__linha">
            <label class="campo"><span class="campo__rotulo">Cidade</span><input name="cidade" value="${esc(e.cidade)}"></label>
            <label class="campo"><span class="campo__rotulo">Data</span><input type="date" name="data" value="${LH.datas.hoje()}"></label>
            <label class="campo"><span class="campo__rotulo">Porte</span><select name="porte">${LH.opcoes([['ME', 'Microempresa (ME)'], ['EPP', 'Empresa de pequeno porte (EPP)'], ['Demais', 'Demais']], e.porte)}</select></label>
          </div>
          <div class="card__rodape">
            <button class="btn" type="button" data-acao="copiar">${icone('copiar')} Copiar texto</button>
            <button class="btn btn--primario" type="button" data-acao="imprimir">${icone('impressora')} Imprimir / PDF</button>
          </div>
        </form>
      </div>
      <p class="nota nao-imprimir" style="margin-top:18px">${icone('info')} Modelos de referência. Se o edital trouxer um modelo próprio, use o do edital.</p>
      <section class="area-impressao" id="decl-previa" style="margin-top:18px"></section>`;
    },
    montar(raiz) {
      const form = raiz.querySelector('#form-decl');
      const dados = () => {
        const d = Object.fromEntries(new FormData(form));
        const ou = (v, alt) => (String(v || '').trim() ? String(v).trim() : alt);
        return {
          razao: ou(d.razao, '[RAZÃO SOCIAL]'), cnpj: ou(d.cnpj, '[CNPJ]'), rep: ou(d.rep, '[REPRESENTANTE LEGAL]'),
          cpf: ou(d.cpf, '[CPF]'), cargo: ou(d.cargo, '[CARGO]'), orgao: ou(d.orgao, '[ÓRGÃO]'),
          edital: ou(d.edital, '[LICITAÇÃO]'), cidade: ou(d.cidade, '[CIDADE]'), data: d.data || LH.datas.hoje(), porte: d.porte,
        };
      };
      const modelo = () => MODELOS.find((m) => m.id === raiz.querySelector('[name=modelo]:checked').value);
      const textoPuro = () => {
        const d = dados();
        const m = modelo();
        return `DECLARAÇÃO — ${m.titulo.toUpperCase()}\n(${m.ref})\n\n${d.orgao}\nRef.: ${d.edital}\n\n`
          + `A empresa ${d.razao}, inscrita no CNPJ sob o nº ${d.cnpj}, por intermédio de seu representante legal, ${d.rep}, CPF nº ${d.cpf}, ${m.texto(d)}\n\n`
          + `${d.cidade}, ${fmt.dataLonga(d.data)}.\n\n______________________________\n${d.rep}\n${d.cargo} · ${d.razao}`;
      };
      const desenhar = () => {
        const d = dados();
        const m = modelo();
        raiz.querySelector('#decl-previa').innerHTML = `
          <div class="folha">
            <h2>DECLARAÇÃO</h2>
            <p class="fraco" style="text-align:center">${esc(m.titulo)} · ${esc(m.ref)}</p>
            <p style="margin-top:18px">Ao(À) <strong>${esc(d.orgao)}</strong><br>Ref.: ${esc(d.edital)}</p>
            <p style="margin-top:18px;text-align:justify">A empresa <strong>${esc(d.razao)}</strong>, inscrita no CNPJ sob o nº ${esc(d.cnpj)}, por intermédio de seu representante legal, ${esc(d.rep)}, CPF nº ${esc(d.cpf)}, ${esc(m.texto(d))}</p>
            <p style="margin-top:18px">${esc(d.cidade)}, ${esc(fmt.dataLonga(d.data))}.</p>
            <div class="folha__assinatura"><span></span>${esc(d.rep)}<br>${esc(d.cargo)} · ${esc(d.razao)}</div>
          </div>`;
      };
      raiz.addEventListener('input', desenhar);
      raiz.addEventListener('change', desenhar);
      LH.ao(raiz, 'click', '[data-acao]', async (e, b) => {
        if (b.dataset.acao === 'imprimir') { desenhar(); window.print(); }
        if (b.dataset.acao === 'copiar') {
          try { await navigator.clipboard.writeText(textoPuro()); LH.aviso('Texto copiado.', 'sucesso'); } catch { LH.aviso('Não consegui copiar. Selecione o texto da prévia.', 'alerta'); }
        }
      });
      desenhar();
    },
  };
})();
