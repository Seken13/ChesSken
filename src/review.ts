import { Chess, type Square } from 'chess.js';
import { nameOf } from './book';
import type { Engine, Eval } from './engine';
import type { Color } from './pieces';

/** Partidas do chess.com e a análise dos erros: quanto cada um custou e se o adversário aproveitou. */
export type Kind = 'mate' | 'casa' | 'solta' | 'troca' | 'garfo' | 'tatica' | 'mateperdido' | 'chance' | 'abertura' | 'final' | 'plano';
export interface Slip {
  /** Lance (contando do zero) em que o erro foi feito. */
  ply: number;
  kind: Kind;
  phase: 'abertura' | 'meio' | 'final';
  /** Pontos de chance de vitória perdidos com o lance (0 a 100). */
  loss: number;
  /** Fração da perda que restou depois da resposta do adversário: 1 = aproveitou tudo, 0 = devolveu tudo. */
  kept: number;
  best: string;
  /** Melhor resposta do adversário, quando ele não a encontrou. */
  punish?: string;
}
export interface Played {
  id: string; url: string; date: number; color: Color; opp: string; myElo: number; oppElo: number;
  score: number; how: string; type: string; base: number; inc: number;
  sans: string[];
  /** Segundos no relógio depois de cada lance. */
  clocks: number[];
  opening: string;
  slips?: Slip[];
  /** Versão da análise que encontrou os erros. */
  v?: number;
  /** Chance de vitória (0 a 100) em cada posição, começando antes do primeiro lance. */
  win?: number[];
}

// ---------- leitura ----------
const TYPES: Record<string, string> = { daily: 'diaria', rapid: 'rapida', blitz: 'blitz', bullet: 'bullet' };
interface ApiSide { username: string; rating: number; result: string }
interface ApiGame { url: string; pgn?: string; time_control: string; time_class: string; rules: string; end_time: number; white: ApiSide; black: ApiSide }

const clock = (t: string) => t.split(':').reduce((s, x) => s * 60 + +x, 0);
function movesOf(body: string) {
  const sans: string[] = [], clocks: number[] = [];
  let text = body, was = '';
  while (was !== text) { was = text; text = text.replace(/\([^()]*\)/g, ' '); }
  for (const [, note, word] of text.matchAll(/\{([^}]*)\}|(\S+)/g)) {
    if (note !== undefined) { const c = note.match(/%clk ([\d:.]+)/); if (c && sans.length) clocks[sans.length - 1] = clock(c[1]); continue; }
    const san = word.replace(/^\d+\.+/, '').replace(/[?!]+$/, '');
    if (!san || san[0] === '$' || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(san)) continue;
    sans.push(san);
  }
  return { sans, clocks };
}

function record(tags: Record<string, string>, body: string, me: string, api?: ApiGame): Played | undefined {
  if (tags.FEN || tags.SetUp === '1' || (tags.Variant && tags.Variant !== 'Standard') || (api && api.rules !== 'chess')) return;
  const w = (tags.White ?? '').toLowerCase(), b = (tags.Black ?? '').toLowerCase(), who = me.toLowerCase();
  const color: Color | undefined = w === who ? 'w' : b === who ? 'b' : undefined;
  if (!color) return;
  const { sans, clocks } = movesOf(body);
  if (sans.length < 6) return;
  // Repassa os lances: uma partida ilegível não pode entrar na base.
  const c = new Chess(), fens: string[] = [];
  try { for (let i = 0; i < sans.length; i++) { sans[i] = c.move(sans[i]).san; if (i < 40) fens.push(c.fen()); } } catch { return; }
  const res = tags.Result, tc = (api?.time_control ?? tags.TimeControl ?? '').match(/^(?:1\/)?(\d+)(?:\+(\d+))?/);
  const daily = /^1\//.test(api?.time_control ?? tags.TimeControl ?? ''), base = tc ? +tc[1] : 0, inc = tc ? +(tc[2] ?? 0) : 0;
  const full = base + 40 * inc;
  const url = api?.url ?? tags.Link ?? tags.Site ?? '', day = (tags.UTCDate ?? tags.Date ?? '').replace(/\./g, '-');
  const date = api ? api.end_time * 1000 : Date.parse(`${day}T${tags.EndTime?.slice(0, 8) ?? tags.UTCTime ?? '00:00:00'}Z`) || 0;
  return {
    id: /^https?:/.test(url) && /\d/.test(url) ? url : `${date}:${w}:${b}:${sans.slice(0, 30).join('')}`, url: /^https:\/\//.test(url) ? url : '', date, color,
    opp: tags[color === 'w' ? 'Black' : 'White'] ?? '', myElo: +(tags[color === 'w' ? 'WhiteElo' : 'BlackElo'] ?? 0) || 0, oppElo: +(tags[color === 'w' ? 'BlackElo' : 'WhiteElo'] ?? 0) || 0,
    score: res === '1/2-1/2' ? 0.5 : (res === '1-0') === (color === 'w') ? 1 : 0, how: tags.Termination ?? '',
    type: api ? TYPES[api.time_class] ?? api.time_class : daily ? 'diaria' : full < 180 ? 'bullet' : full < 600 ? 'blitz' : 'rapida',
    base: daily ? 0 : base, inc, sans, clocks, opening: nameOf(fens),
  };
}

