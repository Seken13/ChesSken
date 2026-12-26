import '@fontsource-variable/figtree/wght.css';
import './style.css';
import { DEFAULT_POSITION, type Move, type Square } from 'chess.js';
import { Board, type Dest } from './board';
import { Game, parseFen, type Saved } from './game';
import { applyPieceSet, pieceUrl, PIECE_SETS, type Code, type Color } from './pieces';
import * as audio from './sound';
import { nameOf } from './book';
import { preload } from './engine';
import { createEvalBar } from './evalbar';
import { createGames } from './games';
import { createPlay } from './play';
import { createTactics } from './tactics';
import { puzzles } from './puzzles';
import { createOpenings, type Host } from './openings';
import { createStudio } from './studio';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;

// ---------- preferências ----------
const THEMES = [
  { id: 'verde', name: 'Verde', light: '#ebecd0', dark: '#739552' },
  { id: 'madeira', name: 'Madeira', light: '#edd6b0', dark: '#b88762' },
  { id: 'azul', name: 'Azul', light: '#e6ecf1', dark: '#6d93b8' },
  { id: 'grafite', name: 'Grafite', light: '#c9c7c3', dark: '#7a7772' },
  { id: 'coral', name: 'Coral', light: '#f6e6dc', dark: '#cf7a5f' },
];
const prefs = { theme: 'madeira', set: 'cburnett', sound: true, soundStyle: 'meu', checkBeep: true, checkRed: true, coords: true, dests: true, animate: true, autoflip: false, wide: false, evalbar: true, premove: true, notation: 'simbolos' };
const SWITCHES: [keyof typeof prefs, string][] = [
  ['sound', 'Sons'], ['checkBeep', 'Bip no xeque'], ['checkRed', 'Rei em vermelho no xeque'], ['dests', 'Mostrar lances possíveis'], ['coords', 'Coordenadas'],
  ['animate', 'Animar as peças'], ['autoflip', 'Virar o tabuleiro a cada lance'],
  ['premove', 'Pré-lances'],
  ['evalbar', 'Barra de avaliação (aberturas, táticas e revisão)'],
];

const store = {
  get<T>(k: string): T | null { try { return JSON.parse(localStorage.getItem(`chessken.${k}`)!); } catch { return null; } },
  set(k: string, v: unknown) { try { localStorage.setItem(`chessken.${k}`, JSON.stringify(v)); } catch { /* sem armazenamento */ } },
};
Object.assign(prefs, store.get('prefs') ?? {});
// Quem já usava o app passa uma vez para os padrões novos; depois vale o que escolher.
if (!store.get('meu')) { prefs.soundStyle = 'meu'; store.set('meu', true); }
if (!store.get('madeira')) { Object.assign(prefs, { theme: 'madeira', set: 'cburnett' }); store.set('madeira', true); }

