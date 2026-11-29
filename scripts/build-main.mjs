import { build } from 'esbuild';

await build({
  entryPoints: { 'main/index': 'src/main/index.cjs', 'preload/index': 'src/preload/index.cjs' },
  outdir: 'dist',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron', 'original-fs'],
});
