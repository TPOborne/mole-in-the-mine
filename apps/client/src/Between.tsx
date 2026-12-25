import { lazy, Suspense, useState, type CSSProperties } from 'react';
import { moleGold, type PlayerView } from '@mole/engine';
import type { Award, RoomView } from '@mole/protocol';
import { Board } from './Board';
import { ReactionRow, SaidBy } from './Reactions';
import { has3D } from './device';
import { Fallback, SkipButton } from './Table';
import { Avatar, joined, Portrait, ROLE_TEXT } from './ui';
import type { RoomApi, RoomState } from './useRoom';

type Props = { room: RoomView; game: PlayerView; api: RoomApi };

export function RoleReveal({ room, game, api }: Props) {
  const [shown, setShown] = useState(false);
  const me = room.seats[game.me]!, [title, text] = ROLE_TEXT[game.role], { moles } = game.balance;
  const waiting = room.seats.filter((_, i) => !game.ready[i]).map((s) => s.name);
  const ready = game.ready[game.me];
  return <>
    <div className="center">
      <div className="eyebrow">Round {game.round} of 3 · {room.seats[game.first]!.name} goes first</div>
      <div className="disp">{ready ? 'Waiting for the others' : shown ? `${me.name}, you are` : 'Your secret role'}</div>
      <div className={`flip${shown && !ready ? ' on' : ''}`}>
        <div className="in">
          <div className="face back" />
          <div className={`face front ${game.role === 'mole' ? 'sab' : 'miner'}`}>
            {shown && <><i className="band" style={{ background: me.colour }} /><Portrait role={game.role} /><b>{game.role === 'mole' && moles > 1 ? 'A Mole' : title}</b><small>{text}</small></>}
          </div>
        </div>
      </div>
      <div className="sub">{ready ? `Still looking: ${waiting.join(', ')}` : shown ? (moles === 1 ? 'Keep it to yourself.' : `There are ${moles} Moles this round.${game.role === 'mole' ? ` You don’t know who the other${moles > 2 ? 's are' : ' one is'}.` : ''}`) : 'Make sure nobody else can see your screen.'}</div>
    </div>
    <div className="foot">
      {ready && room.host === game.me && room.skipMs !== null
        ? <SkipButton key={room.skipMs} ms={room.skipMs} label="Start without them" api={api} />
        : ready ? <button className="btn" disabled>Ready</button>
        : shown ? <button className="btn go" onClick={() => api.act({ type: 'ready' })}>Hide and start</button>
        : <button className="btn go" onClick={() => setShown(true)}>Reveal my role</button>}
    </div>
  </>;
}

export function RoundEnd({ state, game, api }: { state: RoomState; game: PlayerView; api: RoomApi }) {
  const { room } = state, { seats } = room, { result, roles, scores } = game.reveal!;
  const names = seats.filter((_, p) => roles[p] === 'mole').map((s) => s.name), mole = joined(names), many = names.length > 1, finder = seats[result.finder]!.name, last = game.round >= 3;
  const cell = Math.min(((Math.min(340, Math.max(150, innerHeight - 456)) - 40) / 9) * 1.4, (Math.min(innerWidth, 480) - 48) / 5);
  const flipped = new Set(state.events.flatMap((e) => (e.type === 'reveal' ? e.goal : [])));
  return <>
    <div className="center scroll">
      <div className="eyebrow">End of round {game.round}</div>
      <div className="disp">{result.winner === 'miners' ? 'Gold found!' : `${mole} ${many ? 'were the Moles' : 'was the Mole'}`}</div>
      <div className="sub">
        {result.winner === 'miners' ? `${finder} broke through. The ${many ? 'moles were' : 'mole was'} ${mole}.`
          : `${result.why === 'coal' ? `${finder} hit coal, so the miners missed the gold.` : 'The cards ran out before anyone reached the gold.'} ${many ? 'The moles take' : 'The mole takes'} ${moleGold(names.length)} gold${many ? ' each' : ''}.`}
      </div>
      <div className="mini"><Board game={game} seats={seats} flipped={flipped} style={{ '--cw': `${cell.toFixed(2)}px` }} /></div>
      <div className="res">
        <div className="rh"><span /><span /><span /><span>Round</span><span>Total</span></div>
        {seats.map((s, p) => (
          <div key={p} className={`rr${roles[p] === 'mole' ? ' mole' : ''}`}>
            <Avatar seat={s} /><span className="nm">{s.name}</span><SaidBy seat={p} said={api.said} />
            <span className={`tag${roles[p] === 'mole' ? ' m' : ''}`}>{roles[p] === 'mole' ? 'Mole' : 'Miner'}</span>
            <span className="num">{result.gains[p] ? <span className="gain">+{result.gains[p]}</span> : '0'}</span>
            <span className="num tot">{scores[p]}</span>
          </div>
        ))}
      </div>
    </div>
    <ReactionRow api={api} />
    <div className="foot">
      {room.host === game.me
        ? <button className="btn go" onClick={() => api.send({ type: 'next' })}>{last ? 'See final results' : `Start round ${game.round + 1}`}</button>
        : <button className="btn" disabled>Waiting for {seats[room.host]!.name}</button>}
    </div>
  </>;
}

