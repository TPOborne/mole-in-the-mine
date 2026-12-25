import { Vector3 } from 'three';
import { REACT_MS } from '@mole/protocol';
import type { Step } from '../playback';
import type { Said } from '../useRoom';

/* What bodies do besides moving cards. Reactions only follow from what the whole table has just
   seen, or from the results once a round is over, so they never hint at a role during play. */

export type Mood = { kind: 'cheer' | 'slump' | 'shake' | 'clap' | 'flinch' | 'hunch' | Said['kind']; start: number; ms: number };
/** Everyone's true colours at the end of a round. */
export type Ending = { moles: number[]; winner: 'miners' | 'mole'; gains: number[] };

/** How the others take a move, starting as its card lands. */
export function reactTo({ event: e, start, ms }: Step, n: number): Map<number, Mood> | null {
  if (e.type === 'use' && e.card === 'break') return new Map([[e.target, { kind: 'shake', start: start + ms * 0.76, ms: 1500 }]]);
  // Somebody who fixed their own tool still has their hands full.
  if (e.type === 'use' && e.target !== e.p) return new Map([[e.target, { kind: 'clap', start: start + ms * 0.76, ms: 1500 }]]);
  if (e.type === 'rock') {
    return new Map(Array.from({ length: n }, (_, p) => p).filter((p) => p !== e.p)
      .map((p) => [p, { kind: 'flinch', start: start + ms * 0.6 + Math.random() * 220, ms: 700 + Math.random() * 350 }]));
  }
  return null;
}

/** People act out what they say. */
export const moodOf = (s: Said): Mood => ({ kind: s.kind, start: s.start, ms: REACT_MS - 200 });

/** Where the hands go, seen from the body, and how far everything else has moved. `on` is 0 at rest. */
export type Act = { on: number; left: Vector3; right: Vector3; fan: number; lean: number; nod: number; bounce: number; shut: boolean; thumb: boolean };
export const LEFT = new Vector3(-0.3, 0.82, 0.98), RIGHT = new Vector3(0.3, 0.82, 0.98);
export const newAct = (): Act => ({ on: 0, left: LEFT.clone(), right: RIGHT.clone(), fan: 0, lean: 0, nod: 0, bounce: 0, shut: false, thumb: false });

const smooth = (k: number) => { const c = Math.min(1, Math.max(0, k)); return c * c * (3 - 2 * c); };

export function sampleMood(m: Mood | null, now: number, out: Act): Act {
  const t = m ? now - m.start : -1, on = m && t > 0 && t < m.ms ? Math.min(smooth(t / 260), smooth((m.ms - t) / 260)) : 0;
  Object.assign(out, { on, fan: 0, lean: 0, nod: 0, bounce: 0, shut: false, thumb: false });
  out.left.copy(LEFT);
  out.right.copy(RIGHT);
  if (!m || !on) return out;
  const s = t / 1000, to = (hand: Vector3, x: number, y: number, z: number) => {
    const { x: hx, y: hy, z: hz } = hand;
    hand.set(hx + (x - hx) * on, hy + (y - hy) * on, hz + (z - hz) * on);
  };
  switch (m.kind) {
    case 'cheer': {
      const up = Math.abs(Math.sin(s * 8));
      to(out.left, -1.2, 2.5 + up * 0.3, 0.3);
      to(out.right, 1.2, 2.5 + up * 0.3, 0.3);
      out.bounce = up * 0.22 * on;
      out.fan = on;
      break;
    }
    case 'clap': {
      const gap = 0.12 + 0.24 * Math.abs(Math.sin(s * 11));
      to(out.left, -gap, 1.4, 1.1);
      to(out.right, gap, 1.4, 1.1);
      out.fan = on;
      break;
    }
    case 'shake':
      to(out.right, 1.05 + 0.2 * Math.sin(s * 22), 2.15, 0.75);
      out.lean = 0.25 * on;
      break;
    case 'flinch':
      to(out.right, 0.4, 1.7, 1);
      out.lean = -0.7 * on;
      out.shut = on > 0.5;
      break;
    case 'slump':
      out.lean = 0.45 * on;
      out.nod = 0.6 * on;
      out.fan = on;
      break;
    case 'laugh':
      out.bounce = Math.abs(Math.sin(s * 13)) * 0.14 * on;
      out.lean = -0.25 * on;
      out.nod = (-0.2 + 0.1 * Math.sin(s * 26)) * on;
      out.shut = on > 0.5;
      break;
    case 'gasp':
      to(out.left, -0.62, 1.72, 0.55);
      to(out.right, 0.62, 1.72, 0.55);
      out.lean = -0.45 * on;
      out.fan = on;
      break;
    case 'hmm':
      to(out.right, 0.16, 1.36, 0.82);
      out.nod = 0.08 * Math.sin(s * 3) * on;
      break;
    case 'thumbs':
      to(out.right, 0.95, 1.85 + 0.12 * Math.sin(s * 9), 0.95);
      out.thumb = on > 0.4;
      break;
    case 'hunch':
      out.lean = 0.6 * on;
      break;
  }
  return out;
}
