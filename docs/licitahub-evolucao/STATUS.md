# LicitaHub: status da evolução do Robô / Disputas

> Leia junto com [VISAO.md](VISAO.md). Cada parte atualiza este arquivo ao terminar.

| Parte | Situação |
|---|---|
| 1. Leitura, plano e base compartilhada | **Concluída** (01/12/2026) |
| 2. Priorização de mensagens e alerta sonoro | **Concluída** (01/12/2026) |
| 3. Ganhos, margem e histórico | **Concluída** (01/12/2026) |
| 4. Busca, filtros salvos e destaque | **Concluída** (01/12/2026) |
| 5. Revisão final | **Concluída** (01/12/2026) · resumo em [FASE1.md](FASE1.md) |
| 6. Proposta realinhada (Fase 2) | **Concluída** (01/12/2026) |
| 7. Biblioteca de catálogos | **Concluída** (01/12/2026) |
| 8. Cadastro de proposta + Excel | **Concluída** (01/12/2026) |
| 9. Envio ao portal | **Concluída em simulação** (01/12/2026); real bloqueado até mapear |
| 10. Robô de lance | **Concluída** (01/12/2026) · Fase 2 encerrada · diagnóstico de lances em [diagnostico-lances/RELATORIO.md](diagnostico-lances/RELATORIO.md) (11/12/2026) |

## Robô à prova de falhas (plano aprovado em 11/12/2026)
Diagnóstico: [diagnostico-lances/RELATORIO.md](diagnostico-lances/RELATORIO.md).

| Etapa | Situação |
|---|---|
| 0.5 Pacote mínimo seguro | **Concluída** (11/12/2026) · 423 testes (eram 411) |
| 1. Telemetria e linha do tempo | **Concluída** (11/12/2026) · 436 testes |
| 2–10 | pendentes |

**Etapa 0.5. O que mudou:**
- **SOMBRA de verdade.** O modo "monitorar" virou SOMBRA e continua o padrão na tela. O motor decide e grava "SOMBRA: o robô daria lance de R$ X" (evento `decisao`), mas `SalaReal` recusa todo envio (código `sombra`). O item não vira `running`.
- **DESCONHECIDO.** `conferirLeitura` (`ComprasnetAdapter.js`) marca a leitura como incompleta em fase de lances sem o melhor valor, ou quando o item não é achado. O diferenciador emite `desconhecido`/`leitura_ok`, e a sessão pausa o motor, alerta com o texto cru e só retoma com leitura completa. Robô do PC antigo (sem a conferência) em fase de lances = incompleta.
- **Resultado desconhecido.** Lance sem resposta trava novos lances (`reconciliando`) até chegar uma leitura nova, depois de 2 s de folga. A ponte informa se o lance CONSTA ou NÃO na sala. O motor passa a usar o nosso valor lido da sala.
- **Pré-voo.** `site/js/dominio/prevoo.js` mostra o painel ARMADO / NÃO ARMADO na janela "Conectar" (proposta enviada, piso conferido, ponte e conta). Lances automáticos ficam bloqueados se NÃO ARMADO. Pessoa física = NÃO ARMADO (o CPF logado ainda não é conferido na tela: lacuna).
- **PARAR TUDO.** Já existia (botão e Ctrl+Shift+P). Agora a pausa também cancela os comandos de lance que o PC ainda não buscou.
- **Capturas.** `worker/captura-sala.js`: em SOMBRA, o robô do PC salva em `%LOCALAPPDATA%\LicitaHub\capturas` o HTML sanitizado dos itens e a imagem do item alvo (1ª leitura, mudança de fase, leitura incompleta, a cada 60 s; máx. 400 arquivos). `capturas/` está no .gitignore.
- **Robô do PC 1.4.0** (mínima continua 1.3.0). Para valer, é preciso gerar o exe novo e subir o zip.

**Ajustes de 11/12 (depois da revisão):**
- **Imagem da captura desligada por padrão.** Só o HTML sanitizado é salvo. A opção "Captura completa (inclui imagem): só neste pregão" fica na janela Conectar, exige confirmação e funciona só em SOMBRA. As capturas nunca saem do PC.
- **Robô do PC < 1.4.0:** a tela recebe o aviso "DESATUALIZADO: só SOMBRA", e sessão de lances com esse robô é recusada (426).
- **Ensaio offline:** `LicitaHub-Robo.exe ensaio` (`worker/ensaio-sombra.js`) roda a sala simulada pelo caminho real em SOMBRA, sem rede e sem portal. O exe 1.4.0 foi aprovado: 0 comandos de lance, 3 decisões registradas e DESCONHECIDO na leitura incompleta.
- **Correção achada no ensaio:** o motor decide só depois de processar a leitura inteira (`coalescer`). A volta de DESCONHECIDO retoma pela fila e nunca decide antes dos lances da mesma leitura; antes disso, o caso "item não achado" podia virar lance no teto. Uma pausa do operador (PARAR TUDO) não é desfeita pela volta da leitura.

**Robô do PC no Storage (bucket `downloads`):**
- `LicitaHub-Robo-1.4.0.zip`: atual. O link do site e do protocolo apontam para ele.
- `LicitaHub-Robo-Windows.zip`: versão 1.3.x, **mantida para rollback** e não sobrescrita.
- **Voltar para a 1.3.x:** trocar o link em `worker/robo-local-protocolo.js` (LINK_DOWNLOAD), `site/js/robo-real.js` e `site/js/modulos/propostas.js` de `LicitaHub-Robo-1.4.0.zip` para `LicitaHub-Robo-Windows.zip`. Com o robô 1.3.x, só SOMBRA.
- Uploads novos são sempre versionados e sem `x-upsert`.

**Rollback do código:** `git revert` dos commits da Etapa 0.5. Não houve migração de banco.

**Etapa 1. Telemetria (`robo_eventos`) e linha do tempo:**
- **Banco:** migração `supabase/atualizar-robo-telemetria.sql` aplicada em 11/12/2026, às 02:40, com nenhuma sessão ativa e nenhum pregão nas 2 h seguintes. Rollback em `atualizar-robo-telemetria-rollback.sql`. O plano gratuito do Supabase não tem branch de teste.
- **Conferido no banco:**
  - RLS ativa;
  - `anon` sem nenhuma permissão (REST devolve 401 para leitura e escrita);
  - `authenticated` só com SELECT, pela política `eh_membro(organizacao_id)`, a mesma de 26 políticas, inclusive `auction_live_bids`, `robo_itens` e `robo_sessoes`;
  - escrita só pelo servidor.
- **Retenção:** pg_cron, job `robo_eventos_retencao_90d`, todo dia às 07:00 UTC (04:00 de Brasília). Apaga só `robo_eventos` com mais de 90 dias.
- **Gravação:**
  - `worker/telemetria.js` grava em lote de 1 s, em segundo plano, e nunca derruba o robô;
  - kill switch: `ROBO_TELEMETRIA=0`;
  - pontos registrados em `worker/sessao.js`: conectar, leitura, segurar, SOMBRA, enviado, recusado, bloqueado, regra (intervalo mínimo), DESCONHECIDO, retomar, pausa do operador, piso, reconexão, fase e encerrar;
  - estados: OBSERVANDO, DESCONHECIDO, PAUSADO_SEGURANCA, NO_PISO, ENCERRADO.
- **Dados pessoais:**
  - `worker/sanitizar.js` é a mesma sanitização das capturas: CPF, CNPJ, e-mail, telefone, números longos, tokens (Bearer, JWT, segredos longos), senha= e nome depois de rótulos como "Nome:", "Usuário:", "Razão social:" e "Pregoeiro:";
  - ela é aplicada a todo texto antes de gravar (`texto_bruto_lido`, `resposta_portal_bruta`, `motivo`, `regra_aplicada`);
  - teste: `testes/telemetria.test.js`;
  - conferido no banco real com uma linha de teste (CPF e nome chegaram mascarados).
- **Tela:**
  - botão de relógio no Robô abre a "Linha do tempo da disputa", feita em `site/js/modulos/robo-linha-tempo.js` e `site/js/dominio/linha-tempo.js`;
  - filtro por sessão (pregão · item) e por texto;
  - métricas: taxa de leitura válida, latência mediana, recusas por categoria e tempo em DESCONHECIDO.
- **Linha de teste que ficou no banco:** id 1, pregão "TESTE-TELEMETRIA", `flags.teste=true`. Não está ligada a sessão nenhuma e sai pela retenção.
- **Rollback:** `ROBO_TELEMETRIA=0` (para de gravar na hora) ou `git revert`, mais o SQL de rollback.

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
| Testes | 227/227 | 235/235 (Parte 1) · 253/253 (Parte 2) · 265/265 (Parte 3) · 266/266 (tabela robo_acoes) · 272/272 (Parte 4) · 273/273 (Parte 5) · 282/282 (Parte 6) · 288/288 (Parte 7) · 295/295 (Parte 8) · 306/306 (Parte 9) · 312/312 (Parte 10) |
| Lint / typecheck / build | não existem | não existem |
| `node --check` (domínio) | — | ok |

## Parte 2: concluída

**Arquivos**
| Arquivo | O que faz |
|---|---|
| `site/js/dominio/regrasClassificacao.js` | Configuração: prefixos de apelido, termos de ação e padrões de prazo (já normalizados) |
| `site/js/dominio/mensagens.js` | `classificarEvento`, `motivoClassificacao`, `contadores`, `nivelMaisAlto`, `ordenarPorPrioridade`, `destacarHtml`, `criarLeitura` (`marcarComoLido`, `marcarTodosComoLidos`, `aplicar`) |
| `site/js/dominio/alertas.js` | `criarAlertas`: decide o som (só crítico novo, anti-spam de 10 s, histórico inicial não toca, silenciar persistido) |
| `site/js/dominio/historico.js` | Interface vazia `LH.dominio.historico.registrar(...)`. **A Parte 3 implementa** |
| `site/js/som-alerta.js` | `LH.somAlerta`: bipe com Web Audio, liberado só após a 1ª interação |
| `site/js/robo-triagem.js` | `LH.roboTriagem`: liga o domínio ao chat da sala (`robo-ao-vivo.js`). Fica ativo fora da tela do robô |
| `site/js/modulos/robo.js` | Botão de som no cabeçalho, filtro Todas / Me chamaram / Não lidas, contadores no card, ordenação por prioridade, selos e `<mark>` nas mensagens, ler uma/todas, "Só o que me envolve", apelido por disputa, notificação opcional do navegador, `aria-live` |
| `site/js/icones.js` | Ícones `som` e `somMudo` |
| `site/css/modulos.css` | Bloco "Triagem do chat (Parte 2)" no fim do arquivo |
| `site/app.html` | Carrega `dominio/*.js` (sem mocks), `som-alerta.js` e `robo-triagem.js` antes de `robo-feed.js` |
| `testes/dominio-mensagens.test.js`, `testes/dominio-alertas.test.js` | 18 testes |

**Decisões**
- Crítico = menção direta (CNPJ só por dígitos, razão social ou nome fantasia por palavra inteira, ou apelido pelo número inteiro). O termo de ação ou prazo aparece em `motivo.acoes`/`motivo.prazo`, mas **sozinho não deixa a mensagem crítica**.
- A "disputa" da sala é o **item do robô** (`m.itemId`). As mensagens do próprio robô (lances nossos, decisões, previsões) não recebem selo nem entram nos contadores.
- A ordem das disputas passou a ser: nível (crítico > geral > lido), depois liderança, depois a ordem de cadastro.
- Os lances de outros fornecedores contam como "aviso" (geral), como pede a especificação.

