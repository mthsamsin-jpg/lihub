// Etapa C: a BLL no robô do PC. Usa a aba da BLL no Chrome da PRÓPRIA pessoa (CDP), já logada por ela.
// Nunca abre navegador, nunca digita senha, nunca resolve captcha: com desafio na tela, avisa e espera.
// Lance só com BLL_LANCE=1 neste PC; automático só com BLL_AUTO=1 (e depois do 1º lance provado).
import { ErroAdaptador } from './base.js';
import { BllAdapter, SELETOR_CAPTCHA } from './BllAdapter.js';
import { SELETORES } from './seletores.js';
import { bllLancePC, bllAutoPC } from '../bll-flags.js';
import { provarAceite, eMascarado, formatarMoedaBll } from '../bll-lance.js';

const dorme = (ms) => new Promise((r) => { setTimeout(r, ms); });

export const MSG_CAPTCHA = '🧩 CAPTCHA — resolva na tela da BLL. O robô espera você (não envia nada de novo).';

/** Aba da BLL com a sala (lista de lotes) aberta, entre as abas do Chrome do robô. */
export async function acharAbaBll(paginas, seletorLinha = SELETORES.bll.sala.linhaLote) {
  for (const p of paginas || []) {
    if (!/bllcompras\.com/i.test(p.url?.() || '')) continue;
    const n = await p.locator(seletorLinha).count().catch(() => 0);
    if (n > 0) return p;
  }
  return null;
}

export class BllPcAdapter extends BllAdapter {
  constructor(deps = {}) {
    const envPC = deps.envPC || process.env;
    // Mapa da BLL com o envio liberado SÓ pela flag local (BLL_LANCE=1, ligada no pré-voo da Etapa G).
    super({ ...deps, credencial: null, env: { ROBO_BLL_SERVIDOR: '0' }, seletores: { ...SELETORES.bll, validado: bllLancePC(envPC) } });
    this.envPC = envPC;
    this.avisar = deps.avisar || (() => {});
    this.esperaCaptchaMs = deps.esperaCaptchaMs ?? 180_000;
    this.olharCaptchaMs = deps.olharCaptchaMs ?? 1_000;
  }

  async abrir() { throw new ErroAdaptador('No PC o robô usa o SEU Chrome: não abre navegador próprio.', 'pc'); }
  async login() { throw new ErroAdaptador('No PC o robô nunca digita a senha da BLL: entre você no Chrome.', 'pc'); }

  async captchaNaTela() { return (await this.pagina.locator(SELETOR_CAPTCHA).count().catch(() => 0)) > 0; }

  async placeBid(valor, opcoes, extra = {}) {
    if (!bllLancePC(this.envPC)) throw new ErroAdaptador('Lance BLL desligado neste PC (BLL_LANCE=0): nada enviado.', 'bll_lance_desligado_pc');
    if (!extra.manual && !bllAutoPC(this.envPC)) throw new ErroAdaptador('Automático BLL desligado neste PC (BLL_AUTO=0): só lance com confirmação.', 'bll_auto_desligado_pc');
    try {
      return await super.placeBid(valor, opcoes, extra);
    } catch (e) {
      if (e.codigo !== 'lance_desconhecido' || !(await this.captchaNaTela().catch(() => false))) throw e;
      // 🧩 Desafio visível: nunca contornar. Espera a pessoa resolver e decide pela RELEITURA.
      this.avisar(MSG_CAPTCHA);
      const ate = Date.now() + this.esperaCaptchaMs;
      while (Date.now() < ate && await this.captchaNaTela().catch(() => false)) await dorme(this.olharCaptchaMs);
      return this.fila.naVez(() => this.resolverPendente());
    }
  }

  /** Releitura depois de um ❓: aceito (com prova) ou não encontrado (novo envio = nova confirmação). */
  async resolverPendente() {
    const ref = { sessao: this.sessaoId, item: String(this.loteAlvo ?? '1').replace(/^0+(?=\d)/, '') };
    const ult = this.comandos.ultimo(ref);
    if (!ult || ult.estado !== 'desconhecido') return { status: ult?.estado || 'sem_comando' };
    const agora = await this.lerSala();
    const prova = provarAceite({ antes: this.fotosAntes.get(ult.chave) || [], depois: agora.lances, unidades: ult.unidades, enviadoEm: ult.enviadoEm, ctx: this.ctxNosso() });
    this.comandos.resolverComLeitura({ ...ref, achou: prova.estado === 'aceito' });
    if (prova.estado === 'aceito') {
      const autor = prova.prova.autorOriginal ?? prova.prova.autor;
      if (eMascarado(autor)) this.apelido = autor;
      this.ultimoLanceConferido = true;
      return { status: 'aceito', conferido: true, unidades: ult.unidades, enviadoEm: ult.enviadoEm };
    }
    throw Object.assign(new ErroAdaptador(`❌ O lance de R$ ${formatarMoedaBll(ult.unidades, this.casas)} NÃO apareceu na sala depois do captcha. Para enviar, confirme de novo.`, 'nao_encontrado'), { recuperavel: true });
  }
}
