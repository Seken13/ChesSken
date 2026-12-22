export type Color = 'w' | 'b';
export type Kind = 'k' | 'q' | 'r' | 'b' | 'n' | 'p';
export type Code = `${Color}${Kind}`;

const files = import.meta.glob<string>('./pieces/*/*.svg', { query: '?raw', import: 'default', eager: true });

export const PIECE_SETS = [
  { id: 'chessken', name: 'ChesSken' },
  { id: 'papercut', name: 'Papel' },
  { id: 'cburnett', name: 'Clássica' },
  { id: 'chessnut', name: 'Torneio' },
];

export function pieceUrl(set: string, code: Code): string {
  const svg = files[`./pieces/${set}/${code[0]}${code[1].toUpperCase()}.svg`];
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

const CODES = [...'wb'].flatMap((c) => [...'kqrbnp'].map((k) => (c + k) as Code));
const sheet = document.createElement('style');
document.head.append(sheet);

/** Troca o conjunto de peças em todo o app; cada peça só usa a classe do seu código (.wn, .bq…). */
export function applyPieceSet(set: string) {
  sheet.textContent = CODES.map((c) => `.${c}{background-image:${pieceUrl(set, c)}}`).join('\n');
}