**Ficou com mock ou `TODO(integração)`**
- O lido vai para a `persistenciaLocal` (`licitahub:<usuário>:lidas:<itemId>`), não para `chat_mensagens.lida`.
- O apelido por disputa é informado pelo usuário (`licitahub:<usuário>:apelidos:<itemId>`), porque o portal ainda não informa.
- A sala só guarda a hora: o id do evento é um hash estável de item, hora, autor e texto.
- O Monitoramento de Chat (`monitoramento.js`) ainda não usa o classificador.

**Como reaproveitar**
```js
const t = LH.roboTriagem.triar(msgDaSala);  // { evento, nivel, motivo } | null
LH.roboTriagem.contadores(itemId);          // { criticos, gerais, naoLidos }
LH.roboTriagem.marcarLido(msg); LH.roboTriagem.marcarTodos(itemId | null);
LH.roboTriagem.som.alternar();              // silenciar/ligar
LH.dominio.mensagens.classificarEvento(eventoDisputa, identidadeEmpresa);  // puro
```

## Parte 3: concluída

**Arquivos**
| Arquivo | O que faz |
|---|---|
| `site/js/dominio/apuracao.js` | `resultadoDoItem`, `margemItem`, `riscoPreco`, `resumoGanhos`, `valorTotal`, `exportarCsv`, `montarCsv`, `fechamentoPorItem`. Tudo em centavos |
| `site/js/dominio/historico.js` | Versão completa: `criarHistorico(persistencia)` (registrar, listar, limpar, limite de 1.000), `exportarCsv`, `ACOES` (rótulos) e a instância do navegador `LH.dominio.historico.registrar/listar`, por usuário |
| `site/js/modulos/robo-resultados.js` | `LH.roboResultados.abrir()`: janela com KPIs, filtro Todos / Ganhos / Perdidos / Em risco, tabela, aba "Histórico de ações" e exportação CSV |
| `site/js/repo.js` | `roboFechamentos()`, só leitura, de `robo_historico` (`origem = 'disputa'`). No modo demonstração devolve `[]` |
| `site/js/robo-ao-vivo.js` | Registra no histórico robô iniciado, pausado, parado e disputa encerrada. Guarda o fechamento da sala simulada (`fechamentosSimulados()`) |
| `site/js/modulos/robo.js` | Botão "Resultados" no cabeçalho, selo "Preço em risco" no card, margem do card calculada em centavos, `limites_alterados` no histórico. **Correção da Parte 2:** o 1º clique real no botão de som era perdido (o ícone era trocado no meio do clique) |
| `site/css/modulos.css` | Bloco "Resultados (Parte 3)" e `.modal--largo` |
| `site/app.html` | Carrega `dominio/apuracao.js` (antes de `historico.js`) e `modulos/robo-resultados.js` |
| `testes/dominio-apuracao.test.js`, `testes/dominio-historico.test.js` | 12 testes |

**Decisões**
- O resultado vem do **fechamento** (`robo_historico.vencemos` + `preco_fechamento`, gravado pelo worker). Sem fechamento, o item fica "em disputa" (se tem lance) ou "sem lance".
- Item perdido: o preço exibido é o do vencedor. Margem e valor total não se aplicam.
- Margem = (preço − custo) / preço, a mesma fórmula do card. Sem custo aparece "—", e o item fica fora da margem média, que é ponderada pelo valor.
- Risco: abaixo do custo, abaixo do mínimo ou margem menor que 5% (`MARGEM_MINIMA_PADRAO`). Vale para itens que não foram perdidos.
- CSV: `;`, vírgula decimal, BOM e CRLF. Células que começam com `=`, `+`, `-` ou `@` recebem `'` na frente (proteção contra injeção de fórmula).
- Fechamento de item apagado entra como "(item apagado)", sem custo.

**Ficou com mock ou `TODO(integração)`**
- Marca do item (não existe em `robo_itens`): aparece "—".
- ~~Histórico só no navegador~~ → tabela `public.robo_acoes` criada em `supabase/atualizar-robo-acoes.sql` (também no `schema.sql` e no `limpar-projeto-agendamentos.sql`). É append-only, com RLS por organização e `user_id = auth.uid()`. No modo real, o site grava nela (`repo.registrarAcaoRobo`) e a aba Histórico lê dela (`repo.roboAcoes`). Sem a tabela, cai no histórico local. **Pendente:** rodar o SQL no projeto Supabase `licitahub` (a aplicação automática foi recusada na permissão).
- O fechamento da sala simulada fica só no navegador (`licitahub:<usuário>:robo:fechamentos-simulados`).

## Parte 4: concluída

**Arquivos**
| Arquivo | O que faz |
|---|---|
| `site/js/dominio/filtros.js` | `filtroDoFormulario` (canônico, centavos, valor 0 = sem filtro), `formularioDoFiltro`, `mesmoFiltro`/`assinatura`, `filtrosAtivos` (chips), `removerFiltro`, `ondeCasou`, `criarFiltrosSalvos` (salvar, renomear, excluir, obter; até 20 e nome único) |
| `site/js/modulos/licitacoes.js` | Faixa "Filtrando por:" com chips removíveis, "Meus filtros" (aplicar, salvar, renomear, excluir) no rodapé do formulário e `soNosItens` passado ao card |
| `site/js/componentes.js` | `cartaoLicitacao(l, favs, pos)`: opcional `pos.soNosItens` mostra "'termo' aparece só nos itens do edital" e o botão **Ver o item**. `LH.itensLicitacao(id, { soTermo })` abre a janela de itens já filtrada |
| `site/app.html` | Scripts do domínio movidos para **antes** dos módulos (`home.js`), mais `dominio/filtros.js` |
| `site/css/modulos.css` | Bloco "Busca (Parte 4)" |
| `testes/dominio-filtros.test.js` | 6 testes |

**Decisões**
- O destaque do termo reaproveita `LH.termos` (sem duplicar). "Só nos itens" = o termo não está no objeto nem no órgão, e a busca do banco classificou o edital nas camadas 1 a 3 (o banco já procura nos itens). O trecho exato aparece ao clicar em "Ver o item".
- A Home não muda: `soNosItens` só é passado pela tela de busca.

**Ficou com `TODO(integração)`**
- Filtros salvos só neste navegador (`licitahub:<usuário>:filtros-salvos`). Falta a tabela `filtros_salvos`.
- Para mostrar o trecho do item direto no card, a função `buscar_licitacoes` teria que devolver o trecho encontrado.
- **A tabela `robo_acoes` ainda não foi aplicada no Supabase** (a permissão foi recusada duas vezes). Rodar `supabase/atualizar-robo-acoes.sql` no SQL Editor.

## Parte 5: concluída
- **Correções:** id estável das mensagens no modo real (`robo-real.js` passa `origemId`/`historico`; `adaptadores.eventoDaSala` usa `live-<id>`); reenvio na reconexão sem som; lances fora dos contadores (`robo-triagem.js`); Enter salva o filtro; CSS do `.segmentado` restrito a `label > span`; abas acessíveis em Resultados; foco visível; aviso de som bloqueado no `aria-live`.
- **Teste novo:** `dominio-base.test.js` (id estável no modo real).
- **Documentação:** [FASE1.md](FASE1.md) (entrega, segurança, pendências e roteiro de teste).

## Parte 6: concluída (Fase 2)

**Ordem da Fase 2:** mantida a original (6, 7, 8, 9, 10). O Gerador de proposta já existia (marca, unitário, planilha, impressão/Word), então a Parte 8 vira um complemento dele.

**Arquivos**
| Arquivo | O que faz |
|---|---|
| `site/js/dominio/realinhada.js` | `realinharPorItem`, `realinharPorLote` (**proporcional, para baixo, total ≤ lance final**, BigInt, informa a sobra), `conferirRealinhada` (abaixo do custo ou mínimo, item fora da proposta, sobra), `extrairPrazo` ("em 2 horas", "prazo de 30 minutos", "até 16:00"; dias não), `contagemRegressiva` (ok, atenção < 2 h, crítico < 30 min, vencido), `criarPrazos` (sugerido x confirmado) |
| `site/js/propostas-regras.js` | Declaração nova `exequibilidade` (art. 59 da Lei 14.133/2021, com aviso "confira o modelo do edital"), desmarcada por padrão |
| `site/js/modulos/propostas.js` | `LH.propostaPendente.realinhada`: abre o Gerador com os itens realinhados (unitário e marca), a exequibilidade marcada, a observação e a caixa de avisos (`#realinhada-avisos`) |
| `site/js/modulos/robo-resultados.js` | Seção "Proposta realinhada e prazo de envio": grupos de ganhos por licitação, botão **Gerar proposta realinhada**, prazo (sugestão do chat, campo data/hora, contagem ao vivo) |
| `site/js/robo-triagem.js` | Chamada com prazo no chat → sugere o prazo. A cada 20 s, prazo crítico ou vencido → alerta (anti-spam, silenciar e notificação opcional). `LH.roboTriagem.prazos` |
| `site/js/modulos/robo.js` | Selo "Envio: faltam …" no card, atualizado a cada segundo |
| `site/app.html`, `site/css/modulos.css` | Carrega `dominio/realinhada.js`; estilos da Parte 6 |
| `testes/dominio-realinhada.test.js` | 9 testes |

**Decisões**
- **Lote:** detectado por `robo_itens.lote_ref`. Lance final do lote = preço final × quantidade do item do robô. Todos os itens da proposta salva daquela licitação são reduzidos na mesma proporção. Sem proposta salva, usa o item do robô e avisa.
- **Proposta base:** a mais recente da licitação que não esteja "Recusada". Os itens são casados pelo número.
- **Prazo:** só toca para prazo **confirmado** pelo usuário. A sugestão do chat aparece como "Usar este prazo".

**Ficou com `TODO(integração)`**
- Prazo de envio só no navegador (`licitahub:<usuário>:prazos-envio`). O lugar no banco é `robo_pos_disputa`, que ainda não existe no Supabase (o SQL está fora do Git, por decisão do responsável).
- Disputa por lote com itens de mais de um lote na mesma licitação: hoje todos os itens da proposta entram no lote.

## Parte 7: concluída

**Decisões do responsável:** arquivos na **pasta `catalogos/`** do armazenamento `documentos`. Sem dependência nova (a pdf-lib não foi aprovada): o dossiê é uma página para imprimir ou salvar em PDF, e os catálogos em PDF vão como arquivos à parte.

**Arquivos**
| Arquivo | O que faz |
|---|---|
| `site/js/dominio/catalogos.js` | `nomeCatalogo`/`lerNomeCatalogo` ("Marca · Produto"), `notaCatalogo`, `sugerirCatalogo` (marca igual = 50 + palavras do produto na descrição até 50; nota mínima 25; nada parecido = sem sugestão), `montarDossie` (sugestão, escolha manual, "nenhum", catálogos sem repetir), `ehImagem` |
| `site/js/repo.js` | `catalogos()` e `salvarCatalogo(nome, arquivo)`: tabela `documentos` com tipo "Catálogo", arquivo em `documentos/<org>/catalogos/` (as políticas do Storage já cobrem; sem migração). `abrirArquivo(doc, segundos)`: link de 1 min a 1 h. Demonstração: só a ficha, sem arquivo |
| `site/js/modulos/catalogos.js` | `LH.catalogosUI.secao` (Gestor de documentos: enviar, buscar, abrir, excluir), `dossie` (catálogo por item, trocar, enviar novo e gerar a página do dossiê), `enviarCatalogo` |
| `site/js/modulos/agenda.js` | Catálogos fora da tabela e dos contadores de habilitação; seção própria no Gestor de documentos |
| `site/js/modulos/propostas.js` | Botão **Catálogos dos itens** no Gerador de proposta (vale também para a realinhada) |
| `site/app.html` | Carrega `dominio/catalogos.js` e `modulos/catalogos.js` |
| `testes/dominio-catalogos.test.js` | 6 testes |

