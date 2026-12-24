import { edges, rotate } from './deck';
import type { Board, BoardCard, CardFace, Cell, Edges, GoalKind, Tool, ToolState } from './types';

export const COLS = 5;
export const ROWS = 9;
export const START: Cell = { c: 2, r: 8 };
/** Left, middle and right goal cards along the top row. */
export const GOALS: readonly Cell[] = [{ c: 0, r: 0 }, { c: 2, r: 0 }, { c: 4, r: 0 }];

export const key = ({ c, r }: Cell) => `${c},${r}`;
const SIDES = [0, 1, 2, 3] as const;
const STEP = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;
const neighbour = ({ c, r }: Cell, side: 0 | 1 | 2 | 3): Cell => ({ c: c + STEP[side][0], r: r + STEP[side][1] });
const facing = (side: 0 | 1 | 2 | 3) => ((side + 2) % 4) as 0 | 1 | 2 | 3;
const faceDown = (x: BoardCard) => x.kind === 'goal' && !x.revealed;
const onBoard = ({ c, r }: Cell) =>
  Number.isInteger(c) && Number.isInteger(r) && c >= 0 && r >= 0 && c < COLS && r < ROWS;

/** Every card joined to the start. Dead ends are reached, but pass nothing on. */
export function reach(board: Board): Set<string> {
  const seen = new Set([key(START)]);
  const queue = [START];
  for (let at = queue.shift(); at; at = queue.shift()) {
    const x = board[key(at)]!;
    if (x.dead) continue;
    for (const i of SIDES) {
      if (!x.e[i]) continue;
      const next = neighbour(at, i), nk = key(next), y = board[nk];
      if (!y || seen.has(nk) || faceDown(y) || !y.e[facing(i)]) continue;
      seen.add(nk);
      queue.push(next);
    }
  }
  return seen;
}

export function canPlace(board: Board, e: Edges, cell: Cell, reached = reach(board)): boolean {
  if (!onBoard(cell) || board[key(cell)]) return false;
  let linked = false;
  for (const i of SIDES) {
    const nk = key(neighbour(cell, i)), y = board[nk];
    if (!y || faceDown(y)) continue;
    if (e[i] !== y.e[facing(i)]) return false;
    if (e[i] && !y.dead && reached.has(nk)) linked = true;
  }
  return linked;
}

/** Works on the server's board and on a player's view of it. */
export function legalCells(board: Board, e: Edges): Cell[] {
  const reached = reach(board), out: Cell[] = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (canPlace(board, e, { c, r }, reached)) out.push({ c, r });
  return out;
}

export const canCollapse = (board: Board, cell: Cell) => onBoard(cell) && board[key(cell)]?.kind === 'path';
export const anyBroken = (t: ToolState) => t.pick || t.lamp || t.cart;

/** Which tools a Break or Fix would change on this player. Empty means not a legal target. */
export function affectedTools(card: CardFace, target: number, me: number, broken: ToolState[]): Tool[] {
  const tools = broken[target];
  if (!tools || (card.t !== 'break' && card.t !== 'fix')) return [];
  if (card.t === 'break') return target === me ? [] : card.tools.filter((t) => !tools[t]);
  return card.tools.filter((t) => tools[t]);
}

/** The side on which a tunnel from the start opens onto this goal, if any. */
function openingOnto(board: Board, cell: Cell, reached: Set<string>) {
  return SIDES.find((i) => {
    const nk = key(neighbour(cell, i)), y = board[nk];
    return y && reached.has(nk) && !y.dead && y.e[facing(i)];
  });
}
/** Goals (0 to 2) that a tunnel from the start has reached. Works on a player's view. */
export function reachedGoals(board: Board): number[] {
  const reached = reach(board);
  return GOALS.flatMap((cell, i) => (openingOnto(board, cell, reached) === undefined ? [] : [i]));
}

/**
 * How many more cards it would take, at best, to join the start to each goal: 0 if it is
 * already joined, or Infinity if the way is blocked.
 */
export function cardsToGoals(board: Board): number[] {
  const reached = reach(board), steps = new Map<string, number>(), queue: Cell[] = [];
  const visit = (cell: Cell, n: number) => {
    const k = key(cell);
    if (!onBoard(cell) || board[k] || steps.has(k)) return;
    steps.set(k, n);
    queue.push(cell);
  };
  for (const k of reached) {
    const x = board[k]!, [c, r] = k.split(',').map(Number) as [number, number];
    if (!x.dead) for (const i of SIDES) if (x.e[i]) visit(neighbour({ c, r }, i), 1);
  }
  for (let at = queue.shift(); at; at = queue.shift()) for (const i of SIDES) visit(neighbour(at, i), steps.get(key(at))! + 1);
  return GOALS.map((cell) =>
    openingOnto(board, cell, reached) !== undefined ? 0 : Math.min(...SIDES.map((i) => steps.get(key(neighbour(cell, i))) ?? Infinity)));
}

/**
 * Flip every goal that a tunnel from the start now reaches (mutates `board`).
 * If one card reaches both gold and coal, gold wins.
 */
export function revealGoals(board: Board): { found: GoalKind | null; flipped: { goal: number; kind: GoalKind }[] } {
  const flipped: { goal: number; kind: GoalKind }[] = [];
  for (let changed = true; changed; ) {
    changed = false;
    const reached = reach(board);
    GOALS.forEach((cell, gi) => {
      const g = board[key(cell)]!;
      if (g.kind !== 'goal' || g.revealed) return;
      const side = openingOnto(board, cell, reached);
      if (side === undefined) return;
      g.revealed = true;
      // A coal card is a curve, turned so that it joins the tunnel that found it.
      if (g.goal === 'coal') {
        let e = edges(g.curve ?? 'NW');
        while (!e[side]) e = rotate(e, 1);
        g.e = e;
      }
      flipped.push({ goal: gi, kind: g.goal! });
      changed = true;
    });
  }
  const found = flipped.some((f) => f.kind === 'gold') ? 'gold' : flipped.length ? 'coal' : null;
  return { found, flipped };
}
