export type Tool = 'pick' | 'lamp' | 'cart';
export type Mode = 'classic' | 'calm' | 'wild';
export type Role = 'miner' | 'mole';
export type GoalKind = 'gold' | 'coal';
/** Openings clockwise from the top: north, east, south, west. */
export type Edges = [boolean, boolean, boolean, boolean];
export type Rng = () => number;

export type CardFace =
  | { t: 'path'; e: Edges; dead: boolean }
  | { t: 'break' | 'fix'; tools: Tool[] }
  | { t: 'map' }
  | { t: 'rock' };
export type Card = CardFace & { id: string };

export type BoardCard =
  | { kind: 'start'; e: Edges; dead: false }
  | { kind: 'path'; e: Edges; dead: boolean; p: number }
  /** `goal` and `curve` (the shape of a coal card) are left out of players' views while face down. */
  | { kind: 'goal'; e: Edges; dead: false; revealed: boolean; goal?: GoalKind; curve?: 'NW' | 'SW' };
/** Keyed by "column,row". */
export type Board = Record<string, BoardCard>;
export type Cell = { c: number; r: number };

export type ToolState = Record<Tool, boolean>;
export type Claim = { p: number; v: GoalKind };
export type Known = Partial<Record<number, GoalKind>>;

export type Action =
  | { type: 'ready' }
  | { type: 'dig'; card: string; cell: Cell; flipped: boolean }
  | { type: 'use'; card: string; target: number }
  | { type: 'map'; card: string; goal: number }
  | { type: 'rock'; card: string; cell: Cell }
  | { type: 'discard'; card: string }
  | { type: 'claim'; goal: number; v: GoalKind }
  /** Say nothing about the goal you have just checked. Every other turn ends by itself. */
  | { type: 'endTurn' };

/**
 * What the whole table sees happen. Events are broadcast to everyone, so nothing
 * private may ever be added here: no discarded or drawn card, and no peek result.
 */
export type GameEvent =
  | { type: 'roundStart'; round: number; first: number }
  | { type: 'dig'; p: number; cell: Cell; e: Edges; dead: boolean }
  | { type: 'use'; p: number; target: number; card: 'break' | 'fix'; cardTools: Tool[]; tools: Tool[] }
  | { type: 'map'; p: number; goal: number }
  | { type: 'rock'; p: number; cell: Cell }
  | { type: 'discard'; p: number }
  | { type: 'draw'; p: number }
  | { type: 'claim'; p: number; goal: number; v: GoalKind }
  | { type: 'reveal'; goal: number; kind: GoalKind }
  | { type: 'turn'; p: number }
  | { type: 'roundEnd'; winner: 'miners' | 'mole' };

export type RoundResult = {
  winner: 'miners' | 'mole';
  why: 'gold' | 'coal' | 'out';
  /** Whoever took the last turn. */
  finder: number;
  gains: number[];
};

export type Phase = 'reveal' | 'turn' | 'roundEnd' | 'gameEnd';

/** What changes with the number of players, to keep both sides' chances even. */
export type Balance = {
  moles: number;
  /** Cards in play, hands included. The rest of the shuffled deck is left out, unseen. */
  cards: number;
};

/** The full truth. Lives on the server only; clients get a `PlayerView`. */
export type GameState = {
  n: number;
  mode: Mode;
  balance: Balance;
  round: number;
  phase: Phase;
  first: number;
  cur: number;
  ready: boolean[];
  roles: Role[];
  deck: Card[];
  hands: Card[][];
  broken: ToolState[];
  board: Board;
  known: Known[];
  claims: Claim[][];
  discards: number;
  /** The current player has used a Map, and has yet to claim something or say nothing. */
  acted: boolean;
  gold: number[];
  scores: number[];
  hist: number[][];
  result: RoundResult | null;
  log: GameEvent[];
};
