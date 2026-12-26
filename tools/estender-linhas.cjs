// Leva cada linha de src/data/courses.txt a 10 lances completos. ENGINE=<stockfish.js> node tools/estender-linhas.cjs
// A parte nova vem depois de "|": o progresso e as frequências seguem pela parte antiga. Rodar de novo refaz só o que falta.
const fs = require('fs'), path = require('path'), { Chess } = require('chess.js'), { each } = require('./motor.cjs');
const FILE = path.join(__dirname, '../src/data/courses.txt'), NODES = +(process.env.NODES || 350000);
const V = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 99 }, UM = { p: 'um peão', n: 'um cavalo', b: 'um bispo', r: 'uma torre', q: 'a dama' }, O = { p: 'o peão', n: 'o cavalo', b: 'o bispo', r: 'a torre', q: 'a dama' };
const key = (c) => c.fen().split(' ').slice(0, 4).join(' '), other = (x) => (x === 'w' ? 'b' : 'w');

/** Comentário só com o que se vê no tabuleiro. */
function note(before, m, last) {
  const c = new Chess(m.after), me = m.color, foe = other(me), home = me === 'w' ? '1' : '8', guards = (sq, who) => c.attackers(sq, who).length;
  if (c.isCheckmate()) return 'Xeque-mate.';
  if (m.isKingsideCastle() || m.isQueensideCastle()) return 'Roque: rei seguro e torre em jogo.';
  const targets = c.board().flat().filter((p) => p && p.color === foe && p.type !== 'k' && c.attackers(p.square, me).includes(m.to) && (V[p.type] > V[m.piece] || (p.type !== 'p' && !guards(p.square, foe))));
  const hits = targets.length > 1 ? `Ataca ${O[targets[0].type]} e ${O[targets[1].type]} ao mesmo tempo.` : targets.length ? `Ataca ${O[targets[0].type]}.` : '';
  if (m.captured) {
    if (last && last.captured && last.to === m.to) return hits && targets[0].type !== 'p' ? `Recaptura. ${hits}` : 'Recaptura.';
    if (!guards(m.to, foe)) return `Ganha ${UM[m.captured]} sem defesa.`;
    if (V[m.captured] > V[m.piece]) return `Ganha material: ${O[m.captured]} vale mais.`;
    return V[m.captured] === V[m.piece] ? 'Propõe a troca.' : `Captura em ${m.to}.`;
  }
  if (before.isCheck()) return m.piece === 'k' ? 'Sai do xeque.' : 'Bloqueia o xeque.';
  if (c.isCheck()) return hits ? `Xeque. ${hits}` : 'Xeque: ele precisa responder.';
  if (hits && (!guards(m.to, foe) || (guards(m.to, me) && V[m.piece] <= V[targets[0].type]))) return hits;
  const hunters = before.attackers(m.from, foe).map((s) => before.get(s).type);
  if (m.piece !== 'p' && hunters.length && (hunters.some((t) => V[t] < V[m.piece]) || !before.attackers(m.from, me).length)) return `Tira ${O[m.piece]} do ataque.`;
  const saved = c.board().flat().find((p) => p && p.color === me && p.square !== m.to && p.type !== 'k' && before.get(p.square)?.type === p.type && before.attackers(p.square, foe).length && !before.attackers(p.square, me).length && c.attackers(p.square, me).length);
  if (saved) return `Defende ${O[saved.type]} de ${saved.square}.`;
  if (m.piece === 'p') {
    const f = m.to[0], king = c.findPiece({ type: 'k', color: me })[0];
    if ('cde'.includes(f) && c.board().flat().some((p) => p && p.color === foe && p.type === 'p' && c.attackers(p.square, me).includes(m.to))) return 'Disputa o centro.';
    if ('de'.includes(f)) return 'Ocupa o centro.';
    if (f === 'h' && 'gh'.includes(king[0]) && king[1] === home && Math.abs(m.to[1] - home) === 2) return 'Dá uma saída ao rei.';
    if ('ah'.includes(f) && Math.abs(m.to[1] - home) === 2) return `Controla ${f === 'h' ? 'g' : 'b'}${me === 'w' ? 4 : 5}.`;
    if ('bg'.includes(f) && Math.abs(m.to[1] - home) === 2 && c.get(`${f}${me === 'w' ? 2 : 7}`) === undefined && c.get(`${f === 'g' ? 'f' : 'c'}${home}`)?.type === 'b') return 'Prepara o bispo na grande diagonal.';
    return 'abc'.includes(f) ? 'Ganha espaço na ala da dama.' : 'Ganha espaço na ala do rei.';
  }
  if (m.piece === 'n') return m.from[1] === home && 'bg'.includes(m.from[0]) ? 'Desenvolve o cavalo.' : 'Leva o cavalo a uma casa melhor.';
  if (m.piece === 'b') return ['b2', 'g2', 'b7', 'g7'].includes(m.to) ? 'Bispo na grande diagonal.' : m.from[1] === home && 'cf'.includes(m.from[0]) ? 'Desenvolve o bispo.' : 'Reposiciona o bispo.';
  if (m.piece === 'r') { const own = (co) => c.board().flat().some((p) => p && p.type === 'p' && p.color === co && p.square[0] === m.to[0]); return !own(me) && !own(foe) ? 'Torre na coluna aberta.' : !own(me) ? 'Torre na coluna semiaberta.' : 'de'.includes(m.to[0]) ? 'Torre no centro.' : 'Ativa a torre.'; }
  if (m.piece === 'q') return 'Ativa a dama.';
  return c.board().flat().filter((p) => p && 'qr'.includes(p.type)).length < 4 ? 'Ativa o rei.' : 'Ajeita o rei.';
}

