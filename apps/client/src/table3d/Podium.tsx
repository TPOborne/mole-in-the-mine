import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { BoxGeometry, CircleGeometry, MeshBasicMaterial, MeshLambertMaterial, PCFShadowMap, type PerspectiveCamera, type Vector3 } from 'three';
import type { SeatView } from '@mole/protocol';
import { cardBackSVG } from '../cardArt';
import { cardMaterials, labelTexture } from './assets';
import { Avatar } from './Avatar';
import { Gold } from './Gold';
import type { Said } from '../useRoom';
import { moodOf, type Mood } from './moods';

const box = new BoxGeometry(1, 1, 1), ground = new CircleGeometry(14, 40).rotateX(-Math.PI / 2);
const plank = new MeshLambertMaterial({ color: '#7a5233' }), edge = new MeshLambertMaterial({ color: '#553620' }), floor = new MeshLambertMaterial({ color: '#221a13' });
const HEIGHT = [2.3, 1.45, 0.8], WIDE = 2.2;
/** Winner in the middle, second on the left and third on the right. */
const PLACE = [0, -WIDE - 0.1, WIDE + 0.1];

function Crate({ x, h, rank }: { x: number; h: number; rank: number }) {
  const sign = useMemo(() => new MeshBasicMaterial({ map: labelTexture(String(rank), '#f5b83d', rank === 1), transparent: true, toneMapped: false }), [rank]);
  useEffect(() => () => { sign.map?.dispose(); sign.dispose(); }, [sign]);
  return (
    <group position={[x, 0, 0]}>
      <mesh geometry={box} material={plank} position={[0, h / 2, 0]} scale={[WIDE, h, 1.9]} castShadow receiveShadow />
      {[0.07, h - 0.07].map((y) => <mesh key={y} geometry={box} material={edge} position={[0, y, 0]} scale={[WIDE + 0.06, 0.14, 1.96]} />)}
      {[-1, 1].map((s) => <mesh key={s} geometry={box} material={edge} position={[s * (WIDE / 2 - 0.07), h / 2, 0.02]} scale={[0.14, h, 1.96]} />)}
      <mesh position={[0, h / 2, 0.99]} material={sign}><planeGeometry args={[2.4, 0.555]} /></mesh>
    </group>
  );
}

/** Backs away until everyone fits. */
function Frame({ half, top }: { half: number; top: number }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera, size = useThree((s) => s.size), invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const tan = Math.tan((camera.fov * Math.PI) / 360), mid = top / 2 - 0.15, far = Math.max(half / (tan * (size.width / size.height)), (top / 2 + 0.35) / tan) + 1.5;
    camera.position.set(0, mid + far * 0.2, far);
    camera.lookAt(0, mid, 0);
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, size, half, top, invalidate]);
  return null;
}

/** Everyone keeps going for a while, and then the picture rests. */
function Alive({ until }: { until: number }) {
  useFrame(({ invalidate }) => { if (performance.now() < until) invalidate(); });
  return null;
}

type Props = { seats: SeatView[]; scores: number[]; said: Said[] };
export default function Podium({ seats, scores, said }: Props) {
  const focus = useRef<Vector3 | null>(null), start = useMemo(() => performance.now(), []), back = cardMaterials(cardBackSVG());
  const people = useMemo(() => {
    const order = scores.map((s, p) => ({ s, p })).sort((a, b) => b.s - a.s);
    const rest = order.slice(3);
    return order.map(({ s, p }, i) => {
      const rank = order.filter((o) => o.s > s).length, late = Math.random() * 500;
      if (i < 3) return { p, rank, x: PLACE[i]!, y: HEIGHT[rank]!, z: 0, mood: { kind: rank === 0 ? 'cheer' : 'clap', start: start + 600 + late, ms: 11_000 } as Mood };
      // Everyone else gathers on both sides, in two rows.
      const k = i - 3, side = k % 2 ? 1 : -1, col = Math.floor(k / 4), behind = Math.floor(k / 2) % 2 === 1;
      return { p, rank, x: side * (4.5 + col * 1.9 + (behind ? 0.95 : 0)), y: behind ? 0.75 : 0, z: behind ? -1.7 : 0.4, mood: { kind: 'clap', start: start + 900 + late * 2 + (k / rest.length) * 300, ms: 9000 } as Mood };
    });
  }, [scores, start]);
  const words = useMemo(() => new Map(said.map((s) => [s.from, { said: s, mood: moodOf(s) }])), [said]);
  const half = Math.max(...people.map((q) => Math.abs(q.x))) + 1.3, tall = HEIGHT[0]! + 3.8;
  const heaps = useMemo(() => people.slice(0, 3).filter((q) => scores[q.p]! > 0).map((q) => ({ at: { x: q.x, z: 1.9 }, have: 0, add: Math.min(24, scores[q.p]!) })), [people, scores]);
  return (
    <Canvas frameloop="demand" flat dpr={[1, 2]} shadows={{ type: PCFShadowMap }} gl={{ antialias: true, alpha: true }} camera={{ fov: 24, near: 1, far: 120 }}>
      <Frame half={half} top={tall} />
      <Alive until={start + 12_500} />
      <ambientLight intensity={1} color="#ffe9cf" />
      <directionalLight position={[-5, 12, 9]} intensity={1.9} color="#fff0dc" castShadow shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-10} shadow-camera-right={10} shadow-camera-top={10} shadow-camera-bottom={-10} shadow-normalBias={0.03} />
      <mesh geometry={ground} material={floor} receiveShadow />
      {people.slice(0, 3).map((q) => <Crate key={q.p} x={q.x} h={q.y} rank={q.rank + 1} />)}
      <Gold heaps={heaps} from={{ x: 0, z: -3 }} start={start + 700} />
      {people.map((q) => (
        <group key={q.p} position={[0, q.y + 0.55, 0]}>
          <Avatar seat={{ x: q.x, z: q.z, facing: 0, tools: { x: 0, z: 0 } }} name={seats[q.p]!.name} colour={seats[q.p]!.colour} look={seats[q.p]!.look} cards={0} active={q.rank === 0}
            away={seats[q.p]!.away} back={back} motion={null} aim={null} order={q.p} n={people.length} waiting={null} focus={focus} gaze={null} said={words.get(q.p)?.said ?? null} mood={words.get(q.p)?.mood ?? q.mood} unmask={null}
            sweating={false} golden={q.rank === 0} calm={matchMedia('(prefers-reduced-motion: reduce)').matches} />
        </group>
      ))}
    </Canvas>
  );
}
