import { expect, it, vi } from 'vitest';
import type { GameEvent } from '@mole/engine';

vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} });
vi.stubGlobal('addEventListener', () => {});
const { soundFor } = await import('../src/sound');

it('plays one result sound per round, whatever order the goals turn over in', () => {
  const reveal = (goal: number, kind: 'gold' | 'coal'): GameEvent => ({ type: 'reveal', goal, kind });
  const heard = (winner: 'miners' | 'mole', ...goals: GameEvent[]) => {
    const all = [...goals, { type: 'roundEnd', winner } as const];
    return all.map((e) => soundFor(e, all, 0));
  };
  expect(heard('miners', reveal(1, 'gold'), reveal(0, 'coal'), reveal(2, 'coal'))).toEqual(['gold', 'place', 'place', null]);
  expect(heard('mole', reveal(0, 'coal'), reveal(1, 'gold'), reveal(2, 'coal'))).toEqual(['fail', 'place', 'place', null]);
  // The cards ran out: turning over the gold is no reason to celebrate.
  expect(heard('mole', reveal(0, 'gold'), reveal(1, 'coal'), reveal(2, 'coal'))[0]).toBe('fail');
});
