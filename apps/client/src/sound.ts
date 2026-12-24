import type { GameEvent } from '@mole/engine';
import { SOUND_FILES } from './soundFiles';

/* Recorded sounds, with ones made on the spot for anything not recorded or not loaded yet. */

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
    if (!ctx) {
      ctx = new AudioContext();
      void load(ctx);
    }
    if (ctx.state !== 'running') void ctx.resume();
  } catch { /* No sound on this device. */ }
};
addEventListener('pointerdown', wake, { capture: true, passive: true });

/** Names of clips used only in games run at home. See vite.config.ts. */
declare const __PRIVATE_SOUNDS__: string[] | undefined;
const PRIVATE = typeof __PRIVATE_SOUNDS__ === 'undefined' ? [] : __PRIVATE_SOUNDS__;

const recorded = new Map<string, AudioBuffer[]>();
async function load(c: AudioContext) {
  const files = { ...SOUND_FILES, ...Object.fromEntries(PRIVATE.map((name) => [name, [`private/${name}`]])) };
  await Promise.all(Object.entries(files).flatMap(([name, files]) => files.map(async (file) => {
    try {
      const sound = await c.decodeAudioData(await (await fetch(`/sounds/${file}.wav`)).arrayBuffer());
      recorded.set(name, [...(recorded.get(name) ?? []), sound]);
    } catch { /* The made-up version plays instead. */ }
  })));
}
let turn = 0;
/** Goes through the takes in turn, each a touch higher or lower, so that repeats do not grate. */
function playRecorded(c: AudioContext, takes: AudioBuffer[]) {
  const s = c.createBufferSource();
  s.buffer = takes[turn++ % takes.length]!;
  s.playbackRate.value = 0.96 + Math.random() * 0.08;
  s.connect(c.destination);
  s.start();
}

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
  draw: (c: BaseAudioContext, t: number) => noise(c, t, 4200, 0.09, 0.22),
  discard: (c: BaseAudioContext, t: number) => { noise(c, t, 2200, 0.13, 0.22); noise(c, t + 0.11, 700, 0.07, 0.3); },
  undo: (c: BaseAudioContext, t: number) => { noise(c, t, 1800, 0.1, 0.2); noise(c, t + 0.08, 3400, 0.1, 0.2); },
  map: (c: BaseAudioContext, t: number) => [0, 0.09, 0.2].forEach((d) => noise(c, t + d, 5200, 0.08, 0.2, 0.5)),
  break: (c: BaseAudioContext, t: number) => { noise(c, t, 2100, 0.2, 0.5, 2); tone(c, t, 420, 0.24, 0.16, 'square', 130); },
  fix: (c: BaseAudioContext, t: number) => { tone(c, t, 660, 0.16, 0.2, 'triangle'); tone(c, t + 0.09, 990, 0.26, 0.2, 'triangle'); },
  rocks: (c: BaseAudioContext, t: number) => { for (let i = 0; i < 6; i++) noise(c, t + i * 0.055, 420 - i * 45, 0.24, 0.55 - i * 0.06); },
  gold: (c: BaseAudioContext, t: number) => [523, 659, 784, 1047].forEach((hz, i) => tone(c, t + i * 0.09, hz, 0.5, 0.17, 'triangle')),
  /** The Miners have lost the round. */
  fail: (c: BaseAudioContext, t: number) => { tone(c, t, 196, 0.5, 0.3, 'triangle', 98); noise(c, t, 200, 0.35, 0.5); },
  turn: (c: BaseAudioContext, t: number) => { tone(c, t, 587, 0.22, 0.16); tone(c, t + 0.12, 880, 0.34, 0.16); },
  point: (c: BaseAudioContext, t: number) => tone(c, t, 240, 0.24, 0.2, 'triangle', 720),
};
export type Sound = keyof typeof SOUNDS;

export function play(name: Sound) {
  if (muted || !ctx || ctx.state !== 'running' || document.hidden) return;
  const takes = recorded.get(name);
  if (takes) playRecorded(ctx, takes);
  else SOUNDS[name](ctx, ctx.currentTime + 0.005);
}

/** What the table hears as `e` lands. `all` is every event that arrived with it. */
export function soundFor(e: GameEvent, all: GameEvent[], me: number): Sound | null {
  switch (e.type) {
    case 'dig': return 'place';
    case 'discard': case 'draw': case 'undo': case 'map': return e.type;
    case 'use': return e.card;
    case 'rock': return 'rocks';
    case 'claim': return 'place';
    // The first goal to turn over tells everyone how the round went. The others are just cards.
    case 'reveal':
      if (all.find((x) => x.type === 'reveal') !== e) return 'place';
      return all.some((x) => x.type === 'roundEnd' && x.winner === 'miners') ? 'gold' : 'fail';
    case 'turn': return e.p === me ? 'turn' : null;
    default: return null;
  }
}
export { SOUNDS };
