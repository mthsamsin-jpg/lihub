# Pregão BLL de segunda (14/12/2026) — roteiro simples

Proponente: **SARAY** (perfil OPERADOR na BLL). Lances: **só com a sua confirmação** no 1º; o automático só liga depois do 1º lance PROVADO.
PARAR TUDO: **Ctrl+Shift+P** no robô do PC (ou o botão PARAR TUDO no painel BLL do LicitaHub).

| Opção | Disputa | Proposta até | Link |
|---|---|---|---|
| 1 Sede Nova/RS (sacolas, 1 lote) | 10:05 (abertura 10:02) | **14/12 10:00** | https://bllcompras.com/Process/ProcessView?param1=[gkz]lFokLEc6EwKB69_My1J_OTIGMUIpn6PEMmfJdE2977qrbw09gIvDOYEZI5TZNUo36UWU0wAzN_LKX7HOYse0XqWZ7QTUBo4V2JCzMYoQd00= |
| 2 Itaipulândia/PR (higiene infantil, 5 lotes) | 09:00 | **antes de 14/12 09:00** | https://bllcompras.com/Process/ProcessView?param1=[gkz]EcsbcEpxjfZhTU0lxr5PEZiMnKF7Trdr_OuFmjiP3zlJnc467wBgJsgqak7dTE1RFENVPQ/kad9eqWnjykk5cFLVxm4Wo7PE2SNxONKtjLo= |

> Sem proposta cadastrada não há sala para você: o edital diz que só o **licitante** entra na sessão (chave e senha)
> e só as **propostas classificadas** vão para os lances. "Só SOMBRA" sem proposta não grava nada.

## 0. Itaipulândia PE 139/2026 — proposta PROP-2026-019 (SARAY, Rascunho no LicitaHub)

| Lote | Marca / modelo | Preço unit. (×650) | Piso (robô) |
|---|---|---|---|
| 1 Shampoo | Johnson's Baby / Shampoo Regular 200 ml | R$ 21,52 | R$ 19,03 |
| 2 Sabonete líquido | Baby Dove / Hidratação Glicerinada 200 ml | R$ 21,66 | R$ 20,10 |
| 3 Lenço umedecido | Natural Baby / Toalhinhas 19x13 cm 100 un | R$ 13,49 | R$ 12,78 |
| 4 e 5 | fora (custo acima do teto / sem cotação) | — | — |

