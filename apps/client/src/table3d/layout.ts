import { COLS, ROWS, type Cell } from '@mole/engine';

/* Table units: a board cell is 1.4 wide and 1 deep. The table top is y = 0,
   +z points at the viewer and the board lies upright for them, whoever they are. */

export const CELL = { w: 1.4, d: 1 };
export const CARD = { w: 1.36, d: 0.971, h: 0.045 };
export const TABLE = { w: 11.2, d: 14.4, corner: 4.6 };
/** Where avatars sit: just outside the table edge. */
const SEAT = { x: 6.25, z: 7.7 };
/** The strip between the board and the seats, for tools and piles. */
const STRIP = { x: 4.35, z: 5.3 };

export type Spot = { x: number; z: number };
export type Seat = Spot & {
  /** Turn around y that makes something face the middle of the table. */
  facing: number;
  /** Where this player's broken tools lie. */
  tools: Spot;
};

export const cellSpot = ({ c, r }: Cell): Spot => ({ x: (c - (COLS - 1) / 2) * CELL.w, z: (r - (ROWS - 1) / 2) * CELL.d });

/** The legal cell a tap meant: the one under it, or a close neighbour, since far cells look small. */
export function nearestCell({ x, z }: Spot, legal: Cell[]): Cell | null {
  let best: Cell | null = null, least = 0.95;
  for (const cell of legal) {
    const s = cellSpot(cell), d = Math.max(Math.abs(s.x - x) / CELL.w, Math.abs(s.z - z) / CELL.d);
    if (d < least) [best, least] = [cell, d];
  }
  return best;
}

/**
 * Seats spaced evenly round the table. You are always at the bottom, and play goes
 * clockwise as seen from above, so the next player is on your left.
 */
export function seatAt(player: number, me: number, n: number): Seat {
  const turn = (((player - me + n) % n) / n) * Math.PI * 2;
  const x = -Math.sin(turn) * SEAT.x, z = Math.cos(turn) * SEAT.z;
  const scale = Math.min(STRIP.x / Math.abs(x || 1e-9), STRIP.z / Math.abs(z || 1e-9));
  return { x, z, facing: Math.atan2(-x, -z), tools: { x: x * scale, z: z * scale } };
}

/** The draw pile goes on the right and discards on the left, as near as fits between the players' tools. */
export function pileSpots(n: number): { deck: Spot; discard: Spot } {
  // Keep clear of tools, and of the patch of table hidden behind anyone sitting on the near side.
  const taken = Array.from({ length: n - 1 }, (_, p) => seatAt(p + 1, 0, n))
    .flatMap((s) => (s.z > 3 ? [s.tools, { x: s.x, z: s.z - 2.2 }] : [s.tools]))
    .filter((t) => t.x > 2);
  const room = (z: number) => Math.min(9, ...taken.map((t) => Math.hypot(t.x - STRIP.x, t.z - z)));
  const options = Array.from({ length: 17 }, (_, i) => 4 - i * 0.5);
  const z = options.find((o) => room(o) >= 1.5) ?? options.reduce((a, b) => (room(b) > room(a) ? b : a));
  return { deck: { x: STRIP.x, z }, discard: { x: -STRIP.x, z } };
}

/** Slides a heap off the board, whichever way is shorter. */
function offBoard({ x, z }: Spot): Spot {
  const dx = 4.1 - Math.abs(x), dz = 5.1 - Math.abs(z);
  if (dx <= 0 || dz <= 0) return { x, z };
  return dx < dz ? { x: Math.sign(x) * 4.1, z } : { x, z: Math.sign(z) * 5.1 };
}
/** How far inside the table's rounded edge a spot is. */
export function insideTable({ x, z }: Spot): number {
  const { w, d, corner } = TABLE, dx = Math.abs(x) - (w / 2 - corner), dz = Math.abs(z) - (d / 2 - corner);
  return corner - (dx > 0 && dz > 0 ? Math.hypot(dx, dz) : Math.max(dx, dz));
}
/** Where each player's gold is heaped: beside their tools, on whichever side has more room. */
export function goldSpots(me: number, n: number): Spot[] {
  const seats = Array.from({ length: n }, (_, p) => seatAt(p, me, n)), piles = pileSpots(n), taken = [piles.deck, piles.discard], out: Spot[] = [];
  for (const [p, { tools, facing }] of seats.entries()) {
    const room = (s: Spot) => Math.min(...taken.map((t) => Math.hypot(t.x - s.x, t.z - s.z)), ...seats.map((o, q) => (q === p ? 9 : Math.hypot(o.tools.x - s.x, o.tools.z - s.z) - 0.4)),
      // The patch hidden behind anyone sitting on the near side.
      ...seats.map((o, q) => (q !== me && o.z > 3 ? Math.hypot(o.x - s.x, o.z - 2.2 - s.z) : 9)));
    const options = [1.5, -1.5, 1.25, -1.25, 1.8, -1.8].map((off) => offBoard({ x: tools.x + Math.cos(facing) * off, z: tools.z - Math.sin(facing) * off }));
    // On the table comes first, then clear of everything else, up to a comfortable distance.
    const score = (s: Spot) => Math.min(0, insideTable(s) - 0.7) * 4 + Math.min(1.3, room(s));
    const spot = options.reduce((x, y) => (score(y) > score(x) + 0.05 ? y : x));
    taken.push(spot);
    out.push(spot);
  }
  return out;
}

