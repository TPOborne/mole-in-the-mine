import type { Vector3 } from 'three';
import type { Seat } from './layout';

/* Where heads turn. This only ever uses what everyone can see: whose turn it is, how long they have
   taken, and the card on the move. The rest is chance, so no glance can hint at anybody's role. */

/** How long a turn lasts before people start to stare, how much longer the last one may take to join in, and when they fidget. */
export const SLOW_MS = 9_000, JOIN_MS = 9_000, RESTLESS_MS = 25_000;

/** Whose move everyone is waiting for, and since when. */
export type Waiting = { player: number; at: Vector3; you: boolean; since: number };
export type Look = { yaw: number; pitch: number };

const NECK = 1.25, HEAD = 1.95;

/** Turn a head towards a spot. Negative pitch looks up. Anything right in front of the chest just means looking down. */
export function lookAt(seat: Seat, at: { x: number; y: number; z: number }): Look {
  const x = at.x - seat.x, z = at.z - seat.z, far = Math.hypot(x, z);
  if (far < 1.6) return { yaw: 0, pitch: 0.15 };
  const turn = Math.atan2(x, z) - seat.facing, yaw = Math.atan2(Math.sin(turn), Math.cos(turn));
  // The table is seen from above, so heads never tip so far down that the face is lost.
  return { yaw: Math.max(-NECK, Math.min(NECK, yaw)), pitch: Math.max(-0.6, Math.min(0.1, Math.atan2(HEAD - at.y, far) - 0.25)) };
}

/** When somebody starts to stare: whenever they happen to notice. */
export const staresAt = (waiting: Waiting, chance = Math.random) => waiting.since + SLOW_MS + chance() * JOIN_MS;

/** What has someone's attention: nothing much, whoever is being slow, a card on the move, or something everyone should see. */
export type Pull = 'rest' | 'stare' | 'card' | 'event';
/**
 * One person's attention. Everybody notices things in their own time, turns at their own speed, and
 * not always all the way, or a table full of heads would move like a drill squad.
 */
export type Mind = { pull: Pull; next: Pull; from: number; cares: boolean; speed: number; reach: number; off: Look };
export const newMind = (): Mind => ({ pull: 'rest', next: 'rest', from: 0, cares: true, speed: 5, reach: 1, off: { yaw: 0, pitch: 0 } });
/** The quickest anyone notices, and how much longer the slowest may take. */
const NOTICE: Record<Pull, [number, number]> = { rest: [150, 1500], stare: [0, 500], card: [60, 750], event: [40, 550] };

/** Move someone's attention on. Returns true while they have yet to notice the latest thing. */
export function attend(m: Mind, pull: Pull, now: number, chance = Math.random): boolean {
  if (pull !== m.next) {
    const [least, more] = NOTICE[pull];
    m.next = pull;
    m.from = now + least + chance() * more;
  }
  if (m.pull === m.next) return false;
  if (now < m.from) return true;
  Object.assign(m, {
    pull: m.next,
    // Not every card is worth looking up for.
    cares: m.next !== 'card' || chance() < 0.65,
    speed: 2.2 + chance() * 4.5,
    reach: 0.72 + chance() * 0.28,
    off: { yaw: (chance() - 0.5) * 0.24, pitch: (chance() - 0.5) * 0.14 },
  });
  return false;
}
