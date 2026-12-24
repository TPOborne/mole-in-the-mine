import { describe, expect, it } from 'vitest';
import { act, balanceFor, beginPlay, fullDeck, legalCells, newGame, nextRound, RuleError, skipTurn, viewFor, type CardFace, type Mode } from '../src';
import { buildDeck, edges } from '../src/deck';
import { lay, path, play, seeded, shaft, table } from './helpers';

const dig = (c: number, r: number, flipped = false, card = 'h0') => ({ type: 'dig', card, cell: { c, r }, flipped }) as const;
const fix: CardFace = { t: 'fix', tools: ['pick', 'lamp'] };
const brk: CardFace = { t: 'break', tools: ['pick'] };

describe('setup', () => {
  it('sets Moles, cards in play and hand size by the number of players', () => {
    for (const mode of ['classic', 'calm', 'wild'] as const) expect(balanceFor(3, mode)).toEqual(fullDeck(mode));
    for (let n = 3; n <= 10; n++) {
      const s = newGame(n, 'classic', seeded(n)).state;
      expect(s.roles.filter((r) => r === 'mole')).toHaveLength(n < 6 ? 1 : 2);
      expect(s.deck.length + s.hands.flat().length).toBe(balanceFor(n, 'classic').cards);
      expect(s.hands.every((h) => h.length === (n <= 5 ? 6 : n <= 7 ? 5 : 4))).toBe(true);
    }
  });

  it('builds each mode’s deck', () => {
    const count = (mode: Mode) => {
      const d = buildDeck(mode, seeded(3)), of = (t: string) => d.filter((c) => c.t === t).length;
      return [d.length, of('path'), of('break'), of('fix'), of('map'), of('rock')];
    };
    expect(count('classic')).toEqual([67, 40, 9, 9, 6, 3]);
    expect(count('calm')).toEqual([49, 40, 0, 0, 6, 3]);
    expect(count('wild')[0]).toBe(67);
    const single = buildDeck('wild', seeded(3)).filter((c) => c.t === 'path' && c.e.filter(Boolean).length === 1);
    expect(single.every((c) => c.t === 'path' && c.dead)).toBe(true);
  });

  it('starts with a random player, then moves clockwise each round', () => {
    const firsts = new Set(Array.from({ length: 40 }, (_, i) => newGame(3, 'classic', seeded(i)).state.first));
    expect(firsts.size).toBe(3);
    const s = table();
    s.first = 2;
    s.phase = 'roundEnd';
    expect(nextRound(s, seeded(1)).state).toMatchObject({ round: 2, first: 0, cur: 0, phase: 'reveal' });
  });

  it('waits for everyone to see their role', () => {
    let s = newGame(3, 'classic', seeded(1)).state;
    s = play(s, 0, { type: 'ready' });
    s = play(s, 1, { type: 'ready' });
    expect(s.phase).toBe('reveal');
    expect(play(s, 2, { type: 'ready' }).phase).toBe('turn');
    expect(beginPlay(s).state.phase).toBe('turn');
  });
});

describe('tunnels', () => {
  it('must link to the start and match every neighbour', () => {
    const s = table([path('NS')]);
    expect(legalCells(s.board, edges('NS'))).toEqual([{ c: 2, r: 7 }]);
    expect(() => play(s, 0, dig(0, 5))).toThrow(RuleError);
    lay(s, [2, 7, 'NESW'], [1, 7, 'EW']);
    // Both join the start at (1,8), but only one meets the wall under (1,7) with a wall.
    expect(legalCells(s.board, edges('EW'))).toContainEqual({ c: 1, r: 8 });
    expect(legalCells(s.board, edges('NE'))).not.toContainEqual({ c: 1, r: 8 });
  });

  it('only turn by 180°', () => {
    const s = table([path('NE')]);
    expect(() => play(s, 0, dig(2, 7))).toThrow(RuleError);
    expect(play(s, 0, dig(2, 7, true)).board['2,7']).toMatchObject({ e: edges('SW'), p: 0 });
  });

  it('do not continue through a dead end, which does not flip a goal either', () => {
    const s = play(table([path('NS', true)]), 0, dig(2, 7));
    expect(legalCells(s.board, edges('NS'))).toEqual([]);
    const top = play(shaft(table([path('NS', true)]), 2), 0, dig(2, 1));
    expect(top).toMatchObject({ phase: 'turn', result: null });
  });

  it('cannot be played with any broken tool', () => {
    const s = table([path('NS')]);
    s.broken[0]!.lamp = true;
    expect(() => play(s, 0, dig(2, 7))).toThrow(/broken/);
  });

  it('stay on the 5 × 9 board', () => {
    const s = lay(table(), [3, 8, 'EW'], [4, 8, 'EW']);
    expect(legalCells(s.board, edges('EW'))).toEqual([{ c: 1, r: 8 }]);
  });
});

