import { memo } from 'react';
import { BoxGeometry, CylinderGeometry, MeshLambertMaterial, SphereGeometry, TorusGeometry, type Material } from 'three';
import { LOOKS, type Look } from '@mole/protocol';
import { mix } from '../cardArt';

/* Hair, hats, beards and glasses. The head is a ball of radius 0.62 around the middle, facing +z.
   Hats are always the player's own colour, so that people are still easy to tell apart. */

const ball = new SphereGeometry(1, 14, 12);
const dome = new SphereGeometry(0.64, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
const brim = new CylinderGeometry(0.76, 0.78, 0.1, 28);
const lamp = new CylinderGeometry(0.17, 0.2, 0.16, 18).rotateX(Math.PI / 2);
const band = new CylinderGeometry(0.67, 0.67, 0.2, 28);
const wide = new CylinderGeometry(1.08, 1.08, 0.07, 32);
const crown = new CylinderGeometry(0.47, 0.58, 0.55, 24);
const pipe = new CylinderGeometry(0.6, 0.56, 0.85, 28);
const ribbon = new CylinderGeometry(0.595, 0.595, 0.13, 28);
/** Leaves the face open. */
const scalp = new SphereGeometry(0.66, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.54).rotateX(-0.6);
const jaw = new SphereGeometry(0.67, 24, 12, 0, Math.PI * 2, Math.PI * 0.66, Math.PI * 0.34).rotateX(-0.45);
const round = new TorusGeometry(0.155, 0.026, 8, 24);
const square = new TorusGeometry(0.19, 0.028, 6, 4).rotateZ(Math.PI / 4);
const bar = new BoxGeometry(1, 0.04, 0.04);

const frame = new MeshLambertMaterial({ color: '#2a1d14' }), lens = new MeshLambertMaterial({ color: '#14110f' });
const unlit = new MeshLambertMaterial({ color: '#2a1d14' }), lit = new MeshLambertMaterial({ color: '#fff4c2', emissive: '#fff4c2', emissiveIntensity: 0.8 });
export const skins = LOOKS.skin.map((c) => new MeshLambertMaterial({ color: c }));
export const noses = LOOKS.skin.map((c) => new MeshLambertMaterial({ color: mix(c, '#b8583f', 0.72) }));
const tints = LOOKS.tint.map((c) => new MeshLambertMaterial({ color: c }));

const BOTH = [-1, 1] as const;
export const bareHeaded = (look: Look) => LOOKS.hat[look.hat] === 'No hat';

export const Hat = memo(function Hat({ look, main, trim, on }: { look: Look; main: Material; trim: Material; on: boolean }) {
  switch (LOOKS.hat[look.hat]) {
    case 'Helmet': return <>
      <mesh geometry={dome} material={main} castShadow />
      <mesh geometry={brim} material={trim} />
      <mesh geometry={lamp} material={on ? lit : unlit} position={[0, 0.3, 0.62]} />
    </>;
    case 'Flat cap': return <>
      <mesh geometry={dome} material={main} position={[0, 0.02, 0]} scale={[1.12, 0.72, 1.18]} castShadow />
      <mesh geometry={ball} material={trim} position={[0, 0.06, 0.66]} scale={[0.5, 0.06, 0.4]} castShadow />
      <mesh geometry={ball} material={trim} position={[0, 0.47, 0]} scale={0.07} />
    </>;
    case 'Bobble hat': return <>
      <mesh geometry={dome} material={main} position={[0, 0.02, 0]} scale={[1.03, 1.2, 1.03]} castShadow />
      <mesh geometry={band} material={trim} position={[0, 0.02, 0]} />
      <mesh geometry={ball} material={trim} position={[0, 0.88, 0]} scale={0.2} castShadow />
    </>;
    case 'Cowboy hat': return <>
      <mesh geometry={wide} material={main} position={[0, 0.06, 0]} scale={[1.12, 1, 0.95]} castShadow />
      <mesh geometry={crown} material={main} position={[0, 0.36, 0]} castShadow />
      <mesh geometry={ribbon} material={trim} position={[0, 0.16, 0]} />
    </>;
    case 'Top hat': return <>
      <mesh geometry={brim} material={main} position={[0, 0.06, 0]} scale={[1.12, 0.7, 1.12]} castShadow />
      <mesh geometry={pipe} material={main} position={[0, 0.5, 0]} castShadow />
      <mesh geometry={ribbon} material={trim} position={[0, 0.17, 0]} />
    </>;
    default: return null;
  }
});

export const Hair = memo(function Hair({ look }: { look: Look }) {
  const style = LOOKS.hair[look.hair], m = tints[look.tint]!;
  if (style === 'None') return null;
  return <>
    <mesh geometry={scalp} material={m} castShadow />
    {style === 'Curly' && Array.from({ length: 9 }, (_, i) => {
      // Round the sides and back, and over the top as well when there is no hat to fill.
      const a = Math.PI * (0.02 + (i / 8) * 0.96);
      return <group key={i}>
        <mesh geometry={ball} material={m} position={[Math.cos(a) * 0.62, 0.02 + (i % 2) * 0.12, -Math.sin(a) * 0.6 + 0.08]} scale={0.21} castShadow />
        {bareHeaded(look) && <mesh geometry={ball} material={m} position={[Math.cos(a) * 0.4, 0.5 + (i % 2) * 0.08, -Math.sin(a) * 0.4 + 0.22]} scale={0.21} castShadow />}
      </group>;
    })}
    {style === 'Long' && <>
      <mesh geometry={ball} material={m} position={[0, -0.4, -0.38]} scale={[0.64, 0.72, 0.3]} castShadow />
      {BOTH.map((s) => <mesh key={s} geometry={ball} material={m} position={[s * 0.6, -0.34, 0.02]} scale={[0.14, 0.52, 0.24]} castShadow />)}
    </>}
    {style === 'Bunches' && BOTH.map((s) => <mesh key={s} geometry={ball} material={m} position={[s * 0.82, -0.12, -0.02]} scale={[0.22, 0.32, 0.22]} castShadow />)}
    {style === 'Bun' && <mesh geometry={ball} material={m} position={[0, bareHeaded(look) ? 0.74 : 0.05, bareHeaded(look) ? -0.18 : -0.78]} scale={0.27} castShadow />}
  </>;
});

export const Beard = memo(function Beard({ look }: { look: Look }) {
  const style = LOOKS.beard[look.beard], m = tints[look.tint]!;
  if (style === 'None') return null;
  return <>
    {BOTH.map((s) => <mesh key={s} geometry={ball} material={m} position={[s * 0.14, -0.23, 0.6]} rotation={[0, s * 0.3, s * -0.3]} scale={style === 'Goatee' ? [0.15, 0.04, 0.06] : [0.18, 0.07, 0.08]} />)}
    {style === 'Goatee' && <mesh geometry={ball} material={m} position={[0, -0.6, 0.4]} rotation={[-0.35, 0, 0]} scale={[0.15, 0.27, 0.13]} castShadow />}
    {style === 'Full beard' && <mesh geometry={jaw} material={m} castShadow />}
  </>;
});

export const Glasses = memo(function Glasses({ look }: { look: Look }) {
  const style = LOOKS.glasses[look.glasses];
  if (style === 'None') return null;
  return (
    <group position={[0, 0.04, 0.63]}>
      {BOTH.map((s) => <group key={s} position={[s * 0.21, 0, 0]} rotation={[0, s * 0.22, 0]}>
        {style === 'Shades'
          ? <mesh geometry={ball} material={lens} scale={[0.19, 0.13, 0.04]} />
          : <mesh geometry={style === 'Round' ? round : square} material={frame} />}
        <mesh geometry={bar} material={frame} position={[s * 0.27, 0.03, -0.24]} rotation={[0, s * 1.05, 0]} scale={[0.5, 0.8, 0.8]} />
      </group>)}
      <mesh geometry={bar} material={frame} position={[0, 0.02, 0.02]} scale={[0.12, 1, 1]} />
    </group>
  );
});
