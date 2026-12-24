import { lazy, Suspense, useEffect, useState } from 'react';
import { balanceFor, MAX_PLAYERS, MIN_PLAYERS } from '@mole/engine';
import { character, COLOURS, LOOKS, NAME_MAX, randomLook, type Look, type Profile, type RoomView } from '@mole/protocol';
import { Avatar, Icon, MODES, RulesSheet, Sheet } from './ui';
import { has3D } from './device';
import { Fallback, preload3D } from './Table';
import type { RoomApi } from './useRoom';

const NAME_KEY = 'mole-name', LOOK_KEY = 'mole-look';
const Preview = lazy(() => import('./table3d/Preview'));

/** The look this phone used last time, or a surprise. */
function lastLook(): Look {
  const fresh = randomLook(Math.random);
  try {
    const old = JSON.parse(localStorage.getItem(LOOK_KEY) ?? 'null') as Look | null;
    for (const k of PARTS) if (old && Number.isInteger(old[k]) && LOOKS[k][old[k]] !== undefined) fresh[k] = old[k];
  } catch { /* A surprise it is. */ }
  return fresh;
}
const PARTS = Object.keys(LOOKS) as (keyof Look)[];
const TABS = [['colour', 'Colour'], ['skin', 'Skin'], ['hair', 'Hair'], ['beard', 'Beard'], ['hat', 'Hat'], ['glasses', 'Glasses']] as const;

function ProfileForm({ room, start, submit, label }: { room: RoomView; start: Profile; submit: (p: Profile) => void; label: string }) {
  const [name, setName] = useState(start.name);
  const [picked, setPicked] = useState(start.colour);
  const [look, setLook] = useState(start.look);
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('colour');
  const [solid, setSolid] = useState(has3D);
  const others = room.seats.filter((_, i) => i !== room.you);
  const taken = (c: string) => others.find((s) => s.colour === c);
  // Someone may take your colour while you are typing.
  const colour = taken(picked) ? COLOURS.find((c) => !taken(c)) ?? picked : picked;
  const dots = (part: 'skin' | 'tint', what: string) => (
    <div className="swatches six">
      {LOOKS[part].map((c, i) => <button key={c} type="button" className={`sw${look[part] === i ? ' on' : ''}`} style={{ background: c }}
        aria-label={`${what} ${i + 1}`} aria-pressed={look[part] === i} onClick={() => setLook({ ...look, [part]: i })} />)}
    </div>
  );
  return (
    <form className="form" onSubmit={(e) => {
      e.preventDefault();
      localStorage.setItem(NAME_KEY, name.trim());
      localStorage.setItem(LOOK_KEY, JSON.stringify(look));
      submit({ name: name.trim(), colour, look });
    }}>
      <div className="mirror">
        {solid && <Fallback onFail={() => setSolid(false)}><Suspense><Preview colour={colour} look={look} /></Suspense></Fallback>}
        <button type="button" className="btn ghost" onClick={() => setLook(randomLook(Math.random))}><Icon name="rot" />Surprise me</button>
      </div>
      <input className="field" style={{ '--pc': colour }} value={name} onChange={(e) => setName(e.target.value)} maxLength={NAME_MAX}
        placeholder="Your name" aria-label="Your name" autoComplete="off" />
      <div className="tabs" role="tablist">
        {TABS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>)}
      </div>
      <div className="choices">
      {tab === 'skin' ? dots('skin', 'Skin tone') : tab !== 'colour' ? <>
        <div className="picks">
          {LOOKS[tab].map((label, i) => <button key={label} type="button" className={look[tab] === i ? 'on' : ''} aria-pressed={look[tab] === i} onClick={() => setLook({ ...look, [tab]: i })}>{label}</button>)}
        </div>
        {(tab === 'hair' || tab === 'beard') && dots('tint', 'Hair colour')}
      </> : <div className="swatches">
        {COLOURS.map((c) => {
          const owner = taken(c);
          return (
            <button key={c} type="button" className={`sw${c === colour ? ' on' : ''}`} style={{ background: c }} disabled={!!owner}
              aria-label={owner ? `Colour taken by ${owner.name}` : 'Colour'} aria-pressed={c === colour} onClick={() => setPicked(c)}>
              {owner && [...owner.name][0]!.toUpperCase()}
            </button>
          );
        })}
      </div>}
      </div>
      <button className="btn go" disabled={!name.trim()}>{label}</button>
    </form>
  );
}

