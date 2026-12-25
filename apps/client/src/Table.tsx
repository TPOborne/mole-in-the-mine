import { Component, lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { affectedTools, anyBroken, edges, flip, GOALS, handSize, key, legalCells, TOOLS, type Card, type Cell, type GameEvent, type PlayerView, type Tool } from '@mole/engine';
import type { RoomView } from '@mole/protocol';
import { Board } from './Board';
import { cardSVG, goalSVG } from './cardArt';
import { ICON } from './icons';
import { Avatar, buzz, ClaimDot, describe, Icon, MODES, Portrait, ROLE_TEXT, RulesSheet, Sheet, Svg, TOOL_NAME } from './ui';
import { has3D } from './device';
import { isMuted, play, setMuted, soundFor } from './sound';
import { FINALE, usePlayback, type Step } from './playback';
import type { Region } from './table3d/layout';
import { ReactionRow, SaidBy } from './Reactions';
import { tensionOf } from './tension';
import type { RoomApi, RoomState } from './useRoom';

const load3D = () => import('./table3d/TableScene');
const TableScene = lazy(load3D);
/** Fetch the 3D table while people are still in the lobby. */
export const preload3D = () => void load3D().catch(() => {});

/** If the 3D table fails to load or draw, carry on with the flat board. */
export class Fallback extends Component<{ onFail: () => void; children: ReactNode }> {
  override state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  override componentDidCatch(e: unknown) {
    console.error(e);
    this.props.onFail();
  }
  override render = () => (this.state.failed ? null : this.props.children);
}

const columns = (n: number) => (n <= 3 ? n : n === 4 ? 2 : n <= 6 ? 3 : Math.ceil(n / 2));
const LABEL = { break: 'Break', fix: 'Fix', map: 'Map', rock: 'Rockfall' } as const;

/** The board fills the width; on short screens it shrinks to fit. */
function useFit(n: number) {
  const measure = () => {
    const w = Math.min(innerWidth, 480), h = innerHeight, rows = Math.ceil(n / columns(n)), short = h < 820;
    const fixed = 24 + 52 + (56 * rows + 8 * (rows - 1)) + 50 + 52 + (short ? 4 * 8 : 40 + 5 * 16);
    return { short, cell: Math.max(28, Math.min((w - 40) / 5, ((h - fixed - 32) / 9) * 1.4)) };
  };
  const [fit, setFit] = useState(measure);
  useEffect(() => {
    const update = () => setFit(measure());
    update();
    addEventListener('resize', update);
    return () => removeEventListener('resize', update);
  }, [n]);
  useEffect(() => {
    document.body.classList.toggle('short', fit.short);
    return () => document.body.classList.remove('short');
  }, [fit.short]);
  return fit;
}

/** True when there is no room for a status bar without shrinking the board noticeably. */
function useTight(n: number) {
  const measure = () => {
    const rows = Math.ceil(n / columns(n)), controls = 24 + 52 + (56 * rows + 8 * (rows - 1)) + 40 + 50 + 52 + 5 * 12;
    return innerHeight - controls < Math.min(innerWidth, 480);
  };
  const [tight, setTight] = useState(measure);
  useEffect(() => {
    const update = () => setTight(measure());
    update();
    addEventListener('resize', update);
    return () => removeEventListener('resize', update);
  }, [n]);
  return tight;
}

/** Measures the free space between the controls, where the table goes. */
function useRegion() {
  const stage = useRef<HTMLDivElement>(null);
  const [region, setRegion] = useState<Region | null>(null);
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => {
      const box = el.getBoundingClientRect(), wide = innerWidth > 480;
      setRegion({ width: innerWidth, height: innerHeight, top: box.top, bottom: box.bottom, left: wide ? 16 : 8, right: innerWidth - (wide ? 16 : 8) });
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    watch.observe(document.documentElement);
    return () => watch.disconnect();
  }, []);
  return [stage, region] as const;
}

/** Says who it was, as the helmet pops off. */
function Unmasking({ step, names, you }: { step: Step; names: { name: string; colour: string }[]; you: boolean }) {
  const [told, setTold] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setTold(true), step.start + step.ms * FINALE.pop - performance.now());
    return () => window.clearTimeout(t);
  }, [step]);
  const many = names.length > 1;
  return (
    <div key={String(told)} className="finale" role="status">
      {told ? <span>{names.map((n, i) => <span key={i}>{i > 0 && (i === names.length - 1 ? ' and ' : ', ')}<b style={{ color: n.colour }}>{i > 0 && n.name === 'You' ? 'you' : n.name}</b></span>)} {many || you ? 'were' : 'was'} the {many ? 'Moles' : 'Mole'}!</span>
        : <span>The {many ? 'Moles were' : 'Mole was'}…</span>}
    </div>
  );
}

