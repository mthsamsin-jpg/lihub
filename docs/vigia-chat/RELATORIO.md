# Vigia do Chat: relatório de 19/12/2026

**Migração aplicada em produção em 19/12/2026**, com autorização do dono para seguir sem backup completo, porque ela só cria tabelas novas. O código do Vigia **não foi publicado**, `VIGIA_CHAT` não existe no Render (desligado) e nenhuma empresa está ligada. Parado antes do **Ponto 5** (publicar).

## O que está pronto (código, testes e simulador)

| Parte | Situação |
|---|---|
| Classificação URGENTE / ATENÇÃO / INFORMATIVO | Pronta, só com mensagens simuladas |
| Prazo com contagem, em horário de Brasília | Pronto. Se não estiver claro, escreve "confira o prazo no portal" |
| Segunda opinião da IA | Pronta, desligada (`VIGIA_CHAT_IA`). Só sobe o nível e não recebe nome nem CNPJ |
| Avisos: tela com som, Telegram, e-mail | Prontos. Repetem a cada 60 s, até 10 vezes; o 2º contato é chamado em 3 min |
| "VIGIA PAROU DE LER" e vigia do vigia | Prontos |
| Tela "Vigia do Chat" | Pronta, com o item de menu escondido até ser ligado |
| Separação entre empresas | Testada com duas contas: navegador, API e funções do servidor |
| Apagar em 90 dias e texto da /privacidade | Prontos, não publicados |

## O que está PENDENTE

| Item | Por quê |
|---|---|
| Leitura do chat da BLL | Falta a captura real de uma mensagem |
| Confirmar que o chat do Compras.gov.br foi aberto | O programa 1.9.0 não informa. Ele lê a sala, e a tela avisa isso. Precisa de uma versão futura |
| Notificação do Windows pelo robô do PC | Também precisa de uma versão futura. Hoje há a notificação do navegador, com a tela aberta |
| Como cada portal escreve o nome da empresa chamada | Nenhuma mensagem real foi capturada |
| Termo específico do Compras.gov.br | Aparece dentro do sistema, depois do login. Não encontrei versão pública |
| Robô do Telegram | O dono precisa criar (passo a passo abaixo) |
| Onde roda `scripts/vigia-do-vigia.js` | Decidir depois. Sem ele, o banco ainda cria o aviso na tela, mas Telegram e e-mail não saem se o site cair |

## Medição

Conjunto de 163 mensagens **simuladas**, escritas por nós, em 5 grupos. Cada grupo foi escrito depois de ajustar as regras e medido antes do ajuste seguinte:

| Grupo | URGENTES | Perdidas na primeira medição |
|---|---|---|
| 1 | 28 | 5 |
| 2 | 18 | 11 |
| 3 | 16 | 9 |
| 4 | 14 | 2 |
| 5 | 14 | 1 |

Medido de novo com o classificador final antes da migração: mesmo resultado. A mensagem do grupo 5 e outras três que já tinham saído com nível baixo viraram teste fixo.

Os grupos 2 e 3 mostraram que lista de palavras não basta. A regra mudou: frase do pregoeiro que o sistema não reconhece como inofensiva vira URGENTE.

Depois dos ajustes: **0 perdidas em 90** e **6 alarmes falsos em 73**. Perdida = esperava URGENTE e recebeu nível menor.

**Zero neste conjunto não garante zero na vida real.** As mensagens e as regras foram escritas pela mesma mão. O número que mais se aproxima de uma mensagem nova é o do grupo 5: 1 perdida em 14. Ela saiu como ATENÇÃO, que avisa uma vez.

Tempo entre a mensagem lida e o aviso enviado, no simulador: 22 ms no meio e 35 ms no pior, sem contar a internet. No uso real, some até 15 s do intervalo de leitura do robô.

Repetir: `node scripts/medir-vigia-chat.js` e `node scripts/simular-vigia-chat.js`.

## Revisão do código antigo (Chat Unificado)

| Problema no código antigo | Agora |
|---|---|
| O aviso podia ser enviado a qualquer endereço da internet digitado na conta | Removido |
| Código do Telegram guardado aberto e editável pelo navegador | Guardamos só o hash; vale 10 min e 1 uso |
| Destino do aviso editável pelo navegador; nome da pessoa guardado | Invisível ao navegador; só o número da conversa |
| CPF, e-mail e telefone guardados como vinham | Trocados por um marcador antes de gravar |
| Erro de rede podia levar o token do Telegram para o log | Erro genérico, com teste |
| Mesma frase em lotes diferentes contava como repetida | Lote e segundo entram na identificação |

## Teste da BLL sem login (19/12/2026, já encerrado)

| # | Endereço | Resultado |
|---|---|---|
| 1 | `bllcompras.com/robots.txt` | 404, não existe |
| 2 | Página pública do processo 071/2026, Município de Sede Nova | Abriu sem login. O código da página contém captcha: **parei** |
| 3 | não feito | |

A página abre sem login e tem o botão "Mensagens". Não ficou provado que o texto das mensagens apareça sem login.

## Termos sobre acesso automatizado

Antes de ligar a leitura automática, o dono precisa decidir com isto em mãos:

