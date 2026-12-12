# Auditoria do código da BLL (caminho de lance que nunca rodou)

Data: 12/12/2026. **Somente leitura**: sem mudança de produção, sem deploy, sem Render, banco só SELECT, sem BLL logada, sem lance.

Base: diagnóstico 9b83a18 (`RELATORIO.md`). Rótulos: **[FATO]** (arquivo:linha ou teste), **[INFERÊNCIA]**, **[HIPÓTESE]**.

Testes de caracterização novos:
- `testes/bll-auditoria.test.js`: F01–F13, com navegador **falso e hipotético**, não é captura da BLL;
- o diagnóstico anterior já tinha C1–C8.

Suíte: **582 → 595 testes, 0 falhas**.

---

## PARTE 1 — Inventário

### Arquivos e funções

| Arquivo | Função / trecho | Papel |
|---|---|---|
| `worker/adaptadores/BllAdapter.js` | `teclasDaSenha` :28 | senha → botões do teclado virtual |
| | `escolherPerfilBll` :44, `escolherPerfil` :251 | perfil OPERADOR × representante |
| | `lerLotesBll` :60, `salaDoLote` :77, `lerLotesNaPagina` :117 | lista de lotes → foto da sala |
| | `lerRankingBll` :100, `lerRankingNaPagina` :108, `mesmaEmpresa` :93 | ranking do modal e "nosso" por nome |
| | `salaAindaFechada` :172 | sala antes da hora |
| | `login` :196, `esperarLogin` :234 | login com o cofre |
| | `joinAuctionRoom` :275 | acha o processo em /Proposal/ProposalSearch e abre a sala |
| | `conferirConta` :311 | CNPJ pela linha do perfil |
| | `recarregarSeTravou` :332, `lerSala` :344, `watchBids` :419 | leitura por polling |
| | `placeBid` :368-416 | **o lance** |
| | `irPara` :475, `pararSeCaptcha` :659 | navegação; captcha só no login |
| `worker/adaptadores/playwright.js` | `abrir` :221 (1 Chromium por sessão), `lerReais` :14, `reaisParaCampo` :22, `lerFase` :25, `criarDiferenciador` :68 | base herdada |
| `worker/adaptadores/seletores.js` | `SELETORES.bll` :78-200, `validado: true` :90, `conferido.sala/lance: null` :84-85 | mapa |
| `worker/adaptadores/index.js` | `CLASSES` :8 | registro |
| `worker/sessao.js` | `SalaReal.enviarAgora` :91-132, `SessaoReal` (início :222-262, `aoEvento` :421, `reconectar` :463-508, `registrarTentativa` :309, `lanceManual` :555) | travas e motor (comum) |
| `worker/gerenciador.js` | `iniciar` :167, `PORTAIS_ROBO_LOCAL` :12, `leaseV2Ligado` :85, `renovarLeases` :407, `reconciliarAoIniciar` :415, `emergenciaNasSessoes` :67 | sessões |
| `worker/fases.js` | `podeConectar` :67 | travas por etapa e credencial |
| `worker/leitura-confiavel.js` | `CADEIA_SELETORES` :18 (só `comprasnet`), `automaticoLiberado` :38-45, `lerValorBR` :52 | trava do automático |
| `worker/vigia-propostas.js` | vigia BLL :92-140 | login headless só leitura |
| `src/api/modo-real.js` | `POST /api/robo/sessoes` :200, `POST /api/robo/sessoes/:id/lance` :316, `/:id/:acao` :330, `/api/robo/emergencia` :300 | rotas |
| `src/servidor.js` | `criarGerenciador` :115 (só com `CREDENCIAIS_CHAVE`) | liga o modo real |
| `site/js/robo-regras.js` | catálogo `bll` :69-82 (tudo `confirmada: false`) | regras |
| `site/js/robo-portais.js` | :31, :69 (BLL "pronto") | tela |

**Tabelas:** `robo_sessoes`, `robo_itens`, `robo_eventos` (telemetria), `auction_live_bids`, `portal_credentials` (cofre), `robo_acoes`, `empresas`, `robo_historico`.

