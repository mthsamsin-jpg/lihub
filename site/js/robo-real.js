/* =============================================================================
   Uso LicitaHub · Robô Turbo 2.0: MODO REAL (navegador)
   - Cofre de credenciais: salva login/senha ou certificado A1 por portal. O
     segredo vai direto para o servidor, que cifra antes de gravar; a tela só
     volta a ver os metadados (login mascarado, nome do certificado).
   - Conectar ao pregão: pede ao servidor para abrir a sala real (worker com
     Playwright) em "só monitorar" ou "robô dá lances" (com confirmação).
   - Ao vivo: cada lance/fase/mensagem gravado pelo worker em auction_live_bids
     chega aqui pelo Supabase Realtime e alimenta o mesmo painel da simulação.
   ============================================================================= */
window.LH = window.LH || {};

(function () {
  const { esc, icone } = LH;
  const moeda = (v) => (v == null ? '—' : LH.fmt.moeda(v));
  const PORTAIS_COFRE = () => LH.portaisRobo.lista().filter((p) => p.chave !== 'pncp' && p.chave !== 'outros');

  let estadoCache = null;
  const estadoServidor = async (forcar = false) => {
    if (!estadoCache || forcar) estadoCache = await LH.nuvem.api('/api/robo/real/estado');
    return estadoCache;
  };
  const credenciais = async () => (await LH.nuvem.api('/api/portais/credenciais')).credenciais || [];

  // Situação da credencial (mesmos nomes de worker/fases.js).
  const SITUACAO = {
    nao_testada: { rotulo: 'Login não testado', cor: 'fila' },
    aguardando_validacao: { rotulo: 'Conta em validação no portal', cor: 'andamento' },
    credencial_ok: { rotulo: 'Login OK', cor: 'ok' },
    bloqueada: { rotulo: 'Login recusado', cor: 'perigo' },
  };
  const seloSituacao = (c) => {
    const s = SITUACAO[c?.situacao] || SITUACAO.nao_testada;
    const quando = c?.situacao_em ? ` · ${new Date(c.situacao_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` : '';
    return `<span class="etapa-portal etapa-portal--${s.cor}" title="${esc((c?.situacao_detalhe || s.rotulo) + quando)}">${esc(s.rotulo)}</span>`;
  };
  /** O login deste portal já pode ser testado (etapa do servidor "login" ou além)? */
  const loginTestavel = (chave) => ['login', 'leitura', 'lances'].includes(estadoCache?.portais?.[chave]?.etapa) || !!estadoCache?.portais?.[chave]?.validado;

  /**
   * As 3 fases do modo real para um portal + credencial.
   * { fases: [{ nome, estado: 'feito'|'agora'|'travado', texto }], monitorar: bool, lances: bool, motivo }
   */
  function fasesDoPortal(chave, cred) {
    const etapa = estadoCache?.portais?.[chave]?.validado ? 'lances' : (estadoCache?.portais?.[chave]?.etapa || 'mapeamento');
    const nivel = ['mapeamento', 'login', 'leitura', 'lances'].indexOf(etapa);
    const sit = cred?.situacao || (cred ? 'nao_testada' : 'sem_credencial');
    const contaOk = sit === 'credencial_ok';
    const contaTravada = sit === 'aguardando_validacao' || sit === 'bloqueada';
    const fases = [
      { nome: '1. Teste de login (sem pregão)', estado: contaOk ? 'feito' : 'agora',
        texto: !cred ? 'Salve a credencial no cofre.' : contaOk ? 'O robô entrou no portal com a sua credencial.'
          : sit === 'aguardando_validacao' ? 'Sua conta ainda está em validação no portal.' : sit === 'bloqueada' ? 'O último login foi recusado: confira a senha.'
          : nivel >= 1 ? 'Use "Testar login" no cofre.' : 'O login deste portal ainda está sendo mapeado.' },
      { nome: '2. Acompanhamento ao vivo (só monitorar)', estado: nivel >= 2 ? (contaTravada ? 'travado' : 'feito') : 'travado',
        texto: nivel >= 2 ? 'Sala mapeada: o robô lê lances, fases e chat sem enviar nada.' : 'A sala de disputa é mapeada num pregão real, só observando.' },
      { nome: '3. Lances reais (com cautela)', estado: nivel >= 3 && contaOk ? 'feito' : 'travado',
        texto: nivel >= 3 ? (contaOk ? 'Liberado. Comece por um item de valor baixo e acompanhe.' : 'Teste o login antes de dar lances reais.') : 'Só depois de a leitura da sala ser conferida.' },
    ];
    const monitorar = nivel >= 2 && !contaTravada && !!cred;
    const lances = nivel >= 3 && contaOk;
    return { fases, monitorar, lances, situacao: sit, etapa };
  }
  const fasesHtml = (f) => `<ol class="fases-real">${f.fases.map((x) => `<li class="fases-real__item fases-real__item--${x.estado}">
    <span class="fases-real__marca" aria-hidden="true">${x.estado === 'feito' ? icone('check') : x.estado === 'agora' ? icone('raio') : icone('cadeado')}</span>
    <span><b>${esc(x.nome)}</b><small>${esc(x.texto)}</small></span></li>`).join('')}</ol>`;
  const logado = () => LH.repo?.modo === 'real';
  const ultimoModal = () => [...document.querySelectorAll('.modal-fundo')].at(-1);

  const lerArquivoBase64 = (arquivo) => new Promise((ok, falha) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] || '');
    r.onerror = () => falha(new Error('Não consegui ler o arquivo.'));
    r.readAsDataURL(arquivo);
  });

  // ---------------------------------------------------------------------------
  // Cofre de credenciais
  // ---------------------------------------------------------------------------
  // Checklist uniforme do portal (servidor: etapas login/proposta/sala/lance com a prova real).
  const NOMES_ETAPA = { login: 'Login', proposta: 'Proposta', sala: 'Sala', lance: 'Lance' };
  function checklistHtml(chave) {
    const et = estadoCache?.portais?.[chave]?.etapas;
    if (!et) return '';
    return `<small class="cofre__detalhe cofre__checklist">${Object.entries(NOMES_ETAPA).map(([k, nome]) => {
      const e = et[k];
      const titulo = e?.conferido ? `Conferido: ${e.prova}` : e?.mapa ? 'Mapeado, falta conferir numa sessão real' : 'Ainda não mapeado';
      return `<span title="${esc(titulo)}">${e?.conferido ? '✅' : e?.mapa ? '⚠️' : '❌'} ${nome}</span>`;
    }).join(' · ')}</small>`;
  }

  // --- Extensão LicitaHub Robô (Compras.gov.br) ---
  // O gov.br recusa em silêncio o login vindo do servidor (hCaptcha invisível, 03/12/2026):
  // no Compras.gov.br o "login" é a pessoa entrar no gov.br no próprio Chrome, com a extensão.
  // Quando a extensão estiver na Chrome Web Store, preencher LOJA_EXTENSAO com o link dela.
  const LOJA_EXTENSAO = null;
  const ZIP_EXTENSAO = '/downloads/licitahub-robo.zip';
  const extensaoInstalada = () => document.documentElement.dataset.licitahubRobo || null;
  function linhaExtensao(p, c) {
    const v = extensaoInstalada();
    return `<li class="cofre__linha">${LH.portaisRobo.selo(p.chave)}
      <span class="cofre__estado">${v
        ? `${icone('plugue')} Extensão LicitaHub Robô instalada <span class="etapa-portal etapa-portal--ok">Pronto</span>`
        : '<span class="fraco">Sem senha aqui: o Compras.gov.br usa a extensão do Chrome</span>'}
        ${checklistHtml(p.chave)}
        <small class="cofre__detalhe">${v ? 'Entre no gov.br neste Chrome antes da disputa. O robô acompanha a sala por ele.' : 'O gov.br não aceita login vindo do servidor. Instale a extensão e entre no gov.br no seu Chrome.'}</small></span>
      <span class="cofre__acoes">
        ${v ? '' : `<button type="button" class="btn btn--pequeno btn--primario" data-cofre-extensao>${icone('plugue')} Instalar extensão</button>`}
        ${c ? `<button type="button" class="btn btn--pequeno btn--fantasma" data-cofre-apagar="${p.chave}" aria-label="Apagar credencial antiga">${icone('lixeira')}</button>` : ''}</span></li>`;
  }
  const passosExtensao = () => LOJA_EXTENSAO
    ? `<p>Clique em <b>Abrir a Chrome Web Store</b> e depois em <b>Usar no Chrome</b>. Assim que a extensão for instalada, esta tela continua sozinha.</p>`
    : `<ol class="robo-guia__passos">
        <li>O download da extensão já começou (se não, clique em <b>Baixar a extensão</b>). Descompacte o arquivo numa pasta (botão direito > Extrair tudo).</li>
        <li>No Chrome, abra <code>chrome://extensions</code> e ligue o <b>Modo do desenvolvedor</b> (canto superior direito).</li>
        <li>Clique em <b>Carregar sem compactação</b> e escolha a pasta extraída.</li>
        <li>Pronto: assim que a extensão for instalada, esta tela continua sozinha.</li>
      </ol>`;

  /** Abre o cofre. Resolve true se salvou a credencial do portal pedido. */
  function abrirCofre({ portal = null } = {}) {
    if (!logado()) { LH.aviso('O cofre de credenciais precisa de login (não funciona no modo demonstração).', 'alerta'); return Promise.resolve(false); }
    return new Promise((resolver) => {
      let salvou = false;
      const listaHtml = (lista) => {
        const por = Object.fromEntries(lista.map((c) => [c.portal, c]));
        return PORTAIS_COFRE().map((p) => {
          if (p.chave === 'comprasnet') return linhaExtensao(p, por[p.chave]);
          const c = por[p.chave];
          const testavel = c && loginTestavel(p.chave);
          const pendente = c?.situacao === 'aguardando_validacao';
          return `<li class="cofre__linha">${LH.portaisRobo.selo(p.chave)}
            <span class="cofre__estado">${c
              ? `${icone('cadeado')} ${c.tipo === 'certificado' ? `Certificado ${esc(c.certificado_nome || '')}` : `Login ${esc(c.login_mascarado || '')}`} ${seloSituacao(c)}`
              : '<span class="fraco">sem credencial</span>'}
              ${c?.situacao_detalhe && c.situacao !== 'credencial_ok' ? `<small class="cofre__detalhe">${esc(c.situacao_detalhe)}</small>` : ''}
              ${c && !testavel ? '<small class="cofre__detalhe">Guardada. O login deste portal ainda está sendo mapeado no robô.</small>' : ''}
              ${checklistHtml(p.chave)}</span>
            <span class="cofre__acoes">
            ${testavel ? `<button type="button" class="btn btn--pequeno" data-cofre-testar="${p.chave}" title="Entra no portal com esta credencial e sai (sem pregão e sem lance)">${icone('plugue')} Testar login</button>` : ''}
            ${c ? `<button type="button" class="btn btn--pequeno btn--fantasma" data-cofre-pendente="${p.chave}" data-valor="${pendente ? 'nao_testada' : 'aguardando_validacao'}">${pendente ? 'Conta aprovada' : 'Conta em análise'}</button>` : ''}
            <button type="button" class="btn btn--pequeno btn--fantasma" data-cofre-editar="${p.chave}">${c ? 'Trocar' : 'Adicionar'}</button>
            ${c ? `<button type="button" class="btn btn--pequeno btn--fantasma" data-cofre-apagar="${p.chave}" aria-label="Apagar credencial">${icone('lixeira')}</button>` : ''}</span></li>`;
        }).join('');
      };
      const formHtml = (chave) => `
        <form class="form cofre__form" data-cofre-form="${chave}" onsubmit="return false">
          <div class="cofre__form-topo">${LH.portaisRobo.selo(chave)}<b>Nova credencial</b></div>
          <div class="robo-modo cofre__tipo" role="radiogroup">
            <button type="button" role="radio" class="robo-modo__op ativo" data-cofre-tipo="senha">${icone('usuario')} ${chave === 'bll' ? 'E-mail e senha' : 'Login e senha'}</button>
            ${chave === 'bll' ? '' : `<button type="button" role="radio" class="robo-modo__op" data-cofre-tipo="certificado">${icone('escudo')} Certificado A1</button>`}
          </div>
          <div data-cofre-campos="senha">
            ${chave === 'bll'
              ? '<label class="campo"><span class="campo__rotulo">E-mail de acesso à BLL (o mesmo com que você entra na BLL)</span><input name="login" type="email" autocomplete="off" inputmode="email"></label>'
              : '<label class="campo"><span class="campo__rotulo">Login no portal (CPF, CNPJ ou usuário)</span><input name="login" autocomplete="off"></label>'}
            <label class="campo"><span class="campo__rotulo">Senha do portal</span><input name="senha" type="password" autocomplete="new-password"></label>
          </div>
          <div data-cofre-campos="certificado" hidden>
            <label class="campo"><span class="campo__rotulo">Arquivo do certificado (.pfx ou .p12, até 64 KB)</span><input name="pfx" type="file" accept=".pfx,.p12,application/x-pkcs12"></label>
            <label class="campo"><span class="campo__rotulo">Senha do certificado</span><input name="senhaCertificado" type="password" autocomplete="new-password"></label>
          </div>
          <p class="texto-perigo" data-cofre-erro hidden></p>
          <div class="cofre__form-acoes"><button type="button" class="btn btn--fantasma" data-cofre-cancelar>Cancelar</button><button type="button" class="btn btn--primario" data-cofre-salvar>${icone('cadeado')} Salvar no cofre</button></div>
        </form>`;

      LH.modal({
        titulo: 'Cofre de credenciais dos portais',
        html: `<div class="cofre">
          <p class="nota cofre__aviso">${icone('cadeado')} <span>A senha e o certificado são <b>cifrados no servidor</b> (AES-256) antes de ir para o banco, ficam ligados à <b>sua conta</b> e nunca voltam para a tela. Só o robô os abre, na hora de entrar no portal. O certificado A1 assina documentos em nome da empresa: guarde aqui só se for usar o modo real.</span></p>
          <ul class="cofre__lista" data-cofre-lista>${LH.carregando('Carregando...')}</ul>
          <div data-cofre-area></div>
        </div>`,
        acoes: [{ rotulo: 'Fechar', classe: 'btn--fantasma' }],
      });
      const caixa = ultimoModal().querySelector('.cofre');
      const lista = caixa.querySelector('[data-cofre-lista]');
      const area = caixa.querySelector('[data-cofre-area]');
      const recarregar = async () => {
        try {
          await estadoServidor().catch(() => null);
          lista.innerHTML = listaHtml(await credenciais());
        } catch (e) { lista.innerHTML = `<li>${LH.erroHtml(e)}</li>`; }
      };
      const editar = (chave) => {
        area.innerHTML = formHtml(chave);
        area.querySelector('input[name="login"]')?.focus();
      };
      // A extensão se anuncia (na carga da página ou logo depois de instalada): segue sozinho.
      const extensaoPronta = async () => {
        if (!caixa.isConnected) return;
        const esperando = !!area.querySelector('[data-cofre-esperando]');
        area.innerHTML = '';
        await recarregar();
        if (esperando || portal === 'comprasnet') {
          LH.aviso('Extensão LicitaHub Robô instalada. Entre no gov.br neste Chrome antes da disputa: o robô acompanha a sala por ele.', 'sucesso', 8000);
          if (portal === 'comprasnet') { salvou = true; caixa.closest('.modal-fundo')?.querySelector('.modal__acoes [data-i]')?.click(); }
        }
      };
      const aoAnunciar = () => { extensaoPronta(); };
      window.addEventListener('licitahub-robo:pronto', aoAnunciar);
      new MutationObserver((_, obs) => { if (!caixa.isConnected) { window.removeEventListener('licitahub-robo:pronto', aoAnunciar); obs.disconnect(); } })
        .observe(document.body, { childList: true });
      recarregar().then(() => { if (portal && portal !== 'comprasnet') editar(portal); else if (portal === 'comprasnet' && !extensaoInstalada()) caixa.querySelector('[data-cofre-extensao]')?.click(); });

      caixa.addEventListener('click', async (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.hasAttribute('data-cofre-extensao')) {
          if (extensaoInstalada()) { await extensaoPronta(); return; }
          if (!LOJA_EXTENSAO) { guiaExtensao(); return; }
          area.innerHTML = `<div class="cofre__form">
            <div class="cofre__form-topo">${LH.portaisRobo.selo('comprasnet')}<b>Instalar a extensão LicitaHub Robô</b></div>
            <p>A extensão só <b>lê</b> a sala de disputa do Compras.gov.br e manda ao robô. Ela não guarda senha e não dá lances.</p>
            ${passosExtensao()}
            <div class="cofre__form-acoes">
              ${LOJA_EXTENSAO ? `<a class="btn btn--primario" href="${LOJA_EXTENSAO}" target="_blank" rel="noopener">Abrir a Chrome Web Store</a>` : `<a class="btn btn--primario" href="${ZIP_EXTENSAO}" download>Baixar a extensão</a>`}
              <span class="fraco" data-cofre-esperando>${icone('plugue')} Aguardando a instalação...</span>
            </div></div>`;
          // O painel fica depois da lista: rola até ele e já começa o download (sem a loja).
          area.scrollIntoView({ behavior: 'smooth', block: 'start' });
          if (!LOJA_EXTENSAO) area.querySelector('a[download]')?.click();
          else window.open(LOJA_EXTENSAO, '_blank', 'noopener');
          return;
        }
        if (b.dataset.cofreEditar) editar(b.dataset.cofreEditar);
        // FASE 1: teste de login (o servidor entra no portal e sai; nada de pregão nem lance).
        if (b.dataset.cofreTestar) {
          const chave = b.dataset.cofreTestar;
          const nome = LH.portaisRobo.de(chave).nome;
          b.disabled = true;
          b.innerHTML = `${icone('relogio')} Testando...`;
          try {
            const r = await LH.nuvem.api(`/api/portais/credenciais/${chave}/testar`, { metodo: 'POST', limiteMs: 120_000 });
            LH.aviso(r.ok ? `Login no ${nome} OK: o robô entrou com a sua credencial.` : `${nome}: ${r.detalhe}`, r.ok ? 'sucesso' : 'alerta', 9000);
          } catch (erro) { LH.aviso(erro.message, 'perigo', 8000); }
          await recarregar();
        }
        if (b.dataset.cofrePendente) {
          try {
            await LH.nuvem.api(`/api/portais/credenciais/${b.dataset.cofrePendente}/situacao`, { metodo: 'POST', corpo: { situacao: b.dataset.valor } });
            LH.aviso(b.dataset.valor === 'aguardando_validacao'
              ? 'Anotado: enquanto a conta estiver em análise, o robô não tenta entrar neste portal. Use a Sala Simulada.'
              : 'Anotado. Agora use "Testar login" para confirmar que a conta foi ativada.', 'info', 8000);
            await recarregar();
          } catch (erro) { LH.aviso(erro.message, 'perigo'); }
        }
        if (b.dataset.cofreApagar) {
          if (!(await LH.confirmar('Apagar credencial', 'Apagar a credencial deste portal do cofre?', 'Apagar', true))) return;
          try { await LH.nuvem.api(`/api/portais/credenciais/${b.dataset.cofreApagar}`, { metodo: 'DELETE' }); await recarregar(); } catch (erro) { LH.aviso(erro.message, 'perigo'); }
        }
        if (b.hasAttribute('data-cofre-cancelar')) area.innerHTML = '';
        if (b.dataset.cofreTipo) {
          const form = b.closest('form');
          form.querySelectorAll('[data-cofre-tipo]').forEach((x) => x.classList.toggle('ativo', x === b));
          form.querySelectorAll('[data-cofre-campos]').forEach((x) => { x.hidden = x.dataset.cofreCampos !== b.dataset.cofreTipo; });
        }
        if (b.hasAttribute('data-cofre-salvar')) {
          const form = b.closest('form');
          const chave = form.dataset.cofreForm;
          const tipo = form.querySelector('[data-cofre-tipo].ativo').dataset.cofreTipo;
          const erro = form.querySelector('[data-cofre-erro]');
          const f = form.elements;
          erro.hidden = true;
          b.disabled = true;
          try {
            let corpo;
            if (tipo === 'senha') {
              const login = f.login.value.trim();
              if (chave === 'bll' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(login)) throw new Error('Na BLL o login é o E-MAIL de acesso (não CPF nem CNPJ). Use o mesmo e-mail com que você entra na BLL.');
              corpo = { tipo, login, senha: f.senha.value };
            }
            else {
              const arquivo = f.pfx.files[0];
              if (!arquivo) throw new Error('Escolha o arquivo do certificado.');
              if (arquivo.size > 64 * 1024) throw new Error('Certificado grande demais (máx. 64 KB).');
              corpo = { tipo, certificado_base64: await lerArquivoBase64(arquivo), certificado_nome: arquivo.name, senha_certificado: f.senhaCertificado.value };
            }
            await LH.nuvem.api(`/api/portais/credenciais/${chave}`, { metodo: 'PUT', corpo });
            form.reset();
            area.innerHTML = '';
            await recarregar();
            LH.aviso('Credencial salva no cofre.', 'sucesso');
            if (chave === portal) salvou = true;
          } catch (er) { erro.textContent = er.message; erro.hidden = false; } finally { b.disabled = false; }
        }
      });
      // Resolve quando o modal fechar.
      const fundo = caixa.closest('.modal-fundo');
      new MutationObserver((_, obs) => { if (!document.body.contains(fundo)) { obs.disconnect(); resolver(salvou); } }).observe(document.body, { childList: true, subtree: true });
    });
  }

  // ---------------------------------------------------------------------------
  // Conectar um item a um pregão real
  // ---------------------------------------------------------------------------
  /** Motivo exato (uma linha) de a opção de lances estar bloqueada, e o que fazer. null = liberada. */
  function travaLances(i, f, ensaio) {
    if (!f.lances) { const p = f.fases.find((x) => x.estado !== 'feito'); return `lances do ${LH.portaisRobo.de(i.plataforma).nome} ainda não liberados (${p?.texto || 'fase 3 pendente'}). Use Só monitorar até a liberação.`; }
    if (!(Number(i.piso) > 0) || !(Number(i.teto) > 0)) return 'falta piso ou teto no item: preencha em Piso e teto.';
    if (Number(i.piso) > Number(i.teto)) return `piso (${moeda(i.piso)}) acima do teto (${moeda(i.teto)}): corrija em Piso e teto.`;
    // Sala Simulada deixou de ser exigida: cada lance real já pede o clique em Confirmar lance.
    return null;
  }

  /** Painel ARMADO / NÃO ARMADO (Etapa 0.5): checklist do pré-voo para lances automáticos. */
  function prevooHtml(r) {
    const cor = { ok: 'ok', falta: 'falta', ao_conectar: 'ao-conectar', aviso: 'ao-conectar' };
    const marca = { ok: '✔', falta: '✖', ao_conectar: '…', aviso: '!' };
    return `<div class="robo-prevoo robo-prevoo--${r.armado ? 'armado' : 'nao-armado'}" data-prevoo>
      <p class="robo-prevoo__titulo"><b>${r.armado ? 'ARMADO para lances automáticos' : 'NÃO ARMADO: lances automáticos bloqueados'}</b> <small class="fraco">(SOMBRA e lance com confirmação continuam liberados)</small></p>
      <ul class="robo-prevoo__lista">${r.linhas.map((l) => `<li class="robo-prevoo__${cor[l.estado]}"><span aria-hidden="true">${marca[l.estado]}</span> ${esc(l.texto)}</li>`).join('')}</ul>
    </div>`;
  }

  function pedirConexao(i, cred) {
    // Propostas para o pré-voo (sem login ou com erro: null, e o checklist mostra a falta).
    return Promise.resolve(LH.repo?.propostas?.()).catch(() => null).then((propostas) => pedirConexaoCom(i, cred, propostas ?? null));
  }

  function pedirConexaoCom(i, cred, propostas) {
    const prevoo = (empresa) => LH.dominio?.prevoo?.avaliar({ item: i, propostas, empresa }) || { armado: false, linhas: [{ id: 'prevoo', estado: 'falta', texto: 'Checklist indisponível (recarregue a página).' }] };
    return new Promise((resolver) => {
      let escolhido = null;
      const f = fasesDoPortal(i.plataforma, cred);
      // Parte 10: simulação antes do real (mesmos limites); sem o domínio, não bloqueia.
      const ensaio = LH.roboAoVivo?.ensaio?.(i) || { ok: true };
      // Cadastro de Fornecedor: a empresa (CNPJ) em nome de quem o robô entra e disputa.
      const empresas = (LH.repo?.empresas?.() || []).filter((e) => e.id);
      // Lembra a última escolha deste item (inclusive "pf"); no Compras.gov.br não pré-escolhe a empresa
      // só por ser a única: a pessoa física também é opção e o robô trava se o CNPJ não bater.
      const lembrada = (() => { try { return localStorage.getItem(`lh.robo.empresa.${i.id}`) || ''; } catch { return ''; } })();
      const empresaSel = lembrada || i.empresaId || (empresas.length === 1 && i.plataforma !== 'comprasnet' ? empresas[0].id : '');
      LH.modal({
        titulo: 'Conectar ao pregão real',
        html: `<form class="form" onsubmit="return false">
          <div class="cofre__form-topo">${LH.portaisRobo.selo(i.plataforma)}<b>${esc(i.descricao)}</b></div>
          ${fasesHtml(f)}
          ${f.monitorar ? '' : `<p class="nota nota--alerta">${icone('alerta')} <span>${f.situacao === 'aguardando_validacao' ? 'Sua conta neste portal ainda está em validação. Quando o portal aprovar, use <b>Testar login</b> no cofre.'
            : f.situacao === 'bloqueada' ? 'O último login foi recusado. Confira a senha no cofre e use <b>Testar login</b>.'
            : 'O acompanhamento ao vivo deste portal ainda não foi liberado: a sala de disputa está sendo mapeada. Enquanto isso, teste o login no cofre e use a <b>Sala Simulada</b>.'} Nenhum lance é enviado.</span></p>`}
          <label class="campo"><span class="campo__rotulo">Empresa (Cadastro de Fornecedor)</span><select name="empresa" required>
            <option value="">Escolha a empresa...</option>
            ${i.plataforma === 'comprasnet' ? `<option value="pf"${empresaSel === 'pf' ? ' selected' : ''}>Pessoa física (meu CPF, login gov.br)</option>` : ''}
            ${empresas.map((e) => `<option value="${esc(e.id)}"${String(e.id) === String(empresaSel) ? ' selected' : ''}>${esc(e.razao)} · ${esc(e.cnpj)}</option>`).join('')}
          </select></label>
          <div class="form__linha">
            <label class="campo"><span class="campo__rotulo">Nº do pregão / processo no portal</span><input name="pregao" required maxlength="120" value="${esc(i.pregaoRef || '')}" placeholder="ex.: 90012/2026"></label>
            <label class="campo"><span class="campo__rotulo">Lote / item</span><input name="lote" maxlength="40" value="${esc(i.loteRef || i.itemNumero || '')}"></label>
          </div>
          ${prevooHtml(prevoo(empresaSel))}
          <fieldset class="robo-conectar__modos">
            <label class="campo--check"><input type="radio" name="modo" value="monitorar" checked><span><b>SOMBRA</b> (padrão): o robô lê a sala ao vivo, decide e registra no feed o lance que daria, mas <b>não envia nada</b>. Também guarda no seu PC o HTML da sala, sem dados pessoais (nunca enviado a lugar nenhum).</span></label>
            ${(() => { const motivo = travaLances(i, f, ensaio); return `<label class="campo--check${motivo ? ' campo--travado' : ''}"><input type="radio" name="modo" value="lances" ${motivo ? 'disabled' : ''}><span><b>Dar lances, com a sua confirmação</b>: antes de CADA lance abre uma janela com pregão, item, valor, piso (${moeda(i.piso)}) e teto (${moeda(i.teto)}). Só vai ao portal se você clicar em <b>Confirmar lance</b>.${motivo ? `<br><i class="texto-perigo">Bloqueado: ${esc(motivo)}</i>` : ''}</span></label>
              <label class="campo--check${motivo ? ' campo--travado' : ''}"><input type="radio" name="modo" value="automatico" ${motivo ? 'disabled' : ''}><span><b>Lances automáticos até o piso</b>: o robô cobre os concorrentes sozinho, sem janela de confirmação, e <b>nunca</b> passa abaixo do piso (${moeda(i.piso)}). Você pode parar a qualquer momento.${motivo ? `<br><i class="texto-perigo">Bloqueado: ${esc(motivo)}</i>` : ''}</span></label>`; })()}
          </fieldset>
          ${i.plataforma === 'comprasnet' ? `<div class="robo-conectar__captura" data-captura>
            <label class="campo--check"><input type="checkbox" name="capturaImagem"><span><b>Captura completa (inclui imagem): só neste pregão.</b> Além do HTML sanitizado, guarda no seu PC a imagem da linha do item. Só no modo SOMBRA.</span></label>
            <label class="campo--check" data-captura-ok hidden><input type="checkbox" name="capturaImagemOk"><span>Entendo que a <b>imagem não é mascarada</b> (pode mostrar dados da tela) e que ela fica <b>só no meu computador</b>.</span></label>
          </div>` : ''}
          <label class="campo--check robo-conectar__confirma" data-confirma hidden><input type="checkbox" name="confirmo"><span>Entendo que o robô vai <b>enviar lances reais</b> no portal, em nome da empresa, e que posso parar a qualquer momento.</span></label>
          <p class="texto-perigo" data-erro hidden></p>
        </form>`,
        acoes: [
          { rotulo: 'Cancelar', classe: 'btn--fantasma' },
          { rotulo: 'Conectar', classe: 'btn--primario', acao: (fechar, janela) => {
            const f = janela.querySelector('form').elements;
            const erro = janela.querySelector('[data-erro]');
            const auto = f.modo.value === 'automatico';
            const modo = auto ? 'lances' : f.modo.value;
            if (!fasesDoPortal(i.plataforma, cred).monitorar) { erro.textContent = 'Este portal ainda não pode ser conectado: veja as fases acima.'; erro.hidden = false; return; }
            if (!f.empresa.value) { erro.textContent = 'Escolha a empresa que vai disputar (Cadastro de Fornecedor).'; erro.hidden = false; return; }
            if (!f.pregao.value.trim()) { erro.textContent = 'Informe o número do pregão.'; erro.hidden = false; return; }
            if (auto && !prevoo(f.empresa.value).armado) { erro.textContent = 'Lances automáticos bloqueados: o pré-voo está NÃO ARMADO (veja os itens em vermelho). Use SOMBRA ou lance com confirmação.'; erro.hidden = false; return; }
            const capturaImagem = !!f.capturaImagem?.checked;
            if (capturaImagem && modo !== 'monitorar') { erro.textContent = 'A captura completa só funciona no modo SOMBRA.'; erro.hidden = false; return; }
            if (capturaImagem && !f.capturaImagemOk.checked) { erro.textContent = 'Confirme que entende que a imagem não é mascarada (ou desmarque a captura completa).'; erro.hidden = false; return; }
            if (modo === 'lances' && !f.confirmo.checked) { erro.textContent = 'Confirme que entende que cada lance confirmado vai ao portal de verdade.'; erro.hidden = false; return; }
            try { localStorage.setItem(`lh.robo.empresa.${i.id}`, f.empresa.value); } catch { /* sem storage */ }
            escolhido = { empresa_id: f.empresa.value, pregao: f.pregao.value.trim(), lote: f.lote.value.trim() || undefined, modo, confirmo_lances_reais: modo === 'lances' ? true : undefined, confirmar_cada_lance: !auto, captura_imagem: capturaImagem || undefined };
            fechar();
          } },
        ],
      });
      const form = ultimoModal().querySelector('form');
      form.addEventListener('change', (ev) => {
        form.querySelector('[data-confirma]').hidden = !['lances', 'automatico'].includes(form.elements.modo.value);
        const okCaptura = form.querySelector('[data-captura-ok]');
        if (okCaptura) okCaptura.hidden = !form.elements.capturaImagem.checked;
        if (ev.target?.name === 'empresa') form.querySelector('[data-prevoo]').outerHTML = prevooHtml(prevoo(form.elements.empresa.value));
      });
      const fundo = form.closest('.modal-fundo');
      new MutationObserver((_, obs) => { if (!document.body.contains(fundo)) { obs.disconnect(); resolver(escolhido); } }).observe(document.body, { childList: true, subtree: true });
    });
  }

  // ---------------------------------------------------------------------------
  // Disputa remota: o mesmo "formato" da Disputa do motor, alimentada pelo Realtime
  // ---------------------------------------------------------------------------
  class DisputaRemota {
    constructor({ sessao, item, h }) {
      Object.assign(this, { sessao, item, h });
      this.status = 'running';
      this.lances = new Map();
      this.nossoLance = null;
      this.vistos = new Set();
      this.canal = null;
    }

    ranking() {
      const todos = [...this.lances.values()];
      if (this.nossoLance != null) todos.push({ autor: 'nos', valor: this.nossoLance, porte: this.item.nossoPorte || 'demais' });
      return LH.robo.ordenarRanking(todos);
    }

    async ligar() {
      const db = LH.nuvem.cliente;
      const id = this.item.id;
      this.canal = db.channel(`robo-real-${this.sessao.id}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'auction_live_bids', filter: `sessao_id=eq.${this.sessao.id}` }, (p) => this.aplicar(p.new))
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'robo_sessoes', filter: `id=eq.${this.sessao.id}` }, (p) => this.sessaoMudou(p.new))
        .subscribe();
      // O que chegou antes da assinatura ficar pronta.
      const { data } = await db.from('auction_live_bids').select('*').eq('sessao_id', this.sessao.id).order('id');
      this.reenviando = true;
      try { (data || []).forEach((ev) => this.aplicar(ev)); } finally { this.reenviando = false; }
      this.h.mudar(id, { status: 'running', real: { sessaoId: this.sessao.id, modo: this.sessao.modo, status: this.sessao.status } });
      if (this.item.plataforma === 'bll') this.ligarPainelBll();
    }

    /** Etapa D: painel BLL (melhor, meu, posição, fase, tempo, intervalo, sugestões, alertas, botões). */
    ligarPainelBll() {
      const P = window.LH_PAINEL_BLL; if (!P || this.painelBll) return;
      const caixa = document.createElement('div');
      caixa.className = 'painel-bll-caixa';
      caixa.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:50;max-width:380px;background:var(--fundo,#fff);border:2px solid #c33;border-radius:8px;padding:10px;box-shadow:0 4px 18px rgba(0,0,0,.25);font-size:14px';
      document.body.appendChild(caixa);
      this.painelBll = caixa;
      this.leituraEm = Date.parse(this.sessao.atualizado_em || '') || null;
      caixa.addEventListener('click', async (ev) => {
        const b = ev.target.closest('button'); if (!b || b.disabled) return;
        const m = this.modeloBll;
        if (b.hasAttribute('data-bll-copiar') && m?.copiar) { try { await navigator.clipboard.writeText(m.copiar); LH.aviso(`Copiado: ${m.copiar}`, 'ok', 3000); } catch { LH.aviso(`Copie à mão: ${m.copiar}`, 'alerta', 8000); } }
        else if (b.hasAttribute('data-bll-lance') && m?.melhor != null) { this.ultimaProposta = null; await (window.LH_REGRAS ? this.lanceComConfirmacaoV3(m.melhor, m.intervalo) : this.proporLance(m.melhor)); }
        else if (b.hasAttribute('data-bll-auto')) LH.aviso('Automático da BLL: só pelo robô do PC (BLL_AUTO=1), depois do 1º lance manual provado no pré-voo (Etapa G).', 'alerta', 9000);
        else if (b.hasAttribute('data-bll-parar')) { this.parar(); LH.aviso('PARAR TUDO enviado (no PC: Ctrl+Shift+P).', 'perigo', 6000); }
      });
      this.tickBll = setInterval(() => this.desenharPainelBll(), 1000);
      this.desenharPainelBll();
    }

    desenharPainelBll() {
      const P = window.LH_PAINEL_BLL; if (!P || !this.painelBll) return;
      const i = this.item;
      const lances = [...this.lances.values()].map((x) => ({ valor: x.valor, autor: x.autor, quem: 'outro' }));
      if (this.nossoLance != null) lances.push({ valor: this.nossoLance, autor: 'nós', quem: 'nosso' });
      const intervalo = Number(this.sessao.intervalo ?? i.intervalo) > 0 ? Number(this.sessao.intervalo ?? i.intervalo) : null;
      this.modeloBll = P.modeloPainelBll({
        agora: Date.now(), leituraEm: this.leituraEm, fase: this.fase ? (window.LH_REGRAS?.normalizarFase(this.fase) || this.fase) : 'desconhecida',
        fimEm: this.fimEm ?? null, intervalo, piso: i.piso, teto: i.teto, casas: Number(i.casas) === 4 ? 4 : 2,
        lances, meuUltimo: this.nossoLance, captcha: !!this.captchaBll, logout: !!this.logoutBll, ultimoComando: this.ultimoComandoBll || null,
      });
      this.painelBll.innerHTML = P.painelBllHtml(this.modeloBll);
    }

    aplicar(ev) {
      if (!ev || this.vistos.has(ev.id)) return;
      this.vistos.add(ev.id);
      if (this.item.plataforma === 'bll') {
        this.leituraEm = Math.max(this.leituraEm || 0, Date.parse(ev.criado_em || ev.created_at || '') || Date.now());
        const t = String(ev.texto || '');
        if (/🧩|captcha/i.test(t)) this.captchaBll = true;
        if (/🔑|sess[aã]o BLL caiu/i.test(t)) this.logoutBll = true;
        if (/DESCONHECIDO/.test(t)) this.ultimoComandoBll = { estado: 'desconhecido', valor: ev.valor ?? null };
        if (/✅|ACEITO|confirmado na releitura/i.test(t)) { this.ultimoComandoBll = null; this.captchaBll = false; }
        queueMicrotask(() => this.desenharPainelBll());
      }
      const id = this.item.id;
      const nome = this.item.descricao;
      const valor = ev.valor == null ? null : Number(ev.valor);
      // Id do evento no banco (auction_live_bids.id): a mensagem mantém a mesma identidade ao
      // recarregar a página (lida continua lida). "historico" = reenviada na reconexão: sem alerta.
      const falar = (autor, texto, tipo, extra = {}) => this.h.falar(autor, texto, tipo, { ...extra, origemId: ev.id, historico: !!this.reenviando });
      const posicao = (autor) => this.ranking().find((x) => x.autor === autor)?.posicao ?? null;
      if (ev.tipo === 'lance' && valor != null) {
        if (ev.autor === 'nos') {
          this.nossoLance = this.nossoLance == null ? valor : Math.min(this.nossoLance, valor);
          this.h.mudar(id, { nossoLance: this.nossoLance });
          falar('Robô (nós)', ev.texto || nome, 'robo-chat__msg--nos', { porte: this.item.nossoPorte || 'demais', posicao: posicao('nos'), valor, quantidade: this.item.quantidade || 1, itemId: id });
        } else {
          const atual = this.lances.get(ev.autor);
          if (!atual || valor < atual.valor) this.lances.set(ev.autor, { autor: ev.autor, valor, porte: ev.porte || 'demais' });
          const melhor = Math.min(...[...this.lances.values()].map((x) => x.valor));
          this.h.mudar(id, { melhorLance: melhor });
          falar(ev.autor || 'Concorrente', nome, '', { porte: ev.porte || 'demais', posicao: posicao(ev.autor), valor, quantidade: this.item.quantidade || 1, itemId: id });
          if (!this.reenviando && this.sessao?.modo === 'lances' && this.confirmarCada !== false) this.proporLance(melhor);
        }
      } else if (ev.tipo === 'fase' && ev.fase) {
        this.fase = ev.fase;
        this.fimEm = Date.parse(ev.fim_em || ev.fimEm || '') || null;
        this.h.mudar(id, { fase: ev.fase, fimEm: null });
      } else if (ev.tipo === 'mensagem') {
        falar(ev.autor || 'Pregoeiro', ev.texto || '', 'robo-chat__msg--oficial', { itemId: id });
      } else if (ev.tipo === 'alerta') {
        const piso = /Preço mínimo atingido/i.test(ev.texto || '');
        if (piso) { this.status = 'stopped_at_floor'; this.h.mudar(id, { status: 'stopped_at_floor', alertaPiso: ev.texto }); LH.aviso(`Preço mínimo atingido · ${nome}`, 'perigo', 7000); }
        falar(piso ? 'Preço mínimo atingido' : 'Robô (modo real)', ev.texto || '', 'robo-chat__msg--alerta', { itemId: id });
      } else if (ev.tipo === 'status') {
        falar('Sistema', ev.texto || '', 'robo-chat__msg--sistema', { itemId: id });
      } else if (ev.tipo === 'decisao') {
        falar('Robô (decisão)', ev.texto || '', 'robo-chat__msg--decisao', { itemId: id });
      }
    }

    /** Lance com confirmação: janela com pregão, item, valor, piso e teto. Só envia com "Confirmar lance". */
    async proporLance(melhor) {
      if (this.propondo || this.status !== 'running') return;
      const i = this.item; const dec = Number(i.decremento) || 0.01;
      if (this.nossoLance != null && this.nossoLance <= melhor) return; // já estamos na frente
      const sugerido = Math.round(Math.min(melhor - dec, Number(i.teto)) * 100) / 100;
      // ROBO_LANCE_MANUAL_V3 no servidor: janela com valor editável e a regra única (intermediário vale).
      if (estadoCache?.lanceManualV3 && window.LH_REGRAS) { await this.lanceComConfirmacaoV3(melhor, dec); return; }
      if (!(sugerido >= Number(i.piso))) { this.h.falar('Sistema', `Cobrir ${moeda(melhor)} exigiria ${moeda(sugerido)}, abaixo do piso de ${moeda(i.piso)}: nenhum lance proposto.`, 'robo-chat__msg--alerta', { itemId: i.id }); return; }
      this.propondo = true;
      try {
        const portal = LH.portaisRobo.de(i.plataforma).nome;
        const ok = await LH.confirmar('Confirmar lance real', `${portal} · pregão ${this.sessao.pregao_ref || i.pregaoRef || '—'}${this.sessao.lote_ref ? ` · lote ${this.sessao.lote_ref}` : ''} · Empresa: ${this.sessao.empresa_snapshot?.razao_social || "—"} (CNPJ ${this.sessao.empresa_snapshot?.cnpj || "—"}) · Item: ${i.descricao} · Valor do lance: ${moeda(sugerido)} (praça ${moeda(melhor)}) · Piso: ${moeda(i.piso)} · Teto: ${moeda(i.teto)}`, 'Confirmar lance', true);
        if (!ok) { this.h.falar('Sistema', `Lance de ${moeda(sugerido)} cancelado por você: nada enviado.`, 'robo-chat__msg--sistema', { itemId: i.id }); return; }
        await LH.nuvem.api(`/api/robo/sessoes/${this.sessao.id}/lance`, { metodo: 'POST', corpo: { valor: sugerido, confirmo_lance_real: true }, limiteMs: 60_000 });
        this.h.falar('Sistema', `Lance de ${moeda(sugerido)} confirmado por você e enviado ao portal.`, 'robo-chat__msg--sistema', { itemId: i.id });
      } catch (e) {
        this.h.falar('Sistema', `Lance não enviado: ${e.message}`, 'robo-chat__msg--alerta', { itemId: i.id });
      } finally { this.propondo = false; }
    }

    /**
     * V3: a pessoa decide o valor; a tela mostra, com a MESMA regra do servidor e do PC, se ele
     * "cobre o melhor" ou é "intermediário", a sugestão, piso e teto. Fechada: 2ª confirmação.
     */
    async lanceComConfirmacaoV3(melhor, dec) {
      const i = this.item; const R = window.LH_REGRAS;
      const chave = `${melhor}|${this.nossoLance}|${this.fase}`;
      if (this.propondo || this.ultimaProposta === chave) return; // não repete a janela para a mesma praça
      this.ultimaProposta = chave;
      const fase = R.normalizarFase(this.fase || 'aberta');
      const piso = Number(i.piso); const teto = Number(i.teto);
      const cobrir = Math.round((melhor - dec) * 100) / 100;
      const inicial = fase === 'fechada' ? piso : (cobrir >= piso ? Math.min(cobrir, teto) : (this.nossoLance != null ? Math.max(piso, Math.round((this.nossoLance - dec) * 100) / 100) : piso));
      const avaliar = (v) => R.validarLanceManual({ fase, valor: v, meuUltimo: this.nossoLance ?? null, melhor, piso, teto, regras: { intervalo: dec, lanceFechadoDado: !!this.fechadoDado } });
      this.propondo = true;
      try {
        const valor = await new Promise((resolver) => {
          const fechar = LH.modal({
            titulo: fase === 'fechada' ? '🔒 Lance ÚNICO da etapa fechada' : 'Lance com confirmação',
            html: `<p>${LH.esc(`${this.sessao.pregao_ref || i.pregaoRef || '—'}${this.sessao.lote_ref ? ` · item ${this.sessao.lote_ref}` : ''} · melhor ${moeda(melhor)} · meu último ${moeda(this.nossoLance)} · piso ${moeda(piso)} · teto ${moeda(teto)}`)}</p>
              <label>Valor do lance (R$) <input type="number" step="0.01" min="${piso}" max="${teto}" value="${inicial.toFixed(2)}" data-lance-v3></label>
              <p data-lance-v3-info></p>`,
            acoes: [
              { rotulo: 'Cancelar', classe: 'btn--fantasma', acao: (f) => { f(); resolver(null); } },
              { rotulo: 'Confirmar lance', classe: 'btn--perigo', acao: (f, fundo) => { const v = Number(fundo.querySelector('[data-lance-v3]').value); if (!avaliar(v).ok) return; f(); resolver(v); } },
            ],
          });
          const campo = document.querySelector('[data-lance-v3]'); const info = document.querySelector('[data-lance-v3-info]');
          const mostrar = () => {
            const r = avaliar(Number(campo.value));
            const rotulo = r.ok ? (r.classe === 'cobre_melhor' ? '✅ cobre o melhor' : r.classe === 'fechado' ? '🔒 lance único (não dá para mudar depois)' : '↘ intermediário (não cobre o melhor; o portal aceita)') : '⛔ não pode';
            info.textContent = `${rotulo}: ${r.motivo}${r.sugestao != null ? ` Sugestão: ${moeda(r.sugestao)}.` : ''}`;
          };
          campo?.addEventListener('input', mostrar); mostrar();
        });
        if (valor == null) { this.h.falar('Sistema', 'Lance cancelado por você: nada enviado.', 'robo-chat__msg--sistema', { itemId: i.id }); return; }
        if (fase === 'fechada' && !(await LH.confirmar('Confirmar de novo: lance ÚNICO', `Etapa fechada: só 1 lance, sigiloso. Enviar ${moeda(valor)}?`, 'Enviar lance único', true))) return;
        this.h.falar('Sistema', `Enviando ${moeda(valor)} ao portal...`, 'robo-chat__msg--sistema', { itemId: i.id });
        const t0 = Date.now();
        await LH.nuvem.api(`/api/robo/sessoes/${this.sessao.id}/lance`, { metodo: 'POST', corpo: { valor, confirmo_lance_real: true }, limiteMs: 60_000 });
        if (fase === 'fechada') this.fechadoDado = true;
        this.h.falar('Sistema', `✔ Lance de ${moeda(valor)} ACEITO pelo portal (${((Date.now() - t0) / 1000).toFixed(1)} s).`, 'robo-chat__msg--sistema', { itemId: i.id });
      } catch (e) {
        this.h.falar('Sistema', `Lance não enviado: ${e.message}`, 'robo-chat__msg--alerta', { itemId: i.id });
      } finally { this.propondo = false; }
    }

    sessaoMudou(s) {
      const id = this.item.id;
      this.sessao = { ...this.sessao, ...s };
      if (this.painelBll) { this.leituraEm = Math.max(this.leituraEm || 0, Date.parse(s.atualizado_em || '') || 0); if (s.status === 'conectado') this.logoutBll = false; }
      const real = { sessaoId: s.id, modo: s.modo, status: s.status };
      if (s.status === 'pausado') { this.status = 'paused'; this.h.mudar(id, { status: 'paused', real }); }
      else if (s.status === 'conectado' || s.status === 'iniciando' || s.status === 'reconectando') { if (this.status !== 'stopped_at_floor') this.status = 'running'; this.h.mudar(id, { status: this.status, real, reconectando: s.status === 'reconectando' }); }
      else {
        // encerrada ou erro: desliga o tempo real e libera o item.
        const final = this.status === 'stopped_at_floor' ? 'stopped_at_floor' : 'idle';
        this.status = final;
        this.h.mudar(id, { status: final, real: null });
        if (s.status === 'erro') LH.aviso(`Modo real: ${s.erro || 'a sessão parou com erro.'}`, 'perigo', 9000);
        this.desligar();
        this.h.soltar(id, this);
      }
    }

    acao(nome) { return LH.nuvem.api(`/api/robo/sessoes/${this.sessao.id}/${nome}`, { metodo: 'POST' }).catch((e) => LH.aviso(e.message, 'perigo')); }
    pausar() { this.acao('pausar'); }
    retomar() { this.acao('retomar'); }
    parar() { this.acao('parar'); }
    // O formulário grava os limites no banco logo em seguida: o servidor relê do banco.
    atualizarLimites() { setTimeout(() => this.acao('limites'), 1500); }
    desligar() {
      if (this.canal) LH.nuvem.cliente.removeChannel(this.canal); this.canal = null;
      if (this.tickBll) clearInterval(this.tickBll); this.tickBll = null;
      this.painelBll?.remove(); this.painelBll = null;
    }
  }

  /**
   * Inicia um item no modo real. h = ganchos do estado ao vivo
   * { mudar(id, campos), falar(...), prender(id, disputa), soltar(id, disputa) }.
   */
  async function iniciar(i, h, pedidoPronto = null) {
    if (!logado()) { LH.aviso('O modo real precisa de login (não funciona no modo demonstração).', 'alerta', 6000); return; }
    if (i.plataforma === 'pncp') { LH.aviso('O PNCP só publica as compras: edite o item e escolha o portal onde a disputa acontece.', 'alerta', 7000); return; }
    let estado;
    try { estado = await estadoServidor(true); } catch (e) { LH.aviso(e.message, 'perigo'); return; }
    LH.portaisRobo.atualizarServidor(estado.portais);
    if (i.plataforma === 'outros') { LH.aviso('"Outro portal" só funciona na Sala Simulada: escolha o portal da disputa para usar o modo real.', 'alerta', 7000); return; }
    // Compras.gov.br: o gov.br barra o login vindo do servidor (captcha). A sala é lida pelo
    // ROBÔ LOCAL, no computador da pessoa, no Chrome em que ELA entrou no gov.br. Só acompanha.
    if (i.plataforma === 'comprasnet' && !pedidoPronto?.origem) { await iniciarLocal(i, h); return; }
    if (!estado.cofre) { LH.aviso('O modo real está desligado no servidor (falta a chave do cofre, CREDENCIAIS_CHAVE).', 'alerta', 8000); return; }
    let lista;
    try { lista = await credenciais(); } catch (e) { LH.aviso(e.message, 'perigo'); return; }
    if (!lista.some((c) => c.portal === i.plataforma)) {
      LH.aviso(`Salve a credencial do ${LH.portaisRobo.de(i.plataforma).nome} no cofre para conectar.`, 'info');
      const salvou = await abrirCofre({ portal: i.plataforma });
      if (!salvou) return;
    }
    if (!estado.navegador) LH.aviso('Atenção: o servidor ainda não tem o navegador do robô (Playwright) instalado. A conexão vai falhar até ele ser instalado.', 'alerta', 8000);
    const cred = (await credenciais().catch(() => lista)).find((c) => c.portal === i.plataforma) || null;
    const fases = fasesDoPortal(i.plataforma, cred);
    // Atalho do feed ("monitorar"): sem a fase liberada, avisa e não chama o servidor.
    if (pedidoPronto && (!fases.monitorar || (pedidoPronto.modo === 'lances' && !fases.lances))) {
      LH.aviso(`${LH.portaisRobo.de(i.plataforma).nome}: ${fases.fases.find((x) => x.estado !== 'feito')?.texto || 'fase ainda não liberada.'}`, 'alerta', 8000);
      return;
    }
    const pedido = pedidoPronto || await pedirConexao(i, cred);
    if (!pedido) return;
    try {
      const { sessao } = await LH.nuvem.api('/api/robo/sessoes', { metodo: 'POST', corpo: { robo_item_id: i.id, ...pedido } });
      h.mudar(i.id, { empresaId: pedido.empresa_id, pregaoRef: pedido.pregao, loteRef: pedido.lote || null, nossoLance: null, melhorLance: null, fase: null, alertaPiso: null });
      const d = new DisputaRemota({ sessao, item: i, h });
      d.confirmarCada = pedido.confirmar_cada_lance !== false;
      h.prender(i.id, d);
      h.falar('Sistema', `Modo real · ${LH.portaisRobo.de(i.plataforma).nome} · pregão ${pedido.pregao}${pedido.lote ? `, lote ${pedido.lote}` : ''} · ${pedido.modo !== 'lances' ? 'só monitorando' : d.confirmarCada ? 'lance só com o seu clique em Confirmar lance' : `lances AUTOMÁTICOS até o piso ${moeda(i.piso)}`}. Conectando...`, 'robo-chat__msg--sistema', { itemId: i.id });
      await d.ligar();
    } catch (e) {
      LH.aviso(e.message, 'perigo', 8000);
      if (['sem_credencial', 'conta_pendente', 'credencial_bloqueada', 'login_nao_testado'].includes(e.codigo)) abrirCofre({ portal: i.plataforma });
    }
  }

  /** Fala com a extensão LicitaHub Robô (script dela nesta página). Devolve a resposta ou null. */
  function falarComExtensao(msg) {
    return new Promise((resolver) => {
      const tipo = `${msg.tipo}:resposta`;
      const ouvir = (ev) => {
        if (ev.source !== window || ev.origin !== location.origin || ev.data?.de !== 'licitahub-robo' || ev.data.tipo !== tipo) return;
        window.removeEventListener('message', ouvir); clearTimeout(t); resolver(ev.data);
      };
      const t = setTimeout(() => { window.removeEventListener('message', ouvir); resolver(null); }, 15000);
      window.addEventListener('message', ouvir);
      window.postMessage({ de: 'licitahub', ...msg }, location.origin);
    });
  }

  /** Robô local (Compras.gov.br): cria a sessão "só acompanhar" e mostra a chave e o comando. */
  async function iniciarLocal(i, h) {
    // Sem a extensão LicitaHub Robô não trava mais: avisa em "Lances ao vivo" e segue pelo robô local (.exe).
    const avisar = (texto, classe = 'robo-chat__msg--alerta') => h.falar('Sistema', texto, classe, { itemId: i.id });
    if (!extensaoInstalada()) avisar('Extensão LicitaHub Robô não encontrada neste Chrome (a extensão "Preenchimento de Propostas" é outra). Seguindo pelo robô local: abra o LicitaHub-Robo.exe e cole a chave.');
    const pedido = await pedirConexao(i, { portal: i.plataforma, situacao: 'credencial_ok', local: true });
    if (!pedido) { avisar('Conexão cancelada: nada foi enviado ao portal.', 'robo-chat__msg--sistema'); return; }
    // Lances pelo robô local: o servidor só aceita com o portal liberado e ROBO_LOCAL_LANCES=permitir.
    const corpo = { robo_item_id: i.id, ...pedido, origem: 'local' };
    try {
      const { sessao } = await LH.nuvem.api('/api/robo/sessoes', { metodo: 'POST', corpo });
      h.mudar(i.id, { empresaId: pedido.empresa_id, pregaoRef: pedido.pregao, loteRef: pedido.lote || null, nossoLance: null, melhorLance: null, fase: null, alertaPiso: null });
      const d = new DisputaRemota({ sessao, item: i, h });
      h.prender(i.id, d);
      h.falar('Sistema', `Compras.gov.br · pregão ${pedido.pregao}${pedido.lote ? `, item ${pedido.lote}` : ''} · ${pedido.modo === 'lances' ? 'robô dando lances' : 'só acompanhando'} pelo seu computador. Aguardando o robô local...`, 'robo-chat__msg--sistema', { itemId: i.id });
      const comando = `npm run robo-local -- ${sessao.chave_local}`;
      const extensao = document.documentElement.dataset.licitahubRobo;
      const r = extensao ? await falarComExtensao({ tipo: 'robo-local:iniciar', chave: sessao.chave_local }) : null;
      if (r?.ok) {
        LH.aviso(`Extensão LicitaHub Robô: abrindo a sala do pregão ${pedido.pregao} numa aba do Chrome. Se o gov.br pedir, entre nele.`, 'sucesso', 9000);
      } else {
        // Etapa G (ROBO_PAREAMENTO no servidor): código curto no lugar de copiar/colar a chave.
        const codigoPar = estadoCache?.pareamento ? await LH.nuvem.api(`/api/robo/sessoes/${sessao.id}/parear`, { metodo: 'POST' }).catch(() => null) : null;
        if (estadoCache?.pareamento && extensao) LH.aviso('A extensão antiga "LicitaHub Robô" do Chrome está instalada e mostra "desatualizado": ela não é mais usada. Remova em chrome://extensions — o robô do PC (programa) faz tudo.', 'alerta', 12000);
        LH.modal({
          titulo: 'Acompanhar pelo seu computador',
          html: `${r && !r.ok ? `<p class="texto-perigo">A extensão respondeu: ${LH.esc(r.erro || 'erro')}</p>` : ''}
            <ol class="robo-local__passos">
              <li><a class="btn btn--primario" href="https://lstyjthunravkwdszbwi.supabase.co/storage/v1/object/public/downloads/LicitaHub-Robo-1.7.2.zip" download>Baixar o LicitaHub Robô (Windows)</a>, extraia o .zip e abra o <b>LicitaHub-Robo.exe</b> (baixar só na primeira vez).</li>
              <li>Quando ele pedir, <b>cole a chave</b> abaixo e aperte Enter.</li>
              <li>O robô abre o <b>Chrome do robô</b>. Nele, entre no gov.br: CPF e senha, QR code do app gov.br ou <b>Seu certificado digital</b>.</li>
              <li>Pronto: o robô entra na sala sozinho e o status aparece aqui.</li>
            </ol>
            ${codigoPar ? `<p><b>Código para o robô:</b> <span style="font-size:1.6em;letter-spacing:.2em;font-weight:700">${LH.esc(codigoPar.codigo)}</span> <span class="fraco">(vale 2 min, uma vez: digite no robô; não precisa copiar a chave)</span></p>` : ''}
            <p><b>Sua chave:</b></p>
            <pre class="robo-local__comando" style="white-space:pre-wrap;word-break:break-all;user-select:all">${LH.esc(sessao.chave_local)}</pre>
            <p class="fraco">Deixe o computador ligado e a janela do robô aberta durante a disputa. A chave só vale para esta sessão. ${pedido.modo === 'lances' ? 'Os lances são decididos aqui no LicitaHub (piso e teto conferidos também no seu PC) e saem pelo Chrome do robô.' : 'Só envia leituras da sala (nenhum lance).'}</p>
            <p class="fraco">Para quem usa o terminal: <code>${LH.esc(comando)}</code></p>`,
          acoes: [{ rotulo: 'Copiar chave', classe: 'btn--primario', acao: () => { navigator.clipboard?.writeText(sessao.chave_local); LH.aviso('Chave copiada. Cole no LicitaHub Robô.', 'sucesso'); } }, { rotulo: 'Fechar' }],
        });
      }
      await d.ligar();
    } catch (e) {
      LH.aviso(e.message, 'perigo', 8000);
      avisar(`Não conectou: ${e.message}`);
    }
  }

  /** Lista "Sessões abertas" (vivas e presas) com o botão Encerrar. */
  async function sessoesAbertas() {
    const desenhar = async (caixa) => {
      try {
        const { sessoes = [], limite } = await LH.nuvem.api('/api/robo/sessoes');
        caixa.innerHTML = sessoes.length
          ? `<p class="fraco">${sessoes.length} de ${limite || 10} sessões em uso.</p><ul class="lista-simples">${sessoes.map((s) => `<li style="display:flex;gap:8px;align-items:center;justify-content:space-between;margin:6px 0"><span><b>${LH.esc(LH.portaisRobo.de(s.portal).nome)}</b> · pregão ${LH.esc(s.pregao_ref || '—')}${s.lote_ref ? ` · lote ${LH.esc(s.lote_ref)}` : ''} · ${s.modo === 'lances' ? 'lances' : 'SOMBRA'} · ${LH.esc(s.status || '')}${s.presa ? ' <b class="texto-perigo">(presa)</b>' : ''}</span><button type="button" class="btn btn--pequeno" data-encerrar="${LH.esc(s.id)}">Encerrar</button></li>`).join('')}</ul>`
          : '<p>Nenhuma sessão aberta.</p>';
      } catch (e) { caixa.innerHTML = `<p class="texto-perigo">${LH.esc(e.message)}</p>`; }
    };
    const m = LH.modal({ titulo: 'Sessões abertas', html: '<div data-sessoes-lista><p class="fraco">Carregando...</p></div>', acoes: [{ rotulo: 'Fechar' }] });
    const caixa = document.querySelector('[data-sessoes-lista]');
    caixa.addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-encerrar]'); if (!b) return;
      b.disabled = true;
      try { await LH.nuvem.api(`/api/robo/sessoes/${b.dataset.encerrar}/parar`, { metodo: 'POST' }); LH.aviso('Sessão encerrada.', 'sucesso'); }
      catch (e) { LH.aviso(e.message, 'perigo', 8000); }
      await desenhar(caixa);
    });
    await desenhar(caixa);
    return m;
  }

  /** Janela "Instalar extensão (Compras.gov.br)": passo a passo com botão de copiar e detecção automática. */
  function guiaExtensao() {
    const passo = (n, titulo, corpo) => `<li style="margin:10px 0"><b>${n}. ${titulo}</b><div style="margin-top:4px">${corpo}</div></li>`;
    const estadoHtml = () => extensaoInstalada()
      ? `<p class="etapa-portal etapa-portal--ok" style="display:inline-block">${icone('plugue')} Extensão instalada (versão ${LH.esc(extensaoInstalada())}). Agora entre no gov.br neste Chrome e conecte ao pregão.</p>`
      : `<p class="fraco">${icone('plugue')} Aguardando a instalação... esta janela avisa sozinha quando a extensão aparecer (recarregue esta página do LicitaHub depois de instalar).</p>`;
    const html = `
      <p>A extensão só <b>lê</b> a sala de disputa do Compras.gov.br e manda ao robô. Ela não guarda senha e não dá lances. Faça isto <b>uma vez só</b>, neste Chrome.</p>
      <ol class="robo-guia__passos" style="list-style:none;padding:0">
        ${passo(1, 'Baixe a extensão', `<a class="btn btn--primario btn--pequeno" href="${ZIP_EXTENSAO}" download="licitahub-robo.zip">Baixar a extensão (.zip)</a>`)}
        ${passo(2, 'Extraia o arquivo', 'Na pasta <b>Downloads</b>, clique com o botão direito em <b>licitahub-robo.zip</b> &gt; <b>Extrair tudo</b> &gt; <b>Extrair</b>. Vai aparecer a pasta <b>licitahub-robo</b>. <b>Não apague essa pasta</b>: o Chrome usa ela.<br><small class="fraco">Extrair sozinho não faz nada aparecer. Isso é normal: siga para o passo 3.</small>')}
        ${passo(3, 'Abra a página de extensões do Chrome', `O Chrome não deixa sites abrirem essa página. Clique em copiar, abra uma <b>nova aba</b> (Ctrl+T), cole na barra de endereço (Ctrl+V) e aperte <b>Enter</b>.<br><button type="button" class="btn btn--pequeno" data-copiar-ext><code>chrome://extensions</code> · Copiar</button>`)}
        ${passo(4, 'Ligue o "Modo do desenvolvedor"', 'É a chave no <b>canto superior direito</b> da página de extensões.')}
        ${passo(5, 'Clique em "Carregar sem compactação"', 'O botão aparece no canto superior esquerdo. Escolha a pasta <b>licitahub-robo</b> do passo 2 (a pasta, não o .zip) e clique em <b>Selecionar pasta</b>.')}
        ${passo(6, 'Volte aqui', 'Recarregue esta aba do LicitaHub (F5). A linha abaixo fica verde quando a extensão for reconhecida.')}
      </ol>
      <div data-ext-estado>${estadoHtml()}</div>`;
    const m = LH.modal({ titulo: 'Instalar a extensão do Compras.gov.br', html, acoes: [{ rotulo: 'Fechar' }] });
    const caixa = document.querySelector('[data-ext-estado]')?.parentElement;
    if (!caixa) return m;
    caixa.addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-copiar-ext]'); if (!b) return;
      try { await navigator.clipboard.writeText('chrome://extensions'); b.innerHTML = '<code>chrome://extensions</code> · Copiado! Cole numa nova aba'; }
      catch { LH.aviso('Não consegui copiar. Digite chrome://extensions numa nova aba.', 'alerta', 8000); }
    });
    const atualizar = () => { const e = caixa.querySelector('[data-ext-estado]'); if (e) e.innerHTML = estadoHtml(); };
    window.addEventListener('licitahub-robo:pronto', atualizar);
    const t = setInterval(() => { if (!caixa.isConnected) { clearInterval(t); window.removeEventListener('licitahub-robo:pronto', atualizar); return; } atualizar(); }, 2000);
    return m;
  }

  LH.roboReal = { abrirCofre, iniciar, estadoServidor, credenciais, sessoesAbertas, guiaExtensao };
}());
