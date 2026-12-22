/** Sons de madeira sintetizados: nada para baixar e latência mínima. */
export type Sound = 'move' | 'capture' | 'castle' | 'check' | 'promote' | 'end' | 'illegal';

let ctx: AudioContext | undefined;
let noise: AudioBuffer;
export const sound = { on: true };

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

export function play(s: Sound) {
  if (!sound.on || !ctx) return;
  switch (s) {
    case 'move': knock(0, 240, 0.5); break;
    case 'capture': knock(0, 330, 0.6, 0.05); knock(0.035, 190, 0.6, 0.09); break;
    case 'castle': knock(0, 240, 0.5); knock(0.11, 210, 0.5); break;
    case 'check': knock(0, 260, 0.5); tone(0.01, 740, 0.14, 0.16); break;
    case 'promote': knock(0, 240, 0.5); [523, 659, 784].forEach((f, i) => tone(i * 0.06, f, 0.12, 0.22)); break;
    case 'end': knock(0, 220, 0.5); [392, 523, 659].forEach((f, i) => tone(0.08 + i * 0.1, f, 0.14, 0.5)); break;
    case 'illegal': knock(0, 110, 0.4, 0.09); break;
  }
}
