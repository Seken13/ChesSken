// Gera os ícones do app (rode com: npm run icons).
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const svg = fs.readFileSync(path.join(root, 'src/pieces/chessken/wN.svg'), 'base64');
(async () => {
  const b = await chromium.launch();
  for (const s of [180, 192, 512]) {
    const p = await b.newPage({ viewport: { width: s, height: s } });
    await p.setContent(`<body style="margin:0;height:100vh;background:linear-gradient(#8cc152,#6a9c3a);display:grid;place-items:center"><img style="width:68%" src="data:image/svg+xml;base64,${svg}">`);
    await p.screenshot({ path: path.join(root, `public/icon-${s}.png`) });
  }
  await b.close();
})();
