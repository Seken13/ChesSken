import { Chess, DEFAULT_POSITION, type Move, type Square } from 'chess.js';
import type { Mark } from './board';
import { COURSES, lineKey, nameOf, reach, search, share, type Line, type Named } from './book';
import { forSide, type Rated } from './evalbar';
import type { Saved } from './game';
import { winPct } from './review';
import type { Code, Color, Kind } from './pieces';

/** O que o treino precisa do resto do app. */
export interface Host {
  moves(): string[];
  fens(): string[];
  ply(): number;
  turn(): Color;
  /** Mostra uma posição de uma vez. */
  show(moves: string[], ply?: number, start?: string): void;
  /** Anda pelos lances já jogados. */
  step(by: number): void;
  /** Barra de avaliação e o motor por trás dela. */
  bar: { readonly on: boolean; toggle(): void; sync(): void; rate(fen: string): Promise<Rated>; think(fen: string): Promise<string[]> };
  /** Joga um lance com animação e som. */
  play(san: string): Move | undefined;
  resolve(san: string): Move | undefined;
  commit(from: Square, to: Square, promotion?: Kind): void;
  reject(from: Square): void;
  undo(): void;
  /** Joga o próximo pré-lance da fila, se houver; se não valer na posição, cancela todos. */
  premove(): void;
  /** Cancela a fila de pré-lances. */
  unqueue(): void;
  orient(c: Color): void;
  mark(m: Mark[]): void;
  wrong(): void;
  text(san: string, color: Color): string;
  /** Troca as letras das peças dentro de um texto corrido para a notação escolhida. */
  prose(text: string): string;
  snapshot(): Saved & { flipped: boolean };
  restore(s: Saved & { flipped: boolean }): void;
  store: { get<T>(k: string): T | null; set(k: string, v: unknown): void };
}

interface Rep { id: string; name: string; color: Color; about?: string; lines: Line[]; own?: boolean }
interface Progress { level: number; due: number; seen: number; missed: number; /** Último dia treinado. */ last?: number }
interface Data { active: string[]; own: Rep[]; progress: Record<string, Progress>; days: number[];
  /** Linhas já vistas em Aprender, com o dia. Entram no treino mesmo sem nota. */
  seen?: Record<string, number> }
interface Item { rep: Rep; line: Line; mode: 'learn' | 'quiz'; repeat?: boolean; whole?: boolean;
  /** Já valeu nota; erros e lances contados antes de recomeçar. */
  graded?: boolean; errs?: number; counted?: Set<number> }

