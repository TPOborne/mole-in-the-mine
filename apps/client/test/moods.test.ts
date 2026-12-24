import { expect, it } from 'vitest';
import { durationsOf } from '@mole/protocol';
import type { GameEvent } from '@mole/engine';
import { LEFT, newAct, reactTo, RIGHT, sampleMood, type Mood } from '../src/table3d/moods';

it('holds the suspense for the first goal a tunnel reaches, and no other', () => {
  const dig: GameEvent = { type: 'dig', p: 0, cell: { c: 2, r: 1 }, e: [true, true, true, true], dead: false };
  const goals = [1, 0, 2].map((goal): GameEvent => ({ type: 'reveal', goal, kind: goal === 1 ? 'gold' : 'coal' }));
  const [, first, second] = durationsOf([dig, ...goals]);
  expect(first).toBeGreaterThan(second! * 3);
  expect(new Set(durationsOf([{ type: 'discard', p: 0 }, ...goals]).slice(1)).size).toBe(1);
});

it('only has people react to what was done to them, or to a rockfall', () => {
  const by = (event: GameEvent) => [...(reactTo({ event, start: 0, ms: 1200, suspense: false }, 4)?.keys() ?? [])];
  expect(by({ type: 'use', p: 0, target: 2, card: 'break', cardTools: ['pick'], tools: ['pick'] })).toEqual([2]);
  expect(by({ type: 'use', p: 2, target: 2, card: 'fix', cardTools: ['pick'], tools: ['pick'] })).toEqual([]);
  expect(by({ type: 'rock', p: 1, cell: { c: 2, r: 3 } })).toEqual([0, 2, 3]);
  expect(by({ type: 'map', p: 1, goal: 0 })).toEqual([]);
});

it('brings the hands back to the cards afterwards', () => {
  for (const kind of ['cheer', 'slump', 'shake', 'clap', 'flinch', 'hunch'] satisfies Mood['kind'][]) {
    const end = sampleMood({ kind, start: 0, ms: 1000 }, 999.9, newAct());
    expect(end.left.distanceTo(LEFT) + end.right.distanceTo(RIGHT) + Math.abs(end.lean) + end.fan).toBeLessThan(0.01);
  }
});