describe('action cards', () => {
  it('Break hits another player’s working tool only', () => {
    const s = table([brk]);
    expect(play(s, 0, { type: 'use', card: 'h0', target: 1 }).broken[1]!.pick).toBe(true);
    expect(() => play(s, 0, { type: 'use', card: 'h0', target: 0 })).toThrow(RuleError);
    s.broken[1]!.pick = true;
    expect(() => play(s, 0, { type: 'use', card: 'h0', target: 1 })).toThrow(RuleError);
  });

  it('a two-tool Fix repairs both tools, or the one that is broken, including your own', () => {
    const s = table([fix]);
    expect(() => play(s, 0, { type: 'use', card: 'h0', target: 0 })).toThrow(RuleError);
    s.broken[0] = { pick: true, lamp: true, cart: true };
    s.broken[1]!.lamp = true;
    expect(play(s, 0, { type: 'use', card: 'h0', target: 0 }).broken[0]).toEqual({ pick: false, lamp: false, cart: true });
    expect(play(s, 0, { type: 'use', card: 'h0', target: 1 }).broken[1]!.lamp).toBe(false);
  });

  it('Rockfall removes tunnels but never the start or a goal', () => {
    const s = lay(table([{ t: 'rock' }]), [2, 7, 'NS']);
    const at = (c: number, r: number) => play(s, 0, { type: 'rock', card: 'h0', cell: { c, r } });
    expect(at(2, 7).board['2,7']).toBeUndefined();
    expect(() => at(2, 8)).toThrow(RuleError);
    expect(() => at(2, 0)).toThrow(RuleError);
  });
});

describe('claims', () => {
  const map = { type: 'map', card: 'h0', goal: 1 } as const;

  it('need a Map first, can be lies, and can be changed on a later turn', () => {
    let s = table([{ t: 'map' }]);
    expect(() => play(s, 0, { type: 'claim', goal: 1, v: 'gold' })).toThrow(RuleError);
    s = play(s, 0, map, { type: 'claim', goal: 1, v: 'coal' });
    expect(s.known[0]).toEqual({ 1: 'gold' });
    expect(s.claims[1]).toEqual([{ p: 0, v: 'coal' }]);
    s = play(s, 0, { type: 'endTurn' });
    expect(() => play(s, 0, { type: 'claim', goal: 1, v: 'gold' })).toThrow(/turn/);
    s.cur = 0;
    expect(play(s, 0, { type: 'claim', goal: 1, v: 'gold' }).claims[1]).toEqual([{ p: 0, v: 'gold' }]);
  });

  it('survive an Undo', () => {
    const s = table([path('NS')]);
    s.known[0] = { 1: 'gold' };
    const after = play(s, 0, dig(2, 7), { type: 'claim', goal: 1, v: 'gold' }, { type: 'undo' });
    expect(after.claims[1]).toHaveLength(1);
    expect(after.board['2,7']).toBeUndefined();
  });
});

describe('turns', () => {
  it('Undo gives the card back until End turn, but not after a Map', () => {
    const s = table([brk, { t: 'map' }]);
    const undone = play(s, 0, { type: 'use', card: 'h0', target: 1 }, { type: 'undo' });
    expect(undone).toMatchObject({ hands: s.hands, broken: s.broken, acted: false });
    expect(() => play(s, 0, { type: 'map', card: 'h1', goal: 0 }, { type: 'undo' })).toThrow(/undo/);
    expect(() => play(s, 0, { type: 'discard', card: 'h0' }, { type: 'endTurn' }, { type: 'undo' })).toThrow(RuleError);
  });

  it('draws only at End turn, so an Undo never shows the next card', () => {
    const s = table(), next = s.deck[0];
    const played = play(s, 0, { type: 'discard', card: s.hands[0]![0]!.id });
    expect(played.hands[0]).toHaveLength(5);
    expect(() => play(played, 0, { type: 'discard', card: s.hands[0]![1]!.id })).toThrow(/already/);
    const ended = play(played, 0, { type: 'endTurn' });
    expect(ended.hands[0]!.at(-1)).toEqual(next);
    expect(ended.cur).toBe(1);
  });

  it('skips empty hands, and the Mole wins when all the cards are gone', () => {
    const s = table([brk]);
    s.deck = [];
    s.hands = [s.hands[0]!.slice(0, 1), [], s.hands[2]!.slice(0, 1)];
    let after = play(s, 0, { type: 'discard', card: 'h0' }, { type: 'endTurn' });
    expect(after.cur).toBe(2);
    after = play(after, 2, { type: 'discard', card: after.hands[2]![0]!.id }, { type: 'endTurn' });
    expect(after.result).toMatchObject({ winner: 'mole', why: 'out', gains: [0, 0, 4] });
  });

  it('can be skipped for a player who dropped out', () => {
    const { state, events } = skipTurn(table(), seeded(2));
    expect(state).toMatchObject({ cur: 1, discards: 1 });
    expect(state.hands[0]).toHaveLength(6);
    expect(events.map((e) => e.type)).toEqual(['discard', 'draw', 'turn']);
  });
});

