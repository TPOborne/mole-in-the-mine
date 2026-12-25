import { memo, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { DodecahedronGeometry, MeshBasicMaterial, MeshLambertMaterial, PCFShadowMap, Vector3, type Group, type Material, type Mesh, type PerspectiveCamera } from 'three';
import { GOALS, key, TOOLS, type Cell, type Edges, type GoalKind, type PlayerView } from '@mole/engine';
import type { SeatView } from '@mole/protocol';
import { boardSVG, cardBackSVG, cardSVG, goalBackSVG, mix, tunnelSVG } from '../cardArt';
import {
  boardShape, boardTexture, cardMaterials, cardShape, feltShape, ghostMaterials, markShape, outlineTexture, padShape, tableShape, tokenRing, tokenShape,
} from './assets';
import { FINALE, TURNED, type Step } from '../playback';
import type { Point, Said } from '../useRoom';
import { Avatar, type Gaze, MovingArm, noArm, poseArm } from './Avatar';
import { skins } from './Looks';
import { Gold } from './Gold';
import { Dust, Lights } from './Mood';
import type { Tension } from '../tension';
import type { Waiting } from './gaze';
import { moodOf, reactTo, type Ending, type Mood } from './moods';
import { aimAt, choreograph, newPose, PAD_SCALE, pileCount, pileHeight, sample, samplePoint, tipped, toolSpot, type Aim, type Motion } from './moves';
import { BOARD_POINTS, CARD, cellSpot, FOV, framePose, GOAL_POINTS, goldSpots, LEAN_IN, nearestCell, pileSpots, playerPoints, seatAt, SIT_BACK, tablePoints, type Pose, type Region, type Spot } from './layout';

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
  /** The move being acted out, if any. */
  step: Step | null;
  points: Point[];
  said: Said[];
  /** Who the Moles were, once the round is over. Only used when the time comes to unmask them. */
  ending: Ending | null;
  tension: Tension;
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
/** Leaves out the extras for people who ask for less motion. The arms always move: they show who did what. */
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Glides the camera to frame the board (your turn), the whole table (watching), or whatever the drama is about. */
function Camera({ region, close, n, shot }: Pick<SceneProps, 'region' | 'close'> & { n: number; shot: typeof GOAL_POINTS | 'table' | null }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera, invalidate = useThree((s) => s.invalidate);
  const goal = useMemo(() => {
    if (shot && shot !== 'table') {
      const xs = shot.map(([x]) => x);
      return framePose(shot, SIT_BACK, region, (Math.min(...xs) + Math.max(...xs)) / 2);
    }
    const board = close && !shot;
    return framePose(board ? BOARD_POINTS : tablePoints(n), board ? LEAN_IN : SIT_BACK, region);
  }, [region, close, n, shot]);
  const at = useRef<Pose | null>(null);
  useEffect(() => invalidate(), [goal, invalidate]);
  useFrame((_, dt) => {
    const now = at.current, t = now && !calm() ? 1 - Math.exp(-(shot ? 4.5 : 9) * Math.min(dt, 0.05)) : 1;
    const mix = (k: keyof Pose) => {
      const v = now ? now[k] + (goal[k] - now[k]) * t : goal[k];
      return Math.abs(v - goal[k]) < 0.002 ? goal[k] : v;
    };
    const pose = (at.current = { pitch: mix('pitch'), distance: mix('distance'), rise: mix('rise'), side: mix('side') });
    const sin = Math.sin(pose.pitch), cos = Math.cos(pose.pitch);
    camera.position.set(pose.side, pose.rise * cos + pose.distance * sin, -pose.rise * sin + pose.distance * cos);
    camera.rotation.set(-pose.pitch, 0, 0);
    camera.aspect = region.width / region.height;
    // Shift the picture so that its middle is the middle of the free space, not of the screen.
    const { width: w, height: h } = region;
    camera.setViewOffset(w, h, w / 2 - (region.left + region.right) / 2, h / 2 - (region.top + region.bottom) / 2, w, h);
    camera.updateMatrixWorld();
    if (pose.pitch !== goal.pitch || pose.distance !== goal.distance || pose.rise !== goal.rise || pose.side !== goal.side) invalidate();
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

/** Turns a goal card over when it is reached: `slow` lifts it edge-on bit by bit, and `on` brings it down again face up. */
function Flip({ on, slow, children }: { on: boolean; slow: Step | null; children: React.ReactNode }) {
  const group = useRef<Group>(null), left = useRef(0), invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (!on) return;
    left.current = 1;
    invalidate();
  }, [on, invalidate]);
  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;
    if (slow && !on) {
      // It lifts a corner, hangs there trembling, and only then goes over.
      const t = Math.min(1, (performance.now() - slow.start) / (slow.ms * TURNED)), smooth = (k: number) => { const c = Math.min(1, Math.max(0, k)); return c * c * (3 - 2 * c); };
      const lift = 0.3 * smooth((t - 0.15) / 0.3) + 0.7 * smooth((t - 0.72) / 0.28), shiver = calm() ? 0 : 0.025 * Math.sin(t * 90) * smooth((t - 0.4) / 0.1) * smooth((0.8 - t) / 0.1);
      g.rotation.z = -(lift + shiver) * (Math.PI / 2);
      g.position.y = Math.abs(Math.sin(g.rotation.z)) * 0.7;
      invalidate();
      return;
    }
    if (left.current <= 0) return;
    left.current = Math.max(0, left.current - Math.min(dt, 0.05) / 0.45);
    const k = left.current ** 2;
    g.rotation.z = (k * Math.PI) / 2;
    g.position.y = Math.sin(g.rotation.z) * 0.7;
    invalidate();
  });
  return <group ref={group}>{children}</group>;
}

