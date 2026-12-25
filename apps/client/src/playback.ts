import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GOALS, key, type GameEvent, type PlayerView } from '@mole/engine';
import { durationsOf, suspenseOf } from '@mole/protocol';
import type { RoomState } from './useRoom';

/* The server sends the finished result of a move together with what happened. Playback holds the
   table back, so that it only changes as each card is picked up and put down. */

/** One event being acted out. */
export type Step = { event: GameEvent; start: number; ms: number; /** A goal turning over slowly. */ suspense: boolean };
/** When a slowly turning goal is edge-on, and changes to its face. */
export const TURNED = 0.8;
/** The unmasking, as shares of its time: the camera moves in on the Mole, the helmet pops off, and then everyone celebrates or sulks. */
export const FINALE = { zoom: 0.17, pop: 0.27, cheer: 0.55 } as const;

/** When a card leaves where it was, and when it arrives, as a share of the step. */
export const GRAB: Partial<Record<GameEvent['type'], number>> = { dig: 0.2, use: 0.2, map: 0.18, rock: 0.18, discard: 0.2, draw: 0.38 };
export const LAND: Partial<Record<GameEvent['type'], number>> = { dig: 0.8, use: 0.74, map: 0.5, rock: 0.62, discard: 0.84, draw: 0.95, reveal: 0.05 };

const withHand = (v: PlayerView, p: number, by: number): PlayerView =>
  ({ ...v, handCounts: v.handCounts.map((n, i) => (i === p ? n + by : n)) });

/** The table once the card has been picked up. */
export function grab(v: PlayerView, e: GameEvent, final: PlayerView): PlayerView {
  switch (e.type) {
    case 'dig': case 'use': case 'map': case 'rock': case 'discard': return withHand(v, e.p, -1);
    case 'draw': return { ...v, deckCount: v.deckCount - 1 };
    default: return v;
  }
}

/** The table once the event has taken effect. */
export function land(v: PlayerView, e: GameEvent, final: PlayerView): PlayerView {
  switch (e.type) {
    case 'dig': return { ...v, board: { ...v.board, [key(e.cell)]: { kind: 'path', e: e.e, dead: e.dead, p: e.p } } };
    case 'use': return {
      ...v, discards: v.discards + 1,
      broken: v.broken.map((b, i) => (i === e.target ? { ...b, ...Object.fromEntries(e.tools.map((t) => [t, e.card === 'break'])) } : b)),
    };
    case 'map': return { ...v, discards: v.discards + 1, known: final.known };
    case 'rock': {
      const { [key(e.cell)]: _, ...board } = v.board;
      return { ...v, board, discards: v.discards + 1 };
    }
    case 'discard': return { ...v, discards: v.discards + 1 };
    case 'draw': return withHand(v, e.p, 1);
    case 'reveal': {
      const k = key(GOALS[e.goal]!);
      return { ...v, board: { ...v.board, [k]: final.board[k]! } };
    }
    case 'claim': return { ...v, claims: final.claims };
    case 'turn': return { ...v, cur: e.p };
    default: return v;
  }
}

/* Moves are acted out even on phones set to reduce motion, as the arms are how you
   see who did what. Only the extras, such as the gliding camera, are left out there. */
const still = () => document.hidden;

type Running = { timers: number[]; from: PlayerView; final: PlayerView };

export function usePlayback(state: RoomState, game: PlayerView, onLand: (e: GameEvent) => void) {
  const [table, setTable] = useState(game);
  const [step, setStep] = useState<Step | null>(null);
  /** Events from the latest message that have already taken effect. */
  const [landed, setLanded] = useState<GameEvent[]>([]);
  const running = useRef<Running | null>(null);
  const settled = useRef(game);
  const tell = useRef(onLand);
  tell.current = onLand;

  useLayoutEffect(() => {
    const { events, room } = state, busy = running.current;
    // Someone connecting or dropping mid-move changes nothing on the table.
    if (busy && !events.length) {
      busy.final = game;
      return;
    }
    busy?.timers.forEach((t) => window.clearTimeout(t));
    const times = durationsOf(events), slow = suspenseOf(events), total = times.reduce((sum, ms) => sum + ms, 0), from = busy ? busy.final : settled.current;
    if (!total || !room.lockMs || still()) {
      running.current = null;
      settled.current = game;
      setStep(null);
      setTable(game);
      setLanded(events);
      events.forEach((e) => tell.current(e));
      return;
    }

    const run: Running = (running.current = { timers: [], from, final: game });
    const pace = room.lockMs / total, now = performance.now();
    let view = from, at = 0;
    const later = (ms: number, f: () => void) => run.timers.push(window.setTimeout(f, ms));
    const show = (next: PlayerView) => setTable((view = next));
    setTable(view);
    setLanded([]);
    for (const [i, event] of events.entries()) {
      const ms = times[i]! * pace, suspense = event === slow;
      if (ms) {
        const start = now + at;
        const begin = () => setStep({ event, start, ms, suspense });
        if (at) later(at, begin);
        else begin();
        later(at + ms * (GRAB[event.type] ?? 0), () => show(grab(view, event, run.final)));
      }
      later(at + ms * (suspense ? TURNED : LAND[event.type] ?? 0), () => {
        show(land(view, event, run.final));
        setLanded((l) => [...l, event]);
        tell.current(event);
      });
      at += ms;
    }
    later(at, () => {
      running.current = null;
      settled.current = run.final;
      setStep(null);
      setTable(run.final);
    });
  }, [state, game]);

  useEffect(() => () => {
    running.current?.timers.forEach((t) => window.clearTimeout(t));
    running.current = null;
  }, []);

  return { table, step, landed };
}
