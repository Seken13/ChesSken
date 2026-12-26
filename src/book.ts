import rows from './data/openings.json';
import freqs from './data/freq.json';
import coursesText from './data/courses.txt?raw';
import type { Color } from './pieces';

/** Aberturas nomeadas (lichess-org/chess-openings, CC0) e os repertórios prontos do ChesSken. */
export interface Named { eco: string; name: string; en: string; moves: string[] }
export interface Line {
  name: string; moves: string[]; notes?: Record<number, string>;
  section?: string;
  /** Lance do adversário que é o erro desta linha, e se é só uma imprecisão. */
  err?: number; mild?: boolean;
  /** Lance do adversário que dá nome à linha. */
  key?: number;
  /** Lances da parte principal; os seguintes completam a linha até o 10º lance. */
  base?: number;
}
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
  const moves: string[] = [], notes: Record<number, string> = {}, line: Line = { name, moves, notes };
  for (const [, note, san] of text.matchAll(/\{([^}]*)\}|(\S+)/g)) {
    if (!san) { notes[moves.length - 1] = note; continue; }
    if (san === '|') { line.base = moves.length; continue; }
    if (san.endsWith('?') || san.endsWith('?!')) { line.err = line.key = moves.length; line.mild = san.endsWith('!'); }
    if (san.endsWith('@')) line.key = moves.length;
    moves.push(san.replace(/[?!@]/g, ''));
  }
  return line;
}

const FREQ = freqs as Record<string, number[]>;
/** Nome fixo da linha: não muda quando ela é estendida, e o progresso continua valendo. */
export const lineKey = (l: Line) => (l.base ? l.moves.slice(0, l.base) : l.moves).join(' ');
/** Chance (%) de a linha aparecer numa partida; serve para ensinar primeiro o que mais acontece. */
export const reach = (l: Line) => FREQ[lineKey(l)]?.[0] ?? 0;
/** De cada 100 adversários do nível, quantos jogam o lance `ply` nesta posição. Indefinido sem dados suficientes. */
export function share(l: Line, ply: number): number | undefined {
  const v = FREQ[lineKey(l)]?.[1 + (ply >> 1)];
  return v === undefined || v < 0 ? undefined : v;
}

export const COURSES: Course[] = [];
let section = '';
for (const l of coursesText.split('\n')) {
  if (l.startsWith('##')) section = l.slice(2).trim();
  else if (l.startsWith('#')) {
    section = '';
    const [id, color, name, about] = l.slice(1).split('|').map((s) => s.trim());
    COURSES.push({ id, color: color as Color, name, about, lines: [] });
  } else if (l.trim()) {
    const i = l.indexOf(':');
    COURSES.at(-1)!.lines.push({ ...parseLine(l.slice(0, i), l.slice(i + 1)), section });
  }
}