const Card = memo(function Card({ svg, spot, y = 0.02, scale = 1 }: { svg: string; spot: Spot; y?: number; scale?: number }) {
  return (
    <group position={[spot.x, y, spot.z]} scale={scale}>
      <mesh geometry={cardShape} material={cardMaterials(svg)} castShadow receiveShadow />
    </group>
  );
});

/** Tips a goal and its claims up towards whoever is peeking. Its underside looks just like its top. */
function Tip({ goal, motion, children }: { goal: number; motion: Motion | null; children: React.ReactNode }) {
  const group = useRef<Group>(null), { x, z } = cellSpot(GOALS[goal]!), mine = motion?.goal === goal ? motion : null;
  const axis = useMemo(() => mine && new Vector3().crossVectors(mine.toSeat, new Vector3(0, 1, 0)), [mine]);
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const k = mine ? tipped(mine, performance.now()) : 0;
    if (axis) g.quaternion.setFromAxisAngle(axis, k * 0.6);
    else g.quaternion.identity();
    g.position.y = k * 0.35;
  });
  return <group position={[x, 0, z]}><group ref={group}>{children}</group></group>;
}

/** The card on the move, with its real face on one side and a card back on the other. */
function Flying({ motion, focus, shown }: { motion: Motion; focus: RefObject<Vector3 | null>; shown: boolean }) {
  const group = useRef<Group>(null), pose = useMemo(newPose, []);
  useEffect(() => () => { focus.current = null; }, [focus]);
  useFrame(({ invalidate }) => {
    sample(motion, performance.now(), pose);
    focus.current = pose.pos;
    group.current?.position.copy(pose.pos);
    group.current?.quaternion.copy(pose.turn);
    group.current?.scale.setScalar(pose.scale);
    invalidate();
  });
  return (
    <group ref={group} position={motion.keys[0]!.pos} visible={shown}>
      <mesh geometry={cardShape} material={cardMaterials(motion.face)} position={[0, CARD.h / 2, 0]} scale={[1, 0.5, 1]} castShadow />
      <mesh geometry={cardShape} material={cardMaterials(motion.under)} scale={[1, 0.5, 1]} castShadow />
    </group>
  );
}

