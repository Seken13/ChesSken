import type { Square } from 'chess.js';
import type { Code, Color, Kind } from './pieces';
import type { Position } from './game';

export interface Dest { to: Square; capture: boolean; promotion: boolean; castleRook?: Square }
export interface BoardHooks {
  turn(): Color;
  dests(from: Square): Dest[];
  move(from: Square, to: Square, promotion?: Kind): void;
  illegal(): void;
  /** Cor que pode fazer pré-lances agora: a de quem espera a resposta do adversário. */
  premover(): Color | undefined;
}
export interface Premove { from: Square; to: Square; color: Color }
export interface Mark { from: Square; to: Square; color: string }
interface Piece { el: HTMLElement; code: Code }
interface Drag {
  id: number; from: Square; piece: Piece; touch: boolean; wasSelected: boolean;
  x0: number; y0: number; x: number; y: number; lifted: boolean; rect: DOMRect; frame: number;
}

const FILES = 'abcdefgh';
const LIFT = 1.9; // no toque a peça cresce para não sumir sob o dedo
const div = (cls: string) => Object.assign(document.createElement('div'), { className: cls });

export class Board {
  orientation: Color = 'w';
  showDests = true;
  private pieces = new Map<Square, Piece>();
  private dests: Dest[] = [];
  private selected?: Square;
  private drag?: Drag;
  private lastMove?: [Square, Square];
  private check?: Square;
  private marks: Mark[] = [];
  private draw?: { id: number; from: Square; to?: Square; color: string };
  private pending?: { from: Square; to: Square; hidden?: HTMLElement };
  /** O toque que abre a promoção gera um clique em cima da dama; só valem toques iniciados no seletor. */
  private armed = false;
  /** Casa de onde a peça foi solta à mão: ela já está no destino, não anima. */
  private dropped?: Square;

  /** Fila de pré-lances. As peças aparecem como ficariam depois deles; `real` é a posição de verdade. */
  private pre: Premove[] = [];
  private real: Position = new Map();
  /** A seleção atual começou como pré-lance: sobrevive à jogada do adversário. */
  private early = false;
  /** O lance que está sendo feito veio da fila: a peça já está no destino. */
  private fromQueue = false;

  private squares = div('layer');
  private hints = div('layer');
  private army = div('layer');
  private hover = div('hover');
  private coords = div('layer coords');
  private svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  private picker = div('picker');