**Variáveis de ambiente:**
- `CREDENCIAIS_CHAVE` (liga cofre e modo real);
- `ROBO_REAL_HEADLESS`, `ROBO_REAL_CHROMIUM`, `ROBO_REAL_MAX_SESSOES(_SERVIDOR)`;
- `ROBO_REAL_CAUTELA`, `ROBO_LIMITE_INICIAL`, `ROBO_SESSOES_INICIAIS`;
- `ROBO_EXECUTOR_V2` (=1), `ROBO_LEASE_V2` (=1), `ROBO_LANCE_MANUAL_V3` (só o limite de 20/min).

Não têm efeito na BLL: `LANCE_MANUAL_V3`, `ROBO_PUSH`, `MODO_CAPTURA`, `ROBO_LEITURA_V2`, `ROBO_LOCAL_LANCES`.

### Fluxo completo

| # | Passo | Código | Situação |
|---|---|---|---|
| 1 | Criar sessão (`POST /api/robo/sessoes`) | `modo-real.js:200-212` → `gerenciador.iniciar` | existe; **nunca rodou para a BLL** (0 sessões) |
| 2 | Abrir o Chrome no Render | `playwright.js:221-238` | existe; testado ao vivo só pelo "Testar login" e pelo vigia |
| 3 | Login com o cofre (teclado virtual, perfil) | `BllAdapter.js:196-263` | existe; **conferido ao vivo** em 03/12 ("Login OK") |
| 4 | Achar o processo e o lote | `BllAdapter.js:286-304` | existe; nunca testado em sessão |
| 5 | Entrar na sala | `irPara(... sala.pronta)` :295 | lista de lotes vista ao vivo em 02/12 (só AGUARDANDO) |
| 6 | Ler o estado | `lerSala` :344, `watchBids` :419 | testado só com mock |
| 7 | Decidir o lance | motor comum (`sessao.js`) | testado no Compras.gov; na BLL, só mock |
| 8 | Abrir o modal do lote | `placeBid` :380 | **nunca testado; seletor hipotético** |
| 9 | Digitar | :390-396 | nunca testado |
| 10 | Clicar em Efetuar | :397 | nunca testado |
| 11 | reCAPTCHA | — | **não existe tratamento** |
| 12 | Confirmar | :398-402 (campo vazio / modal) | nunca testado; mock em F01/F02 |
| 13 | Reler | :405-409 | nunca testado |
| 14 | Registrar | `registrarTentativa` (sessao.js:309) | comum; ignora `conferido` |

---

## PARTE 2 — Revisão linha a linha

### 1. Seletores
- [FATO] `seletores.js:90` tem `validado: true`, mas `conferido.sala` e `conferido.lance` estão `null` (:84-85). O modal (`#Value`, `#PerformBidBtn`, `#BatchAndProcess`, `#Ranking`, `#errorModal`, `#infoModal`) **não aparece em nenhuma captura** (diagnóstico, Parte 3). Tudo é **HIPÓTESE**.
- [FATO] `placeBid` não usa `localizar()`, que tem checagem de "único e visível" e plano B (`playwright.js:169-188`). Usa `p.locator(...).first()` (:378, :380, :385, :397). Com dois elementos iguais, clica no primeiro sem avisar.
- [FATO] :380 monta `` `tr#row${lote} ${s.abrirLote}` `` sem escapar o lote.
- [FATO] :349 procura a aba "TODOS" por texto em `'a, button, li'`.
- [FATO] `#CurrentStatusName` e `#BatchNumber` se repetem em cada linha (ids duplicados). A leitura funciona porque usa `tr.querySelector` (:118), mas é frágil.

### 2. Esperas
- [FATO] :352 tem `waitForTimeout(1500)` fixo depois de clicar em TODOS, e isso a cada leitura em que o lote não aparece.
- [FATO] :381 espera 15 s o campo aparecer.
- [FATO] :398-402 espera 15 s a resposta; a validade do comando manual também é 15 s, sem folga.
- [FATO] :287 e :465 esperam 60 s em `.catch(() => {})`: se der tempo, o código segue mesmo assim.
- [FATO] `watchBids` lê por polling a cada `intervaloSegurancaMs` (5 s, `playwright.js:155`), sem MutationObserver. A reação pode demorar até 5 s mais a leitura.
- [FATO] **Corrida:** o ciclo do `watchBids` e o `placeBid` usam a mesma página sem trava. Os dois podem chamar `recarregarSeTravou` (reload) e o clique em TODOS ao mesmo tempo. O F10 mostra o reload dentro da preparação do lance.

