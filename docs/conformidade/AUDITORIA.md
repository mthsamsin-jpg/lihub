# Auditoria de conformidade legal — LicitaHub (14/12/2026)

Antes = o que havia no código e no banco em 14/12/2026, antes desta etapa. Depois = o que ficou pronto (só no PC, sem deploy até 16/12 12:00).
Textos legais são modelos: **revisar com advogado antes de valer.**

| # | Item | Antes | Onde estava | O que faltava | Depois |
|---|---|---|---|---|---|
| 1 | Política de Privacidade (LGPD arts. 6º, 9º, 18) | parcial | modal em `site/js/legal.js` (3 parágrafos) | URL pública, controlador, DPO, dados por tipo, base legal, retenção, transferência internacional, incidentes, versões | **sim** — `/privacidade` |
| 2 | Termos de Uso | parcial | modal em `legal.js` | URL pública, responsabilidade por propostas/robô, IA, PI, uso proibido, limitação, foro, vigência | **sim** — `/termos` |
| 3 | Política de Cookies | não | — | página com tabela de cookies/armazenamento | **sim** — `/cookies` |
| 4 | Instruções de exclusão de dados (Meta) | parcial | botão "Excluir conta" em Meu Perfil (`DELETE /api/conta`) | página pública com passo a passo, e-mail, o que fica e prazo | **sim** — `/exclusao-de-dados` |
| 5 | Cancelamento e reembolso | parcial | botão "Cancelar assinatura" (`POST /api/assinaturas/cancelar`), FAQ | página pública; direito de arrependimento (7 dias) | **sim** — `/cancelamento` + pedido de arrependimento |
| 6 | Rodapé com razão social, CNPJ, endereço, contato, links | parcial | `index.html`, `app.html` | CNPJ era `00.000.000/0001-00`; sem endereço, cookies, exclusão, cancelamento | **sim** em todas as páginas públicas e no app (razão social/endereço/e-mail = [PREENCHER]) |
| 7 | Banner de cookies com Aceitar/Recusar/Personalizar | não | — | banner, preferência registrada, link no rodapé | **sim** (flag `CONSENTIMENTO_COOKIES`, padrão ligado) |
| 8 | Bloqueio de analytics/pixel antes do consentimento | não se aplica hoje | nenhum analytics/pixel no site | carregador por categoria, para quando houver | **sim** — `data-categoria` + Pixel só com consentimento de marketing (testado) |
| 9 | Checkbox de aceite no cadastro (desmarcado) + marketing separado | sim | `site/js/acesso.js` | links abrem modal (não nova aba) | **sim** — links abrem `/termos` e `/privacidade` em nova aba |
| 10 | Registro do aceite (usuário, data, IP, versões) | parcial | tabela `consentimentos` (sem IP) | IP e user-agent; novo aceite quando a versão muda | **sim** no código — `POST /api/consentimentos` com IP; colunas novas = migração (parada 2) |
| 11 | Preço, renovação, próxima cobrança claros antes de pagar | parcial | `index.html#preco`, `legal.js` | resumo claro na tela de pagamento | **sim** — aviso antes do pagamento |
| 12 | Cancelar em ≤ 2 cliques + comprovante | parcial | Meu Perfil (2 cliques) | comprovante | **sim** (2 cliques; comprovante na tela + registro; e-mail depende do canal de e-mail já existente) |
| 13 | Direito de arrependimento (CDC art. 49) | não | — | pedido em até 7 dias | **sim** — botão "Desistir e pedir reembolso" (registra; o estorno é feito pelo dono no Mercado Pago) |
| 14 | Meus dados (ver, baixar, corrigir, revogar, excluir) | parcial | Meu Perfil: baixar JSON, excluir conta, marketing | CSV, ver consentimentos | **sim** — JSON + CSV, lista de consentimentos, revogar marketing |
| 15 | Segurança (RLS, cofre, logs, cabeçalhos) | parcial | RLS ligado nas 38 tabelas; cofre AES-256-GCM; nosniff + referrer | HSTS, X-Frame-Options, CSP básica | **sim** — cabeçalhos (flag `CABECALHOS_SEGURANCA`); RLS sem migração necessária |
| 16 | Requisitos Meta + Propriedade intelectual | não | — | URLs públicas, meta tag, checklist; LICENSE, licenças, INPI | **sim** — `META.md`, `LICENSE`, `LICENCAS.md`, `INPI.md` |

## RLS (banco de produção, lido em 14/12/2026)
Todas as 38 tabelas do schema `public` têm RLS ligado. 29 têm políticas por membro/usuário. 9 não têm política nenhuma (o site não lê nem grava; só o servidor com a chave secreta): `adm_auditoria`, `mercado_coleta`, `mercado_retro_termos`, `portal_credentials` (cofre), `proposta_numeros`, `site_midias`, `site_textos`, `sync_execucoes`, e o acesso a `consentimentos` é só do próprio usuário (ver/inserir; update/delete revogados). Isso está correto: **nenhuma tabela com dado de cliente aberta**.

## Situação em 14/12/2026 (fim das Etapas 1–10, só local)
Todos os itens da coluna "depois" estão **implementados no código e testados localmente** (684/684 testes; prova do banner no navegador em `prints/`), **exceto**:
- **Produção**: nada publicado (deploy só depois de 16/12 12:00).
- **Migração** `supabase/conformidade/2026-12-14-consentimentos.sql` (IP nos aceites + tabela de aceite de cookies): **não aplicada** (Ponto de parada 2). Até lá o aceite de cookies vale no navegador e os aceites gravam sem IP.
- **IP no cadastro**: o aceite do cadastro é gravado pelo gatilho do banco, que não conhece o IP. O IP passa a ser gravado nos aceites feitos no painel (novo aceite de termos). Limitação conhecida.
- **Exclusão de conta**: o `on delete cascade` apaga também os aceites; para guardar a prova por 5 anos é preciso mudar isso (decisão do dono + advogado).
- **CSP**: vai em modo "só relatar" (`CSP_MODO=aplicar` para bloquear de verdade, depois de conferir em produção).
- **Reembolso do arrependimento**: o sistema cancela e registra; a devolução do dinheiro é feita pelo dono no Mercado Pago.
- Itens **[PREENCHER]**: razão social, endereço, e-mail, DPO, cidade do foro, código da Meta.
