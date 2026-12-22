import type { Saved } from './game';
import { choiceOf, DIGITAL, EVENTS, GROUPS, mine, playTake, takesOf, type Choices, type EventId } from './sound';

/** Uma posição pronta para provocar cada som no tabuleiro. */
const DRILLS: Record<EventId, [fen: string, hint: string]> = {
  peao: ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'Avance um peão.'],
  peca: ['rnbqkbnr/pppppppp/8/8/8/8/8/RNBQKBNR w KQkq - 0 1', 'Mova torre, bispo, cavalo, dama ou rei.'],
  captura: ['rnbqkbnr/ppp2ppp/8/3pp3/3PP3/8/PPP2PPP/RNBQKBNR w KQkq - 0 3', 'Capture um peão do centro.'],
  xeque: ['4k3/8/8/8/8/8/3P1P2/R2QKB1R w KQ - 0 1', 'Dê xeque com a dama ou a torre.'],
  roque: ['r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1', 'Faça o roque.'],
  promocao: ['8/PPP5/8/7k/8/8/8/K7 w - - 0 1', 'Leve um peão até a última casa.'],
  fim: ['6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'Dê mate: torre em a8. Toca o som do xeque e depois este.'],
  arrastar: ['4k3/8/8/8/4r3/8/8/R3K2R w - - 0 1', 'O rei está em xeque: tente mover uma torre para uma casa que não resolve.'],
  arrumar: ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'Clique em Novo jogo, aqui embaixo.'],
};
const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>';
const nameOf = (id: string) => {
  const cut = id.lastIndexOf('-'), g = GROUPS.find((x) => x.id === id.slice(0, cut));
  return g ? `${g.name} ${id.slice(cut + 1)}` : 'Digital';
};

/** Painel para escolher as gravações enquanto se joga. */
export function createStudio(el: HTMLElement, app: { save(c: Choices): void; snapshot(): Saved; load(s: Saved): void }) {
  let event: EventId = 'peao', now = '', kept: Saved | undefined, exporting = false;
  const opened = new Set<string>();

  const row = (id: string, on: boolean) => `<div class="take ${id === now ? 'now' : ''}" data-take="${id}">
    <button class="hear" aria-label="Ouvir ${nameOf(id)}">${PLAY}${nameOf(id)}</button>
    <button class="only" title="Usar sempre este som">só este</button>
    <input type="checkbox" ${on ? 'checked' : ''} aria-label="Usar ${nameOf(id)}"></div>`;

  function draw() {
    const { takes, volume } = choiceOf(event), own = takesOf(`meu-${event}`), scroll = el.querySelector('.list')?.scrollTop ?? 0;
    const borrowed = takes.filter((t) => !own.includes(t));
    const status = !takes.length ? 'Sem som' : takes.length === 1 ? 'Sempre o mesmo som' : `${takes.length} sons se alternando`;
    const others = [...GROUPS.filter((g) => g.id !== `meu-${event}`), { id: DIGITAL, name: 'Digital' }];
    el.innerHTML = `<header><h2>Escolher sons</h2><button data-act="close">Concluir</button></header>
      <div class="events">${EVENTS.map((e) => `<button data-event="${e.id}" class="${e.id === event ? 'on' : ''}" aria-pressed="${e.id === event}">${e.name}</button>`).join('')}</div>
      <p class="hint">${DRILLS[event][1]}<button data-event="${event}">Repor posição</button></p>
      <div class="list">
        <h3>${status}</h3>
        ${borrowed.map((t) => row(t, true)).join('')}
        ${own.map((t) => row(t, takes.includes(t))).join('')}
        <h3>Usar outro som neste lance</h3>
        ${others.map((g) => `<details data-group="${g.id}" ${opened.has(g.id) ? 'open' : ''}><summary>${g.name}</summary>${(g.id === DIGITAL ? [DIGITAL] : takesOf(g.id)).filter((t) => !borrowed.includes(t)).map((t) => row(t, false)).join('')}</details>`).join('')}
      </div>
      <label class="vol">Volume<input id="vol" type="range" min="0.2" max="1.2" step="0.05" value="${volume}"><output>${Math.round(volume * 100)}%</output></label>
      <div class="foot"><button data-act="reset" ${mine.choices[event] ? '' : 'disabled'}>Voltar ao original</button><button data-act="export">Copiar minhas escolhas</button></div>
      ${exporting ? '<textarea readonly aria-label="Minhas escolhas"></textarea>' : ''}`;
    el.querySelector('.list')!.scrollTop = scroll;
    for (const d of el.querySelectorAll('details')) d.ontoggle = () => { opened[d.open ? 'add' : 'delete'](d.dataset.group!); };
  }

  const set = (takes: string[], volume = choiceOf(event).volume) => {
    mine.choices[event] = { takes, volume };
    app.save(mine.choices);
  };
  const hear = (id: string) => { now = id; playTake(id, event, choiceOf(event).volume); };
  const drill = (e: EventId) => { event = e; now = ''; app.load({ start: DRILLS[e][0], sans: [], ply: 0 }); draw(); el.querySelector('.list')!.scrollTop = 0; };

  function close() {
    if (!kept) return;
    const game = kept;
    kept = undefined;
    mine.onPlay = undefined;
    el.hidden = true;
    el.replaceChildren();
    document.documentElement.classList.remove('studio');
    app.load(game);
  }

  el.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('button, input');
    const id = t?.closest<HTMLElement>('.take')?.dataset.take;
    if (!t || t.id === 'vol') return;
    if (t.dataset.event) { drill(t.dataset.event as EventId); return; }
    if (t.dataset.act === 'close') { close(); return; }
    if (t.dataset.act === 'reset') { delete mine.choices[event]; app.save(mine.choices); }
    if (t.dataset.act === 'export') {
      exporting = true;
      draw();
      const box = el.querySelector('textarea')!;
      box.value = `Sons do ChesSken: ${JSON.stringify(mine.choices)}`;
      box.select();
      const done = (ok: boolean) => { const b = el.querySelector('[data-act=export]'); if (b) b.textContent = ok ? 'Copiado' : 'Copie com Ctrl+C'; };
      try { navigator.clipboard.writeText(box.value).then(() => done(true), () => done(false)); } catch { done(false); }
      return;
    }
    exporting = false;
    if (id) {
      const list = choiceOf(event).takes;
      if (t.matches('.only')) { set([id]); hear(id); }
      else if (t instanceof HTMLInputElement) { set(t.checked ? [...list, id] : list.filter((x) => x !== id)); if (t.checked) hear(id); }
      else hear(id);
    }
    draw();
  });
  el.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.id !== 'vol') return;
    set(choiceOf(event).takes, +t.value);
    el.querySelector('output')!.textContent = `${Math.round(+t.value * 100)}%`;
  });
  el.addEventListener('change', (e) => {
    if ((e.target as HTMLElement).id !== 'vol') return;
    const id = now || choiceOf(event).takes[0];
    if (id) hear(id);
    draw();
  });
  matchMedia('(min-width: 880px)').addEventListener('change', (e) => { if (!e.matches) close(); });

  return {
    get active() { return !!kept; },
    open() {
      if (kept) return;
      kept = app.snapshot();
      document.documentElement.classList.add('studio');
      el.hidden = false;
      // O painel acompanha o tabuleiro: mostra a situação e a gravação que acabou de tocar.
      mine.onPlay = (e, id) => { event = e; now = id; exporting = false; draw(); el.querySelector('.now')?.scrollIntoView({ block: 'nearest' }); };
      drill(event);
    },
    close,
  };
}
