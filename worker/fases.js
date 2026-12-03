// Fases do modo real do Robô Turbo 2.0 e travas de segurança.
//
// Dois eixos independentes decidem o que o robô pode fazer num portal:
//
// 1) ETAPA DO PORTAL (global, depende de nós: o mapeamento da página)
//      mapeamento  nada conferido ainda
//      login       login mapeado e conferido: o robô sabe entrar (teste de login)
//      leitura     sala de disputa mapeada e conferida "só monitorando": acompanhamento ao vivo
//      lances      envio de lances conferido: o robô pode dar lances reais
//
// 2) SITUAÇÃO DA CREDENCIAL (por usuário e portal, depende da conta no portal)
//      sem_credencial        nada salvo no cofre (não é gravado: é a ausência da linha)
//      nao_testada           salva, mas o login ainda não foi testado
//      aguardando_validacao  o portal ainda não aprovou o cadastro
//      credencial_ok         o último teste/conexão entrou no portal
//      bloqueada             senha recusada, conta suspensa ou verificação humana (captcha)
//
// Fluxo: 1) testar o login (sem pregão)  ->  2) monitorar um pregão real
// (sem lances)  ->  3) lances reais, começando por itens de valor baixo.

export const ETAPAS_PORTAL = Object.freeze(['mapeamento', 'login', 'leitura', 'lances']);
export const SITUACOES_CREDENCIAL = Object.freeze(['nao_testada', 'aguardando_validacao', 'credencial_ok', 'bloqueada']);

const ordem = (etapa) => Math.max(0, ETAPAS_PORTAL.indexOf(etapa));
/** A etapa do portal chega pelo menos até "minima"? */
export const etapaAtinge = (etapa, minima) => ordem(etapa) >= ordem(minima);

/** Etapa de um mapa de seletores. validado: true (legado) = lances liberados. */
export function etapaDoPortal(sel) {
  if (sel?.validado) return 'lances';
  return ETAPAS_PORTAL.includes(sel?.etapa) ? sel.etapa : 'mapeamento';
}

const sem = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Traduz a falha de um login no que ela diz sobre a CONTA.
 * Devolve { situacao, detalhe } ou null quando a falha não é da conta
 * (rede, tempo esgotado, navegador, tela mudou): nesse caso a situação não muda.
 */
export function classificarFalhaLogin(erro) {
  const codigo = erro?.codigo;
  const texto = sem(erro?.message);
  if (codigo === 'captcha') return { situacao: 'bloqueada', detalhe: 'O portal pediu verificação humana (captcha). O robô não contorna essa proteção: entre uma vez pelo navegador e tente de novo mais tarde.' };
  if (codigo === 'conta_pendente') return { situacao: 'aguardando_validacao', detalhe: erro.message };
  if (codigo === 'conta_bloqueada') return { situacao: 'bloqueada', detalhe: erro.message };
  if (codigo !== 'login') return null;
  if (/analise|aguardando|pendente|nao (foi )?(aprovad|validad|ativad|homologad)|em validacao|confirme seu (e-?mail|cadastro)|ativacao/.test(texto)) {
    return { situacao: 'aguardando_validacao', detalhe: erro.message };
  }
  if (/senha|usuario|e-?mail|invalid|incorret|bloquead|suspens|inativ|desativad|tentativas/.test(texto)) {
    return { situacao: 'bloqueada', detalhe: erro.message };
  }
  return null; // "não consegui confirmar o login": pode ser a tela, não a conta
}

const MSG_SITUACAO = {
  aguardando_validacao: 'Sua conta neste portal ainda está em validação. Quando o portal aprovar, use "Testar login" no cofre.',
  bloqueada: 'O último login neste portal foi recusado. Confira a senha no cofre (ou a conta no portal) e use "Testar login".',
};

/**
 * O robô pode abrir uma sessão real? Devolve { ok: true } ou { ok: false, codigo, mensagem, status }.
 *   modo: 'monitorar' | 'lances'
 *   permitirNaoValidado: só para mapear em ambiente de teste (ROBO_SELETORES_NAO_VALIDADOS=permitir)
 */
