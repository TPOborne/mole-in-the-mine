import type { CSSProperties } from 'react';
import { COLS, GOALS, key, ROWS, type Edges, type GoalKind, type PlayerView } from '@mole/engine';
import type { SeatView } from '@mole/protocol';
import { boardSVG, tunnelSVG } from './cardArt';
import { ClaimDot, Svg } from './ui';

type Props = {
  game: PlayerView;
  seats: SeatView[];
  targets?: ReadonlySet<string>;
  /** The card being placed, shown in every spot where it fits. */
  ghost?: { e: Edges; dead: boolean } | null;
  danger?: boolean;
  dropped?: string | null;
  flipped?: ReadonlySet<number>;
  onCell?: (k: string, goal: number) => void;
  style?: CSSProperties;
};

export function Board({ game, seats, targets, ghost, danger, dropped, flipped, onCell, style }: Props) {
  const colours = seats.map((s) => s.colour);
  const cells = Array.from({ length: ROWS * COLS }, (_, i) => ({ c: i % COLS, r: Math.floor(i / COLS) }));
  const over = game.phase === 'roundEnd';
  return (
    <div className="board" style={style}>
      {cells.map((cell) => {
        const k = key(cell), card = game.board[k], goal = GOALS.findIndex((g) => key(g) === k), target = targets?.has(k);
        const note: GoalKind | undefined = goal >= 0 && !over ? game.known[goal] : undefined;
        const cls = ['cell', target && (card ? 'okx' : 'ok'), dropped === k && 'drop', flipped?.has(goal) && 'reveal'].filter(Boolean).join(' ');
        return (
          <button key={k} className={cls} data-cell={k} style={{ '--rc': danger ? 'var(--red)' : 'var(--blue)' }}
            aria-label={`square ${cell.c + 1},${cell.r + 1}`} tabIndex={onCell ? undefined : -1} onClick={() => onCell?.(k, goal)}>
            {card && <Svg html={boardSVG(card, colours, note)} />}
            {!card && target && ghost && <span className="ghost"><Svg html={tunnelSVG(ghost.e, ghost.dead, colours[game.me]!)} /></span>}
            {goal >= 0 && game.claims[goal]!.length > 0 && (
              <span className={`claims${game.claims[goal]!.length > 3 ? ' many' : ''}`}>
                {game.claims[goal]!.map((c) => <ClaimDot key={c.p} v={c.v} colour={colours[c.p]!} title={`${seats[c.p]!.name} says ${c.v}`} />)}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
