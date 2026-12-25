import type { GameEvent } from '@mole/engine';
import { describe, expect, it } from 'vitest';
import { CAST, COLOURS, durationOf, LOOKS, PLAIN, parseClientMsg, type ClientMsg } from '@mole/protocol';
import { awardsFor, newTally } from '../src/awards';
import { AWAY_LIMIT, botReact, handle, hostSeat, newRoom, playBot, pointFrom, reactFrom, skipAt, stateFor, syncPresence, type Room } from '../src/room';

let clock = 1_000_000, tokens = 0;
const env = () => ({ now: clock, rng: Math.random, newToken: () => `secret-${tokens++}` });
type Msg = Exclude<ClientMsg, { type: 'hello' | 'point' | 'react' }>;
const send = (room: Room, seat: number, msg: Msg) => handle(room, room.seats[seat]?.token ?? null, msg, env());
const join = (room: Room, name: string, colour: string = COLOURS[room.seats.length]!) =>
  handle(room, null, { type: 'join', profile: { name, colour, look: PLAIN } }, env()).token!;

function lobby(...names: string[]) {
  const room = newRoom('ABCD', clock);
  names.forEach((n) => join(room, n));
  return room;
}
function playing() {
  const room = lobby('Tom', 'Bea', 'Ben');
  send(room, 0, { type: 'start' });
  room.seats.forEach((_, i) => send(room, i, { type: 'action', action: { type: 'ready' } }));
  return room;
}
const leaveOnly = (room: Room, ...here: number[]) => syncPresence(room, new Set(here.map((i) => room.seats[i]!.token)), clock);

describe('lobby', () => {
  it('keeps names and colours unique, and the size to 10', () => {
    const room = lobby('Tom');
    expect(() => join(room, 'tom')).toThrow(/name/);
    expect(() => join(room, 'Bea', COLOURS[0])).toThrow(/colour/);
    for (let i = 1; i < 10; i++) join(room, `P${i}`);
    expect(() => join(room, 'Extra', COLOURS[0])).toThrow(/full/);
  });

  it('lets only the host choose the mode, remove players and start with 3 or more', () => {
    const room = lobby('Tom', 'Bea');
    expect(() => send(room, 1, { type: 'mode', mode: 'wild' })).toThrow(/host/);
    expect(() => send(room, 0, { type: 'start' })).toThrow(/at least 3/);
    join(room, 'Ben');
    expect(() => send(room, 1, { type: 'start' })).toThrow(/host/);
    send(room, 0, { type: 'mode', mode: 'calm' });
    send(room, 0, { type: 'start' });
    expect(room.game).toMatchObject({ mode: 'calm', n: 3 });
    expect(() => join(room, 'Late')).toThrow(/started/);
  });

  it('hands the lobby to someone else if the host leaves', () => {
    const room = lobby('Tom', 'Bea');
    send(room, 0, { type: 'leave' });
    expect(room.seats[hostSeat(room, clock)]!.name).toBe('Bea');
  });
});

