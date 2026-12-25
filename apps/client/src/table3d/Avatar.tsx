import { memo, useEffect, useMemo, useRef, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { BoxGeometry, CapsuleGeometry, CylinderGeometry, MeshLambertMaterial, SphereGeometry, Vector3, type Group, type Material, type Mesh } from 'three';
import type { Look } from '@mole/protocol';
import type { Said } from '../useRoom';
import { Bubble } from './Bubble';
import { mix } from '../cardArt';
import { cardShape, LABEL, labelTexture } from './assets';
import { attend, lookAt, newMind, RESTLESS_MS, staresAt, type Waiting } from './gaze';
import type { Seat } from './layout';
import { deepGold, gold } from './Gold';
import { Sweat } from './Mood';
import { bareHeaded, Beard, Glasses, Hair, Hat, noses, skins } from './Looks';
import { LEFT, newAct, RIGHT, sampleMood, type Mood } from './moods';
import { newPose, sample, samplePoint, type Aim, type Motion } from './moves';

/* A simple miner: rounded body, helmet with a lamp, and two jointed arms holding a fan of
   cards. The body is always the same, so nothing about it can hint at a player's role. */

const torso = new CapsuleGeometry(0.74, 0.9, 6, 20);
const head = new SphereGeometry(0.62, 24, 18);
const ball = new SphereGeometry(1, 14, 12);
const tooth = new BoxGeometry(0.1, 0.17, 0.05);
const pointer = new CapsuleGeometry(0.085, 0.42, 4, 10);
const limb = new CylinderGeometry(1, 1, 1, 12);

const dark = new MeshLambertMaterial({ color: '#2a1d14' });
const fur = new MeshLambertMaterial({ color: '#5b4338' }), snout = new MeshLambertMaterial({ color: '#8a6a5a' }), pink = new MeshLambertMaterial({ color: '#f08a9b' });
const whisker = new MeshLambertMaterial({ color: '#d8c7a2' });
const enamel = new MeshLambertMaterial({ color: '#fff4c2', emissive: '#fff4c2', emissiveIntensity: 0.8 });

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
export function MovingArm({ parts, sleeve, skin, size = 1 }: { parts: Parts; sleeve: Material; skin: Material; size?: number }) {
  return <>
    <mesh ref={(m) => { parts.upper = m; }} geometry={limb} material={sleeve} scale={[0.2 * size, 1, 0.2 * size]} castShadow />
    <mesh ref={(m) => { parts.joint = m; }} geometry={ball} material={sleeve} scale={0.2 * size} />
    <mesh ref={(m) => { parts.fore = m; }} geometry={limb} material={sleeve} scale={[0.17 * size, 1, 0.17 * size]} castShadow />
    <mesh ref={(m) => { parts.palm = m; }} geometry={ball} material={skin} scale={0.22 * size} castShadow />
    <mesh ref={(m) => { parts.finger = m; }} geometry={pointer} material={skin} scale={size} visible={false} castShadow />
  </>;
}

/** Other players' cards are only ever a count, so every one of them shows its back. */
function Fan({ count, back, group }: { count: number; back: Material[]; group: RefObject<Group | null> }) {
  const spread = Math.min(0.2, 0.9 / Math.max(1, count - 1));
  return (
    <group ref={group} position={[0, 0.98, 1.06]} rotation={[-0.32, 0, 0]}>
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

type Props = { seat: Seat; name: string; colour: string; look: Look; cards: number; active: boolean; away: boolean; back: Material[]; motion: Motion | null; aim: Aim | null;
  /** This player's number, and how many are at the table. */
  order: number; n: number;
  waiting: Waiting | null;
  /** The card on the move, which everyone follows with their eyes, or else something worth a look for a while. */
  focus: RefObject<Vector3 | null>; gaze: Gaze | null;
  mood: Mood | null;
  said?: Said | null;
  /** Set once the round is over, if this is a Mole: when to turn round, and when the helmet pops off. */
  unmask: { start: number; pop: number } | null;
  /** The cards are running out with the gold in reach. */
  sweating: boolean;
  /** Wear a gold helmet, for the winner. */
  golden?: boolean;
  /** Leave out the idle fidgeting. Staring stays: it shows who is holding things up. */
  calm: boolean;
};
export type Gaze = { at: Vector3; until: number };
const SHOULDER = new Vector3(0.72, 1.12, 0.1), SHOULDER_L = new Vector3(-0.72, 1.12, 0.1), RESTING = RIGHT;
const ramp = (k: number) => { const c = Math.min(1, Math.max(0, k)); return c * c * (3 - 2 * c); };

export const Avatar = memo(function Avatar({ seat, name, colour, look: style, cards, active, away, back, motion, aim, order, n, waiting, focus, gaze, mood, said = null, unmask, sweating, golden = false, calm }: Props) {
  const label = useMemo(() => labelTexture(name, colour, active), [name, colour, active]);
  useEffect(() => () => label.dispose(), [label]);
  const skin = skins[style.skin]!;
  const [coat, sleeve] = useMemo(() => {
    const c = away ? mix(colour, '#3a332d', 0.25) : colour;
    return [new MeshLambertMaterial({ color: c }), new MeshLambertMaterial({ color: mix(c, '#1c1713', 0.8) })] as const;
  }, [colour, away]);
  useEffect(() => () => { coat.dispose(); sleeve.dispose(); }, [coat, sleeve]);

  // At rest, turn the face up to 50° from the middle of the table towards the viewer.
  const toViewer = Math.atan2(Math.sin(-seat.facing), Math.cos(-seat.facing));
  const toMe = -toViewer;
  const look = Math.abs(toViewer) > 2.2 ? 0 : Math.max(-0.87, Math.min(0.87, toViewer));

  const body = useRef<Group>(null), arm = useMemo(noArm, []), left = useMemo(noArm, []), fan = useRef<Group>(null), act = useMemo(newAct, []), pose = useMemo(newPose, []), moving = useRef(false);
  const home = useMemo(() => RESTING.clone().applyAxisAngle(UP, seat.facing).add(new Vector3(seat.x, 0, seat.z)), [seat]);
  useEffect(() => { poseArm(arm, SHOULDER, RESTING, 1); poseArm(left, SHOULDER_L, LEFT, -1); }, [arm, left]);
  const face = useRef<Mesh>(null), helmet = useRef<Group>(null), hair = useRef<Group>(null), beard = useRef<Group>(null), mole = useRef<Group>(null);

  // Heads turn, blink and fidget in short bursts, so that nothing is drawn in between.
  const headRef = useRef<Group>(null), eyes = useRef<(Mesh | null)[]>([]), invalidate = useThree((s) => s.invalidate);
  const idle = useRef({ yaw: 0, pitch: 0, tilt: 0, sway: 0, blink: -1e9, bored: false });
  const mind = useMemo(newMind, []), seen = useRef({ yaw: 0, pitch: -0.42 });
  useEffect(() => {
    if (away || calm) return;
    let timer = 0;
    const next = () => {
      // Fewer fidgets each at a bigger table, to spare the battery.
      timer = window.setTimeout(() => {
        const some = (most: number) => (Math.random() * 2 - 1) * most;
        idle.current = { yaw: some(0.5), pitch: some(0.12), tilt: some(0.14), sway: some(0.07), blink: performance.now(), bored: Math.random() < 0.3 };
        invalidate();
        next();
      }, (1400 + Math.random() * 2200) * Math.min(5, n - 1));
    };
    next();
    return () => { window.clearTimeout(timer); idle.current = { yaw: 0, pitch: 0, tilt: 0, sway: 0, blink: -1e9, bored: false }; };
  }, [away, calm, n, invalidate]);
  const stareFrom = useMemo(() => (waiting && waiting.player !== order ? staresAt(waiting) : Infinity), [waiting, order]);
  useEffect(() => {
    if (stareFrom === Infinity) return;
    const timer = window.setTimeout(() => invalidate(), Math.max(0, stareFrom - performance.now()) + 20);
    return () => window.clearTimeout(timer);
  }, [stareFrom, invalidate]);
  useFrame((_, dt) => {
    const h = headRef.current, b = body.current;
    if (!h || !b) return;
    const now = performance.now(), i = idle.current, event = gaze && now < gaze.until ? gaze.at : null;
    const slow = waiting && now >= stareFrom;
    // Even a stare wanders off now and then.
    const late = attend(mind, focus.current ? 'card' : event ? 'event' : slow && !i.bored ? 'stare' : 'rest', now);
    let yaw = look + i.yaw, pitch = -0.42 + i.pitch, tilt = i.tilt;
    if (unmask && now >= unmask.start) [yaw, pitch, tilt] = [0, -0.7, 0];
    else if (away) [yaw, pitch, tilt] = [0, 0.5, 0];
    else if (mind.pull !== 'rest' && mind.cares) {
      const at = mind.pull === 'card' ? focus.current : mind.pull === 'event' ? event : waiting?.at;
      if (at) {
        const to = lookAt(seat, at);
        if (mind.pull === 'stare' && waiting?.you) to.pitch = -0.55;
        seen.current = { yaw: look + (to.yaw - look) * mind.reach + mind.off.yaw, pitch: to.pitch + mind.off.pitch };
      }
      // Once it has gone, they go on looking where it was until they notice.
      ({ yaw, pitch } = seen.current);
      // After a good while the staring comes with tilted heads.
      tilt = mind.pull === 'stare' && waiting && now - waiting.since > RESTLESS_MS ? i.tilt * 2 : i.tilt * 0.4;
    } else if (active) [yaw, pitch] = [look * 0.5 + i.yaw * 0.6, -0.15 + i.pitch]; // thinking it over
    const t = 1 - Math.exp(-(unmask ? 7 : mind.speed) * Math.min(dt, 0.05));
    let still = true;
    const glide = (from: number, to: number) => {
      if (Math.abs(to - from) < 0.01) return to;
      still = false;
      return from + (to - from) * t;
    };
    h.rotation.set(glide(h.rotation.x, pitch + act.nod), glide(h.rotation.y, yaw), glide(h.rotation.z, tilt));
    b.rotation.z = glide(b.rotation.z, motion || aim ? 0 : i.sway);
    const shut = act.shut || now - i.blink < 130;
    for (const eye of eyes.current) if (eye) eye.scale.y = shut ? 0.015 : 0.1;
    if (!still || shut || late) invalidate();
  });
  useFrame(({ invalidate }) => {
    const b = body.current;
    if (!b) return;
    const now = performance.now(), pointing = motion ? null : aim, busy = !!motion || !!pointing;
    sampleMood(busy ? null : mood, now, act);
    if ((mood && now < mood.start + mood.ms) || unmask) invalidate();
    if (unmask) {
      // A Mole turns to face you, and off comes the helmet.
      const t = (now - unmask.pop) / 1000, out = t > 0;
      b.rotation.y = seat.facing - toMe * ramp((now - unmask.start) / 700);
      // Without a hat, it is the hair that turns out to be a disguise.
      const wig = bareHeaded(style), up = out ? 5 * t - 5 * t * t : 0, away = out ? 1.8 * t : 0, spin = out ? 5 * t : 0;
      if (helmet.current) {
        helmet.current.position.set(0, 0.2 + up, -0.1 - away);
        helmet.current.rotation.x = -0.3 - spin;
        helmet.current.visible = t < 1.4;
      }
      if (hair.current) {
        hair.current.visible = wig ? t < 1.4 : !out;
        if (wig) { hair.current.position.set(0, up, -away); hair.current.rotation.x = -spin; }
      }
      if (beard.current) beard.current.visible = !out;
      if (mole.current) {
        mole.current.visible = out;
        mole.current.scale.setScalar(out ? 1 + 0.35 * Math.exp(-6 * t) * Math.cos(t * 16) : 1);
      }
      if (face.current) face.current.material = out ? fur : skin;
    }
    // At rest there is nothing to do until the next move.
    if (!busy) {
      if (!moving.current && !act.on && !unmask) return;
      moving.current = act.on > 0;
      pose.lean = act.lean;
    } else {
      moving.current = true;
      if (motion) sample(motion, now, pose);
      else if (pointing) {
        samplePoint(pointing, home, now, pose);
        invalidate();
      }
    }
    b.rotation.x = pose.lean * 0.3;
    b.position.set(Math.sin(seat.facing) * pose.lean * 0.5, act.bounce, Math.cos(seat.facing) * pose.lean * 0.5);
    b.updateWorldMatrix(true, false);
    poseArm(arm, SHOULDER, busy ? b.worldToLocal(pose.hand) : act.right, 1, pointing ? b.worldToLocal(pointing.at.clone()) : act.thumb && !busy ? act.right.clone().add(UP) : undefined);
    poseArm(left, SHOULDER_L, act.left, -1);
    // Cards are laid down when both hands are needed.
    const down = Math.max(act.fan, unmask ? ramp((now - unmask.start) / 500) : 0);
    fan.current?.position.set(0, 0.98 - down * 0.72, 1.06 + down * 0.3);
    if (fan.current) fan.current.rotation.x = -0.32 - down * 1.15;
  });

  return (
    <group position={[seat.x, 0, seat.z]}>
      <group ref={body} rotation={[0, seat.facing, 0]} rotation-order="YXZ">
        <mesh geometry={torso} material={coat} position={[0, 0.3, 0]} castShadow />
        <mesh geometry={ball} material={dark} position={[0, 0.62, 0.36]} scale={[0.5, 0.62, 0.45]} />
        {/* The table is seen from above, so heads look up, and partly towards the viewer. */}
        <group position={[0, 1.95, 0.02]}>
          <group ref={headRef} rotation-order="YXZ">
            <mesh ref={face} geometry={head} material={skin} castShadow />
            <mesh ref={(m) => { eyes.current[0] = m; }} geometry={ball} material={dark} position={[-0.21, 0.04, 0.55]} scale={[0.075, 0.1, 0.05]} />
            <mesh ref={(m) => { eyes.current[1] = m; }} geometry={ball} material={dark} position={[0.21, 0.04, 0.55]} scale={[0.075, 0.1, 0.05]} />
            <mesh geometry={ball} material={noses[style.skin]!} position={[0, -0.1, 0.62]} scale={0.1} />
            <group ref={hair}><Hair look={style} /></group>
            <group ref={beard}><Beard look={style} /></group>
            <Glasses look={style} />
            {sweating && <Sweat still={calm} />}
            {unmask && (
              <group ref={mole} visible={false}>
                {[-1, 1].map((side) => <group key={side}>
                  <mesh geometry={ball} material={fur} position={[side * 0.5, 0.36, -0.05]} scale={[0.13, 0.13, 0.08]} castShadow />
                  {[-1, 0, 1].map((k) => <mesh key={k} geometry={limb} material={whisker} position={[side * 0.42, -0.16 + k * 0.07, 0.72]} rotation={[0, side * 0.35, Math.PI / 2 + side * k * 0.22]} scale={[0.013, 0.5, 0.013]} />)}
                </group>)}
                <mesh geometry={ball} material={snout} position={[0, -0.12, 0.74]} scale={[0.22, 0.17, 0.44]} castShadow />
                <mesh geometry={ball} material={pink} position={[0, -0.08, 1.17]} scale={[0.15, 0.12, 0.11]} />
                {[-1, 1].map((side) => <mesh key={side} geometry={tooth} material={enamel} position={[side * 0.055, -0.33, 0.93]} />)}
              </group>
            )}
            <group ref={helmet} position={[0, 0.2, -0.1]} rotation={[-0.3, 0, 0]}>
              <Hat look={golden ? { ...style, hat: 0 } : style} main={golden ? gold : coat} trim={golden ? deepGold : sleeve} on={!away} />
            </group>
          </group>
        </group>
        <MovingArm parts={left} sleeve={sleeve} skin={skin} />
        <MovingArm parts={arm} sleeve={sleeve} skin={skin} />
        <Fan count={cards} back={back} group={fan} />
      </group>
      {said && <Bubble key={said.start} said={said} side={seat.x > 0.5 ? -1 : 1} />}
      <sprite position={[0, 3.32, 0]} scale={[LABEL.w, LABEL.h, 1]} renderOrder={5} visible={!!name}>
        <spriteMaterial map={label} depthTest={false} transparent opacity={away ? 0.6 : 1} toneMapped={false} />
      </sprite>
    </group>
  );
});
