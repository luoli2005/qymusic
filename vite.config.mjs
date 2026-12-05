import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const local = name => fileURLToPath(new URL(name, import.meta.url));
export default defineConfig({
  root: local('./src/renderer'),
  publicDir: local('./public'),
  base: './',
  plugins: [react()],
  build: { outDir: local('./dist/renderer'), emptyOutDir: true,
    rolldownOptions: { input: [local('./src/renderer/index.html'),local('./src/renderer/desktop-lyrics.html')] } },
});