// ---------- ícones ----------
const ICONS: Record<string, string> = {
  first: 'M6 5v14M19 5l-9 7 9 7z', prev: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', last: 'M18 5v14M5 5l9 7-9 7z',
  new: 'M12 5v14M5 12h14', undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3', flip: 'M7 4v15M3.500 15.500L7 19l3.500-3.500M17 20V5M13.500 8.500L17 5l3.500 3.500',
  layout: 'M4 5h16v14H4zM9.500 5v14', focus: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', unfocus: 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5',
  close: 'M6 6l12 12M18 6L6 18',
  settings: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 4.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5zM8 14.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5z',
};
for (const b of document.querySelectorAll<HTMLElement>('[data-do]')) {
  const d = ICONS[b.dataset.do!];
  if (d && !b.matches('.primary,.secondary')) b.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`);
}

// ---------- partida ----------
let studio: ReturnType<typeof createStudio> | undefined;
let openings: ReturnType<typeof createOpenings> | undefined;
let games: ReturnType<typeof createGames> | undefined;
let tactics: ReturnType<typeof createTactics> | undefined;
let play: ReturnType<typeof createPlay> | undefined;
/** Seção que está usando o tabuleiro agora (jogar, aberturas, táticas ou partidas). */
const section = () => [play, openings, tactics, games].find((x) => x?.active);
/** Fora da partida normal: nada é salvo por cima dela nem aparecem os avisos dela. */
const away = () => !!(studio?.active || section());
const game = new Game();
const saved = store.get<Saved & { flipped?: boolean }>('game');
if (saved) try { game.load(saved); } catch { game.reset(); }

const board = new Board($('#board'), {
  turn: () => game.turn,
  dests: (sq) => game.dests(sq).map(toDest),
  move: (from, to, promotion) => { const s = section(); if (s) s.userMove(from, to, promotion); else playMove(from, to, promotion); },
  illegal: () => audio.play('illegal'),
  premover: () => (prefs.premove ? (section() as { waiting?: Color } | undefined)?.waiting : undefined),
});
if (saved?.flipped) board.flip('b');
const evalbar = createEvalBar($('#board'));
/** A barra vale nas aberturas, com o tabuleiro em uso. */
const syncBar = () => {
  const inUse = prefs.evalbar && !document.documentElement.classList.contains('op-list');
  // Nas táticas o lugar fica reservado e a barra só aparece com o problema resolvido.
  evalbar.show(inUse && (openings?.active || tactics?.active && tactics.solved || play?.active && play.showBar) ? game.fen : undefined, board.orientation === 'b', inUse && !!(tactics?.active || play?.active && play.showBar));
};

function toDest(m: Move): Dest {
  const castleRook = m.isKingsideCastle() ? `h${m.from[1]}` : m.isQueensideCastle() ? `a${m.from[1]}` : undefined;
  return { to: m.to, capture: m.isCapture() || m.isEnPassant(), promotion: m.isPromotion(), castleRook: castleRook as Square | undefined };
}

function playMove(from: Square, to: Square, promotion?: Code[1]) {
  const before = game.save(), branched = !game.atEnd;
  const m = game.play(from, to, promotion as never);
  if (!m) { render(false); return; }
  render(true, [from, to]);
  audio.play(game.result ? 'end' : soundOf(m), m.piece);
  $('#live').textContent = `${m.color === 'w' ? 'Brancas' : 'Pretas'}: ${m.san}`;
  if (branched && !away()) toast('Os lances seguintes foram substituídos', before);
  if (away()) return;
  if (game.result) setTimeout(showResult, 450);
  else if (prefs.autoflip) setTimeout(() => { if (board.orientation !== game.turn) { board.flip(game.turn); render(false); } }, 350);
}

function soundOf(m: Move): audio.Sound {
  if (/[+#]/.test(m.san)) return 'check';
  if (m.promotion) return 'promote';
  if (m.isCapture() || m.isEnPassant()) return 'capture';
  return m.isKingsideCastle() || m.isQueensideCastle() ? 'castle' : 'move';
}

function go(ply: number) {
  const s = section();
  if (s && !s.canStep) return;
  const from = game.ply;
  board.cancelPremoves();
  game.go(ply);
  if (game.ply === from) { if (ply > from) (s as { ahead?(): void } | undefined)?.ahead?.(); return; }
  const forward = game.ply === from + 1, back = game.ply === from - 1;
  const m = game.moves[forward ? from : from - 1];
  render(true, forward ? [m.from, m.to] : back ? [m.to, m.from] : undefined);
  audio.play(forward ? soundOf(m) : 'move', (forward || back ? m : game.last)?.piece);
  section()?.refresh();
}

/** Guarda a partida para o "Desfazer" do aviso antes de uma ação destrutiva. */
function newGame() {
  const before = game.save();
  game.reset();
  render(true);
  audio.play('setup');
  if (before.sans.length && !away()) toast('Novo jogo', before);
}

// ---------- desenho ----------
const VALUE: Record<string, number> = { q: 9, r: 5, b: 3, n: 3, p: 1 };
const START: Record<string, number> = { q: 1, r: 2, b: 2, n: 2, p: 8 };

function render(animate: boolean, hint?: [Square, Square]) {
  const pos = parseFen(game.fen), last = game.last;
  board.set(pos, { animate, hint, lastMove: last && [last.from, last.to], check: game.check });

  syncBar();

  const count: Record<string, number> = {};
  for (const c of pos.values()) count[c] = (count[c] ?? 0) + 1;
  const score = (c: Color) => Object.keys(VALUE).reduce((s, k) => s + (count[c + k] ?? 0) * VALUE[k], 0);
  const lead = score('w') - score('b');
  const strip = (el: HTMLElement, me: Color) => {
    const them = me === 'w' ? 'b' : 'w', plus = me === 'w' ? lead : -lead;
    const taken = ['p', 'n', 'b', 'r', 'q'].map((k) => {
      const n = Math.max(0, START[k] - (count[them + k] ?? 0));
      return n ? `<span>${`<i class="${them}${k}"></i>`.repeat(n)}</span>` : '';
    }).join('');
    el.classList.toggle('turn', game.turn === me && !game.result);
    el.innerHTML = `<i class="avatar ${me}k ${me}"></i><div><b>${me === 'w' ? 'Brancas' : 'Pretas'}</b>`
      + `<div class="taken">${taken}${plus > 0 ? `<em>+${plus}</em>` : ''}</div></div><small>${el.classList.contains('turn') ? 'Joga' : ''}</small>`;
  };
  strip($('#bottom'), board.orientation);
  strip($('#top'), board.orientation === 'w' ? 'b' : 'w');
  renderMoves();
  $('#opening').textContent = game.ply && game.start === DEFAULT_POSITION ? nameOf(game.moves.slice(0, game.ply).map((x) => x.after)) : '';

  const off = (k: string, v: boolean) => document.querySelectorAll<HTMLButtonElement>(`#app [data-do=${k}]`).forEach((b) => { b.disabled = v; });
  off('first', !game.ply); off('prev', !game.ply); off('undo', !game.ply);
  off('next', game.atEnd); off('last', game.atEnd);
  if (!away()) store.set('game', { ...game.save(), flipped: board.orientation === 'b' });
}

