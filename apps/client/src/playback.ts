import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GOALS, key, type GameEvent, type PlayerView } from '@mole/engine';
import { durationOf } from '@mole/protocol';
import type { RoomState } from './useRoom';

/* The server sends the finished result of a move together with what happened. Playback holds the
   table back, so that it only changes as each card is picked up and put down. */

/** One event being acted out. `undone` is the move that an undo takes back. */
export type Step = { event: GameEvent; undone: GameEvent | null; start: number; ms: number };

/** When a card leaves where it was, and when it arrives, as a share of the step. */
export const GRAB: Partial<Record<GameEvent['type'], number>> = { dig: 0.2, use: 0.2, map: 0.18, rock: 0.18, discard: 0.2, draw: 0.38, undo: 0.38 };
export const LAND: Partial<Record<GameEvent['type'], number>> = { dig: 0.8, use: 0.74, map: 0.5, rock: 0.62, discard: 0.84, draw: 0.95, undo: 0.95, reveal: 0.05 };

const withHand = (v: PlayerView, p: number, by: number): PlayerView =>
  ({ ...v, handCounts: v.handCounts.map((n, i) => (i === p ? n + by : n)) });

/** The table once the card has been picked up. */
export function grab(v: PlayerView, e: GameEvent, final: PlayerView): PlayerView {
  switch (e.type) {
    case 'dig': case 'use': case 'map': case 'rock': case 'discard': return withHand(v, e.p, -1);
    case 'draw': return { ...v, deckCount: v.deckCount - 1 };
    case 'undo': return { ...v, board: final.board, broken: final.broken, discards: final.discards };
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
    case 'draw': case 'undo': return withHand(v, e.p, 1);
    case 'reveal': {
      const k = key(GOALS[e.goal]!);
      return { ...v, board: { ...v.board, [k]: final.board[k]! } };
    }
    case 'claim': return { ...v, claims: final.claims };
    case 'turn': return { ...v, cur: e.p };
    default: return v;
  }
}

/** The move that the undo at the end of this log takes back. */
export const lastMove = (log: GameEvent[]): GameEvent | null =>
  log.findLast((e) => e.type === 'dig' || e.type === 'use' || e.type === 'rock' || e.type === 'discard') ?? null;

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
    const total = durationOf(events), from = busy ? busy.final : settled.current;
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
    for (const event of events) {
      const ms = durationOf([event]) * pace;
      if (ms) {
        const undone = event.type === 'undo' ? lastMove(game.log) : null, start = now + at;
        const begin = () => setStep({ event, undone, start, ms });
        if (at) later(at, begin);
        else begin();
        later(at + ms * (GRAB[event.type] ?? 0), () => show(grab(view, event, run.final)));
      }
      later(at + ms * (LAND[event.type] ?? 0), () => {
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
