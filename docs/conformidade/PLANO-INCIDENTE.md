# Plano de resposta a incidente de segurança (LGPD art. 48)

Responsável: [PREENCHER: encarregado/DPO] · Substituto: [PREENCHER]

## Em até 1 hora — conter
1. Desligar o que vaza: flags no Render (ROBO_*=0), revogar chaves (Supabase service_role, Mercado Pago, Resend, Gemini, Anthropic), trocar senhas de painel.
2. Preservar provas: exportar logs do Render, `robo_acoes` e logs do Supabase. **Não apagar nada.**

## Em até 24 horas — avaliar
3. Que dados? De quantas pessoas/empresas? Há CPF, CNPJ, documentos, senha?
4. Há risco ou dano relevante aos titulares? (Resolução CD/ANPD nº 15/2024)

## Em até 3 dias úteis — comunicar (se houver risco relevante)
5. **ANPD**: formulário de comunicação de incidente no site da ANPD.
6. **Titulares afetados**: e-mail claro — o que houve, quais dados, o que fizemos, o que a pessoa deve fazer, contato do encarregado.

## Depois
7. Corrigir a causa, testar, registrar no `RELATORIO.md` com data, o que houve e a correção. Guardar o registro por 5 anos.

## Contatos
- Supabase (suporte do projeto), Render (suporte), Mercado Pago (segurança), ANPD (www.gov.br/anpd).
