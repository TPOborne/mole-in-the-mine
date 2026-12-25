import { useEffect, useRef, useState } from 'react';
import { REACT_GAP, REACTIONS, type Reaction } from '@mole/protocol';
import type { RoomApi, Said } from './useRoom';

export const FACE: Record<Reaction, string> = { laugh: '\u{1F602}', gasp: '\u{1F631}', hmm: '\u{1F914}', thumbs: '\u{1F44D}' };
const NAME: Record<Reaction, string> = { laugh: 'Laugh', gasp: 'Gasp', hmm: 'Hmm', thumbs: 'Thumbs up' };

/** A row of reactions to send. `onSent` puts away the row, where it only pops up. */
export function ReactionRow({ api, onSent, className = '' }: { api: RoomApi; onSent?: () => void; className?: string }) {
  const [resting, setResting] = useState(false), timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <div className={`reactions ${className}`} role="group" aria-label="React">
      {REACTIONS.map((kind) => (
        <button key={kind} data-react={kind} aria-label={NAME[kind]} disabled={resting} onClick={() => {
          api.send({ type: 'react', kind });
          setResting(true);
          timer.current = window.setTimeout(() => setResting(false), REACT_GAP);
          onSent?.();
        }}>{FACE[kind]}</button>
      ))}
    </div>
  );
}

/** What a player has just said, on their name plate. */
export function SaidBy({ seat, said }: { seat: number; said: Said[] }) {
  const s = said.find((x) => x.from === seat);
  return s ? <span key={s.start} className="said" role="status" aria-label={NAME[s.kind]}>{FACE[s.kind]}</span> : null;
}
