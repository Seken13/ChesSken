// Aprender com os erros comuns do adversário ligados. SHOTS=<pasta> guarda imagens.
const { chromium, devices } = require('playwright'), path = require('path'), assert = require('assert');
(async () => {
  const b = await chromium.launch(), url = 'file://' + path.join(__dirname, '../dist-single/ChesSken.html') + '#aberturas';
  const go = async (o, tag, touch) => {
    const p = await (await b.newContext(o)).newPage(), errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(6000); await p.goto(url);
    const hit = (l) => (touch ? l.tap() : l.click()), op = (k) => p.locator(`#openings [data-op=${k}]`).first(), say = () => p.textContent('.op-say'), n = (k) => p.waitForFunction((k) => document.querySelectorAll('#moves [data-ply]').length === k, k);
    const shot = async (x) => { if (process.env.SHOTS) { await p.waitForTimeout(250); await p.screenshot({ path: path.join(process.env.SHOTS, `er-${tag}-${x}.png`) }); } };
    const sq = async (a, z) => { const r = await p.locator('#board').boundingBox(); for (const q of [a, z]) { const x = r.x + (q.charCodeAt(0) - 96.5) * r.width / 8, y = r.y + (8.5 - q[1]) * r.height / 8; await (touch ? p.touchscreen.tap(x, y) : p.mouse.click(x, y)); } };
    const colors = () => p.locator('.marks path').evaluateAll((l) => l.map((e) => (e.getAttribute('stroke') || e.getAttribute('fill') || e.style.stroke || e.style.fill)));
    await hit(p.locator('[data-op=preview][data-arg=e4]')); await hit(op('add')); await p.locator('.op-sec summary').first().click(); await hit(p.locator('.op-row', { hasText: 'Giuoco Pianissimo' }).first()); await hit(op('study')); await p.waitForTimeout(300);
    assert.equal(await op('trap').getAttribute('aria-pressed'), 'false');
    // Primeira vez: só a linha. No fim, o app oferece os erros.
    for (let k = 0; k < 30 && !(await op('next').count()); k++) { await hit(op('fwd')); await p.waitForTimeout(430); } assert.match(await say(), /ligue os erros comuns: há [3-6]/);
    
    // Ligar no fim não mexe em nada; voltando, cada ponto de erro mostra as setas, e dá para trocar de linha sem recomeçar.
    const cur = () => p.evaluate(() => +(document.querySelector('#moves .on')?.dataset.ply ?? 0)), full = await p.locator('#moves [data-ply]').count(), still = async (a, l) => { await p.waitForTimeout(500); assert.equal(await cur(), a); assert.equal(await p.locator('#moves [data-ply]').count(), l); };
    await hit(op('trap')); await still(full, full); assert.equal(await op('trap').getAttribute('aria-pressed'), 'true'); assert.match(await say(), /Volte com ←/); await shot('ligou'); await hit(op('trap')); await still(full, full); await hit(op('trap')); await still(full, full);
    const back = async () => { do { await hit(op('prev')); await p.waitForTimeout(120); } while (!(await op('pick').count())); return cur(); };
    const a1 = await back(); assert(a1 > 1 && a1 < full); await still(a1, full); await shot('voltou'); await hit(p.locator('.op-alt .bad').first()); await n(a1 + 1); await p.waitForTimeout(300); assert.match(await say(), /Ele jogou/);
    await hit(op('trap')); await still(a1 + 1, a1 + 1); await hit(op('trap')); await still(a1 + 1, a1 + 1); // no meio do erro também não sai do lugar
    await hit(op('prev')); await p.waitForTimeout(120); const opts = await p.locator('[data-op=pick]').count(); assert(opts >= 2); if (opts > 2) { await hit(p.locator('.op-alt .bad').nth(1)); await p.waitForTimeout(400); assert.match(await say(), /Ele jogou/); } // de um erro direto para outro
    await hit(op('main')); await still(a1, full); assert.match(await p.locator('.op-alt').textContent(), /✓/); // a linha inteira continua lá
    const a2 = await back(); assert(a2 < a1); await hit(p.locator('.op-alt .bad').first()); await n(a2 + 1); await hit(op('main')); await still(a2, full); await hit(op('fwd')); await still(a2 + 1, full); for (let k = a2 + 1; k < full; k++) await hit(op('fwd')); await p.waitForTimeout(100); assert.match(await say(), /Linha vista/); assert(await op('next').count());
    await hit(op('redo')); await n(0); await p.waitForTimeout(250);
    let stops = 0; for (let k = 0; k < 6 && !(await op('pick').count()); k++) { await hit(op('fwd')); await p.waitForTimeout(500); } const at = await p.locator('#moves [data-ply]').count(); const w = await p.locator('#board').boundingBox();
    const picks = await p.locator('[data-op=pick]').count(); assert(picks >= 2); assert.equal(await p.locator('.marks path').count(), picks); const c = await colors(); await shot('escolha'); for (const k of ['redo', 'pick']) { const r = await op(k).boundingBox(); assert(r.y + r.height <= p.viewportSize().height, k + ' cortado'); } assert.match(await say(), /O que ele pode jogar/);
    // Lance fora das setas volta; o do erro, jogado no tabuleiro, abre o desvio com seta verde e texto.
    await sq('a7', 'a6'); await p.waitForTimeout(200); assert.equal(await p.locator('#moves [data-ply]').count(), at);
    assert.equal(at, 3); /* 1…f5 é raro demais para parar */ await sq('f7', 'f6'); if (0) await hit(p.locator('[data-op=pick]').nth(1)); await n(at + 1); await p.waitForTimeout(250); assert.match(await say(), /Ele jogou.*jogue/s); assert.equal(await p.locator('.marks path').count(), 1); assert.notDeepEqual(await colors(), c.slice(0, 1)); await shot('punir'); if (touch) assert.deepEqual(await p.locator('#board').boundingBox(), w);
    for (let k = 0; k < 30 && !/Erro aproveitado/.test(await say()); k++) { await hit(op('fwd')); await p.waitForTimeout(430); } await shot('fim'); await hit(op('redo')); await n(at + 1); await p.waitForTimeout(200); await hit(op('main')); await n(at); assert.match(await p.locator('.op-alt').textContent(), /✓/); assert.equal(await p.locator('.marks path').count(), picks);
    // Voltar com a seta e avançar traz a escolha de volta; seguir a linha chega ao fim.
    await hit(op('prev')); await p.waitForTimeout(100); await hit(op('fwd')); await p.waitForTimeout(100); assert.equal(await p.locator('[data-op=pick]').count(), picks);
    for (let k = 0; k < 60 && !(await op('next').count()); k++) { if (await op('pick').count()) stops++; await hit(op('fwd')); await p.waitForTimeout(430); } assert(stops >= 2); assert.match(await say(), /Linha vista/);
    // Desligar no meio de uma escolha segue a linha normal; a escolha fica guardada.
    await hit(op('redo')); await n(0); await p.waitForTimeout(250); for (let k = 0; k < 6 && !(await op('pick').count()); k++) { await hit(op('fwd')); await p.waitForTimeout(500); } const st = await cur(); await hit(op('trap')); await n(st + 1); assert.equal(await p.evaluate(() => localStorage['chessken.erros']), 'false'); await p.waitForTimeout(500); assert.equal(await p.locator('.marks path').count(), 1); // desligou na vez dele: a linha segue dali
    
    // No Treinar os erros também aparecem e continuam ligados em outra linha, até desligar.
    await hit(op('skip')); await p.waitForTimeout(300); assert.equal(await op('trap').getAttribute('aria-pressed'), 'false'); await hit(op('trap')); await sq('e2', 'e4'); await n(2); await p.waitForTimeout(200); await sq('g1', 'f3'); await n(3); await p.waitForTimeout(250); assert.equal(await p.locator('[data-op=pick]').count(), picks); await shot('treino'); await sq('f7', 'f6'); await n(4); await p.waitForTimeout(250); assert.equal(await p.locator('.marks path').count(), 0); assert.doesNotMatch(await say(), /ogue 3/); await sq('f3', 'e5'); await n(6); await hit(op('main')); await n(3); assert.equal(await p.locator('[data-op=pick]').count(), picks);
    await hit(op('quit')); await p.waitForTimeout(100); assert.equal(await op('trap').getAttribute('aria-pressed'), 'true'); await p.reload(); await hit(p.locator('[data-op=rep][data-arg=e4]')); assert.equal(await op('trap').getAttribute('aria-pressed'), 'true'); await shot('chave'); await hit(op('trap')); await p.locator('.op-sec summary').first().click(); await hit(p.locator('.op-row', { hasText: 'Giuoco Pianissimo' }).first()); await hit(op('train')); await p.waitForTimeout(300); 
    if (!touch) { // teclas: D mostra a dica (casa, depois a seta); E liga e desliga os erros
      const marks = () => p.locator('.mark').count(); assert.equal(await marks(), 0); await p.keyboard.press('d'); if (!(await marks())) { assert.match(await say(), /A ideia/); await p.keyboard.press('d'); } assert((await marks()) > 0); assert.match(await op('hint').textContent(), /Mostrar/); await p.keyboard.press('D'); assert.equal(await p.locator('.marks path').count(), 1); for (const v of ['true', 'false']) { await p.keyboard.press('e'); assert.equal(await p.evaluate(() => localStorage['chessken.erros']), v); } await shot('dica');
      await hit(op('quit')); await hit(op('learn')); await p.waitForTimeout(300); for (const v of ['true', 'false']) { await p.keyboard.press('e'); assert.equal(await op('trap').getAttribute('aria-pressed'), v); } await shot('tecla');
      await hit(op('quit')); await hit(p.locator('[data-tab=tactics]')); await p.waitForSelector('text=Começar as táticas'); await p.click('#tactics [data-op=go]'); await p.waitForTimeout(900); await p.keyboard.press('d'); await p.waitForSelector('text=O lance é'); await shot('tatica');
    }
    assert.deepEqual(errors, []); console.log('ok erros comuns', tag, 'primeira parada no lance', at, 'opções', picks);
  };
  await Promise.all([go({ viewport: { width: 1280, height: 800 } }, 'pc', false), go({ ...devices['iPhone 15'] }, 'fone', true)]); await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
