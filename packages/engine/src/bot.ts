import { affectedTools, anyBroken, cardsToGoals, COLS, GOALS, key, legalCells, reachedGoals } from './board';
import { flip } from './deck';
import type { Action, Board, Card, Cell, Edges, GameEvent, GoalKind, Rng } from './types';
import type { PlayerView } from './view';

/* A computer player. It is given a `PlayerView`, exactly what a person in that seat can see, so
   it has to work out where the gold is and who the Mole might be from claims and play. */

/** What makes one bot different from another. It says how they play, never which side they are on. */
export type Temper = {
  /** How much evidence a Miner wants before breaking somebody's tools. */
  proof: number;
  /** How openly the Mole makes trouble. */
  nerve: number;
  /** How often the Mole lies about a goal. */
  bluff: number;
  /** How keen they are to look at goals. */
  nosy: number;
  /** How readily they point at people. */
  talk: number;
  /** How long they think, compared with others. */
  think: number;
};
export const TEMPERS = {
  steady: { proof: 1.3, nerve: 1, bluff: 0.85, nosy: 1, talk: 1, think: 1 },
  hothead: { proof: 0.95, nerve: 1.3, bluff: 0.85, nosy: 0.8, talk: 1.7, think: 0.6 },
  careful: { proof: 1.8, nerve: 0.8, bluff: 0.7, nosy: 1.3, talk: 0.6, think: 1.7 },
  nosy: { proof: 1.3, nerve: 0.9, bluff: 0.85, nosy: 1.7, talk: 1.3, think: 0.9 },
  chatty: { proof: 1.2, nerve: 1.1, bluff: 0.9, nosy: 1, talk: 2.4, think: 0.8 },
  sly: { proof: 1.5, nerve: 0.85, bluff: 1, nosy: 1.1, talk: 0.5, think: 1.3 },
} satisfies Record<string, Temper>;

/** How far the tunnel is from the goals, on average. */
const distance = (board: Board) => cardsToGoals(board).reduce((n, d) => n + Math.min(d, 14), 0) / GOALS.length;

/**
 * What the table has seen each player do for the tunnel or against it: 0 is nothing either way,
 * and above 1 is hard to explain. The round is replayed from the log to see what each move was worth.
 */
export function evidence(v: PlayerView): number[] {
  const s = v.handCounts.map(() => 0);
  const add = (p: number, by: number) => (s[p]! += by);
  // Nothing gives a Mole away like a claim you know is false.
  v.claims.forEach((list, goal) => list.forEach((c) => {
    if (v.known[goal]) add(c.p, v.known[goal] === c.v ? -0.8 : 3);
  }));
  // Goals only turn over as the round ends, so the ones on the board now have been there all along.
  const board: Board = Object.fromEntries(Object.entries(v.board).filter(([, x]) => x.kind !== 'path'));
  let was = distance(board);
  for (const e of v.log) {
    if (e.type === 'dig' || e.type === 'rock') {
      if (e.type === 'dig') board[key(e.cell)] = { kind: 'path', e: e.e, dead: e.dead, p: e.p };
      else delete board[key(e.cell)];
      const now = distance(board), gain = was - now;
      was = now;
      if (e.type === 'rock') add(e.p, gain > 0 ? -0.5 : 0.7);
      else if (e.dead) add(e.p, gain < 0 ? 1 : 0.6);
      else add(e.p, gain > 0 ? -0.2 : gain < 0 ? 0.6 : 0.15);
    }
    // Breaking the tools of someone who has been making trouble is fair enough.
    if (e.type === 'use' && e.card === 'break') add(e.p, s[e.target]! > 0.8 ? 0 : e.target === v.me ? 0.8 : 0.5);
    if (e.type === 'use' && e.card === 'fix' && e.target !== e.p) add(e.p, -0.4);
  }
  return s;
}

/** How likely each player is to be the Mole, judging by what they have done. */
export function suspicion(v: PlayerView, seen = evidence(v)): number[] {
  const others = seen.map((x, p) => (p === v.me ? 0 : Math.exp(x)));
  return shares(others, v.role === 'mole' ? v.balance.moles - 1 : v.balance.moles);
}

