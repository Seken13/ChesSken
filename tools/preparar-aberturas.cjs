// Gera src/data/openings.json a partir dos .tsv de lichess-org/chess-openings (CC0): node tools/preparar-aberturas.cjs <pasta>
const fs = require('fs'), path = require('path'), { Chess } = require('chess.js');
const TRAD = { Sicilian: 'Siciliana', French: 'Francesa', Italian: 'Italiana', 'Ruy Lopez': 'Espanhola (Ruy Lopez)', Spanish: 'Espanhola', Scotch: 'Escocesa', English: 'Inglesa', Dutch: 'Holandesa', Scandinavian: 'Escandinava', Slav: 'Eslava', 'Semi-Slav': 'Semieslava', Vienna: 'Vienense', "King's Indian": 'Índia do Rei', "Queen's Indian": 'Índia da Dama', 'Nimzo-Indian': 'Nimzoíndia', 'Bogo-Indian': 'Bogoíndia', 'Old Indian': 'Índia Antiga', Indian: 'Índia', Modern: 'Moderna', Russian: 'Russa (Petroff)', "Petrov's": 'Petroff', Portuguese: 'Portuguesa', Hungarian: 'Húngara', Polish: 'Polonesa', Danish: 'Dinamarquesa', Latvian: 'Letão', Catalan: 'Catalã', Closed: 'Fechada', Open: 'Aberta', Exchange: 'das Trocas', Advance: 'do Avanço', Classical: 'Clássica', Accelerated: 'Acelerada', Declined: 'Recusado', Accepted: 'Aceito', "King's": 'do Rei', "Queen's": 'da Dama', "Bishop's": 'do Bispo', "King's Knight": 'do Cavalo do Rei', 'Two Knights': 'Dois Cavalos', 'Three Knights': 'Três Cavalos', 'Four Knights': 'Quatro Cavalos', "King's Pawn": 'do Peão do Rei', "Queen's Pawn": 'do Peão da Dama', Main: 'Principal', Symmetrical: 'Simétrica', Dragon: 'Dragão', London: 'Londres', Hedgehog: 'Ouriço' };
const KIND = { Defense: 'Defesa', Opening: 'Abertura', Variation: 'Variante', Attack: 'Ataque', Gambit: 'Gambito', System: 'Sistema', Game: 'Partida', Countergambit: 'Contragambito', Counterattack: 'Contra-ataque', Countergambit: 'Contragambito', Line: 'Linha', Trap: 'Armadilha', Formation: 'Formação' };
const w = (s) => TRAD[s] ?? s;
const part = (s) => {
  let tail = ''; const d = s.match(/^(.*) (Declined|Accepted)$/); if (d) { s = d[1]; tail = ' ' + TRAD[d[2]]; }
  const m = s.match(/^(.*) (\w+)$/);
  if (m && KIND[m[2]]) return `${{ Italian: 'Abertura Italiana', Scotch: 'Abertura Escocesa', Vienna: 'Abertura Vienense' }[m[2] === 'Game' && m[1]] ?? `${KIND[m[2]]} ${w(m[1])}`}${tail}`;
  return w(s) + tail;
};
const pt = (name) => name.split(': ').map((x) => x.split(', ').map(part).join(', ')).join(': ').replace(/, with /g, ', com ').replace(/, without /g, ', sem ');
const key = (fen) => { let a = 0xdeadbeef, b = 0x41c6ce57; for (const ch of fen.split(' ').slice(0, 2).join(' ')) { const c = ch.charCodeAt(0); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return ((b >>> 0) * 2097152 + (a >>> 11)).toString(36); };
const rows = new Map();
for (const f of 'abcde') for (const l of fs.readFileSync(path.join(process.argv[2], f + '.tsv'), 'utf8').trim().split('\n').slice(1)) {
  const [eco, name, pgn] = l.split('\t'), g = new Chess(), sans = pgn.replace(/\d+\.\s*/g, '').trim().split(/\s+/);
  for (const s of sans) g.move(s);
  rows.set(key(g.fen()), [eco, name, pt(name), sans.join(' '), key(g.fen())].join('|'));
}
const out = [...rows.values()].sort();
fs.writeFileSync(path.join(__dirname, '../src/data/openings.json'), JSON.stringify(out).replace(/","/g, '",\n"'));
console.log(out.length, 'aberturas');
for (const q of ['Italian Game: Giuoco', 'Caro-Kann Defense', "Queen's Gambit Declined", 'London', 'Sicilian Defense: Naj', "King's Indian Defense", 'Ruy Lopez: Mor']) console.log(out.find((r) => r.includes('|' + q))?.split('|').slice(0, 3).join(' | '));
