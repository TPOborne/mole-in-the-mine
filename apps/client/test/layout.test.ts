import { describe, expect, it } from 'vitest';
import { BOARD_POINTS, framePose, LEAN_IN, nearestCell, pileSpots, project, seatAt, SIT_BACK, tablePoints } from '../src/table3d/layout';

const phone = { width: 412, height: 915, top: 152, bottom: 713, left: 8, right: 404 };

describe('table layout', () => {
  it('puts you at the bottom and the next player on your left', () => {
    for (const me of [0, 2]) {
      expect(seatAt(me, me, 4).z).toBeGreaterThan(7);
      expect(seatAt((me + 1) % 4, me, 4).x).toBeLessThan(-5);
      expect(seatAt((me + 2) % 4, me, 4).z).toBeLessThan(-7);
    }
  });

  it('keeps tools and piles clear of the board and each other at every table size', () => {
    for (let n = 3; n <= 10; n++) {
      const { deck, discard } = pileSpots(n), tools = Array.from({ length: n }, (_, p) => seatAt(p, 0, n).tools);
      for (const t of tools) {
        expect(Math.abs(t.x) > 4.3 || Math.abs(t.z) > 5.2).toBe(true);
        for (const pile of [deck, discard]) expect(Math.hypot(t.x - pile.x, t.z - pile.z)).toBeGreaterThan(1.05);
      }
    }
  });

  it('fits the view between the controls on a phone', () => {
    for (const [points, pitch] of [[BOARD_POINTS, LEAN_IN], [tablePoints(3), SIT_BACK], [tablePoints(10), SIT_BACK]] as const) {
      const pose = framePose(points, pitch, phone);
      for (const p of points) {
        const at = project(p, pose, phone.width / phone.height);
        expect(Math.abs(at.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(at.y)).toBeLessThanOrEqual((phone.bottom - phone.top) / phone.height + 1e-6);
      }
    }
  });

  it('reads a near miss as the closest legal cell, but not a tap far away', () => {
    expect(nearestCell({ x: 0.9, z: 3 }, [{ c: 2, r: 7 }])).toEqual({ c: 2, r: 7 });
    expect(nearestCell({ x: 0, z: 0 }, [{ c: 2, r: 7 }])).toBeNull();
  });
});
