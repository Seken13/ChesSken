import { Chess } from 'chess.js';
import { Engine } from './engine';
import { winPct } from './review';

/** Nota do ponto de vista das brancas; `mate` em lances, com sinal. `over`: a partida acabou nesta posição. */
export interface Rated { cp: number; mate: number; over?: boolean }
const NODES = 120000;
const num = (r: Rated) => (r.over ? (r.cp ? '#' : '0,0') : r.mate ? `M${Math.abs(r.mate)}` : (Math.abs(r.cp) / 100).toFixed(1).replace('.', ','));
/** Nota vista por um dos lados: "+1,9". */
export const forSide = (r: Rated, c: 'w' | 'b') => { const v = (r.mate || r.cp) * (c === 'w' ? 1 : -1), n = num(r); return n === '0,0' ? n : `${v > 0 ? '+' : '−'}${n}`; };

export function createEvalBar(board: HTMLElement) {
  const el = document.createElement('div');
  el.id = 'evalbar'; el.hidden = true; el.setAttribute('role', 'img');
  el.innerHTML = '<i></i><b></b>';
  board.append(el);
  const known = new Map<string, Rated>();
  let engine: Engine | undefined, now: string | undefined, busy = false;

  /** Um cálculo só por posição: a barra e os textos mostram sempre a mesma nota. */
  const asked = new Map<string, Promise<Rated>>();
  function rate(fen: string): Promise<Rated> {
    let p = asked.get(fen);
    if (!p) { asked.set(fen, p = compute(fen)); p.catch(() => asked.delete(fen)); }
    return p;
  }
  async function compute(fen: string): Promise<Rated> {
    const c = new Chess(fen), side = c.turn() === 'w' ? 1 : -1;
    let r: Rated;
    if (c.isGameOver()) r = { cp: c.isCheckmate() ? -10000 * side : 0, mate: 0, over: true };
    else { const e = await (engine ??= new Engine()).analyse(fen, NODES); r = { cp: e.cp * side, mate: e.mate * side }; }
    known.set(fen, r);
    return r;
  }
  function paint(r: Rated) {
    const v = r.mate || r.cp;
    el.style.setProperty('--w', `${r.mate || r.over && r.cp ? (v > 0 ? 100 : 0) : Math.max(4, Math.min(96, winPct(r.cp)))}%`);
    el.classList.toggle('up', v >= 0);
    el.querySelector('b')!.textContent = num(r);
    el.setAttribute('aria-label', `Avaliação: ${num(r) === '0,0' ? 'igual' : `${num(r)} para as ${v > 0 ? 'brancas' : 'pretas'}`}`);
  }
  // Só interessa a posição da tela: as que passaram depressa não entram na fila.
  async function pump() {
    if (busy) return;
    busy = true;
    try { while (now && !known.has(now)) { const f = now, r = await rate(f); if (f === now) paint(r); } } catch { now = undefined; el.hidden = true; }
    busy = false;
  }
  return {
    rate,
    /** Sequência que o motor acha melhor para os dois lados. */
    think: async (fen: string) => (new Chess(fen).isGameOver() ? [] : (await (engine ??= new Engine()).analyse(fen, 300000)).pv),
    show(fen: string | undefined, flipped: boolean, reserve = false) {
      now = fen; el.hidden = !fen;
      document.documentElement.classList.toggle('has-eval', !!fen || reserve);
      el.classList.toggle('flip', flipped);
      if (!fen) return;
      const r = known.get(fen);
      if (r) paint(r); else void pump();
    },
  };
}
