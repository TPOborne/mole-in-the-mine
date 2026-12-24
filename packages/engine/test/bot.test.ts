import { describe, expect, it } from 'vitest';
import { act, botAct, goldOdds, newGame, nextRound, suspicion, viewFor, type CardFace, type Mode } from '../src';
import { path, seeded, shaft, table } from './helpers';

describe('bots', () => {
  it('finish whole games with only legal moves, and both sides win rounds', () => {
    const wins = { miners: 0, mole: 0 };
    for (let seed = 0; seed < 24; seed++) {
      const rng = seeded(seed), n = 3 + (seed % 8);
      let s = newGame(n, (['classic', 'calm', 'wild'] as Mode[])[seed % 3]!, rng).state;
      while (s.phase !== 'gameEnd') {
        if (s.phase === 'roundEnd') {
          wins[s.result!.winner]++;
          s = nextRound(s, rng).state;
          continue;
        }
        // `act` throws if a bot ever breaks a rule.
        const p = s.phase === 'reveal' ? s.ready.indexOf(false) : s.cur;
        s = act(s, p, botAct(viewFor(s, p), rng), rng).state;
      }
    }
    expect(wins.miners).toBeGreaterThan(10);
    expect(wins.mole).toBeGreaterThan(10);
  });

  it('take the gold when they know where it is, and never dig into coal they know about', () => {
    const s = shaft(table([path('NS')]), 2);
    s.known[0] = { 1: 'gold' };
    expect(botAct(viewFor(s, 0), seeded(1))).toMatchObject({ type: 'dig', cell: { c: 2, r: 1 } });
    s.known[0] = { 1: 'coal' };
    for (let i = 0; i < 30; i++) expect(botAct(viewFor(s, 0), seeded(i))).not.toMatchObject({ cell: { c: 2, r: 1 } });
  });

  it('catch a liar, and stop believing them', () => {
    const s = table();
    s.known[0] = { 0: 'coal' };
    s.claims[0] = [{ p: 1, v: 'gold' }];
    s.claims[1] = [{ p: 1, v: 'coal' }];
    const v = viewFor(s, 0);
    expect(suspicion(v)[1]).toBeGreaterThan(0.9);
    expect(goldOdds(v)[1]).toBeGreaterThan(0.5);
  });

  it('expect as many Moles as there are', () => {
    const s = table([], 6);
    s.balance = { moles: 2, cards: 67 };
    const sum = (p: number) => suspicion(viewFor(s, p)).reduce((a, b) => a + b, 0);
    expect(sum(0)).toBeCloseTo(2);
    // A Mole knows there is one other, but not who.
    expect(sum(2)).toBeCloseTo(1);
  });

  it('claim after a Map: Miners tell the truth and the Mole usually lies', () => {
    const map: CardFace = { t: 'map' };
    const said = (role: 'miner' | 'mole', seed: number) => {
      const s = table([map]);
      s.roles[0] = role;
      const after = act(s, 0, { type: 'map', card: 'h0', goal: 1 }, seeded(1)).state;
      return botAct(viewFor(after, 0), seeded(seed));
    };
    for (let i = 0; i < 20; i++) expect(said('miner', i)).toEqual({ type: 'claim', goal: 1, v: 'gold' });
    expect(Array.from({ length: 40 }, (_, i) => said('mole', i)).filter((a) => a.type === 'claim' && a.v === 'coal').length).toBeGreaterThan(25);
  });
});
