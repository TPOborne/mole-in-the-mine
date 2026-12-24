import { memo, useEffect, useMemo, useRef, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { CapsuleGeometry, CylinderGeometry, MeshLambertMaterial, Quaternion, SphereGeometry, Vector3, type Group, type Material, type Mesh } from 'three';
import { mix } from '../cardArt';
import { cardShape, LABEL, labelTexture } from './assets';
import { lookAt, RESTLESS_MS, staresAt, type Waiting } from './gaze';
import type { Seat } from './layout';
import { newPose, sample, samplePoint, type Aim, type Motion } from './moves';

/* A simple miner: rounded body, helmet with a lamp, and two jointed arms holding a fan of
   cards. The body is always the same, so nothing about it can hint at a player's role. */

const torso = new CapsuleGeometry(0.74, 0.9, 6, 20);
const head = new SphereGeometry(0.62, 24, 18);
const dome = new SphereGeometry(0.64, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
const brim = new CylinderGeometry(0.76, 0.78, 0.1, 28);
const lamp = new CylinderGeometry(0.17, 0.2, 0.16, 18).rotateX(Math.PI / 2);
const ball = new SphereGeometry(1, 14, 12);
const pointer = new CapsuleGeometry(0.085, 0.42, 4, 10);
const limb = new CylinderGeometry(1, 1, 1, 12);

const skin = new MeshLambertMaterial({ color: '#e9bd93' });
const nose = new MeshLambertMaterial({ color: '#d99a72' });
const dark = new MeshLambertMaterial({ color: '#2a1d14' });
const glow = new MeshLambertMaterial({ color: '#fff4c2', emissive: '#fff4c2', emissiveIntensity: 0.8 });

type V3 = [number, number, number];
const UPPER = 0.85, FORE = 0.85;

/**
 * Where the elbow goes for a shoulder and hand. Close in, it bends down and outwards. The table is
 * much wider than an arm, so to go further the arm stretches, and the elbow swings up clear of the cards.
 */
export function elbow(shoulder: Vector3, hand: Vector3, side: number): Vector3 {
  const reach = hand.clone().sub(shoulder), length = Math.max(0.01, reach.length());
  const bone = Math.max(UPPER, FORE, (length / 2) * 1.03), up = Math.min(1, Math.max(-1, (length - 2) / 0.4));
  const axis = reach.divideScalar(length), bend = new Vector3(side * 0.7, up, 0);
  bend.addScaledVector(axis, -bend.dot(axis)).normalize();
  return shoulder.clone().addScaledVector(axis, length / 2).addScaledVector(bend, Math.sqrt(Math.max(0, bone ** 2 - (length / 2) ** 2)));
}

type Parts = { upper: Mesh | null; joint: Mesh | null; fore: Mesh | null; palm: Mesh | null; finger: Mesh | null };
const UP = new Vector3(0, 1, 0);
function stretch(bone: Mesh | null, from: Vector3, to: Vector3) {
  if (!bone) return;
  const way = to.clone().sub(from), length = way.length();
  bone.position.copy(from).addScaledVector(way, 0.5);
  bone.quaternion.setFromUnitVectors(UP, way.divideScalar(length || 1));
  bone.scale.y = length;
}
/** `at` is what the hand points to, if it is pointing. */
export function poseArm(arm: Parts, shoulder: Vector3, hand: Vector3, side: number, at?: Vector3) {
  const e = elbow(shoulder, hand, side);
  stretch(arm.upper, shoulder, e);
  stretch(arm.fore, e, hand);
  arm.joint?.position.copy(e);
  arm.palm?.position.copy(hand);
  if (!arm.finger) return;
  arm.finger.visible = !!at;
  if (!at) return;
  const way = at.clone().sub(hand).normalize();
  arm.finger.position.copy(hand).addScaledVector(way, 0.4);
  arm.finger.quaternion.setFromUnitVectors(UP, way);
}
export const noArm = (): Parts => ({ upper: null, joint: null, fore: null, palm: null, finger: null });

/** An arm whose position is set frame by frame with `poseArm`. */
export function MovingArm({ parts, sleeve, size = 1 }: { parts: Parts; sleeve: Material; size?: number }) {
  return <>
    <mesh ref={(m) => { parts.upper = m; }} geometry={limb} material={sleeve} scale={[0.2 * size, 1, 0.2 * size]} castShadow />
    <mesh ref={(m) => { parts.joint = m; }} geometry={ball} material={sleeve} scale={0.2 * size} />
    <mesh ref={(m) => { parts.fore = m; }} geometry={limb} material={sleeve} scale={[0.17 * size, 1, 0.17 * size]} castShadow />
    <mesh ref={(m) => { parts.palm = m; }} geometry={ball} material={skin} scale={0.22 * size} castShadow />
    <mesh ref={(m) => { parts.finger = m; }} geometry={pointer} material={skin} scale={size} visible={false} castShadow />
  </>;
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

type Props = { seat: Seat; name: string; colour: string; cards: number; active: boolean; away: boolean; back: Material[]; motion: Motion | null; aim: Aim | null;
  /** This player's number, and how many are at the table. */
  order: number; n: number;
  waiting: Waiting | null;
  /** The card on the move, which everyone follows with their eyes, or whoever is being pointed at. */
  focus: RefObject<Vector3 | null>; pointed: Vector3 | null;
  /** Leave out the idle fidgeting. Staring stays: it shows who is holding things up. */
  calm: boolean;
};
const SHOULDER = new Vector3(0.72, 1.12, 0.1), RESTING = new Vector3(0.3, 0.82, 0.98);

export const Avatar = memo(function Avatar({ seat, name, colour, cards, active, away, back, motion, aim, order, n, waiting, focus, pointed, calm }: Props) {
  const label = useMemo(() => labelTexture(name, colour, active), [name, colour, active]);
  useEffect(() => () => label.dispose(), [label]);
  const [coat, sleeve] = useMemo(() => {
    const c = away ? mix(colour, '#3a332d', 0.25) : colour;
    return [new MeshLambertMaterial({ color: c }), new MeshLambertMaterial({ color: mix(c, '#1c1713', 0.8) })] as const;
  }, [colour, away]);
  useEffect(() => () => { coat.dispose(); sleeve.dispose(); }, [coat, sleeve]);

  // At rest, turn the face up to 50° from the middle of the table towards the viewer.
  const toViewer = Math.atan2(Math.sin(-seat.facing), Math.cos(-seat.facing));
  const look = Math.abs(toViewer) > 2.2 ? 0 : Math.max(-0.87, Math.min(0.87, toViewer));

  const body = useRef<Group>(null), arm = useMemo(noArm, []), pose = useMemo(newPose, []), moving = useRef(false);
  const home = useMemo(() => RESTING.clone().applyAxisAngle(UP, seat.facing).add(new Vector3(seat.x, 0, seat.z)), [seat]);
  useEffect(() => poseArm(arm, SHOULDER, RESTING, 1), [arm]);

  // Heads turn, blink and fidget in short bursts, so that nothing is drawn in between.
  const headRef = useRef<Group>(null), eyes = useRef<(Mesh | null)[]>([]), invalidate = useThree((s) => s.invalidate);
  const idle = useRef({ yaw: 0, pitch: 0, tilt: 0, sway: 0, blink: -1e9 });
  useEffect(() => {
    if (away || calm) return;
    let timer = 0;
    const next = () => {
      // Fewer fidgets each at a bigger table, to spare the battery.
      timer = window.setTimeout(() => {
        const some = (most: number) => (Math.random() * 2 - 1) * most;
        idle.current = { yaw: some(0.5), pitch: some(0.12), tilt: some(0.14), sway: some(0.07), blink: performance.now() };
        invalidate();
        next();
      }, (1400 + Math.random() * 2200) * Math.min(5, n - 1));
    };
    next();
    return () => { window.clearTimeout(timer); idle.current = { yaw: 0, pitch: 0, tilt: 0, sway: 0, blink: -1e9 }; };
  }, [away, calm, n, invalidate]);
  const stareFrom = waiting && waiting.player !== order ? staresAt(waiting, order) : Infinity;
  useEffect(() => {
    if (stareFrom === Infinity) return;
    const timer = window.setTimeout(() => invalidate(), Math.max(0, stareFrom - performance.now()) + 20);
    return () => window.clearTimeout(timer);
  }, [stareFrom, invalidate]);
  useFrame((_, dt) => {
    const h = headRef.current, b = body.current;
    if (!h || !b) return;
    const now = performance.now(), i = idle.current, watched = focus.current ?? pointed;
    let yaw = look + i.yaw, pitch = -0.42 + i.pitch, tilt = i.tilt;
    if (away) [yaw, pitch, tilt] = [0, 0.5, 0];
    else if (watched) ({ yaw, pitch } = lookAt(seat, watched)), tilt = 0;
    else if (waiting && now >= stareFrom) {
      ({ yaw, pitch } = lookAt(seat, waiting.at));
      if (waiting.you) pitch = -0.55;
      // After a good while the staring comes with tilted heads.
      tilt = now - waiting.since > RESTLESS_MS ? i.tilt * 2 : 0;
    } else if (active) [yaw, pitch] = [look * 0.5 + i.yaw * 0.6, -0.15 + i.pitch]; // thinking it over
    const t = 1 - Math.exp(-7 * Math.min(dt, 0.05));
    let still = true;
    const glide = (from: number, to: number) => {
      if (Math.abs(to - from) < 0.01) return to;
      still = false;
      return from + (to - from) * t;
    };
    h.rotation.set(glide(h.rotation.x, pitch), glide(h.rotation.y, yaw), glide(h.rotation.z, tilt));
    b.rotation.z = glide(b.rotation.z, motion || aim ? 0 : i.sway);
    const shut = now - i.blink < 130;
    for (const eye of eyes.current) if (eye) eye.scale.y = shut ? 0.015 : 0.1;
    if (!still || shut) invalidate();
  });
  useFrame(({ invalidate }) => {
    const b = body.current;
    if (!b) return;
    // At rest there is nothing to do until the next move.
    const pointing = motion ? null : aim;
    if (!motion && !pointing) {
      if (!moving.current) return;
      moving.current = false;
      pose.lean = 0;
      pose.hand.copy(RESTING);
    } else {
      moving.current = true;
      if (motion) sample(motion, performance.now(), pose);
      else if (pointing) {
        samplePoint(pointing, home, performance.now(), pose);
        invalidate();
      }
    }
    b.rotation.x = pose.lean * 0.3;
    b.position.set(Math.sin(seat.facing) * pose.lean * 0.5, 0, Math.cos(seat.facing) * pose.lean * 0.5);
    b.updateWorldMatrix(true, false);
    poseArm(arm, SHOULDER, moving.current ? b.worldToLocal(pose.hand) : RESTING, 1, pointing ? b.worldToLocal(pointing.at.clone()) : undefined);
  });

  return (
    <group position={[seat.x, 0, seat.z]}>
      <group ref={body} rotation={[0, seat.facing, 0]} rotation-order="YXZ">
        <mesh geometry={torso} material={coat} position={[0, 0.3, 0]} castShadow />
        <mesh geometry={ball} material={dark} position={[0, 0.62, 0.36]} scale={[0.5, 0.62, 0.45]} />
        {/* The table is seen from above, so heads look up, and partly towards the viewer. */}
        <group position={[0, 1.95, 0.02]}>
          <group ref={headRef} rotation-order="YXZ">
            <mesh geometry={head} material={skin} castShadow />
            <mesh ref={(m) => { eyes.current[0] = m; }} geometry={ball} material={dark} position={[-0.21, 0.04, 0.55]} scale={[0.075, 0.1, 0.05]} />
            <mesh ref={(m) => { eyes.current[1] = m; }} geometry={ball} material={dark} position={[0.21, 0.04, 0.55]} scale={[0.075, 0.1, 0.05]} />
            <mesh geometry={ball} material={nose} position={[0, -0.1, 0.62]} scale={0.1} />
            <group position={[0, 0.2, -0.1]} rotation={[-0.3, 0, 0]}>
              <mesh geometry={dome} material={coat} castShadow />
              <mesh geometry={brim} material={sleeve} />
              <mesh geometry={lamp} material={away ? dark : glow} position={[0, 0.3, 0.62]} />
            </group>
          </group>
        </group>
        <Arm side={-1} hand={[-0.3, 0.82, 0.98]} sleeve={sleeve} />
        <MovingArm parts={arm} sleeve={sleeve} />
        <Fan count={cards} back={back} />
      </group>
      <sprite position={[0, 3.32, 0]} scale={[LABEL.w, LABEL.h, 1]} renderOrder={5}>
        <spriteMaterial map={label} depthTest={false} transparent opacity={away ? 0.6 : 1} toneMapped={false} />
      </sprite>
    </group>
  );
});
