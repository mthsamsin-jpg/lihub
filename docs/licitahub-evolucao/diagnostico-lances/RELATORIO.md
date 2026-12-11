# Diagnóstico: por que os lances não estão indo (11/12/2026)

Só investigação. Nenhum lance, proposta ou ação em portal real. Nenhuma linha de lógica alterada.

## 1. Resumo
- **09/12 (Compras.gov, UASG 380119 60/2026, item 31):** o lance **sai do robô e chega ao portal**, mas morre em três pontos: (a) sessões abertas como SARAY são barradas pela trava de conta; (b) na fase *aberta* o robô não leu o melhor valor e ficou "aguardando concorrência"; (c) quando leu (prorrogação), calculou com passo de R$ 0,01 e o portal recusou por **intervalo mínimo de R$ 0,05**; a segunda tentativa veio 26 s depois e o item encerrou.
- **10/12 (BLL Serrana 13:30 e Capitania 14:00):** **nenhum robô foi ligado**. Não existe `robo_item` nem `robo_sessao` para esses pregões; a proposta da BLL nem chegou a ser enviada (credencial do cofre não testada).
- As correções do commit `14b38f3` cobrem (c) e parte de (a), mas **nunca foram verificadas numa disputa real**.

## 2. Causas raiz
| # | Causa | Evidência | Certeza |
|---|---|---|---|
| C1 | Passo de R$ 0,01 menor que o intervalo mínimo do portal (R$ 0,05) | `auction_live_bids` 336/337: "O Lance Ofertado deve atender ao Intervalo Mínimo Entre Lances em relação ao melhor valor do item" | Alta (corrigido em 14b38f3: leitura do intervalo + `aplicarIntervalo`, sem teste real) |
| C2 | Na fase aberta, o melhor valor do item não foi lido → motor decide `sem_concorrente` | Sessão `46b81579`: fase "aberta" e decisão "Ninguém mais deu lance" por 3 min, sem nenhum evento de lance; em prorrogação (sessão `a83bed37`) o mesmo item leu 15,95. `decidir()` em `site/js/robo-motor.js:83` só aguarda quando `melhorConcorrente == null` e há lance nosso | Média (não sei se o seletor `[data-test=valor-geral]` falhou ou se veio "0,00") |
| C3 | Sessões criadas com a empresa SARAY num portal logado no CPF | 4 sessões com erro "Não consegui confirmar ... CNPJ 60320593000103" (`worker/sessao.js:155-158`) | Alta (tela corrigida em 14b38f3 para lembrar "Pessoa física") |
| C4 | Depois de uma recusa o robô só tenta de novo no próximo **evento da praça** e após `intervalo_seg` (20 s) | `site/js/robo-motor.js:245-250` (`ultimoLanceEm = agora` + `return`); recusas às 12:33:01 e 12:33:27 | Média-alta |
| C5 | Pregões de 10/12 sem robô configurado | `robo_itens` só tem itens até 08/12; `robo_sessoes` sem nada depois de 09/12 12:43 UTC | Alta |
| C6 | Rotatividade de sessão: robô local procurando sessão ("Nenhuma sessão conectada"), "Outro robô já está cuidando" e reinício do servidor | Eventos 310, 330, 331, 341-343; sessões `04f16705` e `70905f56` com "O servidor reiniciou" | Alta (atrasou entrada em ~20 s por sessão) |

## 3. Hipóteses
| Hipótese | Status | Evidência |
|---|---|---|
| Robô nem liga / config não salva | **Confirmada** para 10/12 (C5); descartada em 09/12 | DB |
| Não detecta abertura (fase/fuso/relógio) | Descartada | fase "aberta"/"prorrogacao" lidas; horários BRT corretos no feed |
| Loop morre silenciosamente | Não confirmada | 04f16705 terminou por reinício do servidor (não silencioso) |
| Abaixo do piso, bloqueado sem aviso | Descartada | piso 13, lances 15,9x; há aviso `aoAlerta` |
| Lance ≥ atual / float / vírgula | Descartada | cálculo em centavos inteiros (`centavos()`); 411 testes passam |
| Diferença mínima do portal não respeitada | **Confirmada** (C1) | recusa do portal |
| Unitário vs. global | Não deu para verificar | item 31 é por unidade; não vi lote global |
| Intervalo entre lances próprios | Parcial (C4): o robô mesmo espera 20 s | `intervalo_seg=20` |
| Modo de disputa diferente | Não deu para verificar | não há leitura do modo (aberto / aberto-fechado) |
| Fase errada / após encerramento | **Confirmada** em 04f16705 | "todos os itens estão encerrados" |
| Item não liberado (desclassificada, ME/EPP) | Descartada | proposta classificada, valor 16,00 visível |
| Modo simulação vs. real | Descartada | sessões `modo=lances`; recusa veio do portal real |
| Sessão gov.br expirada / certificado | Descartada em 09/12 | login ok |
| Payload/erro mal interpretado como sucesso | Descartada | recusas aparecem como recusas |
| Timeout/429/captcha | Não observado | nenhum evento disso |
| Duplo envio / corrida | Parcial (C6) | "Outro robô já está cuidando desta sessão" |
| Lance vai mas tela não mostra | Descartada | nenhum lance aceito no portal |
| Conta de outra empresa (fora da lista) | **Confirmada** (C3) | |
| Leitura do melhor valor ausente (fora da lista) | **Confirmada, média** (C2) | |

