# Portais do Robô Turbo 2.0 e proposta comercial

## Portais: o que funciona em cada um

A **Sala Simulada** funciona com todos os portais. O **modo real** (o robô do servidor entrando no portal com a credencial do cofre) é liberado portal a portal:

1. **Mapear o login** (endereço, campos, teclado virtual).
2. **Mapear a sala** numa disputa real, **só monitorando** (`npm run mapear`).
3. **Liberar** os lances: `validado: true` em `worker/adaptadores/seletores.js`.

| Etapa (tela) | Significado | Portais hoje |
|---|---|---|
| Em mapeamento | login mapeado, sala pendente | BLL Compras |
| Em adaptação | endereço de login conferido; login e sala pendentes | Compras.gov.br, Portal de Compras Públicas, Licitanet, BNC, BBMNET, Licitações-e, ComprasBR, Licitar Digital |
| Na fila | ainda não começou | Licita Mais Brasil, Petronect |
| Sem disputa | só publica as compras | PNCP |
| Simulação | portal não listado | Outro portal |
| Pronto | modo real liberado | nenhum ainda |

- O roadmap (etapa e prioridade) fica em `site/js/robo-portais.js` (`ROADMAP`).
- Quando o servidor informa `validado: true` para um portal (`GET /api/robo/real/estado`), a tela mostra **Pronto** sozinha.
- As travas continuam no servidor e no worker: nenhum lance real é enviado em portal não validado.

## Proposta comercial

- **Cadastro da empresa:** logo (reduzido no navegador, máx. 480x160) e RG do representante, guardados em `empresas.dados`.
- **Cada proposta** guarda em `propostas.extras`:
  - `declaracoes`: texto completo e editável, e se entra ou não;
  - `banco`: `origem: 'cadastro'` ou os dados informados só nesta proposta;
  - `fechamento`: cidade, data, responsável, RG, CPF e cargo.
- **Horários:** data e horário de abertura da sessão, e prazo final de envio das propostas (data e hora). Ficam no resumo da licitação da proposta.
- **Impressão e PDF:** a tabela de itens tem largura fixa por coluna, e os textos e valores quebram dentro da célula, então nenhuma coluna é cortada. O cabeçalho da tabela se repete em cada página e o rodapé traz a empresa e o aviso do sistema.
- **Word:** o logo pode não aparecer no arquivo .doc, porque o Word não abre imagens embutidas desse jeito. No PDF ele aparece.

Migração: `supabase/atualizar-proposta-completa.sql` (já aplicada).

## Envio da proposta ao portal (Fase 2 · Parte 9)

No Gerador de proposta, **Enviar ao portal** abre a janela de envio.

- **Simulação (liberada):** o "portal" é o `SimuladorAdapter` (`worker/adaptadores/SimuladorAdapter.js`). A janela mostra o que seria enviado e a **conferência campo a campo** (valor, marca, modelo, descrição). A opção "Imitar problemas do portal" arredonda o valor e corta a marca, para mostrar a conferência pegando a diferença. Nada sai do servidor.
- **Real (bloqueado):** `POST /api/propostas/:id/enviar` com `modo: "real"` responde **403** até valerem as três condições juntas:
  1. `SELETORES.<portal>.proposta.validado === true` (`worker/adaptadores/seletores.js`);
  2. `PROPOSTA_ENVIO_REAL=permitir` no ambiente do servidor (vazio por padrão);
  3. o usuário digitar o número da proposta na janela.
  Mesmo assim, nenhum adaptador real implementa `cadastrarProposta` ainda: o próximo passo é mapear.
- **Regras puras:** `site/js/dominio/envio-portal.js` (o mesmo arquivo ESM no servidor e no navegador): `prepararEnvio` **bloqueia em vez de arredondar ou cortar** (valor com mais casas do que o portal aceita, marca obrigatória vazia, texto longo demais, item repetido) e `conferirCadastro` compara o enviado com o lido.
- **Regras do portal:** `REGRAS_PORTAL.bll` usa o padrão conservador (2 casas, marca obrigatória) até ser conferido no portal real (`conferido: false`).

### Como mapear o cadastro de proposta da BLL (com a sua conta, uma vez)
1. `npm run mapear` com `ROBO_REAL_HEADLESS=nao` e abra a tela de cadastro de proposta de um pregão **de teste** ou ainda aberto.
2. Copie os seletores para `SELETORES.bll.proposta` (`url`, `linhaItem`, `itemNumero`, `valor`, `marca`, `modelo`, `descricao`, `salvar`, `sucesso`, `erro`). Confira também as casas decimais e os limites de texto e ajuste `REGRAS_PORTAL.bll` (`conferido: true`).
3. Implemente `cadastrarProposta` / `lerPropostaCadastrada` no `BllAdapter` e teste **só lendo** (`lerPropostaCadastrada` numa proposta já cadastrada à mão).
4. Só então marque `proposta.validado: true` e, no servidor, `PROPOSTA_ENVIO_REAL=permitir`. O envio final no portal continua com a confirmação humana.