const PT: Record<string, string> = { K: 'Rei', Q: 'Dama', R: 'Torre', B: 'Bispo', N: 'Cavalo' };
const NOTATIONS = [{ id: 'simbolos', name: 'Símbolos' }, { id: 'texto', name: 'Letras C D T' }, { id: 'ingles', name: 'Letras N Q R' }];
const LETTER: Record<string, string> = { K: 'R', Q: 'D', R: 'T', B: 'B', N: 'C' };
function notate(m: { san: string; color: Color }) {
  if (prefs.notation === 'ingles') return m.san;
  return m.san.replace(/[KQRBN]/g, (k) => (prefs.notation === 'texto' ? LETTER[k] : `<i class="fig ${m.color}${k.toLowerCase()}" title="${PT[k]}"></i>`));
}

let drawn: Move[] = [];
function renderMoves() {
  const ol = $('#moves'), ms = game.moves, k = game.start.split(' ')[1] === 'b' ? 1 : 0;
  // Só redesenha a lista quando os lances mudam; navegar apenas troca o destaque.
  if (drawn.length !== ms.length || drawn.some((m, i) => m !== ms[i])) {
    drawn = [...ms];
    ol.innerHTML = ms.map((m, i) => ((i + k) % 2 && i ? '' : `${i ? '</li>' : ''}<li><span>${Math.floor((i + k) / 2) + 1}.</span>${i || !k ? '' : '<em>…</em>'}`)
      + `<button data-ply="${i + 1}" aria-label="${m.san}">${notate(m)}</button>`).join('') + (ms.length ? '</li>' : '');
  }
  $('#empty').hidden = ms.length > 0;
  ol.querySelector('.on')?.classList.remove('on');
  const on = ol.querySelector<HTMLElement>(`[data-ply="${game.ply}"]`);
  on?.classList.add('on');
  if (!on) ol.scrollTo(0, 0);
  else {
    const o = ol.getBoundingClientRect(), b = on.getBoundingClientRect();
    ol.scrollBy(b.left - o.left - (o.width - b.width) / 2, b.top - o.top - (o.height - b.height) / 2);
  }
}

function showResult() {
  const r = game.result;
  if (!r || document.querySelector('dialog[open]')) return;
  $('#r-title').textContent = r.winner ? `${r.winner === 'w' ? 'Brancas' : 'Pretas'} vencem` : 'Empate';
  $('#r-why').textContent = r.reason;
  $('#r-king').className = `${r.winner ?? 'w'}k`;
  $<HTMLDialogElement>('#result').showModal();
}

