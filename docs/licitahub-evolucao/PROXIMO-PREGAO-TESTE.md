# Próximo pregão de teste: passo a passo

Escolha um pregão de **valor baixo** no Compras.gov.br. O robô só dá lance que **você** confirmar, e nunca abaixo do piso.

## a) Ligar as flags no Render (no dia anterior ou até 2 h antes)
1. Antes de mexer, confira que não há sessão ativa nem pregão nas próximas 2 h:
   `node --env-file-if-exists=.env scripts/deploy-seguro.js --verificar`
   Só siga se aparecer "Janela livre".
2. Render → serviço **lihub** → **Environment**. Mude **uma variável por vez**:
   - `ROBO_LANCE_MANUAL_V3` = `1` (lance com confirmação novo: intermediário vale, fechada 1x);
   - `ROBO_PAREAMENTO` = `1` (código de 6 letras no lugar de copiar a chave);
   - `ROBO_PUSH` = `1` (opcional: comando de lance por canal direto);
   - `PROPOSTA_PDF_DIRETO` = `1` (opcional: PDF da proposta sem janela de impressão).
3. **Manual Deploy** → Deploy latest commit. Espere ficar **Live** e abra usolicitahub.com.br/saude (tem que mostrar `"ok":true`).

## b) Comandos no PC
Baixe o robô 1.6.1 pelo botão da tela (ou em `.../downloads/LicitaHub-Robo-1.6.1.zip`) e extraia o zip. Abra o **Prompt de Comando** na pasta do exe:
```
set LANCE_MANUAL_V3=1
set LANCE_PUSH=1
LicitaHub-Robo.exe
```
- Na primeira linha da janela tem que aparecer `versão 1.6.1 · LANCE_MANUAL_V3 ligado`.
- Quando ele pedir, digite o **código de 6 letras** que aparece na tela do LicitaHub (vale 2 min).
- Ensaio antes do dia: `LicitaHub-Robo.exe ensaio`. Os 3 ensaios precisam dar **APROVADO**.

## c) Sessão 1: SOMBRA com captura (nenhum lance)
Use um pregão para só observar, ou os primeiros minutos do pregão de teste.
```
set MODO_CAPTURA=1
LicitaHub-Robo.exe
```
- Na tela do LicitaHub: conectar o item em **SOMBRA**.
- Deixe rodar até o fim (aberta → aleatório → fechada → encerrada). A cada fase aparece `📸 Captura de fase ... salva`.

## d) Sessão 2: "Lance com confirmação"
Feche a janela da sessão 1 e abra de novo **sem** `MODO_CAPTURA`. Conecte o item com **lance com confirmação**, piso e teto conferidos.
1. **Intermediário:** digite um valor abaixo do seu último, mas acima do melhor. A janela mostra "↘ intermediário". Confirme.
2. **Cobre o melhor:** digite um valor abaixo do melhor. A janela mostra "✅ cobre o melhor". Confirme.
3. **Fechada:** quando aparecer 🔒, a janela pede o lance único e uma **segunda confirmação**. Só vale 1 lance.

Em cada lance, o robô do PC mostra `Lance ... enviado. [tempos ms: ...]`. Anote o total; a meta é até 3 s.

## e) O que conferir em cada aviso
- **⏳** Antes da abertura: "aguardando sala abrir" a cada 5 s. Durante a disputa: "Etapa aberta em tempo ALEATÓRIO", que pode acabar a qualquer momento.
- **🔒** Etapa FECHADA: 1 lance só, entre o piso e o teto. Confira o "melhor da etapa aberta".
- **✔** "LANCE ÚNICO REGISTRADO" (ou "ACEITO pelo portal"): o lance consta na sala.
- **🏁** Disputa encerrada: nenhum lance a partir daí.
- **↻** O robô saiu da sala e está voltando (5–10 s). Se passar de 1 min, veja o Chrome do robô.

Se algo não bater com a sala do portal, **não confirme**. Use o lance pelo próprio portal.

## f) Desligar tudo e voltar ao 1.5.1
1. Feche a janela do robô 1.6.1.
2. Volte ao robô **1.5.1** (reserva), aberto sem nenhum `set`:
   - no seu PC: `site\downloads\LicitaHub-Robo-1.5.1.exe`;
   - ou baixe a reserva: https://lstyjthunravkwdszbwi.supabase.co/storage/v1/object/public/downloads/LicitaHub-Robo-1.5.1.zip
     (sha256 do zip `93b95713f180efe4…`, do exe `72347ef0b93434bf…`). Extraia, abra o `LicitaHub-Robo.exe` e confira que a 1ª linha diz `versão 1.5.1`.
   - O servidor continua aceitando o 1.5.1 (a versão mínima não mudou). A sessão conecta igual; cole a chave ou digite o código.
3. Render: volte as 4 variáveis para `0` (uma por vez) e faça Manual Deploy.
4. Emergência (1 lance): `LicitaHub-Robo.exe emergencia <compra> <item> <valor> <piso> <teto>`. Use `--seco` antes, para só conferir. Ele pede "SIM" antes de clicar.

## g) Depois do pregão: mandar as capturas
- As capturas ficam **só no seu PC**, em `%LOCALAPPDATA%\LicitaHub\capturas`. Para abrir, cole esse caminho no Explorador de Arquivos.
- Os arquivos `...-pagina.html` e `...-pagina.mapa.json` já saem sem nome e sem CPF.
- Diga no chat "mapear capturas do pregão X". Eu leio a pasta direto no seu PC, então não precisa anexar nada. Antes de usar qualquer arquivo eu confiro de novo que não tem dado pessoal.
- Com isso mapeamos os pendentes: "apto SIM/NÃO", prazo da fechada, onde aparece "LANCE ÚNICO REGISTRADO" e o CPF/CNPJ logado.
