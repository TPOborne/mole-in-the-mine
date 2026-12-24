import { rotate, type BoardCard, type CardFace, type Edges, type GoalKind } from '@mole/engine';
import { ICON } from './icons';

/* Card art from the pass-and-play game. It returns SVG text rather than elements so that
   the 3D table can turn the same art into textures. Colours and shapes are the only inputs. */

export const mix = (a: string, b: string, t: number) =>
  '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * t + parseInt(b.slice(i, i + 2), 16) * (1 - t)).toString(16).padStart(2, '0')).join('');

const PATH = '#fbf3e4';
/** Cards are drawn upright (40 × 56), then turned a quarter clockwise into 56 × 40. */
const wrap = (frame: string, inner: string, over: string) =>
  `<svg viewBox="0 0 56 40"><rect width="56" height="40" rx="4" fill="${frame}"/><g transform="translate(56 0) rotate(90)">${inner}</g>${over}</svg>`;
const face = (fill: string) => `<rect x="2" y="2" width="36" height="52" rx="3" fill="${fill}"/>`;

const FULL = [[14, 0, 12, 28], [20, 22, 20, 12], [14, 28, 12, 28], [0, 22, 20, 12]];
const STUB = [[14, 0, 12, 16], [24, 22, 16, 12], [14, 40, 12, 16], [0, 22, 16, 12]];
const RUBBLE = [
  'M12 19H28V15.5L25.3 13.5 22.7 15.5 20 13.5 17.3 15.5 14.7 13.5 12 15.5Z',
  'M21 20V36H24.5L26.5 33.3 24.5 30.7 26.5 28 24.5 25.3 26.5 22.7 24.5 20Z',
  'M12 37H28V40.5L25.3 42.5 22.7 40.5 20 42.5 17.3 40.5 14.7 42.5 12 40.5Z',
  'M19 20V36H15.5L13.5 33.3 15.5 30.7 13.5 28 15.5 25.3 13.5 22.7 15.5 20Z',
];

function tunnels(e: Edges, dead: boolean) {
  const upright = rotate(e, 3);
  let g = '';
  upright.forEach((open, i) => {
    if (!open) return;
    const [x, y, w, h] = (dead ? STUB : FULL)[i]!;
    g += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${PATH}"/>`;
  });
  if (dead) upright.forEach((open, i) => { if (open) g += `<path d="${RUBBLE[i]}" fill="#2a211a" stroke="#0006" stroke-width=".6"/>`; });
  else g += `<rect x="14" y="22" width="12" height="12" fill="${PATH}"/>`;
  return g;
}

export const tunnelSVG = (e: Edges, dead: boolean, colour: string) =>
  wrap('#e6d5b0', face(mix(colour, '#1c1713', 0.72)) + tunnels(e, dead), '');

export function goalSVG(kind: GoalKind, e: Edges) {
  return kind === 'gold'
    ? wrap('#f5b83d', face('#1c1713') + tunnels(e, false),
        '<path d="M20 27l2.5-6h4.5l2.5 6zM27 27l2.5-7h4.5l2.5 7z" fill="#f5b83d" stroke="#7a5410" stroke-width=".8"/><path d="M23.5 22l2-5.5h5l2 5.5z" fill="#ffe58a" stroke="#7a5410" stroke-width=".8"/>')
    : wrap('#e6d5b0', face('#3a3631') + tunnels(e, false),
        '<path d="M21 24l3-6 5-2 6 3 1 5-5 3h-7z" fill="#15110e" stroke="#000" stroke-width=".8"/><path d="M25 19l3 2" stroke="#6b6560" stroke-width=".8"/>');
}

export function goalBackSVG(note?: GoalKind) {
  const dot = note ? `<circle cx="48" cy="8.5" r="4.5" fill="${note === 'gold' ? '#f5b83d' : '#9a938b'}" stroke="#efe2c4" stroke-width="1.4"/>` : '';
  const weave = '<defs><pattern id="bk" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0h6v6" fill="none" stroke="#c9952a66" stroke-width=".8"/></pattern></defs>';
  return wrap('#e6d5b0', weave + face('#2a2420') + face('url(#bk)'),
    `<circle cx="28" cy="20" r="9" fill="#c9952a" stroke="#efe2c4" stroke-width="1.2"/><text x="28" y="24.6" text-anchor="middle" font-size="13" font-weight="800" font-family="Outfit,sans-serif" fill="#3a2617">?</text>${dot}`);
}

/** @param note what this player saw there with a Map */
export function boardSVG(x: BoardCard, colours: string[], note?: GoalKind): string {
  if (x.kind === 'path') return tunnelSVG(x.e, x.dead, colours[x.p] ?? '#9aa8b6');
  if (x.kind === 'goal') return x.revealed && x.goal ? goalSVG(x.goal, x.e) : goalBackSVG(note);
  return wrap('#e6d5b0', face('#4a4038') + tunnels(x.e, false),
    '<path d="M24.5 12v16M31.5 12v16M24.5 15h7M24.5 20h7M24.5 25h7" stroke="#4a4038" stroke-width="1.8"/>');
}

const ACTION = { break: '#a8372a', fix: '#2f7d48', map: '#2f6f93', rock: '#7a5b3a' };
export function cardSVG(c: CardFace, colour: string): string {
  if (c.t === 'path') return tunnelSVG(c.e, c.dead, colour);
  const icon = (k: keyof typeof ICON, x: number, y: number, w: number) =>
    ICON[k].replace('<svg class="ic"', `<svg fill="currentColor" x="${x}" y="${y}" width="${w}" height="${w}"`);
  let s = `<svg viewBox="0 0 56 40" style="color:#f8ecd8"><rect width="56" height="40" rx="4" fill="#e6d5b0"/><rect x="2" y="2" width="52" height="36" rx="3" fill="${ACTION[c.t]}"/>`;
  if (c.t === 'break' || c.t === 'fix') {
    s += c.tools.length === 1 ? icon(c.tools[0]!, 15, 7, 26) : icon(c.tools[0]!, 5, 9, 22) + icon(c.tools[1]!, 29, 9, 22);
    s += c.t === 'break'
      ? '<path d="M12 33L44 7" stroke="#efe2c4" stroke-width="5.5" stroke-linecap="round"/><path d="M12 33L44 7" stroke="#ef5a44" stroke-width="3.2" stroke-linecap="round"/>'
      : '<circle cx="47" cy="10" r="6" fill="#43b672" stroke="#efe2c4" stroke-width="1.4"/><path d="M47 7v6M44 10h6" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>';
  } else s += icon(c.t, 15, 7, 26);
  return s + '</svg>';
}

/** The back of every playing card: brown with a gold disc, so it never looks like a goal card. */
export const cardBackSVG = () =>
  wrap('#efe2c4', '<defs><pattern id="cb" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0v6" stroke="#c9952a55" stroke-width="1.2"/></pattern></defs>' + face('#5a3a22') + face('url(#cb)'),
    '<circle cx="28" cy="20" r="6.5" fill="#c9952a" stroke="#efe2c4" stroke-width="1.4"/>');
