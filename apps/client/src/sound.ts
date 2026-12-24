import type { GameEvent } from '@mole/engine';

/* Every sound is made on the spot, so there is nothing to download. */

const KEY = 'mole-muted';
let ctx: AudioContext | null = null;
let muted = localStorage.getItem(KEY) === '1';
export const isMuted = () => muted;
export function setMuted(on: boolean) {
  muted = on;
  localStorage.setItem(KEY, on ? '1' : '0');
}

// Browsers only allow sound after a tap, and iPhones stop it again whenever the page goes away.
const wake = () => {
  try {
    ctx ??= new AudioContext();
    if (ctx.state !== 'running') void ctx.resume();
  } catch { /* No sound on this device. */ }
};
addEventListener('pointerdown', wake, { capture: true, passive: true });

/** A note that dies away, optionally sliding to another pitch. */
function tone(c: BaseAudioContext, at: number, hz: number, secs: number, gain: number, type: OscillatorType = 'sine', slide = hz) {
  const o = c.createOscillator(), g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(hz, at);
  o.frequency.exponentialRampToValueAtTime(slide, at + secs);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + secs);
  o.connect(g).connect(c.destination);
  o.start(at);
  o.stop(at + secs + 0.02);
}
/** A burst of filtered noise: paper, wood or falling stone, depending on the pitch. */
function noise(c: BaseAudioContext, at: number, hz: number, secs: number, gain: number, q = 0.8) {
  const n = Math.ceil(c.sampleRate * secs), buffer = c.createBuffer(1, n, c.sampleRate), d = buffer.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = buffer;
  f.type = 'bandpass';
  f.frequency.value = hz;
  f.Q.value = q;
  g.gain.value = gain;
  s.connect(f).connect(g).connect(c.destination);
  s.start(at);
}

const SOUNDS = {
  place: (c: BaseAudioContext, t: number) => { noise(c, t, 900, 0.09, 0.5); tone(c, t, 170, 0.11, 0.28, 'sine', 90); },
  slide: (c: BaseAudioContext, t: number) => noise(c, t, 3200, 0.13, 0.22),
  broke: (c: BaseAudioContext, t: number) => { noise(c, t, 2100, 0.2, 0.5, 2); tone(c, t, 420, 0.24, 0.16, 'square', 130); },
  fixed: (c: BaseAudioContext, t: number) => { tone(c, t, 660, 0.16, 0.2, 'triangle'); tone(c, t + 0.09, 990, 0.26, 0.2, 'triangle'); },
  rocks: (c: BaseAudioContext, t: number) => { for (let i = 0; i < 6; i++) noise(c, t + i * 0.055, 420 - i * 45, 0.24, 0.55 - i * 0.06); },
  gold: (c: BaseAudioContext, t: number) => [523, 659, 784, 1047].forEach((hz, i) => tone(c, t + i * 0.09, hz, 0.5, 0.17, 'triangle')),
  coal: (c: BaseAudioContext, t: number) => { tone(c, t, 196, 0.5, 0.3, 'triangle', 98); noise(c, t, 200, 0.35, 0.5); },
  turn: (c: BaseAudioContext, t: number) => { tone(c, t, 587, 0.22, 0.16); tone(c, t + 0.12, 880, 0.34, 0.16); },
  point: (c: BaseAudioContext, t: number) => tone(c, t, 240, 0.24, 0.2, 'triangle', 720),
};
export type Sound = keyof typeof SOUNDS;

export function play(name: Sound) {
  if (muted || !ctx || ctx.state !== 'running' || document.hidden) return;
  SOUNDS[name](ctx, ctx.currentTime + 0.005);
}

/** What the table hears as each event lands. */
export function soundFor(e: GameEvent, me: number): Sound | null {
  switch (e.type) {
    case 'dig': return 'place';
    case 'discard': case 'draw': case 'undo': case 'map': return 'slide';
    case 'use': return e.card === 'break' ? 'broke' : 'fixed';
    case 'rock': return 'rocks';
    case 'claim': return 'place';
    case 'reveal': return e.kind;
    case 'turn': return e.p === me ? 'turn' : null;
    default: return null;
  }
}
export { SOUNDS };
