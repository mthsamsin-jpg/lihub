# Chrome Web Store · LicitaHub Robô

Material para publicar a extensão (pasta `extensao/`). Cada seção abaixo corresponde a um campo
do painel de desenvolvedor da Chrome Web Store (https://chrome.google.com/webstore/devconsole).

## Pacote

- Gerar o zip: `npm run extensao:zip` → `site/downloads/licitahub-robo.zip` (é o mesmo arquivo que se envia à loja).
- Versão: `0.1.0` (subir a versão no `manifest.json` a cada envio novo).

## Ficha da loja (Store listing)

**Nome:** LicitaHub Robô

**Resumo (até 132 caracteres):**
> Acompanhe ao vivo a sala de disputa do Compras.gov.br no Robô Turbo 2.0 do LicitaHub. Só lê a tela: sem senha e sem lances.

**Descrição:**
> A extensão LicitaHub Robô liga a sala de disputa do Compras.gov.br ao Robô Turbo 2.0 do LicitaHub (usolicitahub.com.br).
>
> Como funciona:
> 1. Você entra no gov.br / Compras.gov.br normalmente, no seu Chrome.
> 2. No Robô Turbo 2.0, conecta o item do pregão que quer acompanhar.
> 3. A extensão abre a sala de disputa daquele pregão numa aba e, a cada poucos segundos, envia ao LicitaHub o que a tela mostra: fase do item, tempo restante, melhor valor e o valor da sua empresa.
>
> Segurança e privacidade:
> • Não guarda nem lê senhas: o login é sempre feito por você, direto no site do governo.
> • Só lê a tela: não dá lances, não clica em botões e não preenche campos no portal.
> • Funciona apenas em usolicitahub.com.br e na sala do Compras.gov.br. Não lê outros sites nem o seu histórico.
> • A chave de conexão vale só para a sessão do robô e é apagada quando você fecha o Chrome ou desconecta.
>
> Requer uma conta no LicitaHub com o Robô Turbo 2.0. A extensão não é um produto oficial do Governo Federal nem do Compras.gov.br.

**Categoria:** Produtividade (Productivity) → Ferramentas (Tools)

**Idioma:** Português (Brasil)

**Imagens:**
- Ícone 128x128: `extensao/icones/icone-128.png`
- Captura de tela 1280x800: `docs/extensao-loja/captura-1280x800.png`
- Bloco promocional pequeno 440x280: `docs/extensao-loja/promo-440x280.png`
- (Fontes HTML das imagens em `docs/extensao-loja/fontes/`; renderizadas no Chrome.)

**Site oficial:** https://usolicitahub.com.br
**Suporte:** https://usolicitahub.com.br

## Privacidade (Privacy practices)

**Finalidade única (Single purpose):**
> Ler a sala de disputa de um pregão do Compras.gov.br que o usuário conectou no Robô Turbo 2.0 do LicitaHub e enviar essas leituras para a conta dele no LicitaHub.

**Justificativa de cada permissão:**
- `storage`: guardar, só durante a sessão do navegador (`chrome.storage.session`), qual pregão está sendo acompanhado e a chave da sessão do robô.
- `alarms`: a cada minuto, conferir se a aba da sala de disputa continua aberta e reabri-la se o usuário a fechou.
- `scripting`: logo após a instalação, injetar o script da própria extensão (`ponte-site.js`) nas abas de usolicitahub.com.br já abertas, para o site reconhecer a extensão sem o usuário recarregar a página. Não injeta código em nenhum outro site.
- Acesso a `https://usolicitahub.com.br/*`: receber a chave da sessão quando o usuário clica para conectar o item e enviar as leituras da sala para a API do LicitaHub.
- Acesso a `https://cnetmobile.estaleiro.serpro.gov.br/*`: abrir e ler (somente leitura) a sala de disputa do Compras.gov.br.

**Código remoto:** Não. Todo o código está no pacote; a extensão não carrega nem executa scripts de fora.

**Uso de dados (Data usage), marcar:**
- Coleta: **Conteúdo do site** (valores, fase e tempo mostrados na sala de disputa). Nenhum outro tipo (sem dados pessoais identificáveis, sem autenticação, sem histórico, sem localização, sem comunicações).
- Certificar:
  - ☑ Não vendo nem transfiro dados a terceiros fora dos casos de uso aprovados.
  - ☑ Não uso nem transfiro dados para fins não relacionados à finalidade única.
  - ☑ Não uso nem transfiro dados para determinar crédito ou para empréstimos.

**Política de privacidade (URL):** https://usolicitahub.com.br/privacidade-extensao.html

## Instruções para o revisor (Test instructions)

> A extensão só age depois que o usuário conecta um item no Robô Turbo 2.0 do LicitaHub e precisa de uma sala de disputa ativa no Compras.gov.br, que exige o login gov.br de um fornecedor cadastrado. Para revisar:
> 1. Entre em https://usolicitahub.com.br com a conta de teste abaixo.
> 2. Abra Robô Turbo 2.0 → Cofre: a linha do Compras.gov.br mostra "Extensão LicitaHub Robô instalada".
> 3. Sem um pregão em andamento, a extensão não faz nada (o ícone fica sem selo). O popup mostra "Nenhum pregão sendo acompanhado".
> A extensão não envia lances e não lê senhas; o único tráfego é para usolicitahub.com.br/api/robo-local/*.
>
> Conta de teste: (PREENCHER antes de enviar: criar um usuário só para a revisão, com o plano Max liberado)

## Pendências antes de enviar

1. Criar a conta de desenvolvedor no Chrome Web Store (taxa única de US$ 5) com o e-mail da empresa.
2. Criar a conta de teste para o revisor (plano Max) e preencher acima.
3. Testar a extensão numa disputa real do Compras.gov.br (só acompanhando).
4. Depois de aprovada: colocar o link da loja em `LOJA_EXTENSAO` (`site/js/robo-real.js`).
