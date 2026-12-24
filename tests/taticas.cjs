// Táticas: meta de 20, acerto lento conta, erro volta outro dia, temas pelos erros das partidas. SHOTS=<pasta> guarda imagens.
const { chromium, devices } = require('playwright'), fs = require('fs'), path = require('path'), assert = require('assert'), { Chess } = require('chess.js');
const URL_ = 'file://' + path.join(__dirname, '../dist-single/ChesSken.html') + '#taticas';
const lines = fs.readFileSync(path.join(__dirname, '../src/data/puzzles.txt'), 'utf8').split('\n').map((l) => l.split('|')), T = require('../src/data/themes.json');
const mv = (c, m) => c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }), key = (c) => c.board().flat().filter(Boolean).map((p) => p.color + p.type + p.square).sort().join(' ');
const byPos = new Map(); for (const [id, r, fen, moves, th] of lines) { const c = new Chess(fen + ' 0 1'); mv(c, moves.split(' ')[0]); byPos.set(key(c), { id, r: +r, fen: fen + ' 0 1', moves: moves.split(' '), th }); }
const shot = (p, n) => process.env.SHOTS && p.screenshot({ path: path.join(process.env.SHOTS, `tt-${n}.png`) });
const store = (p) => p.evaluate(() => JSON.parse(localStorage['chessken.taticas'] ?? 'null'));
const board = (p, flip) => p.evaluate((flip) => { const R = document.querySelector('#board').getBoundingClientRect(); return [...document.querySelectorAll('#board .piece')].map((e) => { const r = e.getBoundingClientRect(); let x = Math.floor((r.x + r.width / 2 - R.x) / R.width * 8), y = Math.floor((r.y + r.height / 2 - R.y) / R.height * 8); if (flip) { x = 7 - x; y = 7 - y; } return e.className.match(/\b[wb][kqrbnp]\b/)[0] + 'abcdefgh'[x] + (8 - y); }).sort().join(' '); }, flip);
const current = async (p) => { for (let n = 0; n < 40; n++) { await p.waitForTimeout(100); for (const f of [false, true]) { const z = byPos.get(await board(p, f)); if (z && (z.fen.split(' ')[1] === 'w') === f) { await p.waitForTimeout(220); return z; } } } throw new Error('problema não reconhecido'); };
const play = async (p, m, flip, touch) => { const r = await p.locator('#board').boundingBox(), at = (q) => { let x = q.charCodeAt(0) - 97, y = 8 - q[1]; if (flip) { x = 7 - x; y = 7 - y; } return [r.x + (x + .5) * r.width / 8, r.y + (y + .5) * r.height / 8]; }, hit = (q) => (touch ? p.touchscreen.tap(...at(q)) : p.mouse.click(...at(q)));
  await hit(m.slice(0, 2)); await hit(m.slice(2, 4)); if (m[4]) { const b = p.locator(`.picker .${flip ? 'b' : 'w'}${m[4]}`); await (touch ? b.tap() : b.click()); } };
