# Requisitos da Meta (app / anúncios / pixel)

| Exigência da Meta | Onde está |
|---|---|
| URL da Política de Privacidade (pública, sem login) | https://usolicitahub.com.br/privacidade |
| URL dos Termos de Serviço | https://usolicitahub.com.br/termos |
| URL de instruções de exclusão de dados | https://usolicitahub.com.br/exclusao-de-dados |
| Página inicial clara (o que é, quem é a empresa) | https://usolicitahub.com.br + rodapé com razão social e CNPJ |
| Pixel só com consentimento | `site/js/consentimento.js`: só carrega com `META_PIXEL_ID` configurado **e** "Marketing" aceito. Envia só `PageView`, nenhum dado pessoal ou sensível. |
| Verificação de domínio | meta tag `facebook-domain-verification` — código **[PREENCHER]** (Business Manager → Segurança da marca → Domínios) |

## Para ligar o pixel (depois de 16/12)
1. Criar o pixel no Gerenciador de Eventos, copiar o **ID numérico**.
2. No Render: `META_PIXEL_ID=<id>`. Sem isso, nada da Meta carrega.
3. Colar o código de verificação na meta tag do `site/index.html` (procure `facebook-domain-verification`).