**Limitações**
- Não junta os PDFs num arquivo só (isso exigiria a pdf-lib). As imagens (PNG/JPG) vão dentro da página do dossiê. Os PDFs têm link no índice, válido por 1 hora.
- O nome "Marca · Produto" fica no campo `nome` de `documentos`. Uma coluna própria seria mais limpa (`TODO(integração)`, se um dia houver migração).
- Os catálogos são por empresa (como os documentos), não por organização.

## Parte 8: concluída

**Decisão:** sem a SheetJS (não aprovada). A importação continua por colar do Excel ou CSV, e a exportação sai em CSV, que o Excel abre.

**Arquivos**
| Arquivo | O que faz |
|---|---|
| `site/js/dominio/proposta.js` | `itemComCalculos` (margem e riscos em centavos), `resumoLinha`, `planoEnvioRobo` (criar / atualizar / erros; casa por licitação + nº do item, ou pela descrição sem licitação; partida = unitário, piso = mínimo, sem mínimo = modo seguro; não mexe em robô `running`/`paused`), `exportarPropostaCsv` |
| `site/js/propostas-regras.js` | `lerPlanilha` reconhece as colunas **Custo** e **Mínimo/Piso** (antes de "unitário", para "preço mínimo" não virar o valor unitário). Sem essas colunas, os itens não ganham campos novos |
| `site/js/modulos/propostas.js` | Coluna "Custo / mínimo" (só para a empresa; **não sai no PDF/Word**), margem e alerta por linha, botões **Exportar planilha** (`exportar-planilha`) e **Enviar para o Robô** (janela com o plano antes de gravar; registra `limites_alterados` no histórico ao atualizar) |
| `site/app.html`, `site/css/modulos.css` | Carrega `dominio/proposta.js`; estilos da coluna interna |
| `testes/dominio-proposta.test.js` (6) e `testes/propostas-regras.test.js` (+1) | Testes |

**Dados:** custo e mínimo ficam dentro de `propostas.itens` (jsonb), **sem migração**. Propostas antigas abrem iguais.

## Parte 9: concluída em simulação

**Situação real:** o cadastro de proposta da BLL **nunca foi mapeado** (só o login está conferido) e não há conta para mapear. A Parte 9 entrega o fluxo inteiro em simulação e deixa o envio real **bloqueado no servidor**, com o roteiro para ligar em `docs/PORTAIS-E-PROPOSTA.md`.

**Arquivos**
| Arquivo | O que faz |
|---|---|
| `site/js/dominio/envio-portal.js` | **ESM único** (servidor + navegador via `<script type="module">`, expõe `LH.dominio.envioPortal`): `REGRAS_PORTAL`, `prepararEnvio` (bloqueia em vez de arredondar ou cortar), `conferirCadastro` (campo a campo; detecta arredondamento, corte de texto, item ausente ou sobrando), `simularPortal` (defeitos opcionais) |
| `worker/adaptadores/base.js` | Contrato: `cadastrarProposta(dados)` e `lerPropostaCadastrada()` (por padrão, erro "não mapeado") |
| `worker/adaptadores/SimuladorAdapter.js` | Portal simulado (não abre navegador; não envia lance) |
| `worker/adaptadores/seletores.js` | Bloco `proposta` (todos `null`, `validado: false`, separado dos lances) + `camposPendentes(sel, ['proposta'])` |
| `src/api/proposta-envio.js` + `src/servidor.js` | `GET /api/propostas/envio/estado` e `POST /api/propostas/:id/enviar`: membro da organização; pendências → 422; simulação → 200 com a conferência; real → **403** (seletor não validado, `PROPOSTA_ENVIO_REAL`, confirmação pelo número). Histórico em `robo_acoes` (`proposta_enviada_simulacao`, `proposta_envio_real_bloqueado`) |
| `site/js/nuvem.js` | O erro da API leva o corpo (`erro.dados`) para a tela mostrar bloqueios e motivos |
| `site/js/modulos/propostas.js` | Botão **Enviar ao portal**: modo Simulação (padrão), Real desabilitado com o motivo, "imitar problemas do portal" e a tabela de conferência. Na demonstração roda no navegador; no modo real usa a API (com a proposta salva) |
| `.env.exemplo`, `docs/PORTAIS-E-PROPOSTA.md` | `PROPOSTA_ENVIO_REAL` (vazio) e o roteiro para mapear |
| `testes/envio-portal.test.js` | 11 testes (regras, simulador e rota com banco falso) |

## Parte 10: concluída

**Revisão:** o motor já tinha a trava do piso em 3 camadas (decisão no motor, de novo antes do `placeBid` em `worker/sessao.js` e o gatilho `robo_conferir_lance` no banco), margem mínima, decremento, intervalo, LC 123, "só monitorar", sala simulada e a auditoria do modo real em `auction_live_bids`. **O motor não foi alterado.**

**Arquivos**
| Arquivo | O que faz |
|---|---|
| `site/js/dominio/seguranca-robo.js` | `assinaturaLimites`, `criarEnsaios` (**simulação antes do real**: mesmos limites em centavos), `criarAuditoria` (local, limite 1.000), `deEventoReal` (auction_live_bids → linha), `exportarAuditoriaCsv` |
| `worker/gerenciador.js` | `emergenciaNasSessoes` (puro, testado) + `gerenciador.emergencia(orgs, acao)` |
| `src/api/modo-real.js` | `POST /api/robo/emergencia` `{ acao: 'pausar' \| 'parar' }`: todas as sessões das organizações do usuário; histórico `emergencia_pausar`/`emergencia_parar` |
| `site/js/robo-ao-vivo.js` | Auditoria de cada lance, lance concorrente, decisão, fase e encerramento (sala simulada); registra o ensaio ao fim de uma simulação com o robô disputando; `api.emergencia()`, `api.auditoria(id)`, `api.ensaio(item)` |
| `site/js/robo-real.js` | "Robô dá lances de verdade" travado até haver simulação com os mesmos limites (com o motivo) |
| `site/js/modulos/robo.js` | Botão vermelho **Parar tudo** no cabeçalho + atalho **Ctrl+Shift+P**; depois oferece "Parar e desconectar" |
| `site/js/modulos/robo-resultados.js` + `repo.js` (`roboEventos`) | Aba **Auditoria do robô** (item, quando, tipo, valor, piso vigente, motivo) + CSV |
| `testes/seguranca-robo.test.js` | **20.000 cenários aleatórios** de `decidir` (nenhum lance < piso, > teto ou com fração de centavo), 30 disputas completas com margem mínima, emergência, ensaio e auditoria |

**Decisão:** a simulação antes do real é **exigida** (princípio "simulação antes do real"). `TODO(integração)`: conferir também no servidor (precisa de uma coluna em `robo_itens`); hoje a exigência fica na tela.

## Fase 2 encerrada: pendências que dependem do responsável
1. **Tabela `robo_acoes`** no Supabase (`supabase/atualizar-robo-acoes.sql`).
2. **Mapear a BLL** numa disputa real (páginas salvas da sala: lances, campo de lance, chat). Depois: "só monitorar" → teste de lance real em item de valor baixo → `validado`.
3. **Mapear o cadastro de proposta da BLL** (roteiro em `docs/PORTAIS-E-PROPOSTA.md`) para ligar o envio real da Parte 9.
4. Dependências não aprovadas (opcionais): pdf-lib (catálogos num PDF só) e SheetJS (.xlsx).

## BLL: sala mapeada em parte (02/12/2026)

Leitura ao vivo da disputa de Sertãozinho (Dispensa 0000123/2026), perfil operador, **só leitura**.
- **Mapeado** (`worker/adaptadores/seletores.js`, `bll.sala`): lista de lotes (`tr[id^="row"]`), número, descrição, início, fase (`#CurrentStatusName`), melhor lance e 1º colocado, abertura do modal de lances (`#ButtonBidAndInfo button`), ranking, mensagens e o aviso `#spnPushAlert` de "tela sem atualização".
- **Proposta já mapeada** antes (`bll.proposta`, ainda `validado: false`).
- **Não visto:** a tela travou em "AGUARDANDO DISPUTA" às 09:07 (a conexão ao vivo da BLL caiu e pediu F5). A disputa não apareceu, então o **campo e o botão de lance** (dentro de `#divBidButton`) e as **linhas de lance** seguem `null`. O lance continua travado.
- Testes: `testes/bll-sala.test.js` com a fixture `testes/fixtures/bll-sala-aguardando.html`, sem tokens.
- **Próximo:** gravar outra disputa recarregando a sala quando `#spnPushAlert` aparecer (com autorização), abrir o modal do lote e mapear lance.campo/enviar.

## BLL · Parte A: acompanhar ao vivo (02/12/2026)

- BLL passa para a etapa **`leitura`**: com o login testado no cofre, o Robô 2.0 conecta em **"só monitorar"**. Lances seguem travados (`lances_nao_liberados`).
- `BllAdapter`:
  - `joinAuctionRoom` acha a sala pelo número do processo em /Proposal/ProposalSearch, abre o link BatchList e confere "PROCESSO: nnn/aaaa".
  - `lerSala` lê lotes, fase, melhor lance e 1º colocado.
  - `watchBids` relê a tela a cada intervalo e **recarrega sozinho (F5)** quando aparece `#spnPushAlert`, avisando no histórico. O F5 automático foi autorizado pelo responsável em 02/12.
- Fases da BLL: JULGAMENTO → habilitação. ADJUDICADO, HOMOLOGADO, CANCELADO e FRACASSADO → encerrada. AGUARDANDO DISPUTA → sem fase.
- Os dados seguem o caminho existente: sessão real → `auction_live_bids` → Realtime → tela do robô.
- **Ainda não testado contra a BLL real pelo worker:** só com o login no cofre e um pregão com proposta.
- Testes: `testes/bll-sala.test.js` (página falsa: F5 só quando travada, nunca clica nem digita).

## BLL · Parte B: área de lance mapeada (02/12/2026)

- O modal do lote foi aberto **à mão pelo responsável**: o botão usa reCAPTCHA v3 e o robô não aciona a verificação por script.
- Leitura (só leitura) mapeou:
  - **Ranking** `#Ranking`: razão social, melhor lance e checkbox ME.
  - Dados do lote (tipo de lance UNITÁRIO, valor de referência, intervalo mínimo).
  - **Campo** `#Value` e botão **Efetuar** `#PerformBidBtn` → `ExecPerformBid()` → reCAPTCHA "performBid" → POST `/BatchListParticipant/PerformBid`.
  - Retorno: o campo volta vazio no sucesso, `#errorModal` na recusa e `#infoModal` no aviso.
- **Lance segue travado:** `validado: false`, e `sala.lanceNosso` fica pendente porque o ranking identifica pelo nome da empresa.
- Para liberar:
  1. Conferir os termos da BLL sobre lance automático, por causa do reCAPTCHA.
  2. Fazer um lance real autorizado, de valor baixo.
  3. Ler a nossa linha pela razão social.
- Achado: a SARAY **não aparece no ranking** de Sertãozinho (7 empresas, de 519,00 a 608,43). A proposta não entrou na disputa.

## BLL · Parte B: envio de lance implementado (02/12/2026)

- `BllAdapter.placeBid`:
  1. abre o modal do lote certo;
  2. confere "LOTE: n";
  3. digita no `#Value` e confere o que ficou;
  4. clica em "Efetuar";
  5. espera o resultado: campo vazio = aceito, `#errorModal` ou `#infoModal` = erro com a mensagem da BLL.