const solve = async (p, z, touch, from = 1) => { const flip = z.fen.split(' ')[1] === 'w'; for (let i = from; i < z.moves.length; i += 2) { await play(p, z.moves[i], flip, touch); if (i + 2 < z.moves.length) await p.waitForTimeout(720); } await p.waitForSelector('#tactics [data-op=more]'); };
/** Um lance legal que não é a solução nem dá mate. */
const bad = (z) => { const c = new Chess(z.fen); mv(c, z.moves[0]); return c.moves({ verbose: true }).find((m) => m.from + m.to !== z.moves[1].slice(0, 4) && !m.promotion && !m.san.includes('#')); };
(async () => {
  const b = await chromium.launch();
  const page = async (o) => { const c = await b.newContext(o), p = await c.newPage(); p.setDefaultTimeout(6000); p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message)); await p.goto(URL_); return p; };
  const pc = async () => {
    const p = await page({ viewport: { width: 1280, height: 800 } }); await p.waitForSelector('text=Começar as táticas'); assert.match(await p.textContent('#tactics'), /0 de 20 hoje/); await shot(p, 'inicio');
    await p.click('[data-op=go]'); const ids = new Set(), fails = [];
    for (let n = 0; n < 20; n++) {
      const z = await current(p); assert(!ids.has(z.id), 'repetiu'); ids.add(z.id); const d0 = await store(p), r0 = d0?.rating ?? 1215; assert(Math.abs(z.r - r0) < 330, `nível ${z.r} para ${r0}`);
      const flip = z.fen.split(' ')[1] === 'w';
      if (n === 1) { const m = bad(z); await play(p, m.from + m.to, flip); await p.waitForFunction(() => /não é o melhor/.test(document.querySelector('.op-say').textContent)); await p.waitForFunction(() => /Ele (responderia|daria)/.test(document.querySelector('.op-say').textContent)); await shot(p, 'porque'); fails.push(z.id); assert((await store(p)).rating < r0); }
      if (n === 2) { await p.click('[data-op=hint]'); await shot(p, 'dica'); fails.push(z.id); }
      await solve(p, z); const d = await store(p); assert.equal(d.log.length, n + 1); const ok = !fails.includes(z.id); assert.equal(d.log[n][1], +ok); if (ok) assert(d.rating > r0);
      if (n === 0) { await shot(p, 'certo'); assert.match(await p.textContent('.op-say'), /Certo/); assert((await p.locator('.t-tags i').count()) > 0 || !z.th); await p.keyboard.press('ArrowLeft'); await p.click('#tactics [data-op=next]'); await p.waitForTimeout(50); }
      if (n === 1) await shot(p, 'errado');
      if (n % 2) await p.keyboard.press('Enter'); else await p.click('[data-op=more]');
    }
    await p.waitForSelector('text=Meta de hoje feita'); await shot(p, 'dia'); assert.match(await p.textContent('#tactics'), /1 dia seguido.*18 de 20/s); await p.click('[data-op=exit]'); await shot(p, 'inicio2');
    // Amanhã os dois errados voltam e não mexem no rating.
    await p.evaluate(() => { const d = JSON.parse(localStorage['chessken.taticas']); d.log.forEach((e) => e[3]--); for (const k in d.again) d.again[k][1]--; localStorage['chessken.taticas'] = JSON.stringify(d); });
    await p.reload(); await p.waitForSelector('text=2 problemas errados voltam'); await p.click('[data-op=go]'); const z = await current(p), r = (await store(p)).rating; assert(fails.includes(z.id)); await solve(p, z); const d = await store(p); assert.equal(d.rating, r); assert.equal(d.again[z.id][0], 1);
    // Um tema só; guardar e restaurar; o tabuleiro volta ao normal.
    await p.click('[data-op=exit]'); await p.locator('#t-themes summary').click(); await p.locator('#t-themes [data-arg=h]').click(); await p.waitForTimeout(100); for (let k = 0; k < 2; k++) { const q = await current(p); if (!fails.includes(q.id)) assert(q.th.includes('h')); await solve(p, q); await p.click('[data-op=more]'); }
    await p.click('[data-op=exit]'); await p.locator('#op-backup summary').click(); await p.fill('#op-data', JSON.stringify({ ...d, rating: 1500 })); await p.click('[data-op=restore]'); await p.click('[data-op=restore]'); assert.equal((await store(p)).rating, 1500);
    await p.click('[data-tab=board]'); assert.equal(await p.locator('.piece').count(), 32); assert.deepEqual(p.errors, []); console.log('ok táticas no PC');
  };
  const erros = async () => { // temas vêm do que mais custa nas partidas
    const p = await page({ viewport: { width: 1280, height: 800 } }); await p.waitForSelector('text=Ainda não há partidas');
    await p.evaluate(() => new Promise((ok) => { const r = indexedDB.open('chessken'); r.onsuccess = () => { const t = r.result.transaction('partidas', 'readwrite'), s = t.objectStore('partidas'); for (let i = 0; i < 8; i++) s.put({ id: 'x' + i, url: '', date: i, color: 'w', opp: 'a', myElo: 1, oppElo: 1, score: 0, how: '', type: 'blitz', base: 300, inc: 0, sans: ['e4'], clocks: [], opening: '', v: 2, win: [50, 50], slips: [{ ply: 0, kind: 'garfo', phase: 'meio', loss: 40, kept: 1, best: 'e4' }] }); t.oncomplete = ok; }; }));
    await p.reload(); await p.waitForSelector('text=Ataque duplo sofrido'); await shot(p, 'erros'); await p.click('[data-op=go]'); let hit = 0; for (let n = 0; n < 10; n++) { const z = await current(p); if (/[be]/.test(z.th)) hit++; await solve(p, z); if (n === 0) await shot(p, 'erros2'); await p.click('[data-op=more]'); } assert(hit >= 5, `só ${hit} de 10 no tema`); assert.deepEqual(p.errors, []); console.log('ok temas pelos erros');
  };
  const fone = async () => {
    const p = await page({ ...devices['iPhone 15'] }); await p.waitForSelector('text=Começar as táticas'); await shot(p, 'fone'); assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 393); await p.locator('[data-op=go]').tap();
    const z = await current(p), w = await p.locator('#board').boundingBox(); await shot(p, 'fone-jogar'); await solve(p, z, true); await p.waitForTimeout(250); await shot(p, 'fone-certo'); assert.deepEqual(await p.locator('#board').boundingBox(), w); assert(w.width > 380, String(w.width)); const q = await p.locator('#tactics [data-op=more]').boundingBox(); assert(q.y + q.height <= 660); assert.deepEqual(p.errors, []); console.log('ok táticas no celular');
  };
  // Cinco da meta saem das próprias partidas; vale o melhor lance ou outro tão bom; o da partida é erro. Não mexem no rating.
  const minhas = async () => {
    const p = await page({ viewport: { width: 1280, height: 800 } }), sans = 'e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5 Nxf7'.split(' '); await p.waitForSelector('text=Ainda não há partidas');
    // 1: 4.Cxe5?? cai em Dg5; o=outro lance bom (4.c3). 2: mesma partida vista em outra data.
    await p.evaluate((sans) => new Promise((ok) => { const r = indexedDB.open('chessken'); r.onsuccess = () => { const t = r.result.transaction('partidas', 'readwrite'), s = t.objectStore('partidas'); for (let i = 0; i < 6; i++) s.put({ id: 'y' + i, url: 'https://www.chess.com/game/live/' + i, date: 1796000000000 + i, color: 'w', opp: '<b>Rival', myElo: 1, oppElo: 1, score: 0, how: '', type: 'blitz', base: 300, inc: 0, sans, clocks: [], opening: '', v: 2, win: [50, 50, 50, 50, 50, 50, 60, 30, 30, 10], slips: [{ ply: 6, kind: 'tatica', phase: 'abertura', loss: 30, kept: 1, best: 'Nxd4' }] }); t.oncomplete = ok; }; }), sans);
    const seed = (n) => p.evaluate((n) => { const d = JSON.parse(localStorage['chessken.taticas'] ?? '{}'), D = new Date(), t = Math.round(Date.UTC(D.getFullYear(), D.getMonth(), D.getDate()) / 864e5); localStorage['chessken.taticas'] = JSON.stringify({ rating: 1215, rd: 90, mode: '', again: {}, log: Array.from({ length: n }, (_, i) => ['z' + i, 1, 5, t, 1215, 0]) }); }, n);
    const start = async () => { await seed(5); await p.reload(); await p.waitForSelector('text=Posições das suas partidas'); await p.click('[data-op=go]'); await p.waitForSelector('text=Da sua partida contra <b>Rival'); await p.waitForTimeout(1100); };
    await start(); await play(p, 'f3e5', false); await p.waitForSelector('text=foi o que você jogou'); await p.waitForFunction(() => /Ele responderia/.test(document.querySelector('.op-say').textContent)); await shot(p, 'minha-erro'); await play(p, 'f3d4', false); await p.waitForSelector('#tactics [data-op=more]'); await shot(p, 'minha'); let d = await store(p); assert.equal(d.rating, 1215); assert.deepEqual([d.log[5][1], d.log[5][5]], [0, 2]); assert(d.again[d.log[5][0]]); assert.match(await p.textContent('.op-say'), /errou aqui em 6 partidas.*aproveitou/s); await p.click('[data-op=more]'); assert(await current(p));
    await start(); await play(p, 'c2c3', false); await p.waitForSelector('#tactics [data-op=more]'); assert.match(await p.textContent('.op-say'), /Certo.*c3 também resolve/s); assert.equal((await store(p)).log[5][1], 1);
    await start(); await play(p, 'a2a3', false); await p.waitForTimeout(1500); console.log('   a3:', (await p.textContent('.op-say')).slice(0, 60)); await p.click('[data-op=exit]'); assert.deepEqual(p.errors, []); console.log('ok posições próprias');
  };
  // Andar pelos lances a qualquer hora, continuar livremente depois, comentar e refazer as erradas de hoje.
  const rever = async (o, tag, touch) => {
    const p = await page(o), hit = (q) => (touch ? p.locator(q).first().tap() : p.locator(q).first().click()), say = () => p.textContent('.op-say'), n = () => p.locator('#moves [data-ply]').count(), cur = () => p.evaluate(() => +(document.querySelector('#moves .on')?.dataset.ply ?? 0)), op = (k) => `#tactics [data-op=${k}]`, vis = async (k) => { const r = await p.locator(op(k)).first().boundingBox(); assert(r.y + r.height <= p.viewportSize().height && r.x + r.width <= p.viewportSize().width, k + ' cortado'); };
    await p.waitForSelector('text=Começar as táticas'); await hit(op('go')); const ids = [];
    for (let k = 0; k < 3; k++) {
      const z = await current(p); ids.push(z.id); const flip = z.fen.split(' ')[1] === 'w'; assert(await p.locator('#evalbar').isHidden());
      await hit(op('prev')); await p.waitForTimeout(80); assert.equal(await cur(), 0); assert.match(await say(), /Revendo/); await hit(op('next')); await p.waitForTimeout(80); assert.equal(await cur(), 1); await hit(op('next')); await p.waitForTimeout(80); assert.equal(await n(), 1); // avançar não entrega
      const w = await p.locator('#board').boundingBox(); await hit(op('hint')); await p.waitForSelector('text=O lance é'); await vis('follow'); for (let j = 0; j < 12 && !(await p.locator(op('cont')).count()); j++) { await hit(op('follow')); await p.waitForTimeout(600); }
      assert.equal(await n(), z.moves.length); await vis('cont'); await vis('more'); assert.deepEqual(await p.locator('#board').boundingBox(), w);
      if (k === 0) { // comentário, com o cursor preservado quando a tela se redesenha
        assert(await p.locator('#evalbar').isVisible()); if (touch) await hit(op('note')); else await p.keyboard.press('c'); await p.waitForTimeout(50); assert.equal(await p.inputValue('#t-note'), ''); await p.keyboard.type('Não vi o <cavalo> d m'); assert.equal(await p.evaluate(() => document.activeElement.id), 't-note'); await shot(p, tag + '-nota'); await hit(op('note')); assert.match(await say(), /Seu comentário.*<cavalo> d m/s); await shot(p, tag + '-comentado');
        // Continuação sem limite: o motor joga, eu jogo, volto tudo e volto à solução.
        let m = await n(); const over = () => p.evaluate(() => /acaba nesta/.test(document.querySelector('.op-say').textContent)); for (let j = 0; j < 7 && !(await over()); j++) { if (touch || j % 2) await hit(op('cont')); else await p.keyboard.press('m'); await p.waitForFunction((m) => document.querySelectorAll('#moves [data-ply]').length > m || /acaba nesta/.test(document.querySelector('.op-say').textContent), m); m = await n(); }
        await p.waitForTimeout(400); await shot(p, tag + '-livre'); if (!(await over())) await p.waitForFunction(() => /Avaliação para você/.test(document.querySelector('.op-ev').textContent)); await hit(op('first')); await p.waitForTimeout(150); assert.equal(await cur(), 0); await hit(op('next')); await p.waitForTimeout(250);
        const c = new Chess(z.fen); mv(c, z.moves[0]); const q = c.moves({ verbose: true }).find((x) => !x.promotion && !x.san.includes('#')); await play(p, q.from + q.to, flip, touch); await p.waitForFunction(() => document.querySelectorAll('#moves [data-ply]').length === 3); await hit(op('sol')); await p.waitForTimeout(100); assert.equal(await n(), z.moves.length);
      }
      await hit(op(k < 2 ? 'more' : 'exit'));
    }
    let d = await store(p); assert.equal(d.log.length, 3); const r0 = d.rating; assert.match(await p.textContent('.t-wrong'), /Revisar as erradas de hoje/); await shot(p, tag + '-lista'); assert.equal(await p.locator('#t-notes .op-row').count(), 1);
    await hit(op('redo')); for (let k = 0; k < 3; k++) { const z = await current(p); assert(ids.includes(z.id)); assert.match(await say(), /Você errou este hoje/); if (k === 1) { await hit(op('hint')); await p.waitForTimeout(60); } await solve(p, z, touch); assert.match(await say(), k === 1 ? /Ainda difícil/ : /Agora você entendeu/); await hit(op('more')); }
    await p.waitForSelector('text=Uma a uma'); await shot(p, tag + '-resultado'); assert.equal(await p.locator('.t-yes').count(), 2); assert.equal(await p.locator('.g-tag.critico').count(), 1); d = await store(p); assert.equal(d.log.length, 3); assert.equal(d.rating, r0);
    await hit(op('redo')); const z = await current(p); await solve(p, z, touch); await hit(op('more')); await p.waitForSelector('text=Uma a uma'); assert.equal(await p.locator('.t-yes').count(), 3); await hit(op('exit'));
    await p.reload(); await p.waitForSelector('.t-wrong'); assert.match(await p.textContent('.t-wrong'), /3 entendidas/); await p.locator('#t-notes summary').click(); await hit('#t-notes [data-op=open]'); await current(p); await hit(op('note')); assert.match(await p.inputValue('#t-note'), /cavalo/); await p.waitForTimeout(100); await hit(op('exit'));
    await p.locator('#op-backup summary').click(); const copy = await p.inputValue('#op-data'); assert.match(copy, /cavalo/); assert.deepEqual(p.errors, []); console.log('ok revisão, continuação e comentários', tag);
  };
  const jobs = { pc, erros, fone, minhas, rever: () => rever({ viewport: { width: 1280, height: 800 } }, 'r-pc', false), reverFone: () => rever({ ...devices['iPhone 15'] }, 'r-fone', true) };
  await Promise.all(Object.entries(jobs).filter(([k]) => !process.env.SO || process.env.SO.split(',').includes(k)).map(([, f]) => f())); await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
