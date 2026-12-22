// Gera as páginas legais (site/*.html) e coloca o rodapé legal em todas as páginas públicas.
// Uma fonte só de dados: site/js/dominio/empresa-plataforma.js. Rodar: node scripts/gerar-paginas-legais.js
// Copyright (c) 2026 LicitaHub. Todos os direitos reservados. Software proprietário.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { EMPRESA, VERSOES, dado, rodapeHtml } from '../site/js/dominio/empresa-plataforma.js';

const SITE = fileURLToPath(new URL('../site/', import.meta.url));
const E = EMPRESA;
const dataBr = (iso) => iso.split('-').reverse().join('/');

export const PAGINAS_COM_RODAPE = ['index.html', 'app.html', 'disputas-demo.html', 'privacidade-extensao.html',
  'privacidade.html', 'termos.html', 'cookies.html', 'exclusao-de-dados.html', 'cancelamento.html', 'licencas.html'];

const INICIO = '<!-- rodape-legal:inicio -->';
const FIM = '<!-- rodape-legal:fim -->';
export const blocoRodape = () => `${INICIO}
<link rel="stylesheet" href="/css/legal.css">
${rodapeHtml()}
<script src="/js/consentimento.js" defer></script>
${FIM}`;

const pagina = (arquivo, titulo, descricao, versao, corpo) => [arquivo, `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${titulo} · ${E.marca}</title>
  <meta name="description" content="${descricao}">
  <link rel="icon" href="/img/favicon.svg" type="image/svg+xml">
</head>
<body class="pagina-legal">
<main class="legal">
  <p><a href="/">← Voltar para o início</a></p>
  <h1>${titulo}</h1>
  <p class="legal__data">Versão ${versao} · em vigor desde ${dataBr(versao)}</p>
  <p class="legal__aviso">Texto em revisão jurídica. Itens <mark class="preencher">[PREENCHER]</mark> ainda serão completados pela empresa.</p>
${corpo}
</main>
${blocoRodape()}
</body>
</html>
`];

const controlador = `<p><b>${dado(E.razaoSocial)}</b>, nome de marca <b>${E.marca}</b>, CNPJ ${E.cnpj}, endereço ${dado(E.endereco)}. Contato: ${dado(E.email)} · WhatsApp ${E.telefone}.</p>`;

