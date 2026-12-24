import { Euler, Quaternion, Vector3 } from 'three';
import { GOALS, TOOLS, type Tool, type ToolState } from '@mole/engine';
import { cardBackSVG, cardSVG, tunnelSVG } from '../cardArt';
import { POINT_MS } from '@mole/protocol';
import { GRAB, type Step } from '../playback';
import { cellSpot, pileSpots, seatAt, type Seat, type Spot } from './layout';

/* Works out where the card and the hand are at any moment of a step. Everything here is plain
   maths from the event, so every screen acts out the same move from its own side of the table. */

export const PAD_SCALE = 0.6;
export const FAN_SCALE = 0.72;

/** Where one of a player's broken tools lies, given all that are broken. */
export function toolSpot(seat: Seat, broken: ToolState, tool: Tool): Spot {
  const list = TOOLS.filter((t) => broken[t]), off = (list.indexOf(tool) - (list.length - 1) / 2) * 0.66;
  return { x: seat.tools.x + Math.cos(seat.facing) * off, z: seat.tools.z - Math.sin(seat.facing) * off };
}

/** Break cards stay with the player they hit, so they are not on the discard pile yet. */
export const pileCount = (discards: number, broken: ToolState[]) =>
  Math.max(0, discards - broken.reduce((n, b) => n + TOOLS.filter((t) => b[t]).length, 0));
export const pileHeight = (count: number) => (count ? 0.06 + count * 0.014 : 0);

type Key = { at: number; pos: Vector3; turn: Quaternion; scale: number; arc: number };
export type Motion = {
  step: Step;
  player: number;
  /** Art for the top and the underside of the moving card. */
  face: string;
  under: string;
  keys: Key[];
  grab: number;
  release: number;
  /** Where the hand waits before and after. */
  rest: Vector3;
  toSeat: Vector3;
  /** The goal being peeked at, or the square a rockfall hits. */
  goal: number | null;
  crash: Spot | null;
};

const flat = new Quaternion();
const over = new Quaternion().setFromEuler(new Euler(Math.PI, 0, 0));
const ease = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
const settle = (k: number) => 1 - (1 - k) ** 2;
const clamp = (k: number) => Math.min(1, Math.max(0, k));

type Table = { n: number; me: number; colours: string[]; broken: ToolState[]; deckCount: number; discards: number };

export function choreograph(step: Step, t: Table): Motion | null {
  const { event } = step, move = event.type === 'undo' ? step.undone : event;
  if (!move || !('p' in move) || !(event.type in GRAB)) return null;
  const p = move.p, seat = seatAt(p, t.me, t.n), mine = p === t.me, back = cardBackSVG();
  const inward = new Vector3(-seat.x, 0, -seat.z).normalize(), toSeat = inward.clone().negate();

  // Cards leave from the player's fan, or for you from the bottom of the screen, where your hand is.
  const home = mine ? new Vector3(0.4, 1.3, 7.1) : new Vector3(seat.x, 1.35, seat.z).addScaledVector(inward, 1.1);
  const rest = mine ? new Vector3(0.7, 1.2, 9.6) : new Vector3(0.3, 0.82, 0.98).applyAxisAngle(new Vector3(0, 1, 0), seat.facing).add(new Vector3(seat.x, 0, seat.z));
  const hidden = move.type === 'discard' || event.type === 'draw';
  // Other players' cards start with their backs to the table, and turn over on the way if they are played face up.
  const held = mine
    ? new Quaternion().setFromEuler(new Euler(0.35, 0, 0))
    : new Quaternion().setFromEuler(new Euler(0, seat.facing, 0))
        .multiply(new Quaternion().setFromEuler(new Euler(-0.32, 0, 0)))
        .multiply(new Quaternion().setFromEuler(new Euler(Math.PI / 2, Math.PI / 2, 0)));
  if (!mine && !hidden) held.multiply(over);

  const k = (at: number, pos: Vector3, turn = flat, scale = 1, arc = 0): Key => ({ at, pos, turn, scale, arc });
  const on = (s: Spot, y = 0.024) => new Vector3(s.x, y, s.z);
  const piles = pileSpots(t.n), top = pileHeight(pileCount(t.discards, t.broken));
  const pile = on(piles.discard, top + 0.01), deck = on(piles.deck, pileHeight(t.deckCount));
  const inHand = (at: number) => k(at, home, held, FAN_SCALE);
  const lifted = (at: number) => k(at, home.clone().addScaledVector(inward, 0.25).setY(home.y + 0.95), held, FAN_SCALE + 0.05);

  const face = move.type === 'dig' ? tunnelSVG(move.e, move.dead, t.colours[p]!)
    : move.type === 'use' ? cardSVG({ t: move.card, tools: move.cardTools }, '')
    : move.type === 'map' ? cardSVG({ t: 'map' }, '')
    : move.type === 'rock' ? cardSVG({ t: 'rock' }, '') : back;
  const base = { step, player: p, face: hidden ? back : face, under: back, rest, toSeat, goal: null, crash: null, grab: GRAB[event.type]! };

  if (event.type === 'undo') {
    let from = k(0, pile, flat, 0.95);
    if (move.type === 'dig') from = k(0, on(cellSpot(move.cell)));
    if (move.type === 'use' && move.card === 'break') from = k(0, on(toolSpot(seatAt(move.target, t.me, t.n), t.broken[move.target]!, move.tools[0]!)), flat, PAD_SCALE);
    return { ...base, keys: [from, { ...from, at: base.grab }, { ...inHand(0.95), arc: 1.3 }], release: 0.95 };
  }

  // You have already picked your card up by tapping it, so on your own screen it sets off at once.
  const start = mine ? [inHand(0)] : [inHand(0), inHand(base.grab), lifted(base.grab + 0.11)];
  if (mine && event.type !== 'draw') base.grab = 0;
  const toPile = (at: number) => k(at, pile, flat, 0.95, 1.1);
  switch (move.type) {
    case 'dig': return { ...base, keys: [...start, k(0.8, on(cellSpot(move.cell)), flat, 1, 1.1)], release: 0.82 };
    case 'discard': return { ...base, keys: [...start, toPile(0.84)], release: 0.86 };
    case 'draw': return { ...base, keys: [k(0, deck, flat, 0.95), k(base.grab, deck, flat, 0.95), { ...inHand(0.95), arc: 1.2 }], release: 0.95 };
    case 'use': {
      const target = seatAt(move.target, t.me, t.n);
      if (move.card === 'break') {
        const after = { ...t.broken[move.target]!, [move.tools[0]!]: true };
        return { ...base, keys: [...start, k(0.74, on(toolSpot(target, after, move.tools[0]!), 0.03), flat, PAD_SCALE, 1.1)], release: 0.76 };
      }
      const there = k(0.74, on(target.tools, 0.07), flat, 0.7, 1.1);
      return { ...base, keys: [...start, there, { ...there, at: 0.8, arc: 0 }, toPile(1)], release: 0.78 };
    }
    case 'map': {
      const above = cellSpot(GOALS[move.goal]!), peek = k(0.45, new Vector3(above.x, 0.75, above.z).addScaledVector(toSeat, 0.75), flat, 0.9, 1);
      return { ...base, goal: move.goal, keys: [...start, peek, { ...peek, at: 0.7, arc: 0 }, toPile(0.9)], release: 0.91 };
    }
    case 'rock': {
      const at = cellSpot(move.cell), hit = k(0.62, on(at, 0.08), flat, 1, 1.6);
      return { ...base, crash: at, keys: [...start, hit, { ...hit, at: 0.72, arc: 0 }, toPile(0.95)], release: 0.96 };
    }
    default: return null;
  }
}

