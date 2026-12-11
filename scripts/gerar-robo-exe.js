// Gera o LicitaHub-Robo.exe (robô local do Compras.gov.br em um arquivo só, sem instalar Node).
//   npm run robo-exe   ->   site/downloads/LicitaHub-Robo.exe
// Como: esbuild junta worker/robo-local.js + playwright-core num .cjs; o Node "SEA"
// (Single Executable Application) embute esse .cjs numa cópia do node.exe.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const raiz = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const tmp = join(raiz, '.dados', 'robo-exe');
const saida = join(raiz, 'site', 'downloads');
mkdirSync(tmp, { recursive: true });
mkdirSync(saida, { recursive: true });

const entrada = join(tmp, 'entrada.mjs');
// O .exe liga o modo "programa" (pede a chave, segura a janela aberta no fim).
// (dois imports em ordem: o primeiro liga a variável antes do robô carregar)
writeFileSync(join(tmp, 'modo-exe.mjs'), "process.env.LICITAHUB_ROBO_EXE = '1';\n");
writeFileSync(entrada, `import './modo-exe.mjs';\nimport ${JSON.stringify(join(raiz, 'worker', 'robo-local.js').replace(/\\/g, '/'))};\n`);

await build({
  entryPoints: [entrada],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: join(tmp, 'robo.cjs'),
  // O playwright-core tem partes opcionais que o robô não usa (só liga no Chrome já aberto).
  external: ['electron', 'chromium-bidi/*', 'playwright-core/lib/vite/*'],
  logLevel: 'warning',
  banner: { js: 'const import_meta_url = require("url").pathToFileURL(__filename).href;' },
  define: { 'import.meta.url': 'import_meta_url' },
});

writeFileSync(join(tmp, 'sea.json'), JSON.stringify({ main: join(tmp, 'robo.cjs'), output: join(tmp, 'robo.blob'), disableExperimentalSEAWarning: true }));
execFileSync(process.execPath, ['--experimental-sea-config', join(tmp, 'sea.json')], { stdio: 'inherit' });

const exe = join(saida, 'LicitaHub-Robo.exe');
rmSync(exe, { force: true });
copyFileSync(process.execPath, exe);
execFileSync(process.execPath, [join(raiz, 'node_modules', 'postject', 'dist', 'cli.js'), exe, 'NODE_SEA_BLOB', join(tmp, 'robo.blob'),
  '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'], { stdio: 'inherit' });
// .zip para publicar (Supabase Storage, bucket público "downloads": o plano limita 50 MB por arquivo).
// Nome VERSIONADO (nunca sobrescreve o zip de outra versão no Storage: rollback = voltar o link).
const { VERSAO_ROBO_LOCAL } = await import('../worker/robo-local-protocolo.js');
const zip = join(saida, `LicitaHub-Robo-${VERSAO_ROBO_LOCAL}.zip`); // diferente do licitahub-robo.zip da extensão (o Windows não diferencia maiúsculas)
rmSync(zip, { force: true });
execFileSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${exe}' -DestinationPath '${zip}' -CompressionLevel Optimal`], { stdio: 'inherit' });
console.log(`Pronto: ${exe}
Publicar: ${zip} -> Supabase Storage downloads/LicitaHub-Robo-${VERSAO_ROBO_LOCAL}.zip (sem x-upsert: nunca sobrescreve)`);
