// O app instalado precisa abrir sem rede.
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const T = { html: 'text/html', js: 'text/javascript', css: 'text/css', woff2: 'font/woff2', png: 'image/png' }, dist = path.join(__dirname, '../dist');
const srv = http.createServer((q, r) => { const f = path.join(dist, q.url === '/' ? 'index.html' : q.url); if (!fs.existsSync(f)) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': T[f.split('.').pop()] ?? 'application/json' }).end(fs.readFileSync(f)); });
srv.listen(0, async () => {
  const b = await chromium.launch(), c = await b.newContext(), p = await c.newPage(); p.setDefaultTimeout(5000);
  await p.goto(`http://localhost:${srv.address().port}/`);
  await p.evaluate(async () => { await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r)); });
  srv.closeAllConnections(); await new Promise((r) => srv.close(r));
  await p.reload(); assert.equal(await p.locator('.piece').count(), 32);
  assert(await p.evaluate(async () => { await document.fonts.ready; return [...document.fonts].some((f) => f.status === 'loaded'); }), 'fonte offline');
  console.log('ok abre sem rede'); await b.close();
}).unref();