export type Pose3 = { pos: Vector3; turn: Quaternion; scale: number; hand: Vector3; lean: number };
export const newPose = (): Pose3 => ({ pos: new Vector3(), turn: new Quaternion(), scale: 1, hand: new Vector3(), lean: 0 });

const along = (m: Motion, t: number, out: Pose3) => {
  const next = m.keys.findIndex((k) => k.at > t);
  const b = m.keys[next < 0 ? m.keys.length - 1 : next]!, a = next < 0 ? b : m.keys[Math.max(0, next - 1)]!;
  // The first part of your own move starts briskly instead of easing in.
  const f = a === b ? 1 : (m.grab === 0 && a.at === 0 ? settle : ease)(clamp((t - a.at) / (b.at - a.at)));
  out.pos.lerpVectors(a.pos, b.pos, f);
  out.pos.y += b.arc * 4 * f * (1 - f);
  out.turn.slerpQuaternions(a.turn, b.turn, f);
  out.scale = a.scale + (b.scale - a.scale) * f;
};
/** The hand holds the card by the edge nearest its owner. */
const grip = (m: Motion, out: Pose3) => out.hand.copy(out.pos).addScaledVector(m.toSeat, 0.42 * out.scale).setY(out.pos.y + 0.16);

/** The card, hand and body at a moment in time. */
export function sample(m: Motion, now: number, out: Pose3): Pose3 {
  const t = clamp((now - m.step.start) / m.step.ms);
  const reach = t < m.grab ? ease(t / (m.grab || 1)) : t > m.release ? 1 - ease((t - m.release) / (1 - m.release)) : 1;
  along(m, Math.min(Math.max(t, m.grab), m.release), out);
  grip(m, out);
  out.hand.lerpVectors(m.rest, out.hand, reach);
  // Lean in as the hand gets further from home.
  out.lean = clamp((out.hand.distanceTo(m.rest) - 0.8) / 5);
  along(m, t, out);
  return out;
}
/** Somebody's arm pointing: who, from when, and at what spot. */
export type Aim = { start: number; at: Vector3 };
export function aimAt(target: number, me: number, n: number, start: number): Aim {
  const s = seatAt(target, me, n);
  // You have no avatar on your own screen, so others point out at you, towards the bottom of it.
  return { start, at: target === me ? new Vector3(0, 1.5, 6.4) : new Vector3(s.x, 1.75, s.z) };
}
/** Reach most of the way across, jab a few times, and come back. */
export function samplePoint(aim: Aim, rest: Vector3, now: number, out: Pose3): Pose3 {
  const t = clamp((now - aim.start) / POINT_MS), k = Math.min(ease(clamp(t / 0.2)), ease(clamp((1 - t) / 0.2)));
  const way = aim.at.clone().sub(rest), far = way.length();
  way.divideScalar(far || 1);
  const reach = Math.max(0.7, far - 1.7) + 0.28 * Math.sin(clamp((t - 0.2) / 0.6) * Math.PI * 6);
  out.hand.copy(rest).addScaledVector(way, reach * k);
  out.hand.y += Math.sin(k * Math.PI * 0.5) * 0.5;
  out.lean = k * clamp(far / 8);
  return out;
}
/** How far the peeked goal is tipped up, 0 to 1. */
export const tipped = (m: Motion, now: number) => {
  const t = clamp((now - m.step.start) / m.step.ms);
  return ease(clamp((t - 0.42) / 0.1)) * (1 - ease(clamp((t - 0.68) / 0.1)));
};