export function podeConectar({ etapaPortal, situacaoCredencial, modo, permitirNaoValidado = false }) {
  if (!situacaoCredencial || situacaoCredencial === 'sem_credencial') {
    return { ok: false, status: 409, codigo: 'sem_credencial', mensagem: 'Salve a credencial deste portal no cofre antes de conectar.' };
  }
  if (MSG_SITUACAO[situacaoCredencial]) {
    return { ok: false, status: 409, codigo: situacaoCredencial === 'bloqueada' ? 'credencial_bloqueada' : 'conta_pendente', mensagem: MSG_SITUACAO[situacaoCredencial] };
  }
  if (modo === 'lances') {
    if (!etapaAtinge(etapaPortal, 'lances')) {
      return { ok: false, status: 409, codigo: 'lances_nao_liberados', mensagem: 'Os lances reais ainda não foram liberados neste portal: primeiro a leitura da sala é conferida "só monitorando" numa disputa real.' };
    }
    if (situacaoCredencial !== 'credencial_ok') {
      return { ok: false, status: 409, codigo: 'login_nao_testado', mensagem: 'Antes de dar lances reais, teste o login deste portal no cofre ("Testar login").' };
    }
    return { ok: true };
  }
  if (!etapaAtinge(etapaPortal, 'leitura') && !permitirNaoValidado) {
    return {
      ok: false, status: 409, codigo: 'leitura_nao_validada',
      mensagem: etapaAtinge(etapaPortal, 'login')
        ? 'O robô já sabe entrar neste portal, mas a sala de disputa ainda está sendo mapeada. Por enquanto, use "Testar login" no cofre e a Sala Simulada.'
        : 'Este portal ainda está em adaptação para o modo real. Use a Sala Simulada.',
    };
  }
  return { ok: true };
}

/**
 * Cautela nos primeiros lances reais: enquanto a organização tiver menos de
 * "sessoesMinimas" disputas reais concluídas, o valor total do item (teto x quantidade)
 * não pode passar de "limite". limite = 0 desliga a regra.
 */
