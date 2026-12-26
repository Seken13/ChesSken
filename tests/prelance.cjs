// Pré-lances: fila nas aberturas e táticas, seleção que sobrevive à resposta, cancelamento de todos num lance inválido.
const { chromium, devices } = require('playwright'), path = require('path'), assert = require('assert'), fs = require('fs'), { Chess } = require('chess.js');
const FILE = 'file://' + path.join(__dirname, '../dist-single/ChesSken.html');
(async () => {
  const b = await chromium.launch();
  const go = async (o, tag, touch) => {
    const p = await (await b.newContext(o)).newPage(), errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(6000); await p.goto(FILE + '#aberturas');
    const op = (k) => p.locator(`[data-op=${k}]`).first(), hit = (l) => (touch ? l.tap() : l.click()), plies = () => p.locator('#moves [data-ply]').count(), pre = () => p.locator('.pre').count(), wait = (n) => p.waitForFunction((n) => document.querySelectorAll('#moves [data-ply]').length >= n, n);
    const xy = async (q, flip) => { const r = await p.locator('#board').boundingBox(); let x = q.charCodeAt(0) - 97, y = 8 - q[1]; if (flip) { x = 7 - x; y = 7 - y; } return [r.x + (x + .5) * r.width / 8, r.y + (y + .5) * r.height / 8]; };
    const tap = async (q, f) => { const c = await xy(q, f); await (touch ? p.touchscreen.tap(...c) : p.mouse.click(...c)); }, mv = async (a, z, f) => { await tap(a, f); await tap(z, f); }, drag = async (a, z) => { await p.mouse.move(...await xy(a)); await p.mouse.down(); await p.mouse.move(...await xy(z), { steps: 2 }); await p.mouse.up(); };
    const shot = async (x) => { if (process.env.SHOTS) await p.screenshot({ path: path.join(process.env.SHOTS, `pm-${tag}-${x}.png`) }); };
    const where = (q) => p.evaluate(([q]) => { const R = document.querySelector('#board').getBoundingClientRect(); return [...document.querySelectorAll('#board .piece:not(.dying)')].filter((e) => { const r = e.getBoundingClientRect(); return Math.floor((r.x + r.width / 2 - R.x) / R.width * 8) === q.charCodeAt(0) - 97 && Math.floor((r.y + r.height / 2 - R.y) / R.height * 8) === 8 - q[1]; }).map((e) => e.className.match(/[wb][kqrbnp]\b/)[0]).join(); }, [q]);
    // O relógio parado dá tempo de montar a fila com calma: a resposta dele só sai quando o teste deixa.
    await p.evaluate(() => { const T = window.setTimeout; window.hold = false; const q = []; window.setTimeout = (f, ms, ...a) => (window.hold && ms >= 240 && ms <= 560 ? (q.push(f), 0) : T(f, ms, ...a)); window.release = () => { window.hold = false; q.splice(0).forEach((f) => f()); }; });
    const hold = () => p.evaluate(() => { window.hold = true; }), release = () => p.evaluate(() => window.release());
    await hit(p.locator('[data-op=preview][data-arg=e4]')); await hit(op('add')); await p.locator('.op-sec summary').first().click(); await hit(p.locator('.op-row', { hasText: 'Giuoco Pianissimo' }).first()); await hit(op('train')); await p.waitForTimeout(250);
    // Linha: e4 e5 Cf3 Cc6 Bc4 Bc5 c3 Cf6 d3 d6 O-O. Fila com captura de espaço, cavalo que ainda não saiu etc.
    await hold(); await mv('e2', 'e4'); await wait(1); await mv('g1', 'f3'); assert.equal(await pre(), 2); if (touch) await mv('f1', 'c4'); else await drag('f1', 'c4'); await mv('c2', 'c3'); assert.equal(await pre(), 6); await p.waitForTimeout(250); assert.equal(await where('c4'), 'wb'); assert.equal(await where('f1'), ''); assert.equal(await plies(), 1); await shot('fila');
    await release(); await wait(8); await p.waitForTimeout(250); assert.equal(await pre(), 0); assert.deepEqual(await p.locator('#moves [data-ply]').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label'))), 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6'.split(' ')); // saiu tudo, um por resposta
    // Lance impossível cancela a fila inteira; o roque entra como pré-lance.
    await hold(); await mv('d2', 'd3'); await wait(9); await mv('e1', 'g1'); await p.waitForTimeout(230); assert.equal(await where('g1'), 'wk'); assert.equal(await where('f1'), 'wr'); await mv('b1', 'd2'); assert.equal(await pre(), 4); await tap('a2'); await tap('h5'); await p.waitForTimeout(260); assert.equal(await pre(), 0); assert.equal(await where('e1'), 'wk'); assert.equal(await where('h1'), 'wr'); assert.equal(await where('b1'), 'wn');
    if (!touch) { for (const k of ['esc', 'direito', 'vazio']) { await mv('e1', 'g1'); assert.equal(await pre(), 2); if (k === 'esc') await p.keyboard.press('Escape'); else await p.mouse.click(...await xy('e6'), { button: k === 'direito' ? 'right' : 'left' }); assert.equal(await pre(), 0, k); } }
    // Peça escolhida antes da resposta: continua escolhida e o clique seguinte já vale como lance normal.
    await tap('e1'); await release(); await wait(10); await p.waitForTimeout(80); await tap('g1'); await wait(11); await p.waitForTimeout(700);
    assert.equal((await p.locator('#moves [data-ply]').nth(10).getAttribute('aria-label')), 'O-O');
    // Pré-lance que não vale quando chega a vez: cancela ele e os seguintes, sem contar como lance.
    await hold(); await mv('f1', 'e1'); await wait(13); const n0 = await plies(); await mv('d1', 'd8'); await mv('a2', 'a3'); assert.equal(await pre(), 4); await release(); await wait(n0 + 1); await p.waitForTimeout(300); assert.equal(await pre(), 0); assert.equal(await plies(), n0 + 1); assert.equal(await where('d1'), 'wq'); assert.equal(await where('a2'), 'wp');
    // Pré-lance legal, mas fora da linha: vale como tentativa errada e cancela o resto.
    await mv('c4', 'b3'); await hold(); if (await plies() < n0 + 2) await wait(n0 + 2); await mv('b3', 'f7'); await mv('h2', 'h3'); const n1 = await plies(); await release(); await wait(n1 + 1); await p.waitForFunction(() => /perde \d+ pontos|também é bom/.test(document.querySelector('.op-say').textContent)); assert.equal(await pre(), 0); assert.equal(await where('b3'), 'wb');
    // Desligado nos ajustes: nada entra na fila.
    await p.evaluate(() => { const i = document.querySelector('#settings [name=premove]'); i.checked = false; i.onchange(); }); await hold(); await mv('h2', 'h3'); await mv('b1', 'd2'); assert.equal(await pre(), 0); await release(); await p.evaluate(() => { const i = document.querySelector('#settings [name=premove]'); i.checked = true; i.onchange(); });
    // Táticas: resolve um problema de dois lances de uma vez.
    const lines = fs.readFileSync(path.join(__dirname, '../src/data/puzzles.txt'), 'utf8').split('\n').map((l) => l.split('|')).filter((l) => !/[a-h][1-8][a-h][1-8][qrbn]/.test(l[3]) && l[3].split(' ').length === 4 && l[3].split(' ').every((m, i, a) => !(i === 3 && a[1].slice(2) === m.slice(0, 2) && false)));
    const z = lines.find((l) => +l[1] > 1190 && +l[1] < 1240), day = await p.evaluate(() => { const d = new Date(); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); });
    await p.evaluate(([id, day]) => { localStorage['chessken.taticas'] = JSON.stringify({ rating: 1215, rd: 90, mode: '', log: [[id, 0, 9, day - 1, 1215, 0]], again: { [id]: [0, day] } }); }, [z[0], day]);
    await p.goto(FILE + '?x#taticas'); await p.waitForSelector('text=1 problema errado volta'); await p.evaluate(() => { const T = window.setTimeout; window.hold = true; const q = []; window.setTimeout = (f, ms, ...a) => (window.hold && ms >= 240 && ms <= 560 ? (q.push(f), 0) : T(f, ms, ...a)); window.release = () => { window.hold = false; q.splice(0).forEach((f) => f()); }; });
    await hit(op('go')); const flip = z[2].split(' ')[1] === 'w', ms = z[3].split(' '); await p.waitForTimeout(250); await mv(ms[1].slice(0, 2), ms[1].slice(2, 4), flip); await mv(ms[3].slice(0, 2), ms[3].slice(2, 4), flip); assert.equal(await pre(), 4); await shot('tatica'); await release(); await p.waitForSelector('#tactics [data-op=more]'); assert.match(await p.textContent('.op-say'), /Certo/); assert.equal(await plies(), 4);
    await hit(p.locator('[data-tab=board]')); assert.equal(await pre(), 0); assert.equal(await p.locator('.piece').count(), 32); assert.deepEqual(errors, []); console.log('ok pré-lances', tag);
  };
  await Promise.all([go({ viewport: { width: 1280, height: 800 } }, 'pc', false), go({ ...devices['iPhone 15'] }, 'fone', true)]); await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