### 3. Erros
- [FATO] **Erro vira sucesso.** `placeBid` devolve `{ conferido: false }` quando o campo esvaziou mas o nosso lance não apareceu (:403-410). `SalaReal.enviarAgora` ignora esse retorno (`sessao.js:123`), e a telemetria grava "lance aceito pelo portal" (F02).
- [HIPÓTESE] Se a página da BLL esvazia o `#Value` **antes** do POST (por exemplo, enquanto espera o token do reCAPTCHA), o robô declara "ok" mesmo que o portal recuse depois.
- [FATO] Um "tempo" (:414) vira `codigo 'lance'`, que a sala marca como **recuperável** (`sessao.js:127`). O motor decide de novo e pode **reenviar** (F01).
- [FATO] `lerSala` engole o erro do ranking com `.catch(() => [])` (:358). `fecharAvisos` engole tudo (:268).

### 4. Idempotência
- [FATO] **Não há chave de idempotência.** O mesmo valor pode ser clicado duas vezes (F01: 2 cliques).
- [FATO] A releitura (:406) aceita **qualquer** lance nosso com valor ≤ ao pedido. Um lance nosso antigo e mais baixo "confirma" um envio que não saiu.
- [INFERÊNCIA] Se a BLL aceitar o lance depois dos 15 s, o reenvio gera **lance duplicado** ou um 2º lance mais baixo.

### 5. Valores
- [FATO] `lerReais('R$ 1.234')` dá **1,23** (F05).
- [FATO] 4 casas são arredondadas para 2 (`lerReais('1,2345') = 1.23`; `reaisParaCampo` com 2 casas, C7).
- [FATO] Existe um parser estrito, `lerValorBR` (`leitura-confiavel.js:52`), mas a BLL não o usa (F13).
- [FATO] As comparações são em centavos inteiros (:393, `sessao.js:101-104`); o arredondamento por float é aceitável.
- [INFERÊNCIA] O "Tipo de Lance (UNITÁRIO)" visto à mão sugere valor unitário. Total e desconto: PENDENTE; o código assume unitário (`base.js`).

### 6. Regras

| Regra | Onde é checada | Dá para burlar? |
|---|---|---|
| Piso | `sessao.js:558` (manual), `:103` (sala) | não |
| Teto | `sessao.js:103` | não |
| Intervalo mínimo | **em lugar nenhum na BLL** (C4); `aplicarIntervalo` só roda se `inicial.intervaloMinimo` existir (`sessao.js:257`) | passo menor que o do portal sai |
| Lance intermediário / cobrir o melhor | não há V3 (C1) | o manual aceita qualquer valor entre piso e teto |
| Fase | `placeBid` :377 (`aberta/prorrogacao/desempate`) | fase fechada vira "encerrada" e **encerra a sessão** (C6, `sessao.js:436`) |
| Lance fechado | não existe | — |
| Limite por minuto | `sessao.js:106-120` (executorV2) | ok |

### 7. Identidade ("nosso")
- [FATO] Na **lista**, o nosso lance aparece como concorrente: F03 dá `nosso:false` com `autor` = nossa razão social.
- [FATO] O evento chega a `aoEvento` (`sessao.js:440-453`), que atualiza `melhor` e empurra para o motor como concorrente. **Risco de cobrir a si mesmo**, lance após lance, até o piso.
- [FATO] O mesmo acontece na reconexão: `sessao.js:488` registra como concorrente todo lance com `!l.nosso`.
- [FATO] No **ranking** do modal, o nome tem de bater exatamente, ignorando só os sufixos (F04). Abreviado ou "Licitante N" conta como concorrente.
- [INFERÊNCIA] Em pregões, o sistema costuma **não identificar o autor dos lances** durante a disputa (regra de sigilo do pregão federal; aplicação à BLL PENDENTE). O próprio id `#WinnerBidderId` sugere um código, não um nome. Se for assim, **o "nosso" nunca é reconhecido**.

