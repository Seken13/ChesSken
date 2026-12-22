import { readFileSync, writeFileSync, rmSync } from 'node:fs';
// O arquivo avulso não tem manifest/ícones ao lado: remove as referências.
const html = readFileSync('dist-single/index.html', 'utf8')
  .replace(/\s*<link rel="(manifest|apple-touch-icon|icon)"[^>]*>/g, '');
writeFileSync('dist-single/ChesSken.html', html);
rmSync('dist-single/index.html');
