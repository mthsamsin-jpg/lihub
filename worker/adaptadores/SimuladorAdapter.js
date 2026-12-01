// Portal SIMULADO (Fase 2 · Parte 9): implementa o cadastro de proposta do contrato de
// adaptador sem abrir navegador nem acessar portal nenhum. Serve para o modo simulação
// do "Enviar ao portal" e para os testes. Defeitos opcionais imitam problemas reais
// (arredondar o valor, cortar a marca, recusar item, sumir com o modelo) para provar que
// a conferência campo a campo pega a diferença.
import { ErroAdaptador, PortalAdapter } from './base.js';
import { simularPortal } from '../../site/js/dominio/envio-portal.js';

export class SimuladorAdapter extends PortalAdapter {
  /** @param {{ defeitos?: object, log?: object }} deps */
  constructor({ defeitos = {}, log = console } = {}) {
    super({ portal: 'simulador', credencial: null, log });
    this.defeitos = defeitos;
    this.gravado = null;
  }

  async login() { return { ok: true, simulado: true }; }

  async cadastrarProposta({ itens, regras }) {
    this.gravado = simularPortal(itens, this.defeitos, regras);
    return { gravados: this.gravado.length, simulado: true };
  }

  async lerPropostaCadastrada() {
    if (!this.gravado) throw new ErroAdaptador('Nenhuma proposta cadastrada no simulador.', 'proposta');
    return this.gravado;
  }

  // eslint-disable-next-line no-unused-vars
  async placeBid(valor) { throw new ErroAdaptador('O simulador não envia lances.', 'trava'); }
}
