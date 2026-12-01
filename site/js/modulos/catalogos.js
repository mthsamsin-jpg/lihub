/* =============================================================================
   Uso LicitaHub · Biblioteca de catálogos (Fase 2 · Parte 7)
   - Seção "Catálogos de produtos" no Gestor de documentos: enviar uma vez,
     buscar, abrir e excluir.
   - Dossiê no Gerador de proposta: catálogo sugerido para cada item (marca +
     descrição), troca manual e página para imprimir/salvar em PDF (capa, índice
     e as imagens). Catálogos em PDF saem como arquivos separados, com link no índice.
   Regras em js/dominio/catalogos.js. Sem dependência nova.
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  const { esc, icone } = LH;
  const C = () => LH.dominio.catalogos;
  const MAX_BYTES = 10 * 1024 * 1024;

  /** Formulário de envio. Resolve true quando salvou. */
  function enviarCatalogo(pre = {}) {
    return new Promise((ok) => {
      let feito = false;
      const fim = (v) => { if (!feito) { feito = true; ok(v); } };
      LH.modal({
        titulo: 'Enviar catálogo',
        html: `<form id="form-catalogo" class="form" autocomplete="off">
          <label class="campo"><span class="campo__rotulo">Marca / fabricante</span><input name="marca" maxlength="90" value="${esc(pre.marca || '')}" placeholder="ex.: Chamex"></label>
          <label class="campo"><span class="campo__rotulo">Produto / modelo</span><input name="produto" maxlength="90" value="${esc(pre.produto || '')}" placeholder="ex.: Papel A4 75 g, resma 500 folhas"></label>
          <label class="campo"><span class="campo__rotulo">Arquivo (PDF, PNG ou JPG até 10 MB)</span><input name="arquivo" type="file" accept="application/pdf,image/png,image/jpeg" required></label>
          <p class="fraco">Guardado uma vez na pasta <b>catálogos</b> da sua empresa e sugerido sozinho nos próximos itens com a mesma marca ou produto.</p>
        </form>`,
        acoes: [
          { rotulo: 'Cancelar', classe: 'btn--fantasma', acao: (fechar) => { fechar(); fim(false); } },
          {
            rotulo: 'Salvar catálogo', classe: 'btn--primario',
            acao: async (fechar, janela) => {
              const f = janela.querySelector('#form-catalogo');
              const arquivo = f.arquivo.files[0];
              try {
                const nome = C().nomeCatalogo({ marca: f.marca.value, produto: f.produto.value });
                if (!arquivo) throw new Error('Escolha o arquivo do catálogo.');
                if (arquivo.size > MAX_BYTES) throw new Error('O arquivo passa de 10 MB.');
                if (!/^(application\/pdf|image\/png|image\/jpeg)$/.test(arquivo.type)) throw new Error('Use PDF, PNG ou JPG.');
                janela.querySelector('.btn--primario').disabled = true;
                await LH.repo.salvarCatalogo(nome, arquivo);
                fechar();
                LH.aviso(LH.repo.modo === 'demo' ? 'Catálogo cadastrado (na demonstração o arquivo não fica guardado).' : 'Catálogo guardado.', 'sucesso');
                fim(true);
              } catch (erro) {
                janela.querySelector('.btn--primario').disabled = false;
                if (erro.codigo === 'sem_empresa') { fechar(); fim(false); LH.ir('crm/empresa'); }
                LH.aviso(erro.message, 'alerta');
              }
            },
          },
        ],
      });
    });
  }

  async function abrir(cat) {
    const janela = window.open('', '_blank');
    if (janela) janela.opener = null;
    try {
      const url = await LH.repo.abrirArquivo(cat);
      if (janela) janela.location.href = url; else window.location.href = url;
    } catch (erro) { janela?.close(); LH.aviso(erro.message, 'perigo'); }
  }

  // --- Seção no Gestor de documentos ---------------------------------------------------
  function secao(el) {
    if (!el || !C()) return;
    let lista = [];
    let q = '';
    const desenhar = async () => {
      let r;
      try { r = await LH.repo.catalogos(); } catch (e) { el.innerHTML = LH.erroHtml(e); return; }
      lista = r.lista || [];
      const n = LH.dominio.util.normalizarTexto(q);
      const vis = lista.filter((c) => !n || LH.dominio.util.normalizarTexto(c.nome).includes(n));
      el.innerHTML = `
        <div class="card__titulo"><h2>${icone('pasta')} Catálogos de produtos</h2>
          <button class="btn btn--pequeno btn--primario" type="button" data-cat-novo ${r.semEmpresa ? 'disabled' : ''}>${icone('enviar')} Enviar catálogo</button></div>
        <p class="fraco">Envie o catálogo do fabricante uma vez: o Gerador de proposta sugere o catálogo certo para cada item pela marca e pela descrição.</p>
        ${lista.length > 6 ? `<input type="search" class="campo" data-cat-busca value="${esc(q)}" placeholder="Buscar por marca ou produto" style="margin:8px 0;width:100%">` : ''}
        ${r.semEmpresa ? LH.vazio('predio', 'Cadastre a sua empresa primeiro', 'Os catálogos ficam guardados por empresa.') : vis.length ? `<ul class="lista cat-lista">${vis.map((c) => {
          const { marca, produto } = C().lerNomeCatalogo(c.nome);
          return `<li><span class="lista__icone">${icone(C().ehImagem(c) ? 'arquivo' : 'pasta')}</span>
            <div class="lista__texto"><strong>${esc(produto || marca)}</strong><span>${esc(marca || 'Sem marca')}${c.arquivo ? ` · ${esc(c.arquivo.slice(0, 40))}` : ''}</span></div>
            ${c.arquivoPath ? `<button class="btn btn--pequeno" type="button" data-cat-abrir="${esc(c.id)}">${icone('olho')} Abrir</button>` : ''}
            <button class="btn-icone btn-icone--pequeno" type="button" data-cat-excluir="${esc(c.id)}" aria-label="Excluir catálogo ${esc(c.nome)}">${icone('lixeira')}</button></li>`;
        }).join('')}</ul>` : `<p class="fraco">${lista.length ? 'Nenhum catálogo com esse nome.' : 'Nenhum catálogo ainda.'}</p>`}`;
    };
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-cat-novo')) { if (await enviarCatalogo()) desenhar(); }
      if (b.dataset.catAbrir) abrir(lista.find((c) => String(c.id) === b.dataset.catAbrir));
      if (b.dataset.catExcluir) {
        if (!(await LH.confirmar('Excluir catálogo', 'O catálogo e o arquivo dele são apagados.', 'Excluir', true))) return;
        try { await LH.repo.removerDocumento(lista.find((c) => String(c.id) === b.dataset.catExcluir)); desenhar(); } catch (erro) { LH.aviso(erro.message, 'perigo'); }
      }
    });
    // Busca: redesenha e devolve o foco ao campo (o HTML é recriado).
    const buscar = async () => {
      await desenhar();
      const campo = el.querySelector('[data-cat-busca]');
      if (campo) { campo.focus(); campo.setSelectionRange(campo.value.length, campo.value.length); }
    };
    const atrasado = LH.atrasar ? LH.atrasar(buscar, 250) : buscar;
    el.addEventListener('input', (e) => { if (e.target.matches('[data-cat-busca]')) { q = e.target.value; atrasado(); } });
    desenhar();
  }

  // --- Dossiê de catálogos da proposta -------------------------------------------------
  function paginaDossie({ titulo, objeto, empresa, linhas, usados, urls }) {
    const linhaHtml = (l) => {
      const c = l.catalogo;
      const nome = c ? C().lerNomeCatalogo(c.nome) : null;
      const link = c && urls.get(String(c.id)) && !C().ehImagem(c) ? ` · <a href="${esc(urls.get(String(c.id)))}" target="_blank" rel="noopener noreferrer">abrir PDF</a>` : '';
      return `<tr><td>${esc(l.item.numero)}</td><td>${esc(l.item.descricao)}</td><td>${esc(l.item.marca || '—')}</td>
        <td>${c ? `${esc(nome.marca ? `${nome.marca} · ` : '')}${esc(nome.produto)}${link}` : '<b>Sem catálogo</b>'}</td></tr>`;
    };
    const imagens = usados.filter((c) => C().ehImagem(c) && urls.get(String(c.id)));
    return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)} · catálogos</title>
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <style>body{font:11pt/1.45 system-ui,Segoe UI,Arial,sans-serif;color:#111;margin:24px}h1{font-size:16pt;margin:0 0 4px}
      table{width:100%;border-collapse:collapse;margin-top:12px}th,td{border:1px solid #bbb;padding:6px;text-align:left;vertical-align:top;font-size:9.5pt}
      th{background:#f1f5f9}.cat{page-break-before:always}.cat h2{font-size:12pt}.cat img{max-width:100%;max-height:24cm}
      .barra{margin:12px 0}.barra button{font:inherit;padding:6px 14px}.nota{color:#555;font-size:9pt}@media print{.barra{display:none}}</style></head><body>
      <div class="barra"><button onclick="print()">Imprimir / Salvar em PDF</button></div>
      <h1>Catálogos dos produtos ofertados</h1>
      <p>${esc(titulo)}${objeto ? ` · ${esc(objeto)}` : ''}${empresa ? `<br>${esc(empresa)}` : ''}</p>
      <table><thead><tr><th>Item</th><th>Descrição</th><th>Marca</th><th>Catálogo</th></tr></thead><tbody>${linhas.map(linhaHtml).join('')}</tbody></table>
      <p class="nota">Catálogos em PDF são anexados como arquivos separados (links acima, válidos por 1 hora). Confira se o edital pede outro formato.</p>
      ${imagens.map((c) => `<section class="cat"><h2>${esc(c.nome)}</h2><img src="${esc(urls.get(String(c.id)))}" alt="${esc(c.nome)}"></section>`).join('')}
      </body></html>`;
  }

  /** Janela: catálogo por item (sugerido, trocar, enviar novo) e gerar o dossiê. */
  async function dossie({ itens, titulo = 'Proposta', objeto = '' }) {
    if (!C()) return;
    const validos = (itens || []).filter((i) => String(i.descricao || '').trim());
    if (!validos.length) { LH.aviso('Inclua os itens da proposta primeiro.', 'info'); return; }
    LH.modal({ titulo: 'Catálogos dos itens', html: `<div data-dossie>${LH.carregando('Procurando os catálogos...')}</div>`, acoes: [{ rotulo: 'Fechar' }] });
    const caixa = [...document.querySelectorAll('[data-dossie]')].at(-1);
    caixa.closest('.modal')?.classList.add('modal--largo');
    const escolhas = {};
    let catalogos = [];
    const desenhar = async () => {
      try { catalogos = (await LH.repo.catalogos()).lista || []; } catch (e) { caixa.innerHTML = LH.erroHtml(e); return; }
      const d = C().montarDossie(validos, catalogos, escolhas);
      caixa.innerHTML = `
        <p class="fraco">${d.semCatalogo.length ? `${icone('alerta')} ${d.semCatalogo.length} item(ns) sem catálogo.` : `${icone('check')} Todos os itens têm catálogo.`} A sugestão usa a marca e a descrição; troque se precisar.</p>
        <div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Item</th><th>Descrição</th><th>Marca</th><th>Catálogo</th></tr></thead><tbody>
        ${d.linhas.map((l) => {
          const { alternativas } = C().sugerirCatalogo(l.item, catalogos);
          const ordem = [...alternativas, ...catalogos.filter((c) => !alternativas.includes(c))];
          const k = esc(l.item.numero);
          return `<tr><td>${k}</td><td>${esc(String(l.item.descricao).slice(0, 120))}</td><td>${esc(l.item.marca || '—')}</td>
            <td><select data-cat-item="${k}" aria-label="Catálogo do item ${k}"><option value="">Sem catálogo</option>
              ${ordem.map((c) => `<option value="${esc(c.id)}"${l.catalogo && String(l.catalogo.id) === String(c.id) ? ' selected' : ''}>${esc(c.nome)}${alternativas.includes(c) ? ' (sugerido)' : ''}</option>`).join('')}</select>
              <button type="button" class="link-botao" data-cat-enviar="${k}">Enviar novo</button></td></tr>`;
        }).join('')}</tbody></table></div>
        <div class="chips" style="margin-top:12px"><button type="button" class="btn btn--primario" data-cat-gerar ${d.usados.length ? '' : 'disabled'}>${icone('impressora')} Gerar dossiê de catálogos</button>
          ${LH.repo.modo === 'demo' ? '<span class="fraco">Na demonstração os arquivos não ficam guardados: o dossiê sai só com o índice.</span>' : ''}</div>`;
      caixa._d = d;
    };
    caixa.addEventListener('change', (e) => {
      const s = e.target.closest('[data-cat-item]');
      if (s) { escolhas[s.dataset.catItem] = s.value; desenhar(); }
    });
    caixa.addEventListener('click', async (e) => {
      const env = e.target.closest('[data-cat-enviar]');
      if (env) {
        const it = validos.find((i) => String(i.numero) === env.dataset.catEnviar);
        if (await enviarCatalogo({ marca: it?.marca, produto: String(it?.descricao || '').slice(0, 90) })) { delete escolhas[env.dataset.catEnviar]; desenhar(); }
        return;
      }
      const g = e.target.closest('[data-cat-gerar]');
      if (!g || !caixa._d) return;
      const janela = window.open('', '_blank'); // abre no clique (senão o navegador bloqueia)
      if (!janela) { LH.aviso('O navegador bloqueou a nova aba. Libere pop-ups para este site.', 'alerta'); return; }
      g.disabled = true;
      try {
        const urls = new Map();
        for (const c of caixa._d.usados) {
          if (!c.arquivoPath) continue;
          try { urls.set(String(c.id), await LH.repo.abrirArquivo(c, 3600)); } catch { /* sem link para esse */ }
        }
        const emp = LH.repo.empresaPerfil?.() || {};
        janela.document.open();
        janela.document.write(paginaDossie({ titulo, objeto, empresa: [emp.razao, emp.cnpj && `CNPJ ${LH.dominio.util.formatarCnpj(emp.cnpj)}`].filter(Boolean).join(' · '), linhas: caixa._d.linhas, usados: caixa._d.usados, urls }));
        janela.document.close();
        janela.opener = null;
      } catch (erro) { janela.close(); LH.aviso(erro.message, 'perigo'); } finally { g.disabled = false; }
    });
    desenhar();
  }

  LH.catalogosUI = { secao, dossie, enviarCatalogo };
}());