/** Aceita PGN (uma ou várias partidas) ou a resposta mensal da API do chess.com. */
export function readGames(text: string, me: string): Played[] {
  const t = text.trim();
  if (t.startsWith('{') || t.startsWith('[{')) {
    const d = JSON.parse(t) as { games?: ApiGame[] } | ApiGame[], list = Array.isArray(d) ? d : d.games ?? [];
    return list.flatMap((g) => (g.pgn ? readPgn(g.pgn, me, g) : []));
  }
  return readPgn(t, me);
}
function readPgn(text: string, me: string, api?: ApiGame): Played[] {
  const out: Played[] = [];
  let tags: Record<string, string> = {}, body = '';
  const flush = () => { if (body.trim() && tags.Result && tags.Result !== '*') { const r = record(tags, body, me, api); if (r) out.push(r); } tags = {}; body = ''; };
  for (const l of text.split(/\r?\n/)) {
    const m = l.match(/^\[(\w+)\s+"(.*)"\]\s*$/);
    if (m) { if (body.trim()) flush(); tags[m[1]] = m[2]; } else body += `${l} `;
  }
  flush();
  return out;
}
/** Quem aparece em mais partidas do arquivo: serve de sugestão de usuário. */
export function guessPlayer(text: string) {
  const n = new Map<string, number>();
  for (const [, p] of text.matchAll(/\[(?:White|Black)\s+\\?"([^"\\]+)\\?"\]/g)) n.set(p, (n.get(p) ?? 0) + 1);
  const top = [...n].sort((a, b) => b[1] - a[1]);
  return top[0] && top[0][1] > (top[1]?.[1] ?? 0) ? top[0][0] : '';
}

/** Busca as partidas mais recentes direto do chess.com. */
/** Lê um mês por vez, com pausa, e pula os meses fechados antes de `since`: o chess.com recusa leitura pesada. */
export async function fetchGames(user: string, want: number, since: number, onStep: (n: number) => void): Promise<{ list: Played[]; whole: boolean }> {
  const get = async (u: string) => {
    const r = await fetch(u);
    if (r.status === 404) throw new Error('404');
    if (!r.ok) throw new Error(String(r.status));
    return r.text();
  };
  const { archives } = JSON.parse(await get(`https://api.chess.com/pub/player/${encodeURIComponent(user.toLowerCase())}/games/archives`)) as { archives: string[] };
  const out: Played[] = [];
  let whole = true, n = 0;
  for (const a of archives.reverse()) {
    if (out.length >= want) break;
    if (!a.startsWith('https://api.chess.com/')) continue;
    const [y, m] = a.split('/').slice(-2).map(Number);
    if (Date.UTC(y, m, 2) < since) break;
    if (n++) await new Promise((ok) => setTimeout(ok, 500));
    try {
      const month = (JSON.parse(await get(a)) as { games?: ApiGame[] }).games ?? [];
      for (let i = 0; i < month.length; i += 10) {
        for (const g of month.slice(i, i + 10)) if (g.pgn) out.push(...readPgn(g.pgn, user, g));
        await new Promise((ok) => setTimeout(ok)); // deixa a tela respirar
      }
    } catch (e) {
      if (!out.length) throw e;
      whole = false; // fica com o que já veio
      break;
    }
    onStep(Math.min(out.length, want));
  }
  return { list: out.sort((a, b) => b.date - a.date).slice(0, want), whole };
}

// ---------- análise ----------
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
/** Chance de vitória pela avaliação do motor (fórmula aberta do Lichess, tirada de partidas reais). */
export const winPct = (cp: number) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-1500, Math.min(1500, cp)))) - 1);

// Medido contra buscas 10 vezes maiores: acha 37 de 41 erros, com o mesmo custo a menos de 2 pontos.
const QUICK = 3000, DEEP = 40000;
/** Muda quando a análise muda: as partidas guardadas com outra versão são refeitas. */
export const VERSION = 2;
/** A partir daqui conta como erro: 10 pontos de chance de vitória. */
export const SLIP = 10;