/** Dias até a próxima revisão, por nível. */
const GAPS = [0, 1, 3, 7, 14, 30, 60, 120];
const today = () => { const d = new Date(); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const idOf = (rep: Rep, line: Line) => `${rep.color}:${lineKey(line)}`;
const GREEN = '#5aa02c', AMBER = '#f2a01f', RED = '#d9483b', BLUE = '#3f7fc4';

export function createOpenings(el: HTMLElement, host: Host) {
  const root = document.documentElement;
  let data: Data = { active: [], own: [], progress: {}, days: [] };
  let kept: ReturnType<Host['snapshot']> | undefined;
  let draw: () => void = () => {};
  let onMove: ((from: Square, to: Square, promotion?: Kind) => void) | undefined;
  let only: '' | 'main' | 'err' = '', way: 'learn' | 'train' = 'learn', origin: '' | 'errs' = '';
  const opened = new Set<string>();
  let onStep: (() => void) | undefined, onAhead: (() => void) | undefined;
  /** Cor de quem espera a resposta do adversário e já pode deixar pré-lances. */
  let waiting: Color | undefined;
  let canStep = false, token = 0, query = '', primary: (() => void) | undefined;
  const actions = new Map<string, (arg: string) => void>();

  const load = () => { data = migrate({ ...data, ...(host.store.get<Data>('aberturas') ?? {}) }); };
  /** A Italiana virou parte do repertório completo de 1.e4. */
  const migrate = (d: Data): Data => ({ ...d, active: [...new Set(d.active.map((id) => (id === 'italiana' ? 'e4' : id)))] });
  const save = () => host.store.set('aberturas', data);
  const reps = (): Rep[] => [...COURSES.filter((c) => data.active.includes(c.id)), ...data.own];
  const prog = (r: Rep, l: Line): Progress | undefined => data.progress[idOf(r, l)];
  const viewed = (r: Rep, l: Line) => !!data.seen?.[idOf(r, l)];
  /** Pode ir para o treino: já foi vista em Aprender ou já foi treinada. */
  const known = (r: Rep, l: Line) => !!prog(r, l) || viewed(r, l);
  const isDue = (r: Rep, l: Line) => { const p = prog(r, l); return p ? p.due <= today() : viewed(r, l); };
  const dueItems = (list = reps()): Item[] => list.flatMap((rep) => rep.lines.filter((l) => isDue(rep, l)).map((line) => ({ rep, line, mode: 'quiz' as const })));
  const newItems = (list = reps()): Item[] => list.flatMap((rep) => rep.lines.filter((l) => !known(rep, l)).map((line) => ({ rep, line, mode: 'learn' as const }))).sort((a, b) => rank(b) - rank(a));
  /** As próprias linhas primeiro; depois, o que mais aparece nas partidas. */
  const rank = (i: Item) => (i.rep.own ? 1000 : reach(i.line));
  /** Treino: o mais comum primeiro; o que já foi treinado há pouco cede a vez. */
  function common10(rep: Rep, lines: Line[]): Item[] {
    const score = (l: Line) => { const p = prog(rep, l), days = !p ? 4 : p.last === undefined ? 3 : Math.min(7, today() - p.last); return ((rep.own ? 1 : reach(l)) + 0.02) * (days || 0.001) * (p?.level === 1 ? 1.5 : 1); };
    return [...lines].sort((a, b) => score(b) - score(a)).slice(0, 10).map((line) => ({ rep, line, mode: 'quiz' as const }));
  }
  /** Erro que vale chamar de comum: 3 em cada 100 ou mais. Sem dados suficientes, vale o do repertório. */
  const frequent = (l: Line) => l.err !== undefined && (share(l, l.err) ?? 100) >= 3;
  function shuffled<T>(a: T[]): T[] { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; }
  /** Fica ligado, em qualquer linha e modo, até a pessoa desligar. */
  const showErrs = () => !!host.store.get<boolean>('erros');
  const isErr = (l: Line) => l.err !== undefined;
  const tag = (l: Line) => (isErr(l) ? `<i class="op-err">${l.mild ? 'Imprecisão' : 'Erro'}</i>` : '');
  /** "26 em cada 100 jogam isso" no lance do adversário. */
  const often = (l: Line, ply: number) => { const n = share(l, ply); return n === undefined ? '' : n < 1 ? 'Menos de 1 em cada 100 joga isso.' : `${n} em cada 100 ${n === 1 ? 'joga' : 'jogam'} isso.`; };
  const streak = () => { let d = today(), n = 0; const s = new Set(data.days); if (!s.has(d)) d--; while (s.has(d--)) n++; return n; };

  /** Lances numerados, na notação escolhida nos ajustes. */
  const sans = (moves: string[], from = 0) => moves.map((m, i) => (i < from ? '' : `<span class="mv">${i % 2 ? (i === from && from ? `${(i + 1) / 2}…` : '') : `${i / 2 + 1}.`}${host.text(m, i % 2 ? 'b' : 'w')}</span> `)).join('');
  const btn = (action: string, label: string, cls = 'secondary', arg = '') => `<button class="${cls}" data-op="${action}" data-arg="${esc(arg)}">${label}</button>`;
  const icon = (action: string, label: string, d: string) => `<button class="icon" data-op="${action}" aria-label="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg></button>`;
  const back = (action: string, title: string) => `<div class="op-head"><button class="icon" data-op="${action}" aria-label="Voltar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><h2>${title}</h2></div>`;
  const words = (s: string) => host.prose(esc(s));
  const dot = (c: Color) => `<i class="side ${c}" title="${c === 'w' ? 'Brancas' : 'Pretas'}"></i>`;

  const barBtn = () => `<button class="icon op-bars" data-op="bar" aria-pressed="${host.bar.on}" aria-label="Barra de avaliação" title="Barra de avaliação (B)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4h6v16H9zM9 13h6"/></svg></button>`;
  /** Quanto o erro da linha mudou a avaliação, do lado de quem treina. Preenchido quando o motor responde. */
  const swing = (line: Line, color: Color) => {
    const e = line.err, f = host.fens();
    return !host.bar.on || e === undefined || f.length <= e ? '' : `<span class="op-ev" data-ev="${color}|${e ? f[e - 1] : DEFAULT_POSITION}|${f.at(-1)}"></span>`;
  };
  function fillEvals() {
    for (const s of el.querySelectorAll<HTMLElement>('[data-ev]')) {
      const [c, a, b] = s.dataset.ev!.split('|');
      Promise.all([host.bar.rate(a), host.bar.rate(b)]).then(([x, y]) => { s.textContent = `Para você: ${forSide(x, c as Color)} antes do erro, ${forSide(y, c as Color)} agora.`; }, () => {});
    }
  }

  /** Troca de tela: `list` ocupa tudo no celular; `board` mostra o tabuleiro com o painel embaixo. */
  function screen(kind: 'list' | 'board', view: () => string, acts: Record<string, (arg: string) => void>, steps = false) {
    token++;
    onMove = primary = onStep = onAhead = waiting = undefined;
    canStep = steps;
    root.classList.toggle('op-list', kind === 'list');
    root.classList.toggle('op-steps', steps);
    actions.clear();
    for (const [k, f] of Object.entries(acts)) actions.set(k, f);
    actions.set('bar', () => { host.bar.toggle(); draw(); });
    draw = () => { el.innerHTML = view(); fillEvals(); };
    draw();
    host.bar.sync();
    el.scrollTop = 0;
  }

  // ---------- início ----------
  function home() {
    origin = '';
    host.show([]);
    host.orient('w');
    screen('list', () => {
      const due = dueItems().length, fresh = newItems().length, mine = reps(), n = streak();
      const next = Math.min(...Object.values(data.progress).map((p) => p.due).filter((d) => d > today()));
      const wait = next - today();
      const card = !mine.length ? `<h2>Monte seu repertório</h2><p>Escolha abaixo uma abertura para as brancas e uma para as pretas. Aprenda poucas linhas por dia e o ChesSken traz cada uma de volta na hora certa.</p>`
        : `<h2>${due ? `${plural(due, 'linha', 'linhas')} para treinar hoje` : 'Treino em dia'}</h2>
          <p>${data.days.includes(today()) ? 'Treino de hoje feito. ' : ''}${n ? `${plural(n, 'dia seguido', 'dias seguidos')}. ` : ''}${!due && Number.isFinite(wait) ? `Próxima revisão ${wait === 1 ? 'amanhã' : `em ${wait} dias`}.` : ''}</p>
          ${due ? btn('review', 'Treinar agora', 'primary') : ''}${fresh ? btn('learn', 'Aprender linha nova', due ? 'secondary' : 'primary') : ''}`;
      const found = query ? search(query) : [];
      return `<section class="op-today">${card}</section>
        ${mine.length ? `<h3>Meu repertório</h3>${mine.map((r) => {
          const done = r.lines.filter((l) => known(r, l)).length, d = r.lines.filter((l) => isDue(r, l)).length;
          return `<button class="op-row" data-op="rep" data-arg="${r.id}">${dot(r.color)}<span><b>${esc(r.name)}</b><small>${done} de ${plural(r.lines.length, 'linha aprendida', 'linhas aprendidas')}</small></span>${d ? `<em>${d}</em>` : ''}</button>`;
        }).join('')}` : ''}
        ${mine.some((r) => r.lines.some(isErr)) ? `<button class="op-row op-errs" data-op="errs"><i class="op-err">Erros</i><span><b>Erros comuns dos adversários</b><small>${mine.reduce((n, r) => n + r.lines.filter(frequent).length, 0)} nas suas aberturas e defesas</small></span></button>` : ''}
        <h3>Repertórios prontos</h3>
        ${COURSES.filter((c) => !data.active.includes(c.id)).map((c) => `<button class="op-row" data-op="preview" data-arg="${c.id}">${dot(c.color)}<span><b>${c.name}</b><small>${words(c.about)}</small></span></button>`).join('') || '<p class="op-note">Você já adicionou todos.</p>'}
        <h3>Sua própria linha</h3>
        <div class="op-two">${btn('build', 'Jogar no tabuleiro: brancas', 'secondary', 'w')}${btn('build', 'Jogar no tabuleiro: pretas', 'secondary', 'b')}</div>
        <label class="op-search">Buscar entre 3.864 aberturas<input id="op-q" type="search" autocomplete="off" placeholder="Siciliana, Najdorf, B90…" value="${esc(query)}"></label>
        <div id="op-found">${results(found)}</div>
        <details id="op-backup"><summary>Guardar ou levar meu progresso</summary><p>O progresso fica só neste navegador. Copie este texto para guardar ou levar a outro aparelho, ou cole um texto salvo e restaure.</p>
          <textarea id="op-data" aria-label="Meu progresso">${esc(JSON.stringify(data))}</textarea><div class="op-two">${btn('copy', 'Copiar')}${btn('restore', 'Restaurar')}</div></details>`;
    }, {
      review: () => session(dueItems()),
      learn: () => session(newItems().slice(0, 1)),
      errs: () => errorList(),
      rep: (id) => detail(id),
      preview: (id) => detail(id),
      build: (c) => build(c as Color),
      found: (i) => viewNamed(search(query)[+i]),
      copy: () => {
        const t = el.querySelector<HTMLTextAreaElement>('#op-data')!, b = el.querySelector('[data-op=copy]')!;
        t.select();
        const say = (s: string) => { b.textContent = s; };
        try { navigator.clipboard.writeText(t.value).then(() => say('Copiado'), () => say('Use Ctrl+C')); } catch { say('Use Ctrl+C'); }
      },
      restore: () => {
        const b = el.querySelector('[data-op=restore]')!;
        try {
          const d = JSON.parse(el.querySelector<HTMLTextAreaElement>('#op-data')!.value) as Data;
          const okReps = Array.isArray(d.own) && d.own.every((r) => typeof r.id === 'string' && typeof r.name === 'string' && /^[wb]$/.test(r.color) && Array.isArray(r.lines) && r.lines.every((l) => typeof l.name === 'string' && Array.isArray(l.moves) && l.moves.every((m) => /^[\w=+#-]{2,8}$/.test(m))));
          if (!okReps || !Array.isArray(d.active) || !Array.isArray(d.days) || typeof d.progress !== 'object' || !d.progress) throw 0;
          data = migrate({ active: d.active, own: d.own, progress: d.progress, days: d.days, seen: d.seen && typeof d.seen === 'object' ? d.seen : {} });
          save();
          home();
        } catch { b.textContent = 'Texto inválido'; }
      },
    });
  }
  const results = (found: Named[]) => (query && !found.length ? '<p class="op-note">Nada encontrado. Tente o nome em inglês ou o código, como B90.</p>'
    : found.map((o, i) => `<button class="op-row" data-op="found" data-arg="${i}"><span><b>${esc(o.name)}</b><small>${o.eco} · ${sans(o.moves)}</small></span></button>`).join(''));

  // ---------- um repertório ----------
  function detail(id: string) {
    origin = '';
    const rep: Rep | undefined = reps().find((r) => r.id === id) ?? COURSES.find((c) => c.id === id);
    if (!rep) { home(); return; }
    const added = () => rep.own || data.active.includes(rep.id);
    host.orient(rep.color);
    host.show(common(rep));
    let sure = false;
    const errs = rep.lines.some(isErr), pick = () => (only && errs ? rep.lines.filter((l) => isErr(l) === (only === 'err')) : rep.lines);
    screen('list', () => {
      const shown = pick(), due = shown.filter((l) => isDue(rep, l)).length, fresh = shown.filter((l) => !known(rep, l)).length, ready = shown.length - fresh, bad = rep.lines.filter(frequent).length;
      const row = (l: Line) => {
        const p = prog(rep, l), wait = p ? p.due - today() : 0, k = l.key ?? 0, f = l.key === undefined ? '' : often(l, k);
        return `<button class="op-row" data-op="line" data-arg="${rep.lines.indexOf(l)}"><span><b>${tag(l)}${words(l.name)}</b><small>${sans(l.moves.slice(0, k ? k + 1 : 12), k > 5 ? k - 3 : 0)}${f ? `<br>${f}` : ''}</small></span><span class="op-lv" aria-label="Nível ${p?.level ?? 0} de 7">${p ? (wait > 0 ? `${wait} d` : 'hoje') : viewed(rep, l) ? 'vista' : 'nova'}<u style="--l:${(p?.level ?? 0) / 7}"></u></span></button>`;
      };
      const act = (a: string, name: string, note: string, n = 0) => `<button class="op-row" data-op="${a}"><span><b>${name}</b><small>${note}</small></span>${n ? `<em>${n}</em>` : ''}</button>`;
      const groups = [...new Set(rep.lines.map((l) => l.section ?? ''))];
      return `${back('home', `${dot(rep.color)}${esc(rep.name)}`)}
        ${rep.about ? `<p class="op-note">${words(rep.about)}</p>` : ''}
        ${added() ? `<div class="op-filter op-way" role="group" aria-label="Aprender ou treinar"><button data-op="way" data-arg="learn" aria-pressed="${way === 'learn'}">Aprender</button><button data-op="way" data-arg="train" aria-pressed="${way === 'train'}">Treinar</button></div>
          ${bad ? `<button class="op-row op-switch" data-op="trap" aria-pressed="${showErrs()}"><span><b>Mostrar os erros comuns dele</b><small>Vale em Aprender e Treinar, até você desligar</small></span><i></i></button>` : ''}
          <section class="op-today op-ways">${way === 'learn' ? `<p>Veja a linha com setas e a ideia de cada lance, no seu ritmo. Nada vale nota.</p>${fresh ? btn('learn', 'Aprender a próxima linha', 'primary') : btn('way', 'Tudo visto: ir treinar', 'primary', 'train')}${ready && fresh ? `<p>${ready} de ${shown.length} já vistas.</p>` : ''}`
            : `<p>De cabeça, sem setas. Peça dica se travar; o que errar, você repete.</p>${ready ? btn('common', shown.some(reach) ? 'Treinar o que mais acontece' : 'Treinar as linhas', 'primary') : `${btn('way', 'Aprender uma linha primeiro', 'primary', 'learn')}${btn('common', 'Treinar mesmo assim')}`}
          ${due ? act('review', 'Revisar', `${plural(due, 'linha', 'linhas')} no dia de treinar`, due) : ''}${bad ? act('punish', 'Punir os erros dele', `${plural(bad, 'erro comum', 'erros comuns')}: ache a resposta sozinho`) : ''}${ready > 1 ? act('all', 'Tudo misturado', `${ready} linhas aprendidas, em ordem sorteada`) : ''}`}</section>` : btn('add', 'Adicionar ao meu repertório', 'primary')}
        ${errs ? `<div class="op-filter" role="group" aria-label="Mostrar">${[['', 'Tudo'], ['main', 'Linhas'], ['err', 'Erros']].map(([k, n]) => `<button data-op="only" data-arg="${k}" aria-pressed="${only === k}">${n}</button>`).join('')}</div>` : `<h3>${plural(rep.lines.length, 'linha', 'linhas')}</h3>`}
        ${groups.map((g) => {
          const ls = shown.filter((l) => (l.section ?? '') === g);
          return !ls.length ? '' : !g ? ls.map(row).join('') : `<details class="op-sec" data-sec="${esc(rep.id + g)}"${opened.has(rep.id + g) ? ' open' : ''}><summary><b>${words(g)}</b><small>${ls.filter((l) => known(rep, l)).length} de ${ls.length}</small></summary>${added() ? btn(way === 'learn' ? 'learn' : 'common', way === 'learn' ? 'Aprender esta variante' : 'Treinar esta variante', 'secondary', g) : ''}${ls.map(row).join('')}</details>`;
        }).join('')}
        ${errs ? '<p class="op-note op-src">Frequências de 50 mil partidas do Lichess entre jogadores abaixo de 1600 lá, próximo do seu nível.</p>' : ''}
        ${added() ? btn('remove', sure ? 'Confirmar: remover do repertório' : 'Remover do meu repertório', 'op-quiet') : ''}`;
    }, {
      home,
      add: () => { data.active.push(rep.id); save(); draw(); },
      only: (k) => { only = k as typeof only; draw(); },
      review: () => session(dueItems([{ ...rep, lines: pick() }])),
      trap: () => { host.store.set('erros', !showErrs()); draw(); },
      way: (w) => { way = w as typeof way; draw(); },
      // Aprender segue pelas linhas ainda não vistas; numa variante já toda vista, mostra de novo.
      learn: (g) => { const ls = pick().filter((l) => !g || l.section === g), q = newItems([{ ...rep, lines: ls }]); session(q.length ? q : ls.map((line) => ({ rep, line, mode: 'learn' as const })), 'keep'); },
      punish: () => { const go = () => common10(rep, rep.lines.filter(frequent)).map((i) => ({ ...i, whole: true })); session(go(), go); },
      common: (g) => { const go = () => { const ls = pick().filter((l) => !g || l.section === g), ok = ls.filter((l) => known(rep, l)); return common10(rep, ok.length ? ok : ls); }; session(go(), go); },
      // Sorteadas e desde o primeiro lance: como na partida, não se sabe qual variante vem.
      all: () => session(shuffled(pick().filter((l) => known(rep, l))).map((line) => ({ rep, line, mode: 'quiz' as const, whole: true })), 'keep'),
      line: (i) => view(rep, rep.lines[+i], added()),
      remove: () => {
        if (!sure) { sure = true; draw(); return; }
        data.active = data.active.filter((x) => x !== rep.id);
        data.own = data.own.filter((x) => x.id !== rep.id);
        save();
        home();
      },
    });
  }
  /** Todos os erros comuns das aberturas e defesas do jogador, do mais ao menos frequente em cada variante. */
  function errorList() {
    host.show([]); host.orient('w');
    origin = 'errs';
    const all = reps().map((rep) => ({ rep, lines: rep.lines.filter(frequent).sort((a, b) => (share(b, b.err!) ?? 0) - (share(a, a.err!) ?? 0)) })).filter((x) => x.lines.length);
    const items = (mode: 'learn' | 'quiz') => all.flatMap(({ rep, lines }) => lines.map((line) => ({ rep, line, mode, whole: true })));
    const flat = all.flatMap(({ rep, lines }) => lines.map((line) => ({ rep, line })));
    screen('list', () => {
      const seen = flat.filter(({ rep, line }) => known(rep, line)).length;
      const row = ({ rep, line: l }: { rep: Rep; line: Line }) => { const p = prog(rep, l); return `<button class="op-row" data-op="line" data-arg="${flat.findIndex((x) => x.line === l)}"><span><b>${tag(l)}${words(l.name)}</b><small>${sans(l.moves.slice(0, l.err! + 1), Math.max(0, l.err! - 3))}<br>${often(l, l.err!) || 'Raro no seu nível, mas acontece nesta variante.'}</small></span><span class="op-lv">${p ? `nível ${p.level}` : viewed(rep, l) ? 'vista' : 'nova'}<u style="--l:${(p?.level ?? 0) / 7}"></u></span></button>`; };
      return `${back('home', 'Erros comuns')}<p class="op-note">Os erros que jogadores do seu nível mais cometem contra as suas aberturas e defesas, com a resposta certa. ${seen} de ${flat.length} já vistos.</p>
        <section class="op-today op-ways"><div class="op-two">${btn('learn', 'Aprender', seen < flat.length ? 'primary' : 'secondary')}${btn('train', 'Treinar', seen < flat.length ? 'secondary' : 'primary')}</div></section>
        ${all.map(({ rep, lines }) => `<h3>${dot(rep.color)} ${esc(rep.name)}</h3>${[...new Set(lines.map((l) => l.section ?? ''))].map((g) => { const ls = lines.filter((l) => (l.section ?? '') === g); return `<details class="op-sec" data-sec="${esc(`errs${rep.id}${g}`)}"${opened.has(`errs${rep.id}${g}`) ? ' open' : ''}><summary><b>${words(g) || 'Erros'}</b><small>${plural(ls.length, 'erro', 'erros')}</small></summary>${ls.map((line) => row({ rep, line })).join('')}</details>`; }).join('')}`).join('')}
        <p class="op-note op-src">Frequências de 50 mil partidas do Lichess entre jogadores abaixo de 1600 lá, próximo do seu nível.</p>`;
    }, {
      home,
      line: (i) => { const x = flat[+i]; view(x.rep, x.line, true, x.line.err! + 1); },
      learn: () => { const q = items('learn'), n = q.filter((x) => !known(x.rep, x.line)); session(n.length ? n : q, 'keep'); },
      train: () => { const go = () => { const q = items('quiz'), ok = q.filter((x) => known(x.rep, x.line)); return shuffled(ok.length > 2 ? ok : q).slice(0, 10); }; session(go(), go); },
    });
    origin = 'errs';
  }
  /** Lances comuns a todas as linhas: a posição que apresenta a abertura. */
  function common(rep: Rep) {
    const first = rep.lines[0]?.moves ?? [];
    let n = 0;
    while (n < first.length - 1 && rep.lines.every((l) => l.moves[n] === first[n])) n++;
    return first.slice(0, Math.max(n, 1));
  }

  // ---------- ver uma linha ----------
  function view(rep: Rep, line: Line, added: boolean, start = 0) {
    host.orient(rep.color);
    host.show(line.moves, start);
    /** O que mais o adversário pode jogar aqui, segundo o repertório. */
    const others = (p: number) => {
      if (p % 2 !== (rep.color === 'w' ? 1 : 0)) return [];
      const here = line.moves.slice(0, p).join(' '), seen = new Map<string, Line>();
      for (const l of rep.lines) {
        const m = l.moves[p];
        if (!m || m === line.moves[p] || l.moves.slice(0, p).join(' ') !== here) continue;
        // Entre as linhas com o mesmo lance, fica a que o tem como assunto.
        if (!seen.has(m) || l.key === p) seen.set(m, l);
      }
      return [...seen].sort((a, b) => (share(b[1], p) ?? 0) - (share(a[1], p) ?? 0));
    };
    screen('board', () => {
      const p = host.ply();
      const his = p > 0 && (p % 2 === 1) !== (rep.color === 'w'), alt = others(p);
      return `${back('rep', words(line.name)).replace('</div>', `${barBtn()}</div>`)}<p class="op-say">${p ? `<b>${line.err === p - 1 ? tag(line) : ''}${sans(line.moves.slice(0, p), p - 1)}</b>${words(line.notes?.[p - 1] ?? '')} ${his ? often(line, p - 1) : ''}${swing(line, rep.color)}` : 'Use as setas para ver os lances.'}</p>
        ${alt.length ? `<div class="op-alt"><small>${line.moves[p] ? 'E se ele jogar outra coisa?' : 'Ele pode responder:'}</small>${alt.map(([m, l]) => `<button data-op="alt" data-arg="${rep.lines.indexOf(l)}" class="${l.err === p ? 'bad' : ''}" ${l.err === p ? 'title="É um erro: veja como aproveitar"' : ''}>${sans([...line.moves.slice(0, p), m], p)}${l.err === p ? '?' : ''}</button>`).join('')}</div>` : ''}
        <div class="op-two">${added ? btn('study', 'Aprender', known(rep, line) ? 'secondary' : 'primary') + btn('train', 'Treinar', known(rep, line) ? 'primary' : 'secondary') : btn('add', 'Adicionar ao repertório', 'primary')}${rep.own ? btn('drop', 'Excluir linha') : ''}</div>`;
    }, {
      rep: () => (origin === 'errs' ? errorList() : detail(rep.id)),
      alt: (i) => view(rep, rep.lines[+i], added, host.ply() + 1),
      add: () => { data.active.push(rep.id); save(); view(rep, line, true); },
      train: () => session([{ rep, line, mode: 'quiz', whole: true }]),
      study: () => session([{ rep, line, mode: 'learn' }]),
      drop: () => {
        rep.lines = rep.lines.filter((l) => l !== line);
        delete data.progress[idOf(rep, line)];
        if (!rep.lines.length) data.own = data.own.filter((r) => r !== rep);
        save();
        if (rep.lines.length) detail(rep.id); else home();
      },
    }, true);
    onMove = (from) => host.reject(from);
  }

  function viewNamed(o: Named) {
    host.orient('w');
    host.show(o.moves);
    screen('board', () => `${back('home', esc(o.name))}<p class="op-say">Para qual lado você quer treinar? Você também pode continuar a linha no tabuleiro.</p>
      <div class="op-two">${btn('go', 'Brancas', 'primary', 'w')}${btn('go', 'Pretas', 'primary', 'b')}</div>`, {
      home, go: (c) => build(c as Color, o.moves),
    }, true);
    onMove = (from) => host.reject(from);
  }

  // ---------- criar uma linha ----------
  function build(color: Color, start: string[] = []) {
    host.orient(color);
    host.show(start);
    screen('board', () => {
      const n = host.moves().length, clash = n ? conflict(color, host.moves()) : '';
      return `${back('home', `Linha de ${color === 'w' ? 'brancas' : 'pretas'}`)}
        <p class="op-say">${n ? `<b>${esc(nameOf(host.fens()) || 'Linha própria')}</b>` : ''}${clash || 'Jogue os lances dos dois lados no tabuleiro e salve quando terminar.'}</p>
        <div class="op-two">${btn('save', 'Salvar linha', 'primary')}${btn('undo', 'Desfazer lance')}</div>`;
    }, {
      home,
      undo: () => { host.undo(); draw(); },
      save: () => {
        const moves = host.moves().slice(0, host.ply());
        if (moves.length < 2) return;
        const id = `own-${color}`, name = nameOf(host.fens()) || 'Linha própria';
        let rep = data.own.find((r) => r.id === id);
        if (!rep) data.own.push(rep = { id, color, name: `Minhas linhas de ${color === 'w' ? 'brancas' : 'pretas'}`, lines: [], own: true });
        if (!rep.lines.some((l) => l.moves.join(' ') === moves.join(' '))) rep.lines.push({ name, moves });
        save();
        detail(id);
      },
    }, true);
    onMove = (from, to, promotion) => { host.commit(from, to, promotion); draw(); };
  }
  /** Avisa se o repertório já responde outra coisa numa posição desta linha. */
  function conflict(color: Color, moves: string[]) {
    for (let i = color === 'w' ? 0 : 1; i < moves.length; i += 2) {
      for (const r of reps()) if (r.color === color) for (const l of r.lines) {
        if (l.moves[i] && l.moves[i] !== moves[i] && l.moves.slice(0, i).join() === moves.slice(0, i).join()) return `Atenção: em "${esc(r.name)}" você joga ${sans(l.moves.slice(0, i + 1), i)} aqui.`;
      }
    }
    return '';
  }

  // ---------- treino ----------
  /** `order`: 'near' junta linhas parecidas; 'keep' respeita a ordem; uma função respeita a ordem e traz o próximo lote. */
  function session(queue: Item[], order: 'near' | 'keep' | (() => Item[]) = 'near') {
    if (!queue.length) { home(); return; }
    // Linhas parecidas em sequência: assim só se repete o trecho que muda.
    const items = order !== 'near' ? [...queue] : [...queue].sort((a, b) => a.rep.id.localeCompare(b.rep.id) || a.line.moves.join(' ').localeCompare(b.line.moves.join(' ')));
    const times: { ms: number; label: string }[] = [];
    let at = 0, right = 0, lines = 0;
    const from = items[0].rep.id;

    function run() {
      const it = items[at], { rep } = it, main = it.line, mine = (i: number) => (i % 2 ? 'b' : 'w') === rep.color;
      // A linha em uso: a principal ou o desvio de um erro do adversário.
      let line = main, moves = main.moves, branch = -1, reach = 0, paused = false, hintOn = false, replies = false;
      // A partir daqui os lances são do motor, não da linha.
      let base = Infinity, over = false;
      const seen = new Set<string>();
      /** Erros comuns do adversário no lance `p` da linha principal, do mais ao menos frequente. */
      const traps = (p: number): Line[] => {
        if (p >= main.moves.length || mine(p)) return [];
        const here = main.moves.slice(0, p).join(' '), m = new Map<string, Line>();
        for (const l of rep.lines) if (l.err === p && frequent(l) && l.moves[p] !== main.moves[p] && l.moves.slice(0, p).join(' ') === here && !m.has(l.moves[p])) m.set(l.moves[p], l);
        return [...m.values()].sort((a, b) => (share(b, p) ?? 0) - (share(a, p) ?? 0));
      };
      const trapped = main.moves.reduce((n, _, p) => n + traps(p).length, 0), on = showErrs;
      const counted = it.counted ??= new Set<number>(), tip = () => host.moves().length;
      /** O que o adversário pode jogar na posição da tela, com os erros ligados: a linha e os erros comuns. */
      const options = (): { san: string; err?: Line }[] | undefined => {
        const p = host.ply();
        if (!on() || !canStep || (branch >= 0 && p > branch)) return;
        const bad = traps(p);
        return bad.length ? [{ san: main.moves[p] }, ...bad.map((err) => ({ san: err.moves[p], err }))] : undefined;
      };
      const arrows = (o: { san: string; err?: Line }[]) => o.flatMap((f) => { const m = host.resolve(f.san); return m ? [{ from: m.from, to: m.to, color: f.err || main.err === host.ply() ? RED : BLUE }] : []; }).reverse();
      const asking = (o: { san: string; err?: Line }[]) => {
        const i = host.ply(), often1 = o.map(({ err }) => { const n = err && share(err, i); return n === undefined ? '' : `${sans([...main.moves.slice(0, i), err!.moves[i]], i).trim()}: ${n < 1 ? 'menos de 1' : n} em cada 100`; }).filter(Boolean).join('; ');
        return `<b>O que ele pode jogar?</b><span class="op-long">Faça o lance dele: vermelho é erro comum, azul segue a linha.${often1 ? ` ${often1}.` : ''}</span>`;
      };
      let marks: Mark[] = [], peek = false, ended = '', kept0: [number, number] = [0, 0];
      const branchDone = new Set<string>();
      const mark = (m: Mark[]) => { marks = m; host.mark(m); };
      let misses = 0, slips = 0, errors = it.errs ?? 0, helped = 0, since = 0, awaiting = false, say = '', done = false;
      let prefix = 0;
      const prev = items[at - 1];
      if (it.mode === 'quiz' && !it.whole && prev?.rep === rep && prev.line !== line) while (moves[prefix] && moves[prefix] === prev.line.moves[prefix]) prefix++;
      host.orient(rep.color);
      host.show(moves.slice(0, prefix));

      screen('board', () => {
        const ply = host.ply(), fork = options();
        const title = it.mode === 'learn' ? 'Aprender' : it.repeat ? 'Mais uma vez' : 'Treinar de cabeça';
        // De memória, o nome não entrega que vem um erro: na partida ninguém avisa.
        const name = it.mode === 'quiz' && branch < 0 && !done && !it.graded && rep.lines.some(isErr) ? rep.name : line.name;
        return `<div class="op-head"><button class="icon" data-op="quit" aria-label="Sair do treino"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button><h2>${words(name)}</h2>${barBtn()}<small>${it.mode === 'learn' ? 'Aprender' : `${at + 1} de ${items.length}`}</small></div>
          <div class="op-line"><div class="op-bar"><i style="width:${(ply / moves.length) * 100}%"></i></div>${trapped ? `<button class="op-trap" data-op="trap" aria-pressed="${on()}">Erros<span class="op-long"> comuns</span> dele: ${on() ? 'ligado' : 'desligado'}</button>` : `<small>${it.mode === 'learn' ? 'Sem erros comuns nesta linha' : 'Treino'}</small>`}</div>
          <p class="op-say" role="status">${fork ? asking(fork) : hintOn ? '<b>Erros ligados</b>Volte com ← para ver os dos lances anteriores, ou siga em frente.' : peek && ply < tip() ? `<b>${ply ? sans(moves.slice(0, ply), ply - 1) : 'Início da linha'}</b>${ply ? words(line.notes?.[ply - 1] ?? '') : ''} ${mine(ply) ? 'Se quiser, jogue daqui de novo.' : ''}` : say || `<b>${title}</b>${esc(rep.name)}`}${it.mode === 'learn' || done || ply > (line.err ?? 0) + 1 ? swing(line, rep.color) : ''}</p>
          ${done && !peek && !over ? `<div class="op-alt"><button data-op="more">Jogar mais<span class="op-long"> alguns lances</span></button></div>` : ''}
          ${fork ? `<div class="op-alt">${fork.map((f, k) => `<button data-op="pick" data-arg="${k}" class="${f.err ? 'bad' : ''}">${sans([...main.moves.slice(0, ply), f.san], ply).trim()}${f.err ? (f.err.mild ? '?!' : '?') : ''}${seen.has(f.san) ? ' ✓' : ''}${replies && (f.err ?? main).moves[ply + 1] ? ` → <u>${sans((f.err ?? main).moves.slice(0, ply + 2), ply + 1).trim()}</u>` : ''}</button>`).join('')}</div>` : ''}
          <div class="op-two">${icon('prev', 'Lance anterior', 'M15 5l-7 7 7 7')}${icon('fwd', 'Próximo lance', 'M9 5l7 7-7 7')}${done && slips && it.mode === 'quiz' && branch < 0 ? '' : icon('redo', done ? 'Repetir' : 'Recomeçar', 'M5 12a7 7 0 1 0 2.5-5.4M5 4v4h4')}${fork ? btn('hint', 'Dica') : ''}${branch >= 0 ? (!done && !fork && it.mode === 'quiz' ? btn('hint', 'Dica') + btn('main', 'Voltar') : btn('main', 'Voltar à linha', done ? 'primary' : 'secondary')) : done && it.mode === 'learn' ? btn('skip', 'Treinar') + btn('next', at + 1 < items.length ? 'Próxima linha' : 'Concluir', 'primary') : done && slips ? btn('next', at + 1 < items.length ? 'Seguir' : 'Resultado') + btn('redo', 'Repetir', 'primary') : done ? btn('next', at + 1 < items.length ? 'Continuar' : 'Ver resultado', 'primary') : it.mode === 'learn' ? btn('skip', 'Treinar') : fork ? '' : btn('hint', ['Dica', 'Outra dica', 'Mostrar'][helped] ?? 'Mostrar')}</div>`;
      }, {
        quit: () => (lines ? summary() : leaveSession()),
        prev: () => host.step(-1), fwd: () => host.step(1),
        // Quantas vezes quiser: a nota da linha é só a da primeira vez.
        // Liga e desliga sem sair da posição.
        trap: () => {
          host.store.set('erros', !on());
          onStep?.();
          hintOn = on() && !options() && main.moves.slice(0, branch < 0 ? host.ply() : branch).some((_, p) => traps(p).length);
          draw();
        },
        more: () => { if (done && !over) more(); },
        pick: (k) => { const o = options(); if (o) take(o[+k]); },
        main: () => leave(),
        redo: () => { if (branch >= 0) { const l = line, p = branch; host.show(l.moves.slice(0, p)); enter(l, p); return; } items[at] = { ...it, whole: true, errs: it.graded ? 0 : errors }; run(); },
        skip: () => { items[at] = { rep, line: main, mode: 'quiz', whole: true }; run(); },
        hint: () => {
          // Na vez dele: qual é a minha resposta a cada lance que ele pode fazer.
          if (options()) { replies = true; draw(); return; }
          if (awaiting && host.ply() < tip()) host.step(tip() - host.ply());
          const m = host.resolve(moves[host.ply()]);
          if (!awaiting || !m) return;
          if (!errors && !it.graded) errors = 1;
          slips = slips || 1;
          // Na linha de um erro, a dica já mostra o melhor lance e o porquê.
          if (branch >= 0 && host.ply() < base) {
            const k = host.ply();
            mark([{ from: m.from, to: m.to, color: GREEN }]);
            helped = 2;
            say = `<b>Seu melhor lance: ${sans(moves.slice(0, k + 1), k)}</b>${words(line.notes?.[k] ?? '')}`;
            draw();
            return;
          }
          // Três dicas: a ideia em palavras, a peça e, por fim, o lance.
          const idea = host.ply() < base ? line.notes?.[host.ply()] : undefined;
          if (!helped) { if (idea) say = `<b>A ideia</b>${words(idea)}`; helped = idea ? 1 : 2; if (!idea) mark([{ from: m.from, to: m.from, color: AMBER }]); }
          else if (helped === 1) { mark([{ from: m.from, to: m.from, color: AMBER }]); helped = 2; }
          else mark([{ from: m.from, to: m.to, color: AMBER }]);
          draw();
        },
        next,
      });
      const my = token;
      const later = (f: () => void, ms: number) => setTimeout(() => { if (my === token) f(); }, ms);
      onStep = () => {
        peek = host.ply() < tip(); hintOn = replies = false;
        const o = options();
        if (o) { host.mark(arrows(o)); return; }
        // Parado na vez dele e os erros foram desligados: a linha segue sozinha.
        if (paused && !peek) { paused = false; marks = []; host.mark([]); step(); return; }
        host.mark(peek ? [] : marks);
      };
      // Avançar no fim, aprendendo, joga o lance da seta.
      onAhead = () => { const o = options(); if (o) { take(o[0]); return; } const m = awaiting && it.mode === 'learn' && host.resolve(moves[host.ply()]); if (m) good(m.from, m.to, m.promotion as Kind | undefined); };

      const step = () => {
        const i = host.ply();
        if (i >= moves.length) { finish(); return; }
        if (!mine(i)) {
          canStep = true;
          const o = options();
          if (o) { waiting = undefined; host.unqueue(); paused = true; awaiting = false; mark(arrows(o)); draw(); return; }
          canStep = false;
          waiting = rep.color;
          later(() => { host.play(moves[i]); draw(); step(); }, i === prefix ? 500 : 380);
          return;
        }
        waiting = undefined;
        awaiting = canStep = true;
        misses = 0;
        helped = 0;
        since = performance.now();
        if (it.mode === 'learn') guide(); else if (i >= base) say = `${say.includes('também serve') ? say : ''}<b>Sua vez</b>Ache um bom lance.`;
        draw();
        host.premove();
      };
      /** Escolha feita na vez do adversário, no fim ou voltando a um lance anterior. */
      function take(f: { san: string; err?: Line }) {
        const p = host.ply();
        if (f.err) { if (branch < 0) { reach = tip(); kept0 = [errors, slips]; } enter(f.err, p); return; }
        if (branch >= 0) { resume(p); if (p < tip()) { host.step(1); return; } }
        if (p < tip()) { host.step(1); return; }
        const m = host.resolve(f.san);
        if (!m) return;
        paused = peek = canStep = replies = false; marks = [];
        host.commit(m.from, m.to, m.promotion as Kind | undefined);
        draw();
        step();
      }
      /** Entra no erro `l` a partir do lance `p`, que está na tela. */
      function enter(l: Line, p: number) {
        const m = host.resolve(l.moves[p]);
        if (!m) return;
        branch = p; line = l; moves = l.moves; seen.add(l.moves[p]);
        errors = slips = 0;
        base = Infinity; over = hintOn = replies = paused = peek = awaiting = done = canStep = false; primary = undefined; marks = [];
        host.commit(m.from, m.to, m.promotion as Kind | undefined);
        draw();
        step();
      }
      /** Volta do erro para a linha, com tudo o que já tinha sido jogado nela e a tela no lance `p`. */
      function resume(p: number) {
        branch = -1; line = main; moves = main.moves; base = Infinity; [errors, slips] = kept0;
        over = paused = peek = awaiting = done = false; primary = undefined; marks = [];
        const played = moves.slice(0, reach);
        host.show(played);
        if (ended && reach >= main.moves.length) { done = canStep = true; say = ended; primary = next; draw(); } else step();
        if (on() && p < reach) { host.show(played, p); onStep!(); draw(); }
      }
      function leave() { if (branch >= 0) resume(branch); }
      /** Depois do fim da linha: mais quatro lances seus, com o motor escolhendo as respostas. */
      function more() {
        if (host.ply() < tip()) host.step(tip() - host.ply());
        base = Math.min(base, tip());
        say = '<b>Continuando a partida</b>O motor joga do outro lado.';
        plan(4);
      }
      function plan(n: number) {
        awaiting = done = peek = canStep = false; primary = undefined; marks = [];
        waiting = rep.color;
        draw();
        const fen = host.fens().at(-1)!;
        host.bar.think(fen).then((pv) => {
          if (my !== token) return;
          const c = new Chess(fen), out = host.moves();
          let k = out.length, left = n;
          for (const u of pv) { if (!left) break; out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); if (mine(k++)) left--; }
          moves = out;
          step();
        }, () => { if (my === token) { over = true; finish(); } });
      }
      /** Na continuação vale qualquer lance bom: compara com o do motor. */
      function judge(from: Square, to: Square, promotion: Kind | undefined, i: number) {
        const here = host.fens().at(-1)!, mv = new Chess(here), best = new Chess(here), side = rep.color === 'w' ? 1 : -1;
        const san = mv.move({ from, to, promotion }).san, shown = sans([...moves.slice(0, i), san], i).trim();
        best.move(moves[i]);
        awaiting = canStep = false;
        say = '<b>Conferindo com o motor…</b>'; draw();
        Promise.all([host.bar.rate(mv.fen()), host.bar.rate(best.fen())]).then(([a, b]) => {
          if (my !== token) return;
          const loss = (winPct(b.cp * side) - winPct(a.cp * side));
          if (loss < 5) {
            const rest = moves.slice(i + 1).filter((_, k) => mine(i + 1 + k)).length;
            say = `<b>${shown} também serve</b>`;
            host.commit(from, to, promotion);
            moves = host.moves();
            if (rest) plan(rest); else finish();
            return;
          }
          host.wrong();
          awaiting = canStep = true;
          if (it.mode === 'learn') guide();
          say = `<b>${shown} perde ${Math.round(loss)} pontos de chance</b>${it.mode === 'learn' ? 'Siga a seta verde ou tente outro.' : 'Tente de novo ou peça a dica.'}`;
          draw();
        }, () => { if (my === token) { awaiting = canStep = true; say = '<b>Não consegui conferir</b>Tente de novo.'; draw(); } });
      }
      const guide = () => {
        const i = host.ply(), m = host.resolve(moves[i]);
        if (m) mark([{ from: m.from, to: m.to, color: GREEN }]);
        const go = `ogue ${sans(moves.slice(0, i + 1), i)}`, note = i >= base ? 'É o melhor para o motor; outro lance bom também vale.' : words(line.notes?.[i] ?? '');
        const his = i && i < base ? words(line.notes?.[i - 1] ?? '') : '';
        say = line.err === i - 1 ? `<b>${tag(line)}Ele jogou ${sans(moves.slice(0, i), i - 1)}· j${go}</b><span class="op-why"><b>Por que é erro</b>${his} <span class="op-long">${often(line, i - 1)}</span></span><span class="op-why"><b>Como aproveitar</b>${note}</span>`
          : `<b>J${go}</b>${note}${his ? ` <span class="op-his">Ele jogou ${sans(moves.slice(0, i), i - 1).trim()}: ${his}</span>` : ''}`;
      };
      onMove = (from, to, promotion) => {
        const o = options();
        if (o) { const f = o.find((x) => { const m = host.resolve(x.san); return m?.from === from && m.to === to; }); if (f) take(f); else host.reject(from); return; }
        const i = host.ply(), m = host.resolve(moves[i]);
        if (!(awaiting || paused || done) || !m || !mine(i)) { host.reject(from); return; }
        if (m.from === from && m.to === to && (m.promotion ?? undefined) === promotion) { good(from, to, promotion); return; }
        peek = false;
        host.reject(from);
        if (i >= base) { if (host.ply() < tip()) host.step(tip() - host.ply()); else judge(from, to, promotion, i); return; }
        const same = reps().some((r) => r.color === rep.color && r.lines.some((l) => { if (l.moves.slice(0, i).join() !== moves.slice(0, i).join() || !l.moves[i]) return false; const o = host.resolve(l.moves[i]); return o?.from === from && o.to === to; }));
        if (same) { say = '<b>Também é seu, mas não aqui</b>Esse lance é de outra linha do seu repertório.'; if (it.mode === 'learn') guide(); draw(); return; }
        if (it.mode === 'learn') { host.wrong(); guide(); draw(); return; }
        offLine(from, to, promotion, i, m);
      };
      /** No treino, lance fora da linha: se é tão bom quanto o dela, avisa e não conta erro; se é ruim, diz quanto custa. */
      function offLine(from: Square, to: Square, promotion: Kind | undefined, i: number, m: Move) {
        const here = i ? host.fens().at(-1)! : DEFAULT_POSITION, mv = new Chess(here), ln = new Chess(here), side = rep.color === 'w' ? 1 : -1, was = awaiting;
        const shown = sans([...moves.slice(0, i), mv.move({ from, to, promotion }).san], i).trim();
        ln.move(m.san);
        const wrong = (loss?: number) => {
          host.wrong(); misses++; slips++;
          if (!it.graded) errors++;
          say = `<b>${shown} ${loss ? `perde ${loss} pontos de chance` : 'não é o lance'}</b>${misses > 1 ? 'Tente quantas vezes quiser. Se travar, use a dica.' : 'Tente de novo.'}`;
        };
        awaiting = canStep = false;
        say = '<b>Conferindo…</b>'; draw();
        const back = () => { awaiting = was; canStep = true; draw(); };
        Promise.all([host.bar.rate(mv.fen()), host.bar.rate(ln.fen())]).then(([a, b]) => {
          if (my !== token) return;
          const loss = Math.round(winPct(b.cp * side) - winPct(a.cp * side));
          if (loss < 5) say = `<b>${shown} também é bom</b>Não conta como erro, mas nesta linha você joga outro. Procure.`; else wrong(loss);
          back();
        }, () => { if (my === token) { wrong(); back(); } });
      }
      /** Lance certo, no fim da linha ou voltando de um lance anterior. */
      function good(from: Square, to: Square, promotion?: Kind) {
        const i = host.ply();
        awaiting = done = peek = canStep = paused = hintOn = replies = false;
        primary = undefined; marks = [];
        if (it.mode === 'quiz' && i < base && !counted.has(i)) { counted.add(i); times.push({ ms: performance.now() - since, label: `${Math.floor(i / 2) + 1}${i % 2 ? '…' : '.'} ${host.text(moves[i], rep.color)}` }); if (!misses && !helped) right++; }
        host.commit(from, to, promotion);
        const note = line.notes?.[i];
        say = it.mode === 'quiz' && line.err === i - 1 && !misses && !helped ? `<b>${line.mild ? 'Imprecisão aproveitada' : 'Erro aproveitado'}</b>${words(line.notes?.[i - 1] ?? '')} ${words(note ?? '')}`
          : it.mode === 'quiz' && note ? `<b>${sans(moves.slice(0, i + 1), i)}</b>${words(note)}` : it.mode === 'learn' ? say : '<b>Certo</b>';
        draw();
        step();
      }

      function finish() {
        waiting = undefined; host.unqueue();
        done = canStep = true;
        if (base < Infinity) {
          over ||= new Chess(host.fens().at(-1)!).isGameOver();
          say = over ? '<b>Não há mais lances</b>A continuação termina aqui.' : '<b>Continuação feita</b>Jogue mais alguns ou siga o treino.';
          primary = branch >= 0 ? leave : next;
          draw();
          return;
        }
        if (branch >= 0) {
          const e = line.err!;
          if (it.mode === 'learn') markSeen(line); else if (!branchDone.has(e + line.name)) { branchDone.add(e + line.name); grade(); }
          say = `<b>${it.mode === 'quiz' && slips ? 'Quase: repita este erro' : 'Erro aproveitado'}</b><span class="op-why"><b>Por que ${sans(moves.slice(0, e + 1), e).trim()} é erro</b>${words(line.notes?.[e] ?? '')}</span><span class="op-why"><b>O que fazer</b>${sans(moves.slice(0, e + 2), e + 1).trim()}: ${words(line.notes?.[e + 1] ?? '')} ${words(line.notes?.[(line.base ?? moves.length) - 1] ?? '')}</span>`;
          primary = leave;
          draw();
          return;
        }
        if (it.mode === 'learn') {
          markSeen(main);
          say = '<b>Linha vista</b>Repita quantas vezes quiser. Quando a ideia estiver clara, treine de cabeça.' + (trapped && !on() ? ` Ou ligue os erros comuns: há ${trapped} nesta linha.` : '');
        } else if (it.graded) {
          // Repetição na hora: acertou tudo, sai da fila do fim do treino.
          const k = items.findIndex((x, n) => n > at && x.repeat && x.line === main);
          if (!slips && k > 0) items.splice(k, 1);
          say = slips ? '<b>Ainda não</b>Repita até sair sem erro.' : '<b>Agora sim</b>Linha inteira sem erro. Repita quantas vezes quiser.';
        }
        else {
          it.graded = true;
          if (!it.repeat) grade();
          if (errors) { items.push({ rep, line, mode: 'quiz', repeat: true, whole: true }); say = `<b>Linha completa</b>${line.err === undefined ? '' : `O erro dele era ${sans(moves.slice(0, line.err + 1), line.err).trim()}. ${words(line.notes?.[line.err] ?? '')} `}Você errou ou pediu dica: repita agora, ou ela volta no fim do treino.`; } else say = `<b>Linha perfeita</b>${it.repeat ? 'Agora sim.' : `Volta em ${plural(data.progress[idOf(rep, line)].due - today(), 'dia', 'dias')}.`}`;
        }
        ended = say;
        primary = it.mode === 'quiz' && slips ? () => actions.get('redo')?.('') : next;
        draw();
      }
      function markSeen(l: Line) { (data.seen ??= {})[idOf(rep, l)] = today(); save(); }
      function grade() {
        const k = idOf(rep, line), p = data.progress[k] ?? { level: 0, due: 0, seen: 0, missed: 0 };
        // Treinar antes da hora não adianta o calendário; errar sempre traz a linha de volta.
        delete data.seen?.[k];
        const early = p.level > 0 && p.due > today();
        const level = errors ? 1 : early ? p.level : Math.min(GAPS.length - 1, p.level + 1);
        data.progress[k] = { level, due: !errors && early ? p.due : today() + GAPS[level], seen: p.seen + 1, missed: p.missed + (errors ? 1 : 0), last: today() };
        if (!data.days.includes(today())) data.days.push(today());
        lines++;
        save();
      }
      if (mine(prefix)) step(); else later(step, 0);
    }

    function next() { at++; if (at < items.length) run(); else if (!lines) leaveSession(); else summary(); }
    const leaveSession = () => { if (origin === 'errs') { errorList(); return; } const r = reps().find((x) => x.id === from); if (r) detail(from); else home(); };

    function summary() {
      const avg = times.reduce((s, t) => s + t.ms, 0) / (times.length || 1), slow = [...times].sort((a, b) => b.ms - a.ms)[0];
      const more = dueItems().length, fresh = newItems().length;
      screen('list', () => `<section class="op-today"><h2>Treino concluído</h2><p>${plural(lines, 'linha treinada', 'linhas treinadas')}. ${plural(streak(), 'dia seguido', 'dias seguidos')}.</p>
        <dl><div><dt>Lances de primeira</dt><dd>${times.length ? Math.round((right / times.length) * 100) : 100}%</dd></div><div><dt>Tempo médio</dt><dd>${(avg / 1000).toFixed(1).replace('.', ',')} s</dd></div>${slow ? `<div><dt>Lance mais lento</dt><dd>${slow.label}<small>${(slow.ms / 1000).toFixed(1).replace('.', ',')} s</small></dd></div>` : ''}</dl>
        ${typeof order === 'function' ? btn('batch', 'Treinar as próximas', 'primary') : more ? btn('review', `Revisar mais ${more}`, 'primary') : fresh ? btn('learn', 'Aprender outra linha', 'primary') : ''}${btn('home', 'Voltar ao repertório')}</section>`, {
        home: leaveSession, batch: () => session((order as () => Item[])(), order), review: () => session(dueItems()), learn: () => session(newItems().slice(0, 1)),
      });
    }
    run();
  }

  // ---------- eventos ----------
  el.addEventListener('toggle', (e) => {
    const d = e.target as HTMLDetailsElement;
    if (d.dataset.sec) { if (d.open) opened.add(d.dataset.sec); else opened.delete(d.dataset.sec); }
  }, true);
  el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-op]');
    if (b) actions.get(b.dataset.op!)?.(b.dataset.arg ?? '');
  });
  el.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.id !== 'op-q') return;
    query = t.value;
    el.querySelector('#op-found')!.innerHTML = results(search(query));
  });
  addEventListener('keydown', (e) => {
    if (!kept || !primary || (e.key !== 'Enter' && e.key !== ' ') || (e.target as HTMLElement).closest('button, input, textarea, summary, dialog')) return;
    e.preventDefault();
    primary();
  });

  return {
    /** Situação de hoje, para a rotina: aberturas antes das táticas. */
    today() { if (!kept) load(); return { due: dueItems().length, has: reps().length > 0, done: data.days.includes(today()) }; },
    get active() { return !!kept; },
    get canStep() { return canStep; },
    get waiting() { return waiting; },
    /** O tabuleiro só aceita peças quando alguma tela espera um lance. */
    userMove(from: Square, to: Square, promotion?: Code[1]) { if (onMove) onMove(from, to, promotion as Kind | undefined); else host.reject(from); },
    /** Depois de navegar com as setas ou trocar a notação. */
    refresh() { if (kept) { onStep?.(); draw(); } },
    /** Seta para a frente quando já se está no último lance. */
    ahead() { onAhead?.(); },
    open() {
      if (kept) return;
      kept = host.snapshot();
      load();
      root.classList.add('op');
      el.hidden = false;
      home();
    },
    close() {
      if (!kept) return;
      const g = kept;
      token++;
      kept = onMove = primary = onStep = onAhead = waiting = undefined;
      root.classList.remove('op', 'op-list', 'op-steps');
      el.hidden = true;
      el.replaceChildren();
      host.restore(g);
    },
  };
}
