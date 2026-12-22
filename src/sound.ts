/** Sons do tabuleiro: gravações reais (src/sounds) ou o estilo digital, sintetizado. */
export type Sound = 'move' | 'capture' | 'castle' | 'check' | 'promote' | 'end' | 'illegal' | 'setup';

let ctx: AudioContext | undefined;
let noise: AudioBuffer;
export const STYLES = [
  { id: 'meu', name: 'Meu tabuleiro' },
  { id: 'leve', name: 'Madeira leve' },
  { id: 'macica', name: 'Madeira maciça' },
  { id: 'tabua', name: 'Tábua' },
  { id: 'feltro', name: 'Base de feltro' },
  { id: 'digital', name: 'Digital' },
];
export const sound = { on: true, style: 'meu', beep: true };

/** O navegador (sobretudo o iOS) só libera áudio dentro de um toque. */
export function unlock() {
  try {
    if (!ctx) {
      ctx = new AudioContext({ latencyHint: 'interactive' });
      noise = ctx.createBuffer(1, ctx.sampleRate * 0.1, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
  } catch { /* sem áudio, o jogo segue */ }
}

function knock(at: number, freq: number, gain: number, decay = 0.07) {
  const c = ctx!, t = c.currentTime + at;
  const body = c.createOscillator(), bg = c.createGain();
  body.frequency.setValueAtTime(freq * 1.5, t);
  body.frequency.exponentialRampToValueAtTime(freq, t + 0.02);
  bg.gain.setValueAtTime(gain, t);
  bg.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  body.connect(bg).connect(c.destination);
  body.start(t); body.stop(t + decay);

  const click = c.createBufferSource(), f = c.createBiquadFilter(), cg = c.createGain();
  click.buffer = noise;
  f.type = 'bandpass'; f.frequency.value = freq * 6; f.Q.value = 0.9;
  cg.gain.setValueAtTime(gain * 1.3, t);
  cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
  click.connect(f).connect(cg).connect(c.destination);
  click.start(t); click.stop(t + 0.04);
}

function tone(at: number, freq: number, gain: number, decay: number) {
  const c = ctx!, t = c.currentTime + at;
  const o = c.createOscillator(), g = c.createGain();
  o.type = 'triangle'; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  o.connect(g).connect(c.destination);
  o.start(t); o.stop(t + decay);
}

// ---------- gravações ----------
const files = import.meta.glob<string>('./sounds/*.wav', { query: '?inline', import: 'default', eager: true });
const cache = new Map<string, AudioBuffer[]>();

/** WAV mono de 16 bits lido direto, sem decodificação assíncrona: o primeiro lance já soa. */
function takes(style: string): AudioBuffer[] {
  let list = cache.get(style);
  if (!list) {
    list = Object.keys(files).filter((k) => k.startsWith(`./sounds/${style}-`)).map((k) => {
      const raw = Uint8Array.from(atob(files[k].split(',')[1]), (c) => c.charCodeAt(0)), view = new DataView(raw.buffer);
      const n = (raw.length - 44) / 2, buf = new AudioBuffer({ length: n, sampleRate: view.getUint32(24, true) }), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = view.getInt16(44 + i * 2, true) / 32768;
      return buf;
    });
    cache.set(style, list);
  }
  return list;
}

const lastTake = new Map<string, number>();
/** Uma batida: nunca a mesma gravação duas vezes seguidas, com leve variação de tom e força. */
function tap(at: number, pitch = 1, gain = 1) {
  const set = sound.style, list = takes(set), last = lastTake.get(set);
  let i = Math.floor(Math.random() * (list.length - (last === undefined ? 0 : 1)));
  if (last !== undefined && i >= last) i++;
  lastTake.set(set, i);
  start(list[i], at, pitch * (0.97 + Math.random() * 0.06), gain * (0.75 + Math.random() * 0.1));
}

function start(buffer: AudioBuffer, at: number, rate: number, gain: number) {
  const c = ctx!, src = c.createBufferSource(), g = c.createGain();
  src.buffer = buffer;
  src.playbackRate.value = rate;
  g.gain.value = gain;
  src.connect(g).connect(c.destination);
  src.start(c.currentTime + at);
}

const beep = () => { if (sound.beep) tone(0.01, 740, 0.14, 0.16); };

function playWood(s: Sound) {
  switch (s) {
    case 'move': tap(0); break;
    case 'capture': tap(0, 1.35, 0.55); tap(0.05, 0.94); break; // peça na peça, depois na casa
    case 'castle': case 'setup': tap(0); tap(0.13, 0.95, 0.9); break;
    case 'check': tap(0, 1.14); tap(0.075, 1.3, 0.4); beep(); break; // mais agudo, com um segundo toque leve
    case 'promote': tap(0); tap(0.1, 1.12, 0.8); tap(0.2, 1.26, 0.8); break;
    case 'end': tap(0, 0.95); tap(0.16, 0.88, 0.9); tap(0.42, 0.8); break;
    case 'illegal': tap(0, 0.7, 0.45); break;
  }
}

// ---------- meu tabuleiro ----------
/** Cada situação do jogo e o grupo com as gravações feitas para ela. */
export const EVENTS = [
  { id: 'peao', name: 'Peão' }, { id: 'peca', name: 'Peça' }, { id: 'captura', name: 'Captura' },
  { id: 'xeque', name: 'Xeque' }, { id: 'roque', name: 'Roque' }, { id: 'promocao', name: 'Promoção' },
  { id: 'fim', name: 'Mate' }, { id: 'arrastar', name: 'Inválido' }, { id: 'arrumar', name: 'Novo jogo' },
] as const;
export type EventId = (typeof EVENTS)[number]['id'];
export const GROUPS = [
  ...EVENTS.map((e) => ({ id: `meu-${e.id}`, name: { peca: 'Peça pesada', fim: 'Rei deitando', arrastar: 'Peça arrastando', arrumar: 'Arrumando as peças' }[e.id as string] ?? e.name })),
  ...STYLES.filter((s) => s.id !== 'meu' && s.id !== 'digital'),
];
export const DIGITAL = 'digital';
const SYNTH: Record<EventId, Sound> = { peao: 'move', peca: 'move', captura: 'capture', xeque: 'check', roque: 'castle', promocao: 'promote', fim: 'end', arrastar: 'illegal', arrumar: 'setup' };

/** Escolhas do jogador: gravações que se alternam (vazio = sem som) e volume. */
export interface Choice { takes: string[]; volume: number }
export type Choices = Partial<Record<EventId, Choice>>;
/** Padrão do app: a seleção feita de ouvido no modo "Escolher sons". */
const DEFAULTS: Record<EventId, Choice> = {
  peao: { takes: ['meu-peao-1', 'meu-peao-2', 'meu-peao-4'], volume: 1 },
  peca: { takes: ['meu-peca-1', 'meu-peca-3', 'meu-peca-4', 'meu-peca-8'], volume: 1 },
  captura: { takes: ['meu-captura-4', 'meu-captura-5'], volume: 1 },
  xeque: { takes: ['meu-xeque-3'], volume: 1.2 },
  roque: { takes: ['meu-roque-4', 'meu-roque-5'], volume: 1.1 },
  promocao: { takes: ['meu-promocao-3'], volume: 1 },
  fim: { takes: ['meu-fim-1', 'meu-fim-2', 'meu-fim-3'], volume: 1 },
  arrastar: { takes: ['meu-arrastar-1', 'meu-arrastar-2'], volume: 1 },
  arrumar: { takes: ['meu-arrumar-3'], volume: 1 },
};
export const mine = { choices: {} as Choices, onPlay: undefined as ((e: EventId, take: string) => void) | undefined };

export const takesOf = (group: string) => Object.keys(files).filter((k) => k.startsWith(`./sounds/${group}-`)).map((k) => k.slice(9, -4));
export const choiceOf = (e: EventId): Choice => mine.choices[e] ?? DEFAULTS[e];

/** Toca uma gravação específica pelo nome, por exemplo "meu-peao-3". */
export function playTake(id: string, e: EventId, volume = 1, at = 0) {
  if (!ctx) return;
  if (id === DIGITAL) { synth(SYNTH[e], volume); return; }
  const cut = id.lastIndexOf('-'), group = id.slice(0, cut), i = takesOf(group).indexOf(id);
  if (i < 0) return;
  start(takes(group)[i], at, 0.988 + Math.random() * 0.024, volume * (id.startsWith('meu-') ? 0.88 : 0.8));
}

const previous = new Map<EventId, string>();
function playEvent(e: EventId, at = 0) {
  const { takes: list, volume } = choiceOf(e);
  const pool = list.length > 1 ? list.filter((t) => t !== previous.get(e)) : list;
  const id = pool[Math.floor(Math.random() * pool.length)];
  if (!id) return;
  previous.set(e, id);
  playTake(id, e, volume, at);
  mine.onPlay?.(e, id);
}

function playMine(s: Sound, piece: string) {
  switch (s) {
    case 'move': playEvent(piece === 'p' ? 'peao' : 'peca'); break;
    case 'capture': playEvent('captura'); break;
    case 'castle': playEvent('roque'); break;
    case 'check': playEvent('xeque'); beep(); break;
    case 'promote': playEvent('promocao'); break;
    case 'end': playEvent('xeque'); playEvent('fim', 0.38); break; // o lance final e o rei deitando
    case 'illegal': playEvent('arrastar'); break;
    case 'setup': playEvent('arrumar'); break;
  }
}

/** `piece` é a letra da peça que andou: no tabuleiro real, peão e peça pesada soam diferente. */
export function play(s: Sound, piece = 'p') {
  if (!sound.on || !ctx) return;
  if (sound.style === 'meu') { playMine(s, piece); return; }
  if (sound.style !== 'digital') { playWood(s); return; }
  if (s === 'check') beep();
  synth(s, 1);
}

/** Estilo digital. */
function synth(s: Sound, v: number) {
  switch (s) {
    case 'move': knock(0, 240, 0.5 * v); break;
    case 'capture': knock(0, 330, 0.6 * v, 0.05); knock(0.035, 190, 0.6 * v, 0.09); break;
    case 'castle': case 'setup': knock(0, 240, 0.5 * v); knock(0.11, 210, 0.5 * v); break;
    case 'check': knock(0, 300, 0.5 * v); break;
    case 'promote': knock(0, 240, 0.5 * v); [523, 659, 784].forEach((f, i) => tone(i * 0.06, f, 0.12 * v, 0.22)); break;
    case 'end': knock(0, 220, 0.5 * v); [392, 523, 659].forEach((f, i) => tone(0.08 + i * 0.1, f, 0.14 * v, 0.5)); break;
    case 'illegal': knock(0, 110, 0.4 * v, 0.09); break;
  }
}
