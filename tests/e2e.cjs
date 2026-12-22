// Teste de ponta a ponta no arquivo único. SHOTS=<pasta> salva capturas de tela.
const { chromium } = require('playwright'), path = require('path'), assert = require('assert');
const URL_ = 'file://' + path.join(__dirname, '../dist-single/ChesSken.html'), SHOTS = process.env.SHOTS;
(async () => {
  const b = await chromium.launch();
  const open = async (ctxOpts, saved) => {
    const c = await b.newContext(ctxOpts), p = await c.newPage(); p.setDefaultTimeout(5000);
    p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
    await p.goto(URL_);
    // Semear depois de abrir: um addInitScript que toca o localStorage faz o Chromium perdê-lo em file://.
    if (saved) { await p.evaluate((s) => { localStorage['chessken.game'] = JSON.stringify(s); }, saved); await p.reload(); }
    p.at = async (sq) => { const r = await p.locator('#board').boundingBox(), fl = JSON.parse(await p.evaluate(() => localStorage['chessken.game'])).flipped;
      let x = sq.charCodeAt(0) - 97, y = 8 - sq[1]; if (fl) { x = 7 - x; y = 7 - y; } return [r.x + (x + .5) * r.width / 8, r.y + (y + .5) * r.height / 8]; };
    p.tapSq = async (sq) => { const q = await p.at(sq); await (ctxOpts.hasTouch ? p.touchscreen.tap(...q) : p.mouse.click(...q)); };
    p.dragSq = async (a, z, button = 'left') => { await p.mouse.move(...await p.at(a)); await p.mouse.down({ button }); await p.mouse.move(...await p.at(z), { steps: 6 }); await p.mouse.up({ button }); };
    p.sans = async () => JSON.parse(await p.evaluate(() => localStorage['chessken.game'])).sans.join(' ');
    p.placed = async () => { await p.waitForTimeout(260); // cada peça está desenhada na casa certa?
      return p.evaluate(() => { const R = document.querySelector('#board').getBoundingClientRect(); return [...document.querySelectorAll('.piece')].map((e) => { const r = e.getBoundingClientRect(); return e.className.match(/[wb][kqrbnp]\b/)[0] + ((r.x - R.x) / R.width * 8).toFixed(1) + ',' + ((r.y - R.y) / R.height * 8).toFixed(1); }).sort().join(' '); }); };
    p.shot = async (n) => { if (SHOTS) { await p.waitForTimeout(250); await p.screenshot({ path: `${SHOTS}/${n}.png` }); } };
    return p;
  };
  const first = await open({ viewport: { width: 1280, height: 800 } }), initial = await first.placed();
  const ok = (n) => console.log('ok', n);

  // Cenários independentes, em paralelo.
  const pc = async () => {
  const p = await open({ viewport: { width: 1280, height: 800 } });
  
  await p.dragSq('e2', 'e4'); await p.tapSq('e7'); await p.tapSq('e5');
  assert.equal(await p.sans(), 'e4 e5'); ok('arrastar e clicar');
  await p.dragSq('g1', 'g5'); assert.equal(await p.sans(), 'e4 e5'); ok('lance ilegal volta');
  await p.tapSq('g1'); await p.tapSq('g1');
  await p.dragSq('g1', 'f3'); await p.dragSq('b8', 'c6'); await p.dragSq('f1', 'b5'); await p.dragSq('a7', 'a6'); await p.dragSq('b5', 'c6'); await p.dragSq('d7', 'c6');
  await p.mouse.move(...await p.at('e1')); await p.mouse.down(); await p.mouse.move(...await p.at('g1'), { steps: 4 }); await p.shot('pc-arrastando'); await p.mouse.up();
  assert.match(await p.sans(), /O-O$/); ok('roque');
  await p.dragSq('c6', 'd4', 'right'); await p.dragSq('c8', 'g4', 'right'); await p.dragSq('g1', 'f3', 'right'); await p.dragSq('g8', 'e7', 'right'); await p.dragSq('e5', 'e5', 'right');
  assert.equal(await p.locator('.marks path').count(), 4); await p.shot('pc-setas'); ok('setas');
  const end = await p.placed();
  for (let i = 0; i < 9; i++) await p.keyboard.press('ArrowLeft');
  assert.equal(await p.placed(), initial);
  for (let i = 0; i < 9; i++) await p.keyboard.press('ArrowRight');
  assert.equal(await p.placed(), end); ok('ida e volta rápida pelo histórico');
  await p.keyboard.press('ArrowUp'); await p.keyboard.press('ArrowDown'); assert.equal(await p.placed(), end);
  await p.keyboard.press('f'); await p.tapSq('g8'); await p.tapSq('f6'); assert.match(await p.sans(), /Nf6$/); ok('tabuleiro virado');
  await p.reload(); assert.match(await p.sans(), /Nf6$/); assert.equal((await p.placed()).split(' ').length, 30); ok('partida salva');
  await p.click('[data-ply="3"]'); await p.dragSq('g8', 'f6'); assert.equal(await p.sans(), 'e4 e5 Nf3 Nf6');
  await p.click('#toast button'); assert.match(await p.sans(), /O-O Nf6$/); ok('substituir lances e desfazer');
  await p.locator('#steps [data-do=first]').click(); await p.locator('#steps [data-do=next]').click(); assert.equal(await p.evaluate(() => document.querySelector('.on').dataset.ply), '1');
  { const r = await p.locator('#steps [data-do=next]').boundingBox(); await p.mouse.move(r.x + 9, r.y + 9); await p.mouse.down(); await p.waitForTimeout(900); await p.mouse.up();
    const n = +await p.evaluate(() => document.querySelector('.on').dataset.ply); assert(n >= 4 && n <= 7, 'segurar: ' + n); ok('segurar avança'); }
  await p.click('[data-do=settings]'); await p.shot('pc-ajustes');
  await p.click('#themes label:nth-child(2)'); await p.click('#sets label:nth-child(2)'); await p.keyboard.press('Escape'); await p.shot('pc-tema'); ok('ajustes');
  assert.deepEqual(p.errors, []);

  };
  const mate = async () => {
  const m = await open({ viewport: { width: 1280, height: 800 } });
  for (const [a, z] of [['f2', 'f3'], ['e7', 'e5'], ['g2', 'g4'], ['d8', 'h4']]) await m.dragSq(a, z);
  await m.waitForSelector('#result[open]'); assert.equal(await m.textContent('#r-title'), 'Pretas vencem'); await m.shot('pc-mate');
  await m.click('#result [data-do=new]'); assert.equal(await m.placed(), initial); ok('mate e novo jogo');
  assert.deepEqual(m.errors, []);

  };
  const i16 = { viewport: { width: 393, height: 759 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true };
  const toque = async () => {
  const q = await open(i16, { start: 'r3k2r/pP3ppp/8/3pP3/8/8/P4PPP/R3K2R w KQkq d6 0 1', sans: [], ply: 0 });
  await q.tapSq('e5'); await q.tapSq('d6'); assert.equal(await q.sans(), 'exd6'); assert(!/bp3.0,3.0/.test(await q.placed())); ok('en passant no toque');
  await q.dragSq('e8', 'h8'); assert.equal(await q.sans(), 'exd6 O-O'); ok('rei sobre a torre roca');
  await q.tapSq('b7'); await q.tapSq('a8'); await q.waitForSelector('.picker:not([hidden])'); await q.shot('fone-promocao');
  await q.locator('.cancel').tap(); assert.equal(await q.sans(), 'exd6 O-O');
  await q.tapSq('b7'); await q.tapSq('b8'); await q.locator('.picker .wn').tap(); assert.equal(await q.sans(), 'exd6 O-O b8=N'); ok('promoção');
  assert.deepEqual(q.errors, []);

  };
  const som = async () => {
  // Conta batidas gravadas (buffer) e tons (oscilador) de fato disparados.
  const s = await open({ viewport: { width: 1280, height: 800 } }, { start: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', sans: [], ply: 0 });
  await s.evaluate(() => { window.n = { buf: 0, osc: 0 }; for (const [C, k] of [[AudioBufferSourceNode, 'buf'], [OscillatorNode, 'osc']]) { const f = C.prototype.start; C.prototype.start = function (...a) { if (k === 'osc' || this.buffer.length > 0) window.n[k]++; return f.apply(this, a); }; } });
  const take = () => s.evaluate(() => { const r = [window.n.buf, window.n.osc]; window.n = { buf: 0, osc: 0 }; return r; });
  await s.dragSq('a1', 'a2'); assert.deepEqual(await take(), [1, 0]); // gravação por padrão, sem tom artificial
  await s.dragSq('e8', 'e7'); await take(); await s.dragSq('a2', 'a7'); assert.deepEqual(await take(), [1, 1]); // xeque: gravação + bip
  assert(await s.locator('.check').isVisible());
  await s.click('[data-do=settings]'); await s.shot('pc-sons'); await take();
  await s.locator('[name=checkBeep]').click(); assert.deepEqual(await take(), [1, 0]);
  for (const [i, n] of [1, 1, 1, 1, 1, 1, 2, 1].entries()) { await s.locator('#samples button').nth(i).click(); assert.deepEqual(await take(), [n, 0], 'amostra ' + i); }
  await s.locator('[name=checkRed]').click(); assert(!await s.locator('.check').isVisible());
  for (const k of ['macica', 'tabua', 'feltro']) { await s.locator(`[value=${k}]`).click(); await s.waitForTimeout(500); assert.deepEqual(await take(), [3, 0], k); }
  await s.locator('[value=digital]').click(); await s.waitForTimeout(500); assert((await take())[1] > 0);
  await s.reload(); assert(await s.locator('[value=digital]').isChecked()); assert(!await s.locator('[name=checkRed]').isChecked());
  assert.deepEqual(s.errors, []); ok('sons e opções de xeque');
  };
  // Toque de verdade (dedo arrastando) via CDP
  const dedo = async () => {
  const t = await open(i16); assert.equal((await t.locator('#board').boundingBox()).width, 392); await t.shot('fone-inicio'); // antes do 1º lance
 const cdp = await t.context().newCDPSession(t);
  const touch = async (type, sq) => { const [x, y] = sq ? await t.at(sq) : []; await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: sq ? [{ x, y }] : [] }); };
  await touch('touchStart', 'g1'); await touch('touchMove', 'g2'); await touch('touchMove', 'f3'); await t.shot('fone-arrastando'); await touch('touchEnd');
  assert.equal(await t.sans(), 'Nf3'); ok('arrastar com o dedo');
  for (const s of ['g8 f6', 'c2 c4', 'g7 g6', 'b1 c3', 'f8 g7', 'e2 e4', 'e8 h8']) await t.dragSq(...s.split(' '));
  await t.tapSq('d2'); await t.shot('fone');
  assert.equal(await t.evaluate(() => document.documentElement.scrollWidth), 393);
  assert.deepEqual(t.errors, []);
  for (const [n, w, h] of [['deitado', 852, 393], ['painel', 700, 800], ['tablet', 1024, 700]]) { await t.setViewportSize({ width: w, height: h }); await t.shot(n); }

  };
  await Promise.all([pc(), mate(), toque(), dedo(), som()]);
  await b.close(); console.log('todos passaram');
})().catch((e) => { console.error(e); process.exit(1); });