## 4. Fluxo
```
Tela Robô → Conectar (site/js/robo-real.js pedirConexao) → POST /api/robo/sessoes (src/api)
→ worker/gerenciador.js cria SessaoReal (worker/sessao.js:144 iniciar)
→ adaptador: Compras.gov = PonteLocalAdapter (servidor) ⇄ worker/robo-local.js ⇄ ComprasnetAdapter no PC
            BLL = BllAdapter no servidor (login pelo cofre)
→ leitura: ComprasnetAdapter.watchBids (:578, releitura periódica) → lerSala (:294) → salaDoItem (:90)
→ PonteLocalAdapter recebe leitura → eventos lance/fase/intervalo → SessaoReal.aoEvento (sessao.js:238)
→ Disputa.avaliar → decidir (site/js/robo-motor.js:66; passo = decremento, centavos inteiros, piso/teto)
→ espera intervalo_seg (motor:236) → SalaReal.enviarAgora (sessao.js:53, trava piso/teto)
→ PonteLocalAdapter.placeBid (:139) vira comando (validade 8 s) → robô do PC → ComprasnetAdapter.placeBid (:310)
→ resposta: aceito → aoLance; recusado → erro recuperável → aoRecusa (status no feed)
→ registro: auction_live_bids (feed/Realtime), robo_itens (nosso_lance, melhor_lance, bid_status), robo_sessoes
```

## 5. Regras de portal
| Regra | Onde no código | Fonte |
|---|---|---|
| Compras.gov: intervalo mínimo em relação ao melhor lance | lido da tela (14b38f3) | **Confirmada** pela mensagem de recusa do portal em 09/12 |
| Compras.gov: valor exato do intervalo | lido da tela por item | varia por edital; não fixo no código |
| Intervalo entre lances próprios = 20 s | `intervalo_seg` padrão | **Suposição** (não confirmado) |
| BLL: decremento e tempos | `BllAdapter.js` | **Não confirmado**; nenhuma disputa BLL com robô ainda |
| Modos de disputa (aberto, aberto-fechado) | não tratados | **Não confirmado** |
Não consultei documentação oficial nesta etapa; nenhum número acima vem dela.

## 6. Observabilidade: o que faltou
- Não há registro da **decisão** com os números (melhor lido, nosso, passo, alvo). C2 só foi deduzida pela ausência de eventos.
- A leitura bruta da sala (texto de `valor-geral`, `valor-fornec`, intervalo) não fica gravada.
- Não há latência nem horário de envio/resposta por lance.
Mínimo proposto por tentativa (`robo_tentativas` ou evento `decisao` com JSON): horário, item, melhor lido (texto e número), nosso, passo usado, valor calculado, decisão (enviar/segurar/bloquear e motivo), resposta do portal (texto), latência ms.

