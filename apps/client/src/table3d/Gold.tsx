import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { DodecahedronGeometry, MeshLambertMaterial, Object3D, type InstancedMesh } from 'three';
import type { Spot } from './layout';

/* Everybody's winnings, heaped up in front of them. */

const nugget = new DodecahedronGeometry(0.15).scale(1.15, 0.8, 0.95);
export const gold = new MeshLambertMaterial({ color: '#f5b83d', emissive: '#c98412', emissiveIntensity: 0.55 });
export const deepGold = new MeshLambertMaterial({ color: '#c98a1e', emissive: '#7a4a08', emissiveIntensity: 0.4 });

const LAYERS = [9, 6, 4, 2, 1];
/** Where the nth nugget of a heap goes. After 22, more of them scatter round the edge. */
export function heapSpot(n: number): { x: number; y: number; z: number } {
  let i = n, layer = 0;
  while (layer < LAYERS.length && i >= LAYERS[layer]!) i -= LAYERS[layer++]!;
  if (layer === LAYERS.length) return { x: Math.cos(i * 2.4) * 0.62, y: 0.09, z: Math.sin(i * 2.4) * 0.5 };
  const size = LAYERS[layer]!, a = (i / size) * Math.PI * 2 + layer, r = size === 1 ? 0 : 0.42 * (1 - layer * 0.21) * (size > 6 && i % 3 === 0 ? 0.45 : 1);
  return { x: Math.cos(a) * r, y: 0.09 + layer * 0.16, z: Math.sin(a) * r * 0.85 };
}

/** `add` more nuggets are on their way from `from`. */
export type Heap = { at: Spot; have: number; add: number };
const EACH = 620, MAX = 400, o = new Object3D();

export function Gold({ heaps, from, start }: { heaps: Heap[]; from: Spot | null; start: number }) {
  const mesh = useRef<InstancedMesh>(null), done = useRef(false), invalidate = useThree((s) => s.invalidate);
  const all = useMemo(() => heaps.flatMap((h, p) => Array.from({ length: h.have + h.add }, (_, i) => ({
    at: h.at, spot: heapSpot(i), turn: i * 1.7 + p, delay: i < h.have ? -1 : (i - h.have) * 130 + p * 35,
  }))).slice(0, MAX), [heaps]);
  useEffect(() => { done.current = false; invalidate(); }, [all, start, invalidate]);
  useFrame(() => {
    const m = mesh.current;
    if (!m || done.current) return;
    const now = performance.now();
    let moving = false;
    all.forEach(({ at, spot, turn, delay }, i) => {
      const t = delay < 0 || !from ? 1 : Math.min(1, (now - start - delay) / EACH);
      if (t < 1) moving = true;
      const k = Math.max(0, t), ease = k * k * (3 - 2 * k), a = from ?? at;
      o.position.set(a.x + (at.x + spot.x - a.x) * ease, 0.1 + (spot.y - 0.1) * ease + Math.sin(k * Math.PI) * 2.6, a.z + (at.z + spot.z - a.z) * ease);
      o.rotation.set(turn + (1 - k) * 9, turn * 2, (1 - k) * 7);
      o.scale.setScalar(t <= 0 ? 0 : 1);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.count = all.length;
    m.instanceMatrix.needsUpdate = true;
    if (moving) invalidate();
    else done.current = true;
  });
  return <instancedMesh ref={mesh} args={[nugget, gold, MAX]} frustumCulled={false} castShadow />;
}
