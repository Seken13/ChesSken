import { Chess, type Move } from 'chess.js';

/** Um lance possível com a nota dele, do lado de quem joga. */
export interface Option { uci: string; cp: number }
const win = (cp: number) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-1500, Math.min(1500, cp)))) - 1);
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 99 };

/**
 * Quanto um jogador perde de chance de vitória por lance, medido em 220 partidas reais (Lichess, 1350):
 * metade dos lances perde até 2 pontos, um em dez perde 17 ou mais. `size` estica ou encolhe esse perfil.
 */
const CURVE: [number, number][] = [[0, 0], [0.3, 0.4], [0.5, 1.8], [0.6, 3], [0.7, 5], [0.8, 8.5], [0.85, 11.5], [0.9, 17], [0.95, 27], [0.98, 43], [1, 62]];
function slip(size: number, rnd: () => number) {
  const p = rnd(), i = CURVE.findIndex(([q]) => q >= p), [a, x] = CURVE[Math.max(0, i - 1)], [b, y] = CURVE[Math.max(1, i)];
  return (x + ((p - a) / (b - a || 1)) * (y - x)) * size;
}

/**
 * Rating aproximado do chess.com → medida dos erros. Os pontos vêm de 360 partidas entre os próprios níveis,
 * ancoradas na perda média por lance de jogadores reais do Lichess e convertidas para a escala do chess.com.
 */
const LEVELS: [number, number][] = [[400, 7], [500, 4.5], [650, 3], [800, 2], [1040, 1.4], [1230, 1], [1720, 0.65], [1910, 0.4], [2100, 0.2], [2400, 0]];
export const MIN = 400, MAX = 2400;
export function sizeOf(rating: number) {
  const i = Math.max(1, LEVELS.findIndex(([r]) => r >= rating)), [a, x] = LEVELS[i - 1], [b, y] = LEVELS[i];
  return rating >= MAX ? 0 : x + ((Math.max(a, rating) - a) / (b - a)) * (y - x);
}

/** Escolhe um lance como um jogador que erra na medida `size`: 0 é o melhor lance sempre. */
export function choose(fen: string, options: Option[], size: number, last?: Move, rnd: () => number = Math.random): string {
  const list = [...options].sort((a, b) => b.cp - a.cp), top = win(list[0].cp), c = new Chess(fen), me = c.turn(), foe = me === 'w' ? 'b' : 'w';
  if (size <= 0 || list.length === 1) return list[0].uci;
  const moves = new Map(c.moves({ verbose: true }).map((m) => [m.from + m.to + (m.promotion ?? ''), m]));
  const all = list.flatMap((o) => { const m = moves.get(o.uci); return m ? [{ uci: o.uci, m, loss: top - win(o.cp), cp: o.cp }] : []; });
  if (!all.length) return list[0].uci;
  // O que quase todo mundo vê: mate em um e a recaptura óbvia.
  if (all[0].m.san.endsWith('#') && rnd() < 1 - 0.18 * size) return all[0].uci;
  const back = last?.captured ? all.find((x) => x.m.to === last.to && x.loss < 4) : undefined;
  if (back && rnd() < 1 - 0.07 * size) return back.uci;
  const want = slip(size, rnd), room = 1.5 + want * 0.35;
  let near = all.filter((x) => Math.abs(x.loss - want) <= room);
  if (!near.length) { const under = all.filter((x) => x.loss <= want), edge = under.at(-1)!.loss; near = under.filter((x) => edge - x.loss < 1); }
  // Entre erros do mesmo tamanho, o mais humano: descuido, não peça entregue em casa atacada.
  const weight = near.map(({ m }) => {
    const hunters = c.attackers(m.to, foe).map((s) => VALUE[c.get(s)!.type]), low = hunters.length ? Math.min(...hunters) : 99;
    let w = 1;
    if (!m.captured && low < VALUE[m.piece]) w *= 0.12; else if (!m.captured && hunters.length && c.attackers(m.to, me).length < 2 && m.piece !== 'p') w *= 0.3;
    if (m.captured) w *= 2; if (/\+/.test(m.san)) w *= 1.6;
    if ('nb'.includes(m.piece) && m.from[1] === (me === 'w' ? '1' : '8')) w *= 2;
    if (m.isKingsideCastle() || m.isQueensideCastle()) w *= 4; else if (m.piece === 'k') w *= 0.5;
    if (last && !m.captured && m.to === last.from) w *= 0.8;
    return w;
  });
  let r = rnd() * weight.reduce((s, x) => s + x, 0);
  return near[Math.max(0, weight.findIndex((w) => (r -= w) <= 0))].uci;
}
