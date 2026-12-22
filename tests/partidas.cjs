// Busca (API simulada), análise com o motor embutido, ordem pelo custo, base guardada, treino dos erros. SHOTS=<pasta> guarda imagens.
const { chromium, devices } = require('playwright'), fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const URL_ = 'file://' + path.join(__dirname, '../dist-single/ChesSken.html') + '#partidas', PGN = path.join(__dirname, 'partidas.pgn');
const games = fs.readFileSync(PGN, 'utf8').split(/\n(?=\[Event )/).map((pgn, i) => { const t = (k) => pgn.match(new RegExp(`\\[${k} "([^"]*)"`))[1];
  return { url: t('Link'), pgn, time_control: '600', time_class: i % 4 === 3 ? 'blitz' : 'rapid', rules: 'chess', end_time: 1796000000 + i * 86400, white: { username: t('White'), rating: +t('WhiteElo'), result: 'win' }, black: { username: t('Black'), rating: +t('BlackElo'), result: 'win' } }; });
const api = async (ctx) => { const hits = []; await ctx.route('https://api.chess.com/**', (r) => { const u = r.request().url(); hits.push(u); const j = (b, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
  if (!u.includes('/player/jogadorteste/')) return j({ message: 'not found' }, 404);
  if (u.endsWith('/archives')) return j({ archives: ['https://api.chess.com/pub/player/jogadorteste/games/2026/11', 'https://api.chess.com/pub/player/jogadorteste/games/2026/12'] });
  return j({ games: u.endsWith('/12') ? games.slice(4) : [...games.slice(0, 4), { ...games[0], url: 'https://www.chess.com/game/live/9', rules: 'chess960' }] }); }); return hits; };
const shot = (p, n) => process.env.SHOTS && p.screenshot({ path: path.join(process.env.SHOTS, `pt-${n}.png`) });
const finished = (p) => p.waitForFunction(() => document.querySelector('.g-kind') && !document.querySelector('#games [data-op=halt], #games [data-op=work]'), null, { timeout: 50000 });
(async () => {
  const b = await chromium.launch();
  const pc = async () => {
    const c = await b.newContext({ viewport: { width: 1280, height: 800 } }), hits = await api(c), p = await c.newPage(), errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(6000);
    await c.addInitScript(() => { const now = Date.now, d = Date.UTC(2026, 11, 22) - now(); Date.now = () => now() + d; }); await p.goto(URL_); await shot(p, 'inicio');
    await p.fill('#g-user', 'ninguem'); await p.click('[data-op=pull]'); await p.waitForFunction(() => /não conhece/.test(document.querySelector('.g-say').textContent));
    const t0 = Date.now(); await p.fill('#g-user', 'JogadorTeste'); await p.click('[data-op=pull]'); await p.waitForSelector('[data-op=halt]'); await shot(p, 'analisando'); await finished(p); console.log(`   8 partidas analisadas em ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    const db = () => p.evaluate(() => new Promise((ok) => { const r = indexedDB.open('chessken'); r.onsuccess = () => { r.result.transaction('partidas').objectStore('partidas').getAll().onsuccess = (e) => ok(e.target.result); }; }));
    const all = await db(); assert.equal(all.length, 8); assert(all.every((g) => g.slips && g.v && g.win.length === g.sans.length + 1));
    // A ordem na tela é a do custo real, não a da gravidade.
    const cost = {}, raw = {}; for (const g of all) for (const s of g.slips) { cost[s.kind] = (cost[s.kind] ?? 0) + s.loss * s.kept; raw[s.kind] = (raw[s.kind] ?? 0) + s.loss; }
    assert.deepEqual(await p.locator('[data-op=kind]').evaluateAll((x) => x.map((y) => y.dataset.arg)), Object.keys(cost).sort((a, z) => cost[z] - cost[a]));
    if (process.env.VER) for (const g of all) for (const s of g.slips) console.log(g.url.slice(-4), g.color, `${(s.ply >> 1) + 1}${s.ply % 2 ? '...' : '.'}${g.sans[s.ply]}`, s.kind, '-' + s.loss, 'aproveitou', s.kept, 'melhor', s.best, 'resposta', g.sans[s.ply + 1], s.punish ?? '=');
    await shot(p, 'relatorio'); await p.locator('#games').evaluate((e) => { e.scrollTop = 520; }); await shot(p, 'relatorio2'); await p.locator('#games').evaluate((e) => { e.scrollTop = 1200; }); await shot(p, 'relatorio3');
    await p.locator('[data-op=kind]').first().click(); await shot(p, 'tipo'); await p.locator('[data-op=hit]').first().click(); await p.waitForFunction(() => document.querySelectorAll('.marks path').length === 2); await shot(p, 'rever');
    const say = await p.textContent('.op-say'); assert.match(say, /melhor era.*(aproveitou|deixou passar|acabou|se salvou|errou de volta)/s); await p.keyboard.press('ArrowRight'); await p.locator('#games [data-op=exit]').click(); await p.click('#games [data-op=home]');
    // Treino: o lance da partida não vale; o melhor vale.
    const kind = await p.locator('[data-op=kind]').first().getAttribute('data-arg'); await p.locator('[data-op=kind]').first().click(); await p.click('[data-op=train]');
    const { Chess } = require('chess.js'), hs = all.flatMap((g) => g.slips.filter((s) => s.kind === kind).map((s) => ({ g, s }))).sort((x, y) => y.s.loss * y.s.kept - x.s.loss * x.s.kept), h = hs.find((x) => true);
    const drag = async (san) => { const g = new Chess(); for (const s of h.g.sans.slice(0, h.s.ply)) g.move(s); const m = g.move(san), r = await p.locator('#board').boundingBox(), xy = (q) => { let x = q.charCodeAt(0) - 97, y = 8 - q[1]; if (h.g.color === 'b') { x = 7 - x; y = 7 - y; } return [r.x + (x + .5) * r.width / 8, r.y + (y + .5) * r.height / 8]; };
      await p.mouse.move(...xy(m.from)); await p.mouse.down(); await p.mouse.move(...xy(m.to), { steps: 3 }); await p.mouse.up(); if (m.promotion) await p.locator('.promo button, .promotion button').first().click(); };
    const now = (await p.textContent('.op-say')); if (now.includes('Ache')) { await p.waitForTimeout(250); await drag(h.g.sans[h.s.ply]); await p.waitForTimeout(250); assert.match(await p.textContent('.op-say'), /ainda não resolve|O melhor é/); await shot(p, 'treino'); await drag(h.s.best); await p.waitForSelector('#games [data-op=next]'); assert.match(await p.textContent('.op-say'), /Isso/); }
    await p.click('#games [data-op=exit]');
    // Tudo continua lá ao reabrir, sem analisar de novo; a busca repetida não duplica.
    await p.reload(); await p.waitForSelector('.g-kind'); assert.equal(await p.locator('[data-op=halt]').count(), 0); await p.click('[data-op=pull]'); await p.waitForFunction(() => /Nenhuma partida nova/.test(document.querySelector('.g-say').textContent)); assert.equal((await db()).length, 8);
    assert.equal(hits.filter((u) => u.endsWith('/2026/11')).length, 1, 'mês fechado foi lido de novo');
    assert(hits.every((u) => u.startsWith('https://api.chess.com/pub/player/')));
    // Cópia de segurança
    await p.locator('#g-data summary').click(); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-op=export]')]), f = path.join(os.tmpdir(), `chessken-${process.pid}.json`); await dl.saveAs(f);
    await p.click('[data-op=wipe]'); await p.click('[data-op=wipe]'); await p.waitForFunction(() => /Base apagada/.test(document.querySelector('.g-say').textContent)); assert.equal((await db()).length, 0);
    await p.locator('#g-files summary').click(); await p.setInputFiles('#g-file', f); await p.waitForSelector('.g-kind'); assert.equal((await db()).length, 8); fs.unlinkSync(f);
    await p.click('[data-tab=board]'); assert.equal(await p.locator('.piece').count(), 32); assert.deepEqual(errors, []); console.log('ok partidas no PC');
  };
  const fone = async () => {
    const c = await b.newContext({ ...devices['iPhone 15'] }), p = await c.newPage(), errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(6000);
    await c.route('https://api.chess.com/**', (r) => r.abort()); await p.goto(URL_); await shot(p, 'fone-inicio');
    await p.fill('#g-user', 'JogadorTeste'); await p.locator('[data-op=pull]').tap(); await p.waitForFunction(() => /importe um arquivo/.test(document.querySelector('.g-say').textContent)); // bloqueado: explica a saída
    await p.locator('#g-files summary').tap(); assert.equal(await p.locator('.g-links a').count(), 3); await p.setInputFiles('#g-file', { name: 'partidas.pgn', mimeType: 'text/plain', buffer: Buffer.from(games.slice(0, 3).map((g) => g.pgn).join('\n')) }); await finished(p); await shot(p, 'fone-relatorio');
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 393); await p.locator('[data-op=kind]').first().tap(); await p.locator('[data-op=hit]').first().tap(); await p.waitForTimeout(300); await shot(p, 'fone-rever');
    const bd = await p.locator('#board').boundingBox(), o = await p.locator('#games').boundingBox(); assert(o.y >= bd.y + bd.height); assert(bd.width >= 280, 'tabuleiro ' + bd.width); assert.deepEqual(errors, []); console.log('ok partidas no celular');
  };
  // Base de 500: a leitura e a tela não podem travar; análise de versão antiga é refeita; relatório com blocos de 50.
  const grande = async () => {
    const c = await b.newContext({ viewport: { width: 1280, height: 800 } }), p = await c.newPage(), errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(20000);
    const many = Array.from({ length: 500 }, (_, i) => { const g = games[i % 8]; return { ...g, url: `https://www.chess.com/game/live/${50000 + i}`, end_time: g.end_time - i * 40000 }; }); 
    await c.route('https://api.chess.com/**', (r) => { const u = r.request().url(), body = u.endsWith('/archives') ? { archives: ['https://api.chess.com/pub/player/jogadorteste/games/2026/12'] } : { games: many }; r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) }); });
    await p.goto(URL_); assert.equal(await p.inputValue('#g-want'), '500'); await p.fill('#g-user', 'JogadorTeste');
    await p.evaluate(() => { window.gap = 0; let t = performance.now(); const f = () => { const n = performance.now(); window.gap = Math.max(window.gap, n - t); t = n; requestAnimationFrame(f); }; f(); });
    const t0 = Date.now(); await p.click('[data-op=pull]'); await p.waitForFunction(() => /500 partidas novas/.test(document.querySelector('.g-say').textContent)); console.log(`   500 partidas lidas em ${((Date.now() - t0) / 1000).toFixed(1)} s, maior travada ${Math.round(await p.evaluate(() => window.gap))} ms`);
    await p.waitForFunction(() => /Falta/.test(document.querySelector('.op-today p').textContent)); await shot(p, 'grande'); await p.click('[data-op=halt]'); await p.waitForSelector('[data-op=work]'); assert.equal(await p.locator('#g-want').count(), 0);
    // Completa a base com análises prontas e reabre.
    await p.evaluate(() => new Promise((ok) => { const r = indexedDB.open('chessken'); r.onsuccess = () => { const s = r.result.transaction('partidas', 'readwrite'), o = s.objectStore('partidas'); o.getAll().onsuccess = (e) => { const l = e.target.result, d = l.filter((g) => g.v); l.forEach((g, i) => { if (!g.v) { const m = d.find((x) => x.sans.join() === g.sans.join()); if (m) o.put({ ...g, slips: m.slips, win: m.win, v: m.v }); } }); }; s.oncomplete = ok; }; }));
    const t1 = Date.now(); await p.reload(); await p.waitForSelector('.g-kind'); console.log(`   relatório de 500 aberto em ${Date.now() - t1} ms`); await p.waitForSelector('text=Sua evolução'); await p.locator('h3', { hasText: 'Sua evolução' }).evaluate((e) => e.scrollIntoView()); await shot(p, 'evolucao'); assert.deepEqual(errors, []); console.log('ok base de 500');
  };
  const only = process.env.SO; await Promise.all([pc, fone, grande].filter((f) => !only || only === f.name).map((f) => f())); await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