const Podium = lazy(() => import('./table3d/Podium'));

const times = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const AWARDS: Record<Award['kind'], [title: string, why: (n: number) => string]> = {
  fibber: ['Biggest fibber', (n) => `Told ${times(n, 'lie')} about the goals`],
  vandal: ['Biggest vandal', (n) => `Smashed ${times(n, 'thing')}`],
  suspect: ['Most pointed at', (n) => `Pointed at ${times(n, 'time')}`],
  slow: ['Slowest thinker', (n) => `About ${times(n, 'second')} a turn`],
  friend: ['Best friend', (n) => `Fixed tools for others ${n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`}`],
  digger: ['Hardest worker', (n) => `Dug ${times(n, 'tunnel')}`],
  nosy: ['Nosiest', (n) => `Used ${times(n, 'Map')}`],
};

export function GameEnd({ room, game, api }: Props) {
  const [solid, setSolid] = useState(has3D);
  const { scores, hist } = game.reveal!, top = Math.max(...scores);
  const order = scores.map((s, p) => ({ s, p })).sort((a, b) => b.s - a.s), champs = order.filter((o) => o.s === top);
  return <>
    <div className="center scroll">
      <div className="eyebrow">After three rounds</div>
      <div className="hero">{joined(champs.map((o) => room.seats[o.p]!.name))} {champs.length > 1 ? 'tie' : 'wins'}</div>
      {solid && <div className="podium"><Fallback onFail={() => setSolid(false)}><Suspense><Podium seats={room.seats} scores={scores} said={api.said} /></Suspense></Fallback></div>}
      {!!room.awards?.length && <div className="awards">
        {room.awards.map(({ kind, seat, n }) => (
          <div key={kind} style={{ '--pc': room.seats[seat]!.colour }}><small>{AWARDS[kind][0]}</small><b>{room.seats[seat]!.name}</b><span>{AWARDS[kind][1](n)}</span></div>
        ))}
      </div>}
      <div className="res">
        {order.map(({ s, p }) => (
          <div key={p} className={`rr rank${s === top ? ' win' : ''}`}>
            <span className="rk">{1 + order.filter((o) => o.s > s).length}</span>
            <span className={s === top ? 'crown' : ''}><Avatar seat={room.seats[p]!} /></span>
            <span className="nm">{room.seats[p]!.name}<small>Rounds: {hist.map((r) => r[p]).join(' · ')}</small></span><SaidBy seat={p} said={api.said} />
            <span className="num tot">{s}</span>
          </div>
        ))}
      </div>
    </div>
    <ReactionRow api={api} />
    {room.host === game.me
      ? <div className="foot split"><button className="btn" onClick={() => api.send({ type: 'lobby' })}>Lobby</button><button className="btn go" onClick={() => api.send({ type: 'start' })}>Play again</button></div>
      : <div className="foot"><button className="btn" disabled>Waiting for {room.seats[room.host]!.name}</button></div>}
    <Confetti />
  </>;
}

const Confetti = () => {
  const [bits] = useState(() => Array.from({ length: 24 }, (_, i): CSSProperties => ({
    left: `${Math.random() * 100}vw`, animationDelay: `${Math.random() * 0.5}s`, background: i % 3 ? 'var(--gold)' : '#ffe58a',
  })));
  return bits.map((style, i) => <i key={i} className="conf" style={style} />);
};
