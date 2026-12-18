// Dados da EMPRESA DONA DA PLATAFORMA (não de clientes). Um lugar só: rodapé, páginas legais e app.
// [PREENCHER: ...] = dado que só o dono sabe. Aparece destacado até ser preenchido.
// Copyright (c) 2026 LicitaHub. Todos os direitos reservados. Software proprietário.
export const EMPRESA = {
  marca: 'Uso LicitaHub',
  razaoSocial: '[PREENCHER: razão social]',
  cnpj: '56.582.179/0001-97',
  endereco: '[PREENCHER: endereço completo com CEP]',
  email: '[PREENCHER: e-mail de contato]',
  telefone: '(48) 99145-4256', // WhatsApp do suporte já usado no site (site/js/legal.js)
  dpoNome: '[PREENCHER: nome do encarregado (DPO)]',
  dpoEmail: '[PREENCHER: e-mail do encarregado, ex.: privacidade@usolicitahub.com.br]',
  site: 'https://usolicitahub.com.br',
  metaVerificacao: '[PREENCHER: código de verificação de domínio da Meta]',
};

// Versões dos textos. Mudou a versão = o cliente aceita de novo no próximo login.
export const VERSOES = { termos: '2026-12-14', privacidade: '2026-12-14', cookies: '2026-12-14' };

export const LINKS_LEGAIS = [
  ['/privacidade', 'Privacidade'],
  ['/termos', 'Termos de uso'],
  ['/cookies', 'Cookies'],
  ['/exclusao-de-dados', 'Exclusão de dados'],
  ['/cancelamento', 'Cancelamento e reembolso'],
  ['/licencas', 'Licenças e créditos'],
];

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** Texto da empresa; [PREENCHER] sai destacado. */
export const dado = (t) => (/^\[PREENCHER/.test(t) ? `<mark class="preencher">${esc(t)}</mark>` : esc(t));

/** Rodapé legal único (HTML estático: funciona sem JavaScript, como os robôs da Meta leem). */
export function rodapeHtml({ ano = 2026 } = {}) {
  const e = EMPRESA;
  return `<footer class="rodape-legal" data-rodape-legal>
  <p class="rodape-legal__empresa"><b>${dado(e.razaoSocial)}</b> · CNPJ ${esc(e.cnpj)} · ${dado(e.endereco)}</p>
  <p class="rodape-legal__contato">Contato: ${dado(e.email)} · WhatsApp ${esc(e.telefone)}</p>
  <nav class="rodape-legal__links" aria-label="Informações legais">
    ${LINKS_LEGAIS.map(([href, nome]) => `<a href="${href}">${nome}</a>`).join('\n    ')}
    <a href="#" data-preferencias-cookies>Preferências de cookies</a>
  </nav>
  <p class="rodape-legal__copy">© ${ano} ${dado(e.razaoSocial)} (${esc(e.marca)}), CNPJ ${esc(e.cnpj)}. Todos os direitos reservados.</p>
  <p class="rodape-legal__marcas">BLL Compras, PNCP, Compras.gov.br e as demais marcas e portais citados pertencem aos seus titulares. O ${esc(e.marca)} é independente: <strong>não é afiliado, parceiro nem canal oficial</strong> desses portais ou do governo. Trechos de editais exibidos indicam a fonte (órgão e portal de origem).</p>
  <p class="rodape-legal__copy">O ${esc(e.marca)} usa IA para ajudar na leitura de editais, mas <strong>não garante vitória em licitações</strong>: a responsabilidade final pela proposta é do usuário.</p>
</footer>`;
}
