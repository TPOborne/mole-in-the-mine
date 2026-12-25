import { cardsToGoals, handSize, type PlayerView } from '@mole/engine';

/* How close the round is to running out, worked out from what everybody can see. */

export type Tension = {
  /** Cards still to be played, in the pile and in hands: one for each turn left. */
  left: number;
  /** 0 for most of the round, rising to 1 as the last cards go. */
  dark: number;
  /** The gold could still be reached, but only just in time. Everyone sweats alike, whichever side they are on. */
  sweat: boolean;
  /** The most urgent thing to tell people, if any. */
  warning: 'low' | 'empty' | 'last' | null;
};

export function tensionOf(v: PlayerView): Tension {
  const left = v.deckCount + v.handCounts.reduce((a, b) => a + b, 0), laps = left / v.n, hands = handSize(v.n);
  const calm: Tension = { left, dark: 0, sweat: false, warning: null };
  if (v.phase === 'reveal') return calm;
  const near = Math.min(...cardsToGoals(v.board));
  return {
    left,
    dark: Math.min(1, Math.max(0, (hands + 1.5 - laps) / hands)),
    sweat: laps <= hands && near <= 3 && near <= left,
    warning: left <= v.n ? 'last' : v.deckCount === 0 ? 'empty' : v.deckCount <= v.n ? 'low' : null,
  };
}
