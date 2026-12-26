import { Chess, type Move, type Square } from 'chess.js';
import type { Mark } from './board';
import { COURSES, nameOf } from './book';
import rows from './data/openings.json';
import { choose, MAX, MIN, sizeOf } from './bot';
import { Engine, type Eval } from './engine';
import { KINDS } from './insights';
import type { Host } from './openings';
import type { Code, Color, Kind as Piece } from './pieces';
import { analyse, classify, swing, winPct, type Played, type Slip } from './review';

type Mode = 'revisao' | 'desafio';
interface Live { mode: Mode; level: number; color: Color; sans: string[]; base: number; inc: number; /** Milissegundos restantes: [brancas, pretas]. */ time: [number, number]; date: number; takes: number }
interface Past { date: number; mode: Mode; level: number; color: Color; score: number; why: string; sans: string[]; slips?: Slip[]; win?: number[] }
interface Data { mode: Mode; level: number; side: Color | 'x'; clock: string; live?: Live; log: Past[]; /** Avisos do treinador desligados. */ quiet?: boolean }
interface Tip { title: string; text: string; color: string; squares?: Square[]; arrow?: [Square, Square] }

const RED = '#d9483b', AMBER = '#f2a01f', GREEN = '#5aa02c', BLUE = '#3f7fc4';
const CLOCKS: [string, string, number, number][] = [['0', 'Sem', 0, 0], ['3', '3+2', 180, 2], ['5', '5', 300, 0], ['10', '10', 600, 0], ['15', '15+10', 900, 10], ['30', '30', 1800, 0]];
const NAME: Record<string, string> = { p: 'peão', n: 'cavalo', b: 'bispo', r: 'torre', q: 'dama', k: 'rei' }, VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 99 };
const the = (t: string) => (t === 'r' || t === 'q' ? 'a ' : 'o ') + NAME[t], your = (t: string) => (t === 'r' || t === 'q' ? 'sua ' : 'seu ') + NAME[t];
const other = (c: Color): Color => (c === 'w' ? 'b' : 'w'), cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const levelName = (n: number) => (n >= MAX ? 'Máximo' : String(n));
const clockText = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return ms < 10000 ? `0:0${(Math.max(0, ms) / 1000).toFixed(1).replace('.', ',')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const uci = (m: string) => ({ from: m.slice(0, 2) as Square, to: m.slice(2, 4) as Square, promotion: m[4] as Piece | undefined });

/** Aberturas com nome: nos primeiros lances o computador joga algo conhecido, com mais peso para o que tem mais teoria. */
let lines: string[][] | undefined;
function fromBook(sans: string[], rnd = Math.random): string | undefined {
  lines ??= (rows as string[]).map((r) => r.split('|')[3].split(' '));
  const n = new Map<string, number>(), k = sans.length;
  for (const l of lines) if (l.length > k && sans.every((s, i) => l[i] === s)) n.set(l[k], (n.get(l[k]) ?? 0) + 1);
  const list = [...n].filter(([, c]) => c >= 3);
  let r = rnd() * list.reduce((s, [, c]) => s + c, 0);
  return list.find(([, c]) => (r -= c) <= 0)?.[0];
}

/** O que olhar na posição, só pelo que está no tabuleiro. Ameaças e momentos críticos vêm do motor. */
function plans(fen: string, me: Color, ply: number, last?: Move): Tip[] {
  const c = new Chess(fen), foe = other(me), home = me === 'w' ? '1' : '8', out: Tip[] = [], all = c.board().flat().filter((p) => !!p), mine = all.filter((p) => p.color === me), theirs = all.filter((p) => p.color === foe);
  const heavy = all.reduce((s, p) => s + ('nbrq'.includes(p.type) ? VALUE[p.type] : 0), 0), late = heavy <= 26;
  const hung = mine.filter((p) => { if (p.type === 'k') return false; const a = c.attackers(p.square, foe).map((s) => VALUE[c.get(s)!.type]); return a.length && (Math.min(...a) < VALUE[p.type] || !c.attackers(p.square, me).length); }).sort((a, b) => VALUE[b.type] - VALUE[a.type]);
  const fem = (t: string) => t === 'r' || t === 'q', at = (p: { type: string; square: string }) => `${the(p.type)} de ${p.square}`, list = (l: { type: string; square: string }[]) => cap(l.slice(0, 3).map(at).join(' e '));
  if (hung.length) out.push({ title: hung.length > 1 ? 'Cuide destas peças' : `Cuide d${fem(hung[0].type) ? 'a' : 'o'} ${NAME[hung[0].type]} de ${hung[0].square}`, text: hung.length > 1 ? `${list(hung)}: podem ser capturadas com vantagem.` : c.attackers(hung[0].square, me).length ? `Atacad${fem(hung[0].type) ? 'a' : 'o'} por algo de menor valor.` : `Atacad${fem(hung[0].type) ? 'a' : 'o'} e sem defesa.`, color: RED, squares: hung.slice(0, 3).map((p) => p.square) });
  // O que o lance dele faz: a peça que andou ataca alguma coisa?
  const aim = last ? mine.filter((p) => p.type !== 'k' && p.type !== 'p' && c.attackers(p.square, foe).includes(last.to)) : [];
  if (last && aim.length && !hung.length) out.push({ title: `O lance dele mira ${aim.length > 1 ? 'duas peças' : `${your(aim[0].type)}`}`, text: `${cap(the(last.promotion ?? last.piece))} de ${last.to} ataca ${aim.slice(0, 2).map(at).join(' e ')}. Está bem defendido? Veja o que mais mudou.`, color: AMBER, squares: [last.to] });
  const myKing = c.findPiece({ type: 'k', color: me })[0], foeKing = c.findPiece({ type: 'k', color: foe })[0];
  const pinned = mine.filter((p) => { if ('pk'.includes(p.type)) return false; const d = new Chess(fen); d.remove(p.square); return d.attackers(myKing, foe).length > c.attackers(myKing, foe).length; });
  if (pinned.length) out.push({ title: `${cap(your(pinned[0].type))} está cravad${fem(pinned[0].type) ? 'a' : 'o'}`, text: `Em ${pinned[0].square}, não defende nada de verdade: se sair, o rei fica em xeque.`, color: AMBER, squares: [pinned[0].square] });
  const guard = (k: Square, side: Color) => all.filter((p) => p.color === side && p.type === 'p' && Math.abs(p.square.charCodeAt(0) - k.charCodeAt(0)) < 2 && Math.abs(+p.square[1] - +k[1]) < 3).length;
  if (!late && ply > 10 && (guard(foeKing, foe) < 2 || (foeKing[1] !== (me === 'w' ? '8' : '1') && ply < 50))) out.push({ title: 'O rei dele está exposto', text: `Em ${foeKing}, com poucos peões em volta. Abra linhas e procure xeques que ganhem tempo; não troque damas à toa.`, color: GREEN, squares: [foeKing] });
  if (!late && ply > 14 && myKing[0] !== 'e' && guard(myKing, me) < 2) out.push({ title: 'Seu rei está com pouca proteção', text: 'Confira os xeques dele antes de cada lance. Trocar damas ajuda.', color: AMBER, squares: [myKing] });
  const worth = (l: typeof all) => l.reduce((n, p) => n + (p.type === 'k' ? 0 : VALUE[p.type]), 0), lead = worth(mine) - worth(theirs);
  if (lead >= 3) out.push({ title: 'Você tem material a mais', text: 'Troque peças, não peões, e não arrisque: a vantagem cresce sozinha.', color: GREEN });
  if (lead <= -3) out.push({ title: 'Você está com material a menos', text: 'Evite trocas de peças. Crie ameaças e complique a posição.', color: AMBER });
  const adrift = ply < 8 ? [] : mine.filter((p) => !'pk'.includes(p.type) && !c.attackers(p.square, me).length && !(p.type === 'r' && p.square[1] === home) && !hung.includes(p));
  if (adrift.length) out.push({ title: adrift.length > 1 ? 'Peças suas soltas' : 'Peça sua solta', text: `${list(adrift)} sem defesa. Ainda não ${adrift.length > 1 ? 'estão atacadas, mas são' : 'está sob ataque, mas é'} alvo de garfo ou ataque duplo.`, color: AMBER, squares: adrift.slice(0, 3).map((p) => p.square) });
  if (!late && myKing[1] === home && 'abcfgh'.includes(myKing[0]) && theirs.some((p) => 'rq'.includes(p.type)) && ply > 24 && !new Chess(fen).moves({ square: myKing, verbose: true }).some((m) => m.to[1] !== home)) out.push({ title: 'Última fila', text: 'Seu rei não tem respiro: um xeque de torre ou dama pode ser mate. Pense em avançar um peão ao lado dele.', color: AMBER, squares: [myKing] });
  const loose = ply < 6 ? [] : theirs.filter((p) => !'pk'.includes(p.type) && !c.attackers(p.square, foe).length && !(p.type === 'r' && p.square[1] !== home && '18'.includes(p.square[1])));
  if (loose.length) out.push({ title: 'Alvos sem defesa', text: `${list(loose)}. Procure um lance que ataque isso e mais alguma coisa.`, color: AMBER, squares: loose.slice(0, 3).map((p) => p.square) });
  const king = myKing, rights = c.getCastlingRights(me), stuck = mine.filter((p) => 'nb'.includes(p.type) && p.square[1] === home && (p.type === 'n' ? 'bg' : 'cf').includes(p.square[0]));
  if (ply < 2) out.push({ title: 'Comece pelo centro', text: 'Um peão no centro, cavalos e bispos em jogo, e depois o roque. Evite mover a mesma peça duas vezes.', color: BLUE, squares: ['d4', 'e4', 'd5', 'e5'] });
  if (!late && ply >= 4 && ply < 30 && stuck.length > 1) out.push({ title: 'Desenvolva antes de atacar', text: `Ainda em casa: ${stuck.map((p) => `${NAME[p.type]} de ${p.square}`).join(', ')}.`, color: BLUE, squares: stuck.map((p) => p.square) });
  if (!late && ply >= 10 && king[0] === 'e' && (rights.k || rights.q)) out.push({ title: 'Seu rei está no centro', text: 'Veja se já dá para rocar. Abrir o centro agora favorece quem rocou.', color: BLUE, squares: [king] });
  const passed = mine.filter((p) => p.type === 'p' && !theirs.some((q) => q.type === 'p' && Math.abs(q.square.charCodeAt(0) - p.square.charCodeAt(0)) < 2 && (me === 'w' ? q.square[1] > p.square[1] : q.square[1] < p.square[1])));
  if (late && passed.length) out.push({ title: 'Peão passado', text: `O peão de ${passed[0].square} não tem peão dele no caminho. Apoie o avanço com o rei ou a torre atrás.`, color: GREEN, squares: [passed[0].square] });
  if (late && king[1] === home) out.push({ title: 'Ative o rei', text: 'Com poucas peças, o rei é forte: leve-o para o centro.', color: BLUE, squares: [king] });
  const files = 'abcdefgh'.split('').filter((f) => !all.some((p) => p.type === 'p' && p.square[0] === f)), rook = mine.find((p) => p.type === 'r' && !files.includes(p.square[0]));
  if (files.length && rook && !mine.some((p) => 'rq'.includes(p.type) && files.includes(p.square[0]))) out.push({ title: `Coluna ${files[0]} aberta`, text: 'Quem põe uma torre primeiro manda nela.', color: BLUE, squares: [rook.square] });
  const turn = new Chess(fen), reach = mine.filter((p) => 'nbr'.includes(p.type)).map((p) => ({ p, n: turn.moves({ square: p.square }).length })).sort((a, b) => a.n - b.n)[0];
  if (reach && ply >= 4) out.push({ title: 'Melhore sua pior peça', text: `${cap(your(reach.p.type))} de ${reach.p.square} é ${fem(reach.p.type) ? 'a' : 'o'} que menos se mexe. Que casa seria melhor?`, color: BLUE, squares: [reach.p.square] });
  return out;
}
/** A ideia do lance, sem dizer qual é. */
function idea(fen: string, m: Move): string {
  if (m.san.includes('#')) return 'Há um xeque-mate agora.';
  if (m.captured) return new Chess(fen).attackers(m.to, other(m.color)).length ? 'Procure uma captura e conte as trocas até o fim.' : 'Uma peça ou peão dele está de graça.';
  if (m.san.includes('+')) return 'Comece pelos xeques: um deles ganha tempo.';
  if (m.isKingsideCastle() || m.isQueensideCastle()) return 'A prioridade é a segurança do rei.';
  const c = new Chess(m.after), hit = c.board().flat().some((p) => p && p.color !== m.color && 'nbrq'.includes(p.type) && c.attackers(p.square, m.color).includes(m.to) && (VALUE[p.type] > VALUE[m.piece] || !c.attackers(p.square, p.color).length));
  if (hit) return 'Dá para atacar uma peça dele ganhando tempo.';
  if (new Chess(fen).attackers(m.from, other(m.color)).length && m.piece !== 'p') return 'Uma peça sua precisa sair do ataque, e para uma casa útil.';
  if ('nb'.includes(m.piece) && m.from[1] === (m.color === 'w' ? '1' : '8')) return 'Traga uma peça nova para o jogo.';
  return m.piece === 'p' ? 'Um lance de peão muda a posição a seu favor.' : `Há uma casa melhor para ${m.piece === 'r' || m.piece === 'q' ? 'uma' : 'um'} ${NAME[m.piece]}.`;
}

export function createPlay(el: HTMLElement, host: Host) {
  const root = document.documentElement, store = host.store;
  let data: Data = { mode: 'revisao', level: 800, side: 'w', clock: '10', log: [] };
  let kept: ReturnType<Host['snapshot']> | undefined, draw: () => void = () => {}, onMove: ((from: Square, to: Square, promotion?: Piece) => void) | undefined;
  let onStep: (() => void) | undefined, primary: (() => void) | undefined, waiting: Color | undefined, showBar = false, canStep = false, token = 0, timer = 0;
  let foe: Engine | undefined, coach: Engine | undefined, sure = '';
  const actions = new Map<string, (arg: string) => void>();
  const save = () => store.set('jogar', data);
  const btn = (a: string, label: string, cls = 'secondary', arg = '') => `<button class="${cls}" data-op="${a}" data-arg="${arg}">${label}</button>`;
  const icon = (a: string, label: string, d: string) => `<button class="icon" data-op="${a}" aria-label="${label}" title="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg></button>`;
  const back = (a: string, title: string) => `<div class="op-head">${icon(a, 'Voltar', 'M15 5l-7 7 7 7')}<h2>${title}</h2></div>`;
  const chips = (a: string, list: [string, string][], on: string, label: string) => `<div class="op-filter" role="group" aria-label="${label}">${list.map(([k, n]) => `<button data-op="${a}" data-arg="${k}" aria-pressed="${k === on}">${n}</button>`).join('')}</div>`;

  function screen(kind: 'list' | 'board', view: () => string, acts: Record<string, (arg: string) => void>) {
    token++;
    clearInterval(timer);
    onMove = onStep = primary = waiting = undefined; showBar = canStep = false; sure = '';
    root.classList.toggle('op-list', kind === 'list');
    root.classList.remove('op-steps');
    actions.clear();
    for (const [k, f] of Object.entries(acts)) actions.set(k, f);
    actions.set('bar', () => { host.bar.toggle(); draw(); });
    draw = () => { el.innerHTML = view(); };
    draw();
    el.scrollTop = 0;
    host.bar.sync();
  }

  // ---------- início ----------
  function home() {
    host.show([]); host.orient(data.side === 'b' ? 'b' : 'w');
    screen('list', () => {
      const l = data.live, duel = data.log.filter((g) => g.mode === 'desafio'), same = duel.filter((g) => g.level === data.level), last3 = same.slice(-3), n = (s: number) => same.filter((g) => g.score === s).length;
      const advice = data.mode === 'desafio' && last3.length === 3 ? (last3.every((g) => g.score === 1) && data.level < MAX ? 'Três vitórias seguidas neste nível: experimente subir 100.' : last3.every((g) => !g.score) && data.level > MIN ? 'Três derrotas seguidas neste nível: experimente descer 100.' : '') : '';
      return `${l ? `<section class="op-today"><h2>Partida em andamento</h2><p>${l.mode === 'revisao' ? 'Revisão' : 'Desafio'} contra ${levelName(l.level)}, lance ${(l.sans.length >> 1) + 1}.</p>${btn('resume', 'Continuar partida', 'primary')}</section>` : ''}
        ${chips('mode', [['revisao', 'Revisão'], ['desafio', 'Desafio']], data.mode, 'Modo').replace('op-filter', 'op-filter op-way')}
        <p class="op-note" style="margin-top:10px">${data.mode === 'revisao' ? 'Um treinador acompanha a partida: mostra ameaças, alvos e momentos críticos, comenta seus lances e deixa voltar quando você erra.' : 'Partida normal, sem ajuda. No fim, você pode analisar seus erros.'}</p>
        <section class="op-today" style="margin-top:12px"><p style="margin:0!important;text-align:center">Rating do adversário</p>
          <div class="pl-level"><button data-op="level" data-arg="-100" aria-label="Menos 100">−</button><strong id="pl-num">${levelName(data.level)}</strong><button data-op="level" data-arg="100" aria-label="Mais 100">+</button></div>
          <input id="pl-range" type="range" min="${MIN}" max="${MAX}" step="100" value="${data.level}" aria-label="Rating do adversário">
          <p style="text-align:center">Aproximado, na escala do chess.com. Erra como jogadores desse nível.</p></section>
        <h3>Suas peças</h3>${chips('side', [['w', 'Brancas'], ['b', 'Pretas'], ['x', 'Sorteio']], data.side, 'Suas peças')}
        ${data.mode === 'desafio' ? `<h3>Relógio (minutos)</h3>${chips('clock', CLOCKS.map(([k, t]) => [k, t]), data.clock, 'Relógio')}` : ''}
        <div class="op-today" style="padding:0;background:none">${btn('start', l ? (sure === 'start' ? 'Confirmar: abandonar a atual' : 'Começar outra') : 'Começar', l ? 'secondary' : 'primary')}</div>
        ${data.mode === 'desafio' && same.length ? `<p class="op-note" style="margin-top:14px">Contra ${levelName(data.level)}: ${plural(n(1), 'vitória', 'vitórias')}, ${plural(n(0.5), 'empate', 'empates')}, ${plural(n(0), 'derrota', 'derrotas')}. ${advice}</p>` : ''}
        ${data.log.length ? `<h3>Últimas partidas</h3>${data.log.slice(-15).reverse().map((g) => `<button class="op-row" data-op="past" data-arg="${data.log.indexOf(g)}"><i class="g-res ${g.score === 1 ? 'v' : g.score ? 'e' : 'd'}">${g.score === 1 ? 'V' : g.score ? 'E' : 'D'}</i><span><b>${g.mode === 'revisao' ? 'Revisão' : 'Desafio'} contra ${levelName(g.level)}</b><small>${new Date(g.date).toLocaleDateString('pt-BR')} · ${g.color === 'w' ? 'brancas' : 'pretas'} · ${plural((g.sans.length + 1) >> 1, 'lance', 'lances')} · ${g.why}</small></span></button>`).join('')}` : ''}`;
    }, {
      mode: (m) => { data.mode = m as Mode; save(); draw(); }, side: (s) => { data.side = s as Data['side']; save(); host.orient(s === 'b' ? 'b' : 'w'); draw(); }, clock: (k) => { data.clock = k; save(); draw(); },
      level: (d) => { data.level = Math.max(MIN, Math.min(MAX, data.level + +d)); save(); draw(); },
      resume: () => play(data.live!), past: (i) => after(data.log[+i]),
      start: () => {
        if (data.live && sure !== 'start') { sure = 'start'; draw(); return; }
        const k = CLOCKS.find(([x]) => x === data.clock)!, timed = data.mode === 'desafio', ms = timed ? k[2] * 1000 : 0;
        data.live = { mode: data.mode, level: data.level, color: data.side === 'x' ? (Math.random() < 0.5 ? 'w' : 'b') : data.side, sans: [], base: ms, inc: timed ? k[3] * 1000 : 0, time: [ms, ms], date: Date.now(), takes: 0 };
        save(); play(data.live);
      },
    });
  }

  // ---------- partida ----------
  function play(g: Live) {
    const me = g.color, him = other(me), review = g.mode === 'revisao', size = sizeOf(g.level);
    let tips: Tip[] = [], best: Eval[] = [], grade = '', cls = '', hold = false, looking = false, hint = 0, hintText = '', since = 0, note = '', tries = 0, gone = false, prev: number | undefined;
    /** Quando cada aviso apareceu: conselho geral não se repete por oito lances. */
    const shown = new Map<string, number>();
    const tip = () => host.moves().length, fen = () => host.fens().at(-1) ?? new Chess().fen(), mine = () => host.turn() === me;
    const line = () => { const c = new Chess(); for (const s of host.moves()) c.move(s); return c; };
    const san = (s: string, c: Color) => `<span class="mv">${host.text(s, c)}</span>`;
    const mySan = (u: string, f = fen()) => new Chess(f).move(uci(u)).san;
    const clockOf = (c: Color) => { const k = c === 'w' ? 0 : 1; return g.time[k] - (since && host.turn() === c ? performance.now() - since : 0); };

    host.orient(me);
    host.show(g.sans);
    screen('board', () => {
      const side = (c: Color) => `<div class="pl-side"><b>${c === me ? 'Você' : 'Computador'}</b>${c === 'w' ? 'Brancas' : 'Pretas'}</div>${g.base ? `<span class="pl-clock" data-clock="${c}">${clockText(clockOf(c))}</span>` : ''}`;
      const peek = host.ply() < tip();
      const text = peek ? '<b>Revendo os lances</b>Avance até o último para continuar.' : `${grade ? `<span class="pl-grade ${cls}">${grade}</span>` : ''}${hold ? '' : hintText || (review && !data.quiet ? (mine() ? (looking ? '<b>Olhando a posição…</b>' : tips.map((t) => `<span class="pl-tip"><b><i style="background:${t.color}"></i>${t.title}</b>${t.text}</span>`).join('')) : '') : '')}${note ? `<span class="pl-tip">${note}</span>` : ''}`;
      return `<div class="op-head">${icon('exit', 'Sair', 'M6 6l12 12M18 6L6 18')}<h2>${review ? 'Revisão' : 'Desafio'} · ${levelName(g.level)}</h2>${review ? `<button class="op-trap" style="position:static" data-op="trap" aria-pressed="${!data.quiet}">Avisos: ${data.quiet ? 'desligado' : 'ligado'}</button>` : ''}</div>
        ${g.base ? `<div class="pl-row">${side(him)}${side(me)}</div>` : ''}
        <div class="op-say" role="status">${text || (mine() ? '<b>Sua vez</b>' : '<b>Vez do computador</b>')}</div>
        <div class="op-two">${icon('prev', 'Lance anterior', 'M15 5l-7 7 7 7')}${icon('next', 'Próximo lance', 'M9 5l7 7-7 7')}${hold ? `${btn('go', 'Seguir assim')}${btn('undo', 'Voltar o lance', 'primary')}` : review ? `${icon('resign', sure === 'resign' ? 'Confirmar desistência' : 'Desistir', 'M6 21V4h11l-2 4 2 4H6')}${btn('undo', sure === 'resign' ? 'Continuar' : 'Voltar')}${sure === 'resign' ? btn('resign', 'Desistir') : btn('hint', ['Dica', 'Outra dica', 'Mostrar'][hint] ?? 'Mostrar')}` : `${btn('draw', 'Empate')}${btn('resign', sure === 'resign' ? 'Confirmar' : 'Desistir')}`}</div>`;
    }, {
      exit: () => { stopClock(); save(); home(); },
      prev: () => host.step(-1), next: () => host.step(1),
      trap: () => { data.quiet = !data.quiet; save(); marks(); draw(); if (!data.quiet && review && mine() && !tips.length) look(); },
      hint: () => { if (!mine() || !best.length || hold) return; toTip(); const m = new Chess(fen()).move(uci(best[0].pv[0])); hintText = hint ? '' : `<b>A ideia</b>${idea(fen(), m)}`; if (hint) { hintText = hint === 1 ? `<b>Olhe esta peça</b>${cap(your(m.piece))} de ${m.from}.` : `<b>O melhor é ${san(m.san, me)}</b>`; host.mark([{ from: m.from, to: hint === 1 ? m.from : m.to, color: hint === 1 ? AMBER : GREEN }]); } hint = Math.min(2, hint + 1); draw(); },
      undo: () => { if (sure) { sure = ''; draw(); return; } takeBack(); },
      go: () => { hold = false; tries = 0; grade = ''; bot(); },
      resign: () => { if (sure !== 'resign') { sure = 'resign'; draw(); return; } end(0, 'você desistiu'); },
      draw: () => offer(),
    });
    showBar = review; canStep = true;
    host.bar.sync();
    const my = token, later = (f: () => void, ms: number) => setTimeout(() => { if (my === token) f(); }, ms);
    function toTip() { if (host.ply() < tip()) host.step(tip() - host.ply()); }
    function marks() {
      const list: Mark[] = [];
      if (review && !data.quiet && mine() && host.ply() === tip() && !hold) for (const t of tips) { if (t.arrow) list.push({ from: t.arrow[0], to: t.arrow[1], color: t.color }); for (const q of t.squares ?? []) if (!list.some((x) => x.from === q && x.to === q)) list.push({ from: q, to: q, color: t.color }); }
      host.mark(list);
    }
    onStep = marks;

    // ---------- relógio ----------
    function startClock() { since = g.base ? performance.now() : 0; }
    function stopClock(moved?: Color) { if (!since) return; const k = host.turn() === 'w' ? 0 : 1, c = moved === undefined ? k : moved === 'w' ? 0 : 1; g.time[c] -= performance.now() - since; if (moved) g.time[c] += g.inc; since = 0; }
    if (g.base) timer = window.setInterval(() => {
      for (const c of ['w', 'b'] as const) { const e = el.querySelector(`[data-clock=${c}]`), ms = clockOf(c); if (!e) continue; e.textContent = clockText(ms); e.classList.toggle('on', !!since && host.turn() === c); e.classList.toggle('low', ms < Math.min(20000, g.base / 6)); if (ms <= 0 && since) { flag(c); return; } }
    }, 100);
    function flag(c: Color) { const l = line(), left = l.board().flat().filter((p) => p && p.color === other(c) && p.type !== 'k'), bare = !left.length || (left.length === 1 && 'nb'.includes(left[0]!.type)); end(bare ? 0.5 : c === me ? 0 : 1, bare ? 'tempo esgotado, sem peças para o mate' : c === me ? 'seu tempo acabou' : 'o tempo dele acabou'); }

    // ---------- fim ----------
    function over(): boolean {
      const c = line();
      if (c.isCheckmate()) { end(c.turn() === me ? 0 : 1, 'xeque-mate'); return true; }
      const why = c.isStalemate() ? 'afogamento' : c.isInsufficientMaterial() ? 'material insuficiente' : c.isThreefoldRepetition() ? 'repetição' : c.isDrawByFiftyMoves() ? '50 lances sem captura' : '';
      if (why) end(0.5, why);
      return !!why;
    }
    function end(score: number, why: string) {
      if (gone) return;
      gone = true; since = 0;
      host.unqueue();
      const past: Past = { date: g.date, mode: g.mode, level: g.level, color: me, score, why, sans: host.moves() };
      data.live = undefined; data.log.push(past); data.log = data.log.slice(-200); save();
      after(past);
    }
    async function offer() {
      if (tip() < 30) { note = 'Ele prefere continuar: ainda é cedo.'; draw(); return; }
      const r = await host.bar.rate(fen()).catch(() => undefined);
      if (my !== token || !r) return;
      if (!r.mate && Math.abs(r.cp) < 60) end(0.5, 'acordo'); else { note = 'O computador recusou o empate.'; draw(); }
    }

    // ---------- lances ----------
    function played() { g.sans = host.moves(); note = ''; sure = ''; hint = 0; hintText = ''; save(); }
    onMove = (from, to, promotion) => {
      if (host.ply() < tip()) { host.reject(from); toTip(); return; }
      if (!mine() || hold || gone) { host.reject(from); return; }
      const before = fen(), was = best, m = new Chess(before).move({ from, to, promotion });
      stopClock(me);
      host.commit(from, to, promotion);
      played();
      tips = []; grade = ''; best = [];
      if (over()) return;
      startClock();
      waiting = me;
      if (review) judge(before, m, was); else bot();
    };
    /** O computador responde: conhecido na abertura, depois com os erros do nível dele. */
    async function bot() {
      hold = false; waiting = me; draw();
      const f = fen(), t0 = performance.now(), last = lastMove(), k = tip();
      let u: string | undefined;
      const known = k < 10 && Math.random() < (g.level < 900 ? 0.75 : 0.93) ? fromBook(host.moves()) : undefined;
      try {
        if (known) { const m = new Chess(f).move(known); u = m.from + m.to + (m.promotion ?? ''); }
        else if (!size) u = (await (foe ??= new Engine()).analyse(f, 400000)).pv[0];
        else { const l = await (foe ??= new Engine()).lines(f, 30000, 50); u = choose(f, l.map((x) => ({ uci: x.pv[0], cp: x.cp })), size, last); }
      } catch { if (my === token) { waiting = undefined; note = 'O motor não abriu neste navegador.'; draw(); } return; }
      if (my !== token || gone || !u) return;
      const ideal = g.base ? Math.min(6000, (clockOf(him) / 45) * (0.3 + Math.random() * 1.4) * (known ? 0.35 : 1)) : 350 + Math.random() * 700, m = uci(u);
      later(() => {
        if (gone) return;
        toTip();
        if (clockOf(him) <= 0 && g.base) { flag(him); return; }
        stopClock(him);
        host.commit(m.from, m.to, m.promotion);
        waiting = undefined;
        played();
        if (over()) return;
        startClock();
        if (review) look(); else draw();
        host.premove();
      }, Math.max(k < 6 ? 250 : 0, ideal - (performance.now() - t0)));
    }
    const lastMove = (): Move | undefined => line().history({ verbose: true }).at(-1);

    function takeBack() {
      if (!review || waiting) return;
      toTip();
      const n = mine() ? 2 : 1;
      if (tip() < n) return;
      hold = false; g.takes++; prev = undefined;
      host.undo(); if (n === 2) host.undo();
      played(); grade = ''; look();
    }

    // ---------- treinador ----------
    /** Minha vez: ameaças dele, momento crítico e o que olhar na posição. */
    async function look() {
      const f = fen(), k = tip(), e = coach ??= new Engine();
      let sound = false; // o motor já conferiu as ameaças
      looking = true; tips = []; draw();
      const c = new Chess(f), basic = plans(f, me, k, lastMove()), out: Tip[] = [];
      try {
        const l = await e.lines(f, 120000, 3);
        if (my !== token || fen() !== f) return;
        best = l;
        const now = winPct(l[0].cp), top = new Chess(f).move(uci(l[0].pv[0]));
        if (c.isCheck()) out.push({ title: 'Você está em xeque', text: 'Três saídas: mexer o rei, bloquear ou capturar quem ataca.', color: RED });
        else {
          // Se ele jogasse de novo agora, o que faria? É a ameaça.
          const p = f.split(' '); p[1] = him; p[3] = '-';
          let pass: Chess | undefined; try { pass = new Chess(p.join(' ')); if (pass.isCheck() || pass.isGameOver()) pass = undefined; } catch { /* sem como passar a vez */ }
          const t = pass && await e.analyse(pass.fen(), 50000);
          if (my !== token || fen() !== f) return;
          sound = !!t;
          if (t?.pv[0]) {
            const m = new Chess(pass!.fen()).move(uci(t.pv[0])), gain = swing(pass!.fen(), t.pv, him, 3);
            if (t.mate > 0 && t.mate < 4) out.push({ title: `Ele ameaça mate com ${san(m.san, him)}`, text: 'Resolva isso antes de qualquer plano.', color: RED, arrow: [m.from, m.to] });
            else if (gain >= 1 && winPct(t.cp) - (100 - now) > 12) out.push({ title: `Ele ameaça ${san(m.san, him)}`, text: gain >= 3 ? 'Ganharia uma peça ou mais. Defenda, saia ou crie uma ameaça maior.' : 'Ganharia material. Veja se vale defender.', color: RED, arrow: [m.from, m.to] });
          }
        }
        if (prev !== undefined && now - prev >= 10) out.unshift({ title: 'Ele errou agora', text: 'O último lance dele mudou a posição a seu favor. Pergunte: o que ficou sem defesa, ou que casa ele largou?', color: GREEN });
        else if (l[1] && now - winPct(l[1].cp) >= 12 && !(top.captured && lastMove()?.to === top.to)) out.push({ title: 'Momento crítico', text: 'Um lance é bem melhor que todos os outros. Gaste tempo aqui: xeques, capturas e ameaças.', color: AMBER });
      } catch { /* sem motor, ficam as ideias do tabuleiro */ }
      if (my !== token || fen() !== f) return;
      const known = bookMove(host.moves());
      if (known) out.push({ title: 'Você tem isto no repertório', text: 'Tente lembrar o lance antes de pedir a dica.', color: GREEN });
      const threatened = out.some((t) => t.arrow);
      const fresh = basic.filter((t) => !(t.title.startsWith('Cuide') && (sound || threatened)) && !(threatened && t.title.startsWith('O lance dele')) && (t.color === RED || t.title.startsWith('O lance dele') || k - (shown.get(t.title) ?? -99) >= 16 || shown.get(t.title) === k));
      tips = [...out, ...fresh].slice(0, out.length > 1 ? 2 : out.length ? 3 : 2);
      if (!tips.length) tips = [{ title: 'Posição tranquila', text: 'Confira xeques, capturas e ameaças dele e siga o seu plano.', color: BLUE }];
      for (const t of tips) shown.set(t.title, k);
      looking = false; marks(); draw();
    }
    /** Depois do meu lance: o que ele fez com a posição. Erro grande segura a resposta e deixa voltar. */
    async function judge(before: string, m: Move, was: Eval[]) {
      const f = fen(), e = coach ??= new Engine(), rep = bookMove(host.moves().slice(0, -1));
      grade = '<b>Conferindo seu lance…</b>'; cls = ''; draw();
      try {
        const w0 = was[0] ?? await e.analyse(before, 120000), now = await e.analyse(f, 120000);
        if (my !== token || fen() !== f) return;
        const loss = Math.max(0, winPct(w0.cp) - (100 - winPct(now.cp))), moved = san(m.san, me), same = w0.pv[0] === m.from + m.to + (m.promotion ?? ''), n = Math.round(loss);
        prev = 100 - winPct(now.cp);
        const own = rep?.includes(m.san) ? ' Segue o seu repertório.' : rep ? ` No seu repertório aqui é ${rep.map((s) => san(s, me)).join(' ou ')}.` : '';
        if (loss < 6 || same) { cls = 'ok'; grade = `<b>${moved}: ${same || loss < 2 ? 'ótimo lance' : 'bom lance'}</b>${own}`; tries = 0; bot(); return; }
        const id = classify(before, m.san, w0, f, now, me, tip() - 1), kind = KINDS[id], reply = now.pv[0] && id !== 'chance' && id !== 'mateperdido' ? san(mySan(now.pv[0], f), him) : '';
        if (loss < 10) { cls = 'mid'; grade = `<b>${moved}: imprecisão (−${n})</b>${kind.what}${own}`; tries = 0; bot(); return; }
        cls = 'bad'; hold = true; tries++; waiting = undefined; host.unqueue();
        grade = `<b>${moved}: ${loss >= 20 ? 'erro grave' : 'erro'} (−${n})</b>${kind.name}. ${reply ? `Ele pode responder ${reply}. ` : ''}${kind.how}${tries > 1 && w0.pv[0] ? ` O melhor era ${san(mySan(w0.pv[0], before), me)}.` : ''}${own}`;
        stopClock(); host.mark(now.pv[0] ? [{ from: uci(now.pv[0]).from, to: uci(now.pv[0]).to, color: RED }] : []); draw();
        primary = () => actions.get('undo')?.('');
      } catch { if (my === token && !hold) { grade = ''; bot(); } }
    }
    /** O que o repertório do jogador manda jogar nesta posição. */
    function bookMove(sans: string[]): string[] | undefined {
      const active = (store.get<{ active?: string[] }>('aberturas')?.active ?? []), key = sans.join(' '), set = new Set<string>();
      if (sans.length < 24) for (const c of COURSES) if (c.color === me && active.includes(c.id)) for (const l of c.lines) if (l.moves[sans.length] && l.moves.slice(0, sans.length).join(' ') === key) set.add(l.moves[sans.length]);
      return set.size ? [...set] : undefined;
    }

    if (over()) return;
    startClock();
    if (mine()) { if (review) look(); else draw(); } else bot();
  }

  // ---------- depois da partida ----------
  function after(g: Past) {
    const title = g.score === 1 ? 'Você venceu' : g.score ? 'Empate' : 'Você perdeu';
    let state = g.slips ? 'pronta' : '';
    host.orient(g.color); host.show(g.sans);
    const view = () => {
      const bad = (g.slips ?? []).slice().sort((a, b) => a.ply - b.ply);
      return `${back('home', title)}<p class="op-note">${cap(g.why)}. ${g.mode === 'revisao' ? 'Revisão' : 'Desafio'} contra ${levelName(g.level)}, ${plural((g.sans.length + 1) >> 1, 'lance', 'lances')}. ${nameOf(fensOf(g.sans))}</p>
        <div class="op-today" style="padding:0;background:none">${state === 'pronta' ? '' : btn('review', state ? 'Analisando a partida…' : 'Analisar a partida', 'primary')}${btn('again', 'Jogar de novo', state === 'pronta' ? 'primary' : 'secondary')}</div>
        ${state === 'pronta' ? (bad.length ? `<h3>${plural(bad.length, 'erro seu', 'erros seus')}</h3>${bad.map((s, i) => `<button class="op-row" data-op="slip" data-arg="${i}"><span><b>${(s.ply >> 1) + 1}${s.ply % 2 ? '…' : '.'}<span class="mv">${host.text(g.sans[s.ply], g.color)}</span> · −${s.loss}</b><small>${KINDS[s.kind].name}</small></span><i class="g-tag ${s.kept >= 0.5 ? 'critico' : 'depois'}">${s.kept >= 0.5 ? 'Aproveitou' : 'Escapou'}</i></button>`).join('')}` : '<h3>Nenhum erro grande</h3><p class="op-note">Nenhum lance seu perdeu 10 pontos de chance ou mais.</p>') : ''}`;
    };
    screen('list', view, {
      home, again: () => { data.mode = g.mode; data.level = g.level; save(); home(); },
      review: () => {
        if (state) return;
        state = 'andando'; draw();
        const p: Played = { id: '', url: '', date: g.date, color: g.color, opp: '', myElo: 0, oppElo: g.level, score: g.score, how: '', type: '', base: 0, inc: 0, sans: g.sans, clocks: [], opening: '' }, my = token;
        analyse(p, coach ??= new Engine(), () => my !== token).then((ok) => { if (!ok) return; g.slips = p.slips; g.win = p.win; save(); state = 'pronta'; if (my === token) draw(); }, () => { if (my === token) { state = ''; draw(); } });
      },
      slip: (i) => rewind(g, +i),
    });
  }
  const fensOf = (sans: string[]) => { const c = new Chess(); return sans.slice(0, 30).map((s) => { c.move(s); return c.fen(); }); };

  /** Cada erro no tabuleiro: o que joguei em vermelho, o melhor em verde. */
  function rewind(g: Past, at: number) {
    const bad = g.slips!.slice().sort((a, b) => a.ply - b.ply), s = bad[at], foeC = other(g.color), mv = (x: string, c: Color) => `<span class="mv">${host.text(x, c)}</span>`, r = g.sans[s.ply + 1];
    host.orient(g.color); host.show(g.sans, s.ply);
    screen('board', () => `${back('back', `Erro ${at + 1} de ${bad.length}`)}<div class="op-say" role="status"><b>${mv(g.sans[s.ply], g.color)} · melhor era ${mv(s.best, g.color)}</b>${KINDS[s.kind].name}: menos ${s.loss} pontos de chance. ${r ? (s.kept >= 0.5 ? `Ele aproveitou com ${mv(r, foeC)}. ` : `Ele deixou passar${s.punish ? ` ${mv(s.punish, foeC)}` : ''}. `) : ''}${KINDS[s.kind].how}</div>
      <div class="op-two">${icon('prev', 'Lance anterior', 'M15 5l-7 7 7 7')}${icon('next', 'Próximo lance', 'M9 5l7 7-7 7')}${btn(at + 1 < bad.length ? 'more' : 'back', at + 1 < bad.length ? 'Próximo erro' : 'Concluir', 'primary')}</div>`, {
      back: () => after(g), more: () => rewind(g, at + 1), prev: () => host.step(-1), next: () => host.step(1),
    });
    canStep = showBar = true;
    host.bar.sync();
    onStep = () => { const a = host.ply() === s.ply ? host.resolve(g.sans[s.ply]) : undefined, b = host.ply() === s.ply ? host.resolve(s.best) : undefined; host.mark([...(a ? [{ from: a.from, to: a.to, color: RED }] : []), ...(b ? [{ from: b.from, to: b.to, color: GREEN }] : [])]); };
    onStep();
    onMove = (from) => host.reject(from);
  }

  // ---------- eventos ----------
  el.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-op]'); if (b) actions.get(b.dataset.op!)?.(b.dataset.arg ?? ''); });
  el.addEventListener('input', (e) => { const t = e.target as HTMLInputElement; if (t.id === 'pl-range') { data.level = +t.value; el.querySelector('#pl-num')!.textContent = levelName(data.level); } });
  el.addEventListener('change', (e) => { if ((e.target as HTMLElement).id === 'pl-range') { save(); draw(); } });
  addEventListener('keydown', (e) => {
    if (!kept || !primary || e.key !== 'Enter' || (e.target as HTMLElement).closest('button, input, textarea, summary, dialog')) return;
    e.preventDefault(); const f = primary; primary = undefined; f();
  });

  return {
    get active() { return !!kept; },
    get canStep() { return canStep; },
    get waiting() { return waiting; },
    /** Na revisão a avaliação ajuda; no desafio, só depois da partida. */
    get showBar() { return showBar; },
    userMove(from: Square, to: Square, promotion?: Code[1]) { if (onMove) onMove(from, to, promotion as Piece | undefined); else host.reject(from); },
    refresh() { if (kept) { onStep?.(); draw(); } },
    open() {
      if (kept) return;
      kept = host.snapshot();
      data = { ...data, ...(store.get<Data>('jogar') ?? {}) };
      root.classList.add('op'); el.hidden = false;
      home();
    },
    close() {
      if (!kept) return;
      const g = kept;
      if (data.live) actions.get('exit')?.('');
      token++; clearInterval(timer);
      kept = onMove = onStep = primary = waiting = undefined; showBar = false;
      root.classList.remove('op', 'op-list', 'op-steps');
      el.hidden = true; el.replaceChildren();
      host.restore(g);
    },
  };
}
