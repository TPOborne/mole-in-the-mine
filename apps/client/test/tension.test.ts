import { expect, it } from 'vitest';
import { beginPlay, edges, newGame, viewFor } from '@mole/engine';
import { tensionOf } from '../src/tension';
import { goldSpots, insideTable, pileSpots, seatAt } from '../src/table3d/layout';

let seed = 7;
const rng = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

function late(deck: number, hand: number, tunnel: number) {
  const s = beginPlay(newGame(4, 'classic', rng).state).state;
  s.deck = s.deck.slice(0, deck);
  s.hands = s.hands.map((h) => h.slice(0, hand));
  for (let r = 7; r > 7 - tunnel; r--) s.board[`2,${r}`] = { kind: 'path', e: edges('NS'), dead: false, p: 0 };
  return s;
}

it('warns as the cards run out, a step at a time', () => {
  const warnings = [[20, 6], [4, 6], [0, 5], [0, 1]].map(([deck, hand]) => tensionOf(viewFor(late(deck!, hand!, 0), 0)));
  expect(warnings.map((t) => t.warning)).toEqual([null, 'low', 'empty', 'last']);
  expect(warnings[0]!.dark).toBe(0);
  expect(warnings[3]!.dark).toBeGreaterThan(warnings[2]!.dark);
});

it('makes people sweat only when the cards are low and a goal is close, and all alike', () => {
  expect(tensionOf(viewFor(late(0, 3, 5), 0)).sweat).toBe(true);
  expect(tensionOf(viewFor(late(0, 3, 1), 0)).sweat).toBe(false);
  expect(tensionOf(viewFor(late(20, 6, 5), 0)).sweat).toBe(false);
  const s = late(0, 3, 5), seen = s.roles.map((_, p) => JSON.stringify(tensionOf(viewFor(s, p))));
  expect(new Set(seen).size).toBe(1);
});

it('finds room for everyone’s gold, clear of the piles, the board and each other', () => {
  for (let n = 3; n <= 10; n++) {
    const spots = goldSpots(0, n), piles = pileSpots(n), others = [piles.deck, piles.discard];
    spots.forEach((s, i) => {
      expect(Math.abs(s.x) > 4 || Math.abs(s.z) > 5).toBe(true);
      for (const o of [...others, ...spots.filter((_, j) => j !== i)]) expect(Math.hypot(o.x - s.x, o.z - s.z)).toBeGreaterThan(0.75);
      expect(insideTable(s)).toBeGreaterThan(0.4);
      const mine = Math.hypot(s.x - seatAt(i, 0, n).tools.x, s.z - seatAt(i, 0, n).tools.z);
      expect(mine).toBeGreaterThan(0.95);
      expect(mine).toBeLessThan(2.2);
    });
  }
});
