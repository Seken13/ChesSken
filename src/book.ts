import rows from './data/openings.json';
import coursesText from './data/courses.txt?raw';
import type { Color } from './pieces';

/** Aberturas nomeadas (lichess-org/chess-openings, CC0) e os repertórios prontos do ChesSken. */
export interface Named { eco: string; name: string; en: string; moves: string[] }
export interface Line { name: string; moves: string[]; notes?: Record<number, string> }
export interface Course { id: string; color: Color; name: string; about: string; lines: Line[] }

const parse = (row: string): Named => { const [eco, en, name, sans] = row.split('|'); return { eco, en, name, moves: sans.split(' ') }; };
let byKey: Map<string, string> | undefined;

/** Precisa ser igual à de tools/preparar-aberturas.cjs. */
function key(fen: string) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const ch of fen.split(' ').slice(0, 2).join(' ')) {
    const c = ch.charCodeAt(0);
    a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
  }
  return ((b >>> 0) * 2097152 + (a >>> 11)).toString(36);
}

/** Nome da abertura pela posição: vale mesmo quando se chega por outra ordem de lances. */
export function nameOf(fens: string[]): string {
  byKey ??= new Map((rows as string[]).map((r) => [r.slice(r.lastIndexOf('|') + 1), r]));
  for (let i = Math.min(fens.length, 40) - 1; i >= 0; i--) {
    const row = byKey.get(key(fens[i]));
    if (row) return parse(row).name;
  }
  return '';
}

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function search(text: string, limit = 40): Named[] {
  const words = plain(text).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return (rows as string[]).filter((r) => { const p = plain(r); return words.every((w) => p.includes(w)); })
    .map(parse).sort((a, b) => a.moves.length - b.moves.length).slice(0, limit);
}

/** Lê "e4 {comentário} e5 ..." */
export function parseLine(name: string, text: string): Line {
  const moves: string[] = [], notes: Record<number, string> = {};
  for (const [, note, san] of text.matchAll(/\{([^}]*)\}|(\S+)/g)) {
    if (san) moves.push(san); else notes[moves.length - 1] = note;
  }
  return { name, moves, notes };
}

export const COURSES: Course[] = [];
for (const l of coursesText.split('\n')) {
  if (l.startsWith('#')) {
    const [id, color, name, about] = l.slice(1).split('|').map((s) => s.trim());
    COURSES.push({ id, color: color as Color, name, about, lines: [] });
  } else if (l.trim()) {
    const i = l.indexOf(':');
    COURSES.at(-1)!.lines.push(parseLine(l.slice(0, i), l.slice(i + 1)));
  }
}