/** Your own arm, reaching in from the bottom of the screen. */
const MY_SHOULDER = new Vector3(1.5, 1.4, 12), MY_HAND = new Vector3(0.7, 1.2, 9.6);
function MyArm({ motion, aim, colour, skin }: { motion: Motion | null; aim: Aim | null; colour: string; skin: Material }) {
  const group = useRef<Group>(null), arm = useMemo(noArm, []), pose = useMemo(newPose, []);
  const sleeve = useMemo(() => lambert(mix(colour, '#1c1713', 0.8)), [colour]);
  useFrame(({ invalidate }) => {
    if (!group.current) return;
    group.current.visible = !!motion || !!aim;
    if (!motion && aim) {
      poseArm(arm, MY_SHOULDER, samplePoint(aim, MY_HAND, performance.now(), pose).hand, 1, aim.at);
      invalidate();
    }
    if (motion) poseArm(arm, MY_SHOULDER, sample(motion, performance.now(), pose).hand, 1);
  });
  return <group ref={group} visible={false}><MovingArm parts={arm} sleeve={sleeve} skin={skin} size={1.35} /></group>;
}

/** Rubble thrown up as a rockfall lands. */
const chunk = new DodecahedronGeometry(0.13), rubble = lambert('#8a6646');
const CHUNKS = Array.from({ length: 12 }, (_, i) => ({ way: (i / 12) * Math.PI * 2 + (i % 3) * 0.3, speed: 1.5 + (i % 4) * 0.45, up: 2.4 + (i % 5) * 0.45, size: 1 + (i % 3) * 0.5 }));
function Crash({ motion, at }: { motion: Motion; at: Spot }) {
  const bits = useRef<(Mesh | null)[]>([]);
  useFrame(() => {
    const t = (performance.now() - motion.step.start) / motion.step.ms - 0.62;
    CHUNKS.forEach((c, i) => {
      const bit = bits.current[i];
      if (!bit) return;
      bit.visible = t > 0;
      const s = t * 1.9, y = 0.1 + c.up * s - 8 * s * s;
      bit.position.set(at.x + Math.cos(c.way) * c.speed * s, Math.max(0.05, y), at.z + Math.sin(c.way) * c.speed * s);
      bit.rotation.set(s * 9, i, s * 6);
      bit.scale.setScalar(c.size * Math.max(0, 1 - t / 0.38));
    });
  });
  return CHUNKS.map((_, i) => <mesh key={i} ref={(m) => { bits.current[i] = m; }} geometry={chunk} material={rubble} visible={false} castShadow />);
}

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

function Claims({ game, seats, goal }: Pick<SceneProps, 'game' | 'seats'> & { goal: number }) {
  const rings = useMemo(() => seats.map((s) => new MeshLambertMaterial({ color: s.colour, emissive: s.colour, emissiveIntensity: 0.4 })), [seats]);
  const list = game.claims[goal]!, gap = Math.min(0.42, 1.1 / list.length);
  return list.map((c, i) => (
    <group key={c.p} position={[(i - (list.length - 1) / 2) * gap, 0.09, 0.3]}>
      <mesh geometry={tokenRing} material={rings[c.p]} castShadow />
      <mesh geometry={tokenShape} material={tokens[c.v]} position={[0, 0.02, 0]} />
    </group>
  ));
}

function Pile({ count, spot, back }: { count: number; spot: Spot; back: Material[] }) {
  if (!count) return null;
  const h = pileHeight(count);
  return <mesh geometry={cardShape} material={back} position={[spot.x, 0, spot.z]} scale={[0.95, h / CARD.h, 0.95]} castShadow />;
}

const HERE: Spot = { x: 0, z: 0 };

