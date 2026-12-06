// Teste de viabilidade (Parte 0): o gov.br aceita o login por certificado A1 vindo do robô?
// Só faz login e para: não abre sala, não envia proposta, não dá lance.
//
// Uso (a senha do .pfx fica numa variável de ambiente, nunca no código):
//   PowerShell:  $env:CERT_SENHA = Read-Host -MaskInput 'Senha do certificado'
//                node scripts/testar-certificado-comprasgov.js C:\caminho\A1.pfx [--ver]
//   --ver  abre o navegador na tela (sem ele, roda escondido como no servidor).
import { readFileSync } from 'node:fs';
import { ComprasnetAdapter } from '../worker/adaptadores/ComprasnetAdapter.js';

const arquivo = process.argv[2];
const ver = process.argv.includes('--ver');
const senha = process.env.CERT_SENHA;
if (!arquivo || !senha) {
  console.error('Uso: defina CERT_SENHA e rode: node scripts/testar-certificado-comprasgov.js <arquivo.pfx> [--ver]');
  process.exit(1);
}

const robo = new ComprasnetAdapter({
  credencial: { tipo: 'certificado', pfx: readFileSync(arquivo).toString('base64'), senhaCertificado: senha },
  carregarPlaywright: () => import('playwright'),
  permitirNaoValidado: true,
  headless: !ver,
  log: () => {},
});

const inicio = Date.now();
try {
  await robo.abrir();
  await robo.login();
  const url = new URL(robo.pagina.url());
  console.log(`OK: login por certificado aceito em ${((Date.now() - inicio) / 1000).toFixed(1)} s. Página: ${url.host}${url.pathname}`);
} catch (e) {
  console.error(`FALHOU (${e.codigo || e.tipo || 'erro'}): ${e.message}`);
  process.exitCode = 1;
} finally {
  if (ver) await new Promise((r) => setTimeout(r, 15_000));
  await robo.navegador?.close().catch(() => {});
}
