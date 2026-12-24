import { act, edges, fullDeck, key, newGame, type Action, type Board, type CardFace, type GameState, type Mode, type Rng } from '../src';

/** Small seeded generator (mulberry32), so every test run is the same. */
export function seeded(seed: number): Rng {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const path = (s: string, dead = false): CardFace => ({ t: 'path', e: edges(s), dead });

/** A game in play: player 0 to move, player 2 is the Mole, gold in the middle. */
export function table(hand: CardFace[] = [], n = 3, mode: Mode = 'classic'): GameState {
  const s = structuredClone(newGame(n, mode, seeded(1), fullDeck(mode)).state);
  // One Mole and a full deck, whatever the number of players, so that tests can count on it.
  Object.assign(s, { phase: 'turn', first: 0, cur: 0, roles: s.roles.map((_, i) => (i === 2 ? 'mole' : 'miner')) });
  hand.forEach((c, i) => (s.hands[0]![i] = { ...c, id: `h${i}` }));
  (['coal', 'gold', 'coal'] as const).forEach((goal, i) => {
    s.board[`${i * 2},0`] = { kind: 'goal', e: edges('NESW'), dead: false, revealed: false, goal };
  });
  return s;
}

/** Lay tunnel cards directly, as [column, row, openings]. */
export function lay(s: GameState, ...cards: [number, number, string][]): GameState {
  const board: Board = s.board;
  for (const [c, r, e] of cards) board[key({ c, r })] = { kind: 'path', e: edges(e), dead: false, p: 1 };
  return s;
}
/** A straight shaft up the middle column, stopping at `top`. */
export const shaft = (s: GameState, top: number) => {
  for (let r = 7; r >= top; r--) lay(s, [2, r, 'NS']);
  return s;
};

export const play = (s: GameState, p: number, ...actions: Action[]) =>
  actions.reduce((st, a) => act(st, p, a, seeded(7)).state, s);