export const PAGINAS = [
  pagina('privacidade.html', 'Política de Privacidade', 'Como o Uso LicitaHub trata seus dados pessoais, conforme a LGPD (Lei 13.709/2018).', VERSOES.privacidade, `
  <h2>1. Quem cuida dos seus dados (controlador)</h2>
  ${controlador}
  <h2>2. Encarregado (DPO)</h2>
  <p>Nome: ${dado(E.dpoNome)} · E-mail: ${dado(E.dpoEmail)}. Fale com o encarregado para qualquer pedido sobre seus dados.</p>
  <h2>3. Quais dados usamos, para quê e com qual base legal</h2>
  <table>
    <tr><th>Dado</th><th>Para quê</th><th>Base legal (LGPD art. 7º)</th></tr>
    <tr><td>Nome, e-mail, senha (guardada cifrada pelo provedor de login)</td><td>Criar e proteger sua conta</td><td>Execução de contrato (inciso V)</td></tr>
    <tr><td>Dados da empresa licitante (razão social, CNPJ, endereço, responsáveis, documentos)</td><td>Montar propostas, conferir habilitação, acompanhar pregões</td><td>Execução de contrato (V)</td></tr>
    <tr><td>Editais, propostas, lances e resultados</td><td>Funcionamento da plataforma e do robô</td><td>Execução de contrato (V)</td></tr>
    <tr><td>Vigia do Chat (só se estiver ligado na sua conta): mensagens do chat dos pregões que você cadastrou, com autor, texto e horário</td><td>Avisar você quando o pregoeiro citar a sua empresa ou pedir algo com prazo. Só lemos; nunca respondemos no chat. CPF, e-mail e telefone que aparecerem são trocados por um marcador antes de guardar</td><td>Execução de contrato (V)</td></tr>
    <tr><td>Contatos para os avisos do Vigia do Chat (e-mail e número da conversa do Telegram, se você conectar)</td><td>Enviar os avisos</td><td>Execução de contrato (V)</td></tr>
    <tr><td>Dados de pagamento (processados pelo Mercado Pago; não guardamos número de cartão)</td><td>Cobrar a assinatura</td><td>Execução de contrato (V) e obrigação legal (II)</td></tr>
    <tr><td>Registros de acesso (data, hora, IP)</td><td>Segurança e guarda exigida pelo Marco Civil (art. 15)</td><td>Obrigação legal (II)</td></tr>
    <tr><td>Registros de aceite (termos, cookies, envio de proposta)</td><td>Provar o seu consentimento</td><td>Obrigação legal (II) e exercício de direitos (VI)</td></tr>
    <tr><td>E-mail para novidades (só se você marcar)</td><td>Comunicações de marketing</td><td>Consentimento (I) — pode revogar a qualquer momento</td></tr>
    <tr><td>Cookies de análise e marketing (só se você aceitar)</td><td>Medir uso e anúncios</td><td>Consentimento (I)</td></tr>
  </table>
  <h2>4. Com quem compartilhamos (operadores)</h2>
  <ul>
    <li><b>Supabase</b> — banco de dados e login (servidores podem estar fora do Brasil).</li>
    <li><b>Render</b> — hospedagem do site e da API (fora do Brasil).</li>
    <li><b>Mercado Pago</b> — pagamentos.</li>
    <li><b>Google (Gemini)</b> e <b>Anthropic (Claude)</b> — IA para ler editais e sugerir textos. Enviamos o conteúdo do edital e o que for necessário para a resposta; evitamos enviar dados pessoais.</li>
    <li><b>Telegram</b> e <b>Resend</b> (e-mail) — entregam os avisos do Vigia do Chat nos contatos que você conectar. O aviso leva o texto da mensagem do chat e o link do pregão.</li>
    <li><b>Portais de compras públicas</b> (BLL, Compras.gov.br e outros) — quando você manda o robô agir, ele usa o <b>seu</b> navegador, no <b>seu</b> computador, com o <b>seu</b> login.</li>
    <li>Autoridades, quando a lei ou uma ordem judicial exigir.</li>
  </ul>
  <h2>5. Transferência internacional</h2>
  <p>Alguns operadores guardam dados fora do Brasil. Usamos apenas empresas com cláusulas contratuais de proteção de dados, conforme o art. 33 da LGPD.</p>
  <h2>6. Por quanto tempo guardamos</h2>
  <ul>
    <li>Conta e dados da empresa: enquanto a conta existir.</li>
    <li>Registros de acesso: 6 meses (Marco Civil, art. 15).</li>
    <li>Dados fiscais e de cobrança: 5 anos (legislação tributária).</li>
    <li>Registros de aceite (termos, privacidade, cookies: versão, data, IP): 5 anos, mesmo depois de excluir a conta. Na exclusão eles são <b>desvinculados</b> da conta: ficam sem nome, sem e-mail e sem ligação com você, só como prova de que o aceite aconteceu.</li>
    <li>Mensagens, prazos e avisos do Vigia do Chat: até 90 dias depois que o pregão é encerrado na sua lista. Depois são apagados automaticamente. Um pregão esquecido, sem leitura por 180 dias, é encerrado sozinho.</li>
    <li>Registros de ações do robô: 5 anos, para defesa em processos.</li>
    <li>Depois disso, apagamos ou tornamos anônimos.</li>
  </ul>
  <h2>7. Seus direitos (LGPD art. 18)</h2>
  <p>Você pode: confirmar se tratamos seus dados; ver os dados; corrigir; pedir anonimização, bloqueio ou exclusão; levar os dados para outro serviço (portabilidade); saber com quem compartilhamos; revogar o consentimento; e reclamar na ANPD.</p>
  <p><b>Como pedir:</b> no painel, em <b>Conta → Meus dados</b> (ver, baixar, corrigir, excluir), ou pelo e-mail ${dado(E.dpoEmail)}. Respondemos em até 15 dias.</p>
  <h2>8. Segurança</h2>
  <p>Conexão cifrada (HTTPS), acesso separado por empresa no banco (cada cliente só vê os próprios dados), senhas de portais guardadas apenas no seu computador, chaves do robô guardadas cifradas e registro de cada ação do robô.</p>
  <h2>9. Incidentes</h2>
  <p>Se houver vazamento com risco a você, avisamos você e a ANPD em prazo razoável, dizendo o que aconteceu e o que fazer.</p>
  <h2>10. Cookies</h2>
  <p>Veja a <a href="/cookies">Política de Cookies</a>. Você escolhe o que aceita em "Preferências de cookies", no rodapé.</p>
  <h2>11. Crianças</h2>
  <p>A plataforma é para empresas. Não é feita para menores de 18 anos.</p>
  <h2>12. Mudanças</h2>
  <p>Quando esta política mudar, avisamos no painel e pedimos um novo aceite.</p>`),

  pagina('termos.html', 'Termos de Uso', 'Regras de uso da plataforma Uso LicitaHub.', VERSOES.termos, `
  <h2>1. Quem somos</h2>
  ${controlador}
  <h2>2. O que é o serviço</h2>
  <p>O ${E.marca} organiza licitações, usa IA para ajudar a ler editais, monta propostas e oferece um robô que trabalha no <b>seu</b> computador para preencher propostas e acompanhar disputas nos portais de compras públicas.</p>
  <h2>3. Sem garantia de resultado</h2>
  <p>Não garantimos vitória, habilitação nem preço. A decisão de participar, o valor, os documentos e as declarações são <b>sempre</b> de responsabilidade do usuário. Confira o edital original.</p>
  <h2>4. Inteligência artificial</h2>
  <p>As respostas da IA podem ter erros. Use como apoio e sempre confira. Não envie à IA dados pessoais sensíveis.</p>
  <h2>5. Robô e envio de proposta com 1 clique</h2>
  <p>O robô só age com sua ordem. O envio automático de proposta exige aceite de um termo próprio, por empresa, que você pode revogar a qualquer momento. As declarações feitas no portal são suas. Lances seguem os limites (teto e piso) que você define. O robô não resolve captcha nem contorna proteções dos portais.</p>
  <h2>6. Sua conta</h2>
  <p>Você responde pelo sigilo da senha e pelo que for feito na sua conta. Senhas de portais ficam no seu computador; nunca pedimos por chat.</p>
  <h2>7. Uso proibido</h2>
  <ul>
    <li>Fraudar licitações, combinar preços com concorrentes ou usar dados de terceiros sem autorização.</li>
    <li>Tentar invadir, copiar, descompilar ou revender a plataforma.</li>
    <li>Sobrecarregar os portais públicos ou burlar suas regras.</li>
  </ul>
  <h2>8. Planos, cobrança e renovação</h2>
  <p>Planos mensais (ciclo de 30 dias) pagos pelo Mercado Pago, com <b>renovação automática</b> até você cancelar. O preço e a data da próxima cobrança aparecem antes do pagamento. Veja <a href="/cancelamento">Cancelamento e reembolso</a>.</p>
  <h2>9. Direito de arrependimento</h2>
  <p>Na primeira contratação, você pode desistir em até 7 dias e receber todo o valor de volta (Código de Defesa do Consumidor, art. 49).</p>
  <h2>10. Propriedade intelectual</h2>
  <p>O software, a marca, os textos e o visual do ${E.marca} pertencem à empresa. Todos os direitos reservados. Os dados que você coloca continuam sendo seus.</p>
  <h2>11. Limitação de responsabilidade</h2>
  <p>Não respondemos por falhas dos portais públicos, da sua internet ou do seu computador, nem por decisões tomadas com base na plataforma, salvo nos casos em que a lei não permite essa limitação.</p>
  <h2>12. Suspensão e encerramento</h2>
  <p>Podemos suspender contas que violem estes termos. Você pode excluir sua conta a qualquer momento em Conta → Meus dados.</p>
  <h2>13. Mudanças nos termos</h2>
  <p>Avisamos no painel e pedimos novo aceite no próximo login.</p>
  <h2>14. Lei e foro</h2>
  <p>Vale a lei brasileira. Fica eleito o foro da comarca de ${dado('[PREENCHER: cidade/UF da sede]')}, sem prejuízo do foro do domicílio do consumidor.</p>`),

  pagina('cookies.html', 'Política de Cookies', 'Quais cookies e armazenamentos o Uso LicitaHub usa e como escolher.', VERSOES.cookies, `
  <p>Cookies e armazenamento local são pequenos dados guardados no seu navegador. Só os <b>necessários</b> funcionam sem a sua escolha. Os outros ficam desligados até você aceitar.</p>
  <p><a href="#" data-preferencias-cookies>Mudar minhas preferências de cookies</a></p>
  <table>
    <tr><th>Nome</th><th>Tipo</th><th>Para quê</th><th>Duração</th></tr>
    <tr><td>sb-*-auth-token</td><td>Necessário</td><td>Manter você logado</td><td>Até sair</td></tr>
    <tr><td>lh-consentimento</td><td>Necessário</td><td>Lembrar sua escolha de cookies</td><td>12 meses</td></tr>
    <tr><td>lh_adm / lh_adm_on</td><td>Necessário</td><td>Login da área de administração (só equipe)</td><td>Sessão</td></tr>
    <tr><td>licitahub:*</td><td>Funcional</td><td>Guardar preferências da tela e rascunhos</td><td>Até apagar</td></tr>
    <tr><td>lh-robo-tutorial, lh.robo.empresa.*</td><td>Funcional</td><td>Lembrar tutorial visto e empresa escolhida no robô</td><td>Até apagar</td></tr>
    <tr><td>Análise (nenhuma ferramenta hoje)</td><td>Análise</td><td>Medir uso do site</td><td>—</td></tr>
    <tr><td>_fbp (Meta Pixel, se ativado)</td><td>Marketing</td><td>Medir anúncios</td><td>3 meses</td></tr>
  </table>
  <p>Hoje o site <b>não usa</b> ferramenta de análise nem pixel de anúncio. Se passar a usar, eles só carregam depois do seu "Aceitar".</p>`),

  pagina('exclusao-de-dados.html', 'Exclusão de dados', 'Como pedir a exclusão dos seus dados do Uso LicitaHub.', VERSOES.privacidade, `
  <p>Você pode apagar sua conta e seus dados quando quiser.</p>
  <h2>Pelo painel (mais rápido)</h2>
  <ol>
    <li>Entre no painel.</li>
    <li>Vá em <b>Conta → Meus dados</b>.</li>
    <li>Clique em <b>Excluir minha conta</b> e confirme.</li>
  </ol>
  <h2>Por e-mail</h2>
  <p>Escreva para ${dado(E.dpoEmail)} com o assunto "Exclusão de dados", usando o e-mail da conta. Respondemos em até 15 dias.</p>
  <h2>O que fica guardado e por quê</h2>
  <p>Por obrigação legal, guardamos por um tempo: registros de acesso (6 meses), dados fiscais e de cobrança (5 anos) e registros de ações do robô (5 anos). O resto é apagado.</p>
  <p><b>Registros de aceite</b> (termos, privacidade e cookies, com versão, data e IP) ficam guardados por <b>5 anos</b>, mas <b>desvinculados</b> da sua conta: sem nome, sem e-mail e sem ligação com você. Servem só para provar que o aceite aconteceu. Depois de 5 anos, são apagados.</p>
  <h2>Login pelo Facebook/Meta</h2>
  <p>Se você usou um app nosso ligado à Meta, este mesmo pedido apaga os dados recebidos de lá.</p>`),

  pagina('cancelamento.html', 'Cancelamento e reembolso', 'Como cancelar a assinatura e pedir reembolso no Uso LicitaHub.', VERSOES.termos, `
  <h2>Cancelar a assinatura</h2>
  <ol>
    <li>No painel, vá em <b>Conta</b> e clique em <b>Cancelar assinatura</b>.</li>
    <li>Confirme. Pronto: nenhuma nova cobrança. Você recebe a confirmação por e-mail.</li>
  </ol>
  <p>O acesso continua até o fim do período já pago.</p>
  <h2>Arrependimento em 7 dias (CDC, art. 49)</h2>
  <p>Na primeira contratação, se desistir em até 7 dias, devolvemos <b>todo</b> o valor. No painel, em Conta, clique em <b>Desistir e pedir reembolso</b>, ou escreva para ${dado(E.email)}. A devolução é feita pelo mesmo meio de pagamento, pelo Mercado Pago.</p>
  <h2>Renovação</h2>
  <p>Os planos renovam sozinhos a cada 30 dias até o cancelamento. O preço e a data da próxima cobrança aparecem antes de pagar e na tela Conta.</p>
  <h2>Dúvidas</h2>
  <p>${dado(E.email)} · WhatsApp ${E.telefone}</p>`),

  pagina('licencas.html', 'Licenças e créditos', 'Software, fontes, mapas e marcas de terceiros usados no Uso LicitaHub e suas licenças.', '2026-12-18', `
  <h2>Nosso conteúdo</h2>
  <p>Textos, telas, código, logotipo, ícones e vídeos do ${E.marca} são próprios. © 2026 ${dado(E.razaoSocial)}, CNPJ ${E.cnpj}. Todos os direitos reservados.</p>
  <h2>Fontes</h2>
  <p>O site usa as fontes do próprio aparelho (Segoe UI, Roboto, San Francisco e similares). Nenhuma fonte é baixada de terceiros.</p>
  <h2>Mapa (área logada)</h2>
  <ul>
    <li><b>Leaflet</b> 1.9.4 · licença BSD-2-Clause · © Vladimir Agafonkin e colaboradores.</li>
    <li><b>Leaflet.markercluster</b> 1.5.3 · licença MIT · © Dave Leaver e colaboradores.</li>
    <li>Mapas © colaboradores do <a href="https://www.openstreetmap.org/copyright" rel="noopener">OpenStreetMap</a> (dados sob licença ODbL). Carregados só quando você abre o mapa.</li>
  </ul>
  <h2>Bibliotecas do servidor e do robô</h2>
  <p>Todas com licenças permissivas (sem copyleft): Hono e @hono/node-server (MIT), Supabase JS (MIT), Zod (MIT), SDK da Anthropic (Apache-2.0), SDK do Google GenAI (Apache-2.0) e Playwright (Apache-2.0, dentro do LicitaHub Robô). Os avisos de copyright dessas licenças são mantidos.</p>
  <h2>Marcas de terceiros</h2>
  <p>BLL Compras, PNCP (Portal Nacional de Contratações Públicas), Compras.gov.br, Licitações-e, Portal de Compras Públicas, BNC, BBMNET e os demais portais citados são marcas dos seus titulares, mencionadas só para indicar com quais sistemas o ${E.marca} trabalha. O ${E.marca} <b>não é afiliado, parceiro nem canal oficial</b> de nenhum deles. Não usamos logotipos desses portais.</p>
  <h2>Editais e dados públicos</h2>
  <p>Editais, avisos e resultados vêm de fontes públicas (principalmente o PNCP e os portais dos órgãos). Sempre que mostramos um trecho, indicamos o órgão e o portal de origem. Confira sempre o edital original.</p>`),
];

/** Põe (ou troca) o bloco do rodapé legal antes de </body>. */
export function comRodape(html) {
  const bloco = blocoRodape();
  const i = html.indexOf(INICIO);
  if (i >= 0) return html.slice(0, i) + bloco + html.slice(html.indexOf(FIM) + FIM.length);
  return html.replace(/<\/body>/i, `${bloco}\n</body>`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const [arquivo, html] of PAGINAS) await writeFile(SITE + arquivo, html);
  for (const arquivo of PAGINAS_COM_RODAPE) {
    const html = await readFile(SITE + arquivo, 'utf8');
    await writeFile(SITE + arquivo, comRodape(html).replace(/CNPJ (<span id="cnpj">)?00\.000\.000\/0001-00/g, `CNPJ $1${E.cnpj}`));
  }
  console.log(`ok: ${PAGINAS.length} páginas, rodapé em ${PAGINAS_COM_RODAPE.length}`);
}
