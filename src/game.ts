import { Chess, DEFAULT_POSITION, type Move, type Square } from 'chess.js';
import type { Code, Color, Kind } from './pieces';

export type Position = Map<Square, Code>;
export interface Saved { start: string; sans: string[]; ply: number }
export interface Result { winner: Color | null; reason: string }

export function parseFen(fen: string): Position {
  const pos: Position = new Map();
  fen.split(' ')[0].split('/').forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') { f += +ch; continue; }
      const color = ch === ch.toUpperCase() ? 'w' : 'b';
      pos.set(('abcdefgh'[f++] + (8 - r)) as Square, (color + ch.toLowerCase()) as Code);
    }
  });
  return pos;
}

/** Partida: lista de lances + um cursor (ply) para navegar por ela. */
export class Game {
  start = DEFAULT_POSITION;
  moves: Move[] = [];
  ply = 0;
  /** Posição no cursor. */
  view = new Chess();
  /** Partida inteira, com histórico: necessária para detectar repetição. */
  private line = new Chess();

  get fen() { return this.ply ? this.moves[this.ply - 1].after : this.start; }
  get turn(): Color { return this.view.turn(); }
  get last(): Move | undefined { return this.moves[this.ply - 1]; }
  get atEnd() { return this.ply === this.moves.length; }

  get check(): Square | undefined {
    return this.view.isCheck() ? this.view.findPiece({ type: 'k', color: this.turn })[0] : undefined;
  }

  get result(): Result | null {
    if (!this.atEnd) return null;
    const c = this.line;
    if (c.isCheckmate()) return { winner: c.turn() === 'w' ? 'b' : 'w', reason: 'por xeque-mate' };
    if (c.isStalemate()) return { winner: null, reason: 'por afogamento' };
    if (c.isInsufficientMaterial()) return { winner: null, reason: 'por material insuficiente' };
    if (c.isThreefoldRepetition()) return { winner: null, reason: 'por repetição' };
    if (c.isDrawByFiftyMoves()) return { winner: null, reason: 'pela regra dos 50 lances' };
    return null;
  }

  dests(from: Square): Move[] {
    return this.result ? [] : this.view.moves({ square: from, verbose: true });
  }

  /** Joga a partir do cursor. Os lances que vinham depois são substituídos. */
  play(from: Square, to: Square, promotion?: Kind): Move | null {
    if (this.result) return null;
    if (!this.atEnd) {
      this.moves.length = this.ply;
      this.rebuild();
    }
    try {
      const m = this.line.move({ from, to, promotion });
      this.moves.push(m);
      this.go(this.moves.length);
      return m;
    } catch { return null; }
  }

  go(ply: number) {
    this.ply = Math.max(0, Math.min(this.moves.length, ply));
    this.view = new Chess(this.fen, { skipValidation: true });
  }

  /** Remove o último lance antes do cursor (e o que viesse depois). */
  takeBack() {
    if (!this.ply) return;
    this.moves.length = this.ply - 1;
    this.rebuild();
    this.go(this.moves.length);
  }

  private rebuild() {
    this.line = new Chess(this.start, { skipValidation: true });
    for (const m of this.moves) this.line.move(m.san);
  }

  save(): Saved { return { start: this.start, sans: this.moves.map((m) => m.san), ply: this.ply }; }

  load(s: Saved) {
    const line = new Chess(s.start);
    const moves = s.sans.map((san) => line.move(san)); // lança se o salvo estiver corrompido
    this.start = s.start;
    this.line = line;
    this.moves = moves;
    this.go(s.ply);
  }

  reset() { this.load({ start: DEFAULT_POSITION, sans: [], ply: 0 }); }

  pgn() {
    const r = this.result;
    const line = new Chess(this.start);
    for (const m of this.moves) line.move(m.san);
    line.setHeader('Event', 'ChesSken');
    line.setHeader('Result', !r ? '*' : r.winner === 'w' ? '1-0' : r.winner === 'b' ? '0-1' : '1/2-1/2');
    return line.pgn();
  }
}
