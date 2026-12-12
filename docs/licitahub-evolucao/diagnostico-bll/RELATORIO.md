# Diagnóstico — por que os lances não vão na BLL (BLL Compras)

Data: 12/12/2026. Estudo **somente leitura**: nenhum lance, nenhum clique em portal, nenhum deploy, nenhuma mudança em código de produção ou banco. Rótulos: **[FATO]** (arquivo:linha, teste, SELECT ou captura), **[INFERÊNCIA]**, **[HIPÓTESE]**, **PENDENTE**.

Testes de caracterização: `testes/bll-diagnostico.test.js` (C1–C8, 8/8 verdes).

---

## Conclusão em uma frase

[FATO] **Nenhum lance da BLL foi tentado pelo LicitaHub até hoje**: o banco não tem nenhuma sessão, item, evento ou lance da BLL. Portanto não há "recusa" a explicar. O que existe é um **caminho de lance nunca exercitado**. Esse caminho é **diferente** do Compras.gov (roda no servidor, não no PC) e não tem nenhuma das proteções novas. Ele também tem defeitos de leitura que, no primeiro uso real, impedem ou desviam o lance.

---

## PARTE 1 — Mapa do código da BLL

### Arquivos

| Peça | Onde | Observação |
|---|---|---|
| Adaptador | `worker/adaptadores/BllAdapter.js` (663 linhas) | Login com teclado virtual, perfil, sala, `placeBid`, `watchBids`, proposta |
| Seletores | `worker/adaptadores/seletores.js:78-200` (`SELETORES.bll`) | `validado: true` (:90), `conferido.sala: null`, `conferido.lance: null` (:84-85) |
| Leitura genérica | `worker/adaptadores/playwright.js` (`lerFase`, `lerReais`, `reaisParaCampo`) | |
| Registro | `worker/adaptadores/index.js:8` (`CLASSES = { bll, comprasnet }`) | |
| Sessão / motor | `worker/sessao.js` (`SalaReal.enviarAgora` :91-132, `lanceManual` :555-566) | Comum a todos os portais |
| Gerenciador | `worker/gerenciador.js:12` `PORTAIS_ROBO_LOCAL = ['comprasnet']`; :190 recusa robô local fora do Compras.gov | |
| Travas de conexão | `worker/fases.js:67-92` `podeConectar` | BLL `etapa: 'lances'` → liberado |
| Regras | `site/js/robo-regras.js:69-82` (catálogo `bll`) | Todas `confirmada: false` |
| Vigia de propostas | `worker/vigia-propostas.js` | Login BLL headless no servidor (só leitura) |
| Rotas | `src/api/modo-real.js` (as mesmas de todos os portais; não há rota própria da BLL) | |
| Testes | `testes/bll-sala.test.js`, `testes/bll-salvar-e-sala-fechada.test.js` (28 verdes), `testes/bll-diagnostico.test.js` (novo) | |
| Capturas | `worker/mapeamentos/bll/` (gitignored, local) | Ver Parte 3 |

### Caminho do lance

```
Tela LicitaHub ─► POST /api/robo/sessoes/:id/lance ─► gerenciador.lanceManual ─► SessaoReal.lanceManual
   (igual)                    (igual)                        (igual)                (igual: piso)
      │
      ▼
SalaReal.enviarAgora: sombra / modo / leituraOk / piso-teto / executorV2 (estado + limite/min)
   (igual)
      │
      ▼
BllAdapter.placeBid(valor)  ◄── DIFERENTE: roda NO SERVIDOR (Render), Playwright headless,
      │                          com a credencial do cofre. NÃO há comando, PC, push, lease de comando.
      │                          O 3º argumento { manual } é ignorado (assinatura de 1 parâmetro).
      ▼
lerSala() de novo → lote na lista? fase ∈ {aberta, prorrogacao, desempate}?   (diferente: sem V3)
      ▼
abre modal "Lances e informações do lote" (#ButtonBidAndInfo button)        (só BLL)
      ▼
confere "LOTE: n" em #BatchAndProcess → preenche #Value (2 casas) → confere  (diferente)
      ▼
clica #PerformBidBtn → portal pede token reCAPTCHA v3 e faz POST PerformBid   (só BLL)
      ▼
espera 15 s: #Value vazio (aceito) | #errorModal | #infoModal | tempo         (diferente)
      ▼
relê ranking do modal, procura linha com a nossa razão social                 (diferente)
```