describe('ending a round', () => {
  it('shares gold as in the rulebook: 3 + 1 to the finder, 2 to the other Miner', () => {
    const s = shaft(table([path('NS')]), 2);
    s.gold = [1, 3, 2, 1];
    const after = play(s, 0, dig(2, 1));
    expect(after).toMatchObject({ phase: 'roundEnd', scores: [4, 2, 0], gold: [1], undo: null });
    expect(after.result).toMatchObject({ winner: 'miners', finder: 0 });
  });

  it('starts sharing with the next Miner if the Mole reaches the gold', () => {
    const s = shaft(table([path('NS')]), 2);
    s.roles = ['mole', 'miner', 'miner'];
    s.gold = [1, 3, 2];
    expect(play(s, 0, dig(2, 1)).scores).toEqual([0, 4, 2]);
  });

  it('ends on coal with 4 gold to the Mole', () => {
    const s = shaft(table([path('NS')]), 2);
    Object.assign(s.board['2,0']!, { goal: 'coal' });
    Object.assign(s.board['0,0']!, { goal: 'gold' });
    expect(play(s, 0, dig(2, 1)).result).toMatchObject({ winner: 'mole', why: 'coal', gains: [0, 0, 4] });
  });

  it('gives two Moles 3 gold each, and shares the gold among the Miners only', () => {
    const s = shaft(table([path('NS')], 6), 2);
    s.balance = { moles: 2, cards: 67 };
    s.roles[4] = 'mole';
    s.gold = [3, 3, 2, 2, 1, 1];
    expect(play(s, 0, dig(2, 1)).scores).toEqual([4, 4, 0, 2, 0, 2]);
    Object.assign(s.board['2,0']!, { goal: 'coal' });
    expect(play(s, 0, dig(2, 1)).scores).toEqual([0, 0, 3, 0, 3, 0]);
  });

  it('gives the round to the Miners if one card reaches coal and gold', () => {
    const s = lay(shaft(table([path('ESW')]), 2), [2, 1, 'SW'], [1, 1, 'NE']);
    expect(play(s, 0, dig(1, 0)).result).toMatchObject({ winner: 'miners', why: 'gold' });
  });

  it('shuffles in fresh gold when ten players run it short', () => {
    const s = shaft(table([path('NS')], 10), 2);
    s.gold = [1, 1];
    expect(play(s, 0, dig(2, 1)).gold).toHaveLength(20);
  });

  it('finishes after three rounds', () => {
    const s = table();
    Object.assign(s, { round: 3, phase: 'roundEnd' });
    expect(nextRound(s, seeded(1)).state.phase).toBe('gameEnd');
  });
});

describe('hidden information', () => {
  it('shows a player only what they may know', () => {
    const s = play(table([{ t: 'map' }]), 0, { type: 'map', card: 'h0', goal: 1 });
    s.scores = [9, 9, 9];
    const other = viewFor(s, 1);
    expect(other).toMatchObject({ me: 1, role: 'miner', known: {}, handCounts: [5, 6, 6], reveal: null });
    expect(viewFor(s, 0).known).toEqual({ 1: 'gold' });
    expect(other.board['2,0']).toEqual({ kind: 'goal', e: edges('NESW'), dead: false, revealed: false });

    // Nothing private anywhere in the data: other hands, the deck, roles, goals or totals.
    const sent = JSON.stringify(other);
    for (const c of [...s.hands[0]!, ...s.hands[2]!, ...s.deck]) expect(sent).not.toContain(`"${c.id}"`);
    for (const secret of ['"mole"', 'gold', 'coal', 'curve', 'scores', 'roles":']) expect(sent).not.toContain(secret);
  });

  it('announces a discard without saying which card it was', () => {
    const { events } = act(table([brk]), 0, { type: 'discard', card: 'h0' }, seeded(1));
    expect(events).toEqual([{ type: 'discard', p: 0 }]);
  });
});
