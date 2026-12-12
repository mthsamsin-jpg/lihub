# Resumo — lances na BLL (12/12/2026)

**Achado principal [FATO]:** o LicitaHub **nunca tentou** um lance na BLL. O banco tem 0 sessões, 0 itens, 0 eventos e 0 lances da BLL; o Compras.gov tem 16 sessões. Não há recusa a explicar. O caminho de lance existe, mas nunca rodou, e tem defeitos que vão aparecer no 1º uso.

**Como é hoje:** o lance da BLL roda **no servidor** (Chromium headless no Render, login do cofre), não no robô do PC. O robô do PC só atende o Compras.gov. Nenhuma peça nova do Compras.gov chega à BLL: regra única V3, fases completas, toasts, reentrada, push, modo captura e pré-voo. Lease, PARAR TUDO e executorV2 valem para a BLL.

**Causas confirmadas (por impacto):**
1. O modal de lance **nunca foi capturado**. `#Value`, `#PerformBidBtn` e `#Ranking` são hipótese, mas `validado: true` libera o lance (P0).
2. O lance usa **reCAPTCHA v3** e roda headless no servidor, o que pode ser barrado. **Não vamos contornar.** Proposta: lance no Chrome da pessoa (P0).
3. Nenhum item ou sessão BLL foi criado (P0).
4. A lista de lotes **não reconhece o nosso lance**, e o robô pode cobrir a si mesmo (P0).
5. O intervalo mínimo e o cronômetro **não são lidos** (P1).
6. A etapa fechada/aleatória não está mapeada; um texto com "fechad" **encerra a sessão** (P1, texto PENDENTE).
7. `placeBid` ignora `{manual}` e não tem a regra V3 (P1).
8. Pessoa física não tem caminho na BLL (P1).
9. O valor vai com 2 casas (P2).

**Prova:** `testes/bll-diagnostico.test.js` (C1–C8, 8/8 verdes; caracterizam o comportamento atual).

**Plano (só proposta):** 8 etapas A–H, todas com flag desligada.
- A: captura em SOMBRA.
- B: leitura V2.
- C: simulador.
- D: decisão PC × servidor.
- E: lance V3.
- F: casas decimais.
- G: travar `validado` sem prova.
- H: pregão de teste.

**Depende de você:**
- login OPERADOR na BLL + um processo em disputa para a SOMBRA;
- um edital BLL de valor baixo;
- ler os termos da BLL sobre automação;
- decidir PC × servidor e PF × empresa.

Detalhes: `RELATORIO.md`.