type SheetName = { type: 'peek'; goal: number } | { type: 'menu' | 'rules' | 'log' } | null;

export function Table({ state, game, api }: { state: RoomState; game: PlayerView; api: RoomApi }) {
  const { room, events } = state, { seats } = room, me = game.me;
  const [sel, setSel] = useState<string | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [sheet, setSheet] = useState<SheetName>(null);
  const [eye, setEye] = useState(false);
  const [talking, setTalking] = useState(false);
  const fit = useFit(game.n);
  const [solid, setSolid] = useState(has3D);
  const tight = useTight(game.n) && solid;
  const [stage, region] = useRegion();
  const markers = useRef(new Map<string, HTMLElement>());
  /** The player's own choice of view, until the next turn. */
  const [view, setView] = useState<boolean | null>(null);
  useEffect(() => {
    if (!solid) return;
    document.body.classList.add('solid');
    document.body.classList.toggle('tight', tight);
    return () => document.body.classList.remove('solid', 'tight');
  }, [solid, tight]);
  const brief = solid ? tight : fit.short;

  /** Someone has just broken one of your tools. */
  const [hit, setHit] = useState<{ by: number; tool: Tool; at: number } | null>(null);
  useEffect(() => {
    if (!hit) return;
    const t = window.setTimeout(() => setHit(null), 3000);
    return () => window.clearTimeout(t);
  }, [hit]);

  // `game` is the true state, which decides what you may do. `table` is what has visibly happened so far.
  const { table, step, landed } = usePlayback(state, game, (e) => {
    const sound = soundFor(e, state.events, me);
    if (sound) play(sound);
    if (e.type === 'dig' || e.type === 'rock' || e.type === 'use' || e.type === 'claim') buzz(12);
    if (e.type === 'use' && e.card === 'break' && e.target === me) setHit({ by: e.p, tool: e.tools[0]!, at: performance.now() });
    if (e.type === 'reveal') buzz([20, 40, 20]);
    if (e.type === 'turn') {
      if (e.p === me) buzz(30);
      setView(null);
      setSheet((s) => (s?.type === 'peek' ? null : s));
    }
  });
  const over = game.phase !== 'turn', myTurn = table.cur === me && game.cur === me, canPlay = myTurn && !over && !game.acted;
  // After a Map, your turn waits for what you say about it, even if you reload the page meanwhile.
  const looked = myTurn && !over && game.acted ? game.log.findLast((e) => e.type === 'map') : undefined;
  const asked = looked?.type === 'map' && (!step || landed.some((e) => e.type === 'map')) ? looked.goal : null;
  const card = game.hand.find((c) => c.id === sel) ?? null;
  const jammed = anyBroken(game.broken[me]!);

  // Being pointed at should be noticed, whichever way the camera is looking.
  const { points } = api, lastPoint = points.at(-1);
  useEffect(() => {
    if (!lastPoint) return;
    play('point');
    if (lastPoint.at === me) buzz([12, 60, 12]);
  }, [lastPoint, me]);

  // A card you have just played is no longer selected.
  useEffect(() => {
    if (!events.some((e) => 'p' in e && e.p === me && e.type !== 'claim' && e.type !== 'turn' && e.type !== 'draw')) return;
    setSel(null);
    setFlipped(false);
  }, [events, me]);

  const targets = new Set<string>(), players = new Map<number, Tool[]>();
  if (card && canPlay) {
    if (card.t === 'path' && !jammed) legalCells(game.board, flipped ? flip(card.e) : card.e).forEach((c) => targets.add(key(c)));
    if (card.t === 'rock') Object.entries(game.board).forEach(([k, x]) => x.kind === 'path' && targets.add(k));
    if (card.t === 'map') GOALS.forEach((g) => targets.add(key(g)));
    seats.forEach((_, p) => {
      const tools = affectedTools(card, p, me, game.broken);
      if (tools.length) players.set(p, tools);
    });
  }

  const select = (c: Card) => {
    if (c.id === sel) return;
    setSel(c.id);
    setFlipped(false);
  };
  const tapCell = (k: string, goal: number) => {
    if (!card) {
      if (myTurn && goal >= 0 && game.known[goal]) setSheet({ type: 'peek', goal });
      return;
    }
    if (!targets.has(k)) return;
    const [c, r] = k.split(',').map(Number) as [number, number];
    if (card.t === 'path') api.act({ type: 'dig', card: card.id, cell: { c, r }, flipped });
    if (card.t === 'rock') api.act({ type: 'rock', card: card.id, cell: { c, r } });
    if (card.t === 'map') api.act({ type: 'map', card: card.id, goal });
  };

  // Follows the table rather than the server, so the badges appear as the Break card lands.
  const wrecked = TOOLS.filter((t) => table.broken[me]![t]);
  const trouble = wrecked.length > 1 ? `${wrecked.length} broken tools` : wrecked.length ? `Broken ${TOOL_NAME[wrecked[0]!]}` : '';
  const waitingFor = seats[table.cur]!;
  const reached = landed.some((e) => e.type === 'reveal');
  const tension = useMemo(() => tensionOf(table), [table]), { warning, left } = tension;
  // Said once each time it gets worse, and to someone who reloads only if it is news.
  const [alarm, setAlarm] = useState<typeof warning>(null);
  useEffect(() => {
    setAlarm(over ? null : warning);
    if (!warning || over) return;
    buzz([30, 60, 30]);
    const t = window.setTimeout(() => setAlarm(null), 3000);
    return () => window.clearTimeout(t);
  }, [warning, over]);
  const ending = useMemo(() => {
    if (!game.reveal) return null;
    const { roles, result } = game.reveal;
    return { moles: roles.flatMap((r, p) => (r === 'mole' ? [p] : [])), winner: result.winner, gains: result.gains };
  }, [game.reveal]);
  const [status, warn] = ((): [string, boolean?] => {
    if (over && reached) return [{ gold: 'The tunnel broke through to the gold!', coal: 'The tunnel hit coal!', out: 'The cards ran out!' }[game.reveal!.result.why]];
    if (step?.suspense) return ['The tunnel has reached a goal…'];
    if (!card || !canPlay) {
      const last = game.log.map((e) => describe(e, seats, me)).filter(Boolean).at(-1);
      if (canPlay && trouble) return [`${trouble} · ${game.hand.some((c) => c.t === 'fix' && affectedTools(c, me, me, game.broken).length) ? 'play your Fix card' : 'you can’t dig'}`, true];
      if (canPlay) return [Object.keys(game.known).length ? 'Pick a card · tap a goal you checked to claim' : last ? `${last} · pick a card` : 'Pick a card to play'];
      if (waitingFor.away) return [`${waitingFor.name} has lost connection`, true];
      return [last ?? `${waitingFor.name} goes first`];
    }
    if (card.t === 'path') {
      if (jammed) return [`${trouble || 'Broken tools'} · you can’t dig`, true];
      return targets.size ? ['Tap a glowing spot to dig'] : ['Nothing fits · try Rotate or discard it', true];
    }
    if (card.t === 'rock') return targets.size ? ['Rockfall · tap a tunnel to collapse it'] : ['No tunnels to collapse yet', true];
    if (card.t === 'map') return ['Map · tap a goal card to peek'];
    return players.size ? [card.t === 'break' ? 'Break · tap a player' : 'Fix · tap a player'] : ['Nobody to target · discard it', true];
  })();

  const dug = landed.find((e) => e.type === 'dig'), used = landed.find((e) => e.type === 'use');
  // Your new card appears once your arm has brought it back.
  const isDraw = (e: GameEvent) => e.type === 'draw' && e.p === me;
  const drew = landed.some(isDraw) ? game.hand.at(-1)?.id : undefined;
  const hand = events.some(isDraw) && !drew && table !== game ? game.hand.slice(0, -1) : game.hand;
  const slots = handSize(game.n);
  const flips = new Set(landed.flatMap((e) => (e.type === 'reveal' ? e.goal : [])));
  const ghost = card?.t === 'path' ? { e: flipped ? flip(card.e) : card.e, dead: card.dead } : null;
  const dropped = dug?.type === 'dig' ? key(dug.cell) : null;
  const close = view ?? table.cur === me;
  const cellOf = (k: string): Cell => ({ c: Number(k.split(',')[0]), r: Number(k.split(',')[1]) });
  const tapped = (cell: Cell) => tapCell(key(cell), GOALS.findIndex((g) => key(g) === key(cell)));
  const targetCells = [...targets].map(cellOf);
  // With nothing selected, the goals you have checked can be tapped to claim them.
  const tappable = card ? targetCells : myTurn ? GOALS.filter((_, i) => game.known[i]) : [];

  return <>
    <div className="topbar">
      <button className="ib" aria-label="Menu" onClick={() => setSheet({ type: 'menu' })}><Icon name="menu" /></button>
      <button className="ttl" aria-label="See this round’s moves" onClick={() => setSheet({ type: 'log' })}>
        <b><span className="tn">{over && (reached || step?.suspense) ? 'End of the round' : table.cur === me ? 'Your turn' : `${waitingFor.name}’s turn`}</span><span className={`deck${warning ? ` ${warning}` : ''}`} aria-label={table.deckCount ? `${table.deckCount} cards left` : `${left} cards left, all in hands`}><i />{table.deckCount || `Last ${left}`}</span></b>
        <span className={brief && warn ? 'warn' : ''}>{brief ? status : `Round ${game.round} of 3 · ${table.deckCount ? `${table.deckCount} cards left to draw` : `last ${left} cards, all in hands`}`}</span>
      </button>
      <button className={`ib${eye ? ' down' : ''}`} aria-label="Hold to see your role" onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => { e.preventDefault(); setEye(true); }} onPointerUp={() => setEye(false)} onPointerLeave={() => setEye(false)} onPointerCancel={() => setEye(false)}>
        <Icon name="eye" />
      </button>
    </div>

    <div className={`players${columns(game.n) > 3 ? ' compact' : ''}${canPlay && (card?.t === 'break' || card?.t === 'fix') ? ' choosing' : ''}`} style={{ gridTemplateColumns: `repeat(${columns(game.n)},minmax(0,1fr))` }}>
      {seats.map((s, p) => (
        <button key={p} data-p={p} className={`pt${p === table.cur ? ' cur' : ''}${players.has(p) ? ' tg' : ''}${s.away ? ' away' : ''}`}
          style={{ '--pc': s.colour, '--rc': card?.t === 'break' ? 'var(--red)' : 'var(--green)' }}
          onClick={() => {
            if (card && players.has(p)) api.act({ type: 'use', card: card.id, target: p });
            // With a Break or Fix in hand, a stray tap should not turn into an accusation.
            else if (p !== me && !(canPlay && (card?.t === 'break' || card?.t === 'fix'))) api.send({ type: 'point', at: p });
          }}>
          {points.filter((q) => q.at === p).map((q) => <i key={q.start} className="aimed" style={{ '--by': seats[q.from]!.colour }} />)}
          <Avatar seat={s} />
          <SaidBy seat={p} said={api.said} />
          <span className="n">{p === me ? 'You' : s.name}</span>
          <span className="pips" hidden={game.mode === 'calm'}>
            {TOOLS.map((t) => {
              const broken = table.broken[p]![t], fresh = used?.type === 'use' && used.target === p && used.tools.includes(t);
              return <span key={t} className={`${broken ? 'x' : ''}${fresh ? (broken ? ' pop' : ' fixed') : ''}`} aria-label={`${TOOL_NAME[t]}${broken ? ' broken' : ''}`}><Svg html={ICON[t]} /></span>;
            })}
          </span>
        </button>
      ))}
    </div>

    {solid ? (
      <div className="stage" ref={stage}>
        {region && (
          <Fallback onFail={() => setSolid(false)}><Suspense>
            <TableScene game={table} seats={seats} region={region} close={close} targets={targetCells} ghost={ghost} danger={card?.t === 'rock'}
              step={step} points={points} said={api.said} ending={ending} tension={tension} tappable={tappable} onCell={tapped} markers={markers} />
          </Suspense></Fallback>
        )}
        <div className="spots">
          {tappable.map((cell) => {
            const k = key(cell);
            return (
              <button key={k} className="spot" data-cell={k} aria-label={`${card ? 'Play on' : 'Claim'} column ${cell.c + 1}, row ${cell.r + 1}`} onClick={() => tapped(cell)}
                ref={(el) => { if (el) markers.current.set(k, el); else markers.current.delete(k); }} />
            );
          })}
        </div>
      </div>
    ) : (
      <div className="felt">
        <Board game={table} seats={seats} targets={targets} danger={card?.t === 'rock'} onCell={tapCell} style={{ '--cw': `${fit.cell.toFixed(2)}px` }}
          ghost={ghost} flipped={flips} dropped={dropped} />
      </div>
    )}

    <button className={`status${warn ? ' warn' : ''}`} onClick={() => setSheet({ type: 'log' })}><Icon name={warn ? 'warn' : 'info'} /><span>{status}</span></button>

    <div className={`hand${card ? ' has' : ''}`} style={{ gridTemplateColumns: `repeat(${slots},calc((100% - 40px) / 6))` }}>
      {hand.map((c) => (
        <button key={c.id} data-card={c.id} aria-pressed={c.id === sel} aria-label={`${c.t === 'path' ? (c.dead ? 'Dead end' : 'Tunnel') : LABEL[c.t]} card${c.t === 'path' && trouble ? `, can’t be played: ${trouble.toLowerCase()}` : ''}`}
          className={`card${c.id === sel ? ' sel' : ''}${c.id === sel && flipped ? ' turned' : ''}${c.id === drew ? ' new' : ''}${c.t === 'path' && trouble ? ' jammed' : ''}`} onClick={() => select(c)}>
          <Svg html={cardSVG(c, seats[me]!.colour)} />
          {c.t === 'path' && trouble && <span className="jam">{wrecked.map((t) => <i key={t}><Svg html={ICON[t]} /></i>)}</span>}
        </button>
      ))}
      {Array.from({ length: Math.max(0, slots - hand.length) }, (_, i) => <div key={i} className="slot" />)}
    </div>

    {(step?.suspense || step?.event.type === 'roundEnd') && <ReactionRow api={api} className="over" />}
    <div className={`withview${solid ? '' : ' flat'}`}>
        {actions()}
        <button className={`view${talking ? ' on' : ''}`} aria-label="React" aria-expanded={talking} onClick={() => setTalking(!talking)}><Icon name="smile" /></button>
        {solid && <button className="view" aria-label={close ? 'See the whole table' : 'Look closer at the board'} onClick={() => setView(!close)}><Icon name={close ? 'zoomout' : 'zoomin'} /></button>}
        {talking && <ReactionRow api={api} className="pop" onSent={() => setTalking(false)} />}
    </div>

    {step?.suspense && !reached && <div className="finale" role="status">Is it the gold?</div>}
    {step?.event.type === 'roundEnd' && ending && <Unmasking step={step} names={ending.moles.map((p) => ({ name: p === me ? 'You' : seats[p]!.name, colour: seats[p]!.colour }))} you={ending.moles.includes(me)} />}
    {alarm && !hit && !step?.suspense && step?.event.type !== 'roundEnd' && (
      <div key={alarm} className="hit alarm" role="alert">
        <span>{alarm === 'low' ? <>Only <b>{table.deckCount}</b> {table.deckCount === 1 ? 'card' : 'cards'} left to draw!</> : alarm === 'empty' ? <>The pile is empty! Only the cards in hand are left.</> : <><b>Last lap!</b> {left} {left === 1 ? 'card' : 'cards'} to go.</>}</span>
      </div>
    )}
    {hit && (
      <div key={hit.at} className="hit" role="alert">
        <span className="jam"><i><Svg html={ICON[hit.tool]} /></i></span>
        <span><b style={{ color: seats[hit.by]!.colour }}>{seats[hit.by]!.name}</b> broke your {TOOL_NAME[hit.tool]}!</span>
      </div>
    )}
    {eye && <div className={`peekrole ${game.role === 'mole' ? 'sab' : 'miner'}`}><Portrait role={game.role} />{ROLE_TEXT[game.role][0]}</div>}
    {asked !== null ? peek(asked) : sheet?.type === 'peek' && game.known[sheet.goal] && peek(sheet.goal)}
    {sheet?.type === 'rules' && <RulesSheet onClose={() => setSheet(null)} />}
    {sheet?.type === 'menu' && <Menu room={room} game={game} api={api} onRules={() => setSheet({ type: 'rules' })} onClose={() => setSheet(null)} />}
    {sheet?.type === 'log' && log()}
  </>;

  function actions() {
    if (game.cur !== me && room.host === me && room.skipMs !== null) return <SkipButton key={room.skipMs} ms={room.skipMs} label={`Skip ${waitingFor.name}`} api={api} />;
    return (
      <div className="actions">
        <button className="btn" data-act="rot" disabled={card?.t !== 'path'} onClick={() => setFlipped(!flipped)}><Icon name="rot" />Rotate</button>
        <button className={`btn${card && canPlay ? ' red' : ''}`} data-act="discard" disabled={!card || !canPlay} onClick={() => card && api.act({ type: 'discard', card: card.id })}><Icon name="bin" />Discard</button>
      </div>
    );
  }

  function peek(goal: number) {
    const v = game.known[goal]!;
    // Straight after the Map, saying nothing ends the turn. Later on, it just puts this away.
    const close = () => { setSheet(null); if (asked !== null) api.act({ type: 'endTurn' }); };
    const claim = (say: 'gold' | 'coal') => { api.act({ type: 'claim', goal, v: say }); setSheet(null); };
    return (
      <Sheet>
        <div className="peek">
          <Svg html={goalSVG(v, v === 'gold' ? edges('NESW') : edges('NW'))} />
          <div><h2>{v === 'gold' ? 'That’s the gold' : 'That’s coal'}</h2><p>Only you know this. Tell the table what you saw — truthfully or not.</p></div>
        </div>
        <div className="actions">
          {(['gold', 'coal'] as const).map((say) => (
            <button key={say} className="btn go" data-claim={say} onClick={() => claim(say)}><ClaimDot v={say} colour={seats[me]!.colour} />Claim {say}</button>
          ))}
        </div>
        <button className="btn ghost" onClick={close}>{asked !== null ? 'Don’t claim (you can on a later turn)' : 'Don’t claim'}</button>
      </Sheet>
    );
  }

  function log() {
    const lines = game.log.flatMap((e, i) => {
      const text = describe(e, seats, me);
      return text && 'p' in e ? [{ i, text, p: e.p }] : [];
    }).slice(-30).reverse();
    return (
      <Sheet onClose={() => setSheet(null)}>
        <h2>This round</h2>
        <div className="log">
          {lines.length ? lines.map((l) => <div key={l.i}><Avatar seat={seats[l.p]!} className="s" /><span>{l.text}</span></div>) : <p>Nobody has played yet.</p>}
        </div>
        <button className="btn go" onClick={() => setSheet(null)}>Back to game</button>
      </Sheet>
    );
  }
}

