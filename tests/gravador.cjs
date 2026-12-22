// Grava de um microfone falso (MIC=<wav> com batidas) e confere a separação e o pacote.
const { chromium } = require('playwright'), path = require('path'), assert = require('assert'), { execSync } = require('child_process'), os = require('os'), fs = require('fs');
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${process.env.MIC}`] });
  const c = await b.newContext({ viewport: { width: 1100, height: 900 }, acceptDownloads: true }), p = await c.newPage(); p.setDefaultTimeout(8000);
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.goto('file://' + path.join(__dirname, '../tools/gravador.html'));
  await p.click('#rec'); await p.waitForFunction(() => document.querySelector('#status').textContent.startsWith('Pronto')); console.log('ok ambiente');
  await p.click('[data-i="5"]'); await p.keyboard.press('Space');
  await p.waitForFunction(() => document.querySelector('#status').textContent.startsWith('Completo'), null, { timeout: 22000 });
  assert.equal(await p.locator('.take').count(), 6); console.log('ok 6 roques, dois toques em cada');
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/gravador.png' });
  await p.click('[data-d="0"]'); await p.click('[data-p="0"]'); assert.equal(await p.locator('.take').count(), 5);
  await p.waitForTimeout(200); await p.reload(); await p.waitForFunction(() => document.querySelector('#sum').textContent.startsWith('6 ')); console.log('ok recarregar mantém');
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('#save')]);
  const dir = fs.mkdtempSync(os.tmpdir() + '/grav-'); await d.saveAs(dir + '/s.zip');
  console.log(execSync(`python3 -I -c "
import zipfile,wave,io,sys
z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None
for n in z.namelist():
    w=wave.open(io.BytesIO(z.read(n)));f=w.readframes(w.getnframes());s=[abs(int.from_bytes(f[i:i+3],'little',signed=True))/8388607 for i in range(0,len(f),3)];r=w.getframerate()
    hits=[];[hits.append(i) for i,v in enumerate(s) if v>.15 and (not hits or i-hits[-1]>r*.15)]
    print(n,r,round(len(s)/r,2),'s pico',round(max(s),2),'batidas em ms',[round(h*1000/r) for h in hits][:4])
" ${dir}/s.zip`).toString());
  assert.deepEqual(errors, []); await b.close(); console.log('todos passaram');
})().catch((e) => { console.error(e); process.exit(1); });
