# LicitaHub · Fase 1 (Robô / Disputas): entrega

> Resumo da Fase 1 para quem vai testar ou continuar o trabalho. Detalhes técnicos de cada parte: [STATUS.md](STATUS.md). Visão geral: [VISAO.md](VISAO.md).

## O que foi entregue

| Parte | O que o usuário ganha |
|---|---|
| 1. Base | Nada visível. Tipos, utilitários (texto, CNPJ, dinheiro em centavos, armazenamento seguro), adaptadores e dados de teste fictícios |
| 2. Mensagens e alertas | Na Sala de pregão, as mensagens que chamam a empresa ficam em **vermelho** ("Ação necessária"), com o trecho destacado; os avisos gerais ficam em verde. Contadores nos itens, filtro "Me chamaram / Não lidas", marcar como lida, apelido por disputa ("fornecedor 06") e **alerta sonoro só para chamada nova**, com botão de silenciar |
| 3. Ganhos e margem | Botão **Resultados** no Robô: ganhos, perdas, valor ganho, margem média, preço em risco (abaixo do custo, do mínimo ou com margem < 5%), exportação CSV e **histórico de ações** |
| 4. Busca | Chips "Filtrando por:" removíveis, **filtros salvos** com nome e aviso quando a palavra buscada aparece **só nos itens** do edital, com atalho para o item |
| 5. Revisão | Correções abaixo, acessibilidade, testes e esta documentação |

## Correções da revisão (Parte 5)
- **Modo real:** as mensagens passaram a usar o id do evento do banco. Depois de recarregar a página, a mensagem lida continua lida e o alerta não toca de novo. Mensagens reenviadas na reconexão contam como histórico, sem som.
- **Lances fora dos contadores:** continuam aparecendo na sala com o selo verde, mas não contam como "não lidas" (antes a sala movimentada ficava com centenas de avisos).
- **Botão de som:** o primeiro clique real era perdido (corrigido na Parte 3).
- **Salvar filtro:** Enter no campo do nome salva.
- **"Tipo de contratação" na busca:** o visual de "pílula dentro de pílula" (que vinha do script de animação de texto) foi corrigido só no CSS.
- **Acessibilidade:** abas da janela de Resultados com `tabpanel` e navegação por setas, foco visível nos chips e botões novos, aviso de "som bloqueado" anunciado ao leitor de tela.

## Segurança (revisado)
- Tudo o que vem do portal ou do usuário passa por escape antes de ir para a tela (`LH.esc` / `destacarHtml`).
- CSV com proteção contra injeção de fórmula (`=`, `+`, `-`, `@`).
- Tabela `robo_acoes`: RLS por organização, `user_id` sempre o de quem está logado, append-only (sem update/delete) e data do servidor.
- Nada foi enviado a portais. Nenhuma credencial foi tocada.
- Avisos do Supabase Security Advisor **anteriores** à Fase 1, não alterados: funções `SECURITY DEFINER` executáveis por `anon`/`authenticated` (`eh_membro`, `tem_papel` etc.), tabelas com RLS sem política (acesso só pelo servidor) e proteção contra senha vazada desligada no Auth. Vale uma revisão própria.

## Pendências (backend / decisões)
| Pendência | Situação |
|---|---|
| Criar a tabela `robo_acoes` no Supabase | **Pendente.** Rodar `supabase/atualizar-robo-acoes.sql` no SQL Editor. Sem ela, o histórico fica só no navegador |
| "Lido" das mensagens no banco (`chat_mensagens.lida`) | Hoje fica no navegador |
| Apelido da empresa por pregão vindo do portal | Hoje o usuário informa |
| Marca do item no robô | Não existe em `robo_itens` |
| Filtros salvos no banco (`filtros_salvos`) | Hoje ficam no navegador |
| Trecho do item encontrado, devolvido pela busca do banco | Hoje aparece ao clicar em "Ver o item" |
| Monitoramento de Chat usando o mesmo classificador | Não feito |
| Limite de "margem baixa" (5%) configurável por item | Fixo no código |

## Como testar (roteiro manual)
1. `npm run servidor` → http://localhost:8787 (ou o modo demonstração).
2. **Sua empresa:** cadastre um CNPJ e a razão social.
3. **Robô → Sala simulada:** clique num item. Na aba "Lances ao vivo", informe o apelido "fornecedor 06" e clique uma vez na página (libera o som).
4. No console do navegador: `LH.roboAoVivo.falar('Pregoeiro', 'Fornecedor 6, envie os documentos em 2 horas.', 'robo-chat__msg--oficial', { itemId: LH.roboAoVivo.lista()[0].id })`. A mensagem fica vermelha, o item sobe, toca 1 vez.
5. "Fornecedor 16, …" e "Senhores fornecedores, …" ficam verdes e não tocam.
6. Marcar como lida, recarregar a página e conferir que continua lida.
7. **Resultados:** abrir, filtrar, exportar CSV e ver a aba Histórico.
8. **Buscar Licitações:** buscar "papel" em SP, tirar um chip, salvar o filtro (Enter), reaplicar pelo "Meus filtros".

## Testes automáticos
- `npm test`: **273 testes**, todos passando (eram 227 antes da Fase 1).
- Domínio: `testes/dominio-*.test.js`. Banco (PGlite): `testes/schema.test.js`, incluindo a RLS de `robo_acoes`.
- Não há lint, typecheck nem build no projeto. A validação usa `node --check` em todos os JS do site, além dos testes.
- Não há teste automático de tela. A verificação visual foi feita com Playwright + Microsoft Edge (scripts fora do repositório).