describe('playing', () => {
  it('makes the next action wait until the card has landed', () => {
    const room = playing(), cur = room.game!.cur;
    const { events } = send(room, cur, { type: 'action', action: { type: 'discard', card: room.game!.hands[cur]![0]!.id } });
    const next = (cur + 1) % 3, discard = { type: 'action', action: { type: 'discard', card: room.game!.hands[next]![0]!.id } } as const;
    expect(room.game!.cur).toBe(next);
    expect(() => send(room, next, discard)).toThrow(/Wait/);
    clock += durationOf(events);
    send(room, next, discard);
    expect(room.game!.cur).toBe((next + 1) % 3);
  });

  it('keeps an absent player’s seat, and lets the host skip them after a minute', () => {
    const room = playing();
    room.game!.cur = 1;
    const hand = room.game!.hands[1];
    leaveOnly(room, 0, 2);
    expect(() => send(room, 0, { type: 'skip' })).toThrow(/minute/);
    syncPresence(room, new Set(room.seats.map((s) => s.token)), clock);
    expect(skipAt(room)).toBeNull();
    expect(stateFor(room, room.seats[1]!.token, clock)).toMatchObject({ room: { you: 1 }, game: { hand } });

    leaveOnly(room, 0, 2);
    clock += AWAY_LIMIT;
    expect(() => send(room, 2, { type: 'skip' })).toThrow(/host/);
    send(room, 0, { type: 'skip' });
    expect(room.game!.cur).toBe(2);
  });

  it('lets seated players point at each other, but not at themselves or before the game', () => {
    const room = playing(), tom = room.seats[0]!.token;
    expect([pointFrom(room, tom, 2), pointFrom(room, tom, 0), pointFrom(room, tom, 9), pointFrom(room, null, 1)]).toEqual([0, -1, -1, -1]);
    expect(pointFrom(lobby('Tom', 'Bea'), null, 1)).toBe(-1);
  });

  it('lets seated players react during the game, but not while roles are secret or from outside', () => {
    const room = playing(), tom = room.seats[0]!.token;
    expect([reactFrom(room, tom), reactFrom(room, null), reactFrom(room, 'nobody')]).toEqual([0, -1, -1]);
    room.game!.phase = 'reveal';
    expect([reactFrom(room, tom), reactFrom(lobby('Tom'), null)]).toEqual([-1, -1]);
    expect(parseClientMsg('{"type":"react","kind":"laugh","from":2}')).toEqual({ type: 'react', kind: 'laugh' });
    expect(parseClientMsg('{"type":"react","kind":"<b>"}')).toBeNull();
  });

  it('lets the next player stand in for an absent host', () => {
    const room = playing();
    room.game!.cur = 0;
    leaveOnly(room, 1, 2);
    expect(hostSeat(room, clock)).toBe(0);
    clock += AWAY_LIMIT;
    expect(hostSeat(room, clock)).toBe(1);
    send(room, 1, { type: 'skip' });
    expect(room.game!.cur).toBe(1);
  });
});

describe('bots', () => {
  const withBots = () => {
    const room = lobby('Tom');
    send(room, 0, { type: 'bot' });
    send(room, 0, { type: 'bot' });
    return room;
  };

  it('fill seats for the host only, with their own names and colours, and can be removed', () => {
    const room = withBots();
    join(room, 'Bea');
    expect(() => send(room, 3, { type: 'bot' })).toThrow(/host/);
    expect(new Set(room.seats.map((s) => s.name)).size + new Set(room.seats.map((s) => s.colour)).size).toBe(8);
    send(room, 0, { type: 'remove', seat: 1 });
    expect(room.seats.map((s) => !!s.bot)).toEqual([false, true, false]);
  });

  it('are picked at random from a cast of characters, never twice in a room', () => {
    expect(new Set(CAST.map((c) => c.name)).size).toBe(CAST.length);
    const first = new Set(Array.from({ length: 60 }, () => {
      const room = lobby('Tom');
      for (let i = 0; i < 9; i++) send(room, 0, { type: 'bot' });
      expect(new Set(room.seats.map((s) => s.name)).size).toBe(10);
      expect(new Set(room.seats.map((s) => s.colour)).size).toBe(10);
      return room.seats[1]!.name;
    }));
    expect(first.size).toBeGreaterThan(8);
  });

  it('thank people who mend their tools, and take no notice of their own moves', () => {
    const fix: GameEvent = { type: 'use', p: 0, target: 1, card: 'fix', cardTools: ['pick'], tools: ['pick'] };
    expect(botReact(1, [fix], 1, () => 0)).toBe('thumbs');
    expect(botReact(2, [fix], 1, () => 0)).toBeNull();
    expect(botReact(0, [{ type: 'rock', p: 0, cell: { c: 2, r: 4 } }], 1, () => 0)).toBeNull();
  });

  it('never become the host', () => {
    const room = withBots();
    join(room, 'Bea');
    leaveOnly(room, 3);
    clock += AWAY_LIMIT;
    expect(hostSeat(room, clock)).toBe(3);
    send(room, 0, { type: 'leave' });
    expect(room.seats[hostSeat(room, clock)]!.name).toBe('Bea');
  });

  it('get ready at once and play through to the next person', () => {
    const room = withBots();
    send(room, 0, { type: 'start' });
    expect(room.game!.ready).toEqual([false, true, true]);
    room.game!.cur = 1;
    send(room, 0, { type: 'action', action: { type: 'ready' } });
    for (let i = 0; i < 8 && room.game!.cur !== 0; i++) {
      expect(room.botAt).toBeGreaterThan(room.lockUntil);
      clock = room.botAt!;
      playBot(room, env());
    }
    expect(room.game!.cur).toBe(0);
    expect(room.botAt).toBeNull();
  });
});