### 8. Fases e tempo
- [FATO] `fimEm` é sempre `null` (:83) e nunca há evento "tempo" (F08). O motor fica cego para a prorrogação e o fim.
- [FATO] O aleatório não está mapeado e vira `null`: o lance é barrado localmente (F11). [HIPÓTESE] Texto real PENDENTE.
- [FATO] A fase fechada, se o texto contiver "fechad", vira `encerrada` e a sessão termina (C6).

### 9. Sessão BLL
- [FATO] **Logout antes da hora** parece "sala ainda fechada": a lista fica vazia, `disputaEm` está no futuro e o robô espera calado (F09).
- [FATO] **Logout depois da hora:** 3 falhas viram queda e o robô reconecta com **novo login completo** (`sessao.js:478-485`), até 5 vezes (`maxReconexoes = 5`, :158). [HIPÓTESE] Logins repetidos no teclado virtual podem bloquear a conta.
- [FATO] **F5 automático** quando `#spnPushAlert` aparece (:332), autorizado pelo responsável em 02/12. Ele fecha o modal, e sem modal volta o problema do item 7.
- [FATO] Popup e aviso: só `.modal.show [data-dismiss]` (:268). [HIPÓTESE] Um toast cobrindo o botão não é tratado.
- [FATO] Outra aba: não é tratada; o robô usa uma página só.
- [FATO] BLL lenta: `irPara` tenta 3 vezes com 60 s cada (:475-492). São até 3 min só para abrir a sala.

### 10. Chrome no Render
- [FATO] É **1 Chromium por sessão** (`playwright.js:228`), com até 60 sessões por servidor (`config.js:121`). O vigia de propostas e o navegador remoto abrem outros.
- [INFERÊNCIA] Cada Chromium usa ~150–300 MB, então poucas sessões esgotam a memória do plano atual (não consultei o plano, por regra).
- [FATO] Se o serviço reiniciar durante o pregão, a sessão morre e vira "órfã/erro" no próximo boot (`gerenciador.js:415-440`). **Não reconecta sozinha**: a pessoa precisa conectar de novo.
- [FATO] Um Chrome travado vira queda (`crash`/`disconnected` só no `watchBids` base, que a BLL **sobrescreve** em :419 sem esses ouvintes). [INFERÊNCIA] Na BLL, um Chrome zumbi só é percebido pelas 3 falhas de leitura.
- [FATO] Cada sessão tem o seu `newContext`: os clientes não se misturam.

### 11. Segurança
- [FATO] O login sai do cofre por `cofre.decifrar` (`gerenciador.js:129-130`) e fica na memória do adaptador.
- [FATO] **Vazamento:** `teclasDaSenha` (:35) põe um **dígito da senha** na mensagem de erro, e essa mensagem vai para a tela, o log e `robo_eventos` (F07).
- [FATO] `capturar()` (:495) tira foto da tela só no fluxo de proposta, não no de lance.
- [FATO] **Quem pode dar lance:** qualquer membro da organização (`sessaoDoMembro`, `modo-real.js:318`), não só quem criou a sessão.
- [FATO] O lease é checado na criação (`gerenciador.js:176-182`), não no lance.

### 12. Concorrência
- [FATO] O lease V2 evita **criar** uma 2ª sessão do mesmo item em outro servidor enquanto o lease está vivo.
- [FATO] **Não há fencing no `placeBid`.** [INFERÊNCIA] Um servidor congelado que volta depois de o lease vencer e de outra sessão ser criada pode dar lance junto com ela. Isso é raro, mas existe.
- [FATO] Dentro do mesmo servidor, `filaEnvio` serializa os lances (`sessao.js:76-89`). Leitura e lance, porém, **não** são serializados (item 2).

### 13. Observabilidade
- [FATO] `registrarTentativa` grava decisão, valor, latência, categoria e resposta bruta.
- [FATO] **Não grava** a fase lida no momento do envio, se o lance foi `conferido`, nem uma foto da tela no erro de lance.
- [INFERÊNCIA] Com isso, um "aceito" falso não pode ser distinguido de um aceito de verdade depois do fato.

