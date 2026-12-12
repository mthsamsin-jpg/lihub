// Combinado entre o LicitaHub Robô (PC) e o servidor (Robô local · Parte 4).
//
// - Versão: o robô manda X-Robo-Versao; abaixo da mínima o servidor responde 426 e o
//   programa pede para baixar de novo (evita robô velho com regra velha numa disputa).
// - Instância: cada execução do programa tem um id (X-Robo-Instancia). Uma sessão ou tarefa
//   aceita UM robô por vez: um segundo programa aberto com a mesma chave é recusado (409),
//   senão o mesmo lance poderia sair duas vezes. Se o dono ficar mudo (PC travou), outro assume.

export const VERSAO_ROBO_LOCAL = '1.7.2'; // 1.7.2: anexos com captura + confirmação, lotes condicionais. // 1.7.1 (12/12/2026): proposta da BLL preenchida pelo LicitaHub (BLL_PROPOSTA=0 por padrão; nunca clica Salvar). // 1.7.0 (12/12/2026): modo BLL (leitura no Chrome da pessoa + lance com confirmação; BLL_LANCE=0 e BLL_AUTO=0 por padrão)
export const VERSAO_MINIMA = '1.3.0';
// Lances (assistido/automático) exigem o robô que confere a leitura da sala (Etapa 0.5).
export const VERSAO_MINIMA_LANCES = '1.4.0';
// Etapa 4 (flag ROBO_LEITURA_V2): dupla leitura no PC antes do clique. Exe 1.5.0 publicado em 11/12/2026.
export const VERSAO_MINIMA_DUPLA_LEITURA = '1.5.0';
// Zip versionado (o da 1.3.x, LicitaHub-Robo-Windows.zip, fica no Storage para rollback).
export const LINK_DOWNLOAD = 'https://lstyjthunravkwdszbwi.supabase.co/storage/v1/object/public/downloads/LicitaHub-Robo-1.7.2.zip'; // 1.7.1, 1.7.0, 1.6.1 e 1.5.1 ficam no Storage (rollback = voltar este link)

const partes = (v) => String(v || '0').split('.').map((n) => Number(n) || 0);
export function versaoAtende(v, minima = VERSAO_MINIMA) {
  const a = partes(v); const b = partes(minima);
  for (let i = 0; i < 3; i += 1) { if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0); }
  return true;
}

export function conferirVersao(v) {
  if (!versaoAtende(v)) {
    throw Object.assign(new Error(`Este LicitaHub Robô está desatualizado (versão ${v || 'antiga'}). Baixe a versão nova em ${LINK_DOWNLOAD}`), { status: 426, codigo: 'robo_desatualizado' });
  }
}

/** Sessão de lances com robô do PC antigo: recusa (426). SOMBRA continua aceita. */
export function conferirVersaoLances(v) {
  if (!versaoAtende(v, VERSAO_MINIMA_LANCES)) {
    throw Object.assign(new Error(`Este LicitaHub Robô (versão ${v || 'antiga'}) é anterior à ${VERSAO_MINIMA_LANCES} e não confere a leitura da sala: só pode ser usado em SOMBRA. Para lances, baixe a versão nova em ${LINK_DOWNLOAD}`), { status: 426, codigo: 'robo_desatualizado' });
  }
}

/**
 * Trava de UM robô por sessão. dono = { instancia, vivoEm } guardado no objeto alvo.
 * Lança 409 se outra instância está viva; assume se o dono sumiu há mais de silencioMs.
 */
export function reivindicar(alvo, instancia, { silencioMs = 45_000, agora = Date.now() } = {}) {
  const id = String(instancia || '').slice(0, 64);
  if (!id) throw Object.assign(new Error('Robô sem identificação: baixe a versão nova do LicitaHub Robô.'), { status: 426, codigo: 'robo_desatualizado' });
  const d = alvo.dono;
  if (d && d.instancia !== id && agora - d.vivoEm < silencioMs) {
    throw Object.assign(new Error('Outro LicitaHub Robô já está cuidando desta sessão (o programa foi aberto duas vezes?). Feche esta janela e deixe só um aberto.'), { status: 409, codigo: 'robo_duplicado' });
  }
  alvo.dono = { instancia: id, vivoEm: agora };
}