// ---------- aviso ----------
let toastTimer = 0;
function toast(text: string, restore?: Saved) {
  const t = $('#toast'), b = $<HTMLButtonElement>('#toast button');
  t.querySelector('span')!.textContent = text;
  b.hidden = !restore;
  b.onclick = () => { game.load(restore!); render(true); t.hidden = true; };
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { t.hidden = true; }, 6000);
}

// ---------- ajustes ----------
let shownNotation = '';
function applyPrefs() {
  const t = THEMES.find((x) => x.id === prefs.theme) ?? THEMES[1], root = document.documentElement;
  if (!PIECE_SETS.some((s) => s.id === prefs.set)) prefs.set = 'cburnett';
  root.style.setProperty('--light', t.light);
  root.style.setProperty('--dark', t.dark);
  root.classList.toggle('wide', prefs.wide);
  $('[data-do=layout]').setAttribute('aria-pressed', String(prefs.wide));
  root.classList.toggle('still', !prefs.animate);
  root.classList.toggle('no-coords', !prefs.coords);
  applyPieceSet(prefs.set);
  root.classList.toggle('no-check', !prefs.checkRed);
  if (!audio.STYLES.some((s) => s.id === prefs.soundStyle)) prefs.soundStyle = 'meu';
  Object.assign(audio.sound, { on: prefs.sound, style: prefs.soundStyle, beep: prefs.checkBeep });
  board.showDests = prefs.dests;
  board.repaint();
  syncBar();
  if (shownNotation !== prefs.notation) { shownNotation = prefs.notation; drawn = []; renderMoves(); section()?.refresh(); }
  store.set('prefs', prefs);
}

$('#themes').innerHTML = THEMES.map((t) => `<label><input type="radio" name="theme" value="${t.id}"><i style="background:conic-gradient(${t.dark} 25%,${t.light} 0 50%,${t.dark} 0 75%,${t.light} 0)"></i>${t.name}</label>`).join('');
$('#sets').innerHTML = PIECE_SETS.map((s) => `<label><input type="radio" name="set" value="${s.id}"><i></i>${s.name}</label>`).join('');
PIECE_SETS.forEach((s, i) => {
  const el = $('#sets').children[i].querySelector('i')!;
  el.style.backgroundImage = `${pieceUrl(s.id, 'wn')},${pieceUrl(s.id, 'bq')}`;
});
const chip = (name: string) => (s: { id: string; name: string }) => `<label><input type="radio" name="${name}" value="${s.id}"><b>${s.name}</b></label>`;
$('#notations').innerHTML = NOTATIONS.map(chip('notation')).join('');
$('#sounds').innerHTML = audio.STYLES.map(chip('soundStyle')).join('');
const SAMPLES: [audio.Sound, string][] = [['move', 'Peão'], ['move', 'Peça'], ['capture', 'Captura'], ['check', 'Xeque'],
  ['castle', 'Roque'], ['promote', 'Promoção'], ['end', 'Mate'], ['setup', 'Novo jogo']];
$('#samples').innerHTML = SAMPLES.map(([s, name]) => `<button data-sample="${s}" data-piece="${name === 'Peça' ? 'q' : 'p'}">${name}</button>`).join('');
$('#samples').onclick = (e) => { const d = (e.target as HTMLElement).dataset; if (d.sample) audio.play(d.sample as audio.Sound, d.piece); };
$('#switches').innerHTML = SWITCHES.map(([k, name]) => `<label>${name}<input type="checkbox" role="switch" name="${k}"></label>`).join('');
for (const input of document.querySelectorAll<HTMLInputElement>('#settings input')) {
  const key = input.name as keyof typeof prefs;
  if (input.type === 'radio') input.checked = prefs[key] === input.value;
  else input.checked = prefs[key] as boolean;
  input.onchange = () => {
    (prefs as Record<string, unknown>)[key] = input.type === 'radio' ? input.value : input.checked;
    if (key === 'soundStyle' && studio?.active) studio.close();
    applyPrefs();
    if (key === 'sound') audio.play('move');
    if (key === 'checkBeep') audio.play('check');
    if (key === 'soundStyle') { audio.play('move'); setTimeout(() => audio.play('capture'), 450); }
  };
}

