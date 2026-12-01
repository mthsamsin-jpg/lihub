# LicitaHub: status da evolução do Robô / Disputas

> Leia junto com [VISAO.md](VISAO.md). Cada parte atualiza este arquivo ao terminar.

| Parte | Situação |
|---|---|
| 1. Leitura, plano e base compartilhada | **Concluída** (01/12/2026) |
| 2. Priorização de mensagens e alerta sonoro | Próxima |
| 3. Ganhos, margem e histórico | — |
| 4. Busca, filtros salvos e destaque | — |
| 5. Revisão final | — |

## Mapeamento do projeto

**Stack**
- Back-end: Node ≥22 (ESM), Hono, Supabase (supabase-js), zod; IA via Gemini/Claude; Playwright opcional em `worker/`.
- Front-end: HTML/CSS/JS **puro** em `site/`, sem framework, sem bundler e sem build. Cada arquivo é uma IIFE que pendura funções em `window.LH`.
- Menu e rotas: `site/js/app.js`. Telas: `LH.vistas.<id> = { titulo, render }` em `site/js/modulos/`.
- Estado: `LH.estado` (`site/js/dados.js`) usa o localStorage com prefixo `licitahub:`.
- Estilos: `site/css/base.css` (tokens), `componentes.css` e `modulos.css`.
- Testes: `node --test` em `testes/*.test.js`. O código do site é testado carregando o arquivo com `vm` (ver `testes/propostas-regras.test.js`).
- **Não existem** lint, typecheck nem build no projeto.

**Onde fica cada coisa**
| Assunto | Arquivos |
|---|---|
| Home | `site/js/modulos/home.js` |
| Robô (layout de 3 colunas, Sala de pregão) | `site/js/modulos/robo.js`, `robo-feed.js` |
| Disputas e chat da sala (em memória) | `site/js/robo-ao-vivo.js`: `falar()` gera `{ autor, texto, tipo, hora, itemId }`; `LH.roboAoVivo.mensagens()` |
| Motor, previsão e modo real | `site/js/robo-motor.js`, `robo-analise.js`, `robo-real.js` (Realtime `auction_live_bids`), `src/robo/`, `worker/` (adaptador só da BLL) |
| Central de Disputas antiga | `site/js/modulos/disputas.js`: **não é carregada** no app.html (saiu do menu) |
| Monitoramento de Chat | `site/js/modulos/monitoramento.js` (mock `LH.dados.sessoesChat` + polling de 20 s) |
| Chat no banco | `public.chat_mensagens` (`supabase/atualizar-chat.sql`): `gatilhos[]`, `relevante`, `lida`. **Nenhum código preenche os gatilhos ainda** |
| Itens e preços do robô | `public.robo_itens`: `max_price` (teto), `min_floor_price` (piso), `supplier_cost`, `nosso_lance`, `melhor_lance`. Na tela: `repo.js → roboParaTela` (`teto`, `piso`, `custo`, `nossoLance`) |
| Pós-disputa | `public.robo_pos_disputa` (etapa, status, prazo). O SQL `atualizar-robo-pos-disputa.sql` ainda está **fora do commit**, por decisão do responsável |
| Busca e filtros | `site/js/modulos/licitacoes.js`, `repo.js`, `supabase/atualizar-busca-camadas.sql` |
| Destaque de termo | `LH.termos.destacar/casa/grupos` em `site/js/componentes.js` (`<mark class="marca-termo">`), que já funciona nos itens |
| Empresa | `site/js/modulos/conta.js`, `LH.repo.empresaPerfil()` → `{ razao, fantasia, cnpj, ... }`. Apelidos de alerta: `monitoramentos.nomes_alerta` |
| Acesso ao backend | `site/js/repo.js` (supabase-js) e `nuvem.js`; API Hono em `src/api/*` |

## Decisões
- Tipos em **JSDoc** (o projeto é JS puro). Mocks em `*.mock.js` (no lugar de `*.mock.ts`), **nunca carregados pelo `app.html`**. Um teste garante isso.
- Domínio novo em `site/js/dominio/`, no padrão IIFE + `window.LH.dominio`, testável com `vm`.
- Validação, já que não há lint, typecheck nem build: `npm test` + `node --check` nos arquivos JS.
- Dinheiro em **centavos inteiros** (`paraCentavos`/`deCentavos`).
- Alertas da Parte 2: o alvo principal é a **sala do Robô**. O Monitoramento de Chat pode usar o mesmo classificador depois.
- Commit e push ao fim de cada parte.

