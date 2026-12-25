import { useCallback, useEffect, useRef, useState } from 'react';
import type { Action } from '@mole/engine';
import { BEAT, CLOSE, PING, POINT_MS, PONG, REACT_MS, type ClientMsg, type Reaction, type ServerMsg } from '@mole/protocol';

export type RoomState = Extract<ServerMsg, { type: 'state' }>;
/** `lost`: dropped and retrying. `missing`: no such game. `elsewhere`: this seat was opened in another tab. */
export type Link = 'connecting' | 'open' | 'lost' | 'missing' | 'elsewhere';

/** Someone pointing at someone, for as long as it lasts. */
export type Point = { from: number; at: number; start: number };

/** Somebody's laugh, gasp and so on, for as long as it shows. */
export type Said = { from: number; kind: Reaction; start: number };

const tokenKey = (code: string) => `mole-seat-${code}`;

/** Keeps one room connected, reconnecting to the same seat after drops and refreshes. */
export function useRoom(code: string) {
  const [state, setState] = useState<RoomState | null>(null);
  const [link, setLink] = useState<Link>('connecting');
  const [error, setError] = useState<{ text: string } | null>(null);
  const [locked, setLocked] = useState(false);
  const [points, setPoints] = useState<Point[]>([]);
  const [said, setSaid] = useState<Said[]>([]);
  const socket = useRef<WebSocket | null>(null);
  const live = useRef({ lockedUntil: 0, inFlight: false, queued: null as Action | null });

  const send = useCallback((msg: ClientMsg) => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(msg));
  }, []);

  /** Play an action. One tap made while a card is still landing is kept and sent as soon as it has. */
  const act = useCallback((action: Action) => {
    const l = live.current;
    if (l.inFlight) return;
    if (performance.now() < l.lockedUntil) {
      l.queued = action;
      return;
    }
    l.inFlight = true;
    send({ type: 'action', action });
  }, [send]);

  useEffect(() => {
    let stopped = false, tries = 0;
    let retry: number | undefined, unlock: number | undefined, probe: number | undefined;
    const l = live.current;

    const connect = () => {
      window.clearTimeout(retry);
      window.clearTimeout(probe);
      const ws = new WebSocket(`${location.origin.replace('http', 'ws')}/api/rooms/${code}/ws`);
      socket.current = ws;
      ws.onopen = () => {
        const token = localStorage.getItem(tokenKey(code));
        ws.send(JSON.stringify({ type: 'hello', ...(token && { token }) } satisfies ClientMsg));
      };
      ws.onmessage = ({ data }) => {
        window.clearTimeout(probe);
        if (data === BEAT) return ws.send(BEAT);
        if (data === PONG) return;
        const msg = JSON.parse(data) as ServerMsg;
        if (msg.type === 'token') return localStorage.setItem(tokenKey(code), msg.token);
        if (msg.type === 'point') {
          const point = { from: msg.from, at: msg.at, start: performance.now() };
          setPoints((all) => [...all.filter((p) => p.from !== point.from), point]);
          window.setTimeout(() => setPoints((all) => all.filter((p) => p !== point)), POINT_MS);
          return;
        }
        if (msg.type === 'react') {
          const one = { from: msg.from, kind: msg.kind, start: performance.now() };
          setSaid((all) => [...all.filter((s) => s.from !== one.from), one]);
          window.setTimeout(() => setSaid((all) => all.filter((s) => s !== one)), REACT_MS);
          return;
        }
        l.inFlight = false;
        if (msg.type === 'error') return setError({ text: msg.message });
        tries = 0;
        setLink('open');
        setState(msg);
        l.lockedUntil = performance.now() + msg.room.lockMs;
        setLocked(msg.room.lockMs > 0);
        window.clearTimeout(unlock);
        unlock = window.setTimeout(() => {
          setLocked(false);
          const next = l.queued;
          l.queued = null;
          if (next) act(next);
        }, msg.room.lockMs + 20);
      };
      ws.onclose = ({ code: why }) => {
        if (stopped || socket.current !== ws) return;
        l.inFlight = false;
        l.queued = null;
        if (why === CLOSE.noRoom) {
          localStorage.removeItem(tokenKey(code));
          return setLink('missing');
        }
        if (why === CLOSE.elsewhere) return setLink('elsewhere');
        setLink('lost');
        retry = window.setTimeout(connect, Math.min(8000, 400 * 2 ** tries++));
      };
    };

    // A phone that was locked often comes back with a connection that only looks open.
    const wake = () => {
      const ws = socket.current;
      if (document.visibilityState !== 'visible' || !ws) return;
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(PING);
        window.clearTimeout(probe);
        probe = window.setTimeout(() => {
          setLink('lost');
          connect();
          ws.close();
        }, 3000);
      } else if (ws.readyState === WebSocket.CLOSED && retry !== undefined) {
        tries = 0;
        connect();
      }
    };

    connect();
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    return () => {
      stopped = true;
      [retry, unlock, probe].forEach((t) => window.clearTimeout(t));
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      socket.current?.close();
    };
  }, [code, act]);

  return { state, link, error, clearError: () => setError(null), locked, points, said, send, act };
}
export type RoomApi = ReturnType<typeof useRoom>;