| Passo | Compras.gov (pós-83) | BLL hoje |
|---|---|---|
| Tela → servidor → sessão | sim | **igual** |
| Comando para o PC (fila, token, validade 15 s) | sim | **não existe** (o servidor clica direto) |
| Push/SSE de comando | sim (flag) | **não existe** (não há PC) |
| Navegador | Chrome da pessoa (CDP 9333), login dela | **Chromium headless no Render**, login do cofre |
| Regra única `validarLanceManual` | sim (flags V3) | **não** [FATO C1] |
| Releitura e conferência | sim, com dupla leitura | releitura simples do ranking do modal |
| Confirmação | toast/aviso do portal + releitura | campo vazio / modal de erro |

### O que o Compras.gov tem e a BLL não tem

| Peça | Compras.gov | BLL | Evidência |
|---|---|---|---|
| `validarLanceManual` V3 | sim | **não** | [FATO] `BllAdapter.js` não importa `lance-regras` (teste C1) |
| Fases completas (aguardando, aberta, aleatório, prorrogação, fechada, encerrada, desconhecida) | sim (`normalizarFase`) | **parcial**: aberta, prorrogação, desempate, habilitação, encerrada, `null`. Não há `fechada`, aleatório nem desconhecida | [FATO] `seletores.js` `sala.fases`; teste C5/C6 |
| Toast/overlay do portal | `esperarSemToast`, `lerMensagensAgora` | só `#errorModal` / `#infoModal` / `fecharAvisos` | [FATO] `BllAdapter.js:398-415` |
| Reentrada 5–10 s | sim (`esperaReentradaMs`) | **não** (F5 só se `#spnPushAlert` aparecer) | [FATO] `BllAdapter.js:332-342` |
| Push/SSE | sim | **não se aplica** (sem PC) | [FATO] C2 |
| Lease/fencing | sim (sessão) | **sim para a sessão** (`ROBO_LEASE_V2` vale para todas) | [FATO] `gerenciador.js:176-182` |
| Dupla leitura | PC | **não** | [FATO] só em `PonteLocalAdapter` |
| PARAR TUDO / emergência | sim | **sim** (é na sessão, vale para todos) | [FATO] `gerenciador.js:67, 355` |
| Modo captura | sim (PC) | **não** (só o gravador manual `gravador-portal.js`) | [FATO] `captura-sala.js:74` é do robô do PC |
| Pré-voo ARMADO | sim (PC) | **não** | [INFERÊNCIA] o pré-voo vive no fluxo do robô local |
| Intervalo mínimo lido da sala | sim (`intervaloMinimo`) | **não** | [FATO] teste C4 |
| Cronômetro (`fimEm`) | sim | **não** (`fimEm: null`) | [FATO] `BllAdapter.js:83` |
| "Nosso" na lista | sim | **não** (só com o modal aberto) | [FATO] teste C3 |

### Flags

| Flag | Chega ao adaptador da BLL? |
|---|---|
| `ROBO_LANCE_MANUAL_V3` (servidor) | **Em parte.** [FATO] `sessao.js:112` a usa só para o limite de 20/min do manual. A validação V3 é do `PonteLocalAdapter`, que a BLL não usa. |
| `LANCE_MANUAL_V3` (PC) | **Não.** Ela é do `ComprasnetAdapter` no PC. |
| `ROBO_PUSH`, `LANCE_PUSH` | **Não se aplicam.** |
| `MODO_CAPTURA` | **Não.** É do robô do PC. |
| `ROBO_EXECUTOR_V2` (=1 no Render) | **Sim**, via `SalaReal` (estado + limite por minuto). |
| `ROBO_LEASE_V2` (=1) | **Sim** (lease da sessão). |
| `ROBO_LEITURA_V2` | **Não** (só `PonteLocalAdapter`). |

