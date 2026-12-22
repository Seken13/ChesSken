import T from './data/themes.json';
import type { Kind } from './review';

/** Problemas táticos da base aberta do Lichess, embutidos no app. */
export interface Puzzle { id: string; rating: number; fen: string; /** Começa pelo lance do adversário. */ moves: string[]; themes: string }
export interface Theme { code: string; name: string; what: string; how: string }
export const THEMES = new Map<string, Theme>(Object.values(T).map(([code, name, what, how]) => [code, { code, name, what, how }]));
const code = (k: keyof typeof T) => T[k][0];

let all: Promise<Puzzle[]> | undefined;
/** Em ordem de rating. */
export const puzzles = () => (all ??= import('./data/puzzles.txt?raw').then(({ default: t }) => t.split('\n').map((l) => {
  const [id, rating, fen, moves, themes] = l.split('|');
  return { id, rating: +rating, fen: `${fen} 0 1`, moves: moves.split(' '), themes };
})));

/** Que temas treinam cada tipo de erro das partidas. */
export const FOR: Record<Kind, string[]> = {
  casa: [code('hangingPiece'), code('trappedPiece'), code('capturingDefender')],
  solta: [code('hangingPiece'), code('pin'), code('skewer'), code('trappedPiece')],
  troca: [code('capturingDefender'), code('intermezzo'), code('deflection')],
  garfo: [code('fork'), code('discoveredAttack')],
  tatica: [code('fork'), code('pin'), code('discoveredAttack'), code('skewer'), code('defensiveMove')],
  mate: [code('mateIn1'), code('mateIn2'), code('backRankMate'), code('defensiveMove')],
  mateperdido: [code('mateIn1'), code('mateIn2'), code('mateIn3'), code('backRankMate')],
  chance: [code('hangingPiece'), code('fork'), code('trappedPiece')],
  abertura: [code('opening'), code('attackingF2F7')],
  final: [code('pawnEndgame'), code('rookEndgame'), code('minorEndgame'), code('promotion')],
  plano: [code('defensiveMove'), code('quietMove'), code('kingsideAttack')],
};

/** Tempo de referência em segundos: mais lances e problema mais difícil pedem mais. Só informa; não muda o acerto. */
export const pace = (p: Puzzle) => Math.round(8 + 7 * (p.moves.length / 2) + Math.max(0, p.rating - 900) / 50);

/** Glicko de um jogo só: o problema tem rating firme, o seu se ajusta mais rápido no começo. */
export function rate(r: number, rd: number, puzzle: number, ok: boolean): [number, number] {
  const q = Math.LN10 / 400, g = 1 / Math.sqrt(1 + (3 * q * q * 75 * 75) / Math.PI ** 2), e = 1 / (1 + 10 ** ((-g * (r - puzzle)) / 400));
  const d = 1 / (q * q * g * g * e * (1 - e)), v = 1 / (1 / (rd * rd) + 1 / d);
  return [Math.max(400, Math.min(2800, r + q * v * g * ((ok ? 1 : 0) - e))), Math.max(55, Math.sqrt(v))];
}
