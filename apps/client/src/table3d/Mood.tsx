import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { MeshLambertMaterial, SphereGeometry, type AmbientLight, type DirectionalLight, type Group, type Mesh, type PointLight } from 'three';

/* What makes the end of a round tense: the lanterns burn low, dust falls, and people sweat. */

/** The lights, which sink to one low lantern over the board as `dark` goes from 0 to 1. */
export function Lights({ dark }: { dark: number }) {
  const ambient = useRef<AmbientLight>(null), sun = useRef<DirectionalLight>(null), lantern = useRef<PointLight>(null), now = useRef(0), invalidate = useThree((s) => s.invalidate);
  useEffect(() => invalidate(), [dark, invalidate]);
  useFrame(({ clock }, dt) => {
    const gap = dark - now.current;
    now.current = Math.abs(gap) < 0.01 ? dark : now.current + gap * (1 - Math.exp(-2.5 * Math.min(dt, 0.05)));
    if (now.current !== dark) invalidate();
    const d = now.current, t = clock.elapsedTime;
    if (ambient.current) ambient.current.intensity = 1 - 0.6 * d;
    if (sun.current) sun.current.intensity = 1.8 - 1.15 * d;
    // It flickers only while something else is being drawn, so it costs nothing.
    if (lantern.current) lantern.current.intensity = d * 42 * (1 + 0.07 * Math.sin(t * 13) + 0.05 * Math.sin(t * 29));
  });
  return <>
    <ambientLight ref={ambient} intensity={1} color="#ffe9cf" />
    <directionalLight ref={sun} position={[-5, 14, 3]} intensity={1.8} color="#fff0dc" castShadow shadow-mapSize={[1024, 1024]}
      shadow-camera-left={-9} shadow-camera-right={9} shadow-camera-top={10} shadow-camera-bottom={-10} shadow-bias={-0.0006} shadow-normalBias={0.03} />
    <pointLight ref={lantern} position={[0, 5, -0.5]} intensity={0} distance={18} decay={1.7} color="#ffb46a" />
  </>;
}

const ball = new SphereGeometry(1, 8, 6);
const dust = new MeshLambertMaterial({ color: '#c9a988', transparent: true, opacity: 0.75 });
const SPECKS = Array.from({ length: 26 }, (_, i) => ({ x: Math.sin(i * 12.9) * 4.6, z: Math.cos(i * 7.3) * 5.6, late: (i % 7) * 0.11, size: 0.035 + (i % 4) * 0.018 }));
const FALL = 1900;
/** A trickle of dust from the roof, each time `shake` changes. */
export function Dust({ shake, dark }: { shake: number; dark: number }) {
  const bits = useRef<(Mesh | null)[]>([]), start = useRef(-1e9), invalidate = useThree((s) => s.invalidate), many = Math.round(SPECKS.length * dark);
  useEffect(() => { if (many) { start.current = performance.now(); invalidate(); } }, [shake, many > 0, invalidate]); // eslint-disable-line
  useFrame(() => {
    const t = (performance.now() - start.current) / FALL;
    if (t > 1.05) return;
    SPECKS.forEach((s, i) => {
      const bit = bits.current[i], k = (t - s.late) / (1 - s.late);
      if (!bit) return;
      bit.visible = i < many && k > 0 && k < 1;
      bit.position.set(s.x + Math.sin(k * 5 + i) * 0.12, 7 * (1 - k * k), s.z);
    });
    invalidate();
  });
  return SPECKS.map((s, i) => <mesh key={i} ref={(m) => { bits.current[i] = m; }} geometry={ball} material={dust} scale={s.size} visible={false} />);
}

const water = new MeshLambertMaterial({ color: '#8fd6ff', emissive: '#4aa8e0', emissiveIntensity: 0.6 });
const DROPS = [{ side: -1, late: 0, up: 1 }, { side: 1, late: 0.42, up: 0.8 }, { side: -1, late: 0.7, up: 0.55 }, { side: 1, late: 0.15, up: 0.5 }];
const CYCLE = 1500;
/** Beads of sweat flying off a worried head. */
export function Sweat({ still }: { still: boolean }) {
  const group = useRef<Group>(null), own = useMemo(() => Math.random() * CYCLE, []), invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    invalidate();
    if (still) return;
    // About 24 pictures a second is plenty for this, and half the work for a phone.
    const timer = window.setInterval(() => invalidate(), 42);
    return () => window.clearInterval(timer);
  }, [still, invalidate]);
  useFrame(() => {
    group.current?.children.forEach((drop, i) => {
      const d = DROPS[i]!, k = still ? 0.25 : ((performance.now() + own) / CYCLE + d.late) % 1, f = Math.min(1, k / 0.75);
      drop.visible = k < 0.75;
      drop.position.set(d.side * (0.6 + f * 0.55), 0.25 + d.up * (1.5 * f - 1.9 * f * f), 0.25);
      drop.rotation.z = d.side * (0.9 - f * 1.6);
      const s = Math.sin(Math.min(1, f * 1.3 + 0.15) * Math.PI) * 0.5 + 0.5;
      drop.scale.set(0.11 * s, 0.175 * s, 0.11 * s);
    });
  });
  return <group ref={group}>{DROPS.map((_, i) => <mesh key={i} geometry={ball} material={water} />)}</group>;
}
