# Diagnóstico pré-disputa — Pregão 83/2026 (UASG 254492, Compras.gov.br), 11/12/2026 10:00

Somente leitura. Nada foi alterado em código, banco, flags, Render ou proposta. Sem dados pessoais.
Legenda: [FATO] (log/código/banco/teste) · [INFERÊNCIA] · [HIPÓTESE].

## Resumo

- **Crítico [FATO]:** com `ROBO_LEITURA_V2=1`, o comando de lance pede *dupla leitura* no PC
  (`ComprasnetAdapter.js:346-352`). `compararLeituras` só aceita as fases `aberta` e `prorrogacao`
  (`leitura-confiavel.js:11`, `:111`). Na etapa de **lance final fechado** a fase é lida como `fechada`
  (`seletores.js:264`), e por isso o lance com confirmação pelo LicitaHub é recusado com
  `LEITURA_DIVERGENTE: fase fechada não é de lance`. **O lance fechado tem que ser dado direto no portal.**
- **Alto [FATO]:** nenhum lance real foi feito no Compras.gov.br pelo LicitaHub. A tabela `robo_eventos` tem 1 evento,
  com 0 lances no comprasnet. O comentário em `seletores.js:307` diz que a confirmação e o retorno do lance
  "ainda NÃO conferidos". Exe 1.5.0, LEITURA_V2, EXECUTOR_V2 e LEASE_V2 nunca rodaram contra a sala real.
- **Alto [FATO]:** o PC está na **bateria**, com 47% e descarregando (`Win32_Battery.BatteryStatus=1`).
  O Windows Update (`wuauserv`) está *Running*.
- Chance de 1 lance meu sair pelo LicitaHub e ser aceito na fase aberta: **~45%** [INFERÊNCIA].
  No lance fechado: **~0%** [FATO, por código].
- Chance de o robô ler a sala corretamente a disputa toda: **~55%** [INFERÊNCIA].
- **Decisão: NO-GO para dar lances pelo LicitaHub. GO para usar o LicitaHub como leitor e colinha.**
  Os lances são dados direto no portal, no Chrome do robô. O plano B passa a ser o plano A.

## Parte 1 — Estado atual

| # | Verificação | Status | Evidência |
|---|---|---|---|
| 1 | Proposta no portal | **OK** | [FATO] A tela relida às 07:36 mostra Item 1 com "Meu valor R$ 3.500,0000", Rexel (ACCO), modelo de 46 caracteres, quantidade 1, Termo de Aceitação marcado e conta PF (CPF) no cabeçalho. Captura local. |
| 2 | Item do robô | **OK, com ressalva** | [FATO] `robo_itens`: comprasnet, ref "UASG 254492 83/2026", item 1, teto 3500, piso 3100 (`piso_confirmado` true), `decremento` 0,01, `regras_edital.intervalo_minimo_valor` = 0,01 (fonte: edital, item 7.8), `disputa_em` 13:00 UTC. A faixa plausível não foi configurada (`faixa_*_pct` null), então vale o padrão de 30% a 150% da referência (`leitura-confiavel.js:63`). |
| 3 | Lance com confirmação para CPF | **OK** | [FATO] O pré-voo trata PF como "falta" informativa: "Use SOMBRA ou lance com confirmação" (`prevoo.js:43`). Não encontrei conferência de CNPJ no caminho do lance manual [INFERÊNCIA, pela leitura do código]. |
| 4 | Servidor (Render) | **OK** | [FATO] Commit 779703d no ar, autoDeploy no; `ROBO_LEITURA_V2=1`, `ROBO_EXECUTOR_V2=1`, `ROBO_LEASE_V2=1`. As flags MOTOR_V2 e RETENTATIVA_V2 não existem no ambiente, então valem 0 (o log de boot já mostrou 0). O site responde 200. |
| 4b | Trava de deploy | **OK, ainda não ativa** | [FATO] Às 07:48: "Janela livre… nenhum pregão nas próximas 2 h". A trava liga sozinha às 08:00 (2 h antes de 13:00 UTC). |
| 5 | Robô do PC | **OK** | [FATO] O `LicitaHub-Robo.exe` em site/downloads é a versão 1.5.0 (banner "versão 1.5.0" no log). Nenhuma instância rodando. A chave da sessão de disputa é gerada ao iniciar a sessão no Robô Turbo; as chaves de proposta anteriores estão invalidadas. |
| 6 | Sessão gov.br | **PROBLEMA potencial** | [FATO] O Chrome do robô está aberto e logado, com o portal em uso às 07:36. [FATO] Uma sessão anterior expirou entre ~06:50 e 07:21. [HIPÓTESE] A sessão do portal cai com cerca de 30 min sem uso. Se cair às 10:05, o robô para de ler, a tela recebe o alerta de queda e é preciso logar de novo no mesmo Chrome. |
| 7 | Relógio | **OK** | [FATO] −0,14 s em relação a a.st1.ntp.br. |
| 7 | Suspensão e tela | **OK** | [FATO] powercfg STANDBYIDLE e VIDEOIDLE = 0 (nunca) na tomada e na bateria. |
| 7 | Energia | **PROBLEMA** | [FATO] Bateria com 47%, descarregando. |
| 7 | Windows Update | **PROBLEMA** | [FATO] Serviço `wuauserv` em execução. |
| 7 | Internet | **OK, parcial** | [FATO] usolicitahub ~17 ms. O portal serpro bloqueia ping (não verificável por ICMP). O hotspot não foi verificado. |
| 8 | Telemetria | **NÃO VERIFICADO ao vivo** | [FATO] `robo_eventos` tem 1 linha, de 11/12 às 05:45 UTC. A gravação nunca foi exercida numa disputa real. |
| 9 | PARAR TUDO | **NÃO VERIFICADO hoje** | [FATO] O botão existe (`robo.js:140`, `:890-901`): pausa e, se confirmado, para. [INFERÊNCIA] Funciona em qualquer modo porque age na sessão. |
| 10 | Agendamentos | **OK, mas dependem desta janela** | [FATO] Tarefas de uma execução às 09:29 e 09:44, só nesta sessão do Claude Code: se ela fechar, não disparam. |

