import { memo, useEffect, useMemo, useRef, type RefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { MeshBasicMaterial, MeshLambertMaterial, PCFShadowMap, Vector3, type Group, type Material, type PerspectiveCamera } from 'three';
import { GOALS, key, TOOLS, type Cell, type Edges, type GoalKind, type PlayerView } from '@mole/engine';
import type { SeatView } from '@mole/protocol';
import { boardSVG, cardBackSVG, cardSVG, goalBackSVG, tunnelSVG } from '../cardArt';
import {
  boardShape, boardTexture, cardMaterials, cardShape, feltShape, ghostMaterials, markShape, outlineTexture, padShape, tableShape, tokenRing, tokenShape,
} from './assets';
import { Avatar } from './Avatar';
import { BOARD_POINTS, CARD, cellSpot, FOV, framePose, LEAN_IN, nearestCell, pileSpots, seatAt, SIT_BACK, tablePoints, type Pose, type Region, type Spot } from './layout';

export type SceneProps = {
  game: PlayerView;
  seats: SeatView[];
  /** The part of the screen between the controls. */
  region: Region;
  close: boolean;
  /** Where the selected card can go. */
  targets: Cell[];
  ghost: { e: Edges; dead: boolean } | null;
  danger: boolean;
  dropped: string | null;
  flipped: ReadonlySet<number>;
  /** A tap on the board, matched to the closest of `tappable`. */
  tappable: Cell[];
  onCell: (cell: Cell) => void;
  /** Page elements to keep on top of their squares, keyed by cell. */
  markers: RefObject<Map<string, HTMLElement>>;
};

const lambert = (color: string) => new MeshLambertMaterial({ color });
const wood = lambert('#4d3320'), felt = lambert('#2b2219');
const boardMat = new MeshLambertMaterial({ map: boardTexture, emissive: '#ffffff', emissiveMap: boardTexture, emissiveIntensity: 0.5 });
const outline = (color: string) => new MeshBasicMaterial({ map: outlineTexture, color, transparent: true, depthWrite: false, toneMapped: false });
const marks = { gold: outline('#f5b83d'), red: outline('#ef5a44'), blue: outline('#4fa3d6') };
const tokens = { gold: new MeshLambertMaterial({ color: '#f5b83d', emissive: '#f5b83d', emissiveIntensity: 0.35 }), coal: lambert('#24201d') };
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Glides the camera to frame the board (your turn) or the whole table (watching). */
function Camera({ region, close, n }: Pick<SceneProps, 'region' | 'close'> & { n: number }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera, invalidate = useThree((s) => s.invalidate);
  const goal = useMemo(() => framePose(close ? BOARD_POINTS : tablePoints(n), close ? LEAN_IN : SIT_BACK, region), [region, close, n]);
  const at = useRef<Pose | null>(null);
  useEffect(() => invalidate(), [goal, invalidate]);
  useFrame((_, dt) => {
    const now = at.current, t = now && !calm() ? 1 - Math.exp(-9 * Math.min(dt, 0.05)) : 1;
    const mix = (k: keyof Pose) => {
      const v = now ? now[k] + (goal[k] - now[k]) * t : goal[k];
      return Math.abs(v - goal[k]) < 0.002 ? goal[k] : v;
    };
    const pose = (at.current = { pitch: mix('pitch'), distance: mix('distance'), rise: mix('rise') });
    const sin = Math.sin(pose.pitch), cos = Math.cos(pose.pitch);
    camera.position.set(0, pose.rise * cos + pose.distance * sin, -pose.rise * sin + pose.distance * cos);
    camera.rotation.set(-pose.pitch, 0, 0);
    camera.aspect = region.width / region.height;
    // Shift the picture so that its middle is the middle of the free space, not of the screen.
    const { width: w, height: h } = region;
    camera.setViewOffset(w, h, w / 2 - (region.left + region.right) / 2, h / 2 - (region.top + region.bottom) / 2, w, h);
    camera.updateMatrixWorld();
    if (pose.pitch !== goal.pitch || pose.distance !== goal.distance || pose.rise !== goal.rise) invalidate();
  }, -1);
  return null;
}

/** Keeps the page's buttons for each square on top of it, for keyboards and screen readers. */
function Markers({ cells, markers, region }: { cells: Cell[]; markers: SceneProps['markers']; region: Region }) {
  const v = useMemo(() => new Vector3(), []), invalidate = useThree((s) => s.invalidate);
  useEffect(() => invalidate(), [cells, invalidate]);
  useFrame(({ camera }) => {
    for (const cell of cells) {
      const el = markers.current.get(key(cell)), { x, z } = cellSpot(cell);
      if (!el) continue;
      v.set(x, 0, z).project(camera);
      el.style.transform = `translate(${((v.x + 1) / 2) * region.width}px,${((1 - v.y) / 2) * region.height}px) translate(-50%,-50%)`;
    }
  });
  return null;
}

/** Plays a short move once when the card arrives: `drop` from above, or `turn` over. */
function Entrance({ kind, children }: { kind: 'drop' | 'turn' | null; children: React.ReactNode }) {
  const group = useRef<Group>(null), left = useRef(0), invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (!kind || calm()) return;
    left.current = 1;
    invalidate();
  }, [kind, invalidate]);
  useFrame((_, dt) => {
    const g = group.current;
    if (!g || left.current <= 0) return;
    left.current = Math.max(0, left.current - Math.min(dt, 0.05) / (kind === 'turn' ? 0.45 : 0.26));
    const k = left.current ** 2;
    if (kind === 'turn') g.rotation.z = (k * Math.PI) / 2;
    else g.position.y = k * 1.4;
    invalidate();
  });
  return <group ref={group}>{children}</group>;
}

