import type { CardFace, Edges, Mode, Rng, Tool } from './types';

export const TOOLS: readonly Tool[] = ['pick', 'lamp', 'cart'];
export const DECK_SIZE = { classic: 67, calm: 49, wild: 67 } as const;

export function shuffle<T>(a: T[], rng: Rng): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}
const pick = <T>(a: readonly T[], rng: Rng): T => a[Math.floor(rng() * a.length)]!;

export const edges = (s: string): Edges => [s.includes('N'), s.includes('E'), s.includes('S'), s.includes('W')];
/** Rotate clockwise by quarter turns. */
export function rotate(e: Edges, quarters: number): Edges {
  let r = e;
  for (let i = 0; i < quarters; i++) r = [r[3], r[0], r[1], r[2]];
  return r;
}
/** The only turn a player may give a card: 180°. */
export const flip = (e: Edges): Edges => rotate(e, 2);

export const handSize = (n: number) => (n <= 5 ? 6 : n <= 7 ? 5 : 4);

function wildDeck(rng: Rng): CardFace[] {
  const shapes = ['NESW', 'NES', 'ESW', 'NSW', 'NEW', 'NS', 'EW', 'NE', 'ES', 'SW', 'NW', 'N', 'E', 'S', 'W'];
  return Array.from({ length: DECK_SIZE.wild }, (): CardFace => {
    const r = rng();
    if (r < 0.62) {
      const s = pick(shapes, rng);
      return { t: 'path', e: edges(s), dead: s.length === 1 || rng() < 0.18 };
    }
    if (r < 0.75) return { t: 'break', tools: [pick(TOOLS, rng)] };
    if (r < 0.86) {
      const two = rng() < 0.25;
      return { t: 'fix', tools: shuffle([...TOOLS], rng).slice(0, two ? 2 : 1) };
    }
    return r < 0.95 ? { t: 'map' } : { t: 'rock' };
  });
}

export function buildDeck(mode: Mode, rng: Rng): CardFace[] {
  if (mode === 'wild') return wildDeck(rng);
  const d: CardFace[] = [];
  // Shapes are listed upright, then turned on their side like the board.
  const path = (s: string, dead: boolean): CardFace => ({ t: 'path', e: rotate(edges(s), 3), dead });
  const open: [string, number][] = [['NESW', 5], ['NES', 5], ['ESW', 5], ['NS', 4], ['EW', 3], ['ES', 4], ['SW', 5]];
  for (const [s, n] of open) for (let i = 0; i < n; i++) d.push(path(s, false));
  for (const s of ['NESW', 'NES', 'ESW', 'NS', 'EW', 'ES', 'SW', 'N', 'E']) d.push(path(s, true));
  if (mode === 'classic') {
    for (const tool of TOOLS) {
      for (let i = 0; i < 3; i++) d.push({ t: 'break', tools: [tool] });
      for (let i = 0; i < 2; i++) d.push({ t: 'fix', tools: [tool] });
    }
    d.push({ t: 'fix', tools: ['pick', 'lamp'] }, { t: 'fix', tools: ['pick', 'cart'] }, { t: 'fix', tools: ['lamp', 'cart'] });
  }
  for (let i = 0; i < 6; i++) d.push({ t: 'map' });
  for (let i = 0; i < 3; i++) d.push({ t: 'rock' });
  return shuffle(d, rng);
}

export const goldPool = (rng: Rng): number[] =>
  shuffle([...Array<number>(16).fill(1), ...Array<number>(8).fill(2), ...Array<number>(4).fill(3)], rng);