## O que a Parte 1 criou (sem mudança visível)
| Arquivo | Conteúdo |
|---|---|
| `site/js/dominio/tipos.js` | Typedefs `IdentidadeEmpresa`, `EventoDisputa`, `NivelEvento`, `ItemLicitacao`, `ResultadoItem`, `FiltroBusca`, `FiltroSalvo`, `RegistroHistorico` + `LH.dominio.tipos` (constantes) |
| `site/js/dominio/util.js` | `LH.dominio.util`: `normalizarTexto`, `somenteDigitos`, `formatarCnpj`, `paraCentavos`, `deCentavos`, `formatarMoedaBRL(centavos)`, `formatarPercentual(pct)`, `persistenciaLocal(usuario, storage?)` |
| `site/js/dominio/adaptadores.js` | `LH.dominio.adaptadores`: `identidadeDeEmpresa(empresaPerfil, apelidos)`, `eventoDeChat(linha chat_mensagens)`, `eventoDaSala(msg robo-ao-vivo, licitacaoId, dia)`, `itemDoRobo(roboParaTela)` |
| `site/js/dominio/mocks/disputas.mock.js` | `LH.mocks.disputas`: identidade fictícia (CNPJ 11.222.333/0001-81, apelido "fornecedor 06"), 3 licitações "Exemplo", 6 itens (todos os resultados) e 20 eventos com campo `caso` (gabarito) |
| `testes/dominio-base.test.js` | 8 testes da base |

Observação sobre `paraCentavos`: um texto **com vírgula** é lido no formato brasileiro ("1.234,56"). Um texto **sem vírgula** é lido com ponto decimal ("12.3" = 1230 centavos).

## Faltando no backend (fica em mock com `TODO(integração)`)
- Gatilhos e classificação de `chat_mensagens` (a coluna existe, mas ninguém preenche).
- Apelido da empresa por pregão ("fornecedor 06").
- `robo_itens`: resultado do item, preço final e marca.
- Tabela de histórico de ações (`RegistroHistorico`).
- Filtros salvos no servidor.
- Estado "lido" das mensagens da sala do robô, que vivem só em memória.

## Comandos
- Testes: `npm test` (ou só a base: `node --test testes/dominio-base.test.js`).
- Sintaxe: `for f in site/js/dominio/*.js site/js/dominio/mocks/*.js; do node --check "$f"; done`
- Site: `npm run servidor` → http://localhost:8787, ou abrir `site/index.html` (demonstração).

## Saúde
| Verificação | Antes | Depois da Parte 1 |
|---|---|---|
| Testes | 227/227 | 235/235 |
| Lint / typecheck / build | não existem | não existem |
| `node --check` (domínio) | — | ok |

## Próxima parte: Parte 2 (priorização e alertas)
- **Criar** `site/js/dominio/regrasClassificacao.js` (termos de ação e padrões de apelido) e `site/js/dominio/mensagens.js`, com `classificarEvento`, `motivoClassificacao`, estado de leitura e contadores.
- **Criar** `site/js/dominio/alertas.js` (decide quando tocar: antirrepetição e silenciar) e um serviço de som com Web Audio.
- **Interface:** `site/js/modulos/robo.js` e `site/js/robo-ao-vivo.js`; a sala é a coluna "Sala de pregão". Carregar `dominio/*.js` (nunca os mocks) no `site/app.html`, **antes** de `robo-ao-vivo.js`.
- **Usar:** `adaptadores.identidadeDeEmpresa(LH.repo.empresaPerfil(), apelidos)`, `adaptadores.eventoDaSala(...)`, `util.normalizarTexto`, `util.somenteDigitos` e `util.persistenciaLocal`.
- **Gabarito dos testes:** `LH.mocks.disputas.eventos[].caso`.
- **Cuidados:** o apelido "6" não pode casar com 16, 60 ou 600. O CNPJ de outra empresa não é crítico. O som nunca toca ao carregar o histórico. O layout do Robô fica intacto (só acréscimos). Escapar todo HTML com `LH.esc`.
- **Histórico:** a Parte 2 só chama uma interface vazia (`LH.dominio.historico?.registrar`). A Parte 3 implementa.