### 14. Código morto e incoerências
- [FATO] `SELETORES.bll.lance.sucessoCampoVazio`, `lance.area`, `sala.ranking`, `sala.identificacao` e `sala.abrirMensagens` não são usados pelo `BllAdapter`.
- [FATO] `PonteLocalAdapter`, `leitura-confiavel` (cadeia, `lerValorBR`) e `lance-regras` não são usados pela BLL.
- [FATO] `site/js/robo-portais.js:69` mostra a BLL como **"pronto"**, mas `conferido.lance` está `null`.
- [FATO] `placeBid` usa `this.loteAlvo ?? '1'` (:373), enquanto `salaDoLote(lotes, null)` usa `lotes[0]` (:79). Uma sessão sem lote mira o lote "1" no lance e o 1º da tela na leitura.
- [FATO] **Incoerência grave:** a trava do automático (`leitura-confiavel.js:40`) **libera** portais sem cadeia. A BLL passa (F12) e o Compras.gov é bloqueado.

---

## PARTE 3 — reCAPTCHA e arquitetura

**Onde aparece:**
- [FATO] A página da sala carrega o reCAPTCHA invisível (`grecaptcha.render`, captura de 02/12).
- [FATO] Segundo o mapa (`seletores.js`, comentário de `lance`, lido à mão e sem arquivo), `ExecPerformBid()` pede um token reCAPTCHA v3 antes do POST `PerformBid`.
- [FATO] O botão do modal também passa por `doAction(..., true)`.
- [FATO] O código só checa captcha no login (`pararSeCaptcha`, :206, :220). No lance não há checagem.

**O que acontece hoje se o reCAPTCHA barrar:**
1. [INFERÊNCIA] Sem desafio visível, com token de nota baixa: o portal recusa e mostra (talvez) `#errorModal`. O robô registra "recusado" com a mensagem e o motor **tenta de novo** (recuperável).
2. [INFERÊNCIA] Com desafio visível: nenhum dos 3 sinais aparece, dá tempo em 15 s, o erro é recuperável e há **nova tentativa** (F01). Não para e não avisa que é captcha.
3. [HIPÓTESE] O campo esvazia antes do token: "ok" falso (F02).

**Caminhos legítimos (sem contornar nada):**

| | (a) Chrome do Render | (b) Robô do PC, Chrome do usuário, lance com confirmação | (c) Assistido puro |
|---|---|---|---|
| Como | headless no servidor; se aparecer desafio, PARAR e avisar | o robô prepara valor e regras; a pessoa confirma e resolve o desafio, se aparecer | o LicitaHub mostra valor e regras; a pessoa clica na BLL |
| Esforço | baixo/médio (detectar desafio e travar) | **alto** (adaptador BLL no PC, sala simulada, pareamento) | baixo |
| Reaproveitamento | V3, fases e captura em parte | **quase tudo**: V3, fases, overlays, push/SSE, captura, pré-voo, lease, pareamento | V3 como "calculadora" |
| Risco operacional | **alto**: nota baixa em IP de datacenter, sem quem resolva o desafio; risco de bloqueio da conta | médio: depende do PC ligado; o login é da pessoa | baixo: velocidade humana |
| Termos da BLL (PENDENTE de leitura) | o mais arriscado: automação de servidor com login guardado | mais próximo do uso normal, com navegador e login da pessoa | conforme |
| Velocidade | rápida, se passar | rápida (≤ 3 s como no Compras.gov), mais o tempo do desafio | lenta |

**Recomendação: (b), com (c) como degrau inicial.**
- O (b) é a mesma arquitetura que já funcionou no Compras.gov, então reaproveita a maior parte do trabalho.
- No (b), o reCAPTCHA roda como foi feito para rodar: navegador real, pessoa real, login dela. Se aparecer um desafio, quem resolve é ela.
- O (a) depende de o anti-robô "deixar passar". Isso não se controla de forma legítima e expõe a conta.
- O (c) dá para usar já no 1º pregão BLL, enquanto o (b) é feito.

---

## PARTE 5 — Risco imediato

**Se alguém criar hoje uma sessão BLL** (modo `lances`, com credencial `credencial_ok`, empresa e piso confirmado):