const Card = memo(function Card({ svg, spot, y = 0.02, scale = 1, turn = 0, enter = null }: {
  svg: string; spot: Spot; y?: number; scale?: number; turn?: number; enter?: 'drop' | 'turn' | null;
}) {
  return (
    <group position={[spot.x, y, spot.z]} rotation={[0, turn, 0]} scale={scale}>
      <Entrance kind={enter}><mesh geometry={cardShape} material={cardMaterials(svg)} castShadow receiveShadow /></Entrance>
    </group>
  );
});

/** Everywhere the selected card may go, gently pulsing. */
function Targets({ targets, ghost, danger, colour }: Pick<SceneProps, 'targets' | 'ghost' | 'danger'> & { colour: string }) {
  const mark = ghost ? marks.gold : danger ? marks.red : marks.blue;
  const ghosts = ghost && ghostMaterials(tunnelSVG(ghost.e, ghost.dead, colour));
  useFrame(({ clock, invalidate }) => {
    if (!targets.length) return;
    const wave = calm() ? 0.5 : 0.5 + 0.5 * Math.sin(clock.elapsedTime * 3.9);
    mark.opacity = 0.65 + wave * 0.35;
    ghosts?.forEach((m) => (m.opacity = 0.5 + wave * 0.28));
    if (!calm()) invalidate();
  });
  return targets.map((cell) => {
    const { x, z } = cellSpot(cell);
    return (
      <group key={key(cell)} position={[x, 0.02, z]}>
        {ghosts && <mesh geometry={cardShape} material={ghosts} />}
        <mesh geometry={markShape} material={mark} position={[0, CARD.h + 0.012, 0]} renderOrder={2} />
      </group>
    );
  });
}

function Claims({ game, seats }: Pick<SceneProps, 'game' | 'seats'>) {
  const rings = useMemo(() => seats.map((s) => new MeshLambertMaterial({ color: s.colour, emissive: s.colour, emissiveIntensity: 0.4 })), [seats]);
  return GOALS.flatMap((cell, goal) => {
    const list = game.claims[goal]!, { x, z } = cellSpot(cell), gap = Math.min(0.42, 1.1 / list.length);
    return list.map((c, i) => (
      <group key={`${goal}-${c.p}`} position={[x + (i - (list.length - 1) / 2) * gap, 0.09, z + 0.3]}>
        <mesh geometry={tokenRing} material={rings[c.p]} castShadow />
        <mesh geometry={tokenShape} material={tokens[c.v]} position={[0, 0.02, 0]} />
      </group>
    ));
  });
}

function Pile({ count, spot, back }: { count: number; spot: Spot; back: Material[] }) {
  if (!count) return null;
  const h = 0.06 + count * 0.014;
  return <mesh geometry={cardShape} material={back} position={[spot.x, 0, spot.z]} scale={[0.95, h / CARD.h, 0.95]} castShadow />;
}

