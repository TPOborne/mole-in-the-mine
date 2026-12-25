import { GOALS, key, type GameEvent, type GameState } from '@mole/engine';
import type { Award } from '@mole/protocol';

/** What one player has done over the whole game. Kept on the server until the end. */
export type Tally = { dug: number; broke: number; fixed: number; fibs: number; pointedAt: number; maps: number; turns: number; thinkMs: number };
export const newTally = (): Tally => ({ dug: 0, broke: 0, fixed: 0, fibs: 0, pointedAt: 0, maps: 0, turns: 0, thinkMs: 0 });

export function count(tally: Tally[], events: GameEvent[], state: GameState) {
  for (const e of events) {
    const t = 'p' in e ? tally[e.p] : undefined;
    if (!t) continue;
    if (e.type === 'dig' && !e.dead) t.dug++;
    if (e.type === 'rock' || (e.type === 'use' && e.card === 'break')) t.broke++;
    if (e.type === 'use' && e.card === 'fix' && e.target !== e.p) t.fixed++;
    if (e.type === 'map') t.maps++;
    if (e.type === 'claim') {
      const goal = state.board[key(GOALS[e.goal]!)]!;
      if (goal.kind === 'goal' && goal.goal !== e.v) t.fibs++;
    }
  }
}

const MOST = 4;
/** Hands out up to four awards, to as many different people as possible. */
export function awardsFor(tally: Tally[], bots: boolean[]): Award[] {
  const best = (kind: Award['kind'], least: number, score: (t: Tally, i: number) => number): Award[] => {
    const all = tally.map(score), n = Math.max(...all);
    return n >= least ? [{ kind, seat: all.indexOf(n), n }] : [];
  };
  const all = [
    ...best('fibber', 1, (t) => t.fibs),
    ...best('vandal', 2, (t) => t.broke),
    ...best('suspect', 2, (t) => t.pointedAt),
    // Bots only pretend to think.
    ...best('slow', 5, (t, i) => (bots[i] || t.turns < 3 ? 0 : Math.round(t.thinkMs / t.turns / 1000))),
    ...best('friend', 2, (t) => t.fixed),
    ...best('digger', 3, (t) => t.dug),
    ...best('nosy', 3, (t) => t.maps),
  ];
  const won = new Set<number>(), first = all.filter((a) => !won.has(a.seat) && won.add(a.seat));
  return [...first, ...all.filter((a) => !first.includes(a))].slice(0, MOST);
}
