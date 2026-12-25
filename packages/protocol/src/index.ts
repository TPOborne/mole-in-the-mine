import type { Action, GameEvent, Mode, PlayerView, TEMPERS } from '@mole/engine';

export const COLOURS = [
  '#f2c94c', '#5bb0e0', '#e86f8a', '#4cc07d', '#e8845a', '#b28ae8', '#47cbc3', '#f29bc4', '#9aa8b6', '#c98f5a',
] as const;
export const NAME_MAX = 12;
/** No I, L or O, which are easy to misread. */
export const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_LENGTH = 4;
export const isCode = (s: string) => s.length === CODE_LENGTH && [...s].every((c) => CODE_CHARS.includes(c));

/**
 * What people can choose to look like. A look is a choice from each list, by number, and everyone
 * picks from the same lists, so it says nothing about their role. New choices go at the end.
 */
export const LOOKS = {
  skin: ['#f3d3b3', '#e9bd93', '#cf9868', '#a8714a', '#8a5a3c', '#6b442d'],
  hair: ['None', 'Short', 'Curly', 'Long', 'Bunches', 'Bun'],
  tint: ['#2b1d14', '#6b4226', '#b5763a', '#e2bd6a', '#b84a2b', '#cfcac3'],
  beard: ['None', 'Moustache', 'Goatee', 'Full beard'],
  hat: ['Helmet', 'Flat cap', 'Bobble hat', 'Cowboy hat', 'Top hat', 'No hat'],
  glasses: ['None', 'Round', 'Square', 'Shades'],
} as const;
export type Look = Record<keyof typeof LOOKS, number>;
const PARTS = Object.keys(LOOKS) as (keyof Look)[];
export const PLAIN: Look = { skin: 1, hair: 0, tint: 0, beard: 0, hat: 0, glasses: 0 };
export const randomLook = (rng: () => number): Look =>
  Object.fromEntries(PARTS.map((k) => [k, Math.floor(rng() * LOOKS[k].length)])) as Look;

export type Profile = { name: string; colour: string; look: Look };

/** The computer players: always the same characters, with the same habits. */
export type Character = { name: string; about: string; temper: keyof typeof TEMPERS; look: Look };
const bot = (name: string, about: string, temper: Character['temper'], ...[skin, hair, tint, beard, hat, glasses]: number[]): Character =>
  ({ name, about, temper, look: { skin, hair, tint, beard, hat, glasses } as Look });
export const CAST: readonly Character[] = [
  bot('Digby', 'Steady old hand', 'steady', 1, 1, 5, 3, 0, 0),
  bot('Flint', 'Quick to anger', 'hothead', 2, 1, 4, 1, 3, 0),
  bot('Pebble', 'Thinks it through', 'careful', 0, 4, 3, 0, 0, 1),
  bot('Dusty', 'Points at everyone', 'chatty', 3, 2, 0, 2, 1, 0),
  bot('Nugget', 'Always peeking', 'nosy', 1, 2, 2, 0, 2, 1),
  bot('Ruby', 'Short fuse', 'hothead', 0, 3, 4, 0, 0, 0),
  bot('Cole', 'Hard to read', 'sly', 4, 1, 0, 1, 4, 3),
  bot('Amber', 'Loves a gossip', 'chatty', 1, 3, 2, 0, 5, 2),
  bot('Rocky', 'Acts first', 'hothead', 5, 0, 0, 3, 0, 0),
  bot('Slate', 'Says very little', 'sly', 2, 5, 0, 0, 1, 2),
  bot('Marge', 'Seen it all before', 'steady', 0, 2, 5, 0, 1, 1),
  bot('Boulder', 'Slow but sure', 'careful', 3, 1, 1, 3, 2, 0),
  bot('Opal', 'Needs to know', 'nosy', 4, 5, 0, 0, 0, 1),
  bot('Gus', 'Dependable', 'steady', 1, 0, 1, 1, 1, 0),
  bot('Pip', 'Can’t sit still', 'nosy', 2, 2, 3, 0, 2, 0),
  bot('Mabel', 'Measures twice', 'careful', 5, 4, 0, 0, 5, 2),
  bot('Sooty', 'Up to something', 'sly', 3, 3, 0, 2, 4, 0),
  bot('Clint', 'Shoots first', 'hothead', 1, 1, 2, 2, 3, 3),
  bot('Hettie', 'Never stops talking', 'chatty', 4, 2, 5, 0, 3, 1),
  bot('Tuck', 'Honest graft', 'steady', 5, 1, 0, 1, 2, 0),
];
export const character = (name: string) => CAST.find((c) => c.name === name);

/** What people can say without words. */
export const REACTIONS = ['laugh', 'gasp', 'hmm', 'thumbs'] as const;
export type Reaction = (typeof REACTIONS)[number];
/** How long a reaction shows for, and the shortest time between two from the same person. */
export const REACT_MS = 2200, REACT_GAP = 1200;

export type ClientMsg =
  /** Always first. The token puts a returning player back in their seat. */
  | { type: 'hello'; token?: string }
  | { type: 'join'; profile: Profile }
  | { type: 'profile'; profile: Profile }
  | { type: 'leave' }
  | { type: 'action'; action: Action }
  /** Point at another player. Just for show: it changes nothing in the game. */
  | { type: 'point'; at: number }
  /** Laugh, gasp and so on. Also just for show. */
  | { type: 'react'; kind: Reaction }
  // Host only:
  | { type: 'mode'; mode: Mode }
  | { type: 'bot' }
  | { type: 'remove'; seat: number }
  | { type: 'start' }
  | { type: 'next' }
  | { type: 'skip' }
  | { type: 'lobby' };

