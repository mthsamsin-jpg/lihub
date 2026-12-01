// Vigia de propostas do Robô Turbo 2.0: avisa por e-mail quando um pregão em que a
// empresa tem proposta vai para a disputa. Só LÊ a página "Propostas" do portal
// (BLL, perfil de operador): nunca envia proposta nem lance.
//
// Alertas (cada um vai uma única vez por processo e horário de disputa):
//   agendada   proposta encontrada com disputa marcada no futuro
//   em_breve   faltam até "antecedenciaMin" minutos para a disputa
//   disputa    o portal mostra a situação DISPUTA
import fs from 'node:fs/promises';
import path from 'node:path';
import { enviarEmail } from './notificacoes.js';

const sem = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();
const DATA = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})$/;

/** "09/11/2026 09:00" (horário de Brasília) -> Date, ou null. */
export function dataBrasilia(texto) {
  const m = DATA.exec(String(texto || '').trim());
  return m ? new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:00-03:00`) : null;
}

/**
 * Linhas da tabela de propostas da BLL -> objetos.
 * Colunas: [botão, Promotor, Processo, Modalidade, Cidade, Situação, Fim propostas, Disputa, Atualizada em, ...]
 */
export function lerPropostasBll(linhas) {
  const vistos = new Set();
  const saida = [];
  for (const c of linhas || []) {
    if (!Array.isArray(c)) continue;
    // Ancora na primeira dupla de datas (fim das propostas, disputa): a tabela às vezes
    // traz linhas de layout com colunas deslocadas.
    const i = c.findIndex((v, k) => k >= 5 && DATA.test(v || '') && DATA.test(c[k + 1] || ''));
    if (i < 0) continue;
    const p = {
      promotor: c[i - 5], processo: c[i - 4], modalidade: c[i - 3], cidade: c[i - 2], situacao: sem(c[i - 1]),
      fimPropostas: dataBrasilia(c[i]), disputa: dataBrasilia(c[i + 1]), disputaTexto: c[i + 1],
    };
    if (!p.promotor || !/\d+\/\d+/.test(p.processo || '')) continue;
    const chave = `${p.promotor}|${p.processo}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    saida.push(p);
  }
  return saida;
}

const ENCERRADAS = /HOMOLOG|ADJUDIC|CANCEL|FRACASS|REVOG|ANULAD|DESERT|RESULTADO FINAL|HABILITA|JULGAMENTO/;

/**
 * Decide os alertas novos. "avisados" é o conjunto de chaves já enviadas (não é alterado aqui).
 * Devolve [{ chave, motivo, proposta, texto }].
 */
export function alertasDasPropostas(propostas, { agora = new Date(), avisados = new Set(), antecedenciaMin = 60 } = {}) {
  const novos = [];
  for (const p of propostas) {
    if (!p.disputa || ENCERRADAS.test(p.situacao)) continue;
    const base = `${p.promotor}|${p.processo}|${p.disputaTexto}`;
    const quando = p.disputaTexto.replace(' ', ' às ');
    const nome = `${p.modalidade.toLowerCase()} ${p.processo} (${p.promotor}, ${p.cidade})`;
    const faltaMin = (p.disputa.getTime() - agora.getTime()) / 60_000;
    const add = (motivo, texto) => { const chave = `${base}|${motivo}`; if (!avisados.has(chave)) novos.push({ chave, motivo, proposta: p, texto }); };
    if (/DISPUTA/.test(p.situacao) && !/AGUARDANDO/.test(p.situacao)) {
      add('disputa', `A disputa do ${nome} começou (marcada para ${quando}). Abra o LicitaHub e conecte o Robô Turbo 2.0 para acompanhar.`);
    } else if (faltaMin <= antecedenciaMin && faltaMin > -30) {
      add('em_breve', `A disputa do ${nome} começa ${faltaMin > 1 ? `em ${Math.round(faltaMin)} minutos` : 'agora'} (${quando}).`);
    } else if (faltaMin > antecedenciaMin) {
      add('agendada', `A empresa tem proposta no ${nome}. Disputa marcada para ${quando}.`);
    }
  }
  return novos;
}

