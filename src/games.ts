import { Chess, type Square } from 'chess.js';
import * as db from './db';
import { Engine } from './engine';
import { blocks, byKind, byPhase, KINDS, offBook, openings, pace, trend, used, verdict, type Group, type Hit } from './insights';
import type { Host } from './openings';
import { analyse, fetchGames, guessPlayer, readGames, VERSION, winPct, type Played } from './review';
import type { Code, Kind as Piece } from './pieces';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const TYPE: Record<string, string> = { rapida: 'Rápida', blitz: 'Blitz', bullet: 'Bullet', diaria: 'Diária' };
const RED = '#d9483b', GREEN = '#5aa02c', AMBER = '#f2a01f';
const pct = (n: number) => `${Math.round(n)}%`, dec = (n: number) => n.toFixed(1).replace('.', ',');

export function createGames(el: HTMLElement, host: Host, notify: (text: string) => void) {
  const root = document.documentElement;
  let games: Played[] = [], ready: Promise<void> | undefined, saved = true;
  let kept: ReturnType<Host['snapshot']> | undefined;
  let draw: () => void = () => {};
  let onMove: ((from: Square, to: Square, promotion?: Piece) => void) | undefined;
  let canStep = false, token = 0, type = '', at: 'home' | 'other' = 'home', note = '', busy = '';
  let engines: Engine[] = [], running = false, stop = false, probe: Engine | undefined;
  const actions = new Map<string, (arg: string) => void>();
  const conf = () => host.store.get<{ user: string; count?: number; /** Última busca completa. */ last?: { user: string; want: number; at: number } }>('partidas') ?? { user: '' };
  /** A primeira carga traz a base (500); depois, cada busca traz tudo o que foi jogado desde a última. */
  const based = () => { const c = conf(); return !!c.last && c.last.user === c.user.toLowerCase() && c.last.want >= (c.count ?? 500); };
  const done = (g: Played) => g.v === VERSION && !!g.slips;

  const load = () => (ready ??= (async () => { saved = await db.canSave(); games = (await db.allGames()).sort((a, b) => b.date - a.date); })());
  const btn = (a: string, label: string, cls = 'secondary', arg = '') => `<button class="${cls}" data-op="${a}" data-arg="${esc(arg)}">${label}</button>`;
  const back = (a: string, title: string) => `<div class="op-head"><button class="icon" data-op="${a}" aria-label="Voltar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><h2>${title}</h2></div>`;
  const move = (ply: number, san: string) => `<span class="mv">${(ply >> 1) + 1}${ply % 2 ? '…' : '.'}${host.text(san, ply % 2 ? 'b' : 'w')}</span>`;
  const day = (g: Played) => (g.date ? new Date(g.date).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '');
  const fens = (g: Played, ply: number) => { const c = new Chess(); for (const s of g.sans.slice(0, ply)) c.move(s); return c.fen(); };
  const cache = new Map<string, string>();
  const fenOf = (h: Hit) => { const k = `${h.g.id}#${h.s.ply}`; let f = cache.get(k); if (!f) cache.set(k, f = fens(h.g, h.s.ply)); return f; };

  function screen(kind: 'list' | 'board', view: () => string, acts: Record<string, (arg: string) => void>, steps = false) {
    token++;
    onMove = undefined; canStep = steps; at = 'other';
    root.classList.toggle('op-list', kind === 'list');
    root.classList.toggle('op-steps', steps);
    actions.clear();
    for (const [k, f] of Object.entries(acts)) actions.set(k, f);
    draw = () => { el.innerHTML = view(); };
    draw();
    el.scrollTop = 0;
  }

  // ---------- entrada de partidas ----------
  async function add(list: Played[]) {
    const have = new Set(games.map((g) => g.id)), fresh = list.filter((g) => !have.has(g.id) && have.add(g.id));
    games = [...fresh, ...games].sort((a, b) => b.date - a.date);
    try { await db.putGames(fresh); } catch { saved = false; }
    return fresh.length;
  }
  async function pull() {
    const user = el.querySelector<HTMLInputElement>('#g-user')?.value.trim() || conf().user, want = +(el.querySelector<HTMLSelectElement>('#g-want')?.value ?? conf().count ?? 500);
    if (!user || busy) { note = user ? note : 'Escreva seu usuário do chess.com.'; repaint(); return; }
    const old = conf().last, since = old && old.user === user.toLowerCase() && old.want >= want ? old.at : 0, now = Date.now();
    host.store.set('partidas', { ...conf(), user, count: want });
    busy = 'Buscando suas partidas…'; note = ''; repaint();
    try {
      const { list, whole } = await fetchGames(user, since ? Infinity : want, since, (n) => { busy = `Buscando suas partidas… ${n}`; repaint(); }), n = await add(list);
      if (whole) host.store.set('partidas', { ...conf(), last: { user: user.toLowerCase(), want: Math.max(want, since ? old!.want : 0), at: now } });
      note = !list.length && !since ? 'Nenhuma partida encontrada para esse usuário.' : n ? `${plural(n, 'partida nova', 'partidas novas')}.` : 'Nenhuma partida nova desde a última busca.';
      if (!whole) note += ' O chess.com interrompeu a busca: tente de novo mais tarde para trazer o resto.';
    } catch (e) {
      note = (e as Error).message === '404' ? 'O chess.com não conhece esse usuário. Confira a escrita.'
        : 'Não consegui acessar o chess.com daqui. Se você está no link do claude.ai, ele bloqueia outros sites: use o arquivo do ChesSken no PC ou importe um arquivo de partidas abaixo. Se já está no arquivo do PC, tente de novo em alguns minutos.';
    }
    busy = '';
    repaint();
    void work();
  }
  async function take(files: FileList) {
    const texts = await Promise.all([...files].map((f) => f.text())), all = texts.join('\n\n');
    const user = el.querySelector<HTMLInputElement>('#g-user')?.value.trim() || conf().user || guessPlayer(all);
    try {
      let list = texts.flatMap((t) => readGames(t, user)), who = user;
      if (!list.length) { who = guessPlayer(all); list = who ? texts.flatMap((t) => readGames(t, who)) : []; }
      if (list.length) host.store.set('partidas', { ...conf(), user: who });
      const n = await add(list);
      note = list.length ? `${plural(n, 'partida nova', 'partidas novas')} de ${who}.` : 'Não achei partidas suas nesse arquivo. Confira o usuário.';
    } catch { note = 'Não consegui ler esse arquivo. Use um PGN ou a cópia de segurança do ChesSken.'; }
    repaint();
    void work();
  }

  // ---------- análise em segundo plano ----------
  const todo = () => games.filter((g) => !done(g));
  async function work() {
    if (running) return;
    running = true; stop = false;
    // Deixa um núcleo livre para a tela; no celular, menos, para não esquentar.
    const n = Math.max(1, Math.min(matchMedia('(pointer: coarse)').matches ? 3 : 8, (navigator.hardwareConcurrency || 2) - 1)), taken = new Set<Played>(), broken = new Set<Played>();
    const loop = async () => {
      const e = new Engine(); engines.push(e);
      for (;;) {
        const g = games.find((x) => !done(x) && !taken.has(x));
        if (!g || stop) break;
        taken.add(g);
        const copy = { ...g };
        try {
          if (!await analyse(copy, e, () => stop)) break;
          Object.assign(g, copy);
          await db.putGames([g]).catch(() => { saved = false; });
        } catch (err) {
          broken.add(g);
          if (broken.size > 2) { stop = true; note = `O motor de análise não abriu neste navegador (${esc(String((err as Error).message))}).`; }
        }
        speed.push(performance.now());
        later();
      }
      e.close();
    };
    if (todo().length) { speed = [performance.now()]; repaint(); await Promise.all(Array.from({ length: Math.min(n, todo().length) }, loop)); }
    engines = []; running = false;
    if (!stop && games.length && !todo().length && taken.size) notify('Análise das partidas pronta');
    repaint();
  }
  function halt() { stop = true; }
  // O relatório de 500 partidas não precisa ser refeito a cada partida analisada.
  let speed: number[] = [], timer = 0;
  function later() {
    if (timer) return;
    timer = window.setTimeout(() => { timer = 0; if (running) repaint(); }, 1500);
  }
  function left(n: number) {
    if (!running || speed.length < 6) return '';
    const from = speed[Math.max(0, speed.length - 40)], s = ((speed.at(-1)! - from) / (Math.min(40, speed.length) - 1)) * n / 1000;
    return s < 60 ? 'Falta menos de 1 minuto.' : `Faltam uns ${Math.ceil(s / 60)} minutos.`;
  }
  /** Atualiza a tela inicial sem apagar o que a pessoa está digitando ou abriu. */
  function repaint() {
    if (!kept || at !== 'home') return;
    const u = el.querySelector<HTMLInputElement>('#g-user'), typed = u?.value, focus = document.activeElement === u, open = [...el.querySelectorAll<HTMLDetailsElement>('details[open]')].map((d) => d.id), top = el.scrollTop;
    draw();
    const v = el.querySelector<HTMLInputElement>('#g-user');
    if (v && typed !== undefined) { v.value = typed; if (focus) v.focus(); }
    for (const id of open) { const d = el.querySelector<HTMLDetailsElement>(`#${id}`); if (d) d.open = true; }
    el.scrollTop = top;
  }

  // ---------- início ----------
  const shown = () => games.filter((g) => done(g) && (!type || g.type === type));
  const bar = (x: Group, max: number) => `<span class="g-bar" style="--raw:${(x.raw / max) * 100}%;--cost:${(x.cost / max) * 100}%"><i></i></span>`;
  function home() {
    host.show([]); host.orient('w');
    screen('list', () => {
      const c = conf(), rest = todo().length, ok = games.length - rest, list = shown(), kinds = byKind(list), max = Math.max(1, ...kinds.map((k) => k.raw));
      const real = kinds.filter((k) => k.hits.length >= 3), top = real[0], types = [...new Set(games.map((g) => g.type))];
      const form = `<div class="g-form"><label>Usuário do chess.com<input id="g-user" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(c.user)}"></label>
          ${based() ? '' : `<label>Últimas<select id="g-want">${[50, 100, 200, 500, 1000].map((n) => `<option value="${n}"${n === (c.count ?? 500) ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`}</div>
          ${based() ? '<p class="op-note">Traz tudo o que você jogou desde a última busca. A cada 50 partidas novas, um bloco novo aparece em Sua evolução.</p>' : ''}
        ${btn('pull', busy || (based() ? 'Buscar partidas novas' : 'Buscar minhas partidas'), based() ? 'secondary' : 'primary')}`;
      const extra = `<p class="op-note g-say" role="status">${note}</p>
        <details id="g-files"><summary>Importar um arquivo de partidas</summary><p>Funciona sem internet e também no link do claude.ai. Abaixe um mês de cada vez no chess.com e escolha o arquivo aqui.</p>
          ${monthLinks(c.user)}<label class="secondary g-file">Escolher arquivo<input id="g-file" type="file" accept=".pgn,.json,.txt" multiple></label></details>`;
      const progress = rest ? `<section class="op-today"><h2>${running ? 'Analisando' : 'Análise pausada'}: ${ok} de ${games.length}</h2><div class="op-bar"><i style="width:${(ok / games.length) * 100}%"></i></div>
          <p>${running ? `${left(rest)} Começa pelas mais recentes, e o resultado vai se formando abaixo.` : 'O que já foi analisado está guardado.'}</p>${running ? btn('halt', 'Pausar') : btn('work', 'Continuar análise', 'primary')}</section>` : '';
      if (!games.length) return `<section class="op-today"><h2>Descubra o que mais custa a você</h2><p>O ChesSken busca suas partidas, analisa com o Stockfish e ordena seus erros pelo custo real: quanto pioram sua chance de ganhar e quanto os adversários aproveitam.</p>${form}</section>${extra}`;
      return `${progress}
        ${types.length > 1 ? `<div class="op-filter" role="group" aria-label="Ritmo">${['', ...types].map((t) => `<button data-op="type" data-arg="${t}" aria-pressed="${type === t}">${t ? TYPE[t] ?? t : 'Todas'}</button>`).join('')}</div>` : ''}
        ${!list.length ? (rest ? '' : '<p class="op-note">Nenhuma partida analisada neste ritmo.</p>') : `
        ${top ? `<section class="op-today g-top"><p>Melhore primeiro</p><h2>${top.name}</h2><p>${why(top, list)}</p>${btn('train', 'Treinar esses erros', rest ? 'secondary' : 'primary', top.id)}</section>` : ''}
        <h3>O que mais custa a você</h3>
        <p class="op-note">Em ${plural(list.length, 'partida', 'partidas')}. A barra inteira é a gravidade; a parte cheia é o que os adversários aproveitaram. A ordem segue a parte cheia.${list.length < 20 ? ' Com menos de 20 partidas, veja como uma primeira ideia.' : ''}</p>
        ${kinds.map((k) => { const v = verdict(k, kinds), t = trend(k, list); return `<button class="op-row g-kind" data-op="kind" data-arg="${k.id}"><span><b>${k.name}</b><small><i class="g-tag ${v.id}">${v.label}</i>${plural(k.hits.length, 'vez', 'vezes')}, ${tally(k)}${t ? ` · ${t === 'melhor' ? 'melhorando' : 'piorando'}` : ''}</small>${bar(k, max)}</span></button>`; }).join('') || '<p class="op-note">Nenhum erro grande encontrado.</p>'}
        ${evolution(list)}${phases(list)}${clocks(list)}${book(list)}${opened(list)}
        <h3>Partidas</h3>${list.slice(0, 30).map((g) => { const w = [...g.slips!].sort((a, b) => b.loss * b.kept - a.loss * a.kept)[0]; return `<button class="op-row" data-op="game" data-arg="${games.indexOf(g)}"><i class="g-res ${g.score === 1 ? 'v' : g.score ? 'e' : 'd'}">${g.score === 1 ? 'V' : g.score ? 'E' : 'D'}</i><span><b>${esc(g.opp)} (${g.oppElo || '?'})</b><small>${day(g)} · ${TYPE[g.type] ?? g.type} · ${w ? `pior: ${move(w.ply, g.sans[w.ply])}` : 'sem erros grandes'}</small></span></button>`; }).join('')}`}
        <h3>Atualizar</h3>${form}${extra}
        <details id="g-data"><summary>Minha base de dados</summary><p>${saved ? `${plural(games.length, 'partida guardada', 'partidas guardadas')} neste navegador.` : 'Este navegador não deixou guardar as partidas: elas somem ao fechar.'} Guarde uma cópia para levar a outro aparelho; para restaurar, use "Escolher arquivo".</p>
          <div class="op-two">${btn('export', 'Guardar cópia')}${btn('wipe', wipe ? 'Confirmar: apagar tudo' : 'Apagar tudo')}</div></details>`;
    }, {
      pull: () => void pull(), work: () => void work(), halt,
      type: (t) => { type = t; repaint(); },
      kind: (id) => detail(id),
      train: (id) => { const k = byKind(shown()).find((x) => x.id === id); if (k) train(k); },
      game: (i) => { const g = games[+i], w = [...g.slips!].sort((a, b) => b.loss * b.kept - a.loss * a.kept)[0]; look(g, w?.ply ?? 0, home); },
      off: (i) => { const o = offs[+i]; look(o.games[0], o.ply, home, o.should); },
      export: () => void backup(),
      wipe: () => { if (!wipe) { wipe = true; repaint(); return; } wipe = false; halt(); games = []; note = 'Base apagada.'; host.store.set('partidas', { ...conf(), last: undefined }); void db.clearGames(); repaint(); },
    });
    at = 'home';
  }
  let wipe = false, offs: ReturnType<typeof offBook> = [];

  /** Nas chances perdidas não há o que o adversário aproveitar: conta se a chance voltou. */
  const missed = (id: string) => id === 'chance' || id === 'mateperdido';
  const tally = (k: Group) => { const n = k.hits.filter(used).length; return missed(k.id) ? `a chance não voltou em ${n}` : `aproveitado em ${n}`; };
  function why(k: Group, list: Played[]) {
    const hit = k.hits.filter(used).length, rate = Math.round((k.cost / k.raw) * 100);
    const lead = `Aconteceu ${plural(k.hits.length, 'vez', 'vezes')} em ${plural(list.length, 'partida', 'partidas')}.`, how = KINDS[k.id as keyof typeof KINDS].how;
    if (missed(k.id)) return `${lead} Em ${hit}, o adversário se salvou logo em seguida e a chance não voltou. ${how}`;
    return `${lead} ${hit === k.hits.length ? 'Os adversários aproveitaram todas' : `Os adversários aproveitaram ${hit}`}: ${rate}% do prejuízo ficou com você. ${how}`;
  }
  function monthLinks(user: string) {
    if (!user) return '<p>Escreva seu usuário acima para ver os links.</p>';
    const d = new Date();
    return `<p class="g-links">${[0, 1, 2].map((n) => { const m = new Date(d.getFullYear(), d.getMonth() - n, 1); return `<a href="https://api.chess.com/pub/player/${encodeURIComponent(user.toLowerCase())}/games/${m.getFullYear()}/${String(m.getMonth() + 1).padStart(2, '0')}/pgn" target="_blank" rel="noopener">${m.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</a>`; }).join('')}</p>`;
  }
  function evolution(list: Played[]) {
    const b = blocks(list), when = (t: number) => new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }), max = Math.max(1, ...b.map((x) => x.cost));
    if (b.length < 2) return '';
    const d = (b[0].cost / (b[1].cost || 1) - 1) * 100;
    return `<h3>Sua evolução</h3><p class="op-note">Custo dos seus erros por partida, em blocos de 50. Barra menor é melhor. ${Math.abs(d) < 10 ? 'O último bloco está parecido com o anterior.' : d < 0 ? `O último bloco custou ${Math.round(-d)}% menos que o anterior.` : `O último bloco custou ${Math.round(d)}% mais que o anterior.`}</p>
      ${b.slice(0, 10).map((x) => `<div class="op-row g-kind"><span><b>${when(x.from)} a ${when(x.to)}</b><small>${Math.round(x.cost)} pontos de chance por partida · ${pct(x.score * 100)} dos pontos</small><span class="g-bar" style="--raw:0%;--cost:${(x.cost / max) * 100}%"><i></i></span></span></div>`).join('')}`;
  }
  function phases(list: Played[]) {
    const p = byPhase(list), max = Math.max(1, ...p.map((x) => x.raw));
    return p.length ? `<h3>Em que fase</h3>${p.map((x) => `<div class="op-row g-kind"><span><b>${x.name}</b><small>${plural(x.hits.length, 'erro', 'erros')}, ${x.hits.filter(used).length} aproveitados</small>${bar(x, max)}</span></div>`).join('')}` : '';
  }
  function clocks(list: Played[]) {
    const n = pace(list), r = (k: keyof typeof n) => (n[k][1] / n[k][0]) * 100, rows: string[] = [];
    if (n.calm[0] < 40) return '';
    const base = r('calm');
    rows.push(`<div><dt>Pensando 4 s ou mais</dt><dd>${dec(base)}%</dd></div>`);
    if (n.fast[0] >= 30) rows.push(`<div><dt>Em menos de 4 s</dt><dd>${dec(r('fast'))}%</dd></div>`);
    if (n.low[0] >= 30) rows.push(`<div><dt>Com menos de 10% do relógio</dt><dd>${dec(r('low'))}%</dd></div>`);
    const say = n.low[0] >= 30 && r('low') > base * 1.5 ? 'O apuro no relógio aumenta seus erros: guarde tempo para o fim.' : n.fast[0] >= 30 && r('fast') > base * 1.3 ? 'Você erra mais quando joga rápido: use mais alguns segundos por lance.' : 'O ritmo não parece ser a causa principal dos seus erros.';
    return `<h3>Relógio</h3><p class="op-note">De cada 100 lances seus, quantos são erros. ${say}</p><dl class="g-dl">${rows.join('')}</dl>`;
  }
  function book(list: Played[]) {
    const active = (host.store.get<{ active?: string[] }>('aberturas')?.active ?? []).map((x) => (x === 'italiana' ? 'e4' : x));
    if (!active.length) return '<h3>Seu repertório nas partidas</h3><p class="op-note">Adicione seus repertórios na aba Aberturas para ver aqui onde você sai deles.</p>';
    offs = offBook(list, active).slice(0, 6);
    return `<h3>Seu repertório nas partidas</h3>${offs.length ? offs.map((o, i) => `<button class="op-row" data-op="off" data-arg="${i}"><i class="side ${o.games[0].color}"></i><span><b>Jogou ${move(o.ply, o.played)} · repertório: ${o.should.map((s) => move(o.ply, s)).join(' ou ')}</b><small>${plural(o.games.length, 'partida', 'partidas')}${o.loss / o.games.length >= 3 ? `, custou ${Math.round(o.loss / o.games.length)} pontos de chance em média` : ', sem prejuízo grande'}</small></span></button>`).join('') : '<p class="op-note">Você seguiu o repertório em todas estas partidas.</p>'}`;
  }
  function opened(list: Played[]) {
    const o = openings(list).slice(0, 6);
    return o.length ? `<h3>Aberturas que você joga</h3>${o.map((x) => `<div class="op-row"><i class="side ${x.color}"></i><span><b>${esc(x.name)}</b><small>${plural(x.games.length, 'partida', 'partidas')}, ${pct((x.score / x.games.length) * 100)} dos pontos · custo nos 12 primeiros lances: ${Math.round(x.cost / x.games.length)} por partida</small></span></div>`).join('')}` : '';
  }
  async function backup() {
    const text = JSON.stringify({ chessken: 1, user: conf().user, partidas: games }), b = el.querySelector('[data-op=export]')!;
    // No link do claude.ai a página só guarda arquivos pelo próprio visualizador.
    const viewer = (window as { claude?: { use(n: string): Promise<{ save(f: { filename: string; data: string }): Promise<unknown> } | null> } }).claude;
    if (viewer?.use) {
      b.textContent = 'Preparando…';
      try {
        const d = await viewer.use('downloads');
        if (d) await d.save({ filename: 'chessken-partidas.json', data: text }); else { await navigator.clipboard.writeText(text); note = 'Cópia na área de transferência: cole em um arquivo .txt para guardar.'; }
      } catch { note = 'A cópia não foi guardada.'; }
      repaint();
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = 'chessken-partidas.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // ---------- um tipo de erro ----------
  function detail(id: string) {
    const list = shown(), all = byKind(list), k = all.find((x) => x.id === id);
    if (!k) { home(); return; }
    const info = KINDS[k.id as keyof typeof KINDS], hits = [...k.hits].sort((a, b) => b.s.loss * b.s.kept - a.s.loss * a.s.kept), v = verdict(k, all);
    screen('list', () => `${back('home', k.name)}
      <p class="op-note">${info.what}</p><section class="op-today"><i class="g-tag ${v.id}">${v.label}</i><p>${why(k, list)}</p>
      ${v.id === 'depois' ? '<p>É grave, mas neste nível quase ninguém castiga. Cuide antes dos erros acima na lista.</p>' : ''}${btn('train', `Treinar ${plural(Math.min(10, hits.length), 'posição', 'posições')}`, 'primary')}</section>
      <h3>Onde aconteceu</h3>${hits.slice(0, 40).map((h, i) => `<button class="op-row" data-op="hit" data-arg="${i}"><span><b>${move(h.s.ply, h.g.sans[h.s.ply])} contra ${esc(h.g.opp)}</b><small>${day(h.g)} · −${h.s.loss} pontos de chance</small></span><i class="g-tag ${used(h) ? 'critico' : 'depois'}">${missed(k.id) ? (used(h) ? 'Perdida' : 'Voltou') : used(h) ? 'Aproveitou' : 'Escapou'}</i></button>`).join('')}`, {
      home, train: () => train(k), hit: (i) => look(hits[+i].g, hits[+i].s.ply, () => detail(id)),
    });
  }

  // ---------- rever no tabuleiro ----------
  function look(g: Played, start: number, exit: () => void, should?: string[]) {
    host.orient(g.color);
    host.show(g.sans, start);
    const paint = () => {
      const p = host.ply(), s = g.slips?.find((x) => x.ply === p), marks = [];
      const mine = s || (should && p === start) ? host.resolve(g.sans[p]) : undefined, best = s ? host.resolve(s.best) : should && p === start ? host.resolve(should[0]) : undefined;
      if (mine) marks.push({ from: mine.from, to: mine.to, color: RED });
      if (best) marks.push({ from: best.from, to: best.to, color: GREEN });
      host.mark(marks);
    };
    screen('board', () => {
      const p = host.ply(), s = g.slips?.find((x) => x.ply === p || x.ply === p - 1), next = g.slips?.find((x) => x.ply > p), w = g.win?.[p];
      setTimeout(paint);
      const text = should && p === start && !s ? `<b>Você jogou ${move(p, g.sans[p])}</b>No seu repertório: ${should.map((x) => move(p, x)).join(' ou ')}.`
        : s ? `<b>${move(s.ply, g.sans[s.ply])} · melhor era ${move(s.ply, s.best)}</b>${KINDS[s.kind].name}: menos ${s.loss} pontos de chance. ${outcome(g, s.ply)}` : `${w === undefined ? '' : `<b>Chance de vitória: ${w}%</b>`}${next ? 'Avance até o próximo erro.' : 'Sem mais erros grandes daqui em diante.'}`;
      return `${back('exit', `${g.score === 1 ? 'Vitória' : g.score ? 'Empate' : 'Derrota'} contra ${esc(g.opp)}`)}<p class="op-say">${text}</p>
        <div class="op-two">${next ? btn('jump', 'Próximo erro', 'primary', String(next.ply)) : ''}${g.url ? `<a class="secondary" href="${esc(g.url)}" target="_blank" rel="noopener">Ver no chess.com</a>` : ''}</div>`;
    }, { exit, jump: (p) => { host.show(g.sans, +p); draw(); } }, true);
    onMove = (from) => host.reject(from);
  }
  function outcome(g: Played, ply: number) {
    const s = g.slips!.find((x) => x.ply === ply)!, r = g.sans[ply + 1];
    if (!r) return g.score === 0 ? 'A partida acabou aí.' : '';
    if (missed(s.kind)) return used({ g, s }) ? 'O adversário se salvou no lance seguinte.' : 'O adversário errou de volta e a chance continuou.';
    return used({ g, s }) ? `O adversário aproveitou com ${move(ply + 1, r)}.` : `O adversário deixou passar${s.punish ? `: podia ter jogado ${move(ply + 1, s.punish)}` : ''}.`;
  }

  // ---------- treinar os próprios erros ----------
  function train(k: Group) {
    const items = [...k.hits].sort((a, b) => b.s.loss * b.s.kept - a.s.loss * a.s.kept).slice(0, 10);
    let i = 0, first = 0;
    const ask = () => {
      const { g, s } = items[i], fen = fenOf(items[i]);
      let miss = 0, done = false, thinking = false, say = `<b>Ache um lance melhor</b>Na partida você jogou ${move(s.ply, g.sans[s.ply])}.`;
      host.orient(g.color);
      host.show(g.sans.slice(0, s.ply));
      screen('board', () => `${back('exit', k.name)}<div class="op-bar"><i style="width:${(i / items.length) * 100}%"></i></div><p class="op-say" role="status">${say}</p>
        <div class="op-two">${done ? btn('next', i + 1 < items.length ? 'Próxima' : 'Ver resultado', 'primary') : btn('hint', 'Mostrar o melhor')}</div>`, {
        exit: () => detail(k.id),
        next: () => { if (++i < items.length) ask(); else end(); },
        hint: () => { if (!thinking) { miss = 2; show(); } },
      });
      const my = token, best = host.resolve(s.best)!;
      const show = () => { host.mark([{ from: best.from, to: best.to, color: AMBER }]); say = `<b>O melhor é ${move(s.ply, s.best)}</b>Jogue para continuar. ${KINDS[s.kind].how}`; draw(); };
      const right = (from: Square, to: Square, promotion: Piece | undefined, text: string) => {
        if (!miss) first++;
        done = true; host.commit(from, to, promotion); say = text; draw();
      };
      onMove = (from, to, promotion) => {
        if (done || thinking) { host.reject(from); return; }
        if (from === best.from && to === best.to && (best.promotion ?? undefined) === promotion) { right(from, to, promotion, `<b>Isso: ${move(s.ply, s.best)}</b>${KINDS[s.kind].how}`); return; }
        const c = new Chess(fen), m = c.move({ from, to, promotion });
        const wrong = () => { host.reject(from); host.wrong(); miss++; if (miss > 1) show(); else { say = `<b>${move(s.ply, m.san)} ainda não resolve</b>Tente de novo.`; draw(); } };
        if (m.san === g.sans[s.ply]) { wrong(); return; }
        // Outro lance também pode ser bom: o motor decide na hora.
        thinking = true; say = '<b>Conferindo com o motor…</b>'; draw(); host.reject(from);
        const before = g.win![s.ply];
        (c.isGameOver() ? Promise.resolve(c.isCheckmate() ? 100 : 50) : (probe ??= new Engine()).analyse(c.fen(), 200000).then((e) => 100 - winPct(e.cp))).then((w) => {
          if (my !== token) return;
          thinking = false;
          if (w >= before - 5) right(from, to, promotion, `<b>${move(s.ply, m.san)} também é bom</b>O motor prefere ${move(s.ply, s.best)}, mas a diferença é pequena.`); else wrong();
        }, () => { if (my === token) { thinking = false; wrong(); } });
      };
    };
    const end = () => screen('list', () => `<section class="op-today"><h2>Treino concluído</h2><p>${first} de ${items.length} de primeira. ${KINDS[k.id as keyof typeof KINDS].how}</p>${btn('again', 'Treinar de novo', 'primary')}${btn('home', 'Voltar às partidas')}</section>`, { home, again: () => train(k) });
    ask();
  }

  // ---------- eventos ----------
  el.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-op]'); if (b) actions.get(b.dataset.op!)?.(b.dataset.arg ?? ''); });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.target as HTMLElement).id === 'g-user') void pull(); });
  el.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.id === 'g-want') host.store.set('partidas', { ...conf(), count: +t.value });
    if (t.id === 'g-user') { host.store.set('partidas', { ...conf(), user: t.value.trim() }); setTimeout(repaint, 200); }
    if (t.id !== 'g-file' || !t.files?.length) return;
    const files = t.files;
    void (async () => {
      // A cópia de segurança traz as análises prontas.
      if (files.length === 1) try {
        const d = JSON.parse(await files[0].text()) as { chessken?: number; user?: string; partidas?: Played[] };
        if (d.chessken && Array.isArray(d.partidas)) {
          const ok = d.partidas.filter((g) => typeof g.id === 'string' && /^(https:\/\/.*)?$/.test(g.url) && /^[wb]$/.test(g.color) && Array.isArray(g.sans) && Array.isArray(g.clocks) && typeof g.opp === 'string' && typeof g.opening === 'string' && g.type in TYPE
            && Number.isFinite(g.oppElo) && valid(g.sans) && (!g.slips || (Array.isArray(g.slips) && Array.isArray(g.win) && g.slips.every((s) => s.kind in KINDS && (g.v !== VERSION || /^(abertura|meio|final)$/.test(s.phase)) && Number.isInteger(s.ply) && Number.isFinite(s.loss) && Number.isFinite(s.kept) && /^[\w=+#-]+$/.test(s.best) && (!s.punish || /^[\w=+#-]+$/.test(s.punish))))));
          if (d.user && !conf().user) host.store.set('partidas', { ...conf(), user: String(d.user) });
          note = `${plural(await add(ok), 'partida restaurada', 'partidas restauradas')}.`;
          repaint(); void work(); return;
        }
      } catch { /* não é a cópia: tenta como partidas */ }
      await take(files);
    })();
  });
  const valid = (sans: string[]) => { try { const c = new Chess(); for (const s of sans) c.move(s); return true; } catch { return false; } };

  return {
    get active() { return !!kept; },
    get canStep() { return canStep; },
    userMove(from: Square, to: Square, promotion?: Code[1]) { if (onMove) onMove(from, to, promotion as Piece | undefined); else host.reject(from); },
    refresh() { if (kept) { if (at === 'home') repaint(); else draw(); } },
    open() {
      if (kept) return;
      kept = host.snapshot();
      root.classList.add('op');
      el.hidden = false;
      home();
      void load().then(() => { repaint(); if (todo().length && !stop) void work(); });
    },
    close() {
      if (!kept) return;
      const g = kept;
      token++;
      kept = onMove = undefined;
      root.classList.remove('op', 'op-list', 'op-steps');
      el.hidden = true;
      el.replaceChildren();
      host.restore(g);
    },
  };
}
