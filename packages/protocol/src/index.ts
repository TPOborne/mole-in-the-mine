import type { Action, GameEvent, Mode, PlayerView } from '@mole/engine';

export const COLOURS = [
  '#f2c94c', '#5bb0e0', '#e86f8a', '#4cc07d', '#e8845a', '#b28ae8', '#47cbc3', '#f29bc4', '#9aa8b6', '#c98f5a',
] as const;
export const NAME_MAX = 12;
/** No I, L or O, which are easy to misread. */
export const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_LENGTH = 4;
export const isCode = (s: string) => s.length === CODE_LENGTH && [...s].every((c) => CODE_CHARS.includes(c));

export type Profile = { name: string; colour: string };

export type ClientMsg =
  /** Always first. The token puts a returning player back in their seat. */
  | { type: 'hello'; token?: string }
  | { type: 'join'; profile: Profile }
  | { type: 'profile'; profile: Profile }
  | { type: 'leave' }
  | { type: 'action'; action: Action }
  /** Point at another player. Just for show: it changes nothing in the game. */
  | { type: 'point'; at: number }
  // Host only:
  | { type: 'mode'; mode: Mode }
  | { type: 'bot' }
  | { type: 'remove'; seat: number }
  | { type: 'start' }
  | { type: 'next' }
  | { type: 'skip' }
  | { type: 'lobby' };

export type SeatView = Profile & { away: boolean; bot: boolean };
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
};

export type ServerMsg =
  | { type: 'token'; token: string }
  | { type: 'state'; room: RoomView; game: PlayerView | null; events: GameEvent[] }
  | { type: 'point'; from: number; at: number }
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
  // Unmasking the Mole.
  roundEnd: 4600,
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
  const name = [...x.name.replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, NAME_MAX).join('').trim();
  return name ? { name, colour: x.colour as string } : null;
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
    case 'point': return isInt(x.at) ? { type, at: x.at } : null;
    case 'remove': return isInt(x.seat) ? { type, seat: x.seat } : null;
    case 'leave': case 'bot': case 'start': case 'next': case 'skip': case 'lobby': return { type };
    default: return null;
  }
}
