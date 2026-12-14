# Deploy da conformidade — só depois de 16/12 às 12:00, com "pode seguir"

## Ordem
1. Conferir: 0 sessões de robô ativas e nenhum pregão de 30 min atrás até 2 h à frente.
2. **Parada 2 (autorizada):** aplicar `supabase/conformidade/2026-12-14-consentimentos.sql` no Supabase. Conferir depois:
   `select column_name from information_schema.columns where table_name='consentimentos';` → tem `ip`, `user_agent`, `conta_excluida_em`.
   Rollback: bloco comentado no fim do mesmo arquivo.
3. `node scripts/deploy-seguro.js` → push → Render "Manual Deploy".
4. Conferir no ar: /privacidade, /termos, /cookies, /exclusao-de-dados, /cancelamento (200), banner aparece, rodapé com CNPJ.
5. Configurar o Resend (abaixo), se ainda não estiver.
6. Depois de alguns dias, ligar a CSP de verdade (abaixo).

## Passo a passo: chave do Resend no Render (você faz)
Serve para o comprovante de cancelamento chegar por e-mail. Sem ela, o cancelamento funciona e o protocolo aparece na tela, mas o e-mail não sai.
1. Entre em **resend.com** e faça login (ou crie a conta).
2. Menu **Domains** → **Add Domain** → digite `usolicitahub.com.br`. O Resend mostra alguns registros (TXT/MX).
3. No painel onde o domínio está (ex.: Registro.br → DNS), crie esses registros exatamente como o Resend mostrou. Volte ao Resend e clique **Verify** (pode levar alguns minutos).
4. Menu **API Keys** → **Create API Key** → nome `licitahub-render`, permissão **Sending access** → **Create**. Copie a chave (começa com `re_`). **Não cole no chat.**
5. Entre em **dashboard.render.com** → serviço **lihub** → aba **Environment**.
6. **Add Environment Variable**: nome `RESEND_API_KEY`, valor = a chave copiada.
7. Outra variável: `EMAIL_REMETENTE` = `nao-responda@usolicitahub.com.br`.
8. **Save Changes** (o Render reinicia sozinho). Faça isso **fora de horário de pregão**.
9. Teste: me avise e eu confiro no log que "recibo.cancelamento.falhou" não aparece.

## Ligar o bloqueio de conteúdo de outros sites (CSP) — preparado, NÃO ligado
Hoje vai em modo "só relatar" (não bloqueia nada).
1. Com o site no ar, abra usolicitahub.com.br e o painel, aperte F12 → aba **Console**, e navegue: login, pagamento, robô.
2. Se aparecer aviso "Content-Security-Policy-Report-Only … violates", me mande o texto (sem dados pessoais) para eu liberar o endereço.
3. Sem avisos por alguns dias: no Render → lihub → Environment → `CSP_MODO` = `aplicar` → Save (fora de pregão).
4. Rollback: apagar `CSP_MODO` (volta a só relatar) ou `CABECALHOS_SEGURANCA=0` (desliga todos os cabeçalhos novos).
