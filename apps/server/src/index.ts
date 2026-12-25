import { DurableObject } from 'cloudflare:workers';
import { botPoint, RuleError, viewFor, type GameEvent, type Rng } from '@mole/engine';
import { BEAT, CLOSE, CODE_CHARS, CODE_LENGTH, isCode, parseClientMsg, PING, POINT_MS, PONG, REACT_GAP, type Reaction, type ServerMsg } from '@mole/protocol';
import { AWAY_LIMIT, botReact, handle, newRoom, playBot, pointFrom, reactFrom, stateFor, syncPresence, temperOf, type Room } from './room';

type Bindings = { ROOMS: DurableObjectNamespace<RoomObject>; PACE?: string; ASSETS: Fetcher };
/** `waiting` means the last heartbeat has not been answered yet. */
type Socket = { token: string | null; waiting: boolean };

const BEAT_EVERY = 20_000;
/** Rooms nobody has touched for a day are deleted. */
const KEEP_FOR = 24 * 60 * 60_000;

const rng: Rng = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;
const OPEN = 1;
/** Ten players, with room for reloads and people still looking at the join screen. */
const MAX_SOCKETS = 40;

export class RoomObject extends DurableObject<Bindings> {
  private room: Room | null = null;
  private nextBeat = 0;
  /** When each seat last pointed, so that nobody can flood the table. */
  private pointed = new Map<number, number>();
  private reacted = new Map<number, number>();

