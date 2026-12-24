import { describe, expect, it } from 'vitest';
import { act, botAct, edges, goldOdds, newGame, nextRound, suspicion, TEMPERS, viewFor, type CardFace, type Mode } from '../src';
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

  it('do not break anyone’s tools until they have done something to deserve it', () => {
    const hand: CardFace[] = [{ t: 'break', tools: ['pick'] }, { t: 'rock' }];
    for (const temper of Object.values(TEMPERS)) for (let i = 0; i < 10; i++) {
      const s = table(hand);
      s.hands[0] = s.hands[0]!.slice(0, hand.length);
      s.log = [{ type: 'dig', p: 1, cell: { c: 2, r: 7 }, e: edges('NS'), dead: false }];
      expect(botAct(viewFor(s, 0), seeded(i), temper).type).toBe('discard');
      s.log.push({ type: 'rock', p: 2, cell: { c: 2, r: 7 } }, { type: 'use', p: 2, target: 0, card: 'break', cardTools: ['lamp'], tools: ['lamp'] }, { type: 'use', p: 2, target: 1, card: 'break', cardTools: ['lamp'], tools: ['lamp'] });
      expect(botAct(viewFor(s, 0), seeded(i), temper)).toMatchObject({ type: 'use', target: 2 });
    }
  });

  it('throw a tunnel away rather than lay it where it brings nothing closer', () => {
    // The start is open on every side, but a card that only runs sideways gets no nearer to the middle goal.
    const choose = (seed: number, ...hand: CardFace[]) => {
      const s = table(hand);
      s.hands[0] = s.hands[0]!.slice(0, hand.length);
      s.known[0] = { 1: 'gold' };
      return botAct(viewFor(s, 0), seeded(seed));
    };
    for (let i = 0; i < 20; i++) {
      expect(choose(i, path('EW')).type).toBe('discard');
      expect(choose(i, path('EW'), path('NS'))).toMatchObject({ type: 'dig', cell: { c: 2, r: 7 } });
    }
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