## Parte 2 — Caminho de um lance com confirmação

1. **Tela:** botão "Lance com confirmação". A rota da API de lance manual fica em `src/servidor.js` [INFERÊNCIA]. Nunca foi testado no comprasnet.
2. **Sessão:** `sessao.js:550` (`lanceManual`) aplica as travas de piso e margem. Testado no simulador.
3. **Executor V2:** `sessao.js:96-117` confere leitura ok, piso e teto, o estado (manual só em OBSERVANDO, ACAO_HUMANA ou NO_PISO; `sessao.js:42`) e o limite de 6 lances por minuto (`:43`). **NOVO.** Testado só em testes e no simulador.
4. **Ponte:** `PonteLocalAdapter.js:243-276` (`placeBid`) confere leitura incompleta, versão, `conferirValorV2` (`:156`, que exige 1 passo abaixo do melhor e do nosso) e validade de 8 s. Depois `proximoComando` (`:296`) descarta o comando se a leitura ficou incompleta. **NOVO** (EXECUTOR_V2 e LEITURA_V2). Só simulador.
5. **robo-local (PC):** `robo-local.js:91` recusa comando vencido. **NOVO** (exe 1.5.0). O ensaio foi feito no simulador.
6. **ComprasnetAdapter:** `:370` (`placeBid`), depois `:345` (dupla leitura, piso e teto no PC), depois digita e clica em `btn-enviar-lance`, depois a janela de confirmação. **Nunca rodou ao vivo.** A confirmação e o retorno não foram mapeados (`seletores.js:307`).
7. **Resposta e telemetria:** `robo_eventos`. Nunca exercido ao vivo.

## Parte 3 — Pre-mortem