  constructor(ctx: DurableObjectState, env: Bindings) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    void ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get<Room>('room')) ?? null;
      // Rooms saved before bots existed.
      if (this.room) this.room.botAt ??= null;
    });
  }

  /** Returns false if the code is already in use. */
  async create(code: string): Promise<boolean> {
    if (this.room) return false;
    this.room = newRoom(code, Date.now());
    this.save();
    await this.schedule();
    return true;
  }

  override async fetch(): Promise<Response> {
    if (this.sockets().length >= MAX_SOCKETS) return new Response('Too many connections', { status: 429 });
    const { 0: client, 1: server } = new WebSocketPair();
    if (this.room) {
      this.ctx.acceptWebSocket(server);
      this.set(server, { token: null, waiting: false });
      await this.schedule();
    } else {
      server.accept();
      server.close(CLOSE.noRoom, 'No such game');
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, text: string | ArrayBuffer) {
    const room = this.room;
    if (!room) return ws.close(CLOSE.noRoom, 'No such game');
    const { token } = this.get(ws);
    if (text === BEAT) return this.set(ws, { token, waiting: false });

    const msg = parseClientMsg(text);
    if (!msg) return this.send(ws, { type: 'error', message: 'That didn’t work. Try again.' });
    const now = Date.now();
    if (msg.type === 'point') {
      this.point(pointFrom(room, token, msg.at), msg.at);
      return;
    }
    if (msg.type === 'react') {
      this.show(reactFrom(room, token), msg.kind);
      return;
    }
    let events: GameEvent[] = [];
    try {
      if (msg.type === 'hello') {
        const known = room.seats.some((s) => s.token === msg.token);
        if (known) {
          for (const other of this.sockets()) {
            if (other !== ws && this.get(other).token === msg.token) other.close(CLOSE.elsewhere, 'Opened somewhere else');
          }
        }
        this.set(ws, { token: known ? msg.token! : null, waiting: false });
      } else {
        const out = handle(room, token, msg, this.tools(now));
        events = out.events;
        if (out.token) {
          this.set(ws, { token: out.token, waiting: false });
          this.send(ws, { type: 'token', token: out.token });
        }
      }
    } catch (e) {
      if (!(e instanceof RuleError)) console.error(e);
      return this.send(ws, { type: 'error', message: e instanceof RuleError ? e.message : 'Something went wrong. Try again.' });
    }
    room.touched = now;
    syncPresence(room, this.connected(), now);
    this.save();
    this.broadcast(events);
    this.react(events);
    await this.schedule();
  }

  private tools = (now: number) => ({ now, rng, pace: Number(this.env.PACE ?? 1), newToken: () => crypto.randomUUID() });

  private point(from: number, at: number) {
    const now = Date.now();
    if (from < 0 || now - (this.pointed.get(from) ?? 0) < POINT_MS) return;
    this.pointed.set(from, now);
    // Saved along with the next move.
    const target = this.room?.tally?.[at];
    if (target) target.pointedAt++;
    for (const ws of this.sockets()) if (this.get(ws).token) this.send(ws, { type: 'point', from, at });
  }

  private show(from: number, kind: Reaction) {
    const now = Date.now();
    if (from < 0 || now - (this.reacted.get(from) ?? 0) < REACT_GAP) return;
    this.reacted.set(from, now);
    for (const ws of this.sockets()) if (this.get(ws).token) this.send(ws, { type: 'react', from, kind });
  }

  /** Let one bot point an accusing finger, once the move it is reacting to has played out. */
  private react(events: GameEvent[]) {
    const room = this.room, game = room?.game;
    if (!room || !game || !events.length) return;
    const wait = room.lockUntil - Date.now();
    if (game.phase !== 'turn' && game.phase !== 'roundEnd') return;
    for (const [seat, s] of room.seats.entries()) {
      const at = s.bot && game.phase === 'turn' ? botPoint(viewFor(game, seat), events, rng, temperOf(s)) : null;
      if (at === null) continue;
      setTimeout(() => this.point(this.room ? pointFrom(this.room, s.token, at) : -1, at), wait + 150);
      return;
    }
    for (const [seat, s] of room.seats.entries()) {
      const kind = s.bot ? botReact(seat, events, temperOf(s).talk, rng) : null;
      if (!kind) continue;
      // At the end of a round, as the culprit is unmasked rather than once it is all over.
      setTimeout(() => this.show(this.room ? reactFrom(this.room, s.token) : -1, kind), game.phase === 'roundEnd' ? wait * 0.8 : wait + 150);
      return;
    }
  }

  override async webSocketClose(ws: WebSocket) {
    await this.dropped(ws);
  }
  override async webSocketError(ws: WebSocket) {
    await this.dropped(ws);
  }
  private async dropped(ws: WebSocket) {
    if (!this.room) return;
    if (syncPresence(this.room, this.connected(ws), Date.now())) {
      this.save();
      this.broadcast([], ws);
    }
    await this.schedule();
  }

  /** Checks for silent connections, updates everyone while someone is away, and clears out old rooms. */
  override async alarm() {
    const room = this.room, now = Date.now();
    if (!room) return;
    if (!this.sockets().length && now - room.touched >= KEEP_FOR) {
      this.room = null;
      await this.ctx.storage.deleteAll();
      return;
    }
    if (now >= this.nextBeat) {
      this.nextBeat = now + BEAT_EVERY;
      for (const ws of this.sockets()) {
        const s = this.get(ws);
        if (s.waiting) ws.close(CLOSE.silent, 'No answer');
        else {
          this.set(ws, { ...s, waiting: true });
          ws.send(BEAT);
        }
      }
    }
    const changed = syncPresence(room, this.connected(), now);
    const events = this.botDue(room, now) ? playBot(room, this.tools(now)).events : [];
    if (changed || events.length) this.save();
    if (changed || events.length || room.seats.some((s) => s.awaySince !== null)) this.broadcast(events);
    this.react(events);
    await this.schedule();
  }

  /** Bots wait while nobody is there to watch. */
  private botDue = (room: Room, now: number) => room.botAt !== null && now >= room.botAt && this.connected().size > 0;

  private async schedule() {
    const room = this.room, now = Date.now();
    if (!room) return;
    const times = this.sockets().length
      ? [Math.max(this.nextBeat, now + 1000), ...room.seats.map((s) => (s.awaySince ?? 0) + AWAY_LIMIT).filter((t) => t > now)]
      : [Math.max(room.touched + KEEP_FOR, now + 1000)];
    if (room.botAt !== null && this.connected().size) times.push(Math.max(room.botAt, now + 1));
    await this.ctx.storage.setAlarm(Math.min(...times));
  }

  private save() {
    // Not awaited: Cloudflare holds back outgoing messages until the write is safe.
    void this.ctx.storage.put('room', this.room);
  }
  private broadcast(events: GameEvent[], except?: WebSocket) {
    const now = Date.now();
    for (const ws of this.sockets()) if (ws !== except) this.send(ws, stateFor(this.room!, this.get(ws).token, now, events));
  }
  private send(ws: WebSocket, msg: ServerMsg) {
    ws.send(JSON.stringify(msg));
  }
  private sockets = () => this.ctx.getWebSockets().filter((ws) => ws.readyState === OPEN);
  private connected = (except?: WebSocket) =>
    new Set(this.sockets().filter((ws) => ws !== except).flatMap((ws) => this.get(ws).token ?? []));
  private get = (ws: WebSocket) => ws.deserializeAttachment() as Socket;
  private set = (ws: WebSocket, s: Socket) => ws.serializeAttachment(s);
}

const newCode = () => Array.from({ length: CODE_LENGTH }, () => CODE_CHARS[Math.floor(rng() * CODE_CHARS.length)]).join('');

export default {
  async fetch(req, env): Promise<Response> {
    const { pathname } = new URL(req.url);
    if (pathname === '/api/rooms' && req.method === 'POST') {
      for (let i = 0; i < 10; i++) {
        const code = newCode();
        if (await env.ROOMS.getByName(code).create(code)) return Response.json({ code });
      }
      return new Response('No free codes', { status: 503 });
    }
    const code = /^\/api\/rooms\/([A-Z]+)\/ws$/.exec(pathname)?.[1];
    if (code && isCode(code) && req.headers.get('Upgrade') === 'websocket') return env.ROOMS.getByName(code).fetch(req);
    // A game link, such as /ABCD, opens the page. Anything else is missing, and must say so: while an
    // update is spreading, a browser may ask for a script that this server does not have yet, and
    // would hold on to whatever it got instead.
    if (req.method === 'GET' && /^\/[A-Za-z]{1,12}$/.test(pathname)) return env.ASSETS.fetch(new URL('/', req.url));
    return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
  },
} satisfies ExportedHandler<Bindings>;