const material = (c: Chess, me: Color) => c.board().flat().reduce((s, p) => s + (p ? (p.color === me ? 1 : -1) * VALUE[p.type] : 0), 0);
export function phaseOf(fen: string, ply: number): 'abertura' | 'meio' | 'final' {
  const heavy = [...fen.split(' ')[0]].reduce((s, ch) => s + (/[nbrq]/i.test(ch) ? VALUE[ch.toLowerCase()] : 0), 0);
  return heavy <= 26 ? 'final' : ply < 20 ? 'abertura' : 'meio';
}
const uci = (m: string) => ({ from: m.slice(0, 2) as Square, to: m.slice(2, 4) as Square, promotion: m[4] });
/** Joga a sequência e devolve quanto material ela muda, parando só numa posição sem captura em seguida. */
export function swing(fen: string, pv: string[], me: Color, max: number) {
  const c = new Chess(fen), from = material(c, me);
  let n = 0;
  for (const m of pv) {
    const before = new Chess(c.fen()), mv = before.move(uci(m));
    if (n >= max && !mv.captured && !mv.promotion) break;
    if (n >= max + 4) break;
    c.move(uci(m)); n++;
  }
  return material(c, me) - from;
}

export function classify(before: string, san: string, was: Eval, after: string, now: Eval, me: Color, ply: number): Kind {
  // `was` é da minha vez; `now` é da vez do adversário.
  if (now.mate > 0 && !(was.mate < 0)) return 'mate';
  if (was.mate > 0) return 'mateperdido';
  const c = new Chess(before), mine = c.move(san), gave = mine.captured ? VALUE[mine.captured] : 0;
  const lost = gave + swing(after, now.pv, me, 3), could = swing(before, was.pv, me, 4);
  if (lost <= -1 && lost < could && now.pv.length) {
    const r = c.move(uci(now.pv[0]));
    if (r.captured && r.to === mine.to) return mine.captured ? 'troca' : 'casa';
    if (r.captured) {
      const alone = !new Chess(after).attackers(r.to, me).length;
      if (alone || VALUE[r.captured] > VALUE[r.piece]) return 'solta';
    }
    const foe = r.color, hit = c.board().flat().filter((p) => p && p.color === me && p.type !== 'p' && c.attackers(p.square, foe).includes(r.to)
      && (p.type === 'k' || VALUE[p.type] > VALUE[r.piece] || !c.attackers(p.square, me).length));
    return hit.length > 1 ? 'garfo' : 'tatica';
  }
  if (could >= 2 && could > lost) return 'chance';
  const ph = phaseOf(before, ply);
  return ph === 'abertura' ? 'abertura' : ph === 'final' ? 'final' : 'plano';
}

/** Analisa uma partida: varredura rápida em todos os lances e análise funda só onde a chance de vitória caiu. */
export async function analyse(g: Played, engine: Engine, stopped: () => boolean): Promise<boolean> {
  const c = new Chess(), fens = [c.fen()], end: (number | undefined)[] = [undefined];
  for (const s of g.sans) {
    c.move(s);
    fens.push(c.fen());
    end.push(c.isCheckmate() ? (c.turn() === g.color ? 0 : 100) : c.isGameOver() ? 50 : undefined);
  }
  const evals: Eval[] = [], win: number[] = [], none: Eval = { cp: 0, mate: 0, pv: [] };
  const look = async (i: number, nodes: number) => {
    if (end[i] !== undefined) { evals[i] = none; win[i] = end[i]!; return; }
    const e = evals[i] = await engine.analyse(fens[i], nodes), w = winPct(e.cp);
    win[i] = (i % 2 ? 'b' : 'w') === g.color ? w : 100 - w;
  };
  for (let i = 0; i < fens.length; i++) { await look(i, QUICK); if (stopped()) return false; }
  const slips: Slip[] = [], first = g.color === 'w' ? 0 : 1, deep = new Set<number>();
  for (let i = first; i < g.sans.length; i += 2) {
    if (win[i] - win[i + 1] < SLIP * 0.6) continue;
    for (const j of [i, i + 1, i + 2]) if (j < fens.length && !deep.has(j)) { await look(j, DEEP); deep.add(j); if (stopped()) return false; }
    const loss = win[i] - win[i + 1], best = evals[i].pv[0];
    if (loss < SLIP || !best) continue;
    const b = new Chess(fens[i]).move(uci(best)).san;
    if (b === g.sans[i]) continue;
    // Sem resposta (a partida acabou ali), vale o resultado: derrota é o custo inteiro.
    const kept = i + 2 < fens.length ? Math.max(0, Math.min(1, (win[i] - win[i + 2]) / loss)) : g.score === 0 ? 1 : 0;
    const kind = end[i + 1] !== undefined ? 'plano' : classify(fens[i], g.sans[i], evals[i], fens[i + 1], evals[i + 1], g.color, i);
    const reply = evals[i + 1].pv[0] ? new Chess(fens[i + 1]).move(uci(evals[i + 1].pv[0])).san : undefined;
    slips.push({ ply: i, kind, phase: phaseOf(fens[i], i), loss: Math.round(loss), kept: Math.round(kept * 100) / 100, best: b, punish: reply === g.sans[i + 1] ? undefined : reply });
  }
  g.slips = slips;
  g.v = VERSION;
  g.win = win.map(Math.round);
  return true;
}
