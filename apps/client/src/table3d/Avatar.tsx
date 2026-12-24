import { memo, useEffect, useMemo } from 'react';
import { CapsuleGeometry, CylinderGeometry, MeshLambertMaterial, Quaternion, SphereGeometry, Vector3, type Material } from 'three';
import { mix } from '../cardArt';
import { cardShape, LABEL, labelTexture } from './assets';
import type { Seat } from './layout';

/* A simple miner: rounded body, helmet with a lamp, and two jointed arms holding a fan of
   cards. The body is always the same, so nothing about it can hint at a player's role. */

const torso = new CapsuleGeometry(0.74, 0.9, 6, 20);
const head = new SphereGeometry(0.62, 24, 18);
const dome = new SphereGeometry(0.64, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
const brim = new CylinderGeometry(0.76, 0.78, 0.1, 28);
const lamp = new CylinderGeometry(0.17, 0.2, 0.16, 18).rotateX(Math.PI / 2);
const ball = new SphereGeometry(1, 14, 12);
const limb = new CylinderGeometry(1, 1, 1, 12);

const skin = new MeshLambertMaterial({ color: '#e9bd93' });
const nose = new MeshLambertMaterial({ color: '#d99a72' });
const dark = new MeshLambertMaterial({ color: '#2a1d14' });
const glow = new MeshLambertMaterial({ color: '#fff4c2', emissive: '#fff4c2', emissiveIntensity: 0.8 });

type V3 = [number, number, number];
const UPPER = 0.85, FORE = 0.85;

/** Where the elbow goes for a shoulder and hand, bending down and outwards. */
export function elbow(shoulder: Vector3, hand: Vector3, side: number): Vector3 {
  const reach = hand.clone().sub(shoulder), length = Math.min(reach.length(), UPPER + FORE - 0.001);
  const along = (UPPER ** 2 - FORE ** 2 + length ** 2) / (2 * length);
  const axis = reach.normalize(), bend = new Vector3(side * 0.7, -1, 0);
  bend.addScaledVector(axis, -bend.dot(axis)).normalize();
  return shoulder.clone().addScaledVector(axis, along).addScaledVector(bend, Math.sqrt(Math.max(0, UPPER ** 2 - along ** 2)));
}

function Bone({ from, to, width, material }: { from: Vector3; to: Vector3; width: number; material: MeshLambertMaterial }) {
  const way = to.clone().sub(from), length = way.length();
  const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), way.normalize());
  return <mesh geometry={limb} material={material} position={from.clone().add(to).multiplyScalar(0.5)} quaternion={turn} scale={[width, length, width]} castShadow />;
}

function Arm({ side, hand, sleeve }: { side: 1 | -1; hand: V3; sleeve: MeshLambertMaterial }) {
  const s = new Vector3(side * 0.72, 1.12, 0.1), h = new Vector3(...hand), e = elbow(s, h, side);
  return <>
    <Bone from={s} to={e} width={0.2} material={sleeve} />
    <mesh geometry={ball} material={sleeve} position={e} scale={0.2} />
    <Bone from={e} to={h} width={0.17} material={sleeve} />
    <mesh geometry={ball} material={skin} position={h} scale={0.22} castShadow />
  </>;
}

/** Other players' cards are only ever a count, so every one of them shows its back. */
function Fan({ count, back }: { count: number; back: Material[] }) {
  const spread = Math.min(0.2, 0.9 / Math.max(1, count - 1));
  return (
    <group position={[0, 0.98, 1.06]} rotation={[-0.32, 0, 0]}>
      {Array.from({ length: count }, (_, i) => {
        const a = (i - (count - 1) / 2) * spread;
        return (
          <group key={i} position={[0, -0.5, i * 0.022]} rotation={[0, 0, -a]}>
            <mesh geometry={cardShape} material={back} position={[0, 0.95, 0]} rotation={[Math.PI / 2, Math.PI / 2, 0]} scale={0.72} />
          </group>
        );
      })}
    </group>
  );
}

type Props = { seat: Seat; name: string; colour: string; cards: number; active: boolean; away: boolean; back: Material[] };

export const Avatar = memo(function Avatar({ seat, name, colour, cards, active, away, back }: Props) {
  const label = useMemo(() => labelTexture(name, colour, active), [name, colour, active]);
  useEffect(() => () => label.dispose(), [label]);
  const [coat, sleeve] = useMemo(() => {
    const c = away ? mix(colour, '#3a332d', 0.25) : colour;
    return [new MeshLambertMaterial({ color: c }), new MeshLambertMaterial({ color: mix(c, '#1c1713', 0.8) })] as const;
  }, [colour, away]);
  useEffect(() => () => { coat.dispose(); sleeve.dispose(); }, [coat, sleeve]);

  // Turn the face up to 50° from the middle of the table towards the viewer.
  const toViewer = Math.atan2(Math.sin(-seat.facing), Math.cos(-seat.facing));
  const look = Math.abs(toViewer) > 2.2 ? 0 : Math.max(-0.87, Math.min(0.87, toViewer));

  return (
    <group position={[seat.x, 0, seat.z]}>
      <group rotation={[0, seat.facing, 0]}>
        <mesh geometry={torso} material={coat} position={[0, 0.3, 0]} castShadow />
        <mesh geometry={ball} material={dark} position={[0, 0.62, 0.36]} scale={[0.5, 0.62, 0.45]} />
        {/* The table is seen from above, so heads look up, and partly towards the viewer. */}
        <group position={[0, 1.95, 0.02]} rotation={[away ? 0.5 : -0.42, 0, 0]}>
          <group rotation={[0, away ? 0 : look, 0]}>
            <mesh geometry={head} material={skin} castShadow />
            <mesh geometry={ball} material={dark} position={[-0.21, 0.04, 0.55]} scale={[0.075, 0.1, 0.05]} />
            <mesh geometry={ball} material={dark} position={[0.21, 0.04, 0.55]} scale={[0.075, 0.1, 0.05]} />
            <mesh geometry={ball} material={nose} position={[0, -0.1, 0.62]} scale={0.1} />
            <group position={[0, 0.2, -0.1]} rotation={[-0.3, 0, 0]}>
              <mesh geometry={dome} material={coat} castShadow />
              <mesh geometry={brim} material={sleeve} />
              <mesh geometry={lamp} material={away ? dark : glow} position={[0, 0.3, 0.62]} />
            </group>
          </group>
        </group>
        <Arm side={-1} hand={[-0.3, 0.82, 0.98]} sleeve={sleeve} />
        <Arm side={1} hand={[0.3, 0.82, 0.98]} sleeve={sleeve} />
        <Fan count={cards} back={back} />
      </group>
      <sprite position={[0, 3.32, 0]} scale={[LABEL.w, LABEL.h, 1]} renderOrder={5}>
        <spriteMaterial map={label} depthTest={false} transparent opacity={away ? 0.6 : 1} toneMapped={false} />
      </sprite>
    </group>
  );
});
