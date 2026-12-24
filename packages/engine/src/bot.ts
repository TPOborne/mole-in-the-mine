import { affectedTools, anyBroken, cardsToGoals, GOALS, key, legalCells, reachedGoals } from './board';
import { flip } from './deck';
import type { Action, Board, Card, GameEvent, GoalKind, Rng } from './types';
import type { PlayerView } from './view';

/* A computer player. It is given a `PlayerView`, exactly what a person in that seat can see, so
   it has to work out where the gold is and who the Mole might be from claims and play. */

/** The round so far, leaving out moves that were taken back. */
function story(log: GameEvent[]): GameEvent[] {
  const out: GameEvent[] = [];
  for (const e of log) {
    if (e.type !== 'undo') out.push(e);
    else {
      const i = out.findLastIndex((x) => x.type === 'dig' || x.type === 'use' || x.type === 'rock' || x.type === 'discard');
      if (i >= 0) out.splice(i, 1);
    }
  }
  return out;
}

/** How likely each player is to be the Mole, judging by what they have done. */
export function suspicion(v: PlayerView): number[] {
  const s = v.handCounts.map(() => 0);
  const add = (p: number, by: number) => (s[p]! += by);
  for (const e of story(v.log)) {
    if (e.type === 'dig') add(e.p, e.dead ? 0.5 : -0.12);
    if (e.type === 'rock') add(e.p, 0.4);
    if (e.type === 'use') add(e.p, e.card === 'break' ? (e.target === v.me ? 1 : 0.5) : e.target === e.p ? 0 : -0.4);
  }
  // Nothing gives a Mole away like a claim you know is false.
  v.claims.forEach((list, goal) => list.forEach((c) => {
    if (v.known[goal]) add(c.p, v.known[goal] === c.v ? -0.8 : 3);
  }));
  const others = s.map((x, p) => (p === v.me ? 0 : Math.exp(x)));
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

type Choice = { action: Action; score: number };

/** Choose this player's next action. */
export function botAct(v: PlayerView, rng: Rng): Action {
  if (v.phase === 'reveal') return { type: 'ready' };
  if (v.acted) return claimAfterMap(v, rng) ?? { type: 'endTurn' };

  const mole = v.role === 'mole', suspects = suspicion(v), odds = goldOdds(v, suspects);
  const far = (board: Board, share: number[]) => cardsToGoals(board).reduce((n, d, i) => n + share[i]! * Math.min(d, 14), 0);
  // The Mole would like the tunnel to find coal; everyone else wants the gold.
  const coal = odds.map((p) => (1 - p) / 2), toGold = far(v.board, odds), toCoal = far(v.board, coal);
  const late = v.deckCount + v.handCounts.reduce((a, b) => a + b, 0) <= v.n * 3;
  const jammed = anyBroken(v.broken[v.me]!), alarm = toGold < 4 ? 1.6 : toGold < 6 ? 1 : 0.45;
  const choices: Choice[] = [];
  const add = (action: Action, score: number) => choices.push({ action, score: score + rng() * 3 });

  const digScore = (board: Board, exits: number, dead: boolean) => {
    const found = reachedGoals(board);
    if (found.length) {
      const gold = found.reduce((n, i) => n + odds[i]!, 0);
      if (mole) return gold < 0.45 ? 200 * (1 - gold) : -200;
      return gold >= 0.6 ? 200 * gold : late ? 60 * gold : -80;
    }
    const gold = toGold - far(board, odds);
    if (mole) return (toCoal - far(board, coal)) * 6 - gold * 8 * alarm + (dead ? -3 : 2);
    return gold * 10 + exits * 0.8 - (dead ? 22 : 0) - 1;
  };

  for (const card of v.hand) {
    if (card.t === 'path' && !jammed) {
      for (const flipped of [false, true]) {
        const e = flipped ? flip(card.e) : card.e;
        for (const cell of legalCells(v.board, e)) {
          const board: Board = { ...v.board, [key(cell)]: { kind: 'path', e, dead: card.dead, p: v.me } };
          add({ type: 'dig', card: card.id, cell, flipped }, digScore(board, e.filter(Boolean).length, card.dead));
        }
      }
    }
    if (card.t === 'break' || card.t === 'fix') {
      v.handCounts.forEach((_, target) => {
        const tools = affectedTools(card, target, v.me, v.broken);
        if (!tools.length) return;
        const already = anyBroken(v.broken[target]!), left = Object.values(v.broken[target]!).filter(Boolean).length - tools.length;
        let score: number;
        if (card.t === 'break') score = mole ? (9 + 7 * alarm) * (1 - suspects[target]!) - (already ? 8 : 0) : suspects[target]! > 0.5 ? 24 * suspects[target]! - (already ? 8 : 0) : -20;
        else if (target === v.me) score = (mole ? 14 : 30) - left * 6;
        else score = mole ? -8 : 17 * (1 - suspects[target]! * 1.8) - left * 5;
        add({ type: 'use', card: card.id, target }, score);
      });
    }
    if (card.t === 'map') {
      GOALS.forEach((_, goal) => {
        if (v.known[goal]) return;
        const unsure = 1 - Math.max(...odds);
        add({ type: 'map', card: card.id, goal }, unsure < 0.05 ? -10 : 8 + unsure * 20 + odds[goal]! * 4);
      });
    }
    if (card.t === 'rock') {
      for (const [k, x] of Object.entries(v.board)) {
        if (x.kind !== 'path') continue;
        const { [k]: _, ...board } = v.board, [c, r] = k.split(',').map(Number) as [number, number];
        const gain = toGold - far(board, odds);
        add({ type: 'rock', card: card.id, cell: { c, r } }, mole ? -gain * 7 * alarm - 4 : gain * 10 - 5);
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
function claimAfterMap(v: PlayerView, rng: Rng): Action | null {
  const last = v.log.at(-1);
  if (last?.type !== 'map' || last.p !== v.me) return null;
  const seen = v.known[last.goal]!, lie: GoalKind = seen === 'gold' ? 'coal' : 'gold';
  return { type: 'claim', goal: last.goal, v: v.role === 'mole' && rng() < 0.85 ? lie : seen };
}

/** Who this player would point at after what has just happened, if anyone. */
export function botPoint(v: PlayerView, events: GameEvent[], rng: Rng): number | null {
  for (const e of events) {
    if (!('p' in e) || e.p === v.me) continue;
    if (e.type === 'use' && e.card === 'break' && e.target === v.me && rng() < 0.75) return e.p;
    if (e.type === 'claim' && v.known[e.goal] && v.known[e.goal] !== e.v && v.role === 'miner' && rng() < 0.9) return e.p;
    if ((e.type === 'rock' || (e.type === 'dig' && e.dead)) && rng() < 0.2) return e.p;
  }
  return null;
}