---

## PARTE 2 — Regras da BLL

[FATO] As buscas feitas em 12/12/2026 não acharam manual público do fornecedor nem termos de uso da BLL com regras de lance. O catálogo do projeto (`site/js/robo-regras.js:69-82`) marca tudo como **não confirmado**.

| Regra | O que se sabe | Fonte | Código hoje | Divergência |
|---|---|---|---|---|
| Modos de disputa | A Lei 14.133 prevê aberto e aberto-fechado (art. 56). Qual o edital usa: **PENDENTE** | Lei 14.133 art. 56 | catálogo `modo_disputa: 'aberto'` não confirmado | Etapa fechada sem tratamento (C6) |
| Intervalo mínimo | A sala mostra "Intervalo mínimo" em `#BatchAndProcess` [FATO, leitura de 02/12 citada em `seletores.js`; o HTML do modal **não foi salvo**]. Valor ou %: **PENDENTE** | `seletores.js` comentário de `dadosLote` | **não lido** (C4); usa o "Cobrir por" do item | Lance abaixo do intervalo seria recusado pelo portal |
| Lance intermediário | **PENDENTE** | — | `FASES_DE_LANCE_BLL` não distingue | — |
| Prorrogação | Aba "PRORROGAÇÃO AUTOMÁTICA" [FATO, comentário `seletores.js`]. Duração: **PENDENTE** | idem | → `prorrogacao` | ok |
| Encerramento aleatório | **PENDENTE** (texto desconhecido) | — | sem mapa → `null` → lance barrado | possível |
| Lance fechado final | **PENDENTE** | — | texto com "fechad" → `encerrada` → **sessão encerrada** | possível (C6) |
| Confirmação/senha no lance | [FATO] `seletores.js` cita `ExecPerformBid()` pedindo token **reCAPTCHA v3** ("performBid"). Não há senha nem modal de confirmação registrados. Código-fonte do modal **não está nas capturas** | comentário de `seletores.lance` | clica direto | ver H2 |
| Limite de lances por tempo | **PENDENTE**; catálogo usa 20 s conservador | `robo-regras.js:75-78` | executorV2: 6/min (auto), 20/min (manual V3) | — |
| Unitário × total × desconto | `#BatchAndProcess` mostra "Tipo de Lance (UNITÁRIO)" [FATO, comentário]. Proposta usa 4 casas [FATO, `BllAdapter.js:575`] | `seletores.js`, `BllAdapter.js` | lance com 2 casas (C7); piso/teto do item tratados como unitários [INFERÊNCIA] | possível em lote com 3–4 casas |
| Robô de lance permitido? | **PENDENTE**: os termos da BLL não foram lidos. Material de mercado diz que é legal se respeitar os intervalos | — | — | risco legal/operacional |

---

## PARTE 3 — Evidência de tentativas reais

### Banco (somente SELECT, 12/12/2026)

| Tabela | BLL |
|---|---|
| `robo_sessoes` | **0** (o Compras.gov tem 16) |
| `robo_itens` (plataforma bll) | **0** (o Compras.gov tem 4) |
| `robo_eventos` de sessões BLL | **0** |
| `auction_live_bids` de sessões BLL | **0** (todas as sessões são do Compras.gov) |
| `portal_credentials` bll | 2 linhas: 1 `credencial_ok`, 1 `nao_testada` |

[FATO] **Nunca houve tentativa de lance BLL pelo LicitaHub.** Tabela de recusas: **vazia** (passo → motivo → 0).

### Logs do Render

**PENDENTE.** O helper de logs desta sessão ficou na pasta temporária, que foi limpa. [INFERÊNCIA] Sem sessão BLL no banco não pode haver log de lance BLL. Uma sessão sempre é gravada antes do adaptador abrir (`gerenciador.js:223`). A falha só poderia vir antes disso, como "item não existe", e então nem chega ao log do adaptador.