// SO_NOTAS=1 refaz só os comentários da parte nova, sem motor.
if (process.env.SO_NOTAS) {
  fs.writeFileSync(FILE, fs.readFileSync(FILE, 'utf8').split('\n').map((l) => {
    if (l[0] === '#' || !l.includes(' | ')) return l;
    const [a, b] = l.split(' | '), c = new Chess(), clean = (t) => t.replace(/\{[^}]*\}/g, '').trim().split(/\s+/).map((x) => x.replace(/[?!@]/g, ''));
    let last; for (const s of clean(a.slice(a.indexOf(':') + 1))) last = c.move(s);
    return `${a} | ${clean(b).map((s) => { const before = new Chess(c.fen()), m = c.move(s), t = `${m.san} {${note(before, m, last)}}`; last = m; return t; }).join(' ')}`;
  }).join('\n'));
  process.exit();
}
const text = fs.readFileSync(FILE, 'utf8').split('\n'), jobs = [], fixed = {}; let course, color;
text.forEach((l, i) => {
  if (l.startsWith('##') || !l.trim()) return;
  if (l[0] === '#') { [course, color] = l.slice(1).split('|').map((x) => x.trim()); fixed[course] = new Map(); return; }
  const cut = l.indexOf(':'), body = l.slice(cut + 1).split(' | ')[0].trimEnd(), sans = body.replace(/\{[^}]*\}/g, '').trim().split(/\s+/).map((x) => x.replace(/[?!@]/g, '')), c = new Chess();
  for (const s of sans) { if (c.turn() === color && !fixed[course].has(key(c))) fixed[course].set(key(c), s); c.move(s); }
  if (sans.length < (color === 'w' ? 19 : 20)) jobs.push({ i, course, color, head: l.slice(0, cut + 1) + body, c, need: (color === 'w' ? 19 : 20) - sans.length });
});
/** Entre lances quase iguais para o motor, prefere o mais natural: roque, desenvolvimento, nada de peão da borda. */
function natural(c, list, slack) {
  const best = list[0].cp;
  return list.filter((x) => best - x.cp <= slack && Math.abs(best) < 9000 || x === list[0]).map((x) => {
    const u = x.pv[0], m = new Chess(c.fen()).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }), home = m.color === 'w' ? '1' : '8';
    let s = x.cp - best;
    if (m.isKingsideCastle() || m.isQueensideCastle()) s += 25; else if (m.piece === 'k') s -= 15;
    if ('nb'.includes(m.piece) && m.from[1] === home && m.to[1] !== home) s += 15;
    if (m.piece !== 'k' && m.piece !== 'r' && m.to[1] === home) s -= 12;
    if (m.piece === 'p' && 'ah'.includes(m.to[0]) && !m.captured) s -= 10;
    return { s, san: m.san };
  }).sort((a, b) => b.s - a.s)[0].san;
}
const memo = new Map();
(async () => {
  let done = 0;
  const out = await each(jobs, 4, async (ask, j) => {
    const add = []; let last = j.c.history({ verbose: true }).at(-1);
    for (let k = 0; k < j.need && !j.c.isGameOver(); k++) {
      const mine = j.c.turn() === j.color, id = `${j.course}|${key(j.c)}`;
      let san = mine ? fixed[j.course].get(key(j.c)) : undefined;
      if (!san) { if (!memo.has(id)) memo.set(id, ask(j.c.fen(), NODES, 4).then((l) => natural(j.c, l, mine ? 25 : 35))); san = await memo.get(id); }
      const before = new Chess(j.c.fen()), m = j.c.move(san);
      add.push(`${m.san} {${note(before, m, last)}}`); last = m;
    }
    if (++done % 25 === 0) console.log(done, 'de', jobs.length);
    return `${j.head} | ${add.join(' ')}`;
  });
  jobs.forEach((j, k) => { text[j.i] = out[k]; });
  fs.writeFileSync(FILE, text.join('\n'));
  console.log(jobs.length, 'linhas estendidas');
})();
