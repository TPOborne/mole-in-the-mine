import { useRef } from 'react';
import { Canvas } from '@react-three/fiber';
import { PCFShadowMap, type Vector3 } from 'three';
import type { Look } from '@mole/protocol';
import { cardBackSVG } from '../cardArt';
import { cardMaterials } from './assets';
import { Avatar } from './Avatar';

const SEAT = { x: 0, z: 0, facing: 0, tools: { x: 0, z: 0 } };

/** The character you are putting together, just as they will look at the table. */
export default function Preview({ colour, look }: { colour: string; look: Look }) {
  const focus = useRef<Vector3 | null>(null);
  return (
    <Canvas frameloop="demand" flat dpr={[1, 2]} shadows={{ type: PCFShadowMap }} gl={{ antialias: true, alpha: true }}
      camera={{ fov: 26, position: [0, 4.3, 6.2] }} onCreated={({ camera }) => camera.lookAt(0, 1.72, 0)}>
      <ambientLight intensity={1} color="#ffe9cf" />
      <directionalLight position={[-3, 7, 5]} intensity={1.8} color="#fff0dc" castShadow />
      <Avatar seat={SEAT} name="" colour={colour} look={look} cards={0} active={false} away={false} back={cardMaterials(cardBackSVG())} motion={null} aim={null}
        order={0} n={2} waiting={null} focus={focus} gaze={null} mood={null} unmask={null} sweating={false} calm={matchMedia('(prefers-reduced-motion: reduce)').matches} />
    </Canvas>
  );
}