### Telemetria e capturas locais

| Captura | Conteúdo | Serve para |
|---|---|---|
| `mapeamentos/bll/ao-vivo-sertaozinho/` (02/12) | 52 snaps + 4 DOM da lista de lotes, todos **AGUARDANDO DISPUTA** | Lista de lotes: `tr#row1`, `#BatchNumber`, `#CurrentStatusName`, `#ButtonBidAndInfo`, `#spnPushAlert` [FATO] |
| `mapeamentos/bll/ao-vivo/` (02/12) | só `log.txt` (sessão viva, depois timeouts) | nada da sala |
| `sala-batchlist-encerrada.html` | lista encerrada | fases finais |
| `Dispute-1.0.3.js`, `signalr-hubs.js` | JS da lista (SignalR, `GetNewBatchList`) | atualização ao vivo [FATO] |
| `2026-12-03-proposta/` | cadastro de proposta | proposta (já validada) |

[FATO] Nenhuma captura tem o **modal de lance**: `#Value`, `#PerformBidBtn`, `#BatchAndProcess`, `#Ranking` e `PerformBid` aparecem 0 vezes. **Sem captura real do modal, os seletores de lance, ranking, intervalo e "nosso" são HIPÓTESE.** Eles vieram de uma leitura à mão em 02/12, que não foi salva. Os da **lista** de lotes estão confirmados.

[FATO] A página da sala carrega o reCAPTCHA (`size=invisible`) e `grecaptcha.render`. O botão do modal chama `doAction(..., 'BatchListParticipant', 'BidAndInfo', [...], ..., true)`.

---

## PARTE 4 — Hipóteses

| # | Hipótese | Veredito | Evidência |
|---|---|---|---|
| H1 | Seletores nunca validados | **CONFIRMADA (modal de lance)**; DESCARTADA (lista de lotes) | `conferido.sala/lance = null` (C8); 0 ocorrências do modal nas capturas; lista bate com DOM real |
| H2 | Etapa extra no lance | **CONFIRMADA: reCAPTCHA v3 no PerformBid. LINHA PARADA, não vamos contornar.** | `seletores.js` comentário `lance`; reCAPTCHA na página. [HIPÓTESE] Com Chromium headless em IP de datacenter (Render), a nota do v3 tende a ser baixa e o portal pode recusar ou exigir desafio. Nada foi tentado nem será. Modal "Confirmar"/senha: PENDENTE |
| H3 | Formato do valor | **PENDENTE (parcial)** | 2 casas sempre (C7); processo pode ter 4. Vírgula correta. Unitário: provável |
| H4 | Intervalo/decremento | **CONFIRMADA no código** | `intervaloMinimo` nunca lido (C4); catálogo sem valor. O motor pode mandar passo menor que o do portal. Efeito no portal: PENDENTE |
| H5 | Fase lida errada | **CONFIRMADA (parcial)** | Reais ok (C5). Etapa fechada/aleatória: `fechad` → `encerrada` encerra a sessão; aleatório → `null` barra o lance (C6, textos PENDENTES) |
| H6 | Lógica antiga bloqueando intermediário | **CONFIRMADA (forma própria)** | `placeBid` ignora `{manual}` (C1) e não tem V3. [INFERÊNCIA] Não bloqueia intermediário por valor, mas também não valida nada contra melhor/nosso/intervalo |
| H7 | Lote × item | **PENDENTE / risco baixo** | Sala achada pelo nº do processo e lote em `tr#row<lote>` com trava "LOTE: n" (`BllAdapter.js:376-389`). Nenhum item BLL existe no banco para conferir o modelo |
| H8 | Login/sessão/janela | **DESCARTADA para login** (`credencial_ok`, "Login OK" 03/12). **PENDENTE para a sala ao vivo**: o gravador de 02/12 teve timeouts | `ao-vivo/log.txt` |
| H9 | Conta/proponente | **CONFIRMADA como bloqueio provável** | Sem robô local na BLL, a pessoa física não pode disputar. Precisa empresa no cadastro + perfil OPERADOR. No automático, `sessao.js:231-234` encerra se o CNPJ não for confirmado na tela |
| H10 | Tempo (15 s) | **PENDENTE** | `placeBid` espera 15 s; relê a sala antes (+modal) [INFERÊNCIA: 3–8 s headless]. Sem medida real |
| H11 | Iframe/shadow/websocket | **DESCARTADA para ler; o SignalR só atualiza a lista** | Lista em DOM normal; o iframe é só o do reCAPTCHA; `#spnPushAlert` + F5 já tratados |
| H12a | "Nosso" lance não reconhecido na lista | **CONFIRMADA** | C3: com o modal fechado, o 1º colocado é sempre "concorrente". [INFERÊNCIA] O robô automático cobriria o próprio lance |
| H12b | Nunca houve item/sessão BLL | **CONFIRMADA** | SELECTs da Parte 3 |
| H12c | Sem simulador nem ensaio da BLL | **CONFIRMADA** | só existe `sala-simulada-comprasnet.js` |
| H12d | `validado: true` sem lance de teste | **CONFIRMADA** | `seletores.js:88-90`: "o 1º lance real é o teste" |