export function montarEmailProposta(alerta, { empresa = 'sua empresa', site = 'https://usolicitahub.com.br' } = {}) {
  const p = alerta.proposta;
  const titulo = { disputa: 'Disputa começou', em_breve: 'Disputa em breve', agendada: 'Disputa marcada' }[alerta.motivo];
  const assunto = `${titulo} · ${p.processo} · ${p.promotor}`;
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const texto = `${alerta.texto}\n\nEmpresa: ${empresa}\nAcompanhe: ${site}/app.html#/robo\n\nAviso do vigia de propostas do Robô Turbo 2.0 (só leitura do portal).`;
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;padding:24px 12px;background:#f4f6f9;font-family:Arial,Helvetica,sans-serif;color:#1f2937">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;border:1px solid #e5e7eb"><tr><td style="padding:24px 26px">
<p style="margin:0 0 4px;font-size:13px;color:#0284c7;font-weight:bold">Uso LicitaHub · Robô Turbo 2.0</p>
<h1 style="margin:0 0 14px;font-size:19px;line-height:1.3;color:#111827">${esc(titulo)}: ${esc(p.processo)}</h1>
<p style="margin:0 0 8px;font-size:15px;line-height:1.6">${esc(alerta.texto)}</p>
<p style="margin:0 0 18px;font-size:13px;color:#6b7280">Empresa: ${esc(empresa)}</p>
<a href="${site}/app.html#/robo" style="display:inline-block;padding:11px 20px;background:#0284c7;color:#fff;border-radius:8px;font-weight:bold;text-decoration:none">Abrir o Robô Turbo 2.0</a>
</td></tr></table></body></html>`;
  return { assunto, texto, html };
}

/**
 * Vigia de UM portal (BLL) para cada credencial credencial_ok do cofre.
 * verificar() faz uma rodada: login, lê propostas, envia os alertas novos.
 */
export function criarVigiaPropostas({
  admin, cofre, criarAdaptador, canais, log = console, arquivoEstado, antecedenciaMin = 60,
  enviar = (msg) => enviarEmail(msg, canais.email), agora = () => new Date(),
}) {
  let rodando = false;
  async function lerEstado() {
    try { return JSON.parse(await fs.readFile(arquivoEstado, 'utf8')); } catch { return { avisados: [] }; }
  }
  async function gravarEstado(estado) {
    await fs.mkdir(path.dirname(arquivoEstado), { recursive: true });
    await fs.writeFile(arquivoEstado, JSON.stringify(estado, null, 1));
  }

  async function verificar() {
    if (rodando) return { pulou: true };
    if (!canais?.email) { log.aviso?.('Vigia de propostas: sem RESEND_API_KEY, nenhum e-mail sai.'); return { pulou: true }; }
    rodando = true;
    const resumo = { contas: 0, propostas: 0, alertas: 0, erros: [] };
    try {
      const estado = await lerEstado();
      const avisados = new Set(estado.avisados);
      const { data: linhas, error } = await admin.from('portal_credentials')
        .select('user_id, segredo_cifrado').eq('portal', 'bll').eq('situacao', 'credencial_ok');
      if (error) throw new Error(error.message);
      for (const l of linhas || []) {
        resumo.contas += 1;
        const { data: u } = await admin.auth.admin.getUserById(l.user_id);
        const email = u?.user?.email;
        if (!email) continue;
        const credencial = cofre.decifrar(l.segredo_cifrado, { dono: l.user_id, portal: 'bll' });
        const adaptador = criarAdaptador(credencial);
        try {
          await adaptador.abrir();
          await adaptador.login();
          const propostas = lerPropostasBll(await adaptador.listarPropostas());
          resumo.propostas += propostas.length;
          const conta = await adaptador.pagina.locator('a.dropdown-toggle').last().innerText().catch(() => '');
          for (const a of alertasDasPropostas(propostas, { agora: agora(), avisados, antecedenciaMin })) {
            await enviar({ para: email, ...montarEmailProposta(a, { empresa: conta.trim() || undefined, site: canais.site }) });
            avisados.add(a.chave);
            resumo.alertas += 1;
            log.info?.(`Vigia de propostas: alerta "${a.motivo}" ${a.proposta.processo} (${a.proposta.promotor}).`);
          }
        } catch (e) {
          resumo.erros.push(e.message);
          log.erro?.(`Vigia de propostas (BLL): ${e.message}`);
        } finally {
          await adaptador.close();
        }
      }
      // Guarda só as últimas chaves (o arquivo não cresce sem limite).
      await gravarEstado({ avisados: [...avisados].slice(-500), em: agora().toISOString() });
    } finally {
      rodando = false;
    }
    return resumo;
  }
  return { verificar };
}
