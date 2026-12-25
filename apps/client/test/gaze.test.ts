import { expect, test } from 'vitest';
import { attend, lookAt, newMind } from '../src/table3d/gaze';
import { seatAt } from '../src/table3d/layout';

test('heads turn the right way, and no further than a neck can', () => {
  for (let n = 3; n <= 10; n++) for (let a = 1; a < n; a++) for (let b = 0; b < n; b++) {
    if (a === b) continue;
    const from = seatAt(a, 0, n), to = seatAt(b, 0, n), { yaw, pitch } = lookAt(from, { ...to, y: 1.95 });
    const ahead = from.facing + yaw, x = to.x - from.x, z = to.z - from.z;
    // Within 25 degrees of facing them, even for neighbours at a full table.
    expect((Math.sin(ahead) * x + Math.cos(ahead) * z) / Math.hypot(x, z)).toBeGreaterThan(Math.cos((25 * Math.PI) / 180));
    expect(pitch).toBeLessThan(0);
  }
});

test('a table of people notices a card in dribs and drabs, and some do not look at all', () => {
  let seed = 3;
  const chance = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const minds = Array.from({ length: 200 }, newMind), noticed = minds.map((m) => {
    let t = 0;
    while (attend(m, 'card', t, chance)) t += 10;
    return t;
  });
  expect(Math.max(...noticed) - Math.min(...noticed)).toBeGreaterThan(500);
  const looking = minds.filter((m) => m.cares).length;
  expect(looking).toBeGreaterThan(100);
  expect(looking).toBeLessThan(160);
});