  constructor(private el: HTMLElement, private hooks: BoardHooks) {
    this.svg.setAttribute('viewBox', '0 0 8 8');
    this.svg.setAttribute('class', 'layer marks');
    this.hover.hidden = this.picker.hidden = true;
    el.append(this.squares, this.coords, this.hover, this.hints, this.army, this.svg, this.picker);
    el.addEventListener('pointerdown', (e) => this.down(e));
    el.addEventListener('pointermove', (e) => this.moveTo(e));
    el.addEventListener('pointerup', (e) => this.up(e));
    el.addEventListener('pointercancel', () => this.cancelDrag());
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('blur', () => this.cancelDrag());
    addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (this.pending) this.cancelPromotion();
      else if (this.pre.length) { this.cancelDrag(); this.cancelPremoves(); }
      else { this.cancelDrag(); this.deselect(); }
    });
    this.drawCoords();
  }

  // ---------- geometria ----------
  private xy(sq: Square): [number, number] {
    const f = FILES.indexOf(sq[0]), r = +sq[1] - 1;
    return this.orientation === 'w' ? [f, 7 - r] : [7 - f, r];
  }

  private at(x: number, y: number, rect: DOMRect): Square | undefined {
    const cx = Math.floor(((x - rect.left) / rect.width) * 8), cy = Math.floor(((y - rect.top) / rect.height) * 8);
    if (cx < 0 || cy < 0 || cx > 7 || cy > 7) return;
    return (this.orientation === 'w' ? FILES[cx] + (8 - cy) : FILES[7 - cx] + (cy + 1)) as Square;
  }

  private put(el: HTMLElement, sq: Square) {
    const [x, y] = this.xy(sq);
    el.style.transform = `translate(${x * 100}%,${y * 100}%)`;
  }

  // ---------- posição ----------
  /**
   * Leva o tabuleiro à nova posição movendo as peças existentes. `hint` diz qual peça
   * andou; o resto casa cada casa com a peça igual mais próxima.
   */
  set(next: Position, o: { animate: boolean; hint?: [Square, Square]; lastMove?: [Square, Square]; check?: Square }) {
    this.real = next;
    this.lastMove = o.lastMove;
    this.check = o.check;
    this.layout(o.animate, this.fromQueue ? undefined : o.hint);
    this.fromQueue = false;
  }

  private layout(animate: boolean, hint?: [Square, Square]) {
    const next = this.ahead(), held = this.early ? this.drag : undefined, sel = this.early ? this.selected : undefined, o = { animate, hint };
    if (sel) { if (this.marks.length) { this.marks = []; this.drawMarks(); } } else this.endInteraction();
    const old = new Map(this.pieces), now = new Map<Square, Piece>();
    const dropped = this.dropped;
    this.dropped = undefined;

    const place = (from: Square, to: Square) => {
      const p = old.get(from)!, code = next.get(to)!;
      old.delete(from);
      now.set(to, p);
      if (p.code !== code) { p.el.className = `piece ${code}`; p.code = code; }
      if (p === held?.piece && to === held.from) return; // está na mão de quem joga
      this.slide(p.el, to, from !== to && o.animate && from !== dropped);
    };

    if (o.hint && old.has(o.hint[0]) && next.has(o.hint[1])) place(...o.hint);
    for (const [sq, code] of next) if (!now.has(sq) && old.get(sq)?.code === code) place(sq, sq);
    for (const [sq, code] of next) {
      if (now.has(sq)) continue;
      let best: Square | undefined, dist = Infinity;
      for (const [s, p] of old) {
        if (p.code !== code) continue;
        const d = Math.abs(s.charCodeAt(0) - sq.charCodeAt(0)) + Math.abs(+s[1] - +sq[1]);
        if (d < dist) { dist = d; best = s; }
      }
      if (best) { place(best, sq); continue; }
      const el = div(`piece ${code}`);
      this.put(el, sq);
      if (o.animate) el.classList.add('born');
      this.army.append(el);
      now.set(sq, { el, code });
    }
    for (const { el } of old.values()) {
      // A capturada fica por baixo até a outra chegar; solta à mão, some na hora.
      if (!o.animate || dropped) { el.remove(); continue; }
      el.classList.add('dying');
      setTimeout(() => el.remove(), this.duration);
    }

    this.pieces = now;
    // A peça escolhida continua na mão, a não ser que tenha sido capturada.
    if (held && now.get(held.from) !== held.piece) this.release();
    if (sel) {
      if (now.get(sel)?.code[0] === (this.premover() ?? this.hooks.turn())) this.select(sel);
      else { this.selected = undefined; this.dests = []; this.early = false; }
    }
    this.paint();
  }

  // ---------- pré-lances ----------
  private premover(): Color | undefined { return this.pre[0]?.color ?? this.hooks.premover(); }

  /** Posição depois dos pré-lances da fila. */
  private ahead(): Position {
    if (!this.pre.length) return this.real;
    const pos = new Map(this.real);
    for (const { from, to } of this.pre) {
      const code = pos.get(from);
      if (!code) continue;
      pos.delete(from);
      pos.set(to, code[1] === 'p' && /[18]/.test(to[1]) ? (`${code[0]}q` as Code) : code);
      if (code[1] === 'k' && from[0] === 'e' && 'gc'.includes(to[0]) && from[1] === to[1]) {
        const [a, b] = to[0] === 'g' ? ['h', 'f'] : ['a', 'd'], rook = pos.get((a + from[1]) as Square);
        if (rook?.[1] === 'r') { pos.delete((a + from[1]) as Square); pos.set((b + from[1]) as Square, rook); }
      }
    }
    return pos;
  }

  /** Casas que a peça alcança pelo jeito de andar; o caminho pode abrir até lá. */
  private reach(from: Square): Dest[] {
    const code = this.pieces.get(from)!.code, f = FILES.indexOf(from[0]), r = +from[1], up = code[0] === 'w' ? 1 : -1, out: Dest[] = [];
    for (let i = 0; i < 64; i++) {
      const x = i % 8, y = (i >> 3) + 1, dx = Math.abs(x - f), dy = Math.abs(y - r), to = (FILES[x] + y) as Square;
      if (to === from) continue;
      const line = !dx || !dy, diag = dx === dy;
      const ok = code[1] === 'n' ? dx * dy === 2 : code[1] === 'b' ? diag : code[1] === 'r' ? line : code[1] === 'q' ? line || diag
        : code[1] === 'k' ? Math.max(dx, dy) === 1 || (from[0] === 'e' && r === (up > 0 ? 1 : 8) && !dy && dx === 2 && this.pieces.get(((x > f ? 'h' : 'a') + r) as Square)?.code === `${code[0]}r`)
          : (y - r === up && dx <= 1) || (!dx && y - r === 2 * up && r === (up > 0 ? 2 : 7));
      if (ok) out.push({ to, capture: this.pieces.has(to), promotion: false, castleRook: code[1] === 'k' && dx === 2 ? (((x > f ? 'h' : 'a') + r) as Square) : undefined });
    }
    return out;
  }

  private addPremove(from: Square, to: Square, byHand: boolean) {
    this.pre.push({ from, to, color: this.premover()! });
    if (byHand) this.dropped = from;
    this.selected = undefined; this.dests = []; this.early = false;
    this.layout(true, [from, to]);
  }

  /** Tira o próximo da fila para ser jogado. */
  takePremove(): Premove | undefined {
    const m = this.pre.shift();
    if (m) this.fromQueue = true; else this.settle();
    return m;
  }

  /** A vez chegou com uma peça já escolhida: agora só valem os lances legais dela. */
  private settle() { if (this.selected && this.early && !this.premover()) this.select(this.selected); }

  /** Cancela a fila inteira: as peças voltam para a posição de verdade. */
  cancelPremoves() {
    if (!this.pre.length && !this.fromQueue) { this.settle(); return; }
    this.pre = []; this.fromQueue = false;
    this.dropped = undefined;
    if (this.selected && !this.drag) { this.selected = undefined; this.dests = []; this.early = false; }
    this.layout(true);
  }

  private get duration() { return parseFloat(getComputedStyle(this.el).getPropertyValue('--move')) || 0; }

  private slide(el: HTMLElement, sq: Square, animate: boolean) {
    el.classList.remove('born', 'drag', 'lift');
    el.style.width = el.style.height = '';
    el.classList.toggle('anim', animate);
    this.put(el, sq);
  }

  /** Recusa o lance que acabou de ser feito: a peça volta deslizando. */
  reject(from: Square) {
    if (this.pre.length || this.fromQueue) { this.cancelPremoves(); return; }
    this.dropped = undefined;
    this.endInteraction();
    for (const p of this.pieces.values()) p.el.classList.remove('gone');
    const p = this.pieces.get(from);
    if (p) this.slide(p.el, from, true);
    this.paint();
  }

  /** Mostra setas e casas marcadas pelo app. */
  show(marks: Mark[]) { this.marks = marks; this.drawMarks(); this.paint(); }

  flip(to: Color) {
    this.endInteraction();
    this.orientation = to;
    for (const [sq, p] of this.pieces) this.slide(p.el, sq, false);
    this.drawCoords();
    this.paint();
    this.drawMarks();
  }

  // ---------- pintura ----------
  private paint() {
    const cell = (cls: string, sq: Square) => { const d = div(cls); this.put(d, sq); return d; };
    const out: HTMLElement[] = [];
    for (const sq of this.lastMove ?? []) if (sq !== this.selected) out.push(cell('sq last', sq));
    for (const m of this.pre) out.push(cell('sq pre', m.from), cell('sq pre', m.to));
    if (this.selected) out.push(cell('sq sel', this.selected));
    for (const m of this.marks) if (m.from === m.to) { const d = cell('sq mark', m.from); d.style.background = m.color; out.push(d); }
    if (this.check) out.push(cell('sq check', this.check));
    this.squares.replaceChildren(...out);
    this.hints.replaceChildren(...(this.showDests ? this.unique() : []).map((d) => cell(d.capture ? 'sq ring' : 'sq dot', d.to)));
  }

  /** As quatro promoções vão para a mesma casa: um só ponto. */
  private unique() { return [...new Map(this.dests.map((d) => [d.to, d])).values()]; }

  repaint() { this.paint(); }

  private drawCoords() {
    const w = this.orientation === 'w';
    this.coords.replaceChildren(...Array.from({ length: 8 }, (_, i) => {
      const r = div(`rank ${i % 2 ? 'on-dark' : 'on-light'}`), f = div(`file ${i % 2 ? 'on-light' : 'on-dark'}`);
      r.textContent = String(w ? 8 - i : i + 1); r.style.top = `${i * 12.5}%`;
      f.textContent = FILES[w ? i : 7 - i]; f.style.left = `${i * 12.5}%`;
      return [r, f];
    }).flat());
  }

  // ---------- seleção ----------
  private select(sq: Square) {
    this.selected = sq;
    this.early = !!this.premover();
    this.dests = this.early ? this.reach(sq) : this.hooks.dests(sq);
    this.paint();
  }

  private deselect() {
    if (!this.selected) return;
    this.selected = undefined;
    this.dests = [];
    this.early = false;
    this.paint();
  }

  // ---------- ponteiro ----------
  private down(e: PointerEvent) {
    if (this.picker.contains(e.target as Node)) { this.armed = true; return; }
    if (this.pending) { this.cancelPromotion(); return; }
    if (!e.isPrimary) return;
    const rect = this.el.getBoundingClientRect(), sq = this.at(e.clientX, e.clientY, rect);
    if (!sq) return;

    if (e.button === 2) {
      if (this.pre.length) { this.cancelDrag(); this.cancelPremoves(); return; }
      if (this.drag) { this.cancelDrag(); this.deselect(); return; }
      const color = e.ctrlKey ? '#e0483e' : e.shiftKey ? '#5aa02c' : e.altKey ? '#3f8fd8' : '#f2a01f';
      this.draw = { id: e.pointerId, from: sq, to: sq, color };
      this.capture(e.pointerId);
      return;
    }
    if (e.button !== 0 || this.drag) return;
    e.preventDefault();
    if (this.marks.length) { this.marks = []; this.drawMarks(); this.paint(); }

    const piece = this.pieces.get(sq);
    const mine = piece?.code[0] === (this.premover() ?? this.hooks.turn());
    if (this.selected && !mine) {
      this.attempt(this.selected, sq);
      return;
    }
    if (!piece || !mine) { if (this.pre.length) this.cancelPremoves(); return; }

    const wasSelected = this.selected === sq;
    if (!wasSelected) this.select(sq);
    this.drag = {
      id: e.pointerId, from: sq, piece, touch: e.pointerType === 'touch', wasSelected,
      x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, lifted: false, rect, frame: 0,
    };
    this.capture(e.pointerId);
    // Com o mouse a peça gruda no cursor já no clique; no toque, só ao arrastar.
    if (!this.drag.touch) this.lift();
  }

  private capture(id: number) { try { this.el.setPointerCapture(id); } catch { /* ponteiro já solto */ } }

  private lift() {
    const d = this.drag!, el = d.piece.el;
    d.lifted = true;
    el.classList.remove('anim', 'born');
    el.classList.add('drag');
    this.el.classList.add('grabbing');
    if (d.touch) { el.classList.add('lift'); el.style.width = el.style.height = `${12.5 * LIFT}%`; }
    this.follow();
  }

  private follow = () => {
    const d = this.drag;
    if (!d) return;
    d.frame = 0;
    const size = (d.rect.width / 8) * (d.touch ? LIFT : 1);
    const x = Math.max(0, Math.min(d.rect.width, d.x - d.rect.left)), y = Math.max(0, Math.min(d.rect.height, d.y - d.rect.top));
    d.piece.el.style.transform = `translate(${x - size / 2}px,${y - size * (d.touch ? 0.85 : 0.5)}px)`;
    const sq = this.at(d.x, d.y, d.rect);
    this.hover.hidden = !sq;
    this.hover.classList.toggle('big', d.touch);
    if (sq) this.put(this.hover, sq);
  };

  private moveTo(e: PointerEvent) {
    if (this.draw?.id === e.pointerId) {
      const to = this.at(e.clientX, e.clientY, this.el.getBoundingClientRect());
      if (to !== this.draw.to) { this.draw.to = to; this.drawMarks(); }
      return;
    }
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    d.x = e.clientX; d.y = e.clientY;
    if (!d.lifted) {
      if (Math.hypot(d.x - d.x0, d.y - d.y0) > 5) this.lift();
      return;
    }
    d.frame ||= requestAnimationFrame(this.follow);
  }

  private up(e: PointerEvent) {
    if (this.draw?.id === e.pointerId) {
      const { from, to, color } = this.draw;
      this.draw = undefined;
      if (to) {
        const i = this.marks.findIndex((m) => m.from === from && m.to === to);
        const same = i >= 0 && this.marks[i].color === color;
        if (i >= 0) this.marks.splice(i, 1);
        if (!same) this.marks.push({ from, to, color });
      }
      this.drawMarks();
      this.paint();
      return;
    }
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    const to = this.at(e.clientX, e.clientY, d.rect);
    this.release();
    if (!to || to === d.from) {
      this.slide(d.piece.el, d.from, !to);
      // Segundo clique na mesma peça desfaz a seleção.
      if (to && d.wasSelected) this.deselect();
      return;
    }
    // Soltar o rei em cima da própria torre também roca.
    const castle = this.dests.find((x) => x.castleRook === to);
    if (!this.attempt(d.from, castle?.to ?? to, !castle)) this.slide(d.piece.el, d.from, true);
  }

  private release() {
    const d = this.drag!;
    if (d.frame) cancelAnimationFrame(d.frame);
    this.drag = undefined;
    this.hover.hidden = true;
    this.el.classList.remove('grabbing');
  }

  private cancelDrag() {
    this.draw = undefined;
    const d = this.drag;
    if (!d) return;
    this.release();
    this.slide(d.piece.el, d.from, true);
  }

  /** Chamado quando a posição muda por fora (botões, teclado) no meio de um gesto. */
  private endInteraction() {
    if (this.drag) { const d = this.drag; this.release(); this.slide(d.piece.el, d.from, false); }
    if (this.pending) { this.pending.hidden?.classList.remove('gone'); this.pending = undefined; this.picker.hidden = true; }
    this.selected = undefined;
    this.dests = [];
    this.early = false;
    if (this.marks.length) { this.marks = []; this.drawMarks(); }
  }

  private attempt(from: Square, to: Square, byHand = false): boolean {
    const dest = this.dests.find((d) => d.to === to);
    if (this.premover()) {
      if (dest) { this.addPremove(from, to, byHand); return true; }
      // Tentou um lance impossível: a fila toda é cancelada.
      const had = this.pre.length > 0;
      this.deselect();
      if (had) { this.hooks.illegal(); this.cancelPremoves(); }
      return had;
    }
    if (!dest) {
      if (this.check) { this.flashCheck(); this.hooks.illegal(); }
      if (!byHand) this.deselect();
      return false;
    }
    if (dest.promotion) { this.askPromotion(from, to, byHand); return true; }
    if (byHand) this.dropped = from;
    this.hooks.move(from, to);
    return true;
  }

  private flashCheck() {
    const el = this.squares.querySelector('.check');
    el?.animate({ opacity: [1, 0, 1, 0, 1] }, { duration: 600 });
  }

  // ---------- promoção ----------
  private askPromotion(from: Square, to: Square, byHand: boolean) {
    const pawn = this.pieces.get(from)!, victim = this.pieces.get(to)?.el;
    this.slide(pawn.el, to, !byHand);
    victim?.classList.add('gone');
    this.pending = { from, to, hidden: victim };
    this.armed = false;
    this.hints.replaceChildren();
    const [x, y] = this.xy(to), top = y === 0;
    this.picker.style.left = `${x * 12.5}%`;
    this.picker.classList.toggle('from-bottom', !top);
    const names = { q: 'Dama', n: 'Cavalo', r: 'Torre', b: 'Bispo' };
    this.picker.replaceChildren(
      ...(['q', 'n', 'r', 'b'] as const).map((k) => {
        const b = document.createElement('button');
        b.className = `choice ${pawn.code[0]}${k}`;
        b.setAttribute('aria-label', names[k]);
        b.onclick = (e) => {
          if (!this.armed && e.detail) return;
          this.pending = undefined;
          this.picker.hidden = true;
          this.dropped = from;
          this.hooks.move(from, to, k);
        };
        return b;
      }),
    );
    const x2 = document.createElement('button');
    x2.className = 'cancel';
    x2.textContent = '✕';
    x2.setAttribute('aria-label', 'Cancelar promoção');
    x2.onclick = (e) => { if (this.armed || !e.detail) this.cancelPromotion(); };
    this.picker.append(x2);
    this.picker.hidden = false;
    this.picker.querySelector('button')!.focus({ preventScroll: true });
  }

  private cancelPromotion() {
    const p = this.pending!;
    this.pending = undefined;
    this.picker.hidden = true;
    p.hidden?.classList.remove('gone');
    this.slide(this.pieces.get(p.from)!.el, p.from, true);
    this.deselect();
  }

  // ---------- setas ----------
  private drawMarks() {
    const all = [...this.marks];
    if (this.draw?.to && this.draw.to !== this.draw.from) all.push(this.draw as Mark);
    this.svg.replaceChildren(...all.filter((m) => m.from !== m.to).map((m) => {
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', this.arrow(m.from, m.to));
      p.setAttribute('fill', m.color);
      return p;
    }));
  }

  private arrow(from: Square, to: Square): string {
    const [ax, ay] = this.xy(from).map((v) => v + 0.5), [bx, by] = this.xy(to).map((v) => v + 0.5);
    const dx = bx - ax, dy = by - ay, W = 0.11, HW = 0.26, HL = 0.36, GAP = 0.36;
    const knight = Math.abs(dx * dy) === 2;
    // Salto de cavalo: seta em L, primeiro pelo lado comprido.
    const long = Math.abs(dx) > Math.abs(dy);
    const cx = knight ? (long ? bx : ax) : ax, cy = knight ? (long ? ay : by) : ay;
    const len = Math.hypot(bx - cx, by - cy), ux = (bx - cx) / len, uy = (by - cy) / len;
    const P = (x: number, y: number, a: number, s: number) => `${(x + ux * a - uy * s).toFixed(3)} ${(y + uy * a + ux * s).toFixed(3)}`;
    const head = `L${P(bx, by, -HL, W)} L${P(bx, by, -HL, HW)} L${P(bx, by, 0, 0)} L${P(bx, by, -HL, -HW)} L${P(bx, by, -HL, -W)}`;
    if (!knight) return `M${P(ax, ay, GAP, -W)} L${P(ax, ay, GAP, W)} ${head}Z`;
    const vx = Math.sign(cx - ax), vy = Math.sign(cy - ay);
    const side = Math.sign(-uy * vx + ux * vy); // lado de fora da curva
    const base = (s: number) => `${(ax + vx * GAP + ux * s).toFixed(3)} ${(ay + vy * GAP + uy * s).toFixed(3)}`;
    const out = P(cx, cy, -W, W * side), inn = P(cx, cy, W, -W * side);
    const tip = side > 0 ? head : `L${P(bx, by, -HL, -W)} L${P(bx, by, -HL, -HW)} L${P(bx, by, 0, 0)} L${P(bx, by, -HL, HW)} L${P(bx, by, -HL, W)}`;
    return `M${base(-W)} L${out} ${tip} L${inn} L${base(W)}Z`;
  }
}
