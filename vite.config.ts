import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { viteSingleFile } from 'vite-plugin-singlefile';

// "arquivo?b64" embute um binário como texto: o motor precisa funcionar sem rede e em file://.
const b64 = { name: 'b64', enforce: 'pre' as const, load(id: string) { if (id.endsWith('?b64')) return `export default ${JSON.stringify(readFileSync(id.slice(0, -4)).toString('base64'))}`; } };

// "single" gera um único HTML que abre com duplo clique, sem servidor.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'single' ? [b64, viteSingleFile()] : [b64],
  publicDir: mode === 'single' ? false : 'public',
  build: { outDir: mode === 'single' ? 'dist-single' : 'dist' },
}));