// ---------- modo foco ----------
const root = document.documentElement, focused = () => root.classList.contains('focus');
function enterFocus() {
  if (focused() || !matchMedia('(min-width: 880px)').matches) return;
  root.classList.add('focus');
  const manual = () => { if (focused()) toast('Aperte F11 para esconder as barras do navegador'); };
  // Tela cheia de verdade, como o F11. Alguns navegadores podem recusar.
  try { root.requestFullscreen({ navigationUI: 'hide' }).catch(manual); } catch { manual(); }
}
function leaveFocus() {
  root.classList.remove('focus');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
// Esc em tela cheia é do navegador: ao sair dela, sai do modo foco também.
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) leaveFocus(); });

// ---------- comandos ----------
const actions: Record<string, () => void> = {
  first: () => go(0),
  prev: () => go(game.ply - 1),
  next: () => go(game.ply + 1),
  last: () => go(game.moves.length),
  flip: () => { board.flip(board.orientation === 'w' ? 'b' : 'w'); render(false); },
  undo: () => {
    if (section()) return;
    const before = game.save(), m = game.last, cut = !game.atEnd;
    if (!m) return;
    game.takeBack();
    render(true, [m.to, m.from]);
    audio.play('move', m.piece);
    if (cut && !away()) toast('Os lances seguintes foram removidos', before);
  },
  new: () => { if (section()) return; closeDialogs(); newGame(); },
  settings: () => $<HTMLDialogElement>('#settings').showModal(),
  studio: () => {
    closeDialogs();
    showTab('board');
    $('#toast').hidden = true;
    $<HTMLInputElement>('[name=soundStyle][value=meu]').checked = true;
    Object.assign(prefs, { soundStyle: 'meu', sound: true });
    $<HTMLInputElement>('[name=sound]').checked = true;
    applyPrefs();
    studio!.open();
  },
  layout: () => { prefs.wide = !prefs.wide; applyPrefs(); },
  focus: () => (focused() ? leaveFocus() : enterFocus()),
  unfocus: leaveFocus,
  close: closeDialogs,
  pgn: () => {
    closeDialogs();
    const fail = () => toast('Não foi possível copiar');
    try { navigator.clipboard.writeText(game.pgn()).then(() => toast('PGN copiado'), fail); } catch { fail(); }
  },
};
function closeDialogs() { document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach((d) => d.close()); }

document.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  if (t instanceof HTMLDialogElement) { t.close(); return; } // clique fora do cartão
  const b = t.closest<HTMLElement>('[data-do],[data-ply]');
  if (!b) return;
  if (b.dataset.ply) go(+b.dataset.ply);
  else if (e.detail === 0 || !held) actions[b.dataset.do!]();
  held = false;
});

// Segurar ‹ ou › percorre a partida.
let held = false, holdTimer = 0;
for (const k of ['prev', 'next']) {
  const b = $(`#steps [data-do=${k}]`);
  b.addEventListener('pointerdown', () => {
    held = false;
    const tick = () => { held = true; actions[k](); holdTimer = window.setTimeout(tick, 130); };
    clearTimeout(holdTimer);
    holdTimer = window.setTimeout(tick, 400);
  });
}
for (const ev of ['pointerup', 'pointercancel', 'blur']) addEventListener(ev, () => clearTimeout(holdTimer));

addEventListener('pointerdown', audio.unlock, true);
addEventListener('pointerup', audio.unlock, true); // o iOS só libera ao soltar o toque
addEventListener('keydown', (e) => {
  audio.unlock();
  if ((e.target as HTMLElement).matches('textarea, select, input:not([type=radio], [type=checkbox])')) return;
  if (document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey) return;
  // E liga os erros comuns do adversário; D pede a dica, M joga mais lances, B mostra a barra. Valem quando o botão está na tela.
  // Nas táticas, M continua depois do problema e C abre o comentário.
  const op = { e: 'trap', d: 'hint', m: tactics?.active ? 'cont' : 'more', b: 'bar', c: 'note' }[e.key.toLowerCase()];
  if (op) { e.preventDefault(); if (!e.repeat) document.querySelector<HTMLElement>(`#panel [data-op=${op}]`)?.click(); return; }
  const k = { ArrowLeft: 'prev', ArrowRight: 'next', ArrowUp: 'first', ArrowDown: 'last', f: 'flip', a: 'layout', t: 'focus' }[e.key.length > 1 ? e.key : e.key.toLowerCase()];
  if (e.key === 'Escape' && focused()) leaveFocus();
  if (!k) return;
  e.preventDefault();
  actions[k]();
});