function Contents(p: SceneProps) {
  const { game, seats } = p, me = game.me;
  const colours = useMemo(() => seats.map((s) => s.colour), [seats]);
  const places = useMemo(() => seats.map((_, i) => seatAt(i, me, game.n)), [seats, me, game.n]);
  const piles = useMemo(() => pileSpots(game.n), [game.n]);
  const back = cardMaterials(cardBackSVG());
  const pads = useMemo(() => colours.map((c) => new MeshLambertMaterial({ color: c, transparent: true, emissive: c })), [colours]);
  const playing = game.phase === 'turn';

  return <>
    <ambientLight intensity={1} color="#ffe9cf" />
    <directionalLight position={[-5, 14, 3]} intensity={1.8} color="#fff0dc" castShadow shadow-mapSize={[1024, 1024]}
      shadow-camera-left={-9} shadow-camera-right={9} shadow-camera-top={10} shadow-camera-bottom={-10} shadow-bias={-0.0006} shadow-normalBias={0.03} />
    <Camera region={p.region} close={p.close} n={game.n} />
    <Markers cells={p.tappable} markers={p.markers} region={p.region} />

    <mesh geometry={tableShape} material={wood} position={[0, -0.55, 0]} receiveShadow />
    <mesh geometry={feltShape} material={felt} position={[0, -0.04, 0]} receiveShadow />
    <mesh geometry={boardShape} material={boardMat} receiveShadow
      onClick={(e) => {
        if (e.delta > 12) return;
        const cell = nearestCell(e.point, p.tappable);
        if (cell) p.onCell(cell);
      }} />

    {Object.entries(game.board).map(([k, x]) => {
      const [c, r] = k.split(',').map(Number) as [number, number];
      const goal = GOALS.findIndex((g) => key(g) === k), note: GoalKind | undefined = goal >= 0 ? game.known[goal] : undefined;
      return <Card key={k} svg={x.kind === 'goal' && !x.revealed ? goalBackSVG(note) : boardSVG(x, colours)} spot={cellSpot({ c, r })}
        enter={p.dropped === k ? 'drop' : p.flipped.has(goal) ? 'turn' : null} />;
    })}
    <Targets targets={p.targets} ghost={p.ghost} danger={p.danger} colour={colours[me]!} />
    <Claims game={game} seats={seats} />

    <Pile count={game.deckCount} spot={piles.deck} back={back} />
    <Pile count={game.discards} spot={piles.discard} back={back} />

    {places.map((seat, i) => {
      const active = playing && game.cur === i, pad = pads[i]!, broken = TOOLS.filter((t) => game.broken[i]![t]);
      pad.opacity = active ? 0.85 : 0.22;
      pad.emissiveIntensity = active ? 0.45 : 0.1;
      const across = { x: Math.cos(seat.facing), z: -Math.sin(seat.facing) };
      return (
        <group key={i}>
          <mesh geometry={padShape} material={pad} position={[seat.tools.x, -0.02, seat.tools.z]} rotation={[0, seat.facing + Math.PI, 0]} receiveShadow />
          {broken.map((t, j) => {
            const off = (j - (broken.length - 1) / 2) * 0.66;
            // Broken tools face you, not their owner, so you can read them.
            return <Card key={t} svg={cardSVG({ t: 'break', tools: [t] }, '')} spot={{ x: seat.tools.x + across.x * off, z: seat.tools.z + across.z * off }} y={0.01 + j * 0.004} scale={0.6} />;
          })}
          {i !== me && <Avatar seat={seat} name={seats[i]!.name} colour={colours[i]!} cards={game.handCounts[i]!} active={active} away={seats[i]!.away} back={back} />}
        </group>
      );
    })}
  </>;
}

export default function TableScene(props: SceneProps) {
  // Seats arrive as a new list with every message; keep the old one while nothing in it has changed.
  const seatsKey = JSON.stringify(props.seats);
  const seats = useMemo(() => props.seats, [seatsKey]);
  // Fade the scene out behind the controls, so that nobody's head shows through the header.
  const { top, bottom } = props.region, fade = `linear-gradient(transparent ${top - 48}px,#000 ${top}px,#000 ${bottom}px,transparent ${bottom + 48}px)`;
  return (
    <div className="scene" aria-hidden="true" style={{ maskImage: fade }}>
      {/* Draws only when something changes, which keeps phones cool. */}
      <Canvas frameloop="demand" flat dpr={[1, 2]} shadows={{ type: PCFShadowMap }} camera={{ fov: FOV, near: 1, far: 160 }} gl={{ antialias: true, alpha: true }}>
        <Contents {...props} seats={seats} />
      </Canvas>
    </div>
  );
}