---

## PARTE 5 — Reprodução segura

- [FATO] **Não existe simulador da BLL.** Para criar:
  - capturar em SOMBRA o modal do lote com a disputa aberta (`#BatchAndProcess`, `#Ranking`, `#divBidButton`, `#errorModal`/`#infoModal` com textos reais);
  - sanitizar como em `scripts/gerar-sala-simulada.js`;
  - montar `sala-simulada-bll.js` com `PerformBid` falso (sem rede, sem reCAPTCHA);
  - plugar no `ensaio`.
- [FATO] Testes de caracterização: `testes/bll-diagnostico.test.js`.
  - C1 sem V3;
  - C2 só servidor;
  - C3 "nosso" na lista;
  - C4 sem intervalo nem cronômetro;
  - C5 fases reais;
  - C6 fechada/aleatório (texto hipotético);
  - C7 2 casas;
  - C8 validado sem conferência.
- Página pública: **não aberta nesta rodada**. A sala e o modal exigem login com perfil OPERADOR, então são **PENDENTE** e dependem de você. As capturas públicas de 03/12 (ProcessSearch/ProcessView) já existem.

---

## PARTE 6 — Descobertas e prioridade

| Causa | Evidência | Impacto | Esforço | Prioridade |
|---|---|---|---|---|
| Modal de lance nunca capturado; seletores do lance são hipótese | H1, C8 | **impede** (1º lance real = teste às cegas) | baixo (1 captura em SOMBRA) | **P0** |
| reCAPTCHA v3 no lance, rodando headless no servidor | H2 | **pode impedir**; risco de conta/termos | alto (decisão de arquitetura: lance no Chrome da pessoa) | **P0** |
| Nunca houve item nem sessão BLL | H12b | impede (nada foi tentado) | baixo (cadastrar item + SOMBRA) | **P0** |
| "Nosso" lance não reconhecido na lista | C3 | **arrisca lance errado** (cobrir a si mesmo) | baixo | **P0** |
| Intervalo mínimo e cronômetro não lidos | C4 | recusa pelo portal / atraso | médio | P1 |
| Fase fechada/aleatória sem mapa (pode encerrar a sessão) | C6 | impede na etapa final | baixo depois da captura | P1 |
| Sem regra única V3 / `{manual}` ignorado | C1 | arrisca lance fora de regra | médio (reaproveita `lance-regras.js`) | P1 |
| Pessoa física sem caminho na BLL (só servidor + CNPJ) | H9, C2 | impede para PF | médio/alto | P1 |
| 2 casas decimais | C7 | arrisca valor arredondado | baixo | P2 |
| Tempo de 15 s sem medida | H10 | atrasa | baixo (medir) | P2 |
| Sem simulador/ensaio BLL | H12c | atrasa a validação | médio | P1 |

