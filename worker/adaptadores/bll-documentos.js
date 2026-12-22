// Documentos da proposta (21/12/2026). Regras puras, sem acesso a portal.
//
// O que foi VISTO na BLL (leitura de 21/12/2026, processo já salvo à mão em 18/12):
//  - aba "Documentos" do processo: botão title="Documentos exigidos no processo" abre uma janela
//    (id aleatório) com a tabela Documento | Obrigatório ("SIM"/"NÃO"). A lista muda por edital.
//  - tela da proposta: janela #DocumentModal, tabela #tableDocumentsAttached, colunas
//    Documento | Nome do arquivo | Upload em | Expira em | Obrigatório; linhas com id; campo
//    ServerFileName vazio = sem arquivo. Os campos dos itens NÃO ficam travados.
// PENDENTE (sem captura real): como a BLL anexa documentos numa proposta NOVA (de onde pega os
// arquivos). Por isso o anexo fica atrás de AnexadorDocumentos e marcado pendente.

/** Ordem por portal. null = PENDENTE (sem evidência): o robô não decide sozinho. */
export const DOCUMENTOS_POR_PORTAL = {
  bll: { documentosAntesDaProposta: true }, // provado: a BLL recusa Salvar sem os obrigatórios
  comprasgov: { documentosAntesDaProposta: false }, // anexos vão depois, quando o pregoeiro pede (mapeado 06/12)
  licitanet: null,
  bbmnet: null,
};

export const AVISO_DIAS = 3;

const normalizar = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** "19/02/2027" -> Date (meia-noite, horário local) ou null. */
export function lerData(t) {
  const m = String(t || '').match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return null;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return d.getDate() === Number(m[1]) ? d : null;
}

const diaDe = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/**
 * Cruza o que o EDITAL exige com a tabela da PROPOSTA.
 *  exigidos:   [{ nome, obrigatorio }] (aba Documentos do edital)
 *  naProposta: [{ id, nome, arquivo, expira, obrigatorio }] (tabela #tableDocumentsAttached)
 * Devolve { itens: [{ nome, obrigatorio, arquivo, expira, situacao, dias }], bloqueios, avisos }.
 * situacao: ok | vence_hoje | vence_logo | vencido | falta | sem_validade | opcional_ausente | fora_da_tela
 * Vencido = "Expira em" antes de hoje (vale até o fim do dia). Vence em até 3 dias = aviso.
 */
export function situacaoDocumentos({ exigidos, naProposta, hoje = new Date(), avisoDias = AVISO_DIAS }) {
  const base = diaDe(hoje);
  const porNome = new Map((naProposta || []).map((d) => [normalizar(d.nome), d]));
  const lista = (exigidos || []).map((e) => ({ ...e, doEdital: true }));
  // Linha obrigatória na proposta que o edital não listou: entra também (na dúvida, confere).
  for (const d of naProposta || []) if (d.obrigatorio && !lista.some((e) => normalizar(e.nome) === normalizar(d.nome))) lista.push({ nome: d.nome, obrigatorio: true, doEdital: false });
  const itens = lista.map((e) => {
    const d = porNome.get(normalizar(e.nome));
    const obrigatorio = !!e.obrigatorio || !!d?.obrigatorio;
    const base0 = { nome: e.nome, obrigatorio, arquivo: d?.arquivo || '', expira: d?.expira || '', dias: null };
    if (!d) return { ...base0, situacao: obrigatorio ? 'fora_da_tela' : 'opcional_ausente' };
    if (!d.arquivo) return { ...base0, situacao: obrigatorio ? 'falta' : 'opcional_ausente' };
    const exp = lerData(d.expira);
    if (!exp) return { ...base0, situacao: obrigatorio ? 'sem_validade' : 'ok' };
    const dias = Math.round((exp - base) / 86_400_000);
    if (dias < 0) return { ...base0, dias, situacao: obrigatorio ? 'vencido' : 'ok' };
    if (dias === 0) return { ...base0, dias, situacao: 'vence_hoje' }; // ainda vale hoje, mas pode vencer antes da habilitação
    return { ...base0, dias, situacao: dias <= avisoDias ? 'vence_logo' : 'ok' };
  });
  const bloqueios = itens.filter((i) => ['falta', 'vencido', 'fora_da_tela', 'sem_validade'].includes(i.situacao));
  const avisos = itens.filter((i) => i.situacao === 'vence_logo' || i.situacao === 'vence_hoje');
  return { itens, bloqueios, avisos };
}

/** Frase para a tela, por situação. */
export const TEXTO_SITUACAO = {
  ok: 'ok', vence_hoje: 'vence hoje, pode vencer antes da habilitação', vence_logo: 'vence logo', vencido: 'vencido', falta: 'falta',
  sem_validade: 'sem data de validade legível', opcional_ausente: 'opcional, sem arquivo', fora_da_tela: 'não aparece na tela da proposta',
};

/**
 * Roda DENTRO da página do PROCESSO, com a janela "Documentos exigidos no processo" aberta.
 * Acha a tabela cujo cabeçalho é exatamente Documento | Obrigatório. null = não achou (ilegível).
 * "SIM" = obrigatório; "NÃO" = opcional; qualquer outro texto = obrigatório (na dúvida, confere).
 */
export function exigidosDoEditalNaPagina() {
  const limpar = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  const tabela = [...document.querySelectorAll('table')].find((t) => {
    const th = [...t.querySelectorAll('tr')][0]?.querySelectorAll('th');
    return th && th.length === 2 && /^documento$/i.test(limpar(th[0].textContent)) && /^obrigat[oó]rio$/i.test(limpar(th[1].textContent));
  });
  if (!tabela) return null;
  return [...tabela.querySelectorAll('tr')].slice(1).map((tr) => [...tr.querySelectorAll('td')].map((td) => limpar(td.textContent)))
    .filter((c) => c.length >= 2 && c[0])
    .map((c) => ({ nome: c[0], obrigatorio: !/^n[aã]o$/i.test(c[1]) }));
}

/**
 * Interface do ANEXO de documentos numa proposta. anexar(adaptador, vazios) tenta pôr arquivo nas
 * linhas vazias e devolve quando terminar; quem relê e decide é o adaptador.
 * pendente = true: o jeito real ainda não foi provado; o adaptador NÃO usa sem permissão explícita.
 */
export class AnexadorDocumentos {
  get pendente() { return true; }
  get descricao() { return 'anexo de documentos'; }
  // eslint-disable-next-line no-unused-vars
  async anexar(_adaptador, _vazios) { throw new Error('AnexadorDocumentos.anexar não implementado.'); }
}

/**
 * PENDENTE: usa a função da própria página AddLastDocuments() (vista no código da BLL), que pelo nome
 * puxa o último documento enviado de cada tipo. NUNCA testada numa proposta nova: fica pendente até
 * o teste real (PONTO 2).
 */
export class AnexadorUltimosDocumentosBll extends AnexadorDocumentos {
  constructor(funcao = 'AddLastDocuments') { super(); this.funcao = funcao; }
  get descricao() { return `função da página ${this.funcao} (PENDENTE de teste real)`; }
  async anexar(adaptador) {
    return adaptador.pagina.evaluate((fn) => { if (typeof window[fn] !== 'function') return false; window[fn](); return true; }, this.funcao).catch(() => false);
  }
}