describe('messages', () => {
  it('never include seat tokens, or any game for someone who has not joined', () => {
    const room = playing();
    const mine = JSON.stringify(stateFor(room, room.seats[0]!.token, clock));
    expect(mine).not.toContain('secret-');
    expect(stateFor(room, null, clock, [{ type: 'discard', p: 0 }])).toMatchObject({ game: null, events: [], room: { you: null } });
  });

  it('are rebuilt from known fields, and nonsense is refused', () => {
    const ok = (x: unknown) => parseClientMsg(JSON.stringify(x));
    expect(ok({ type: 'join', profile: { name: '  A very\n long name indeed ', colour: COLOURS[0], host: true } }))
      .toEqual({ type: 'join', profile: { name: 'A very long', colour: COLOURS[0], look: PLAIN } });
    const look = { ...PLAIN, hat: LOOKS.hat.length - 1 }, dressed = (l: unknown) => ok({ type: 'join', profile: { name: 'Tom', colour: COLOURS[0], look: l } });
    expect(dressed({ ...look, role: 'mole' })).toEqual({ type: 'join', profile: { name: 'Tom', colour: COLOURS[0], look } });
    for (const bad of [{ ...look, hat: 99 }, { ...look, hat: -1 }, { ...look, hat: 0.5 }, { hat: 1 }, null, 'cap']) expect(dressed(bad)).toBeNull();
    for (const bad of [
      null, 3, {}, { type: 'constructor' }, { type: 'join', profile: { name: ' ', colour: COLOURS[0] } },
      { type: 'join', profile: { name: 'Tom', colour: 'red' } }, { type: 'action', action: { type: 'claim', goal: 'length', v: 'gold' } },
      { type: 'action', action: { type: 'dig', card: '1-1', cell: null, flipped: false } },
    ]) expect(ok(bad)).toBeNull();
    expect(parseClientMsg('{')).toBeNull();
    expect(parseClientMsg(' '.repeat(2000))).toBeNull();
  });
});

describe('awards', () => {
  it('go to different people where possible, and never to a bot for thinking', () => {
    const [a, b, c] = [newTally(), newTally(), newTally()];
    Object.assign(a, { fibs: 2, broke: 5, dug: 4 });
    Object.assign(b, { broke: 1, turns: 5, thinkMs: 60_000 });
    Object.assign(c, { turns: 5, thinkMs: 300_000, pointedAt: 3 });
    const won = awardsFor([a, b, c], [false, false, true]);
    expect(won.slice(0, 3)).toEqual([{ kind: 'fibber', seat: 0, n: 2 }, { kind: 'suspect', seat: 2, n: 3 }, { kind: 'slow', seat: 1, n: 12 }]);
    expect(won).toHaveLength(4);
  });

  it('are counted as people play, but kept back until the game is over', () => {
    const room = playing(), cur = room.game!.cur;
    clock += 7000;
    send(room, cur, { type: 'action', action: { type: 'discard', card: room.game!.hands[cur]![0]!.id } });
    expect(room.tally![cur]).toMatchObject({ turns: 1, thinkMs: 7000 });
    room.tally![cur]!.fibs = 3;
    const shown = () => stateFor(room, room.seats[0]!.token, clock);
    expect(shown()).toMatchObject({ room: { awards: null } });
    expect(JSON.stringify(shown())).not.toContain('fib');
    room.game!.phase = 'gameEnd';
    expect(shown()).toMatchObject({ room: { awards: [{ kind: 'fibber', seat: cur, n: 3 }] } });
  });
});