/** Chance of each player being among `count` Moles, weighing up every possible group of them. */
function shares(weight: number[], count: number): number[] {
  const out = weight.map(() => 0);
  let total = 0;
  const pick = (from: number, group: number[], w: number) => {
    if (group.length === count) {
      total += w;
      group.forEach((p) => (out[p]! += w));
      return;
    }
    for (let p = from; p < weight.length; p++) if (weight[p]) pick(p + 1, [...group, p], w * weight[p]!);
  };
  pick(0, [], 1);
  return out.map((w) => w / total);
}

/** How likely each goal is to be the gold, from what this player has seen and been told. */
export function goldOdds(v: PlayerView, suspects = suspicion(v)): number[] {
  const weight = GOALS.map((_, gold) => {
    let w = 1;
    for (let i = 0; i < GOALS.length; i++) {
      if (v.known[i]) w *= (v.known[i] === 'gold') === (i === gold) ? 1 : 0;
      for (const c of v.claims[i]!) {
        if (c.p === v.me) continue;
        const honest = 0.92 - 0.8 * suspects[c.p]!;
        w *= (c.v === 'gold') === (i === gold) ? honest : 1 - honest;
      }
    }
    return w;
  });
  const total = weight.reduce((a, b) => a + b, 0);
  return weight.map((w) => w / total);
}

/** Whether there is an empty square on this side of a card. */
function isFree(board: Board, { c, r }: Cell, side: 0 | 1 | 3): boolean {
  const next = { c: c + (side === 1 ? 1 : side === 3 ? -1 : 0), r: r - (side === 0 ? 1 : 0) };
  return next.c >= 0 && next.c < COLS && next.r >= 0 && !board[key(next)];
}

type Choice = { action: Action; score: number };

/** Choose this player's next action. */
export function botAct(v: PlayerView, rng: Rng, temper: Temper = TEMPERS.steady): Action {
  if (v.phase === 'reveal') return { type: 'ready' };
  if (v.acted) return claimAfterMap(v, rng, temper) ?? { type: 'endTurn' };

  const mole = v.role === 'mole', seen = evidence(v), suspects = suspicion(v, seen), odds = goldOdds(v, suspects);
  const far = (board: Board, share: number[]) => cardsToGoals(board).reduce((n, d, i) => n + share[i]! * Math.min(d, 14), 0);
  // The Mole would like the tunnel to find coal; everyone else wants the gold.
  const coal = odds.map((p) => (1 - p) / 2), toGold = far(v.board, odds), toCoal = far(v.board, coal);
  const late = v.deckCount + v.handCounts.reduce((a, b) => a + b, 0) <= v.n * 3;
  const jammed = anyBroken(v.broken[v.me]!), alarm = toGold < 4 ? 2 : toGold < 6.5 ? 1.3 : 0.6;
  // A Mole who makes trouble straight away is a Mole who gets caught, so the first move looks harmless.
  const lying = v.log.filter((e) => 'p' in e && e.p === v.me && (e.type === 'dig' || e.type === 'use' || e.type === 'map' || e.type === 'rock' || e.type === 'discard')).length < 1 && toGold > 5;
  const choices: Choice[] = [];
  const add = (action: Action, score: number) => choices.push({ action, score: score + rng() * 1.5 });

  const digScore = (board: Board, cell: Cell, e: Edges, dead: boolean) => {
    const found = reachedGoals(board);
    if (found.length) {
      const gold = found.reduce((n, i) => n + odds[i]!, 0);
      if (mole) return gold < 0.45 ? 200 * (1 - gold) : -200;
      return gold >= 0.6 ? 200 * gold : late ? 60 * gold : -80;
    }
    const gold = toGold - far(board, odds);
    if (mole) return lying ? 4 - gold * 2 - (dead ? 16 : 0) : (toCoal - far(board, coal)) * 6 - gold * 8 * alarm + (dead ? -3 : 2);
    if (dead) return -30;
    // A tunnel that brings nothing closer only gets in the way, so throw a card away and draw a better one.
    if (gold <= 0.01) return -6 + gold * 10;
    // Leave ways on: straight ahead is best, and sideways keeps the options open.
    const open = (side: 0 | 1 | 3) => e[side] && isFree(board, cell, side);
    return gold * 12 + (open(0) ? 2 : 0) + (open(1) ? 0.8 : 0) + (open(3) ? 0.8 : 0);
  };

  for (const card of v.hand) {
    if (card.t === 'path' && !jammed) {
      for (const flipped of [false, true]) {
        const e = flipped ? flip(card.e) : card.e;
        for (const cell of legalCells(v.board, e)) {
          const board: Board = { ...v.board, [key(cell)]: { kind: 'path', e, dead: card.dead, p: v.me } };
          add({ type: 'dig', card: card.id, cell, flipped }, digScore(board, cell, e, card.dead));
        }
      }
    }
    if (card.t === 'break' || card.t === 'fix') {
      v.handCounts.forEach((_, target) => {
        const tools = affectedTools(card, target, v.me, v.broken);
        if (!tools.length) return;
        const already = anyBroken(v.broken[target]!), left = Object.values(v.broken[target]!).filter(Boolean).length - tools.length;
        let score: number;
        if (card.t === 'break') score = mole ? (9 + 7 * alarm) * temper.nerve * (1 - suspects[target]!) - (already ? 8 : 0) - (lying ? 14 : 0)
          // Being the likeliest of the others is not enough: they must have done something.
          : seen[target]! >= temper.proof && suspects[target]! > 0.5 ? 24 * suspects[target]! - (already ? 10 : 0) : -20;
        else if (target === v.me) score = (mole ? 14 : 30) - left * 6;
        else score = mole ? -8 : 17 * (1 - suspects[target]! * 1.8) - left * 5;
        add({ type: 'use', card: card.id, target }, score);
      });
    }
    if (card.t === 'map') {
      GOALS.forEach((_, goal) => {
        if (v.known[goal]) return;
        const unsure = 1 - Math.max(...odds);
        add({ type: 'map', card: card.id, goal }, unsure < 0.05 ? -10 : (8 + unsure * 20) * temper.nosy + odds[goal]! * 4);
      });
    }
    if (card.t === 'rock') {
      for (const [k, x] of Object.entries(v.board)) {
        if (x.kind !== 'path') continue;
        const { [k]: _, ...board } = v.board, [c, r] = k.split(',').map(Number) as [number, number];
        const gain = toGold - far(board, odds);
        add({ type: 'rock', card: card.id, cell: { c, r } }, mole ? -gain * 7 * alarm * temper.nerve - (lying ? 18 : 4) : gain * 12 - 4);
      }
    }
  }
  // Throwing away the least useful card is always possible, and sometimes best.
  const spare = [...v.hand].sort((a, b) => worth(a, mole, odds) - worth(b, mole, odds))[0]!;
  add({ type: 'discard', card: spare.id }, 1 - worth(spare, mole, odds) * 0.3);

  return choices.reduce((a, b) => (b.score > a.score ? b : a)).action;
}

