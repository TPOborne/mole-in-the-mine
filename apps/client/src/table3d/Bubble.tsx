import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { SpriteMaterial, type Sprite } from 'three';
import { REACT_MS, type Reaction } from '@mole/protocol';
import { FACE } from '../Reactions';
import type { Said } from '../useRoom';
import { canvas } from './assets';

const made = new Map<Reaction, SpriteMaterial>();
/** A speech bubble with a face in it, drawn once for each kind. */
function material(kind: Reaction) {
  let m = made.get(kind);
  if (!m) {
    const map = canvas(192, 192, (c) => {
      c.fillStyle = '#f4ece1';
      c.beginPath();
      c.arc(96, 84, 78, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.moveTo(66, 146);
      c.lineTo(96, 188);
      c.lineTo(126, 146);
      c.fill();
      c.font = '104px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = '#1a120c';
      c.fillText(FACE[kind], 96, 90);
    });
    m = new SpriteMaterial({ map, depthTest: false, transparent: true, toneMapped: false });
    made.set(kind, m);
  }
  return m;
}

/** Pops up beside somebody's head, on the side nearer the middle so that it stays on the screen. */
export function Bubble({ said, side }: { said: Said; side: 1 | -1 }) {
  const sprite = useRef<Sprite>(null);
  useFrame(({ invalidate }) => {
    const t = performance.now() - said.start, s = sprite.current;
    if (!s) return;
    const grow = 1 - Math.exp(-t / 70) * Math.cos(t / 60), shrink = Math.min(1, Math.max(0, (REACT_MS - t) / 180));
    s.scale.setScalar(Math.max(0.001, 1.5 * grow * shrink));
    s.position.set(side * 1.25, 2.75 + Math.sin(t / 260) * 0.06, 0.4);
    if (t < REACT_MS) invalidate();
  });
  return <sprite ref={sprite} material={material(said.kind)} renderOrder={6} scale={0.001} />;
}