export type SeatView = Profile & { away: boolean; bot: boolean };
/** Silly prizes for the end of a game, with the number that won each one. */
export type Award = { kind: 'digger' | 'vandal' | 'friend' | 'fibber' | 'suspect' | 'nosy' | 'slow'; seat: number; n: number };
export type RoomView = {
  code: string;
  mode: Mode;
  seats: SeatView[];
  /** Your seat, or null if you have not joined. */
  you: number | null;
  /** The host, or whoever is standing in while the host is away. */
  host: number;
  /** Milliseconds until the next action is accepted, so that animations can finish. */
  lockMs: number;
  /** Set while the game waits for someone who has dropped out: milliseconds until the host may skip them. */
  skipMs: number | null;
  playing: boolean;
  /** Only once the whole game is over, as some of them would give the Moles away. */
  awards: Award[] | null;
};

export type ServerMsg =
  | { type: 'token'; token: string }
  | { type: 'state'; room: RoomView; game: PlayerView | null; events: GameEvent[] }
  | { type: 'point'; from: number; at: number }
  | { type: 'react'; from: number; kind: Reaction }
  | { type: 'error'; message: string };

/** Heartbeat: the server sends it and the page echoes it back. */
export const BEAT = 'hb';
/** Quick check by the page that its connection is still alive. */
export const PING = 'ping';
export const PONG = 'pong';
export const CLOSE = { noRoom: 4004, elsewhere: 4001, silent: 4000 } as const;

/** How long each event takes to play out on the table, in milliseconds. */
const DURATION: Partial<Record<GameEvent['type'], number>> = {
  dig: 1200, use: 1200, map: 1500, rock: 1200, discard: 1200, draw: 500, reveal: 400,
  // Unmasking the Mole, and handing out the gold.
  roundEnd: 5400,
};
/** A goal that a tunnel has just reached turns over slowly. */
const SUSPENSE_MS = 2400;
/** How long a player points for, and so the shortest time between two points. */
export const POINT_MS = 1700;
/** The event that everyone holds their breath for, if there is one. */
export const suspenseOf = (events: GameEvent[]) => (events[0]?.type === 'dig' ? events.find((e) => e.type === 'reveal') : undefined);
export const durationsOf = (events: GameEvent[]) => {
  const slow = suspenseOf(events);
  return events.map((e) => (e === slow ? SUSPENSE_MS : DURATION[e.type] ?? 0));
};
export const durationOf = (events: GameEvent[]) => durationsOf(events).reduce((sum, ms) => sum + ms, 0);

/* ---------- checking what clients send ---------- */

type Raw = Record<string, unknown>;
const isObj = (x: unknown): x is Raw => typeof x === 'object' && x !== null && !Array.isArray(x);
const isInt = (x: unknown): x is number => Number.isInteger(x);
const isStr = (x: unknown): x is string => typeof x === 'string' && x.length <= 64;

function profile(x: unknown): Profile | null {
  if (!isObj(x) || !isStr(x.name) || !COLOURS.some((c) => c === x.colour)) return null;
  const l = x.look === undefined ? PLAIN : isObj(x.look) ? x.look : null;
  if (!l || !PARTS.every((k) => isInt(l[k]) && Number(l[k]) >= 0 && Number(l[k]) < LOOKS[k].length)) return null;
  const look = Object.fromEntries(PARTS.map((k) => [k, l[k]])) as Look;
  const name = [...x.name.replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, NAME_MAX).join('').trim();
  return name ? { name, colour: x.colour as string, look } : null;
}

function action(x: unknown): Action | null {
  if (!isObj(x)) return null;
  const cell = isObj(x.cell) && isInt(x.cell.c) && isInt(x.cell.r) ? { c: x.cell.c, r: x.cell.r } : null;
  const { type, card, goal, target, flipped, v } = x;
  switch (type) {
    case 'ready': case 'endTurn': return { type };
    case 'discard': return isStr(card) ? { type, card } : null;
    case 'dig': return isStr(card) && cell && typeof flipped === 'boolean' ? { type, card, cell, flipped } : null;
    case 'rock': return isStr(card) && cell ? { type, card, cell } : null;
    case 'map': return isStr(card) && isInt(goal) ? { type, card, goal } : null;
    case 'use': return isStr(card) && isInt(target) ? { type, card, target } : null;
    case 'claim': return isInt(goal) && (v === 'gold' || v === 'coal') ? { type, goal, v } : null;
    default: return null;
  }
}

/** Rebuild a message from untrusted text, keeping only known fields. Null if it makes no sense. */
export function parseClientMsg(text: unknown): ClientMsg | null {
  if (typeof text !== 'string' || text.length > 1000) return null;
  let x: unknown;
  try {
    x = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObj(x)) return null;
  const { type } = x;
  switch (type) {
    case 'hello': return isStr(x.token) ? { type, token: x.token } : { type };
    case 'join': case 'profile': {
      const p = profile(x.profile);
      return p && { type, profile: p };
    }
    case 'action': {
      const a = action(x.action);
      return a && { type, action: a };
    }
    case 'mode': return x.mode === 'classic' || x.mode === 'calm' || x.mode === 'wild' ? { type, mode: x.mode } : null;
    case 'react': return REACTIONS.some((k) => k === x.kind) ? { type, kind: x.kind as Reaction } : null;
    case 'point': return isInt(x.at) ? { type, at: x.at } : null;
    case 'remove': return isInt(x.seat) ? { type, seat: x.seat } : null;
    case 'leave': case 'bot': case 'start': case 'next': case 'skip': case 'lobby': return { type };
    default: return null;
  }
}
