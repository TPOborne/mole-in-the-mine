import {
  act, beginPlay, MAX_PLAYERS, MIN_PLAYERS, newGame, nextRound, RuleError, skipTurn, viewFor,
  type GameEvent, type GameState, type Mode, type Rng, type Step,
} from '@mole/engine';
import { durationOf, type ClientMsg, type Profile, type ServerMsg } from '@mole/protocol';

/** How long a player can be gone before the host may skip them. */
export const AWAY_LIMIT = 60_000;

export type Seat = Profile & {
  /** Secret. Whoever holds it owns the seat, so it is only ever sent to that player. */
  token: string;
  awaySince: number | null;
};

/** One room, as saved. Seat order is the clockwise order, and seat numbers are the engine's player numbers. */
export type Room = {
  code: string;
  mode: Mode;
  seats: Seat[];
  hostToken: string | null;
  game: GameState | null;
  lockUntil: number;
  touched: number;
};

export const newRoom = (code: string, now: number): Room =>
  ({ code, mode: 'classic', seats: [], hostToken: null, game: null, lockUntil: 0, touched: now });

export type Env = { now: number; rng: Rng; newToken: () => string; pace?: number };
/** Events to play out for everyone, and a token if the sender has just taken a seat. */
export type Outcome = { events: GameEvent[]; token?: string };

/** Whether this player may point at that one. Returns their own seat, or -1. */
export function pointFrom(room: Room, token: string | null, at: number): number {
  const seat = seatOf(room, token);
  return room.game?.phase === 'turn' && seat >= 0 && at !== seat && room.seats[at] ? seat : -1;
}

function check(ok: unknown, why: string): asserts ok {
  if (!ok) throw new RuleError(why);
}

const seatOf = (room: Room, token: string | null) => (token ? room.seats.findIndex((s) => s.token === token) : -1);
const goneFor = (s: Seat, now: number) => (s.awaySince === null ? -1 : now - s.awaySince);

/** The host, or the next connected player once the host has been away too long. */
export function hostSeat(room: Room, now: number): number {
  const host = Math.max(0, seatOf(room, room.hostToken)), n = room.seats.length;
  if (!n || goneFor(room.seats[host]!, now) < AWAY_LIMIT) return host;
  for (let i = 1; i < n; i++) if (room.seats[(host + i) % n]!.awaySince === null) return (host + i) % n;
  return host;
}

/** When the host may skip whoever the game is waiting for, or null if they are all connected. */
export function skipAt(room: Room): number | null {
  const g = room.game;
  if (!g || (g.phase !== 'turn' && g.phase !== 'reveal')) return null;
  const waiting = g.phase === 'turn' ? [room.seats[g.cur]!] : room.seats.filter((_, i) => !g.ready[i]);
  if (waiting.some((s) => s.awaySince === null)) return null;
  return Math.max(...waiting.map((s) => s.awaySince! + AWAY_LIMIT));
}

/** Record who is connected. Returns true if anything changed. */
export function syncPresence(room: Room, connected: ReadonlySet<string>, now: number): boolean {
  let changed = false;
  for (const s of room.seats) {
    const here = connected.has(s.token);
    if (here === (s.awaySince === null)) continue;
    s.awaySince = here ? null : now;
    changed = true;
  }
  return changed;
}

/** Carry out one message (changes `room`). Throws `RuleError`, leaving the room as it was, if it is not allowed. */
export function handle(room: Room, token: string | null, msg: Exclude<ClientMsg, { type: 'hello' | 'point' }>, env: Env): Outcome {
  const { now, rng } = env;
  const seat = seatOf(room, token);
  const free = ({ name, colour }: Profile, except = -1) => {
    const others = room.seats.filter((_, i) => i !== except);
    check(!others.some((s) => s.name.toLowerCase() === name.toLowerCase()), 'Someone already has that name.');
    check(!others.some((s) => s.colour === colour), 'Someone already has that colour.');
  };
  const removeSeat = (i: number) => {
    const [gone] = room.seats.splice(i, 1);
    if (gone!.token === room.hostToken) room.hostToken = (room.seats.find((s) => s.awaySince === null) ?? room.seats[0])?.token ?? null;
  };
  const apply = ({ state, events }: Step): Outcome => {
    room.game = state;
    room.lockUntil = now + durationOf(events) * (env.pace ?? 1);
    return { events };
  };
  const done: Outcome = { events: [] };

  if (msg.type === 'join') {
    check(seat < 0, 'You have already joined.');
    check(!room.game, 'This game has already started.');
    check(room.seats.length < MAX_PLAYERS, 'This game is full.');
    free(msg.profile);
    const mine = env.newToken();
    room.seats.push({ ...msg.profile, token: mine, awaySince: null });
    room.hostToken ??= mine;
    return { events: [], token: mine };
  }
  check(seat >= 0, 'Join the game first.');
  const game = room.game;

  switch (msg.type) {
    case 'profile':
      check(!game, 'You can only change this in the lobby.');
      free(msg.profile, seat);
      Object.assign(room.seats[seat]!, msg.profile);
      return done;
    case 'leave':
      check(!game, 'The game has already started.');
      removeSeat(seat);
      return done;
    case 'action':
      check(game, 'The game has not started.');
      check(msg.action.type === 'ready' || now >= room.lockUntil, 'Wait for the last card to land.');
      return apply(act(game, seat, msg.action, rng));
  }

  check(seat === hostSeat(room, now), 'Only the host can do that.');
  switch (msg.type) {
    case 'mode':
      check(!game, 'You can only change this in the lobby.');
      room.mode = msg.mode;
      return done;
    case 'remove':
      check(!game, 'You can only remove players in the lobby.');
      check(msg.seat !== seat && room.seats[msg.seat], 'You can’t remove that player.');
      removeSeat(msg.seat);
      return done;
    case 'start':
      check(!game || game.phase === 'gameEnd', 'The game has already started.');
      check(room.seats.length >= MIN_PLAYERS, `You need at least ${MIN_PLAYERS} players.`);
      check(room.seats.every((s) => s.awaySince === null), 'Everyone needs to be connected to start.');
      return apply(newGame(room.seats.length, room.mode, rng));
    case 'next':
      check(game, 'The game has not started.');
      return apply(nextRound(game, rng));
    case 'skip': {
      const at = skipAt(room);
      check(game && at !== null && now >= at, 'You can only skip a player who has been away for a minute.');
      check(now >= room.lockUntil, 'Wait for the last card to land.');
      return apply(game.phase === 'reveal' ? beginPlay(game) : skipTurn(game, rng));
    }
    case 'lobby':
      room.game = null;
      room.lockUntil = 0;
      return done;
  }
}

/** Everything one connection may see. The only place where room data turns into a message. */
export function stateFor(room: Room, token: string | null, now: number, events: GameEvent[] = []): ServerMsg {
  const seat = seatOf(room, token), at = skipAt(room);
  return {
    type: 'state',
    room: {
      code: room.code,
      mode: room.mode,
      seats: room.seats.map(({ name, colour, awaySince }) => ({ name, colour, away: awaySince !== null })),
      you: seat < 0 ? null : seat,
      host: hostSeat(room, now),
      lockMs: Math.max(0, room.lockUntil - now),
      skipMs: at === null ? null : Math.max(0, at - now),
      playing: room.game !== null,
    },
    game: room.game && seat >= 0 ? viewFor(room.game, seat) : null,
    events: seat >= 0 ? events : [],
  };
}
