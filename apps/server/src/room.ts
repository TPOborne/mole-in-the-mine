import {
  act, beginPlay, botAct, MAX_PLAYERS, MIN_PLAYERS, newGame, nextRound, RuleError, skipTurn, TEMPERS, viewFor,
  type GameEvent, type GameState, type Mode, type Rng, type Step,
} from '@mole/engine';
import { awardsFor, count, newTally, type Tally } from './awards';
import { CAST, character, COLOURS, durationOf, PLAIN, type ClientMsg, type Look, type Profile, type Reaction, type ServerMsg } from '@mole/protocol';

/** Nobody is timed for longer than this, in case they have put the phone down. */
const LONGEST_THINK = 90_000;
/** How long a player can be gone before the host may skip them. */
export const AWAY_LIMIT = 60_000;

export type Seat = Omit<Profile, 'look'> & {
  /** Missing from rooms saved before there were looks. */
  look?: Look;
  /** Secret. Whoever holds it owns the seat, so it is only ever sent to that player. */
  token: string;
  awaySince: number | null;
  /** Played by the server. Never away, and never the host. */
  bot?: true;
};

/** How this bot plays. */
export const temperOf = (s: Seat) => TEMPERS[character(s.name)?.temper ?? 'steady'];

/** One room, as saved. Seat order is the clockwise order, and seat numbers are the engine's player numbers. */
export type Room = {
  code: string;
  mode: Mode;
  seats: Seat[];
  hostToken: string | null;
  game: GameState | null;
  lockUntil: number;
  /** When the bot whose turn it is will act. */
  botAt: number | null;
  /** For the awards. Missing from rooms saved before there were any. */
  tally?: Tally[];
  touched: number;
};

export const newRoom = (code: string, now: number): Room =>
  ({ code, mode: 'classic', seats: [], hostToken: null, game: null, lockUntil: 0, botAt: null, touched: now });

export type Env = { now: number; rng: Rng; newToken: () => string; pace?: number };
/** Events to play out for everyone, and a token if the sender has just taken a seat. */
export type Outcome = { events: GameEvent[]; token?: string };

/** Whether this player may point at that one. Returns their own seat, or -1. */
export function pointFrom(room: Room, token: string | null, at: number): number {
  const seat = seatOf(room, token);
  return room.game?.phase === 'turn' && seat >= 0 && at !== seat && room.seats[at] ? seat : -1;
}

/** The seat of someone who may react just now, or -1. Any time but while roles are being looked at. */
export function reactFrom(room: Room, token: string | null): number {
  return room.game && room.game.phase !== 'reveal' ? seatOf(room, token) : -1;
}

/** What a bot makes of a move, if anything. It goes only by what the whole table saw, so it gives nothing away. */
export function botReact(seat: number, events: GameEvent[], talk: number, rng: Rng): Reaction | null {
  for (const e of events) {
    if (e.type === 'roundEnd') return rng() < 0.3 * talk ? 'gasp' : null;
    if (!('p' in e) || e.p === seat) continue;
    const often = (chance: number) => rng() < chance * talk;
    if (e.type === 'use' && e.card === 'fix' && e.target === seat && often(0.6)) return 'thumbs';
    if (e.type === 'use' && e.card === 'break' && e.target !== seat && often(0.1)) return 'laugh';
    if (e.type === 'rock' && often(0.15)) return 'gasp';
    if (e.type === 'claim' && often(0.15)) return 'hmm';
  }
  return null;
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
  for (let i = 1; i < n; i++) if (!room.seats[(host + i) % n]!.bot && room.seats[(host + i) % n]!.awaySince === null) return (host + i) % n;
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
    if (s.bot) continue;
    const here = connected.has(s.token);
    if (here === (s.awaySince === null)) continue;
    s.awaySince = here ? null : now;
    changed = true;
  }
  return changed;
}

/** Move the game on, and work out when the next bot should act. */
function advance(room: Room, { state, events }: Step, { now, rng, pace = 1 }: Env): Outcome {
  // Bots have nothing to hide their screens from, so they are ready at once.
  room.seats.forEach((s, i) => {
    if (!s.bot || state.phase !== 'reveal' || state.ready[i]) return;
    const step = act(state, i, { type: 'ready' }, rng);
    state = step.state;
    events = [...events, ...step.events];
  });
  if (room.tally) count(room.tally, events, state);
  room.game = state;
  room.lockUntil = now + durationOf(events) * pace;
  // A pause before each move, so that people can follow what the bots are doing.
  const up = room.seats[state.cur]!, think = (state.acted ? 250 + rng() * 200 : 450 + rng() * 600) * temperOf(up).think;
  room.botAt = state.phase === 'turn' && up.bot ? room.lockUntil + think * pace : null;
  return { events };
}

