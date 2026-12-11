// Etapa G (pós-83/2026): parear o robô do PC SEM copiar/colar a chave. A tela mostra um código
// curto (6 letras/números, sem 0/O/1/I) que vale 2 min e UMA vez; o robô troca o código pela
// chave direto com o servidor (a chave nunca passa pela área de transferência nem pelo chat).
// Flag ROBO_PAREAMENTO=1 (padrão desligada). Só em memória: morre com o processo/sessão.
import { randomInt } from 'node:crypto';

export const pareamentoLigado = (env = process.env) => env.ROBO_PAREAMENTO === '1';
export const VALIDADE_CODIGO_MS = 120_000;
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const formatoCodigo = (c) => /^[A-HJ-NP-Z2-9]{6}$/.test(String(c || '').toUpperCase().replace(/[\s-]/g, ''));

export function criarPareamento({ agora = () => Date.now(), tentativasPorMin = 20 } = {}) {
  const codigos = new Map(); // codigo -> { sessaoId, expiraEm }
  const tentativas = [];
  const limpar = () => { const t = agora(); for (const [k, v] of codigos) if (v.expiraEm <= t) codigos.delete(k); };
  return {
    /** Novo código para a sessão (o anterior da mesma sessão deixa de valer). */
    gerar(sessaoId) {
      limpar();
      for (const [k, v] of codigos) if (v.sessaoId === sessaoId) codigos.delete(k);
      let codigo;
      do { codigo = Array.from({ length: 6 }, () => ALFABETO[randomInt(ALFABETO.length)]).join(''); } while (codigos.has(codigo));
      const expiraEm = agora() + VALIDADE_CODIGO_MS;
      codigos.set(codigo, { sessaoId, expiraEm });
      return { codigo, expiraEm };
    },
    /** Troca o código pela sessão (uma vez). null = inválido/vencido/usado/limite de tentativas. */
    trocar(codigoBruto) {
      const t = agora();
      while (tentativas.length && t - tentativas[0] >= 60_000) tentativas.shift();
      if (tentativas.length >= tentativasPorMin) return { erro: 'limite' };
      tentativas.push(t);
      limpar();
      const codigo = String(codigoBruto || '').toUpperCase().replace(/[\s-]/g, '');
      const v = formatoCodigo(codigo) ? codigos.get(codigo) : null;
      if (!v) return null;
      codigos.delete(codigo);
      return { sessaoId: v.sessaoId };
    },
    revogarSessao(sessaoId) { for (const [k, v] of codigos) if (v.sessaoId === sessaoId) codigos.delete(k); },
    get tamanho() { limpar(); return codigos.size; },
  };
}
