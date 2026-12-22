import { Chess, type Square } from 'chess.js';
import * as db from './db';
import { Engine } from './engine';
import { byKind, KINDS, used, type Hit } from './insights';
import type { Host } from './openings';
import type { Code, Color, Kind as Piece } from './pieces';
import { FOR, pace, puzzles, rate, THEMES, type Puzzle } from './puzzles';
import { VERSION, winPct, type Kind } from './review';

const GOAL = 20, START = 1215, AMBER = '#f2a01f';
/** Dias até um problema errado voltar; depois do último acerto, sai da fila. */
const GAPS = [1, 3, 7, 21];
const today = () => { const d = new Date(); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const secs = (n: number) => (n < 60 ? `${Math.round(n)} s` : `${Math.floor(n / 60)} min ${Math.round(n % 60)} s`);

/** [problema, acertou (0/1), segundos, dia, rating depois, tipo: 0 da base, 1 revisão, 2 da própria partida] */
type Entry = [string, number, number, number, number, number];
interface Data { rating: number; rd: number; log: Entry[]; again: Record<string, [number, number]>; mode: string }
/** Posição de uma partida do jogador, montada como problema de um lance. */
interface Mine extends Hit { id: string; times: number }
interface Need { kind: Kind; name: string; part: number; themes: string[] }

export function createTactics(el: HTMLElement, host: Host, app: { openings(): { due: number; has: boolean; done: boolean }; tab(id: string): void }) {
  const root = document.documentElement;
  const empty = (): Data => ({ rating: START, rd: 150, log: [], again: {}, mode: '' });
  let data = empty(), kept: ReturnType<Host['snapshot']> | undefined, draw: () => void = () => {};
  let onMove: ((from: Square, to: Square, promotion?: Piece) => void) | undefined, primary: (() => void) | undefined;
  let canStep = false, token = 0, list: Puzzle[] = [], byId = new Map<string, Puzzle>(), own = new Map<string, Mine>(), needs: Need[] = [], probe: Engine | undefined, clock = 0;
  const actions = new Map<string, (arg: string) => void>();

  const save = () => host.store.set('taticas', data);
  const count = (d = today()) => data.log.filter((e) => e[3] === d).length;
  const streak = () => { let d = today(), n = 0; const full = new Map<number, number>(); for (const e of data.log) full.set(e[3], (full.get(e[3]) ?? 0) + 1); const ok = (x: number) => (full.get(x) ?? 0) >= GOAL; if (!ok(d)) d--; while (ok(d--)) n++; return n; };
  const due = () => Object.entries(data.again).filter(([id, x]) => x[1] <= today() && (byId.has(id) || own.has(id))).map(([id]) => id);
  const btn = (a: string, label: string, cls = 'secondary', arg = '') => `<button class="${cls}" data-op="${a}" data-arg="${arg}">${label}</button>`;
  const icon = (a: string, label: string, d: string) => `<button class="icon" data-op="${a}" aria-label="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg></button>`;
  const back = (title: string, side = '') => `<div class="op-head">${icon('exit', 'Voltar', 'M15 5l-7 7 7 7')}<h2>${title}</h2>${side}</div>`;

  function screen(kind: 'list' | 'board', view: () => string, acts: Record<string, (arg: string) => void>) {
    token++;
    clearInterval(clock);
    onMove = primary = undefined; canStep = false;
    root.classList.toggle('op-list', kind === 'list');
    root.classList.remove('op-steps');
    actions.clear();
    for (const [k, f] of Object.entries(acts)) actions.set(k, f);
    draw = () => { el.innerHTML = view(); };
    draw();
    el.scrollTop = 0;
  }

  /** Quanto cada tipo de erro pesa nas partidas: escolhe os temas. */
  async function learnNeeds() {
    const games = (await db.allGames()).filter((g) => g.v === VERSION && g.slips), k = byKind(games).filter((x) => x.hits.length >= 3), total = k.reduce((s, x) => s + x.cost, 0) || 1;
    // O mesmo erro na mesma posição vira um problema só, com a contagem.
    const same = new Map<string, Mine>();
    own = new Map();
    for (const g of games.sort((a, b) => b.date - a.date)) for (const s of g.slips!) {
      // Abertura e plano só quando o erro é grande: nos pequenos há vários lances bons. Posição já perdida não ensina.
      if (!s.ply || g.win![s.ply] < 25 || ((s.kind === 'abertura' || s.kind === 'plano') && s.loss < 20)) continue;
      const key = g.sans.slice(0, s.ply).join(' '), old = same.get(key), m = old ?? { g, s, id: `${g.id}#${s.ply}`, times: 0 };
      m.times++; same.set(key, m); own.set(m.id, m);
    }
    needs = games.length < 5 ? [] : k.map((x) => ({ kind: x.id as Kind, name: x.name, part: x.cost / total, themes: FOR[x.id as Kind] })).slice(0, 6);
  }

  /** Problema pelo código, venha da base ou das partidas. */
  function find(id: string): Puzzle | undefined {
    const m = own.get(id);
    if (!m || byId.has(id)) return byId.get(id);
    const c = new Chess(), uci = (x: { from: string; to: string; promotion?: string }) => x.from + x.to + (x.promotion ?? '');
    for (const s of m.g.sans.slice(0, m.s.ply - 1)) c.move(s);
    const p = { id, rating: Math.round(data.rating), fen: c.fen(), moves: [uci(c.move(m.g.sans[m.s.ply - 1])), uci(c.move(m.s.best))], themes: '' };
    byId.set(id, p);
    return p;
  }

  // ---------- escolha do problema ----------
  function pick(): { p: Puzzle; review: boolean; need?: Need } | undefined {
    const seen = new Set(data.log.map((e) => e[0])), theme = THEMES.has(data.mode) ? data.mode : '';
    const old = due().map((id) => find(id)!).filter((p) => !theme || p.themes.includes(theme));
    // Um em cada quatro sai das próprias partidas: cinco na meta de 20, os mais caros primeiro.
    if (!data.mode && count() % 4 === 1) {
      const c = [...own.values()].filter((m) => !seen.has(m.id)).sort((a, b) => b.s.loss * b.s.kept * b.times - a.s.loss * a.s.kept * a.times).slice(0, 25);
      if (c.length) return { p: find(c[Math.floor(Math.random() * c.length)].id)!, review: false };
    }
    if (old.length && count() % 3 === 0) return { p: old[Math.floor(Math.random() * old.length)], review: true };
    let want = theme, need: Need | undefined;
    if (!data.mode && needs.length && Math.random() < 0.75) {
      let x = Math.random() * needs.reduce((s, n) => s + n.part, 0);
      need = needs.find((n) => (x -= n.part) <= 0) ?? needs[0];
      want = need.themes[Math.floor(Math.random() * need.themes.length)];
    }
    const pool = list.filter((p) => !seen.has(p.id) && (!want || p.themes.includes(want))), goal = data.rating - 100 + Math.random() * 200 - 20;
    for (let w = 50; w <= 1600 && pool.length; w *= 2) {
      const c = pool.filter((p) => Math.abs(p.rating - goal) <= w);
      if (c.length >= 5 || (c.length && w >= 800)) return { p: c[Math.floor(Math.random() * c.length)], review: false, need };
    }
    return old.length ? { p: old[0], review: true } : undefined;
  }

  // ---------- início ----------
  interface Stat { code: string; n: number; ok: number; slow: number }
  function stats(): Stat[] {
    const m = new Map<string, Stat>();
    for (const [id, ok, s, , , review] of data.log) {
      const p = byId.get(id);
      if (!p || review) continue;
      for (const c of p.themes) { const x = m.get(c) ?? { code: c, n: 0, ok: 0, slow: 0 }; x.n++; x.ok += ok; x.slow += s / pace(p); m.set(c, x); }
    }
    return [...m.values()].sort((a, b) => a.ok / a.n - b.ok / b.n || b.n - a.n);
  }
  const label = () => THEMES.get(data.mode)?.name ?? (data.mode === 'mix' ? 'Tudo misturado' : 'Pelos meus erros');
  let sure = false;
  function home() {
    host.show([]); host.orient('w');
    screen('list', () => {
      const n = count(), o = app.openings(), s = streak(), st = stats(), known = st.filter((x) => x.n >= 5), old = due().length, slow = [...known].sort((a, b) => b.slow / b.n - a.slow / a.n)[0];
      const first = o.has && !o.done && o.due > 0 && !n, last = data.log.at(-1), week = data.log.filter((e) => e[3] > today() - 7), from = data.log.filter((e) => e[3] <= today() - 7).at(-1)?.[4] ?? START, diff = Math.round(data.rating - from);
      const row = (code: string, x?: Stat) => `<button class="op-row" data-op="theme" data-arg="${code}"><span><b>${THEMES.get(code)!.name}</b><small>${x ? `${Math.round((x.ok / x.n) * 100)}% de acerto em ${x.n}${x.slow / x.n > 1.4 ? ' · mais lento que a referência' : ''}` : THEMES.get(code)!.what}</small></span></button>`;
      return `<section class="op-today"><h2>${n >= GOAL ? 'Meta de hoje feita' : `${n} de ${GOAL} hoje`}</h2><div class="op-bar"><i style="width:${Math.min(100, (n / GOAL) * 100)}%"></i></div>
          <p>${s ? `${plural(s, 'dia seguido', 'dias seguidos')} com a meta. ` : ''}${old ? `${plural(old, 'problema errado volta', 'problemas errados voltam')} hoje.` : ''}${first ? ` Na sua rotina as aberturas vêm antes: ${plural(o.due, 'linha para revisar', 'linhas para revisar')}.` : ''}</p>
          ${first ? btn('openings', 'Revisar aberturas primeiro', 'primary') : ''}${btn('go', list.length ? (n >= GOAL ? 'Continuar treinando' : n ? 'Continuar' : 'Começar as táticas') : 'Carregando problemas…', first ? 'secondary' : 'primary')}</section>
        <div class="op-filter" role="group" aria-label="O que treinar"><button data-op="mode" data-arg="" aria-pressed="${!data.mode}">Meus erros</button><button data-op="mode" data-arg="mix" aria-pressed="${data.mode === 'mix'}">Misturado</button>${THEMES.has(data.mode) ? `<button data-op="mode" data-arg="${data.mode}" aria-pressed="true">${label()}</button>` : ''}</div>
        ${data.mode ? `<p class="op-note">${THEMES.get(data.mode)?.what ?? 'Todos os temas, no seu nível.'}</p>` : needs.length ? `<p class="op-note">Os temas seguem o que mais custa a você nas partidas. Um em cada quatro é surpresa.</p>${own.size ? `<div class="op-row t-need"><span><b>Posições das suas partidas</b><small>Cinco por dia, começando pelos erros mais caros</small></span><strong>${[...own.keys()].filter((id) => data.log.some((e) => e[0] === id)).length} de ${own.size}</strong></div>` : ''}${needs.map((x) => `<div class="op-row t-need"><span><b>${x.name}</b><small>${x.themes.map((c) => THEMES.get(c)!.name).join(', ')}</small></span><strong>${Math.round(x.part * 100)}%</strong></div>`).join('')}`
          : `<p class="op-note">Ainda não há partidas analisadas neste aparelho, então os temas vêm misturados. Analise suas partidas para o treino mirar seus erros.</p>${btn('games', 'Ir para Partidas')}`}
        <h3>Seu nível em táticas</h3><dl class="g-dl"><div><dt>Rating</dt><dd>${Math.round(data.rating)}${data.rd > 90 ? ' (calibrando)' : ''}</dd></div>${last && diff && week.length ? `<div><dt>Últimos 7 dias</dt><dd>${diff > 0 ? '+' : '−'}${Math.abs(diff)}</dd></div>` : ''}${week.length ? `<div><dt>Acertos em 7 dias</dt><dd>${week.filter((e) => e[1]).length} de ${week.length}</dd></div>` : ''}${slow && slow.slow / slow.n > 1.2 ? `<div><dt>Onde você é mais lento</dt><dd>${THEMES.get(slow.code)!.name}</dd></div>` : ''}</dl>
        ${known.length ? `<h3>Temas que você mais erra</h3>${known.slice(0, 5).map((x) => row(x.code, x)).join('')}` : ''}
        <details id="t-themes"><summary>Treinar um tema</summary>${[...THEMES.keys()].map((c) => row(c, st.find((x) => x.code === c))).join('')}</details>
        <details id="op-backup"><summary>Guardar ou levar meu progresso</summary><p>O progresso fica só neste navegador. Copie este texto para guardar, ou cole um texto salvo e restaure.</p>
          <textarea id="op-data" aria-label="Meu progresso nas táticas">${JSON.stringify(data)}</textarea><div class="op-two">${btn('copy', 'Copiar')}${btn('restore', sure ? 'Confirmar: substituir' : 'Restaurar')}</div></details>`;
    }, {
      go: () => { if (list.length) run(); },
      openings: () => app.tab('openings'), games: () => app.tab('games'),
      mode: (m) => { data.mode = m; save(); draw(); },
      theme: (c) => { data.mode = c; save(); if (list.length) run(); },
      copy: () => { const t = el.querySelector<HTMLTextAreaElement>('#op-data')!, b = el.querySelector('[data-op=copy]')!; t.select(); try { navigator.clipboard.writeText(t.value).then(() => { b.textContent = 'Copiado'; }, () => { b.textContent = 'Use Ctrl+C'; }); } catch { b.textContent = 'Use Ctrl+C'; } },
      restore: () => {
        const b = el.querySelector('[data-op=restore]')!;
        try {
          const d = JSON.parse(el.querySelector<HTMLTextAreaElement>('#op-data')!.value) as Data, num = Number.isFinite;
          if (!num(d.rating) || !num(d.rd) || !Array.isArray(d.log) || !d.log.every((e) => Array.isArray(e) && typeof e[0] === 'string' && [1, 2, 3, 4, 5].every((i) => num(e[i]))) || typeof d.again !== 'object' || !d.again || !Object.values(d.again).every((x) => Array.isArray(x) && num(x[0]) && num(x[1]))) throw 0;
          if (data.log.length && !sure) { sure = true; b.textContent = 'Confirmar: substituir'; return; }
          sure = false;
          data = { rating: d.rating, rd: d.rd, log: d.log, again: d.again, mode: THEMES.has(d.mode) || d.mode === 'mix' ? d.mode : '' };
          save(); home();
        } catch { b.textContent = 'Texto inválido'; }
      },
    });
  }

  // ---------- um problema ----------
  function run() {
    const next = pick();
    if (!next) { data.mode = 'mix'; save(); home(); return; }
    const { p, review, need } = next, line = new Chess(p.fen), sans = p.moves.map((m) => line.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }).san);
    const me: Color = p.fen.split(' ')[1] === 'w' ? 'b' : 'w', foe: Color = me === 'w' ? 'b' : 'w', mine = own.get(p.id), before = count(), was = data.rating;
    const turn = me === 'w' ? 'As brancas jogam' : 'As pretas jogam';
    let better = '', i = 0, awaiting = false, done = false, failed = false, logged = false, misses = 0, spent = 0, since = 0, say = `<b>${turn}</b>${review ? 'Este você errou outro dia.' : ''} ${mine ? `Da sua partida contra ${esc(mine.g.opp)}${mine.g.date ? `, em ${new Date(mine.g.date).toLocaleDateString('pt-BR')}` : ''}. ` : ''}Ache ${mine ? 'um lance melhor que o que você jogou' : 'o melhor lance'}.`;
    const time = () => spent + (since ? performance.now() - since : 0);
    const san = (n: number) => `<span class="mv">${host.text(sans[n], n % 2 ? me : foe)}</span>`;

    host.orient(me);
    host.show([], 0, p.fen);
    screen('board', () => `${back(THEMES.has(data.mode) ? label() : 'Táticas', `<small><span id="t-clock">${secs(time() / 1000)}</span> · ${Math.min(count(), 999)} de ${GOAL}</small>`)}<p class="op-say" role="status">${say}</p>
      <div class="op-two">${done ? `${icon('prev', 'Lance anterior', 'M15 5l-7 7 7 7')}${icon('next', 'Próximo lance', 'M9 5l7 7-7 7')}${btn('more', before < GOAL && count() >= GOAL ? 'Ver o dia' : 'Próximo problema', 'primary')}` : btn('hint', misses > 1 ? 'Jogue o lance da seta' : 'Mostrar o lance')}</div>`, {
      exit: home, more: () => (before < GOAL && count() >= GOAL ? summary() : run()),
      hint: () => { if (awaiting && misses < 2) { fail(); misses = 2; reveal(); } },
      prev: () => host.step(-1), next: () => host.step(1),
    });
    const my = token, later = (f: () => void, ms: number) => setTimeout(() => { if (my === token) f(); }, ms);
    clock = window.setInterval(() => { const c = el.querySelector('#t-clock'); if (c && awaiting && !document.hidden) c.textContent = secs(time() / 1000); }, 500);

    /** Registra uma vez: acerto é acerto, mesmo lento; erro ou ajuda contam como erro. */
    function record(ok: boolean) {
      if (logged) return;
      logged = true;
      if (!review && !mine) [data.rating, data.rd] = rate(data.rating, data.rd, p.rating, ok);
      data.log.push([p.id, ok ? 1 : 0, Math.round(time() / 1000), today(), Math.round(data.rating), review ? 1 : mine ? 2 : 0]);
      if (!ok) data.again[p.id] = [0, today() + GAPS[0]];
      else if (review) { const lv = data.again[p.id][0] + 1; if (lv >= GAPS.length) delete data.again[p.id]; else data.again[p.id] = [lv, today() + GAPS[lv]]; }
      save();
    }
    function fail() { failed = true; record(false); }
    function reveal() {
      const m = host.resolve(sans[i])!;
      host.mark([{ from: m.from, to: m.to, color: AMBER }]);
      say = `<b>O lance é ${san(i)}</b>Jogue para continuar.`;
      draw();
    }
    function reply() {
      host.play(sans[i++]);
      if (i >= sans.length) { end(); return; }
      awaiting = true; since = performance.now(); misses = 0;
    }
    function end() {
      awaiting = false; done = true; canStep = true;
      record(true);
      const t = data.log.at(-1)![2], ref = pace(p), d = Math.round(data.rating - was), tags = [...p.themes].map((c) => THEMES.get(c)!);
      const main = need && tags.find((x) => need.themes.includes(x.code)) || tags.find((x) => x.code === data.mode) || tags[0];
      const speed = failed ? '' : t > ref * 1.5 ? `Certo, mas lento: ${secs(t)}. A referência é uns ${ref} s.` : t < ref * 0.6 ? `Rápido: ${secs(t)}.` : `Em ${secs(t)}, no ritmo certo.`;
      const level = data.again[p.id];
      say = `<b class="${failed ? 't-no' : 't-ok'}">${failed ? 'Este volta para você' : 'Certo'}${review || mine ? '' : ` <small>${Math.round(data.rating)} (${d >= 0 ? '+' : '−'}${Math.abs(d)})</small>`}</b>${speed}${failed || (review && level) ? `${failed ? '' : ' '}Ele reaparece em ${plural(level[1] - today(), 'dia', 'dias')}.` : ''}
        ${tags.length ? `<span class="t-tags">${tags.map((x) => `<i${x === main ? ' class="on"' : ''}>${x.name}</i>`).join('')}</span>` : ''}${mine ? story(mine) : ''}${main ? `<b>${main.name}</b>${main.what} ${main.how}` : ''}${need ? `<span class="t-why">Escolhido pelo seu erro: ${KINDS[need.kind].name.toLowerCase()}.</span>` : ''}`;
      primary = actions.get('more') as () => void;
      draw();
    }
    /** O que aconteceu na partida de verdade. */
    function story({ g, s, times }: Mine) {
      const hit = used({ g, s }), r = g.sans[s.ply + 1], mv = (x: string, c: Color) => `<span class="mv">${host.text(x, c)}</span>`, lost = s.kind === 'chance' || s.kind === 'mateperdido';
      return `${better}<b>${KINDS[s.kind].name}</b>Na partida você jogou ${mv(g.sans[s.ply], me)}${times > 1 ? ` (e errou aqui em ${times} partidas)` : ''}: menos ${s.loss} pontos de chance. ${!r || lost ? '' : hit ? `O adversário aproveitou com ${mv(r, foe)}. ` : `O adversário deixou passar${s.punish ? ` ${mv(s.punish, foe)}` : ''}. `}${KINDS[s.kind].how}${g.url ? ` <a href="${esc(g.url)}" target="_blank" rel="noopener">Ver a partida</a>` : ''}`;
    }
    onMove = (from, to, promotion) => {
      if (!awaiting) { host.reject(from); return; }
      const m = host.resolve(sans[i])!, at = i, here = host.fens().at(-1) ?? p.fen, c = new Chess(here), tryit = c.move({ from, to, promotion });
      // Qualquer mate serve, mesmo que não seja o da solução.
      if ((m.from === from && m.to === to && (m.promotion ?? undefined) === promotion) || c.isCheckmate()) {
        awaiting = false; spent = time(); since = 0;
        host.commit(from, to, promotion);
        if (c.isCheckmate()) i = sans.length; else i++;
        if (i >= sans.length) { later(end, 150); return; }
        say = `<b>${failed ? 'Continue' : 'Isso'}</b>Tem mais.`; draw();
        later(reply, 380);
        return;
      }
      if (mine && tryit.san !== mine.g.sans[mine.s.ply] && !c.isGameOver()) {
        // Nas partidas pode haver mais de um lance bom: o motor compara com o melhor, na mesma profundidade.
        const best = new Chess(here), e = probe ??= new Engine();
        best.move(m);
        awaiting = false; spent = time(); since = 0;
        host.reject(from);
        say = '<b>Conferindo com o motor…</b>'; draw();
        const go = (f: string) => e.analyse(f, 80000).then((x) => 100 - winPct(x.cp)), resume = () => { awaiting = true; since = performance.now(); wrong(); };
        Promise.all([go(c.fen()), best.isGameOver() ? 100 : go(best.fen())]).then(([a, b]) => {
          if (my !== token) return;
          if (a < b - 5) { resume(); return; }
          better = `<span class="mv">${host.text(tryit.san, me)}</span> também resolve; o motor prefere ${san(at)}. `;
          host.commit(from, to, promotion);
          i = sans.length; later(end, 150);
        }, () => { if (my === token) resume(); });
        return;
      }
      wrong();
      function wrong() {
        host.reject(from); host.wrong(); fail(); misses++;
        if (misses > 1) { reveal(); return; }
        const tried = `<span class="mv">${host.text(tryit.san, me)}</span>${mine && tryit.san === mine.g.sans[mine.s.ply] ? ' foi o que você jogou:' : ''}`;
        say = `<b>${tried} não é o melhor</b>Tente de novo.`; draw();
        // Mostra por que não: a resposta que o adversário teria.
        if (!c.isGameOver()) (probe ??= new Engine()).analyse(c.fen(), 60000).then((e) => {
          if (my !== token || !awaiting || i !== at || misses !== 1 || !e.pv[0]) return;
          const r = c.move({ from: e.pv[0].slice(0, 2), to: e.pv[0].slice(2, 4), promotion: e.pv[0][4] });
          say = `<b>${tried} não é o melhor</b>${e.mate > 0 ? `Ele daria mate começando com` : r.captured ? 'Ele responderia capturando:' : 'Ele responderia'} <span class="mv">${host.text(r.san, foe)}</span>. Tente de novo.`; draw();
        }, () => {});
      }
    };
    later(reply, 550);
  }

  function summary() {
    const d = data.log.filter((e) => e[3] === today()), ok = d.filter((e) => e[1]), slow = d.filter((e) => e[1] && find(e[0]) && e[2] > pace(find(e[0])!) * 1.5).length, miss = new Map<string, number>();
    for (const e of d) if (!e[1]) for (const c of byId.get(e[0])?.themes ?? '') miss.set(c, (miss.get(c) ?? 0) + 1);
    const worst = [...miss].sort((a, b) => b[1] - a[1])[0];
    screen('list', () => `<section class="op-today"><h2>Meta de hoje feita</h2><p>${plural(streak(), 'dia seguido', 'dias seguidos')} com a meta. ${d.length > ok.length ? 'Os que você errou voltam a partir de amanhã.' : 'Nenhum erro hoje.'}</p>
      <dl><div><dt>Acertos</dt><dd>${ok.length} de ${d.length}</dd></div><div><dt>Tempo médio</dt><dd>${secs(d.reduce((s, e) => s + e[2], 0) / d.length)}</dd></div>${slow ? `<div><dt>Certos, mas lentos</dt><dd>${slow}</dd></div>` : ''}${worst ? `<div><dt>Tema mais errado</dt><dd>${THEMES.get(worst[0])!.name}</dd></div>` : ''}<div><dt>Rating</dt><dd>${Math.round(data.rating)}</dd></div></dl>
      ${btn('exit', 'Concluir', 'primary')}${btn('more', 'Continuar treinando')}</section>`, { exit: home, more: run });
  }

  // ---------- eventos ----------
  el.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-op]'); if (b) actions.get(b.dataset.op!)?.(b.dataset.arg ?? ''); });
  addEventListener('keydown', (e) => {
    if (!kept || !primary || (e.key !== 'Enter' && e.key !== ' ') || (e.target as HTMLElement).closest('button, input, textarea, summary, dialog')) return;
    e.preventDefault();
    primary();
  });

  return {
    get active() { return !!kept; },
    get canStep() { return canStep; },
    userMove(from: Square, to: Square, promotion?: Code[1]) { if (onMove) onMove(from, to, promotion as Piece | undefined); else host.reject(from); },
    refresh() { if (kept) draw(); },
    open() {
      if (kept) return;
      kept = host.snapshot();
      data = { ...empty(), ...(host.store.get<Data>('taticas') ?? {}) };
      root.classList.add('op');
      el.hidden = false;
      home();
      const my = token;
      void Promise.all([puzzles().then((l) => { list = l; byId = new Map(l.map((p) => [p.id, p])); }), learnNeeds().catch(() => {})]).then(() => { if (kept && my === token) draw(); });
    },
    close() {
      if (!kept) return;
      const g = kept;
      token++;
      clearInterval(clock);
      kept = onMove = primary = undefined;
      root.classList.remove('op', 'op-list', 'op-steps');
      el.hidden = true;
      el.replaceChildren();
      host.restore(g);
    },
  };
}