/** Counts down until the host may move the game on without someone. */
export function SkipButton({ ms, label, api }: { ms: number; label: string; api: RoomApi }) {
  const [end] = useState(() => performance.now() + ms);
  const [left, setLeft] = useState(ms);
  useEffect(() => {
    const t = window.setInterval(() => setLeft(end - performance.now()), 250);
    return () => window.clearInterval(t);
  }, [end]);
  return (
    <div className="actions one">
      <button className="btn go" disabled={left > 0} onClick={() => api.send({ type: 'skip' })}>{label}{left > 0 ? ` in ${Math.ceil(left / 1000)} s` : ''}</button>
    </div>
  );
}

function Menu({ room, game, api, onRules, onClose }: { room: RoomView; game: PlayerView; api: RoomApi; onRules: () => void; onClose: () => void }) {
  const [armed, setArmed] = useState(false);
  const [quiet, setQuiet] = useState(isMuted);
  return (
    <Sheet onClose={onClose}>
      <h2>Game {room.code}</h2>
      <p>{MODES.find(([k]) => k === game.mode)![1]} · {game.balance.moles === 1 ? '1 Mole' : `${game.balance.moles} Moles`} · {game.balance.cards} cards in play</p>
      <button className="lrow" onClick={onRules}><Icon name="book" />How to play</button>
      <button className="lrow" aria-pressed={!quiet} onClick={() => { setMuted(!quiet); setQuiet(!quiet); }}><Icon name={quiet ? 'mute' : 'sound'} />{quiet ? 'Sound is off' : 'Sound is on'}</button>
      {room.host === game.me && (
        <button className={`lrow red${armed ? ' arm' : ''}`} onClick={() => (armed ? api.send({ type: 'lobby' }) : setArmed(true))}>
          <Icon name="door" />{armed ? 'Tap again to end it for everyone' : 'End game'}
        </button>
      )}
      <button className="btn go" onClick={onClose}>Back to game</button>
    </Sheet>
  );
}
