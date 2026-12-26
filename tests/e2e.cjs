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
    p.at = async (sq, c) => { const r = await p.locator('#board').boundingBox(), fl = c ? c === 'b' : JSON.parse(await p.evaluate(() => localStorage['chessken.game'])).flipped;
      let x = sq.charCodeAt(0) - 97, y = 8 - sq[1]; if (fl) { x = 7 - x; y = 7 - y; } return [r.x + (x + .5) * r.width / 8, r.y + (y + .5) * r.height / 8]; };
    p.tapSq = async (sq, c) => { const q = await p.at(sq, c); await (ctxOpts.hasTouch ? p.touchscreen.tap(...q) : p.mouse.click(...q)); };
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
  assert.equal(await p.locator('[name=theme]:checked').inputValue() + await p.locator('[name=set]:checked').inputValue(), 'madeiracburnett');
  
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
  await p.click('#themes label:nth-child(3)'); await p.click('#sets label:nth-child(2)'); await p.keyboard.press('Escape'); await p.shot('pc-tema'); await p.reload(); assert.equal(await p.locator('[name=theme]:checked').inputValue() + await p.locator('[name=set]:checked').inputValue(), 'azulpapercut'); ok('ajustes');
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
  const estudio = async () => {
  const s = await open({ viewport: { width: 1280, height: 800 } });
  await s.dragSq('d2', 'd4');
  await s.click('[data-do=settings]'); await s.click('[data-do=studio]');
  for (const [e, n] of [['Peão', 3], ['Peça', 4], ['Captura', 2], ['Xeque', 1], ['Roque', 2], ['Promoção', 1], ['Mate', 3], ['Inválido', 2], ['Novo jogo', 1]]) { await s.click(`.events button:text-is("${e}")`); assert.equal(await s.locator('.take input:checked').count(), n, e); } // cada gravação padrão existe
  await s.click('.events button:text-is("Peão")'); await s.waitForTimeout(200);
  const on = () => s.textContent('.events .on'), choices = () => s.evaluate(() => JSON.parse(localStorage['chessken.sons'] ?? '{}'));
  await s.dragSq('e2', 'e4'); assert.equal(await on(), 'Peão'); assert.equal(await s.locator('.take.now').count(), 1);
  await s.dragSq('b8', 'c6'); assert.equal(await on(), 'Peça'); await s.shot('estudio'); // acompanha o lance
  const moves = { Captura: ['e4', 'd5'], Xeque: ['a1', 'a8'], Roque: ['e1', 'g1'], Mate: ['a1', 'a8'], 'Inválido': ['a1', 'b1'] };
  for (const [name, [a, z]] of Object.entries(moves)) { await s.click(`.events button:text-is("${name}")`); await s.waitForTimeout(200); assert.equal(await s.locator('.now').count(), 0); await s.dragSq(a, z); assert.equal(await on(), name); assert.equal(await s.locator('.now').count(), 1, name); }
  await s.click('.events button:text-is("Promoção")'); await s.waitForTimeout(200); await s.dragSq('a7', 'a8'); await s.locator('.picker .wq').click(); assert.equal(await on(), 'Promoção');
  await s.click('.events button:text-is("Novo jogo")'); await s.click('#tools [data-do=new]'); assert.equal(await on(), 'Novo jogo');
  await s.click('.events button:text-is("Peão")');
  await s.locator('[data-take=meu-peao-3] .only').click(); assert.deepEqual((await choices()).peao, { takes: ['meu-peao-3'], volume: 1 });
  for (const m of [['e2', 'e4'], ['e7', 'e5'], ['d2', 'd4']]) { await s.dragSq(...m); assert.equal(await s.getAttribute('.now', 'data-take'), 'meu-peao-3'); } // sempre o escolhido
  await s.click('summary:text-is("Digital")'); await s.locator('[data-take=digital] input').click(); assert.equal((await choices()).peao.takes.length, 2);
  await s.locator('#vol').fill('0.5'); assert.equal((await choices()).peao.volume, .5);
  await s.click('[data-act=export]'); assert.match(await s.inputValue('#studio textarea'), /meu-peao-3/); await s.shot('estudio-copiar');
  await s.click('[data-act=reset]'); assert.equal((await choices()).peao, undefined);
  await s.locator('[data-take=meu-peao-1] input').click(); assert.deepEqual((await choices()).peao.takes, ['meu-peao-2', 'meu-peao-4']);
  await s.click('[data-act=close]'); assert.equal(await s.sans(), 'd4'); assert.equal((await s.placed()).split(' ').length, 32);
  await s.reload(); assert.equal(await s.sans(), 'd4'); assert.equal((await choices()).peao.takes.length, 2); // partida e escolhas mantidas
  await s.setViewportSize({ width: 393, height: 759 }); await s.click('[data-do=settings]'); assert(!await s.locator('[data-do=studio]').isVisible());
  assert.deepEqual(s.errors, []); ok('escolher sons lance a lance');
  };
  const modos = async () => {
  const s = await open({ viewport: { width: 1366, height: 650 } }); // notebook com as barras do navegador
  const size = async () => { const r = await s.locator('#board').boundingBox(); assert(r.x >= 0 && r.y >= 0 && r.x + r.width <= s.viewportSize().width && r.y + r.height <= s.viewportSize().height, JSON.stringify(r)); assert.equal(r.width, r.height); return r.width; };
  for (const m of [['e2', 'e4'], ['d7', 'd5'], ['e4', 'd5'], ['d8', 'd5']]) await s.dragSq(...m);
  const normal = await size(); await s.click('[data-do=layout]'); const wide = await size();
  const list = await s.locator('#moves').boundingBox(); assert(list.x + list.width <= (await s.locator('#board').boundingBox()).x); // lances à esquerda
  await s.dragSq('b1', 'c3'); assert.match(await s.sans(), /Nc3$/); await s.shot('ampliado');
  await s.click('[data-do=focus]'); await s.waitForFunction(() => document.fullscreenElement); const focus = await size();
  console.log('   tabuleiro em 1366x650: normal', normal, 'ampliado', wide, 'foco', focus); assert(normal < wide && wide < focus);
  await s.dragSq('d5', 'a5'); assert.match(await s.sans(), /Qa5$/); await s.shot('foco'); if (SHOTS) await s.locator('#moves').screenshot({ path: `${SHOTS}/lista.png` });
  { const l = await s.locator('#moves').boundingBox(), b = await s.locator('#board').boundingBox(); assert(l.width > 150 && l.x + l.width <= b.x, 'lista no foco'); assert.equal(b.height, 648); }
  await s.locator('[data-ply="1"]').click(); await s.locator('[data-ply="6"]').click();
  await s.locator('#focusbar [data-do=prev]').click(); await s.locator('#focusbar [data-do=next]').click(); assert.match(await s.sans(), /Qa5$/);
  await s.locator('#focusbar [data-do=unfocus]').click(); await s.waitForFunction(() => !document.fullscreenElement); assert.equal(await size(), wide);
  await s.keyboard.press('t'); await s.waitForFunction(() => document.fullscreenElement); await s.evaluate(() => document.exitFullscreen()); await s.waitForFunction(() => !document.documentElement.classList.contains('focus')); // Esc do navegador
  await s.evaluate(() => { Element.prototype.requestFullscreen = () => Promise.reject(new Error('negado')); }); await s.keyboard.press('t'); await s.waitForSelector('#toast:not([hidden])'); assert.match(await s.textContent('#toast'), /F11/); await s.keyboard.press('Escape'); assert.equal(await size(), wide);
  assert.equal(await s.locator('#moves .bq').count(), 2); assert.equal(await s.locator('#moves .wn').count(), 1); // símbolo na cor de quem jogou
  await s.click('[data-do=settings]'); await s.shot('notacao'); await s.locator('[value=texto]').click(); assert.equal(await s.textContent('[data-ply="5"]'), 'Cc3'); assert.equal(await s.textContent('[data-ply="6"]'), 'Da5');
  await s.locator('[value=ingles]').click(); assert.equal(await s.textContent('[data-ply="6"]'), 'Qa5'); await s.keyboard.press('Escape');
  await s.reload(); assert.equal(await s.textContent('[data-ply="6"]'), 'Qa5'); assert.equal(await size(), wide); // lembra o ampliado
  for (const [w, h] of [[1920, 950], [1280, 720], [1000, 900], [890, 600]]) { await s.setViewportSize({ width: w, height: h }); await size(); if (w === 890) await s.shot('ampliado-890'); }
  await s.setViewportSize({ width: 393, height: 759 }); assert.equal(await size(), 392); assert(!await s.locator('[data-do=focus]').isVisible());
  assert.deepEqual(s.errors, []); ok('tabuleiro ampliado e modo foco');
  };
  const aberturas = async () => {
  const { Chess } = require('chess.js');
  const s = await open({ viewport: { width: 1280, height: 800 } });
  await s.dragSq('d2', 'd4'); await s.dragSq('g8', 'f6'); assert.match(await s.textContent('#opening'), /Índia/); // nome da abertura na partida
  await s.click('[data-tab=openings]'); await s.shot('ab-inicio');
  const data = () => s.evaluate(() => JSON.parse(localStorage['chessken.aberturas'])), op = (k) => s.locator(`#openings [data-op=${k}]`).first();
  const fenOf = async () => (await s.locator('#moves [data-ply]').evaluateAll((b) => b.map((x) => x.getAttribute('aria-label'))));
  // Joga a linha pelo tabuleiro de verdade, com as casas do lance certo.
  const playLine = async (moves, color, from = 0, bad) => {
    const g = new Chess(); let missed = false;
    for (const [i, san] of moves.entries()) {
      const m = g.move(san); if ((i % 2 ? 'b' : 'w') !== color || i < from) continue;
      await s.waitForFunction((n) => document.querySelectorAll('#moves [data-ply]').length === n, i); await s.waitForTimeout(190);
      if (bad && !missed) { missed = true; await bad(); }
      await s.dragOp(m.from, m.to, color);
    } };
  s.dragOp = async (a, z, color) => { const r = await s.locator('#board').boundingBox(), xy = (q) => { let x = q.charCodeAt(0) - 97, y = 8 - q[1]; if (color === 'b') { x = 7 - x; y = 7 - y; } return [r.x + (x + .5) * r.width / 8, r.y + (y + .5) * r.height / 8]; };
    await s.mouse.move(...xy(a)); await s.mouse.down(); await s.mouse.move(...xy(z), { steps: 3 }); await s.mouse.up(); };
  await s.click('[data-op=preview][data-arg=e4]'); await s.shot('ab-repertorio'); await op('add').click(); assert.deepEqual((await data()).active, ['e4']);
  // Linha inteira do repertório; o progresso fica na parte antiga, antes do "|".
  const linha = (n) => { const l = require('fs').readFileSync(path.join(__dirname, '../src/data/courses.txt'), 'utf8').split('\n').find((x) => x.startsWith(n + ':')), f = (t) => t.replace(/\{[^}]*\}/g, '').replace(/[?!@|]/g, '').trim().split(/\s+/), b = l.slice(n.length + 1); return { all: f(b), key: f(b.split(' | ')[0]).join(' ') }; };
  const L1 = linha('Contra a Philidor').all, K1 = linha('Contra a Philidor').key; assert(L1.length >= 19);
  await op('learn').click(); await s.waitForTimeout(500); assert.equal(await s.locator('.marks path').count(), 1); await s.shot('ab-aprender'); // seta do lance
  await playLine(L1, 'w', 0, async () => { await s.dragOp('d2', 'd4', 'w'); assert.equal((await fenOf()).length, 0); }); // lance errado volta
  assert.match(await s.textContent('.op-say'), /Linha vista/); assert.equal(Object.keys((await data()).progress).length, 0); assert.equal(Object.keys((await data()).seen).length, 1); // aprender não vale nota
  await op('skip').click(); await s.waitForTimeout(500); assert.equal(await s.locator('.marks path').count(), 0);
  await playLine(L1, 'w'); assert.match(await s.textContent('.op-say'), /Linha perfeita/); await s.shot('ab-perfeita');
  for (let k = 0; k < 90 && !(await s.locator('.op-today').count()); k++) { await op('quit').click(); await s.waitForTimeout(50); } assert.match(await s.textContent('.op-today'), /100%/); await s.shot('ab-resultado');
  let k = 'w:' + K1, d = await data(); const T = d.days[0]; assert.deepEqual(d.progress[k], { level: 1, due: T + 1, seen: 1, missed: 0, last: T });
  // No dia marcado a linha volta; errar zera o nível e repete no fim do treino.
  await s.evaluate(([k, T]) => { const d = JSON.parse(localStorage['chessken.aberturas']); d.progress[k] = { level: 3, due: T, seen: 4, missed: 0 }; localStorage['chessken.aberturas'] = JSON.stringify(d); }, [k, T]);
  await s.reload(); assert(await s.locator('.op-today').isVisible()); assert.match(await s.textContent('.op-today'), /1 linha para treinar/); await op('review').click();
  await playLine(L1, 'w', 0, async () => { const saiu = (re) => s.waitForFunction((r) => new RegExp(r).test(document.querySelector('.op-say').textContent), re); await s.dragOp('d2', 'd4', 'w'); await saiu('também é bom'); await s.waitForTimeout(190); await s.dragOp('g2', 'g4', 'w'); await saiu('perde \\d+ pontos'); await s.waitForTimeout(190); await s.dragOp('f2', 'f3', 'w'); await saiu('quantas vezes quiser'); await s.shot('ab-custa'); assert.equal(await s.locator('.marks path').count(), 0); for (let k = 0; k < 3; k++) await op('hint').click(); assert.equal(await s.locator('.marks path').count(), 1); });
  assert.deepEqual((await data()).progress[k], { level: 1, due: T + 1, seen: 5, missed: 1, last: T }); await s.shot('ab-repita'); await op('redo').click(); await s.waitForTimeout(200);
  await playLine(L1, 'w'); assert.match(await s.textContent('.op-say'), /Agora sim/); assert.equal((await data()).progress[k].seen, 5); await op('next').click(); await op('home').click();
  // Setas e tentativas sem limite: aprender avançando com a seta, voltar, jogar de novo dali, repetir a linha.
  const at = async (n) => s.waitForFunction((n) => +(document.querySelector('#moves .on')?.dataset.ply ?? 0) === n, n), total = async (n) => s.waitForFunction((n) => document.querySelectorAll('#moves [data-ply]').length === n, n), key = (k) => s.keyboard.press(k);
  await op('learn').click(); await s.waitForTimeout(300); await key('ArrowRight'); await total(2); await s.waitForTimeout(150); await key('ArrowRight'); await total(4); await s.waitForTimeout(150);
  await key('ArrowLeft'); await at(3); assert.equal(await s.locator('.marks path').count(), 0); await key('ArrowLeft'); await at(2); assert.match(await s.textContent('.op-say'), /jogue daqui de novo/); await s.shot('ab-voltar'); await op('fwd').click(); await op('fwd').click(); await at(4); assert.equal(await s.locator('.marks path').count(), 1);
  await key('ArrowLeft'); await key('ArrowLeft'); await at(2); await s.waitForTimeout(200); await s.dragOp('g1', 'f3', 'w'); await total(4); // retoma dali
  const fim = async () => { for (let n = 0; n < 40 && !(await op('next').count()); n++) { await key('ArrowRight'); await s.waitForTimeout(430); } }; await fim(); await op('redo').click(); await total(0); await s.waitForTimeout(200); await fim(); await s.shot('ab-repetir'); const h1 = await s.textContent('.op-head h2'); await op('next').click(); await s.waitForTimeout(200); assert.notEqual(await s.textContent('.op-head h2'), h1); assert.equal(await s.locator('.marks path').count(), 1); await op('skip').click(); await s.waitForTimeout(200); // próxima linha; daí para o treino
  await key('ArrowRight'); await s.waitForTimeout(100); await total(0); await op('hint').click(); await op('redo').click(); await total(0); await op('quit').click(); // de memória a seta não entrega o lance
  // Três jeitos de treinar o repertório.
  const L2 = await s.evaluate(() => { const d = JSON.parse(localStorage['chessken.aberturas']), t = Object.values(d.progress)[0].last; const k = [...document.querySelectorAll('[data-op=line]')].length; return { t, k }; }); assert(L2.t > 0 && L2.k > 50);
  assert.equal(await op('common').count(), 0); await s.click('[data-op=way][data-arg=train]'); await s.shot('ab-treinar'); await op('common').click(); await s.waitForTimeout(200); assert.match(await s.textContent('.op-head small'), /1 de 2/); assert.equal(await s.locator('.marks path').count(), 0); await op('quit').click(); // só as já vistas
  await op('punish').click(); await s.waitForTimeout(200); assert.match(await s.textContent('.op-head small'), /1 de 10/); assert.match(await s.textContent('.op-head h2'), /1.e4 completo/); await op('quit').click(); // não entrega qual erro vem
  await s.locator('.op-sec summary', { hasText: 'Francesa' }).click(); await s.locator('.op-sec[open] [data-op=common]').click(); await s.waitForTimeout(200); await s.dragOp('e2', 'e4', 'w'); await total(2); assert.equal((await fenOf())[1], 'e6'); await op('quit').click(); await s.click('[data-op=way][data-arg=learn]');
  await op('home').click();
  // Pretas: tabuleiro virado e as brancas começam sozinhas.
  await s.click('[data-op=preview][data-arg=carokann]'); await op('add').click(); await op('learn').click(); await s.waitForTimeout(700); assert.deepEqual(await fenOf(), ['e4']);
  await s.dragOp('c7', 'c6', 'b'); await s.waitForFunction(() => document.querySelectorAll('#moves [data-ply]').length === 3); await s.shot('ab-pretas'); await op('quit').click();
  await s.locator('.op-row[data-op=line]').first().click(); await s.keyboard.press('ArrowRight'); await s.keyboard.press('ArrowRight'); assert.match(await s.textContent('.op-say'), /apoio de peão/); assert.match(await s.textContent('.op-say'), /1…c6/); await op('rep').click(); await op('home').click();
  await s.click('[data-op=preview][data-arg=londres]'); assert.match(await s.textContent('#openings'), /Contra \.\.\.Db6/); await op('home').click(); // notação também nos textos
  // Erros do adversário: filtro, aviso ao aprender, segredo ao treinar de memória e o "e se ele jogar outra coisa?".
  await s.click('[data-op=preview][data-arg=siciliana]'); await op('add').click(); await s.shot('ab-siciliana'); await s.click('[data-op=only][data-arg=err]');
  await s.locator('.op-sec summary').first().click(); assert.equal(await s.locator('.op-sec[open] .op-row:not(:has(.op-err))').count(), 0); await s.shot('ab-erros');
  const T1 = linha('Esquecer o peão de e4').all;
  await s.locator('.op-row', { hasText: 'Esquecer o peão' }).click(); await op('study').click(); await playLine(T1.slice(0, 8), 'b'); await s.waitForFunction(() => /Ele jogou/.test(document.querySelector('.op-say').textContent)); assert.match(await s.textContent('.op-say'), /Erro.*Ele jogou.*jogue.*Por que é erro.*Como aproveitar/s); await s.waitForTimeout(400); await s.shot('ab-errou');
  await s.dragOp('f6', 'e4', 'b'); await s.waitForFunction(() => document.querySelectorAll('#moves [data-ply]').length === 11); await s.waitForTimeout(250); await playLine(T1, 'b', 11); await op('skip').click();
  assert.match(await s.textContent('.op-head'), /Siciliana Clássica/); await playLine(T1.slice(0, 10), 'b'); assert.match(await s.textContent('.op-say'), /Erro aproveitado/); await playLine(T1, 'b', 11); assert.match(await s.textContent('.op-head'), /Esquecer/); await op('next').click(); await op('home').click(); await op('home').click();
  // Misturado: só as aprendidas, desde o primeiro lance.
  await s.evaluate(([a, b, T]) => { const d = JSON.parse(localStorage['chessken.aberturas']); for (const m of [a, b]) d.progress['w:' + m] = { level: 3, due: T + 9, seen: 4, missed: 0, last: T - 5 }; localStorage['chessken.aberturas'] = JSON.stringify(d); }, [K1, linha('Giuoco Pianissimo').key, T]); await s.reload();
  await s.click('[data-op=rep][data-arg=e4]'); await s.click('[data-op=way][data-arg=train]'); await s.shot('ab-modos'); await op('all').click(); await s.waitForTimeout(300); assert.match(await s.textContent('.op-head small'), /1 de 3/); assert.equal((await fenOf()).length, 0); await op('quit').click(); await op('home').click();
  await s.click('[data-op=rep][data-arg=e4]'); await s.click('[data-op=only][data-arg=""]'); await s.locator('.op-sec summary').first().click(); await s.locator('.op-row', { hasText: 'Giuoco' }).click(); for (let i = 0; i < 5; i++) await s.keyboard.press('ArrowRight');
  assert((await s.locator('.op-alt button').count()) >= 5); await s.shot('ab-alternativas'); await s.locator('.op-alt .bad').first().click(); assert.match(await s.textContent('.op-say'), /Erro/); assert.equal((await s.locator('#moves .on, #moves [aria-current]').count()) > 0, true); await op('rep').click(); await op('home').click();
  // Lista dos erros comuns de todas as aberturas e defesas.
  await op('errs').click(); await s.shot('ab-lista'); assert((await s.locator('.op-sec').count()) >= 8); assert.match(await s.textContent('#openings'), /1.e4 completo.*Siciliana Clássica/s); await s.locator('.op-sec summary').first().click(); await s.shot('ab-lista2'); await s.locator('.op-sec[open] .op-row').first().click(); assert.match(await s.textContent('.op-say'), /Erro/); await op('rep').click(); assert.match(await s.textContent('.op-head'), /Erros comuns/); await op('train').click(); await s.waitForTimeout(200); assert.match(await s.textContent('.op-head small'), /1 de 10/); await op('quit').click(); assert.match(await s.textContent('.op-head'), /Erros comuns/); await op('home').click();
  // Biblioteca e linha própria, com aviso de conflito.
  await s.fill('#op-q', 'siciliana najdorf'); assert((await s.locator('[data-op=found]').count()) > 5); await s.shot('ab-busca'); await s.locator('[data-op=found]').first().click(); await s.locator('[data-op=go][data-arg=b]').click();
  assert.match(await s.textContent('.op-say'), /Atenção/); await op('save').click(); assert.equal((await data()).own[0].lines.length, 1); await op('home').click();
  // Levar o progresso
  const copy = await s.evaluate(() => { document.querySelector('#op-backup').open = true; return document.querySelector('#op-data').value; });
  await s.fill('#op-data', '{"active":1}'); await op('restore').click(); assert.match(await op('restore').textContent(), /inválido/); await s.fill('#op-data', copy); await op('restore').click(); assert.equal((await data()).own.length, 1);
  await s.click('[data-tab=board]'); assert.equal(await s.sans(), 'd4 Nf6'); assert.equal((await fenOf()).length, 2); // a partida continua lá
  await s.dragSq('c2', 'c4'); assert.equal(await s.sans(), 'd4 Nf6 c4');
  assert.deepEqual(s.errors, []); ok('aberturas: aprender, revisar, errar, criar linha');
  };
  const aberturasFone = async () => {
  const s = await open(i16); await s.locator('[data-tab=openings]').tap(); await s.locator('[data-arg=londres]').tap(); await s.locator('[data-op=add]').tap(); await s.shot('ab-fone-lista'); await s.locator('[data-op=learn]').tap(); await s.waitForTimeout(500);
  const r = await s.locator('#board').boundingBox(), o = await s.locator('#openings').boundingBox(); assert.equal(r.width, 392); assert(o.y >= r.y + r.height, 'painel sobre o tabuleiro'); assert(o.y + o.height <= 760); await s.setViewportSize({ width: 393, height: 660 }); assert.equal((await s.locator('#board').boundingBox()).width, 392, 'Safari com barras');
  await s.tapSq('d2'); await s.tapSq('d4'); await s.waitForFunction(() => document.querySelectorAll('#moves [data-ply]').length === 2); await s.shot('ab-fone'); assert.equal(await s.evaluate(() => document.documentElement.scrollWidth), 393);
  await s.locator('[data-op=quit]').tap(); await s.locator('[data-op=home]').tap(); await s.locator('[data-arg=siciliana]').tap(); await s.locator('[data-op=add]').tap(); await s.locator('[data-op=only][data-arg=err]').tap(); await s.locator('.op-sec summary').first().tap(); await s.locator('.op-row', { hasText: 'Esquecer' }).tap(); await s.shot('ab-fone-ver'); await s.locator('[data-op=study]').tap();
  for (const [i, a, z] of [[1, 'c7', 'c5'], [3, 'd7', 'd6'], [5, 'c5', 'd4'], [7, 'g8', 'f6']]) { await s.waitForFunction((n) => document.querySelectorAll('#moves [data-ply]').length === n, i); await s.waitForTimeout(200); await s.tapSq(a, 'b'); await s.tapSq(z, 'b'); }
  await s.waitForFunction(() => /Ele jogou/.test(document.querySelector('.op-say').textContent)); await s.waitForTimeout(300); { const o = await s.locator('#openings').boundingBox(), b = await s.locator('#board').boundingBox(); assert.equal(b.width, 392, 'tabuleiro com texto longo'); assert(o.y + o.height <= 660, 'painel cortado'); } await s.shot('ab-fone-erro');
  assert.deepEqual(s.errors, []); ok('aberturas no celular');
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
  await Promise.all([pc(), mate(), toque(), dedo(), som(), estudio(), modos(), aberturas(), aberturasFone()]);
  await b.close(); console.log('todos passaram');
})().catch((e) => { console.error(e); process.exit(1); });
