// Confere src/data/courses.txt: lances legais, uma só resposta por posição em cada repertório e,
// com ENGINE=<stockfish-*-lite-single.js>, quanto cada lance seu perde para o melhor.
const fs = require('fs'), path = require('path'), { spawn } = require('child_process'), { Chess } = require('chess.js');
const courses = []; let c;
for (const l of fs.readFileSync(path.join(__dirname, '../src/data/courses.txt'), 'utf8').split('\n')) {
  if (l.startsWith('##')) continue;
  if (l.startsWith('#')) { const [id, color, name] = l.slice(1).split('|').map((s) => s.trim()); courses.push(c = { id, color, name, lines: [] }); }
  else if (l.trim()) { const i = l.indexOf(':'); c.lines.push({ name: l.slice(0, i), err: l.slice(i + 1).replace(/\{[^}]*\}/g, '').trim().split(/\s+/).filter((x) => x !== '|').findIndex((x) => /\?!?$/.test(x)), moves: l.slice(i + 1).replace(/\{[^}]*\}/g, '').replace(/[?!@|]/g, '').trim().split(/\s+/) }); }
}
let bad = 0; const jobs = new Map();
for (const c of courses) { const book = new Map();
  for (const l of c.lines) { const g = new Chess();
    for (const san of l.moves) { const fen = g.fen(), mine = g.turn() === c.color; let m;
      try { m = g.move(san); } catch { bad++; console.log('ILEGAL', c.id, l.name, san, fen); break; }
      if (m.san !== san) { bad++; console.log('NOTACAO', c.id, l.name, san, '->', m.san); }
      if (mine) { const k = fen.split(' ').slice(0, 3).join(' '), was = book.get(k); if (was && was !== san) { bad++; console.log('CONFLITO', c.id, l.name, san, 'x', was); } book.set(k, san); }
      if (g.history().length - 1 === l.err) jobs.set(fen + san + '?', { trap: true, where: `${c.id} / ${l.name}: ${san}?`, fen, uci: m.from + m.to });
      if (mine) jobs.set(fen + san, { where: `${c.id} / ${l.name}: ${Math.ceil(g.history().length / 2)}${c.color === 'w' ? '.' : '...'}${san}`, fen, uci: m.from + m.to + (m.promotion || '') }); } } }
if (c) for (const c of courses) for (const l of c.lines) if ((l.moves.length % 2 === 1) !== (c.color === 'w')) console.log('TERMINA NO ADVERSÁRIO', c.id, l.name);
console.log(courses.map((c) => `${c.name} ${c.lines.length}`).join(' | '), '|', jobs.size, 'posições');
const engine = process.env.ENGINE;
if (!engine) process.exit(bad ? 1 : 0);
const all = [...jobs.values()].filter((j) => !process.env.ONLY || process.env.ONLY.split(',').some((x) => j.where.startsWith(x + ' '))), N = +(process.env.N || 3), MS = +(process.env.MS || 250); let next = 0; const out = [];
const work = () => new Promise((done) => { const p = spawn('node', [engine]); let buf = '', cb; let score, best;
  p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1);
    const s = l.match(/ score (cp|mate) (-?\d+)/); if (s) { score = s[1] === 'cp' ? +s[2] : Math.sign(s[2]) * 9999; }
    if (l.startsWith('bestmove')) { best = l.split(' ')[1]; cb({ score, best }); } } });
  const ask = (fen, extra = '') => new Promise((r) => { cb = r; p.stdin.write(`position fen ${fen}\ngo movetime ${MS}${extra}\n`); });
  (async () => { p.stdin.write('uci\nucinewgame\n'); while (next < all.length) { const j = all[next++]; const a = await ask(j.fen); const b = a.best === j.uci ? a : await ask(j.fen, ` searchmoves ${j.uci}`); out.push({ ...j, loss: a.score - b.score, best: a.best, ev: b.score }); } p.kill(); done(); })(); });
Promise.all(Array.from({ length: N }, work)).then(() => { for (const o of out.filter((o) => o.trap && (o.loss < 25 && o.ev > -60))) console.log('ERRO FRACO: perde', o.loss, 'fica', o.ev, o.where);
  for (let i = out.length; i--;) if (out[i].trap) out.splice(i, 1);
  out.sort((a, b) => b.loss - a.loss); for (const o of out.filter((o) => o.loss > 45 || o.ev < -70)) console.log(o.loss, 'aval', o.ev, o.where, 'melhor', o.best); console.log('média perdida', (out.reduce((s, o) => s + Math.max(0, o.loss), 0) / out.length).toFixed(1), 'centésimos de peão'); process.exit(bad ? 1 : 0); });
