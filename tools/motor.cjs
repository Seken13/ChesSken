// Motor para as ferramentas: `ask(fen, nós, variantes)` devolve [{cp, mate, pv}] do lado de quem joga. ENGINE=<stockfish.js>.
const { spawn } = require('child_process');
const engine = process.env.ENGINE;
const win = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-1500, Math.min(1500, cp)))) - 1);
function open() {
  const p = spawn('node', [engine]); let buf = '', cb, lines = {}, pv = 1, tail = Promise.resolve();
  p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1);
    const s = l.match(/ multipv (\d+) score (cp|mate) (-?\d+)\b( \w*bound)?.*? pv (.+)/);
    if (s && (!s[4] || !lines[s[1]])) lines[s[1]] = { cp: s[2] === 'cp' ? +s[3] : Math.sign(+s[3]) * 10000, mate: s[2] === 'mate' ? +s[3] : 0, pv: s[5].trim().split(' ') };
    if (l.startsWith('bestmove')) { const r = Object.values(lines); lines = {}; cb(r); } } });
  p.stdin.write('uci\nsetoption name Hash value 64\n');
  const ask = (fen, nodes, n = 1) => (tail = tail.then(() => new Promise((ok) => { cb = ok; if (n !== pv) p.stdin.write(`setoption name MultiPV value ${pv = n}\n`); p.stdin.write(`position fen ${fen}\ngo nodes ${nodes}\n`); })));
  return { ask, end: () => p.kill() };
}
/** Divide o trabalho entre motores em paralelo. */
async function each(list, n, f) { const out = []; let next = 0; await Promise.all(Array.from({ length: n }, async () => { const e = open(); while (next < list.length) { const i = next++; out[i] = await f(e.ask, list[i], i); } e.end(); })); return out; }
module.exports = { each, win };