- **BLL**, [Regulamento 2025](https://bll.org.br/wp-content/uploads/2025/08/Regulamento-BLL-2025-.pdf): não encontrei cláusula sobre robô ou acesso automatizado. O art. 14 diz que a senha é "de uso pessoal e intransferível". Os arts. 13 (§3º) e 30 deixam com o licitante a responsabilidade pelo uso. O art. 29 põe por conta dele a perda por não notar mensagens do sistema. O art. 39 permite mudar as regras por aviso.
- **gov.br**, [Termos de Uso](https://www.gov.br/pt-br/termos-de-uso): não encontrei cláusula sobre robô. Também trata a senha como pessoal e intransferível. É o termo do portal gov.br, **não** do Compras.gov.br.
- **Compras.gov.br**: termo específico **não encontrado**. O chat público exige captcha, que não contornamos.

Não achar proibição não é o mesmo que ter autorização. Vale perguntar por escrito aos dois portais.

## Migração (Ponto 2)

Pasta `supabase/vigia-chat/`:

| Arquivo | Para quê |
|---|---|
| `2026-12-19-vigia-chat.sql` | Aplica tudo numa transação única |
| `2026-12-19-tarefas.sql` | Conta o que seria apagado, liga e desliga a tarefa de apagar |
| `2026-12-19-tarefas-rollback.sql` | Remove só as 2 tarefas automáticas |
| `2026-12-19-vigia-chat-rollback.sql` | Remove tudo do Vigia |

- **Mudou depois da primeira versão:** as mensagens ficam em `vigia_mensagens`, e não mais em `chat_mensagens`. São **7 tabelas novas** e **nenhuma tabela existente é alterada**. Motivo: a tarefa de apagar só pode alcançar tabelas do Vigia.
- **Tarefa que apaga:** `select public.vigia_limpar()`, todo dia às 06:30 UTC. Nasce desligada. Mexe em `vigia_pregoes` e `vigia_telegram_codigos`; pelo vínculo, saem as linhas do pregão em `vigia_mensagens` e `vigia_avisos`. Um teste falha se ela passar a alcançar outra tabela.
- **Tarefa que confere sinais:** `select public.vigia_conferir_sinais()`, a cada minuto. Não apaga nada.
- O navegador só lê, e só a própria conta. Contatos e códigos do Telegram ele não vê.
- Testado em banco local: roda duas vezes sem erro, e o rollback deixa as colunas das tabelas como eram. As tarefas automáticas só podem ser conferidas em produção, porque o banco local não tem `pg_cron`.

### Como foi aplicada

- **Prova antes:** todo ALTER, DROP, UPDATE e DELETE do arquivo cita só tabelas `vigia_*`. Num banco local, dos 1.416 objetos existentes nenhum mudou.
- **Transação única:** contou as linhas e comparou a estrutura antes de confirmar. Qualquer diferença desfaria tudo.
- **Contagens iguais antes e depois:** 23 propostas, 3 credenciais, 9 usuários, 9 organizações, 6 pregões do robô, 1 monitoramento. Outras 12 tabelas também foram conferidas.
- **Estrutura de produção:** 1.094 itens existentes, nenhum alterado.
- **Segurança:** RLS ligada nas 7 tabelas. Quatro têm regra por organização (configuração, pregões, mensagens, avisos). As outras três (contatos e códigos do Telegram, sinais) não têm regra de propósito: ficam fechadas para o navegador e só o servidor acessa.
- **Tarefa de apagar:** desligada. A contagem do que seria apagado deu zero.
- **Estrutura guardada sem dados**, fora do git. Serve de referência, não é backup.

### Quando o plano Pro for contratado

1. Conferir no painel do Supabase se o primeiro backup diário apareceu.
2. Rodar a contagem (bloco 1 de `2026-12-19-tarefas.sql`). Só se der zero, ligar a tarefa de apagar (bloco 2).

A tarefa precisa estar ligada **antes** de o Vigia ser usado por clientes há mais de 90 dias: a página de privacidade promete apagar nesse prazo.

## Como criar o robô do Telegram (feito pelo dono)

1. No Telegram, procure **@BotFather** (com selo azul) e toque em **Iniciar**.
2. Envie `/newbot`. Escolha um nome e um usuário que termine em `bot`.
3. Ele responde com um token. **Não cole o token em nenhuma conversa.**
4. No Render, serviço `lihub`, em **Environment**, crie `TELEGRAM_BOT_TOKEN` (o token) e `TELEGRAM_BOT_NOME` (o usuário, sem @).
5. Só faz efeito depois do próximo deploy.

## E-mail e WhatsApp

- **E-mail:** a chave do Resend já existe no Render. Falta cada cliente informar o endereço.
- **WhatsApp:** não foi feito. Exige conta empresarial verificada na Meta, número próprio e modelo de mensagem aprovado. A Meta cobra por mensagem ([preços oficiais](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)). Uma fonte não oficial cita cerca de R$ 0,035 por aviso; confirme antes de decidir.

## Riscos

- Mensagem real pode ter um formato que nunca vimos.
- O robô do PC precisa estar ligado e logado. PC desligado = sem leitura; o vigia avisa que parou, mas não lê.
- Robô em uso num pregão: o vigia usa a mesma leitura, sem abrir nada a mais no portal.
- Alarmes falsos vão acontecer. Foi escolha: na dúvida, avisa.

## Como desfazer

1. `VIGIA_CHAT=0` no Render (ou apagar a variável) e reiniciar: somem rotas, avisos e menu.
2. Uma conta só: `ligado = false` em `vigia_config`.
3. Banco: rodar o arquivo de rollback.