1. `podeConectar` libera (etapa `lances`), e a trava do automático **também libera** (F12). O modo **AUTOMÁTICO** fica disponível, ao contrário do Compras.gov.
2. Login no Render; a sala é achada pelo processo.
3. O motor lê só a lista: melhor lance sem dono e sem cronômetro.
4. No 1º lance, o modal é aberto com seletores **hipotéticos**:
   - se o seletor falhar: erro recuperável e novas tentativas a cada decisão;
   - se der certo e o portal aceitar: a lista passa a mostrar **a nossa empresa como 1º colocado**, o robô a trata como concorrente (F03) e **cobre o próprio lance**, passo a passo, até o piso;
   - se o reCAPTCHA barrar: tempo e **reenvio** (F01).
5. Uma etapa com "fechad" no texto encerra a sessão no fim da disputa (C6).

**O que desligaria com segurança (só apontado, NADA foi mudado):**

| Opção | Efeito | Observação |
|---|---|---|
| `SELETORES.bll.validado: false` e `etapa: 'leitura'` (`seletores.js:88-92`) | bloqueia todo lance BLL (`placeBid` :369 e `podeConectar`); SOMBRA continua | **recomendado**; exige commit e deploy fora de pregão |
| Incluir `bll` em `CADEIA_SELETORES` como `PENDENTE_CAPTURA` | bloqueia só o automático | mantém o lance com confirmação, que também tem os riscos F01–F04 |
| Operacional: não criar item nem sessão BLL até a Etapa A | nenhum código muda | já é o estado atual (0 itens) |
| Remover `CREDENCIAIS_CHAVE` | desliga **todo** o modo real | **não usar**: derruba o Compras.gov |

Não existe hoje uma variável de ambiente que desligue só a BLL.

---

## PARTE 6 — Resultado

### Tabela de falhas

| # | Arquivo:linha | Descrição | Cenário de falha | Gravidade | Teste |
|---|---|---|---|---|---|
| 1 | `leitura-confiavel.js:40` | o automático é liberado para portal sem cadeia | sessão BLL automática → robô dá lances sozinho com seletores hipotéticos | **P0** | F12 |
| 2 | `BllAdapter.js:60-84`, `sessao.js:440-453, 488` | o nosso lance na lista conta como concorrente | após o nosso lance → robô cobre a si mesmo até o piso | **P0** | F03, C3 |
| 3 | `BllAdapter.js:100-105` | "nosso" no ranking só por nome exato | nome abreviado ou anônimo → idem | **P0** | F04 |
| 4 | `BllAdapter.js:398-415`, `sessao.js:127` | tempo de 15 s vira erro recuperável e reenvio | captcha ou BLL lenta e aceite tardio → **lance duplicado** | **P0** | F01 |
| 5 | `BllAdapter.js:403-410`, `sessao.js:123` | `conferido:false` vira "aceito" | campo esvaziou sem lance → registrado como enviado; motor acha que está na frente | **P0** | F02 |
| 6 | `BllAdapter.js:406` | releitura aceita qualquer lance nosso ≤ valor | lance antigo "confirma" um envio que falhou | **P0** | (código) |
| 7 | `seletores.js:84-90` | `validado:true` sem lance conferido | 1º lance real é às cegas | **P0** | C8 |
| 8 | `playwright.js:14-19` | "1.234" lido como 1,23 | melhor lance lido errado → decisão errada | P0/P1 | F05 |
| 9 | `BllAdapter.js` (sem leitura) | intervalo mínimo não lido | passo menor → recusa | P1 | C4 |
| 10 | `BllAdapter.js:83` | sem cronômetro | motor cego na prorrogação e no fim | P1 | F08 |
| 11 | `seletores.js` `sala.fases` | fechada vira encerrada; aleatório vira null | sessão encerra no fim; lance barrado no aleatório | P1 | C6, F11 |
| 12 | `BllAdapter.js:376` | lote "01" ≠ "1" | lance não sai | P1 | F06 |
| 13 | `BllAdapter.js:373, 79` | sem lote: lance mira "1", leitura mira o 1º da tela | lote errado na leitura | P1 | (código) |
| 14 | `BllAdapter.js:332-353, 419` | leitura e lance na mesma página sem trava; F5 dentro do lance | reload no meio do lance → tempo → reenvio | P1 | F10 |
| 15 | `BllAdapter.js:172-186` | logout antes da hora parece "sala fechada" | robô espera calado e perde a abertura | P1 | F09 |
| 16 | `sessao.js:478-485` | reconexão faz até 5 logins | possível bloqueio da conta | P1 | (código) |
| 17 | `BllAdapter.js:419` | `watchBids` da BLL sem ouvintes de crash e disconnect | Chrome zumbi só aparece depois de 3 falhas | P1 | (código) |
| 18 | `playwright.js:228` | 1 Chromium por sessão no Render | falta de memória com várias sessões | P1 | — |
| 19 | `BllAdapter.js` (sem tratamento) | captcha no lance não é detectado | tempo e reenvio, sem aviso de "captcha" | P1 | F01 |
| 20 | `BllAdapter.js:35` | dígito da senha na mensagem de erro | vaza para tela, log e eventos | P2 (seg.) | F07 |
| 21 | `modo-real.js:318` | qualquer membro da organização dá lance na sessão de outro | operador indevido | P2 | (código) |
| 22 | `sessao.js:309-322` | telemetria sem `conferido`, fase no envio e foto | impossível reconstruir um aceito falso | P2 | — |
| 23 | `BllAdapter.js:378-397` | `.first()` sem checar se é único e visível | clique no elemento errado | P2 | (código) |
| 24 | `BllAdapter.js:352` | espera fixa de 1,5 s a cada leitura | atraso | P2 | — |
| 25 | `site/js/robo-portais.js:69` | BLL "pronto" na tela | a pessoa confia num caminho não testado | P2 | — |
| 26 | `BllAdapter.js` × `leitura-confiavel.js:52` | não usa o parser estrito | idem #8 | P2 | F13 |