export function Join({ room, api }: { room: RoomView; api: RoomApi }) {
  const full = room.seats.length >= MAX_PLAYERS;
  const [start] = useState(() => ({ name: localStorage.getItem(NAME_KEY) ?? '', colour: COLOURS[0], look: lastLook() }));
  return (
    <div className="center scroll">
      <div className="eyebrow">Joining game {room.code}</div>
      <div className="disp">{room.playing ? 'This game has already started' : full ? 'This game is full' : 'Who are you?'}</div>
      {room.playing || full
        ? <a className="btn" href="/">Back to start</a>
        : <ProfileForm room={room} start={start} label="Join game" submit={(profile) => api.send({ type: 'join', profile })} />}
    </div>
  );
}

export function Lobby({ room, api }: { room: RoomView; api: RoomApi }) {
  const [sheet, setSheet] = useState<'me' | 'rules' | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(preload3D, []);
  const me = room.you!, hosting = room.host === me, missing = MIN_PLAYERS - room.seats.length;
  const away = room.seats.find((s) => s.away);
  const balance = balanceFor(Math.max(MIN_PLAYERS, room.seats.length), room.mode);
  const link = `${location.origin}/${room.code}`;
  const share = async () => {
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'Mole in the Mine', url: link });
      else {
        await navigator.clipboard.writeText(link);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      }
    } catch { /* The player closed the share menu, or the browser blocked it. The code is on screen anyway. */ }
  };
  const start = missing > 0 ? `Waiting for ${missing} more` : away ? `Waiting for ${away.name}` : 'Start game';

  return <>
    <div className="center scroll">
      <div className="eyebrow">Game code</div>
      <div className="code-big">{room.code}</div>
      {missing <= 0 && <span className="pill">{room.seats.length} players · {balance.moles} Mole{balance.moles > 1 ? 's' : ''} · {balance.cards} cards</span>}
      <div className="actions" style={{ width: '100%', gridTemplateColumns: hosting ? undefined : 'minmax(0,1fr)' }}>
        <button className="btn" onClick={share}><Icon name="plus" />{copied ? 'Link copied' : 'Invite'}</button>
        {hosting && <button className="btn" disabled={room.seats.length >= MAX_PLAYERS} onClick={() => api.send({ type: 'bot' })}><Icon name="bot" />Add a bot</button>}
      </div>
      <div className="seats">
        {room.seats.map((s, i) => (
          <div key={s.colour} className="seat">
            <Avatar seat={s} />
            <span className="n">{s.name}{s.bot && <small>{character(s.name)?.about}</small>}</span>
            {(s.away || s.bot || i === room.host) && <span className="tag">{s.away ? 'Away' : s.bot ? 'Bot' : 'Host'}</span>}
            {i === me && <button className="btn ghost" style={{ width: 'auto', padding: '0 12px' }} onClick={() => setSheet('me')}>Change</button>}
            {hosting && i !== me && <button className="ib" aria-label={`Remove ${s.name}`} onClick={() => api.send({ type: 'remove', seat: i })}><Icon name="x" /></button>}
          </div>
        ))}
        {Array.from({ length: Math.max(0, missing) }, (_, i) => <div key={i} className="seat empty">Empty seat</div>)}
      </div>
      <div className="modes">
        <div className="seg">
          {MODES.map(([k, label]) => (
            <button key={k} className={room.mode === k ? 'on' : ''} disabled={!hosting} onClick={() => api.send({ type: 'mode', mode: k })}>{label}</button>
          ))}
        </div>
        <div className="sub">{MODES.find(([k]) => k === room.mode)![2]}</div>
      </div>
    </div>
    <div className="foot split">
      <button className="btn" onClick={() => setSheet('rules')}>How to play</button>
      {hosting
        ? <button className="btn go" disabled={start !== 'Start game'} onClick={() => api.send({ type: 'start' })}>{start}</button>
        : <button className="btn" disabled>{start === 'Start game' ? `${room.seats[room.host]!.name} starts the game` : start}</button>}
    </div>
    {sheet === 'rules' && <RulesSheet onClose={() => setSheet(null)} />}
    {sheet === 'me' && (
      <Sheet onClose={() => setSheet(null)}>
        <h2>Your character</h2>
        <ProfileForm room={room} start={room.seats[me]!} label="Save" submit={(profile) => { api.send({ type: 'profile', profile }); setSheet(null); }} />
        <button className="btn ghost" onClick={() => { api.send({ type: 'leave' }); setSheet(null); }}>Leave game</button>
      </Sheet>
    )}
  </>;
}