/** How much a card is worth holding on to. */
function worth(card: Card, mole: boolean, odds: number[]): number {
  switch (card.t) {
    case 'path': {
      if (card.dead) return mole ? 6 : 0;
      const upwards = card.e[0] && card.e[2] ? 4 : card.e[0] || card.e[2] ? 1 : 0;
      return mole ? 3 : card.e.filter(Boolean).length + upwards;
    }
    case 'break': return mole ? 9 : 3;
    case 'rock': return mole ? 8 : 3;
    case 'fix': return mole ? 3 : 6;
    case 'map': return Math.max(...odds) > 0.95 ? 0 : 7;
  }
}

/** Say something about a goal just checked: the truth from a Miner, usually a lie from the Mole. */
function claimAfterMap(v: PlayerView, rng: Rng, temper: Temper): Action | null {
  const last = v.log.at(-1);
  if (last?.type !== 'map' || last.p !== v.me) return null;
  const seen = v.known[last.goal]!, lie: GoalKind = seen === 'gold' ? 'coal' : 'gold';
  return { type: 'claim', goal: last.goal, v: v.role === 'mole' && rng() < temper.bluff ? lie : seen };
}

/** Who this player would point at after what has just happened, if anyone. */
export function botPoint(v: PlayerView, events: GameEvent[], rng: Rng, { talk }: Temper = TEMPERS.steady): number | null {
  for (const e of events) {
    if (!('p' in e) || e.p === v.me) continue;
    if (e.type === 'use' && e.card === 'break' && e.target === v.me && rng() < 0.6 * talk) return e.p;
    if (e.type === 'claim' && v.known[e.goal] && v.known[e.goal] !== e.v && v.role === 'miner' && rng() < 0.7 * talk) return e.p;
    if ((e.type === 'rock' || (e.type === 'dig' && e.dead)) && rng() < 0.15 * talk) return e.p;
  }
  return null;
}
