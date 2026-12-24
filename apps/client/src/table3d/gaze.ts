import type { Vector3 } from 'three';
import type { Seat } from './layout';

/* Where heads turn. This only ever uses what everyone can see: whose turn it is, how long they have
   taken, and the card on the move. The rest is chance, so no glance can hint at anybody's role. */

/** How long a turn lasts before people start to stare, how much longer the last one takes to join in, and when they fidget. */
export const SLOW_MS = 10_000, JOIN_MS = 4_000, RESTLESS_MS = 25_000;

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

/** When the player in this seat starts to stare: not all at the same moment. */
export const staresAt = (waiting: Waiting, order: number) => waiting.since + SLOW_MS + ((order * 0.37) % 1) * JOIN_MS;