**Reaproveitável direto do Compras.gov:**
- `lance-regras.js`: `validarLanceManual`, `normalizarFase`, limitador, `alertaDeFase`, `esperaReentradaMs`;
- máquina de estados e executorV2 (já vale);
- lease (já vale);
- PARAR TUDO (já vale);
- sanitizador e gerador de sala simulada;
- modo captura (adaptando para o adaptador do servidor ou para um futuro robô do PC);
- push/SSE e pareamento, só se o lance BLL migrar para o PC.

**Específico da BLL:**
- teclado virtual e perfil OPERADOR;
- lista de lotes por SignalR + modal por lote;
- ranking por razão social;
- reCAPTCHA v3 no `PerformBid`;
- 4 casas na proposta;
- abas de fase próprias.

**Riscos legais e operacionais:**
- Lei 14.133 (arts. 56–57): o lance tem de respeitar o intervalo mínimo e o modo do edital. Um robô que cobre o próprio lance ou manda passo menor gera recusa ou lance inútil.
- O reCAPTCHA indica que a BLL controla automação. Contornar seria violar a proteção (proibido aqui) e arriscaria bloqueio da conta. Os termos de uso da BLL precisam ser lidos antes: **PENDENTE**.
- Mover o lance para o Chrome da pessoa (como no Compras.gov) reduz o risco: navegador real, login dela, clique confirmado na tela. Não contorna nada, porque o reCAPTCHA roda normalmente no navegador dela.
- Sanções: lance indevido não dá retirada fácil. A BLL tem "Cancelar seu último Lance", que o robô **nunca** usa, e há o risco de multa ou impedimento por comportamento irregular. Por isso: SOMBRA primeiro e lance só com confirmação.

---

## PARTE 7 — Plano de correção (proposta, NÃO implementado)

Todas as flags ficam desligadas por padrão, e o rollback é desligar a flag (registrar no STATUS.md).

| Etapa | O quê | Flag | Testes / rollback |
|---|---|---|---|
| **A** | Captura em SOMBRA do modal do lote com a disputa aberta (sem clicar em Efetuar): modal, ranking, intervalo, tipo de lance, textos de todas as fases, cronômetro. Fixture sanitizada | `BLL_CAPTURA=1` (só leitura) | fixture real; rollback trivial |
| **B** | Leitura completa da BLL: "nosso" na lista pela razão social, intervalo, `fimEm`, mapa de fases com `fechada`/aleatório/desconhecida via `normalizarFase` | `BLL_LEITURA_V2` | inverter C3–C6; replay da fixture |
| **C** | Simulador + ensaio BLL (PerformBid falso, sem rede) | — | ensaio APROVADO no exe/servidor |
| **D** | Decisão de arquitetura do lance: **robô do PC no Chrome da pessoa** (recomendado) × servidor headless. Sem contornar reCAPTCHA | `ROBO_LOCAL_BLL` | `PORTAIS_ROBO_LOCAL` atrás de flag |
| **E** | `placeBid` BLL com `validarLanceManual` V3 (fase, intervalo, melhor, nosso), validade 15 s, limite, toasts e modais reais | `BLL_LANCE_V3` | inverter C1; replay |
| **F** | Casas decimais pelo cabeçalho do processo; unitário × total conferido | junto da E | inverter C7 |
| **G** | `validado` passa a exigir `conferido.lance` (não liberar lance sem prova) | — | inverter C8 |
| **H** | Pregão BLL de valor baixo: SOMBRA → 1 lance com confirmação na tela → relatório | — | critério abaixo |

**Precisa de captura ao vivo em SOMBRA antes de corrigir:**
- modal do lote com a disputa aberta;
- textos de todas as fases (incluindo fechada e aleatório);
- formato do intervalo mínimo;
- mensagens de erro e aviso do lance;
- cronômetro;
- como a linha "nossa" aparece.