## 7. Plano de correção (não implementado)
1. **Garantir que o robô esteja ligado antes da disputa** (C5): checklist na tela (proposta enviada, item do robô criado, sessão conectada como a conta certa) e aviso 15 min antes. Arquivos: `site/js/robo-real.js`, `worker/vigia-propostas.js`. Risco baixo. Teste: unitário + ensaio com o simulador.
2. **Ler o melhor valor em todas as fases** (C2): gravar o texto bruto lido e, se `valor-geral` vier vazio/0 com proposta nossa, tratar como "leitura incompleta" (não "sem concorrente") e avisar. Arquivos: `ComprasnetAdapter.js:90-120`, `seletores.js:298`. Risco médio. Teste: fixture HTML da sala em fase aberta (preciso de uma captura real).
3. **Retentativa após recusa** (C4): após recusa por intervalo mínimo, recalcular e tentar de novo após poucos segundos, sem esperar evento da praça; respeitar o intervalo do portal. Arquivo: `site/js/robo-motor.js:236-250`. Risco médio (pode gerar recusas em série; limitar a N tentativas). Teste: `SalaSimulada` com recusa.
4. **Rever `intervalo_seg` = 20 s** como padrão no Compras.gov (só se confirmado que o portal não exige). Risco: recusa/bloqueio. Teste: confirmar regra no edital/manual.
5. **Observabilidade** (seção 6). Risco baixo.
6. **Estabilidade de sessão** (C6): não reiniciar servidor durante disputa (regra já existe), e uma sessão por item. Risco baixo.

## 8. O que precisa do responsável
- Teste supervisionado num pregão real (Compras.gov como pessoa física) com as correções de 14b38f3, de preferência com captura da tela da sala em fase aberta.
- Se quiser o robô na BLL: testar o login no cofre (verde) e reenviar a proposta.
- Confirmar no edital/manual o intervalo entre lances próprios do Compras.gov.

## 9. Não verificado
- Por que o melhor valor não foi lido na fase aberta (sem captura da tela daquele momento).
- Comportamento real das correções de 14b38f3 (nenhuma disputa desde então).
- BLL: nenhuma disputa com o robô ligado.
- Não criei mock novo: os 411 testes (incluindo `SalaSimulada` e robô local) passam; o problema está em leitura de tela real e configuração, que mock não reproduz.

## Arquivos desta etapa
Só este relatório. Nenhum log temporário ou arquivo de teste foi criado.

## Correções pós-83/2026
**Resultado do pregão** [FATO]: Disputa encerrada. Melhor valor R$ 2.669,99; o nosso, R$ 3.100,00 (não vencemos). Os dois lances do dia (3.400 intermediário e 3.100 na fechada) foram ACEITOS, mas os dois saíram pelo script de emergência, não pela tela.

| # | Problema do dia | Correção | Teste | Flag |
|---|---|---|---|---|
| 1 | O servidor exigia cobrir o melhor e bloqueou o intermediário (3.400) | Regra única `validarLanceManual` (servidor, PC e tela) | lance-regras, lance-manual-v3, replay-83 | ROBO_LANCE_MANUAL_V3 / LANCE_MANUAL_V3 |
| 2 | A fase "fechada" derrubava a leitura ("Invalid option") | Esquema aceita as fases novas; fase desconhecida = DESCONHECIDO | lance-manual-v3 (B) | ROBO_LANCE_MANUAL_V3 |
| 3 | Fase aleatório/fechada sem aviso na tela | Alertas ⏳ 🔒 🏁 ✔ | replay-83 | ROBO_LANCE_MANUAL_V3 |
| 4 | O toast das 10:08 tirou o robô da sala por ~60 s | Espera o toast sumir e pula as mensagens; reentrada em 5–10 s | reentrada-toast | LANCE_MANUAL_V3 |
| 5 | Lance levava ~15 s | Espera por evento; tempos por passo no log | ensaio V3 (simulador: 3,6 s → 1,0 s) | LANCE_MANUAL_V3 |
| 6 | A tela só propunha cobrir o melhor | Valor editável, cobre/intermediário, 2ª confirmação na fechada | cópia idêntica testada | ROBO_LANCE_MANUAL_V3 |
| 7 | Emergência era um script avulso | `exe emergencia …` com a mesma regra e log | lance-manual-v3 (E) | — |
| 8 | Proponente PF/empresa trocado ao salvar | Confirmação explícita | propostas-regras | — |
| 9 | Modelo cortado em 50 caracteres | Pendência na conferência | propostas-regras | — |
| 10 | Chave copiada/colada (vazou 2x) | Código de 2 min, 1 uso | pareamento | ROBO_PAREAMENTO |
| 11 | Extensão antiga mostrava "desatualizado" | Aviso para remover | — | ROBO_PAREAMENTO |

Os tempos são [INFERÊNCIA]. Os ~15 s do dia somavam três partes:
- a fila atrás da leitura de mensagens;
- a espera fixa de 3 s pela janela de confirmação;
- a releitura a cada 500 ms.

O simulador mede só a parte do PC, com o portal simulado em 400 ms. A latência real do portal só se mede ao vivo.