export function cautelaInicial({ teto, quantidade = 1, sessoesConcluidas = 0, limite = 2000, sessoesMinimas = 3 }) {
  if (!limite || sessoesConcluidas >= sessoesMinimas) return { ok: true };
  const total = Number(teto || 0) * Math.max(1, Number(quantidade) || 1);
  if (total <= limite) return { ok: true };
  const reais = (v) => `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return {
    ok: false, status: 409, codigo: 'cautela_inicial',
    mensagem: `Nas ${sessoesMinimas} primeiras disputas com lances reais, o robô só opera itens de até ${reais(limite)} no total (teto x quantidade). Este item soma ${reais(total)}. Comece por um item menor e acompanhe a disputa.`,
  };
}

// --- Fornecedor (Cadastro de Fornecedor <-> robô <-> credencial do portal) ---

const soDigitos = (v) => String(v ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
const PORTES_ME_EPP = new Set(['MEI', 'ME', 'EPP']);

/**
 * Confere se a empresa (Cadastro de Fornecedor) pode operar este item.
 * Devolve { ok: true } ou { ok: false, status, codigo, mensagem }.
 */
export function conferirFornecedor({ empresa, item, modo = 'monitorar' }) {
  if (!empresa) {
    return { ok: false, status: 409, codigo: 'sem_fornecedor', mensagem: 'Escolha a empresa (Cadastro de Fornecedor) que vai disputar este item antes de conectar o robô.' };
  }
  if (empresa.organizacao_id && item?.organizacaoId && empresa.organizacao_id !== item.organizacaoId) {
    return { ok: false, status: 404, codigo: 'sem_fornecedor', mensagem: 'Empresa não encontrada.' };
  }
  if (empresa.ativo === false) {
    return { ok: false, status: 409, codigo: 'fornecedor_inativo', mensagem: 'Esta empresa está desativada no Cadastro de Fornecedor.' };
  }
  if (soDigitos(empresa.cnpj).length !== 14) {
    return { ok: false, status: 409, codigo: 'fornecedor_cnpj', mensagem: 'O CNPJ da empresa no Cadastro de Fornecedor está incompleto.' };
  }
  // Benefício da LC 123 (ME/EPP) nunca é presumido: só vale se o cadastro diz que a empresa é ME/EPP.
  if (modo === 'lances' && ['me', 'epp'].includes(item?.nossoPorte) && !PORTES_ME_EPP.has(String(empresa.porte || '').toUpperCase())) {
    return { ok: false, status: 409, codigo: 'porte_divergente', mensagem: 'O item está marcado como ME/EPP, mas o Cadastro de Fornecedor não declara esse porte. Ajuste o porte do item para "demais" ou o cadastro da empresa.' };
  }
  return { ok: true };
}

/** Foto da empresa e da credencial no momento em que a sessão foi aberta (auditoria). */
export function snapshotFornecedor(empresa, { situacaoCredencial = null, loginMascarado = null, agora = new Date() } = {}) {
  return {
    empresa_id: empresa.id,
    cnpj: soDigitos(empresa.cnpj),
    razao_social: String(empresa.razao_social || '').trim(),
    nome_fantasia: empresa.nome_fantasia || null,
    porte: empresa.porte || null,
    // A declaração ME/EPP nunca vai marcada por padrão: precisa de ação explícita na proposta.
    declaracao_me_epp: false,
    credencial_situacao: situacaoCredencial,
    credencial_login: loginMascarado,
    em: agora.toISOString(),
  };
}

/**
 * Procura o CNPJ esperado no texto da página do portal (logado).
 * 'ok' achou o CNPJ esperado | 'divergente' só há outro(s) CNPJ | 'ausente' nenhum CNPJ na página.
 */
export function cnpjNaPagina(texto, cnpjEsperado) {
  const alvo = soDigitos(cnpjEsperado);
  // Só CNPJ formatado (00.000.000/0000-00, também alfanumérico) ou 14 dígitos seguidos.
  const achados = (String(texto || '').toUpperCase().match(/\b[0-9A-Z]{2}\.[0-9A-Z]{3}\.[0-9A-Z]{3}\/[0-9A-Z]{4}-\d{2}\b|\b\d{14}\b/g) || [])
    .map(soDigitos);
  if (achados.includes(alvo)) return 'ok';
  return achados.length ? 'divergente' : 'ausente';
}

/**
 * CHECKLIST UNIFORME de cada portal (as 4 etapas do modo real). Uma etapa só conta como
 * CONFERIDA quando o mapa traz a data da prova real (seletores.js -> conferido.<etapa>:
 * "aaaa-mm-dd · o que foi visto"). A etapa de LIBERAÇÃO (etapa/validado) é outra coisa:
 * diz o que o robô tem permissão de fazer; o checklist diz o que já foi visto funcionando.
 *   login     o robô entra com a conta do cliente
 *   proposta  cadastro da proposta antes do pregão
 *   sala      acompanhar uma disputa ABERTA ao vivo
 *   lance     enviar lance e ver o portal aceitar
 * "mapa" diz se os campos já estão preenchidos (pendentes = o que falta).
 */
export const ETAPAS_CHECKLIST = Object.freeze(['login', 'proposta', 'sala', 'lance']);
export function checklistDoPortal(sel, pendentesDe) {
  const etapas = Object.fromEntries(ETAPAS_CHECKLIST.map((e) => {
    const pendentes = pendentesDe(sel, [e]);
    const prova = sel?.conferido?.[e] || null;
    return [e, { conferido: !!prova, prova, mapa: pendentes.length === 0, pendentes }];
  }));
  return { etapas, completo: Object.values(etapas).every((e) => e.conferido) };
}