audio.mine.choices = store.get<audio.Choices>('sons') ?? {};
studio = createStudio($('#studio'), {
  save: (c) => store.set('sons', c),
  snapshot: () => game.save(),
  load: (s) => { game.load(s); render(true); },
});

const host: Host = {
  moves: () => game.moves.map((x) => x.san),
  fens: () => game.moves.slice(0, game.ply).map((x) => x.after),
  ply: () => game.ply,
  turn: () => game.turn,
  show: (moves, ply = moves.length, start = DEFAULT_POSITION) => { board.cancelPremoves(); game.load({ start, sans: moves, ply }); render(true); },
  premove() {
    const m = board.takePremove();
    if (!m) return;
    const d = game.dests(m.from).find((x) => x.to === m.to);
    // Não vale nesta posição: cancela este e todos os seguintes.
    if (!d || !prefs.premove) { board.cancelPremoves(); audio.play('illegal'); return; }
    section()?.userMove(m.from, m.to, d.promotion ? 'q' : undefined);
  },
  unqueue: () => board.cancelPremoves(),
  step: (by) => go(game.ply + by),
  bar: {
    get on() { return prefs.evalbar; },
    toggle: () => { prefs.evalbar = !prefs.evalbar; document.querySelector<HTMLInputElement>('#settings [name=evalbar]')!.checked = prefs.evalbar; applyPrefs(); },
    sync: syncBar, rate: evalbar.rate, think: evalbar.think,
  },
  resolve: (san) => game.view.moves({ verbose: true }).find((x) => x.san === san),
  play(san) { const x = this.resolve(san); if (x) playMove(x.from, x.to, x.promotion); return x; },
  commit: (from, to, promotion) => playMove(from, to, promotion),
  reject: (from) => board.reject(from),
  undo: () => { const x = game.last; if (!x) return; game.takeBack(); render(true, [x.to, x.from]); audio.play('move', x.piece); },
  orient: (c) => { if (board.orientation !== c) { board.flip(c); render(false); } },
  mark: (marks) => board.show(marks),
  wrong: () => audio.play('illegal'),
  text: (san, color) => notate({ san, color }),
  prose: (t) => (prefs.notation === 'ingles' ? t : t.replace(/\b[KQRN](?=[a-h]?[1-8]?x?[a-h][1-8])/g, (k) => LETTER[k])),
  snapshot: () => ({ ...game.save(), flipped: board.orientation === 'b' }),
  restore: ({ flipped, ...s }) => { board.cancelPremoves(); game.load(s); board.flip(flipped ? 'b' : 'w'); render(false); },
  store,
};
openings = createOpenings($('#openings'), host);
games = createGames($('#games'), host, (text) => { if (!games?.active) toast(text); });
play = createPlay($('#play'), host);
tactics = createTactics($('#tactics'), host, { openings: () => openings!.today(), tab: (id) => showTab(id) });
/** Troca de seção; o endereço (#aberturas) permite voltar direto nela. */
const TABS: Record<string, string> = { board: '#tabuleiro', play: '#jogar', openings: '#aberturas', tactics: '#taticas', games: '#partidas' };
function showTab(id: string) {
  const all: Record<string, { open(): void; close(): void }> = { play: play!, openings: openings!, tactics: tactics!, games: games! };
  for (const k in all) if (k !== id) all[k].close();
  if (id === 'board') syncBar();
  if (all[id]) { studio?.close(); $('#toast').hidden = true; all[id].open(); }
  for (const b of document.querySelectorAll<HTMLElement>('#tabs button')) b.setAttribute('aria-pressed', String(b.dataset.tab === id));
  try { history.replaceState(null, '', TABS[id]); } catch { /* endereço fixo */ }
}
$('#tabs').addEventListener('click', (e) => { const id = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]')?.dataset.tab; if (id) showTab(id); });

applyPrefs();
render(false);
for (const id of ['play', 'openings', 'tactics', 'games']) if (location.hash === TABS[id]) showTab(id);

if (import.meta.env.PROD && import.meta.env.MODE !== 'single' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(() => setTimeout(() => { preload(); void puzzles(); }, 3000), () => {});
}
