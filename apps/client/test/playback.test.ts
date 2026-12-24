import { expect, it } from 'vitest';
import { act, beginPlay, legalCells, newGame, viewFor, type GameEvent, type PlayerView } from '@mole/engine';
import { grab, land } from '../src/playback';
import { choreograph, newPose, sample } from '../src/table3d/moves';
import { cellSpot, seatAt } from '../src/table3d/layout';

// Seeded, so that a failure can be repeated.
let seed = 11;
const rng = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

const strip = ({ log, acted, canUndo, hand, ...rest }: PlayerView) => rest;

it('ends every played-back move on exactly the table the server sent', () => {
  let s = beginPlay(newGame(4, 'classic', rng).state).state;
  const seen = new Set<string>();
  for (let i = 0; i < 400 && s.phase === 'turn'; i++) {
    const p = s.cur, hand = s.hands[p]!, before = [0, 1, 2, 3].map((v) => viewFor(s, v));
    const tries = s.acted
      ? [...(s.undo && rng() < 0.3 ? [{ type: 'undo' } as const] : []), { type: 'endTurn' } as const]
      : hand.flatMap((c) =>
          c.t === 'path' ? legalCells(s.board, c.e).map((cell) => ({ type: 'dig', card: c.id, cell, flipped: false }) as const)
          : c.t === 'map' ? [{ type: 'map', card: c.id, goal: i % 3 } as const]
          : c.t === 'rock' ? [{ type: 'rock', card: c.id, cell: { c: 2, r: 7 } } as const]
          : [0, 1, 2, 3].map((target) => ({ type: 'use', card: c.id, target }) as const),
        ).sort(() => rng() - 0.5).concat([{ type: 'discard', card: hand[0]!.id } as never]);
    let events: GameEvent[] = [];
    for (const a of tries) {
      try { ({ state: s, events } = act(s, p, a, rng)); break; } catch { /* not allowed just now */ }
    }
    events.forEach((e) => seen.add(e.type));
    if (s.phase !== 'turn') break;
    before.forEach((view, v) => {
      const final = viewFor(s, v);
      expect(strip(events.reduce((x, e) => land(grab(x, e, final), e, final), view))).toEqual(strip(final));
    });
  }
  for (const type of ['discard', 'draw', 'turn', 'undo', 'use'] as const) expect(seen).toContain(type);
});

it('carries a card from its player to the right square', () => {
  const broken = [0, 1, 2].map(() => ({ pick: false, lamp: false, cart: false }));
  const event: GameEvent = { type: 'dig', p: 1, cell: { c: 3, r: 2 }, e: [true, false, true, false], dead: false };
  const m = choreograph({ event, undone: null, start: 0, ms: 1200 }, { n: 3, me: 0, colours: ['#f2c94c', '#5bb0e0', '#e86f8a'], broken, deckCount: 40, discards: 0 })!;
  const seat = seatAt(1, 0, 3), start = sample(m, 0, newPose()), end = sample(m, 1000, newPose()), to = cellSpot(event.cell);
  expect(Math.hypot(start.pos.x - seat.x, start.pos.z - seat.z)).toBeLessThan(1.2);
  expect([end.pos.x, end.pos.z]).toEqual([to.x, to.z]);
  expect(sample(m, 1200, newPose()).hand.distanceTo(m.rest)).toBeLessThan(0.01);
});