/** `side` is how far the camera has moved to the right. */
export type Pose = { pitch: number; distance: number; rise: number; side: number };
export type Region = { width: number; height: number; top: number; bottom: number; left: number; right: number };
type Point = [number, number, number];

export const FOV = 32;
const halfTan = Math.tan((FOV * Math.PI) / 360);
export const LEAN_IN = (74 * Math.PI) / 180;
export const SIT_BACK = (53 * Math.PI) / 180;

const box = (x: number, z0: number, z1: number, y = 0): Point[] => [[-x, y, z0], [x, y, z0], [-x, y, z1], [x, y, z1]];
export const BOARD_POINTS = box((COLS * CELL.w) / 2 + 0.12, -ROWS / 2 - 0.12, ROWS / 2 + 0.12);
/** What to keep in view while watching: the table, and everyone else down to their name tags. */
export function tablePoints(n: number): Point[] {
  const others = Array.from({ length: n - 1 }, (_, i) => seatAt(i + 1, 0, n));
  return [...box(TABLE.w / 2, -2, 2), ...box(2, -TABLE.d / 2, 6.3), ...others.flatMap((s) => box(0.55, 0, 0, 3.5).map(([x, y]): Point => [s.x + x, y, s.z]))];
}

/** The goals, with whoever is leaning over them from the far side. */
export const GOAL_POINTS: Point[] = [...box(3.5, -6, -1.6), ...box(4.3, -7, -7, 2.9)];
/** A player, from their hands to their name. */
export const playerPoints = (s: Spot): Point[] => [...box(1.6, 0, 1), ...box(1.6, 0, 0, 3.7)].map(([dx, y, dz]) => [s.x + dx, y, s.z + dz]);

/** Screen position of a point, from -1 to 1 across and up the whole canvas, before it is shifted onto the region. */
export function project([x, y, z]: Point, { pitch, distance, rise, side }: Pose, aspect: number) {
  const sin = Math.sin(pitch), cos = Math.cos(pitch);
  const depth = distance - y * sin - z * cos;
  return { x: (x - side) / (depth * halfTan * aspect), y: (y * cos - z * sin - rise) / (depth * halfTan) };
}

/** The closest camera at this pitch that fits every point into the free part of the screen, centred. */
export function framePose(points: Point[], pitch: number, view: Region, side = 0): Pose {
  const aspect = view.width / view.height;
  const maxX = (view.right - view.left) / view.width, maxY = (view.bottom - view.top) / view.height;
  const centred = (distance: number) => {
    let lo = -20, hi = 20, pose: Pose = { pitch, distance, rise: 0, side }, top = 0;
    for (let i = 0; i < 30; i++) {
      pose = { pitch, distance, rise: (lo + hi) / 2, side };
      const ys = points.map((p) => project(p, pose, aspect).y);
      top = Math.max(...ys);
      if (top + Math.min(...ys) > 0) lo = pose.rise;
      else hi = pose.rise;
    }
    return { pose, fits: top <= maxY && points.every((p) => Math.abs(project(p, pose, aspect).x) <= maxX) };
  };
  let near = 12, far = 120;
  for (let i = 0; i < 30; i++) {
    const mid = (near + far) / 2;
    if (centred(mid).fits) far = mid;
    else near = mid;
  }
  return centred(far).pose;
}