Pasta: `C:\Users\Samsung\Documents\Pregao-Itaipulandia-2026\` (fichas técnicas + checklist de habilitação). PDF oficial: "Baixar PDF" na PROP-2026-019.

**Domingo 13/12 — proposta pelo robô 1.7.2 (só a proposta; lances de segunda no 1.7.0 ou 1.7.1, ensaios iguais):**
1. No LicitaHub: PROP-2026-019 → "Enviar ao portal" → **BLL Compras (robô no seu computador)** → desmarque o lote que ficar fora (ex.: rótulo com sulfato) → "Gerar chave". Se desmarcar, regere o PDF da proposta sem o lote.
2. No Prompt, na pasta do 1.7.1: `set BLL_PROPOSTA=1` e depois `LicitaHub-Robo.exe` → cole a chave (pr_...).
3. No Chrome do robô: entre VOCÊ na BLL e abra a tela de **Proposta** do processo de Itaipulândia. O robô confere os campos (se não baterem, não preenche nada) e preenche valor/marca/modelo dos lotes 1–3.
4. Confira na tela. Clique VOCÊ: **ME/EPP → Salvar → declarações**. Anexos: o robô captura os campos de arquivo e mostra; se reconhecer 1 campo de anexo com segurança, pergunta "Anexar N arquivo(s)? (s/n)" e anexa os PDFs da pasta (não os de _trabalho) um por um, conferindo nome e tamanho. Senão, lista para você anexar.
5. Aperte Enter no robô: ele recarrega, relê e mostra ✔/❌ por lote (também aparece no LicitaHub).
Ensaio antes: `LicitaHub-Robo.exe ensaio-proposta-bll` (tela simulada, 0 cliques em Salvar). Rollback: link 1.7.1 (commit edadef1). Antes, no domingo: fotos `_trabalho/rotulo-lote-N.jpg` + ANVISA em `_trabalho/domingo.json` → `node _trabalho/gerar-fichas.mjs` regera as fichas.
**Segunda 14/12:** prazo de proposta 08:59 · T−30 = **08:30** preflight (login, sala, certidões) · 09:00 sessão, lances com intervalo R$ 0,01, pisos acima · plano B na seção 4.

## 1. O que depende de você (com horário-limite)

| # | Item | Até |
|---|---|---|
| 1 | Escolher o pregão (1, 2 ou os dois) | sáb 13/12 18:00 |
| 2 | Cotar com fornecedor real: marca, modelo, preço de proposta e **piso** de cada item (especificação na mensagem do ponto de parada) | dom 14/12 12:00 |
| 3 | SARAY com **plano BLL ativo** (taxa paga) e perfil **OPERADOR** entrando | dom 12:00 |
| 4 | Certidões em dia: federal+INSS, FGTS, trabalhista, estadual, municipal, falência | dom 12:00 |
| 5 | Documentos: contrato social/requerimento de empresário + documento do sócio, cartão CNPJ, declaração ME/EPP, declarações do edital; na opção 2 a ficha técnica e o registro ANVISA de cada item | dom 18:00 |
| 6 | **Cadastrar a proposta na BLL** (valor, marca, modelo, anexos → Salvar → "Proposta Salva") | opção 2: dom 20:00 (o sistema fecha antes das 09:00); opção 1: dom 20:00 (o sistema fecha às 10:00) |
| 7 | Ver na tela da proposta se existe o campo "valor final mínimo" (o automático da própria BLL) e me dizer | dom 20:00 |
| 8 | Robô do PC instalado (exe 1.7.0, se sair) e Chrome do robô abrindo | dom 20:00 |
| 9 | Decremento do automático (≥ intervalo do edital) | dom 20:00 |

## 2. Checklist de domingo à noite
- [ ] Proposta da SARAY salva e conferida recarregando a página.
- [ ] SARAY com plano BLL ativo; login do OPERADOR testado à mão no seu Chrome.
- [ ] Piso, teto e decremento de cada item no LicitaHub.
- [ ] Exe 1.7.0 instalado, com BLL_LANCE=0 e BLL_AUTO=0 (eu ligo no pré-voo, nunca antes).
- [ ] No Render: ROBO_BLL_LANCE=0 e ROBO_BLL_AUTO=0 (o servidor nunca dá lance na BLL).
- [ ] Nenhum deploy marcado para segunda de manhã.

## 2b. Como ligar o robô 1.7.0 na segunda (comandos exatos)
1. Baixe e descompacte o 1.7.0: https://lstyjthunravkwdszbwi.supabase.co/storage/v1/object/public/downloads/LicitaHub-Robo-1.7.0.zip
   sha256 do zip: `134faf84561e33831df10549fba928c389919359fbb94f53adbcfb2a332e9e91` (confira: `certutil -hashfile LicitaHub-Robo-1.7.0.zip SHA256`).
   **Voltar ao 1.6.1** (só Compras.gov; BLL some do robô): baixe https://lstyjthunravkwdszbwi.supabase.co/storage/v1/object/public/downloads/LicitaHub-Robo-1.6.1.zip
   (o 1.5.1 também continua no Storage). No servidor, o link volta em worker/robo-local-protocolo.js (LINK_DOWNLOAD) e site/js/robo-real.js.
2. Ensaio (domingo, sem rede, 0 lances): abra o **Prompt de Comando** na pasta do exe e rode:
   ```
   LicitaHub-Robo.exe ensaio-bll
   ```
   Tem de terminar com "Ensaio da BLL APROVADO: 12/12 cenários, 0 lances reais".
3. No LicitaHub: conecte o item da BLL pelo **robô do PC**, modo **Só monitorar** (o servidor nunca entra na BLL).
4. Segunda, T−30, no Prompt de Comando (só leitura):
   ```
   LicitaHub-Robo.exe
   ```
   Digite o código de 6 letras da tela. O robô abre o Chrome dele na BLL: **você** entra (OPERADOR) e abre a sala do pregão ("Lances e informações do lote").
5. Depois do pré-voo ARMADO (as 6 checagens OK), feche o robô e abra de novo **com o lance ligado** (intervalo do edital: R$ 0,01 na opção 1):
   ```
   set BLL_LANCE=1
   set BLL_INTERVALO=0,01
   LicitaHub-Robo.exe
   ```
   Para dar lance: digite o valor na janela do robô (ex.: `0,44`) e Enter → "Confirmar R$ 0,44 no lote 1? (s/n)" → `s`.
   Resultado: ✅ ACEITO (provado na releitura) / ❌ recusado com o texto da BLL / ❓ DESCONHECIDO (relê; não reenvia).
6. Automático (só se combinarmos no pré-voo, depois do 1º ✅): abra com `set BLL_AUTO=1` também e digite `auto` (de novo `auto` desliga).
7. Parar: `p` + Enter na janela do robô, ou PARAR TUDO / Ctrl+Shift+P na tela do LicitaHub (o robô trava os lances na próxima leitura, em até 5 s).

**Plano B — o robô do PC não lê a sala:** você clica à mão na BLL. No LicitaHub, o painel BLL fica em LEITURA INDISPONÍVEL
(sem sugestão): anote no papel o melhor lance que a BLL mostra, calcule melhor − R$ 0,01 (nunca abaixo do seu piso) e dê o lance na própria BLL.

## 3. Segunda-feira

**T−30 (08:30 na opção 2; 09:35 na opção 1): SOMBRA**
1. Você entra na BLL no Chrome do robô (perfil OPERADOR). O robô **nunca** digita a senha.
2. O robô abre a sala e confere as 6 coisas: lote certo, fase lida, **tipo de lance (UNITÁRIO ou TOTAL do lote)**, intervalo mínimo, nosso valor de proposta reconhecido, batimento de 5 s chegando no painel.
3. As 6 OK → **ARMADO**. Qualquer uma falhou → fica em SOMBRA e você dá lance à mão na BLL, usando o painel (copiar valor).

**T−5:** painel BLL aberto no LicitaHub mostrando fase "Aguardando", sem LEITURA INDISPONÍVEL. Celular longe, Ctrl+Shift+P à mão.

**Disputa (aberta / prorrogação):**
1. **1º lance: manual com confirmação.** "Confirmar R$ X no lote N?" → Confirmar. Se aparecer captcha (🧩), você resolve na tela.
2. Só vale ✅ com prova (o nosso valor apareceu na sala depois do envio). ❓ DESCONHECIDO = o robô relê e **não reenvia** sozinho.
3. Depois do 1º ✅, e só se BLL_AUTO=1: o automático cobre só quando perdemos o 1º, decremento seu, nunca abaixo do piso, nunca contra nós mesmos. Qualquer anomalia → para e volta para o manual com alerta.

**Fechada (🔒) / aleatório (⏳):** o lance único da fechada é **sempre seu**, com 2 confirmações. No aleatório, o automático não lança (conservador); manual sim.

**Pós-pregão (🏁):** print do resultado, conferir a posição, anexar o que o pregoeiro pedir (no prazo do chat), me mandar o relatório da sessão.

## 4. Plano B (uma linha por falha)
- **Login não entra / plano inativo:** sem sala; não há o que fazer no dia → só registrar e participar no próximo.
- **🔑 Sessão BLL caiu:** entre de novo no Chrome; o robô volta a ler sozinho (não reloga).
- **🧩 Captcha:** resolva na tela; o robô espera e depois relê.
- **LEITURA INDISPONÍVEL:** dê o lance à mão na BLL; o painel não sugere nada até voltar.
- **❓ DESCONHECIDO:** olhe a sala; se o lance não está lá, confirme de novo (manual).
- **Fase desconhecida (⚠):** automático parado; siga no manual.
- **Robô do PC não abre:** lance à mão na BLL, com o seu piso anotado no papel.
- **Qualquer dúvida:** Ctrl+Shift+P (PARAR TUDO) e manual.
