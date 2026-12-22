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
function tap(at: number, pitch = 1, gain = 1, set = sound.style, vary = 0.03) {
  const list = takes(set), c = ctx!, last = lastTake.get(set);
  let i = Math.floor(Math.random() * (list.length - (last === undefined ? 0 : 1)));
  if (last !== undefined && i >= last) i++;
  lastTake.set(set, i);
  const src = c.createBufferSource(), g = c.createGain();
  src.buffer = list[i];
  src.playbackRate.value = pitch * (1 - vary + Math.random() * 2 * vary);
  g.gain.value = gain * (0.75 + Math.random() * 0.1);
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

/** Tabuleiro real: cada evento tem a própria gravação, tocada quase sem mexer no tom. */
function playMine(s: Sound, piece: string) {
  const rec = (name: string, at = 0) => tap(at, 1, 1.1, `meu-${name}`, 0.012);
  switch (s) {
    case 'move': rec(piece === 'p' ? 'peao' : 'peca'); break;
    case 'capture': rec('captura'); break;
    case 'castle': rec('roque'); break;
    case 'check': rec('xeque'); beep(); break;
    case 'promote': rec('promocao'); break;
    case 'end': rec('xeque'); rec('fim', 0.38); break; // o lance final e o rei deitando
    case 'illegal': rec('arrastar'); break;
    case 'setup': rec('arrumar'); break;
  }
}

/** `piece` é a letra da peça que andou: no tabuleiro real, peão e peça pesada soam diferente. */
export function play(s: Sound, piece = 'p') {
  if (!sound.on || !ctx) return;
  if (sound.style === 'meu') { playMine(s, piece); return; }
  if (sound.style !== 'digital') { playWood(s); return; }
  switch (s) {
    case 'move': knock(0, 240, 0.5); break;
    case 'capture': knock(0, 330, 0.6, 0.05); knock(0.035, 190, 0.6, 0.09); break;
    case 'castle': case 'setup': knock(0, 240, 0.5); knock(0.11, 210, 0.5); break;
    case 'check': knock(0, 300, 0.5); beep(); break;
    case 'promote': knock(0, 240, 0.5); [523, 659, 784].forEach((f, i) => tone(i * 0.06, f, 0.12, 0.22)); break;
    case 'end': knock(0, 220, 0.5); [392, 523, 659].forEach((f, i) => tone(0.08 + i * 0.1, f, 0.14, 0.5)); break;
    case 'illegal': knock(0, 110, 0.4, 0.09); break;
  }
}
