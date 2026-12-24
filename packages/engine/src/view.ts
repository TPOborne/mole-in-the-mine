import type { Board, Card, GameState, Role, RoundResult } from './types';

/** Everything one player is allowed to know. */
export type PlayerView = Pick<
  GameState,
  'n' | 'mode' | 'balance' | 'round' | 'phase' | 'first' | 'cur' | 'ready' | 'broken' | 'claims' | 'discards' | 'acted' | 'log'
> & {
  me: number;
  role: Role;
  hand: Card[];
  handCounts: number[];
  deckCount: number;
  board: Board;
  /** Goals this player has checked with a Map. */
  known: GameState['known'][number];
  canUndo: boolean;
  /** Only once the round is over: everyone's role, the gains and the gold totals. */
  reveal: { result: RoundResult; roles: Role[]; scores: number[]; hist: number[][] } | null;
};

/**
 * The only way game state may leave the server. It is built field by field, so
 * anything added to GameState later stays private until it is listed here.
 */
export function viewFor(s: GameState, me: number): PlayerView {
  const board: Board = {};
  for (const [k, x] of Object.entries(s.board)) {
    board[k] = x.kind === 'goal' && !x.revealed ? { kind: 'goal', e: x.e, dead: false, revealed: false } : x;
  }
  const over = s.phase === 'roundEnd' || s.phase === 'gameEnd';
  return structuredClone({
    me,
    n: s.n, mode: s.mode, balance: s.balance, round: s.round, phase: s.phase, first: s.first, cur: s.cur, ready: s.ready,
    broken: s.broken, claims: s.claims, discards: s.discards, acted: s.acted, log: s.log,
    role: s.roles[me]!,
    hand: s.hands[me]!,
    handCounts: s.hands.map((h) => h.length),
    deckCount: s.deck.length,
    board,
    known: s.known[me]!,
    canUndo: s.undo !== null,
    reveal: over && s.result ? { result: s.result, roles: s.roles, scores: s.scores, hist: s.hist } : null,
  });
}
