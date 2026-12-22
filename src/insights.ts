import { COURSES } from './book';
import { SLIP, type Kind, type Played, type Slip } from './review';
import type { Color } from './pieces';

/** Do que aconteceu nas partidas para o que melhorar primeiro. */
export interface Hit { g: Played; s: Slip }
export interface Group { id: string; name: string; hits: Hit[]; /** Soma das chances perdidas. */ raw: number; /** Parte que os adversários aproveitaram. */ cost: number; games: number }

export const KINDS: Record<Kind, { name: string; what: string; how: string }> = {
  casa: { name: 'Peça levada para casa atacada', what: 'Você moveu a peça para uma casa onde ela podia ser capturada.', how: 'Antes de soltar a peça, pergunte: quem do adversário alcança esta casa?' },
  solta: { name: 'Peça deixada sem defesa', what: 'Outra peça sua estava atacada e ficou para trás.', how: 'Depois de cada lance do adversário, procure o que ele passou a atacar. Só então pense no seu plano.' },
  troca: { name: 'Troca que perde material', what: 'Você capturou, mas a recaptura saiu mais cara.', how: 'Antes de capturar, conte atacantes e defensores e o valor de cada peça.' },
  garfo: { name: 'Ataque duplo sofrido', what: 'Um só lance do adversário atacou duas peças suas.', how: 'Cuidado com peças valiosas em casas que um cavalo, peão ou dama alcança de uma vez.' },
  tatica: { name: 'Tática que você não viu', what: 'O adversário ganhava material em poucos lances.', how: 'Confira os xeques, as capturas e as ameaças dele antes de jogar.' },
  mate: { name: 'Mate permitido', what: 'O lance deixou um mate forçado contra você.', how: 'Com o rei exposto, olhe primeiro todos os xeques do adversário.' },
  mateperdido: { name: 'Mate que você deixou passar', what: 'Havia mate forçado para você.', how: 'Quando estiver atacando, examine todos os xeques até o fim.' },
  chance: { name: 'Material de graça não aproveitado', what: 'Dava para ganhar material e você jogou outra coisa.', how: 'Quando o adversário jogar, pergunte: o que este lance deixou sem defesa?' },
  abertura: { name: 'Erro de abertura', what: 'Sem perder material na hora, a posição piorou nos primeiros lances.', how: 'Revise a linha na aba Aberturas: desenvolva, roque e não mova a mesma peça duas vezes.' },
  final: { name: 'Erro de final', what: 'Com poucas peças, o lance mudou o resultado.', how: 'No final, ative o rei e conte os lances dos peões até a promoção.' },
  plano: { name: 'Lance que piora a posição', what: 'Nada foi capturado, mas o adversário ficou bem melhor.', how: 'Compare com o melhor lance e procure o que ele resolve: segurança do rei, peça mal colocada ou centro.' },
};
export const PHASES: Record<string, string> = { abertura: 'Abertura', meio: 'Meio-jogo', final: 'Final' };

/** Agrupa e ordena pelo custo real: quanto se perdeu vezes quanto o adversário aproveitou. */
export function group(games: Played[], by: (h: Hit) => string, name: (id: string) => string): Group[] {
  const m = new Map<string, Group>();
  for (const g of games) for (const s of g.slips ?? []) {
    const id = by({ g, s });
    let x = m.get(id);
    if (!x) m.set(id, x = { id, name: name(id), hits: [], raw: 0, cost: 0, games: 0 });
    x.hits.push({ g, s }); x.raw += s.loss; x.cost += s.loss * s.kept;
  }
  for (const x of m.values()) x.games = new Set(x.hits.map((h) => h.g)).size;
  return [...m.values()].sort((a, b) => b.cost - a.cost);
}
export const byKind = (games: Played[]) => group(games, (h) => h.s.kind, (id) => KINDS[id as Kind].name);
export const byPhase = (games: Played[]) => group(games, (h) => h.s.phase, (id) => PHASES[id]);