function Contents(p: SceneProps) {
  const { game, seats } = p, me = game.me;
  const colours = useMemo(() => seats.map((s) => s.colour), [seats]);
  const places = useMemo(() => Array.from({ length: game.n }, (_, i) => seatAt(i, me, game.n)), [me, game.n]);
  const piles = useMemo(() => pileSpots(game.n), [game.n]);
  const back = cardMaterials(cardBackSVG());
  const pads = useMemo(() => colours.map((c) => new MeshLambertMaterial({ color: c, transparent: true, emissive: c })), [colours]);
  const aims = useMemo(() => new Map(p.points.map((q) => [q.from, aimAt(q.at, me, game.n, q.start)])), [p.points, me, game.n]);
  const playing = game.phase === 'turn';
  const focus = useRef<Vector3 | null>(null);
  // The wait starts again with each turn, and when a Map leaves something to decide.
  const waiting = useMemo((): Waiting | null => {
    if (!playing) return null;
    const s = places[game.cur]!;
    return { player: game.cur, at: new Vector3(s.x, 1.95, s.z), you: game.cur === me, since: performance.now() };
  }, [playing, game.cur, game.acted, places, me]);
  // Planned once, from the table as it stands when the move begins.
  const motion = useMemo(
    () => p.step && choreograph(p.step, { n: game.n, me, colours, broken: game.broken, deckCount: game.deckCount, discards: game.discards }),
    [p.step], // eslint-disable-line -- later changes to the table are part of the move
  );

  const drama = useMemo(() => {
    const step = p.step, e = step?.event;
    if (!step || !e) return null;
    if (e.type === 'reveal') return { reveal: step, finale: null, spot: cellSpot(GOALS[e.goal]!) };
    return e.type === 'roundEnd' && p.ending ? { reveal: null, finale: step, ...p.ending } : null;
  }, [p.step, p.ending]);
  // Reactions carry on into the next step, as the player draws and the turn passes.
  const latest = useRef<Map<number, Mood> | null>(null);
  useMemo(() => { latest.current = (p.step && reactTo(p.step, game.n)) ?? latest.current; }, [p.step, game.n]);
  const [zoomed, setZoomed] = useState(false);
  useEffect(() => {
    if (!drama?.finale) return;
    const { start, ms } = drama.finale, at = (share: number, on: boolean) => window.setTimeout(() => setZoomed(on), start + ms * share - performance.now());
    const timers = [at(FINALE.zoom, true), at(FINALE.cheer, false)];
    return () => { timers.forEach((t) => window.clearTimeout(t)); setZoomed(false); };
  }, [drama]);
  // You cannot see yourself, so if you were the only Mole there is just everybody staring at you.
  const shot = useMemo(() => {
    if (drama?.reveal) return GOAL_POINTS;
    const others = drama?.finale && zoomed ? drama.moles.filter((m) => m !== me).flatMap((m) => playerPoints(places[m]!)) : [];
    return others.length ? others : drama ? 'table' : null;
  }, [drama, zoomed, places, me]);
  /** How slow each player is to lean in, as a share of the suspense. */
  const slack = useMemo(() => places.map(() => Math.random() * 0.2), [places]);
  const cast = useMemo(() => places.map((seat, i): { mood: Mood | null; gaze: Gaze | null; unmask: { start: number; pop: number } | null } => {
    if (drama?.reveal) return {
      mood: drama.reveal.suspense ? { kind: 'hunch', start: drama.reveal.start + drama.reveal.ms * slack[i]!, ms: drama.reveal.ms * (1 - slack[i]!) } : null,
      gaze: { at: new Vector3(drama.spot.x, 0.3, drama.spot.z), until: Infinity }, unmask: null,
    };
    if (drama?.finale) {
      const { start, ms } = drama.finale, mole = drama.moles.includes(i), cheer = start + ms * FINALE.cheer;
      const near = (m: number) => Math.hypot(places[m]!.x - seat.x, places[m]!.z - seat.z);
      const culprit = drama.moles.reduce((a, b) => (near(b) < near(a) ? b : a));
      return {
        mood: { kind: mole === (drama.winner === 'mole') ? 'cheer' : 'slump', start: cheer + Math.random() * 350, ms: ms + 2000 },
        gaze: mole ? null : { at: new Vector3(places[culprit]!.x, culprit === me ? 6 : 1.95, places[culprit]!.z), until: cheer },
        unmask: mole ? { start: start + ms * 0.08, pop: start + ms * FINALE.pop } : null,
      };
    }
    const aim = [...aims.values()].at(-1);
    return { mood: null, gaze: aim ? { at: aim.at, until: Infinity } : null, unmask: null };
  }), [drama, places, aims, me, slack]);

  const words = useMemo(() => new Map(p.said.map((s) => [s.from, { said: s, mood: moodOf(s) }])), [p.said]);
  const goldGoal = GOALS.findIndex((g) => { const x = game.board[key(g)]; return x?.kind === 'goal' && x.goal === 'gold'; });
  const spots = useMemo(() => goldSpots(me, game.n), [me, game.n]), wealth = game.scores.join(), gains = drama?.finale ? drama.gains.join() : '';
  const heaps = useMemo(() => spots.map((at, i) => ({ at, have: game.scores[i]!, add: drama?.finale ? drama.gains[i]! : 0 })), [spots, wealth, gains]); // eslint-disable-line -- by value
  // A card is either in somebody's fan or on the move, never both. Your own leaves your hand as you tap it.
  const before = useMemo(() => (motion ? game.handCounts[motion.player]! : 0), [motion]); // eslint-disable-line -- as the move began
  const count = motion ? game.handCounts[motion.player]! : 0, drawing = motion?.step.event.type === 'draw';
  const inFlight = drawing ? count === before : motion?.player === me || count < before;

  return <>
    <Lights dark={drama?.finale ? 0 : p.tension.dark} />
    {!calm() && <Dust shake={game.cur} dark={drama ? 0 : p.tension.dark} />}
    <Gold heaps={heaps} from={drama?.finale ? cellSpot(GOALS[goldGoal < 0 ? 1 : goldGoal]!) : null} start={drama?.finale ? drama.finale.start + drama.finale.ms * FINALE.cheer : 0} />
    <Camera region={p.region} close={p.close} n={game.n} shot={shot} />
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
      if (goal < 0) return <Card key={k} svg={boardSVG(x, colours)} spot={cellSpot({ c, r })} />;
      const shown = x.kind === 'goal' && x.revealed;
      return (
        <Tip key={k} goal={goal} motion={motion}>
          <Flip on={shown} slow={p.step?.suspense && p.step.event.type === 'reveal' && p.step.event.goal === goal ? p.step : null}>
            <Card svg={shown ? boardSVG(x, colours) : goalBackSVG(note)} spot={HERE} />
            <Claims game={game} seats={seats} goal={goal} />
          </Flip>
        </Tip>
      );
    })}
    <Targets targets={p.targets} ghost={p.ghost} danger={p.danger} colour={colours[me]!} />
    {motion && <Flying motion={motion} focus={focus} shown={inFlight} />}
    {motion?.crash && <Crash motion={motion} at={motion.crash} />}
    <MyArm motion={motion?.player === me ? motion : null} aim={aims.get(me) ?? null} colour={colours[me]!} skin={skins[seats[me]!.look.skin]!} />

    <Pile count={game.deckCount} spot={piles.deck} back={back} />
    <Pile count={pileCount(game.discards, game.broken)} spot={piles.discard} back={back} />

    {places.map((seat, i) => {
      const active = playing && game.cur === i, pad = pads[i]!, broken = TOOLS.filter((t) => game.broken[i]![t]);
      pad.opacity = active ? 0.85 : 0.22;
      pad.emissiveIntensity = active ? 0.45 : 0.1;
      return (
        <group key={i}>
          <mesh geometry={padShape} material={pad} position={[seat.tools.x, -0.02, seat.tools.z]} rotation={[0, seat.facing + Math.PI, 0]} receiveShadow />
          {/* Broken tools face you, not their owner, so you can read them. */}
          {broken.map((t, j) => <Card key={t} svg={cardSVG({ t: 'break', tools: [t] }, '')} spot={toolSpot(seat, game.broken[i]!, t)} y={0.01 + j * 0.004} scale={PAD_SCALE} />)}
          {i !== me && <Avatar seat={seat} name={seats[i]!.name} colour={colours[i]!} look={seats[i]!.look} cards={game.handCounts[i]!} active={active} away={seats[i]!.away} back={back} motion={motion?.player === i ? motion : null} aim={aims.get(i) ?? null}
            order={i} n={game.n} waiting={waiting} focus={focus} gaze={cast[i]!.gaze} said={words.get(i)?.said ?? null} mood={cast[i]!.mood ?? words.get(i)?.mood ?? latest.current?.get(i) ?? null} unmask={cast[i]!.unmask} sweating={p.tension.sweat && !drama?.finale} calm={calm()} />}
        </group>
      );
    })}
  </>;
}

