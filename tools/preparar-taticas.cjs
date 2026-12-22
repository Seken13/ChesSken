// Gera src/data/puzzles.txt a partir da base de problemas do Lichess (CC0), uma linha JSON {"puzzle":{...}} por problema.
// Fonte usada: github.com/mcognetta/lichess-combined-puzzle-game-db. node tools/preparar-taticas.cjs <arquivo.ndjson>
const fs = require('fs'), path = require('path'), { Chess } = require('chess.js');
const T = require('../src/data/themes.json'), ALIAS = { mateIn5: 'mateIn4', bishopEndgame: 'minorEndgame', knightEndgame: 'minorEndgame', queenRookEndgame: 'queenEndgame' };
const out = []; let bad = 0;
for (const l of fs.readFileSync(process.argv[2], 'utf8').split('\n')) {
  if (!l.includes('"puzzle"')) continue;
  const p = JSON.parse(l).puzzle, r = +p.Rating, th = p.Themes.split(' ');
  // Só problemas estáveis (muitas tentativas, rating firme) e bem votados.
  if (+p.RatingDeviation > 90 || +p.Popularity < 80 || +p.NbPlays < 200 || r < 600 || r > 2200 || !/^\w+$/.test(p.PuzzleId)) continue;
  const tags = [...new Set(th.map((t) => T[ALIAS[t] ?? t]?.[0]).filter(Boolean))].join('');
  if (!tags) continue; // sem tema não há o que ensinar
  const mv = p.Moves.split(' '), c = new Chess(p.FEN);
  try { for (const m of mv) c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }); } catch { bad++; continue; }
  if (mv.length % 2 || (th.includes('mate') && !c.isCheckmate())) { bad++; continue; }
  out.push([p.PuzzleId, r, p.FEN.split(' ').slice(0, 4).join(' '), mv.join(' '), tags].join('|'));
}
out.sort((a, b) => a.split('|')[1] - b.split('|')[1]);
fs.writeFileSync(path.join(__dirname, '../src/data/puzzles.txt'), out.join('\n'));
console.log(out.length, 'problemas,', bad, 'descartados');