export const used = (h: Hit) => h.s.kept >= 0.5;
/** Leitura de um grupo: crítico só quando custa muito E é aproveitado; grave mas impune fica para depois. */
export function verdict(x: Group, all: Group[]): { id: 'critico' | 'atencao' | 'depois' | 'pouco'; label: string } {
  const total = all.reduce((s, g) => s + g.cost, 0) || 1, rate = x.cost / (x.raw || 1), part = x.cost / total;
  if (x.hits.length < 3) return { id: 'pouco', label: 'Poucos casos' };
  if (rate >= 0.6 && part >= 0.15) return { id: 'critico', label: 'Crítico' };
  if (rate < 0.4) return { id: 'depois', label: 'Pouco aproveitado' };
  return { id: 'atencao', label: 'Atenção' };
}
/** Custo por partida nas 50 mais novas (ou na metade, em bases pequenas) contra as anteriores. */
export function trend(x: Group, games: Played[]): 'melhor' | 'pior' | '' {
  if (games.length < 30 || x.hits.length < 8) return '';
  const cut = [...games].sort((a, b) => b.date - a.date).slice(0, Math.min(50, games.length >> 1)), news = new Set(cut);
  let a = 0, b = 0;
  for (const h of x.hits) if (news.has(h.g)) a += h.s.loss * h.s.kept; else b += h.s.loss * h.s.kept;
  a /= news.size; b /= games.length - news.size;
  return a < b * 0.7 ? 'melhor' : a > b * 1.4 ? 'pior' : '';
}

/** Tempo e erros: lances rápidos demais e apuro no relógio. */
export function pace(games: Played[]) {
  const n = { fast: [0, 0], calm: [0, 0], low: [0, 0] };
  for (const g of games) {
    if (!g.base || !g.clocks.length || !g.slips) continue;
    const bad = new Set(g.slips.map((s) => s.ply));
    for (let i = g.color === 'w' ? 0 : 1; i < g.sans.length; i += 2) {
      const now = g.clocks[i], was = i > 1 ? g.clocks[i - 2] : g.base;
      if (i < 12 || now === undefined || was === undefined) continue;
      const spent = was - now + g.inc, k = was < g.base * 0.1 ? 'low' : spent < 4 ? 'fast' : 'calm';
      n[k][0]++; if (bad.has(i)) n[k][1]++;
    }
  }
  return n;
}

export interface Opening { name: string; color: Color; games: Played[]; score: number; cost: number }
/** Aberturas jogadas, pelo que custaram nos 12 primeiros lances. */
export function openings(games: Played[]): Opening[] {
  const m = new Map<string, Opening>();
  for (const g of games) {
    const name = g.opening.split(/[:,]/)[0] || 'Sem nome', k = g.color + name;
    let o = m.get(k);
    if (!o) m.set(k, o = { name, color: g.color, games: [], score: 0, cost: 0 });
    o.games.push(g); o.score += g.score;
    o.cost += (g.slips ?? []).filter((s) => s.ply < 24).reduce((s, x) => s + x.loss * x.kept, 0);
  }
  return [...m.values()].filter((o) => o.games.length > 1).sort((a, b) => b.games.length - a.games.length);
}

export interface Off { ply: number; played: string; should: string[]; games: Played[]; loss: number }
/** Onde o jogador saiu do próprio repertório, juntando as partidas que saíram do mesmo jeito. */
export function offBook(games: Played[], active: string[]): Off[] {
  const book = { w: new Map<string, Set<string>>(), b: new Map<string, Set<string>>() };
  for (const c of COURSES) if (active.includes(c.id)) for (const l of c.lines) {
    for (let i = c.color === 'w' ? 0 : 1; i < l.moves.length; i += 2) {
      const k = l.moves.slice(0, i).join(' ');
      if (!book[c.color].has(k)) book[c.color].set(k, new Set());
      book[c.color].get(k)!.add(l.moves[i]);
    }
  }
  const m = new Map<string, Off>();
  for (const g of games) for (let i = g.color === 'w' ? 0 : 1; i < Math.min(24, g.sans.length); i += 2) {
    const k = g.sans.slice(0, i).join(' '), should = book[g.color].get(k);
    if (!should) break;
    if (should.has(g.sans[i])) continue;
    const id = `${g.color}${k} ${g.sans[i]}`, o = m.get(id) ?? { ply: i, played: g.sans[i], should: [...should], games: [], loss: 0 };
    o.games.push(g); if (g.win) o.loss += Math.max(0, g.win[i] - g.win[i + 1]);
    m.set(id, o);
    break;
  }
  return [...m.values()].sort((a, b) => b.loss - a.loss || b.games.length - a.games.length);
}
export interface Block { from: number; to: number; games: number; cost: number; score: number }
/** Blocos de 50 partidas, do mais novo para o mais antigo: custo dos erros por partida e pontos feitos. */
export function blocks(games: Played[], size = 50): Block[] {
  const s = [...games].sort((a, b) => b.date - a.date), out: Block[] = [];
  for (let i = 0; i + size <= s.length; i += size) {
    const g = s.slice(i, i + size);
    out.push({ from: g[size - 1].date, to: g[0].date, games: size, score: g.reduce((n, x) => n + x.score, 0) / size, cost: g.reduce((n, x) => n + x.slips!.reduce((m, h) => m + h.loss * h.kept, 0), 0) / size });
  }
  return out;
}
export { SLIP };