/**
 * Watches how fast this device draws while cards are moving, and lowers the resolution if it
 * struggles. Also redraws after the browser has thrown the picture away, as iPhones do in the background.
 */
function Quality({ busy, onSlow }: { busy: boolean; onSlow: () => void }) {
  const { gl, invalidate } = useThree(), slow = useRef({ last: 0, total: 0, frames: 0 });
  useEffect(() => {
    slow.current.last = 0;
  }, [busy]);
  useFrame(() => {
    const s = slow.current, now = performance.now();
    if (busy && s.last) {
      s.total += Math.min(200, now - s.last);
      if (++s.frames === 45) {
        if (s.total / s.frames > 30) onSlow();
        s.total = s.frames = 0;
      }
    }
    s.last = busy ? now : 0;
  });
  useEffect(() => {
    const redraw = () => invalidate(), el = gl.domElement;
    el.addEventListener('webglcontextrestored', redraw);
    document.addEventListener('visibilitychange', redraw);
    return () => {
      el.removeEventListener('webglcontextrestored', redraw);
      document.removeEventListener('visibilitychange', redraw);
    };
  }, [gl, invalidate]);
  return null;
}

export default function TableScene(props: SceneProps) {
  // Seats arrive as a new list with every message; keep the old one while nothing in it has changed.
  const [sharpness, setSharpness] = useState(2);
  const seatsKey = JSON.stringify(props.seats);
  const seats = useMemo(() => props.seats, [seatsKey]);
  // Fade the scene out behind the controls, so that nobody's head shows through the header.
  const { top, bottom } = props.region, fade = `linear-gradient(transparent ${top - 48}px,#000 ${top}px,#000 ${bottom}px,transparent ${bottom + 10}px)`;
  return (
    <div className="scene" aria-hidden="true" style={{ width: props.region.width, height: props.region.height, maskImage: fade, WebkitMaskImage: fade }}>
      {/* Draws only when something changes, which keeps phones cool. */}
      <Canvas frameloop="demand" flat dpr={[1, sharpness]} shadows={{ type: PCFShadowMap }} camera={{ fov: FOV, near: 1, far: 160 }} gl={{ antialias: true, alpha: true }}>
        <Quality busy={!!props.step || props.points.length > 0} onSlow={() => setSharpness((d) => Math.max(1, d - 0.5))} />
        <Contents {...props} seats={seats} />
      </Canvas>
      <div className="gloom" style={{ opacity: props.step?.event.type === 'roundEnd' ? 0 : props.tension.dark * 0.8 }} />
    </div>
  );
}
