# LicitaHub: visão da evolução (referência para todas as partes)

> Documento de referência. Cada parte lê este arquivo e o `STATUS.md` (mesma pasta) antes de começar.

## O que é
Plataforma para empresas (muitas pequenas e MEIs) que vendem para o governo por licitação:
encontrar licitações, montar propostas, disputar lances nos portais (BLL, Compras.gov, Licitanet,
Portal de Compras Públicas etc.) e, ao ganhar, enviar documentos rapidamente.

## O problema
- Sair da plataforma para vários portais e links externos.
- Digitar a mesma informação várias vezes (proposta, marcas, preços, realinhada, declarações).
- Perder convocação no chat da disputa e ser desclassificado por prazo.
- Não saber rápido o que ganhou, quanto ganhou e se a margem é boa.
- Pedir o catálogo do fabricante de novo a cada licitação.
- Não conseguir acompanhar várias disputas ao mesmo tempo.

Pedido dos usuários: "tudo integrado, numa plataforma só, sem redigitar". O robô de lance é o
recurso que mais decide retenção, desde que funcione bem.

## Fluxo-alvo
Encontrar a licitação → montar a proposta (ou importar do Excel) → enviar ao portal
automaticamente → robô de lance disputa → monitorar o chat com prioridade → apurar o que ganhou →
gerar proposta realinhada e catálogo → assinar e enviar dentro do prazo.

## Plano: 10 partes em 2 fases
Cada parte: leitura e plano → aguarda "ok" → implementa → testa → atualiza `STATUS.md`.

### Fase 1: Robô / Disputas (organização e controle) · **concluída em 01/12/2026** ([FASE1.md](FASE1.md))
1. **Leitura e base**: mapear o projeto; criar tipos, utilitários, mocks e o `STATUS.md`. Sem mudança visível.
2. **Priorização de mensagens e alertas**: chat em vermelho (chamaram minha empresa), verde (aviso geral) e lido; som só para o crítico; botão de silenciar.
3. **Ganhos, margem e histórico**: resumo de ganhos/perdas, valor ganho, margem, alerta de preço perigosamente baixo, exportação e histórico de ações.
4. **Busca e filtros**: filtros enxutos, filtros salvos, destaque do termo buscado, inclusive quando aparece só nos itens do edital.
5. **Revisão da Fase 1**: bugs, segurança, acessibilidade, testes e documentação.

### Fase 2: Tudo dentro da plataforma · **concluída em 01/12/2026** (envio real ao portal e lances reais aguardam o mapeamento da BLL)
6. **Proposta realinhada automática**: fechou a disputa, sai a proposta com os itens ganhos; contagem regressiva do prazo; declaração de exequibilidade.
7. **Biblioteca de catálogos**: guardar o catálogo do fabricante uma vez, sugerir o certo para cada item ganho, gerar o PDF.
8. **Cadastro de proposta + Excel**: marca, preço, preço mínimo, custo; importar/exportar planilhas.
9. **Envio ao portal**: enviar a proposta automaticamente ao primeiro portal e conferir o cadastrado.
10. **Robô de lance**: disputa autônoma com travas rígidas (nunca abaixo do mínimo), parada de emergência, simulação e auditoria.

## Princípios (valem para todas as partes)
- Não quebrar o que funciona, em especial a **Home** e o **layout do Robô**. Mudanças retrocompatíveis.
- Código limpo e modular: regras de negócio em funções puras com testes; componentes só exibem; reaproveitar design e componentes existentes.
- Sem dados inventados: o que o backend não tem vira mock marcado com `TODO(integração)`. Nada futuro aparece como pronto.
- Dinheiro em **centavos inteiros**.
- Segurança primeiro (sobretudo Partes 9 e 10): credenciais e certificados protegidos, respeito às regras e termos de cada portal, modo simulação antes do real, nada no portal real sem autorização do responsável.
- Planos aprovados antes de cada implementação. Dependência nova só com justificativa e aprovação.
- Interface e respostas em português do Brasil.

## Contexto técnico (levantado em 01/12/2026)
- Back-end: Node ≥22 (ESM), Hono, Supabase, zod; IA via Gemini/Claude; Playwright opcional no `worker/`.
- Front-end: HTML/CSS/JS puro em `site/` (sem bundler nem framework).
  - Home: `site/js/modulos/home.js`
  - Robô: `site/js/modulos/robo.js`, `robo-feed.js`, `disputas.js` e `site/js/robo-*.js` (motor, análise, ao vivo, portais, real)
  - Regras de proposta: `site/js/propostas-regras.js`
- Robô no servidor: `src/robo/` (motor, análise); adaptadores de portal em `worker/adaptadores/` (hoje só BLL).
- Testes: `node --test` em `testes/` (sem dependência extra). Migrações SQL em `supabase/`.