- O "Cancelar seu último Lance" nunca é usado.
- `lerSala`: com o modal aberto, lê o **ranking completo**. A linha da nossa empresa é reconhecida pela razão social do Cadastro de Fornecedor (`mesmaEmpresa`, sem LTDA/ME/EIRELI/acentos).
- **Ainda travado:**
  - `bll.validado: false` e etapa `leitura`;
  - o responsável autorizou lances reais e o uso de robô (ciente do reCAPTCHA).
- **Para liberar:** um primeiro lance real numa disputa em que a SARAY esteja classificada, depois mudar `bll.validado: true`.
- Testes com página falsa: lote certo, valor conferido, recusa com mensagem, lote errado não envia, travado não toca na página.

## BLL · lances LIBERADOS (02/12/2026)

- O responsável mandou liberar sem o lance real de teste: `bll.validado: true`, etapa `lances`.
- O **1º lance real de um usuário é o teste**. Se a BLL recusar, o robô mostra a mensagem e não reenvia o mesmo valor.
- Proposta da BLL segue `validado: false`.
- Continuam valendo:
  - login testado no cofre;
  - conferência do CNPJ;
  - conferência do lote e do valor antes de clicar;
  - "Cancelar seu último Lance" nunca é usado.
- Acompanhar o primeiro lance real e corrigir o mapa se a BLL responder diferente do mapeado.

## Compras.gov.br: mapeamento iniciado (02/12/2026)

- O responsável credenciou o próprio CPF no SICAF: Nível I credenciado, Nível II salvo. Sem credenciamento, o gov.br cai em `/seguro/ajudaSicaf.asp`.
- Mapeado, só leitura (`seletores.js`, `comprasnet`):
  - login gov.br;
  - app novo (cnetmobile, Angular);
  - **API JSON** de busca de compras e de participação;
  - botão "Acompanhar compra" e URL da sala `fornecedor/disputa?compra=<id>`.
- **Bloqueios:**
  - a busca leva token **hCaptcha** e o login é gov.br (pode pedir 2 fatores);
  - a **sala só abre com proposta registrada**, então a sala e o lance só podem ser mapeados depois de uma proposta real.
- Páginas e respostas salvas em `worker/mapeamentos/comprasnet/` (gitignored, têm dados pessoais).

### Compras.gov.br: primeira proposta real (02/12/2026)

- O responsável autorizou e salvou: Pregão 910/2027 (PMSP Educação), item 1, bola de basquete, R$ 150,00, Penalty Basquete Pro 7.0.
- Propostas até 14/12 09:59; a disputa vem depois.
- Fluxo e API da proposta mapeados em `seletores.js` (`comprasnet.proposta`, `validado: false`).
- **Próximo:** na disputa, mapear a sala e o lance, que agora abrem porque há proposta.

### Compras.gov.br: propostas para mapear a disputa (02/12/2026)

- **Ativa:** Pregão 54/2026 UNESP Botucatu (UASG 102314), item 7, copo descartável 50 ml, R$ 9,07. Disputa em **03/12 a partir das 08:00** (Aberto/Fechado).
- Um gravador só de leitura salva a tela e a API da sala em `worker/mapeamentos/comprasnet/ao-vivo-unesp/` (gitignored).
- Retiradas a pedido do responsável:
  - Pregões 625/2027 e 910/2027 (botão lixeira → "Confirma a exclusão da proposta" → `DELETE .../itens/<n>/participacao`).
- Busca por disputas do dia: a API pública do PNCP `/api/consulta/v1/contratacoes/proposta?dataFinal=AAAAMMDD&codigoModalidadeContratacao=6&uf=SP` mostrou **149 pregões de SP no Compras.gov.br só em 03/12**.

## Robô 2.0 · correções do diagnóstico da BLL (03/12/2026)

Um teste externo na plataforma (sem credencial no cofre, sem lance) apontou 5 problemas. Todos corrigidos:

1. **Status contraditório da BLL:** a tela mostrava "Em mapeamento" e depois "Pronto". Agora a BLL já começa como pronta (`robo-portais.js`). O servidor parou de listar `sala.lanceNosso` e `sala.url` como pendentes: a BLL reconhece o nosso lance pelo nome da empresa e acha a sala pela busca de propostas (`nossoPorNome`, `entradaPropria` em `seletores.js`, conferidos em `camposPendentes`).
2. **"Pronto" sem login:** com um portal pronto (ou ao vivo) e sem credencial do usuário no cofre, a lista mostra o guia "Falta o seu login do <portal>" em 3 passos, com botão direto para o cofre.
3. **Pregão no item:** o formulário "Novo item" ganhou **Nº do pregão / processo** e **Lote no portal** (`pregao_ref`, `lote_ref`, que já existiam no banco). A conexão do modo real já vem preenchida.
4. **Lance manual real:** botão **"Dar lance agora"** no quadro do item conectado em "dar lances". Pede o valor, confirma e chama `POST /api/robo/sessoes/:id/lance` (exige `confirmo_lance_real: true`). No servidor, `SessaoReal.lanceManual` aplica as mesmas travas do robô: só em sessão de lances, piso com a margem mínima sobre o custo, teto, sem lance durante reconexão. A `SalaReal` agora envia **um lance por vez**, para o manual e o do robô nunca saírem juntos. Fica registrado em `robo_acoes` (`lance_manual`). Em sessão só de monitoramento, a tela explica que o lance manual exige "dar lances".
5. **"Simular praça":** o texto dizia "acima"; agora aponta o quadro do item no topo do painel. O painel do robô fica acima do botão flutuante do WhatsApp e ganhou espaço no fim, para o botão não cobrir os cliques.

- Testes: 330 passando (novos: fila de um lance por vez; travas do lance manual).
- **Próximo teste:** o responsável cadastra o próprio login da BLL no cofre e repete o diagnóstico em "só monitorar".

## Robô 2.0 · Compras.gov.br na etapa "leitura" (03/12/2026)

- Sala de disputa lida **ao vivo** (UNESP Pregão 54/2026, item 7, etapa aberta, só leitura): marcadores `data-test` por item (`situacao-item`, `tempo-restante`, `valor-geral`, `valor-fornec`, `lance`, `btn-enviar-lance`).
- Novo `worker/adaptadores/ComprasnetAdapter.js`: login pelo gov.br (CPF + senha do cofre; para em captcha visível ou na confirmação em duas etapas), entrada na sala pelo id da compra (UASG + 05 + número + ano) com trava de número/UASG, leitura do melhor valor e do nosso valor, acompanhamento ao vivo.
- `seletores.js`: `comprasnet.etapa = 'leitura'` (acompanhar). **Lance segue bloqueado** (`validado: false`): confirmação e retorno do envio ainda não conferidos; precisa da autorização do responsável.
- O portal não mostra o nome dos concorrentes na disputa: a leitura vira "melhor valor" (concorrente ou nós) + "meu valor".
- No formulário do item, informe o pregão como `UASG 102314 54/2026` (ou o id de 17 dígitos).
- Render: Node fixado em 22 (`.node-version`, `engines`), porque no Node 26 o instalador do Playwright 1.48 travava ao extrair o Chromium. O deploy entrou no ar às 08:11.
- Falta: conferir o login gov.br no servidor (pode pedir captcha/2 etapas), testar o "monitorar" numa próxima disputa, mapear a confirmação do lance e, com autorização, o primeiro lance real.

## Robô 2.0 · Robô local do Compras.gov.br (03/12/2026)

- Motivo: o "Testar login" do Compras.gov.br pelo servidor foi barrado com captcha do gov.br (03/12/2026, 08:25).
- `worker/robo-local.js` (`npm run robo-local -- <chave>`): roda no PC do usuário, conecta ao "Chrome do robô" (`scripts/chrome-robo.cmd`, perfil próprio, porta 9333 só local) onde a PESSOA entrou no gov.br, abre a sala com o `ComprasnetAdapter` e manda leituras ao servidor a cada 3 s. Nenhuma senha passa por ele.
- Servidor: `PonteLocalAdapter` (sem navegador; espera a 1ª leitura; 45 s sem leitura = queda/reconexão; `placeBid` sempre recusa). Sessão com `origem: 'local'` só para Compras.gov.br e só "monitorar"; não usa credencial do cofre.
- Chave do robô local: `<sessao_id>.<24 bytes aleatórios>`, só vale para a sessão, só envia leituras (`/api/robo-local/sessao` e `/leitura`, cabeçalho `X-Robo-Local`, comparação em tempo constante) e morre quando a sessão encerra. Leitura validada por zod (fase da lista, até 50 lances, 32 KB).
- Tela: no Compras.gov.br, conectar abre "Acompanhar pelo seu computador" com o comando e a chave.
- Lances pelo robô local: NÃO autorizados (bloqueados no front, no gerenciador e no adaptador).

## Robô 2.0 · Extensão do Chrome "LicitaHub Robô" (03/12/2026)

- Pasta `extensao/` (Manifest V3, sem biblioteca externa): acompanha a sala do Compras.gov.br para qualquer cliente, sem Node nem terminal.
- Fluxo: no Robô Turbo 2.0, conectar um item do Compras.gov.br cria a sessão "local"; se a extensão está instalada, o site repassa a chave a ela (postMessage, só mesma janela/origem); a extensão abre a sala numa aba (`id_compra` vem de `/api/robo-local/sessao`), lê a tela a cada 3 s e manda a leitura para `/api/robo-local/leitura`. Sem a extensão, o site mostra o comando do robô local por terminal.
- Permissões: só `usolicitahub.com.br` e `cnetmobile.estaleiro.serpro.gov.br`; `storage` (chave em `storage.session`, some ao fechar o Chrome), `alarms`, `tabs`. Não clica, não preenche campo, não tem função de lance. Popup mostra o pregão, a última leitura e "Parar de acompanhar".
- Instalar para teste: chrome://extensions -> Modo do desenvolvedor -> "Carregar sem compactação" -> pasta `extensao/`.
- Falta: teste numa disputa real; publicação na Chrome Web Store (conta de desenvolvedor, taxa única de US$ 5, revisão do Google).
- 03/12/2026 · Login do Compras.gov.br pelo servidor: descartado. Depois de corrigir o falso captcha, o diagnóstico mostrou que o gov.br não sai da tela do CPF quando o acesso vem do Render (hCaptcha invisível recusa em silêncio). Não contornamos.
- Cofre: a linha do Compras.gov.br não pede senha; mostra "Instalar extensão" (baixa `site/downloads/licitahub-robo.zip` + passos do modo desenvolvedor) e, com a extensão presente, "instalada · Pronto". Gerar o zip: `npm run extensao:zip`. Quando publicar na Chrome Web Store, preencher `LOJA_EXTENSAO` em `site/js/robo-real.js`.

## Base uniforme dos portais · Parte 1 (03/12/2026)

- **Checklist das 4 etapas** (`worker/fases.js` → `checklistDoPortal`): login, proposta, sala, lance. Uma etapa só conta como conferida com **prova real datada** em `seletores.js` → `<portal>.conferido.<etapa>`. "Liberado" (etapa/validado = permissão) é separado de "conferido" (visto funcionando). `/api/robo/real/estado` devolve `etapas` e `completo` por portal; o cofre mostra ✅/⚠️/❌ por etapa.
- Situação honesta hoje: BLL só **login** conferido (proposta, sala aberta e lance faltam). Compras.gov.br: nenhuma etapa conferida pelo robô. Nenhum portal completo.
- **Gravador padrão** (`npm run gravar -- <portal> <etapa>`, `worker/gravador-portal.js`): conecta ao Chrome do robô e grava, só lendo, cada tela (HTML) e cada resposta JSON do portal em `worker/mapeamentos/<portal>/<data>-<etapa>/` com `indice.json`. Limpa senha, tokens anti-falsificação, Bearer e CPF antes de gravar.
- Mapa único: todo portal usa os mesmos grupos `login`, `proposta`, `sala`, `lance` + `conferido`. Portal novo = mapa + adaptador; cofre, sessão, travas e tela já funcionam.
- Gravador reescrito em CDP direto: o `connectOverCDP` do Playwright 1.48 trava no Chrome 158 com muitas abas (conecta e não termina de anexar). **O robô local por terminal (`worker/robo-local.js`) usa o mesmo método e deve ter o mesmo problema** — a extensão é o caminho do Compras.gov.br. Relógios e datas na tela não contam como tela nova.