| # | Causa | Prob. | Impacto | Como percebo | O que faço |
|---|---|---|---|---|---|
| 1 | Lance final fechado bloqueado pela dupla leitura (fase `fechada`) | **alta** | perde o lance fechado | "LEITURA_DIVERGENTE: fase fechada não é de lance" | Dar o lance fechado direto no portal |
| 2 | Leitura da fase aberta incompleta, DESCONHECIDO | média | lance travado | "Leitura da sala incompleta…" ou "watchdog: nenhuma leitura válida há N s" | Lance direto no portal |
| 3 | Confiança "baixa" por PENDENTE_CAPTURA | baixa | nenhum para o manual | só no log | [FATO] Não bloqueia o manual (`PonteLocalAdapter.js:138`) |
| 4 | Dupla leitura falha porque a praça mudou | **alta** na reta final | lance recusado | "a praça mudou desde a decisão…" | Recalcular, ou lance direto no portal |
| 5 | Limite de 6 lances por minuto | média na reta final | lance recusado | "limite de 6 lances por minuto" | Portal direto (o portal não tem esse limite) |
| 6 | Comando com validade de 8 s expira | média | lance não sai | "não confirmou o lance a tempo" e depois "reconciliando" | Esperar a releitura ou ir para o portal |
| 7 | Lease ou sinal de vida derruba a sessão | baixa a média | robô para | alerta de queda ou erro de sessão | Seguir no portal |
| 8 | Etapa aleatória ou fechada não detectada (texto novo) | média | fase null, pausa | "fase não reconhecida" | Portal direto |
| 9 | Faixa plausível (referência 3.500, faixa 1.050–5.250) | baixa | leitura "baixa" com categoria faixa, bloqueia | "valor da praça fora da faixa plausível" | Portal direto |
| 10 | Recusa do portal com mensagem nova | **alta** (1º lance real) | PAUSADO_SEGURANCA | alerta de recusa desconhecida | Conferir na sala; seguir no portal |
| 11 | Janela de confirmação do lance não mapeada | **alta** | lance incerto | "não confirmou…" ou "Há uma janela do portal aberta" | Olhar o Chrome do robô e confirmar à mão |
| 12 | Sessão gov.br cai | média | sem leitura e sem lance | "O robô local parou de mandar leituras" | Logar de novo no mesmo Chrome |
| 13 | Ponte ou exe fecha | baixa | sem lance pelo LicitaHub | alerta de queda | Lance no portal; reabrir o robô depois |
| 14 | Internet cai | baixa | tudo para | portal sem atualizar | Hotspot do celular |
| 15 | Bateria acaba | **média** (47%) | PC desliga | aviso de bateria | **Ligar na tomada agora** |
| 16 | Windows Update reinicia o PC | baixa | PC reinicia | aviso de reinício | Pausar as atualizações por 1 dia |
| 17 | Servidor Render reinicia | baixa | sessão cai | alerta de queda | Portal direto |
| 18 | Erro humano: valor errado | média | lance ruim | — | Excluir em até 15 s (lixeira ao lado do lance) |
| 19 | Lance abaixo do piso | baixa | prejuízo | [FATO] bloqueado no LicitaHub (`sessao.js:555`, ponte, PC). **No portal não há trava** | Conferir com a colinha |
| 20 | Excluir lance pelo robô | — | — | [FATO] O robô nunca exclui (`seletores.js:317`) | Excluir só no portal |
| 21 | Deploy acidental | baixa | sessão cai | — | [FATO] Trava `deploy-seguro` e hook pre-push a partir das 08:00; Auto-Deploy no |
| 22 | Agendamentos não disparam | média | sem ensaio e colinha | nada chega | Manter esta janela aberta |

Nos riscos 1, 2, 4, 5, 6, 8, 9, 10 e 11, a saída segura é **dar o lance direto no portal**, no Chrome do robô. A única diferença é a falta da trava de piso: confira na colinha.

## Parte 4 — O que já está comprovado

**Ao vivo:**
- Proposta salva e relida no portal.
- Login gov.br no Chrome do robô.
- Leitura da tela de proposta.
- Render configurado, com flags, autoDeploy no e deploy 779703d no ar.
- Exe 1.5.0 iniciando e conectando à API.
- Leitura da sala comprasnet na fase aberta (03/12, UNESP, só leitura, segundo comentário do código).

**Só em teste ou simulador:**
- Etapas 5 a 10, C1 a C6, executor V2, dupla leitura, lease, replay de 09/12.
- Cerca de 516 testes passando na última execução (antes desta sessão de diagnóstico).
- Ensaio do exe no simulador.

## Parte 5 — O que falta

**a) Hoje:**
- Agora: tomada, pausar o Windows Update e testar o hotspot.
- 09:29: ensaio.
- 09:44: colinha.
- 09:55: abrir a sala de disputa no Chrome do robô e iniciar o LicitaHub em lance com confirmação ou só leitura.
- 10:00: lances no portal.

**b) Depois (por impacto):**
1. Permitir a fase `fechada` no lance manual com dupla leitura.
2. Mapear a confirmação e o retorno do lance no comprasnet.
3. Captura real da fase aberta e da etapa aleatória.
4. Conferir o CPF logado.
5. PDF sem janela de impressão.
6. Tela de PF mostrando outra empresa.
7. Chave do robô sem copiar e colar.
8. Avisos com a tela fechada.
9. Limite do modelo (50 caracteres) no gerador de proposta.
10. Anexos pelo LicitaHub.
11. Relatório pós-pregão.
12. Motor V2 e retentativa.
13. Desempate (art. 28).
14. Manual em PDF.
