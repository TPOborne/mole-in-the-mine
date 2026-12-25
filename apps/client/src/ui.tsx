import { useEffect, type ReactNode } from 'react';
import { edges, type GameEvent, type GoalKind, type Mode, type Role, type Tool } from '@mole/engine';
import type { SeatView } from '@mole/protocol';
import { cardSVG } from './cardArt';
import { MINER, MOLE, UI } from './icons';

export const MODES: [Mode, string, string][] = [
  ['classic', 'Classic', 'The real deck of tunnels and action cards.'],
  ['calm', 'No sabotage', 'No Break or Fix cards. Just tunnels, maps and rockfalls.'],
  ['wild', 'Wild deck', 'Every card is random. Different shapes and mix each round.'],
];
export const TOOL_NAME: Record<Tool, string> = { pick: 'pickaxe', lamp: 'lantern', cart: 'cart' };
const PLACE = ['left', 'middle', 'right'];

export const buzz = (pattern: number | number[]) => void navigator.vibrate?.(pattern);

/** Puts SVG text on the page without adding a box to the layout. */
export const Svg = ({ html }: { html: string }) => <span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: html }} />;
export const Icon = ({ name }: { name: keyof typeof UI }) => <Svg html={UI[name]} />;

export const Avatar = ({ seat, className = '' }: { seat: { name: string; colour: string }; className?: string }) => (
  <span className={`av ${className}`} style={{ background: seat.colour }}>{[...seat.name.trim()][0]?.toUpperCase() ?? '?'}</span>
);

export function Sheet({ children, onClose }: { children: ReactNode; onClose?: () => void }) {
  return (
    <div className="scrim" onClick={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="sheet" role="dialog" aria-modal="true">{children}</div>
    </div>
  );
}

export function Toast({ text, onDone }: { text: string; onDone: () => void }) {
  useEffect(() => {
    const t = window.setTimeout(onDone, 2600);
    return () => window.clearTimeout(t);
  });
  return <div className="toast" role="alert">{text}</div>;
}

export const ROLE_TEXT = {
  mole: ['The Mole', 'Quietly stop the tunnel reaching the gold. Don’t get caught.'],
  miner: ['A Miner', 'Dig a tunnel to the gold with the others. Watch out for the mole.'],
} as const;
export const Portrait = ({ role }: { role: Role }) => <Svg html={role === 'mole' ? MOLE : MINER} />;

/** "Bea", "Bea and Tom" or "Bea, Tom and Ben". */
export const joined = (names: string[]) => (names.length < 2 ? names.join() : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

const list = (tools: Tool[]) => tools.map((t) => TOOL_NAME[t]).join(' and ');

/** One line of the shared story, or null for events that need no words. */
export function describe(e: GameEvent, seats: SeatView[], me: number | null): string | null {
  const who = (p: number) => (p === me ? 'You' : seats[p]!.name);
  switch (e.type) {
    case 'dig': return `${who(e.p)} ${e.dead ? 'laid a dead end' : 'dug a tunnel'}`;
    case 'rock': return `${who(e.p)} caused a rockfall`;
    case 'map': return `${who(e.p)} secretly checked the ${PLACE[e.goal]} goal`;
    case 'discard': return `${who(e.p)} discarded a card`;
    case 'claim': return `${who(e.p)} ${e.p === me ? 'claim' : 'claims'} the ${PLACE[e.goal]} goal is ${e.v}`;
    case 'use': {
      const whose = e.target === e.p ? (e.p === me ? 'your own' : 'their own') : e.target === me ? 'your' : `${seats[e.target]!.name}’s`;
      return `${who(e.p)} ${e.card === 'break' ? 'broke' : 'fixed'} ${whose} ${list(e.tools)}`;
    }
    default: return null;
  }
}

export const ClaimDot = ({ v, colour, title }: { v: GoalKind; colour: string; title?: string }) => (
  <i className={`cl ${v}`} style={{ '--pc': colour }} title={title} />
);

const LEGEND = [
  [cardSVG({ t: 'path', e: edges('NES'), dead: false }, '#f2c94c'), 'Tunnel'],
  [cardSVG({ t: 'path', e: edges('NS'), dead: true }, '#f2c94c'), 'Dead end'],
  [cardSVG({ t: 'break', tools: ['pick'] }, ''), 'Break'],
  [cardSVG({ t: 'fix', tools: ['lamp'] }, ''), 'Fix'],
] as const;

export function RulesSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet onClose={onClose}>
      <h2>How to play</h2>
      <div className="legend">{LEGEND.map(([art, label]) => <div key={label}><Svg html={art} /><span>{label}</span></div>)}</div>
      <ul>
        <li>Everyone secretly gets a role. Most players are <b>Miners</b>, but one is the <b>Mole</b>. Bigger games can have two Moles, who don’t know each other.</li>
        <li>With more players, some cards are left out, so the draw pile runs out sooner. The lobby shows how many are in play.</li>
        <li>On your turn, play one card or discard one. You then draw a new one, and your turn ends.</li>
        <li><b>Tunnels</b> must link back to the start and match every neighbour. <b>Rotate</b> turns a card upside down.</li>
        <li><b>Break</b> a player’s pickaxe, lantern or cart and they can’t dig until it’s fixed. <b>Fix</b> repairs the tools shown on the card.</li>
        <li><b>Map</b> lets you secretly check a goal card. <b>Rockfall</b> removes a tunnel.</li>
        <li>Reach the gold and the miners share it. Hit coal or run out of cards and the moles win.</li>
        <li>After a <b>Map</b> you can publicly claim gold or coal, which ends your turn. Claims might be lies.</li>
        <li>Suspicious? <b>Tap a player</b> to point at them.</li>
        <li>Three rounds, new roles each time. Most gold wins.</li>
      </ul>
      <button className="btn go" onClick={onClose}>Got it</button>
    </Sheet>
  );
}