### O que só se descobre com captura ao vivo (SOMBRA, sem lance)

- HTML do modal do lote: campo, botão, `#BatchAndProcess` (intervalo, tipo de lance), `#Ranking` com a disputa aberta. **Como o nosso lance aparece** (nome? "Você"? código?).
- O que `#WinnerBidderId` mostra durante a disputa.
- Textos de todas as fases: aberta, prorrogação, aleatório, fechada, encerrada.
- Onde fica o cronômetro.
- Mensagens de recusa e de aviso.
- Se o `#Value` esvazia antes ou depois do POST.
- Se aparece desafio do reCAPTCHA para um usuário normal.

**O que você teria que fazer:**
1. Entrar na BLL no **seu** Chrome com o perfil OPERADOR.
2. Abrir a sala de um processo em que a SARAY tem proposta, no horário da disputa.
3. Abrir "Lances e informações do lote" sem clicar em Efetuar.
4. Deixar a gravação só de leitura (`npm run gravar -- bll sala`), que já existe e salva localmente, fora do Git.

### Plano de correção (só proposta)

| Etapa | O quê | Flag (padrão desligado) | Rollback |
|---|---|---|---|
| **0** | Travar já: `bll.validado:false`/`etapa:'leitura'` **ou** `bll` na cadeia como PENDENTE (bloqueia o automático) | — (mapa) | reverter o commit |
| **A** | Captura em SOMBRA (gravador, no PC) e fixtures sanitizadas | — | — |
| **B** | Leitura V2: "nosso" (pelo que a captura mostrar), `lerValorBR`, intervalo, cronômetro, fases via `normalizarFase` | `BLL_LEITURA_V2` | desligar a flag |
| **C** | Sala simulada da BLL + ensaio | — | — |
| **D** | Modo assistido (c): tela com valor e regras, a pessoa clica | `BLL_ASSISTIDO` | desligar |
| **E** | Adaptador BLL no robô do PC (b): pareamento, push, pré-voo, captura | `ROBO_LOCAL_BLL` / `LANCE_BLL_PC` | desligar; volta ao (d) |
| **F** | `placeBid` V3: idempotência por comando, `conferido` obrigatório, sem reenvio depois de "tempo", detecção de desafio (PARAR e avisar), trava leitura × lance | `BLL_LANCE_V3` | desligar |
| **G** | Correções de segurança e qualidade: dígito na mensagem, dono da sessão, telemetria completa, lote normalizado | — | reverter |
| **H** | Pregão BLL de valor baixo: SOMBRA → 1 lance com confirmação → critério de 100% | — | — |