**Roteiro de validação (pregão BLL de valor baixo):**
1. Ligar SOMBRA (só monitorar) da abertura ao fim e capturar.
2. No pregão seguinte, dar 1 lance com confirmação na tela, dentro do piso e teto que você confirmar.
3. Critério de "100%":
   - o lance aparece no ranking como nosso em ≤ 3 s;
   - 0 lances fora da regra;
   - todas as fases lidas;
   - 0 recusas de "intervalo";
   - nenhuma verificação humana disparada.

---

## PENDENTES (e o que depende de você)

1. **Login na BLL com perfil OPERADOR** da empresa e um processo BLL em disputa, para a captura em SOMBRA do modal.
2. **Edital BLL de valor baixo** para o teste (modo de disputa, intervalo, casas decimais).
3. **Termos de uso da BLL** sobre automação de lances (você aceitou ao se cadastrar; vale ler a seção).
4. Decisão: lance BLL no **PC** (recomendado) ou no servidor.
5. Se haverá disputa BLL como **pessoa física** ou só como empresa (SARAY).
6. Logs do Render da BLL: reconsultar com o helper (ficou na pasta temporária).
7. Textos reais da etapa fechada e do encerramento aleatório, mensagens de recusa, tempo real do lance.

---

## Etapa 0 — Conformidade (12/12/2026): PERMITIDO COM CONDIÇÕES

Fonte: **Regulamento do Sistema Eletrônico de Licitações — BLL 2025**, https://bll.org.br/wp-content/uploads/2025/08/Regulamento-BLL-2025-.pdf (link "Regulamento - BLL" no rodapé de bll.org.br).

[FATO, leitura do responsável em 12/12/2026] O PDF não tem camada de texto extraível pelas ferramentas permitidas nesta sessão. A leitura foi feita pelo responsável, e os artigos abaixo são os que ele registrou.

| Tema | Regulamento | Consequência no LicitaHub |
|---|---|---|
| Robô, automação, captcha, software de terceiros | **Não há menção**, nem proibição | Automação permitida **com condições** |
| Responsabilidade | Art. 13 §3º e art. 30: o licitante responde por todos os lances e ações feitos com o seu usuário | Cada lance tem prova de releitura e registro; o automático para em qualquer dúvida |
| Senha | Art. 14: a senha é pessoal e intransferível | Lance **só pelo robô do PC, no Chrome logado pela pessoa**. O servidor nunca guarda nem usa a senha da BLL para lance (`travaSessaoBll`, Etapa 1) |
| Penalidades | Arts. 34–35: só por declaração falsa e documentação incompleta | Declarações e documentos conferidos pela pessoa antes de cadastrar a proposta |
| Regras de lance (intervalo, modo, prorrogação) | Vêm do **edital** de cada pregão | O intervalo é lido do edital (obrigatório) ou da sala; sem intervalo conhecido, o lance é bloqueado |
| Plano e taxa | Arts. 17 em diante: o licitante paga plano/taxa | Checklist: "SARAY com plano BLL ativo" |

**Lance automático nativo (valor final mínimo):** os editais de Itaipulândia (item 3.11) e Chavantes (item 3.10) trazem a cláusula padrão "desde que disponibilizada a funcionalidade no sistema, o licitante poderá parametrizar o seu valor final mínimo". Se a BLL oferecer essa função no cadastro da proposta, ela é o caminho oficial preferido para o automático: o robô só acompanha. **PENDENTE:** confirmar na tela de proposta da BLL (a captura de 03/12 não mostra esse campo).

**Liberação do automático pelo código:** só depois da Etapa G (pré-voo ARMADO + 1º lance manual com prova da releitura), com `ROBO_BLL_AUTO=1` e `BLL_AUTO=1`, e sempre respeitando o edital.

**reCAPTCHA:** nunca contornar, resolver por serviço, esconder automação, falsificar fingerprint nem reaproveitar token. Se aparecer um desafio, o robô para, mostra "🧩 CAPTCHA — resolva na tela" e espera a pessoa resolver.