## BLL · Parte 2: proposta conferida e envio pelo usolicitahub (03/12/2026)

- **Prova real:** proposta da SARAY (ME) no Pregão 15194/2026 do Município de Santos, lote 2 (saco infectante laranja 100 L), R$ 1,20, DESCARPACK / SACO INFECTANTE 100 L. Salvar → confirmação de habilitação (Sim, autorizado) → "Proposta Salva"; recarregada e conferida. Disputa: 16/12/2026 09:00.
- `seletores.js` → `bll.proposta`: validado, `url(link)` (link do processo → /Proposal/Proposal), valor/marca/modelo por linha, ME/EPP (#optionsRadios1/2), Salvar, confirmação "Sim", "Proposta Salva". `bll.conferido.proposta` com a prova.
- `BllAdapter.cadastrarProposta` (lotes pelo nº, esvazia os não pedidos, confere cada campo antes de salvar, nunca salva divergente) e `lerPropostaCadastrada` (recarrega e lê).
- "Enviar ao portal" no modo **real**: exige `PROPOSTA_ENVIO_REAL=permitir` (posto no Render em 03/12), número da proposta digitado, **link do processo na BLL**, **declaração ME/EPP** escolhida pela pessoa e login da BLL testado no cofre. A credencial só abre no servidor. Histórico: início, enviada, falhou.
- Conferência campo a campo ignora campos que o portal não tem (descrição fixa no edital).
- Checklist BLL: ✅ login · ✅ proposta · ⚠️ sala (disputa aberta: 16/12) · ⚠️ lance (16/12).

## Compras.gov.br sem extensão · Parte 0: teste de viabilidade do login remoto (03/12/2026)

- Plano aprovado: login pela tela do usolicitahub (navegador do servidor), proposta/acompanhamento/lances pelo robô; no CPF do responsável (pessoa física). Sem certificado A1.
- `worker/navegador-remoto.js` + rotas `/api/adm/navegador/{abrir,tela,estado,agir,fechar}` (só sessão ADM + cabeçalho X-LH-ADM; só endereços *.gov.br; uma sessão; fecha após 15 min parado). Página `/adm-navegador.html`: mostra a tela do servidor e repassa cliques/teclas. Nada digitado é gravado.
- Critério: se o gov.br aceitar o login feito por uma pessoa nessa tela, seguimos para a Parte 1; se recusar (parar no CPF), paramos.
- **Resultado da Parte 0 (03/12/2026, 11:15–11:30): NEGATIVO.** No navegador do servidor, o gov.br mostrou o hCaptcha visível; a pessoa resolveu corretamente duas vezes e o gov.br respondeu "Captcha inválido (ERL0000900)" nas duas. O bloqueio é pelo endereço do servidor (datacenter), não pelo acerto. Partes 1–4 do login remoto **não serão construídas**. Caminho restante para o Compras.gov.br igual à BLL: **certificado digital A1 (e-CPF)** no cofre — a testar quando houver um. O navegador remoto fica só como ferramenta ADM.

## Proposta → BLL → Robô sem redigitar (03/12/2026, a partir do teste real com o outro Claude)

- **Envio real à BLL** (erros vistos no teste): navegação espera o elemento (não o "load"), 60 s, até 2 novas tentativas só em falha de rede/carga e só antes do Salvar; nada é repetido depois do Salvar. Depois do Salvar, lê a resposta da BLL (confirmação ou mensagem). Erro em português com a etapa (login, abrir processo, localizar lote, preencher, salvar, confirmar, conferir), "Ver detalhes" copiável e foto da tela do servidor. Pré-checagem "Conferir na BLL (sem enviar nada)": acessível, login, processo, lotes e proposta já existente (avisa que vai substituir).
- **Proposta:** campos Modelo e Nº do lote na BLL (separado do nº do item, só número, sem repetir); Modelo no PDF/Word; Link do processo no cabeçalho. "Enviar ao portal" já vem com link e ME/EPP (porte da empresa), apontando o campo que falta.
- **Robô:** "Enviar para o Robô" leva portal, pregão, lote, link, empresa e data/hora; piso sugerido = custo + margem mínima (conta à mostra, nunca acima do teto); confirmação do piso. `robo_itens`: `link_processo`, `disputa_em`, `piso_confirmado` (migração aplicada). Sem piso confirmado: "dar lances" travado na tela e recusado no servidor. Formulário do item com link e "Confirmo o mínimo". Checklist do portal (login/proposta/sala/lance com o motivo) na tela do Robô.
- Cliques: na tela do Robô (1440/1280/1024/390 px) nada cobre o botão "Conectar ao pregão / Simular praça" quando visível; não reproduzido. Se voltar, mandar print com o tamanho da janela.
- Pendente: a empresa SARAY precisa existir em "Sua empresa" (CNPJ, porte ME, dados bancários) para a proposta puxar os dados e o ME/EPP sozinha.

## BLL · correções dos testes reais de 03–04/12/2026
- **Salvar da proposta:** a janela "Ao salvar a proposta o licitante declara..." da BLL é `div.overlay > .popup` (não `.modal`), por isso o robô não a via e parava em "não respondeu ao Salvar em 20 s". Agora: detecta a janela, clica "Sim", espera "Proposta Salva" (#infoModal ou /Base/ErrorView), 60 s por passo, etapas "salvar / responder confirmação / confirmar o salvamento / conferir"; nunca repete depois do Salvar. A conferência abre a proposta de novo (a BLL sai da página após salvar).
- **Sala ainda não aberta:** sem lotes ou "AGUARDANDO DISPUTA" antes da data = aviso único "Sala ainda não aberta: disputa em dd/mm/aaaa hh:mm" e checagem espaçada (10 min / 1 min / 15 s), sem contar falha nem reconectar.
- **CNPJ da conta:** conferido pela linha do perfil escolhido e pela lista de propostas da empresa; só monitorando, o aviso virou informação ("empresa do cadastro"); para lances a conferência continua obrigatória.
- **Lance:** antes de cada lance relê a sala (lote na tela, fase aberta/prorrogação/desempate); depois relê e confere se o nosso lance apareceu. Sem lance com a leitura da sala falhando; depois do "Parar" nenhum lance sai (e o feed diz a hora).
- **Tela:** painel de mensagens vazio com "3 avisos" (filtro sem item selecionado), ícone de visto gigante no checklist, empresa única já selecionada, "Nós" puxa o porte da empresa, botão do WhatsApp não come mais cliques.
- **Pendente:** validar a leitura numa sala BLL ABERTA (só monitorando); checklist ✅ automático com data; Render 503 após deploy (plano pago + health check).
- **04/12 · confirmação do Salvar ("Carregando"):** teste real 13:34 (PROP-2026-002) parou com "A BLL respondeu ao Salvar: Carregando". O popup "Carregando/Aguarde/Processando" agora é ESPERA: o robô olha a cada 1 s por até 90 s. "Proposta Salva" = conferida; "Carregando" sumiu ou sem resposta = a RELEITURA decide ("Salvou (confirmado pela releitura)"); nada confirma = "Não consegui confirmar. NÃO reenvie. Confira o lote N na BLL" (etapa, detalhes, foto). Sempre relê depois do Salvar. Tela mostra as etapas ao vivo (/api/propostas/:id/envio-andamento) e se substituiu a proposta anterior do lote.
- **04/12 · ajustes pós-envio real (PROP-2026-002 salva e conferida em ~76 s):** conferência real fala "a BLL gravou" (o "simulado" só na simulação); 4 linhas sempre (valor, marca, modelo, descrição); descrição lida da 3ª coluna da BLL é informativa (texto do edital; "não lida na BLL" quando não dá para ler) e não decide a conferência; valor nas duas colunas como 1,20 (comparação por número); janelas não passam da tela em 360–400 px (teste visual testes/modal-estreito.test.js com o Chrome).

## Robô · Etapa 2: motor puro V2 + máquina de estados (11/12/2026)
- `site/js/robo-motor-v2.js` (+ `src/robo/motor-v2.js`): `decidirV2` puro (só decide em DECIDINDO, com confiança 'alta', sem comando em voo; SOMBRA devolve 'daria'), `TRANSICOES`/`transicionar` (não prevista -> PAUSADO_SEGURANCA + alerta; pausa manual/segurança/ação humana só saem por ação do operador), `simular` (redutor puro para testes).
- Flag: `ROBO_MOTOR_V2=1` (servidor) / `LH.config.motorV2` (navegador). **Padrão: desligada** — decide o motor antigo. Em SOMBRA os dois rodam juntos e a divergência vai para `robo_eventos` (decisao='divergencia_motor'); kill switch `ROBO_COMPARAR_MOTORES=0`.
- Equivalência (`testes/motor-v2-equivalencia.test.js`): cenários atuais + 20.000 praças (seed 20261211). Diferenças, todas justificadas: C2 (valor lido não numérico), fase nula, intervalo mínimo no piso (antigo cobria 90,01 com 90,00 com decremento 0,05), teto na fuga LC 123 (antigo podia dar lance acima do teto se o nosso lance já estava acima — achado pelo fast-check, virou teste fixo).
- Replay de 09/12: feito na Etapa 9 (testes/replay-0912.test.js).
- Não mexido: leitura, executor, lease. fast-check ^4.11 só em devDependencies.
- Rollback: deixar a flag desligada (padrão) ou `git revert`.
- Testes: 460/460.

## Robô · correção pontual do motor ANTIGO (11/12/2026, antes da Etapa 3)
- Evidência (`testes/travas-motor-antigo.test.js`): (A) fuga acima do teto — a trava da SalaReal barrava ANTES do portal, mas com erro não recuperável (a sessão cairia); o gatilho do banco só confere DEPOIS do envio, ao gravar nosso_lance. (B) 90,00 contra 90,01 com decremento 0,05 — passava na SalaReal e no banco e iria ao portal (que recusa).
- Correção mínima em `site/js/robo-motor.js` (sem refatorar): fuga só até o teto; cobrir no piso só com p <= melhor − decremento; fuga pelo menos 1 decremento abaixo do nosso lance (mesmo defeito de intervalo, no caminho da fuga — achado pelo fast-check). Contraexemplos viraram testes fixos.
- Com isso, nas 20.000 praças da equivalência os dois motores decidem igual. O motor antigo segue sendo o padrão.

## Robô · Etapa 3: regras do portal + classificação de recusas + retentativa C4 (11/12/2026)
- `site/js/robo-regras.js` (+ `src/robo/regras.js`): catálogo por portal (valor, unidade, fonte, confirmada, confirmadaEm). Compras.gov intervalo mínimo em relação ao melhor valor: CONFIRMADA pela recusa real de 09/12 12:33 UTC (auction_live_bids 336/337). 20 s entre lances próprios, BLL e modo de disputa: NÃO confirmadas (valor conservador, só consulta; comportamento atual inalterado).
- Política interna (intervalo_seg, "espera entre os NOSSOS lances") separada da regra do portal (nome, rótulo e config diferentes). Edital sobrescreve por item só com fonte (tela do item: "Regras do portal (catálogo) e do edital").
- Classificação só com mensagens reais: INTERVALO_VALOR (336/337), FASE_ENCERRADA (346), SESSAO (278–281). INTERVALO_TEMPO sem mensagem real (sem padrão). O resto = DESCONHECIDA. A categoria vai para robo_eventos.categoria_recusa sempre (só registro).
- Retentativa C4, flag `ROBO_RETENTATIVA_V2=1` (padrão DESLIGADA), só com o motor V2: INTERVALO_VALOR retenta (backoff 0,5–4 s com jitter, volta pela fila da sala = relê antes de recalcular), máx. 3 por janela de 60 s; INTERVALO_TEMPO espera o tempo do portal uma vez; SESSAO/DESCONHECIDA/>5 recusas por minuto -> PAUSADO_SEGURANCA (só sai com Retomar); FASE_ENCERRADA não retenta. Motor antigo: sem mudança.
- PENDENTE (aguarda OK): migração `supabase/atualizar-robo-regras-edital.sql` (coluna regras_edital jsonb, aditiva) + rollback. Até aplicar, salvar uma regra do edital na tela dá erro de coluna.
- Rollback: flags desligadas (padrão) ou `git revert`.
- Testes: 473/473.

## Robô · Etapa 3, fechamento (11/12/2026)
- Migração `robo_itens_regras_edital` APLICADA em produção (07:2x UTC, 0 sessões, 0 pregões em 2 h). Backup antes: `projeto/backups-supabase/robo_itens-2026-12-11-antes-regras-edital.json` (3 itens, fora do Git). Conferido: coluna jsonb nula, constraint `robo_itens_regras_edital_objeto`; salvar COM regra, SEM regra e lista inválida testados num bloco desfeito (nenhum dado mudou). Rollback: `atualizar-robo-regras-edital-rollback.sql`.
- Tela: coluna ausente em algum ambiente vira aviso amigável; apagar regras sem a coluna salva o resto do item.
- Catálogo com fonte OFICIAL (IN SEGES/ME 73/2022, texto do gov.br): intervalo mínimo de valor (art. 21 §2º e art. 22 §1º; valor do edital, vale para lances intermediários e para cobrir a melhor oferta); NÃO há intervalo de tempo entre lances na IN (20 s segue confirmada=false, só conservador); modo aberto 10 min + prorrogação de 2 min (art. 23); aberto e fechado 15 min + até 10 min aleatório + lance fechado em até 5 min (art. 24). O Manual do Pregão Eletrônico (PDF) ainda não foi lido. Nenhum comportamento mudou.
- `supabase/atualizar-robo-pos-disputa.sql` continua fora do Git, como decidido antes (tabela robo_pos_disputa NÃO existe no banco; nada aplicado).

## Robô · Etapa 4: leitura confiável (11/12/2026)
- `worker/leitura-confiavel.js` (puro): cadeia de seletores por fase (Compras.gov: prorrogação CONFIRMADO, aberta PENDENTE_CAPTURA, mesmos seletores de seletores.js), `lerValorBR` estrito, `validarObservacao` (formato BR, > 0, texto = número, menor preço não sobe, faixa 30%–150% da proposta/teto), `compararLeituras` (dupla leitura), watchdog, `layoutMudou`.
- SEMPRE ligado (restrição de segurança pedida): AUTOMATICO bloqueado no Compras.gov enquanto a fase aberta estiver PENDENTE_CAPTURA — no pré-voo (linha "leitura") e no servidor (POST /api/robo/sessoes -> 409).
- Flag `ROBO_LEITURA_V2=1` (padrão DESLIGADA): leitura não confiável vira incompleta (DESCONHECIDO, nenhum lance); fase aberta com valor válido só fica com confiança "baixa (PENDENTE_CAPTURA)"; watchdog X = 8 s com lances / 12 s em SOMBRA (leitura a cada 1 s / 3 s; <= 10% da prorrogação oficial de 2 min); observação (texto bruto, seletor, fase, confiança, horário) em robo_eventos (decisao='leitura'); alerta "layout do portal mudou"; comando de lance leva duplaLeitura + esperadoMelhor e exige robô 1.5.0.
- Dupla leitura no PC (exe): lê o item 2x logo antes do clique; divergência ou praça diferente da decisão = LEITURA_DIVERGENTE (bloqueio, não recusa). Medido em Chromium headless com página no formato da sala: +8 ms (1 item), +18 ms (30 itens), +44 ms (100 itens), p95 49 ms.
- Exe 1.5.0 NECESSÁRIO para a dupla leitura e a captura com lances quando o layout muda. Código no repositório, versão ainda 1.4.0, NADA gerado nem enviado (aguarda OK). Com a flag ligada e robô < 1.5.0, o servidor recusa lances.
- Testes: 486/486. Rollback: flag desligada (padrão) ou `git revert`.

## Robô · ajustes da Etapa 4 + Etapa 5: envio idempotente (11/12/2026)
- Faixa plausível configurável por item (faixa_min_pct/faixa_max_pct); alerta próprio "valor da praça fora da faixa plausível (R$ X, faixa R$ A–B)", distinto de leitura falhou/layout. Nenhum lance.
- "Etapa fechada"/lance final (aberto-e-fechado) = fase 'fechada': NUNCA automático; robô avisa, sugere valor, ACAO_HUMANA (lance só com confirmação). Fase não reconhecida com lances = DESCONHECIDO.
- Flag ROBO_EXECUTOR_V2 (padrão off): token de fencing, validade 8 s, trava piso/teto na ponte e no PC antes do clique (com releitura da sala), valor x regra, estado DECIDINDO/OBSERVANDO, limite de lances/min (max_lances_minuto, padrão 6), comando na fila descartado se a leitura ficar incompleta.
- Novo motivo de DESCONHECIDO durante a pausa (watchdog → layout/faixa) gera o alerta específico.
- Ensaio de LANCES no simulador (`LicitaHub-Robo.exe ensaio`), exe 1.5.0 local (NÃO publicado; link segue 1.4.0).
- Pendente: migração supabase/atualizar-robo-faixa-limite.sql (aguarda OK). Art. 28/desempate e manual: registrados, sem mudar comportamento.

## Robô · Etapa 6: sessão única, lease e retomada (11/12/2026)
- Flag ROBO_LEASE_V2 (padrão off). Lease = robo_sessoes.atualizado_em renovado a cada 15 s; vencido após 60 s. Sem migração.
- Sessão única entre servidores: item com sessão ativa e lease vivo em outro servidor → 409 `ja_conectado_outro` (protege a sobreposição do deploy do Render).
- Reinício: só vira órfã a sessão com lease vencido (varredura no boot e a cada 60 s). Órfã de LANCES nunca retoma sozinha (mensagem explícita); SOMBRA pede reconexão — o robô do PC segue aberto e reconecta (segredo HMAC por usuário+item).

## Robô · Etapa 7: checklist completo e avisos T-60/T-30/T-15/T-5 (11/12/2026)
- `site/js/dominio/agenda-pregao.js` (puro): marcos T-60, T-30 (ENSAIO: `LicitaHub-Robo.exe ensaio` + SOMBRA), T-15, T-5; cada marco avisado uma vez por item (faixa no topo da tela do robô + notificação do navegador se já permitida; não pede permissão).
- Pré-voo ganhou linhas: agenda (data da disputa), regras do edital, ensaio T-30 e PARAR TUDO. Linhas novas são 'aviso' (amarelo) e NÃO mudam o ARMADO.
- Limitação: aviso só com a tela aberta (sem e-mail/servidor nesta etapa).

## Robô · Etapa 8: modos e PARAR TUDO < 1 s (11/12/2026)
- PARAR TUDO agora trava TODAS as sessões ao mesmo tempo (antes: uma por vez, esperando o banco de cada). Medido em teste: 30 sessões com banco de 300 ms → < 1 s no total, todas travadas em < 50 ms; falha de uma não segura as outras; comando na fila é cancelado e não chega ao PC.
- Modos inalterados: SOMBRA (monitorar, nunca cria comando — ensaio), ASSISTIDO (lances + confirmar cada lance, só lanceManual), AUTOMÁTICO (motor; bloqueado no Compras.gov enquanto a fase aberta é PENDENTE_CAPTURA; fase fechada nunca automática).
- Limite conhecido: comando JÁ entregue ao PC (janela de milissegundos até o clique) não é recolhido; o PC recusa se vencido (8 s) ou com token antigo.

## Robô · Etapa 9 (essencial): replay de 09/12 e quedas (11/12/2026)
- `testes/replay-0912.test.js`, com as flags novas LIGADAS, reproduz 09/12 (auction_live_bids 313–346, só fases/valores): fase aberta só com o nosso valor → não repete "ninguém deu lance" e não dá lance; prorrogação com melhor 15,95 → comando ≤ 15,90 (cobre com o intervalo), com token e dupla leitura; encerrado para.
- Queda da ponte: silêncio → aviso de queda/watchdog e 0 comandos. Queda do servidor: no PC, comando de servidor antigo (token menor) e comando atrasado (> 8 s) são recusados.
- Adiado (combinado): caos extra e relatório pós-pregão.

## Robô · Etapa 10: trava de deploy (11/12/2026)
- `scripts/deploy-seguro.js`: só libera com 0 sessões de robô ativas, nenhum pregão de 30 min atrás até 2 h à frente e testes verdes; sem acesso ao banco = BLOQUEIA. `--push` confere tudo e faz o push; `--verificar` só a agenda.
- `.githooks/pre-push` (ativado com `git config core.hooksPath .githooks`): push para a main passa pela agenda.
- Pendente com o dono: desligar o auto-deploy do Render (passos no relatório; não mexi no Render). Enquanto ligado, o hook é a trava.

## Robô · exe 1.5.0 publicado e migração faixa/limite aplicada (11/12/2026)
- Migração `robo_itens_faixa_limite` aplicada (faixa_min_pct, faixa_max_pct, max_lances_minuto + checks); export antes em backups-supabase/robo_itens-2026-12-11-antes-faixa-limite.json.
- Storage `downloads/LicitaHub-Robo-1.5.0.zip` (novo, sem sobrescrever). Download conferido: SHA256 bb32e90d6728b860b8dab30cd60bd08f2055d4f0940f058bb95fb7b0fe81e6da = o do ensaio. Links (worker/robo-local-protocolo.js LINK_DOWNLOAD, site/js/robo-real.js, site/js/modulos/propostas.js) apontam para a 1.5.0.
- **Voltar para a 1.4.0:** trocar `LicitaHub-Robo-1.5.0.zip` por `LicitaHub-Robo-1.4.0.zip` nesses 3 arquivos e publicar com `scripts/deploy-seguro.js --push`. O zip 1.4.0 (e o 1.3.x, LicitaHub-Robo-Windows.zip) seguem no Storage. As versões mínimas não mudaram (lances ≥ 1.4.0), então quem está na 1.4.0 continua funcionando; a dupla leitura só roda com ROBO_LEITURA_V2=1 e robô ≥ 1.5.0.

## Render · flags do robô 1.5.0 ligadas (11/12/2026, 06:10–06:16 Brasília)
- Checagem: 09:05, 09:10 e 09:12 UTC → 0 sessões ativas, nenhum pregão de −30 min a +3 h.
- Serviço `lihub` (srv-dbtiqnd9fdbs73bcldl0, virginia, branch main, lihub.onrender.com). Chave de API `licitahub-agente` (escopo: services/env-vars/deploys/logs) só no `.env` (gitignored).
- Ponto de volta: commit 4060c8c (deploy dep-dcdrpos9v7es73af0j60), Auto-Deploy = yes, única ROBO_* = ROBO_LOCAL_LANCES.
- Feito: Auto-Deploy → **no**; env (uma por vez) ROBO_LEITURA_V2=1, ROBO_EXECUTOR_V2=1, ROBO_LEASE_V2=1 (lista de nomes: 38 → 41, só as 3 novas); Manual Deploy dep-dcdrt7dg1s2s73f7m5q0 (commit 3a32a8f) **live**. Log do boot: `Robô flags: ROBO_LEITURA_V2=1 ROBO_EXECUTOR_V2=1 ROBO_LEASE_V2=1 ROBO_MOTOR_V2=0 ROBO_RETENTATIVA_V2=0 ROBO_COMPARAR_MOTORES=0`.
- Publicar daqui em diante: `node --env-file-if-exists=.env scripts/deploy-seguro.js --push` + Manual Deploy (push não publica mais sozinho).
- **Reverter:** pôr 0 (ou remover) nas 3 variáveis (`PUT /services/srv-dbtiqnd9fdbs73bcldl0/env-vars/<NOME>` com `{"value":"0"}` ou painel → Environment) e Manual Deploy do commit 4060c8c (`POST /services/…/deploys` com `{"commitId":"4060c8c…"}`, ou painel → Manual Deploy → Deploy a specific commit). Auto-Deploy fica em No.

## Correções pós-83/2026 (11/12/2026, tarde) — robô de lance manual V3
Princípio: o lance MANUAL é decisão da pessoa; o robô só confere a segurança (piso, teto, sala e item certos, regra do portal). O AUTOMÁTICO continua conservador e desligado. Na dúvida, não envia.
- Commits locais (sem push): 9bc975a (A/B), 8d58a96 (B fixtures/alertas), 95ab483 (C), d2a5542 (D/H), 677165b (E), 3dc7286 (F), 43dd9bf (G), 9e9c935 (exe 1.6.0). Testes: 528 → 564, 0 vermelhos.
- **Flags novas (todas desligadas por padrão):**
  - Servidor `ROBO_LANCE_MANUAL_V3=1`: regra única `worker/lance-regras.js` (`validarLanceManual`) no lance manual. Intermediário vale; na fechada só 1 lance; 20 lances manuais/min; comando manual vale 15 s. A leitura com fase `fechada`/`aberta_aleatorio`/desconhecida não é mais recusada: fase desconhecida = DESCONHECIDO. Alertas ⏳ 🔒 🏁 ✔. A tela abre "Lance com confirmação" com valor editável e mostra se o valor cobre o melhor ou é intermediário.
  - Servidor `ROBO_PAREAMENTO=1`: código de 6 caracteres na tela (vale 2 min, 1 uso) que o robô troca pela chave. Também avisa da extensão antiga do Chrome.
  - PC `LANCE_MANUAL_V3=1` (variável no PC, não no Render): mesma regra com dupla leitura no PC. Também espera o toast sumir (não sai da sala), reentrada em 5–10 s (máx. 10/min; antes 60 s), espera por evento no lugar dos 3 s fixos e tempos de cada passo no log.
- **Sem flag:**
  - proposta: trocar o proponente salvo (empresa ↔ CPF) pede confirmação;
  - aviso de modelo com mais de 50 caracteres no Compras.gov.br;
  - comando `LicitaHub-Robo.exe emergencia <compra> <item> <valor> <piso> <teto> [--seco]` (pede "SIM").
- **exe 1.6.0** (local, NÃO publicado): `site/downloads/LicitaHub-Robo-1.6.0.exe` sha256 26281a1b32900b08…; `ensaio` APROVADO: SOMBRA + LANCES + V3 8/8, 0 lances reais, Chrome sem rede.
- **Reverter:**
  - servidor: remover (ou pôr 0) `ROBO_LANCE_MANUAL_V3` e `ROBO_PAREAMENTO` e fazer Manual Deploy de 779703d;
  - PC: abrir sem `LANCE_MANUAL_V3` (volta ao comportamento 1.5.x), ou usar o exe 1.5.1 (`LicitaHub-Robo-1.5.1.exe`).
  - Nenhuma migração de banco.
- **PENDENTE:**
  - seletor real de "apto SIM/NÃO" e do prazo da fechada (só existe captura de tela);
  - texto "LANCE ÚNICO REGISTRADO": em qual elemento ele aparece;
  - conferência do CPF/CNPJ logado (sem seletor confiável);
  - PDF da proposta sem o diálogo de impressão (precisa de uma biblioteca de PDF no navegador; não foi feito);
  - T-2 min "a cada 5 s" (o piso de 5 s vale sempre; o horário do pregão ainda não chega ao loop);
  - canal push (websocket/SSE). O comando já chega por long-poll; o ganho medido veio do PC.
- **Teste instável sob carga** (não escondido): `testes/ensaio-sombra.test.js` › "ensaio SOMBRA: lê, entra em DESCONHECIDO, decide e não envia nada" falhou 2 vezes em ~6 rodadas da suíte completa e passou sempre sozinho.
  - Causa provável [INFERÊNCIA]: o roteiro avança a cada `passoMs: 60` e a ponte olha a leitura a cada `intervaloMs: 50`. Com ~560 testes em paralelo, o loop de eventos atrasa mais de 10 ms e uma leitura é pulada.
  - Mudança: `passoMs` passou de 60 para 200 ms, só no teste. O código do robô não mudou.

## Deploy pós-83 (11/12/2026, 14:5x UTC) e itens 5a–5c / 6
- **Deploy 1:** OK.
  - Sessão 60336203 encerrada pela API da plataforma; a chave saiu da memória do servidor (lista vazia).
  - deploy-seguro: 0 sessões e nenhum pregão em 2 h. Push af5345c, Manual Deploy dep-dce0v7egekts73bvjvtg **live** às 14:59:40 UTC.
  - Env (uma por vez): ROBO_LANCE_MANUAL_V3=0 e ROBO_PAREAMENTO=0. Nomes: 41 → 43, só as 2 novas.
  - /saude ok; logs sem erro; robô 1.5.0/1.5.1/1.6.0 aceitos (rota responde "nenhuma sessão"); ensaio do exe 1.5.1 APROVADO.
  - Reverter: Manual Deploy de 779703d e remover as 2 variáveis.
- **Commits locais (ainda não publicados = 2º deploy):**
  - 5a f3ac76a: T-2 min a cada 5 s, ⏳ (PC: LANCE_MANUAL_V3).
  - 5b 40abe47: SSE de comandos (servidor ROBO_PUSH, PC LANCE_PUSH), com volta automática ao polling. Entrega no servidor local: polling ~8 ms × push ~5 ms.
  - 5c bf24c06: PDF direto (servidor PROPOSTA_PDF_DIRETO; Chromium sem JS e sem rede) e documento de pessoa física com nome/CPF. Exemplo fictício: `scripts/pdf-exemplo-pf.js`.
  - Passo 6: modo captura (PC: MODO_CAPTURA=1, só SOMBRA). Página inteira sanitizada 1x por fase + `.mapa.json` dos alvos pendentes.
- **exe 1.6.1** (local, não publicado) sha256 869873d1a5f64004…: ensaios SOMBRA, LANCES e V3 8/8 APROVADOS, 0 lances reais.

## BLL — Etapa 1: bloqueio imediato (12/12/2026)

Motivo: auditoria do código da BLL (`docs/licitahub-evolucao/diagnostico-bll/AUDITORIA-CODIGO.md`). O caminho de lance nunca rodou e tem falhas P0.

O que mudou:
- `SELETORES.bll`: `validado: false`, `etapa: 'leitura'`. O lance da BLL fica bloqueado; só SOMBRA/monitorar.
- `CADEIA_SELETORES.bll`: aberta e prorrogação em `PENDENTE_CAPTURA`. A trava do AUTOMÁTICO passa a bloquear a BLL (F12).
- Flags por portal (`worker/bll-flags.js`), **padrão desligado**:
  - servidor: `ROBO_BLL_LANCE`, `ROBO_BLL_AUTO`;
  - PC: `BLL_LANCE`, `BLL_AUTO`.
- O Chrome sem tela do servidor **nunca** dá lance na BLL: `travaSessaoBll` recusa `origem !== 'local'` mesmo com as flags em 1.
- F07: a mensagem do teclado virtual não mostra mais o dígito da senha. Na varredura de vazamentos parecidos, o erro do gov.br já mascarava o CPF, e não achei outro.

Rollback:
- Mapa: reverter o commit (`validado: true`, `etapa: 'lances'`). **NÃO fazer** sem a Etapa G (pré-voo ARMADO ao vivo).
- Flags: em 0 ou ausentes, tudo continua bloqueado. Não há nada a desfazer.

## BLL — Etapa A: P0 corrigidos (12/12/2026)
- worker/bll-lance.js: moeda em INTEIRO (lerMoedaBll, 2 ou 4 casas; "R$ 1.234" = 1.234,00; ambíguo = null),
  RegistroComandos (sessão+lote+valor+nonce; timeout = ❓ DESCONHECIDO; reenvio só após releitura sem prova e, no automático, nunca sem nova confirmação),
  provarAceite (entrada NOVA, valor exato, nossa, hora ≥ envio), quemE (marca da BLL → último enviado → razão/CNPJ → apelido "PARTICIPANTE N" aprendido no 1º lance provado; dúvida = desconhecido),
  decidirCobertura (nunca cobre a nós mesmos).
- BllAdapter.placeBid(valor, _, { manual, nonce }): usa tudo acima; lote "01" = "1".
- Continua BLOQUEADO em produção (validado:false, etapa leitura, flags 0). Rollback: git revert do commit desta etapa.

## BLL — Etapa D: painel assistido (12/12/2026)
- site/js/dominio/painel-bll.js (+ -global.js em app.html): melhor, meu, posição, fase, tempo, intervalo, piso/teto,
  sugestões (cobre o melhor / intermediário), "copiar valor" no formato BLL, alertas ⏳ 🔒 ✔ 🏁 🧩 🔑 ⚠.
  Leitura > 15 s, logout, captcha, fase desconhecida, intervalo não lido ou lance ❓ = sem sugestão e automático pausado.
- robo-real.js: só para plataforma 'bll'. "Lance com confirmação" usa a regra única V3; "Ligar automático" só avisa (PC, Etapa G); PARAR TUDO = parar a sessão.
- Rollback: tirar a linha painel-bll-global.js do app.html (o painel some; nada mais muda).

## BLL — Etapa B: robustez da sala (12/12/2026)
- worker/bll-sala.js: lerDadosLote (lote, TIPO DE LANCE unitário/global, intervalo R$ ou %), intervaloEfetivo (sala → edital → digitado; nenhum = sem lance),
  faseBll, ConfirmaEncerramento (2 leituras), pareceLogout + MSG_LOGOUT, FilaAcoes, criarBatimento.
- seletores.js (bll.sala.fases): "fechad" → fechada (não encerra mais a sessão); "aleatóri" → aberta_aleatorio; encerrad/arrematad → encerrada.
  O automático segue sem lançar em fechada/aleatório (conservador até a captura real).
- BllAdapter: sem F5 durante lance (F10), uma ação por vez (fila), intervalo obrigatório e ≥ intervalo abaixo do nosso último,
  "encerrada" só na 2ª leitura, 🔑 sessão caiu = aviso sem relogin, ⚠ fase desconhecida = aviso, batimento ≤ 5 s → robo_sessoes.atualizado_em.
- Rollback: git revert do commit desta etapa.

## BLL — Etapa E: simulador e ensaio (12/12/2026)
- testes/apoio/simulador-bll.js: sala BLL HIPOTÉTICA (lotes, modal, Efetuar, captcha, aviso/toast, recusa, logout, fases, 4 casas, nome mascarado/abreviado, concorrentes).
- testes/bll-ensaio.test.js: 1º manual aprende o apelido; automático sem apelido não lança; automático x 2 concorrentes até o piso
  (nunca abaixo do piso, nunca cobre a si mesmo, nenhum lance repetido, termina em 1º); captcha = ❓ sem 2º clique; fechada pede confirmação.
- worker/bll-lance.js: decidirAutomaticoBll (estratégia conservadora: piso, teto, decremento ≥ intervalo, só cobre quando perde o 1º, fechada = sua confirmação).
- Achados: F01–F07, F10, F12, F13, C1, C3, C6–C8 CORRIGIDOS; F04/F09/C4 parcial; F08 (cronômetro) e C5 (textos aguardando) PENDENTE de captura; C2 (robô do PC) = Etapa C.

## BLL — trava do servidor ROBO_BLL_SERVIDOR (12/12/2026)
- Padrão 0: o servidor NUNCA abre navegador nem loga na BLL (sessão SOMBRA/leitura/lances, "Testar login", envio de proposta, vigia).
  Código: worker/bll-flags.js (travaSessaoBll, 1ª linha) e worker/adaptadores/BllAdapter.js (abrir/login → travaServidor). Teste: testes/bll-flags.test.js.
- Leitura e lance da BLL só pelo robô do PC (Chrome da pessoa). Rollback: ROBO_BLL_SERVIDOR=1 no Render (volta a permitir login do servidor).

## BLL — Etapa C: robô do PC 1.7.0 (12/12/2026)
- worker/adaptadores/BllPcAdapter.js: aba da BLL no Chrome do robô (CDP), sem abrir navegador nem digitar senha; lance só com BLL_LANCE=1, automático só com BLL_AUTO=1;
  🧩 captcha visível = avisa, espera a pessoa e decide pela releitura (sem 2º clique).
- worker/robo-local-bll.js + robo-local.js (modoBll): leitura a cada 5 s → /api/robo-local/leitura; lance com confirmação digitado na janela (regra única validarLanceManual,
  piso/teto do item), fechada = 2 confirmações, "auto" só após o 1º lance provado, "p" = PARAR; PARAR TUDO do LicitaHub chega na resposta da leitura (parar:true); MODO_CAPTURA=1 = captura sanitizada.
- Servidor: PORTAIS_ROBO_LOCAL inclui 'bll' (lance BLL pelo LicitaHub segue travado: ROBO_BLL_LANCE=0 + etapa leitura); /api/robo-local/sessao manda piso/teto/decremento (BLL);
  PonteLocalAdapter: batimento de 5 s (BLL) e pararPedido no PARAR TUDO.
- worker/ensaio-bll.js (exe: `LicitaHub-Robo.exe ensaio-bll`): 12/12 cenários no simulador HIPOTÉTICO, 0 lances reais.
- VERSAO_ROBO_LOCAL 1.7.0 (VERSAO_MINIMA* intactas). LINK_DOWNLOAD continua 1.6.1 até o upload do zip 1.7.0.
- Rollback: servidor = git revert deste commit; PC = voltar para o exe 1.6.1 (BLL some do robô local).

## 1.7.1 — proposta da BLL pelo LicitaHub (12/12/2026)
- Flag no PC `BLL_PROPOSTA` (padrão 0). Tarefa `pr_` com `portal:'bll'` (`src/api/proposta-local.js`): o robô só preenche (`worker/bll-proposta-pc.js`), nunca clica Salvar/ME-EPP/declarações; servidor recusa `salvando`/`concluido`/confirmar para tarefa BLL; evento novo `conferido`.
- Ensaio `ensaio-proposta-bll` (tela simulada, Chrome sem rede). Anexos: PENDENTE (seletor não mapeado).
- Zip 1.7.1 sha256 `7c78b1b3c668022ebf15e4f153bfc1e46afed78457cd57021fe6c45702113a76`. Rollback: LINK_DOWNLOAD e links do site para 1.7.0; código em 2ceccf1.
- 1.7.2: anexos (captura dos campos de arquivo; anexa só com 1 campo reconhecido + "s" na janela; confere nome/tamanho e a lista da tela) e lotes condicionais (`lotes` na tarefa BLL). Zip sha256 `f82958a4d1aded1cf8bbb0b279d15a09f3363b01aaba20471022709888451598`. Rollback: links para 1.7.1 / commit edadef1.
<<<<<<< HEAD
=======

## Enviar proposta com 1 clique (BLL) · 14/12/2026 · **pronta em simulação, DESLIGADA**
O cliente confere e confirma no LicitaHub; o robô do PC salva na BLL. Nada vai ao ar antes de 16/12 12:00 (disputa de Riversul 16/12 09:00).

- **Flags (padrão seguro = 0):** servidor `ROBO_BLL_ENVIO=1` (Render) · PC `BLL_ENVIO_AUTOMATICO=1` (Prompt, antes de abrir o robô). Com qualquer uma em 0 o fluxo é o de sempre (robô preenche, pessoa salva).
- **Termo:** 1 vez por empresa, guardado em `robo_acoes` (append-only: `termo_envio_aceito` / `termo_envio_revogado`, com usuário, empresa, data/hora, IP, versão `v1-2026-12-14`). Sem migração. Revogar a qualquer hora no próprio modal.
- **Declarações:** o robô lê na tela da BLL o texto exato de cada caixa marcável (fora das linhas dos lotes) e o texto da confirmação do Salvar. Catálogo fechado (`worker/bll-envio.js`): ME/EPP (LC 123) e "Ao salvar ... habilitação e conformidade". Qualquer outra → bloqueia ("esta declaração precisa ser feita no portal").
- **Comando:** `POST /api/propostas/:id/local/enviar-bll` (2º clique "Confirmo o envio") gera comando HMAC com a chave da tarefa, válido 2 min, 1 uso, com processo (param1), empresa, lotes/valores/marca/modelo e declarações. O PC confere assinatura, validade, uso único, tela do processo certo, BLL logada, sem captcha, valores iguais → marca só as confirmadas → Salvar 1× (id registrado ANTES do clique) → Sim → "Proposta Salva" + foto. Timeout → relê (F5) e prova pela releitura; NUNCA 2º Salvar.
- **Sessão BLL:** o robô manda `sessao {logado, captcha}` a cada 2 s; a tela mostra "conectada" / "expirou — entre de novo" + botão "Abrir login da BLL" (traz a janela do robô para a frente; senha e captcha são da pessoa).
- **Auditoria:** `proposta_bll_envio_confirmado`, `proposta_bll_envio_resultado` (sem a foto) em `robo_acoes`.
- **Exe 1.8.0** (não publicado): ensaios `ensaio-envio-bll` 11/11, `ensaio-proposta-bll` 7/7, `ensaio-bll` 12/12, `ensaio` 8/8, 0 cliques em portal real. Corrige o exe com Playwright 1.66 (package.json/browsers.json embutidos no build). zip sha256 `b147584d9260578b733bd64a4110a74d0f561f47f2c03c8e98b4e38ac82aa550`.
- **Testes:** 662 (eram 646): `testes/bll-envio.test.js` (16).
- **Rollback:** `ROBO_BLL_ENVIO=0` no Render (desliga na hora, sem deploy) e/ou não usar `BLL_ENVIO_AUTOMATICO`. Código: reverter o commit; o link do exe (`LINK_DOWNLOAD`) continua no 1.7.2 até a publicação.

## Robô 1.8.1 · 14/12/2026 · **pronto no PC, NÃO publicado** (publicação: [PUBLICAR-1.8.1.md](PUBLICAR-1.8.1.md), depois de 16/12 12:00)
- **Sem Prompt:** o programa recebe as opções do LicitaHub (`opcoes` em /api/robo-local/tarefa e /api/robo-local/sessao): BLL_PROPOSTA, BLL_ENVIO_AUTOMATICO, BLL_LANCE, BLL_AUTO, LANCE_MANUAL_V3, MODO_CAPTURA. O servidor manda (flag do servidor em 0 = desligado no PC); "set X=0" no PC ainda desliga.
- **Sem chave:** com ROBO_PAREAMENTO=1, o exe aberto com dois cliques mostra um código de 6 letras (10 min); a pessoa digita em "Conectar robô" (proposta BLL ou item do robô) e o servidor entrega a chave direto ao programa (`src/api/robo-conexao.js`, rota /api/conectar-robo). Com a flag em 0 tudo segue como antes.
- **Atalho** "LicitaHub Robô" na Área de Trabalho na 1ª abertura do exe. Textos do programa mais simples.
- **Tela do robô:** BLL agora conecta pelo robô do PC (o servidor não entra na BLL).
- **Testes:** 669 (eram 662) · exe 1.8.1: envio 11/11, proposta 7/7, BLL 12/12, ensaio Compras.gov (SOMBRA + lances + V3 8/8), 0 cliques/lances reais. zip sha256 `b9446d0fa2b79b23c36f0008720df35434a6bad97981ccbfbd7bbab3ababb970`.
- **Rollback:** ROBO_PAREAMENTO=0 e ROBO_BLL_ENVIO=0 no Render; link volta para 1.7.2.

## Conformidade legal (14/12/2026) — só local, sem deploy
Flags novas (padrão seguro) e rollback:
- `CONSENTIMENTO_COOKIES` (padrão ligado). Rollback: `CONSENTIMENTO_COOKIES=0` → banner some e NADA opcional carrega.
- `CABECALHOS_SEGURANCA` (padrão ligado: X-Frame-Options, HSTS só no Render, CSP só-relatar). Rollback: `CABECALHOS_SEGURANCA=0`.
- `CSP_MODO=aplicar` (padrão desligado; preparado, ligar só após conferir no ar — passo a passo em docs/conformidade/DEPLOY-CONFORMIDADE.md). Rollback: apagar a variável.
- Exclusão de conta preserva aceites desvinculados (migração, trigger anonimizar_consentimentos). Rollback no fim do SQL.
- `META_PIXEL_ID` (padrão vazio = sem pixel). Rollback: apagar.
- Migração `supabase/conformidade/2026-12-14-consentimentos.sql` NÃO aplicada; rollback no fim do arquivo.
- Termos versão `2026-12-14`: quem já tem conta aceita de novo no próximo login (nunca com robô ativo). Rollback: voltar `VERSAO_TERMOS_ATUAL` em src/api/app.js.
- Páginas: /privacidade /termos /cookies /exclusao-de-dados /cancelamento. Regerar: `node scripts/gerar-paginas-legais.js`. Prints: `node scripts/prints-conformidade.js`.

## Vigia do Chat (19/12/2026): código só no branch `feat/vigia-chat`, sem deploy; migração aplicada
Lê o chat (somente leitura) e avisa por tela, Telegram e e-mail. Relatório: [docs/vigia-chat/RELATORIO.md](../vigia-chat/RELATORIO.md).
- `VIGIA_CHAT` (padrão desligado: sem rotas, relógios ou consultas). Além dela, cada organização precisa de `vigia_config.ligado = true`. Rollback: `VIGIA_CHAT=0`.
- `VIGIA_CHAT_IA` (padrão desligado). Rollback: apagar.
- `TELEGRAM_BOT_TOKEN` e `TELEGRAM_BOT_NOME` (sem elas, Telegram = "pendente"). Rollback: apagar.
- Migração `supabase/vigia-chat/2026-12-19-vigia-chat.sql` APLICADA em 19/12/2026 (7 tabelas novas, vazias). Tarefa de apagar desligada até haver backup (plano Pro). Rollback: `2026-12-19-vigia-chat-rollback.sql`.
- Conferir: `node scripts/simular-vigia-chat.js`, `node scripts/medir-vigia-chat.js`, `node scripts/prints-vigia-chat.js`.

## Páginas HTML lentas (19/12/2026): no ar, commit ff79464 (de cerca de 6,3 s para cerca de 0,5 s por página)
O servidor trocava textos da página, mas mantinha o `content-length` antigo; o navegador esperava bytes inexistentes (cerca de 6 s por página em produção). Correção em `src/api/site.js`. Rollback: reverter o commit.