/** Play the next move for the bot whose turn it is. It sees only what a person in its seat would. */
export function playBot(room: Room, env: Env): Outcome {
  const g = room.game!;
  try {
    return advance(room, act(g, g.cur, botAct(viewFor(g, g.cur), env.rng, temperOf(room.seats[g.cur]!)), env.rng), env);
  } catch (e) {
    // This should never happen, but one bad idea from a bot must not freeze the game.
    console.error(e);
    return advance(room, skipTurn(g, env.rng), env);
  }
}

/** Carry out one message (changes `room`). Throws `RuleError`, leaving the room as it was, if it is not allowed. */
export function handle(room: Room, token: string | null, msg: Exclude<ClientMsg, { type: 'hello' | 'point' | 'react' }>, env: Env): Outcome {
  const { now, rng } = env;
  const seat = seatOf(room, token);
  const free = ({ name, colour }: Pick<Profile, 'name' | 'colour'>, except = -1) => {
    const others = room.seats.filter((_, i) => i !== except);
    check(!others.some((s) => s.name.toLowerCase() === name.toLowerCase()), 'Someone already has that name.');
    check(!others.some((s) => s.colour === colour), 'Someone already has that colour.');
  };
  const removeSeat = (i: number) => {
    const [gone] = room.seats.splice(i, 1), people = room.seats.filter((s) => !s.bot);
    if (gone!.token === room.hostToken) room.hostToken = (people.find((s) => s.awaySince === null) ?? people[0])?.token ?? null;
  };
  const apply = (step: Step) => advance(room, step, env);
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
      {
        const step = act(game, seat, msg.action, rng), mine = room.tally?.[seat];
        if (mine && game.phase === 'turn') {
          mine.thinkMs += Math.min(LONGEST_THINK, now - room.lockUntil);
          // Saying what a Map showed is part of the same turn.
          if (!game.acted) mine.turns++;
        }
        return apply(step);
      }
  }

  check(seat === hostSeat(room, now), 'Only the host can do that.');
  switch (msg.type) {
    case 'mode':
      check(!game, 'You can only change this in the lobby.');
      room.mode = msg.mode;
      return done;
    case 'bot': {
      check(!game, 'You can only add bots in the lobby.');
      check(room.seats.length < MAX_PLAYERS, 'This game is full.');
      const any = <T>(list: readonly T[]) => list[Math.floor(rng() * list.length)]!;
      const { name, look } = any(CAST.filter((c) => !room.seats.some((s) => s.name.toLowerCase() === c.name.toLowerCase())));
      // Leaves people the colours they are shown first, for as long as there are others.
      const colours = COLOURS.filter((c) => !room.seats.some((s) => s.colour === c)), colour = any(colours.length > 4 ? colours.slice(3) : colours);
      room.seats.push({ name, colour, look, token: env.newToken(), awaySince: null, bot: true });
      return done;
    }
    case 'remove':
      check(!game, 'You can only remove players in the lobby.');
      check(msg.seat !== seat && room.seats[msg.seat], 'You can’t remove that player.');
      removeSeat(msg.seat);
      return done;
    case 'start':
      check(!game || game.phase === 'gameEnd', 'The game has already started.');
      check(room.seats.length >= MIN_PLAYERS, `You need at least ${MIN_PLAYERS} players.`);
      check(room.seats.every((s) => s.awaySince === null), 'Everyone needs to be connected to start.');
      room.tally = room.seats.map(newTally);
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
      room.botAt = null;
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
      seats: room.seats.map(({ name, colour, look, awaySince, bot }) => ({ name, colour, look: look ?? PLAIN, away: awaySince !== null, bot: !!bot })),
      you: seat < 0 ? null : seat,
      host: hostSeat(room, now),
      lockMs: Math.max(0, room.lockUntil - now),
      skipMs: at === null ? null : Math.max(0, at - now),
      playing: room.game !== null,
      awards: room.game?.phase === 'gameEnd' && room.tally ? awardsFor(room.tally, room.seats.map((s) => !!s.bot)) : null,
    },
    game: room.game && seat >= 0 ? viewFor(room.game, seat) : null,
    events: seat >= 0 ? events : [],
  };
}
