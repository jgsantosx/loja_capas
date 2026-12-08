// Desenvolvimento: recompila (pacote compartilhado + API) a cada alteração e reinicia a API.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const observar = (projeto, aoCompilar) => {
  const p = spawn(process.execPath, [tsc, '-p', projeto, '--watch', '--preserveWatchOutput'], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  p.stdout.on('data', (b) => {
    process.stdout.write(b);
    if (/Found 0 errors/.test(String(b))) aoCompilar?.();
  });
  return p;
};

let api;
const processos = [
  observar('../../packages/shared/tsconfig.build.json'),
  observar('tsconfig.build.json', () => {
    api ??= spawn(
      process.execPath,
      ['--watch', '--env-file-if-exists=../../.env', 'dist/main.js'],
      { stdio: 'inherit' },
    );
  }),
];

const encerrar = () => {
  for (const p of [...processos, api]) p?.kill();
  process.exit(0);
};
process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);
