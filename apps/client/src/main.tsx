import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { edges } from '@mole/engine';
import { CODE_LENGTH, COLOURS, isCode } from '@mole/protocol';
import { GameEnd, RoleReveal, RoundEnd } from './Between';
import { tunnelSVG } from './cardArt';
import { Join, Lobby } from './Lobby';
import { Table } from './Table';
import { RulesSheet, Svg, Toast } from './ui';
import { useAwake } from './device';
import { useRoom } from './useRoom';
import './styles.css';

declare module 'react' {
  interface CSSProperties {
    [custom: `--${string}`]: string | number | undefined;
  }
}

const LOGO = ['NES', 'NESW', 'NSW'].map((s, i) => tunnelSVG(edges(s), false, COLOURS[i]!)).join('');

function Home() {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [rules, setRules] = useState(false);
  const create = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/rooms', { method: 'POST' });
      if (!res.ok) throw new Error();
      location.href = `/${((await res.json()) as { code: string }).code}`;
    } catch {
      setBusy(false);
      setError('Couldn’t reach the server. Try again.');
    }
  };
  return <>
    <div className="center scroll">
      <div className="logo"><Svg html={LOGO} /></div>
      <div className="hero">Mole in the Mine</div>
      <div className="sub">Dig for gold. Find the traitor. 3 to 10 players, with bots to fill the empty seats.</div>
      <div className="form">
        <button className="btn go" disabled={busy} onClick={create}>Create a game</button>
        <div className="or">or join a friend’s game</div>
        <form className="split" style={{ gridTemplateColumns: 'minmax(0,2fr) minmax(0,1fr)' }} onSubmit={(e) => { e.preventDefault(); location.href = `/${code}`; }}>
          <input className="field code" value={code} placeholder="Game code" aria-label="Game code" maxLength={CODE_LENGTH} autoComplete="off" autoCapitalize="characters"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} />
          <button className="btn" disabled={!isCode(code)}>Join</button>
        </form>
      </div>
    </div>
    <div className="foot"><button className="btn ghost" onClick={() => setRules(true)}>How to play</button></div>
    {rules && <RulesSheet onClose={() => setRules(false)} />}
    {error && <Toast text={error} onDone={() => setError('')} />}
  </>;
}

const Message = ({ title, text, action }: { title: string; text: string; action: React.ReactNode }) => (
  <div className="center"><div className="disp">{title}</div><div className="sub">{text}</div>{action}</div>
);

function Room({ code }: { code: string }) {
  const api = useRoom(code), { state, link, error } = api;
  useAwake(!!state?.game && state.game.phase !== 'gameEnd');
  if (link === 'missing') return <Message title="No game with that code" text="Check the code, or start a new game." action={<a className="btn go" href="/">Back to start</a>} />;
  if (link === 'elsewhere') return <Message title="Open in another tab" text="You’re playing this game somewhere else." action={<button className="btn go" onClick={() => location.reload()}>Play here instead</button>} />;
  if (!state) return <Message title="Joining…" text={link === 'lost' ? 'Can’t reach the game. Still trying.' : `Game ${code}`} action={null} />;

  const { room, game } = state;
  const landing = api.locked && state.events.length > 0;
  return <>
    {room.you === null ? <Join room={room} api={api} />
      : !game ? <Lobby room={room} api={api} />
      : game.phase === 'reveal' ? <RoleReveal key={game.round} room={room} game={game} api={api} />
      // Let the last card land on the table before the results.
      : game.phase === 'turn' || (game.phase === 'roundEnd' && landing) ? <Table state={state} game={game} api={api} />
      : game.phase === 'roundEnd' ? <RoundEnd state={state} game={game} api={api} />
      : <GameEnd room={room} game={game} api={api} />}
    <div className="upright"><div className="disp">Turn your phone upright</div><div className="sub">The table needs the height.</div></div>
    {link === 'lost' && <span className="pill offline">Reconnecting…</span>}
    {error && <Toast text={error.text} onDone={api.clearError} />}
  </>;
}

// The 3D table loads separately. If it has gone because the game was updated in the meantime, load
// the new version (your seat is kept), but only once, in case something else is wrong.
addEventListener('vite:preloadError', (e) => {
  if (Date.now() - Number(sessionStorage.getItem('mole-reloaded') ?? 0) < 60_000) return;
  sessionStorage.setItem('mole-reloaded', String(Date.now()));
  e.preventDefault();
  location.reload();
});

const code = location.pathname.slice(1).toUpperCase();
createRoot(document.getElementById('app')!).render(<StrictMode>{isCode(code) ? <Room code={code} /> : <Home />}</StrictMode>);
