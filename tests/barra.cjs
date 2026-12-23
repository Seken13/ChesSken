// Barra de avaliação nas aberturas e "jogar mais alguns lances". SHOTS=<pasta> guarda imagens.
const { chromium, devices } = require('playwright'), path = require('path'), assert = require('assert');
(async () => {
  const b = await chromium.launch(), url = 'file://' + path.join(__dirname, '../dist-single/ChesSken.html') + '#aberturas';
  const go = async (o, tag, touch) => {
    const p = await (await b.newContext(o)).newPage(), errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(8000); await p.goto(url);
    const hit = (l) => (touch ? l.tap() : l.click()), op = (k) => p.locator(`#openings [data-op=${k}]`).first(), say = () => p.textContent('.op-say'), bar = p.locator('#evalbar'), plies = () => p.locator('#moves [data-ply]').count();
    const shot = async (x) => { if (process.env.SHOTS) { await p.waitForTimeout(450); await p.screenshot({ path: path.join(process.env.SHOTS, `ba-${tag}-${x}.png`) }); } };
    const width = () => bar.evaluate((e) => parseFloat(e.style.getPropertyValue('--w')));
    assert(await bar.isHidden()); await hit(p.locator('[data-op=preview][data-arg=e4]')); assert(await bar.isHidden()); await hit(op('add')); await p.evaluate(() => { localStorage['chessken.erros'] = 'true'; });
    await p.locator('.op-sec summary').first().click(); await hit(p.locator('.op-row', { hasText: 'Giuoco Pianissimo' }).first()); await p.waitForFunction(() => document.querySelector('#evalbar b').textContent); assert(await bar.isVisible()); const w0 = await width(); assert(w0 > 45 && w0 < 60, 'início ' + w0);
    await hit(op('train')); for (let k = 0; k < 6 && !(await op('pick').count()); k++) { await hit(op('fwd')); await p.waitForTimeout(500); } const at = await plies(); await hit(p.locator('.op-alt .bad').first()); await p.waitForFunction((n) => document.querySelectorAll('#moves [data-ply]').length === n, at + 1);
    await p.waitForFunction(() => /Para você: .* antes do erro, \+.* agora/.test(document.querySelector('.op-ev')?.textContent)); await p.waitForTimeout(400); const w1 = await width(), nota = (await bar.locator('b').textContent()); assert.match(await p.textContent('.op-ev'), new RegExp(`\\+${nota} agora`)); assert(w1 > w0 + 3, `${w0} → ${w1}`); await shot('erro');
    const r = await bar.boundingBox(), bd = await p.locator('#board').boundingBox(), vp = p.viewportSize(); assert(r.x >= 0 && r.x + r.width <= vp.width + 1); if (touch) assert(r.y >= bd.y + bd.height - 1 && bd.width === 392); else assert(r.x + r.width <= bd.x);
    for (let k = 0; k < 30 && !(await op('more').count()); k++) { await hit(op('fwd')); await p.waitForTimeout(430); } const end = await plies(); await shot('fim'); if (touch) assert((await p.locator('.op-say').boundingBox()).height > 44, 'texto espremido'); for (const k of ['more', 'main']) { const q = await op(k).boundingBox(); assert(q.y + q.height <= vp.height, k + ' cortado'); }
    // Com setas: quatro lances meus a mais; dá para seguir de novo.
    if (touch) await hit(op('more')); else await p.keyboard.press('m'); await p.waitForFunction((n) => document.querySelectorAll('#moves [data-ply]').length >= n && document.querySelectorAll('.marks path').length === 1, end); await shot('mais');
    for (let k = 0; k < 20 && !(await op('more').count()); k++) { await hit(op('fwd')); await p.waitForTimeout(430); } const n2 = await plies(); assert(n2 - end >= 7 && n2 - end <= 8, `${end} → ${n2}`); assert.match(await say(), /Continuação feita/); await hit(op('main')); await op('pick').waitFor(); assert.equal(await plies(), at);
    if (!touch) {
      // Na continuação: lance ruim é recusado com o custo; outro lance bom entra e a partida segue.
      await hit(p.locator('.op-alt .bad').first()); for (let k = 0; k < 30 && !(await op('more').count()); k++) { await hit(op('fwd')); await p.waitForTimeout(430); } await p.keyboard.press('m'); await p.waitForFunction(() => document.querySelectorAll('.marks path').length === 1 && /ogue/.test(document.querySelector('.op-say').textContent) && !document.querySelector('[data-op=more]'));
      const { Chess } = require('chess.js'), c = new Chess(); for (const m of await p.locator('#moves [data-ply]').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label')))) c.move(m);
      const bd2 = await p.locator('#board').boundingBox(), n0 = await plies(); let bad = 0, good = 0; const V = { q: 0, r: 1, n: 2, b: 2, p: 3, k: 4 };
      const all = c.moves({ verbose: true }).filter((m) => !m.promotion).sort((a, z) => V[a.piece] - V[z.piece]), order = [...all.slice(0, 4), ...all.slice(4).reverse()];
      for (const m of order) { if (bad && good) break; if (good) break; for (const q of [m.from, m.to]) await p.mouse.click(bd2.x + (q.charCodeAt(0) - 96.5) * bd2.width / 8, bd2.y + (8.5 - q[1]) * bd2.height / 8); await p.waitForTimeout(60); await p.waitForFunction(() => !/Conferindo/.test(document.querySelector('.op-say').textContent)); await p.waitForTimeout(120);
        if (await plies() > n0) good++; else { assert.match(await say(), /perde \d+ pontos/); if (!bad++) await shot('ruim'); await p.waitForTimeout(200); } }
      assert(bad && good, `ruins ${bad}, bons ${good}`); await p.waitForFunction((n) => document.querySelectorAll('#moves [data-ply]').length >= n, n0 + 2);
      await p.keyboard.press('b'); assert(await bar.isHidden()); assert.equal(await p.locator('#settings [name=evalbar]').isChecked(), false); await p.keyboard.press('b'); assert(await bar.isVisible());
      await hit(p.locator('[data-tab=board]')); assert(await bar.isHidden());
    }
    assert.deepEqual(errors, []); console.log('ok barra', tag, w0, '→', w1);
  };
  await Promise.all([go({ viewport: { width: 1280, height: 800 } }, 'pc', false), go({ ...devices['iPhone 15'] }, 'fone', true)]); await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
