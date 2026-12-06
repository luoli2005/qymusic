import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

await build({
  entryPoints: { 'main/index': 'src/main/index.cjs', 'preload/index': 'src/preload/index.cjs',
    'preload/desktop-lyrics': 'src/preload/desktop-lyrics.cjs' },
  outdir: 'dist',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron', 'original-fs'],
});

// esbuild inlines both lyric codec dependencies in the packaged main process.
const require = createRequire(import.meta.url);
const codec = require.resolve('qrc-decoder');
const pako = createRequire(codec).resolve('pako');
const notices = await Promise.all([
  readFile(join(dirname(codec), '../LICENSE'), 'utf8'),
  readFile(join(dirname(pako), 'LICENSE'), 'utf8'),
]);
await writeFile('dist/main/lyric-codec-notices.txt', 'qrc-decoder\n' + notices[0] + '\n\npako\n' + notices[1]);
