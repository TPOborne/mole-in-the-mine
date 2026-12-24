import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect } from 'vitest';
import { act, affectedTools, anyBroken, beginPlay, flip, fullDeck, GOALS, key, legalCells, newGame, nextRound, type Action, type GameState, type Mode } from '../src';
import { seeded } from './helpers';

/** Load the pass-and-play game's own script with a stand-in page and a seeded Math.random. */
function original(seed: number, n: number, mode: Mode) {
  const html = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');
  const script = /<script>\s*\{([\s\S]*?)\n\}\s*<\/script>/.exec(html)![1]!;
  const el = (): any => ({ style: { setProperty() {} }, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}, appendChild() {}, remove() {}, dataset: {} });
  const app = el(), math = Object.create(Math, { random: { value: seeded(seed) } });
  const page = {
    Math: math, innerWidth: 412, innerHeight: 915, navigator: {}, addEventListener() {}, requestAnimationFrame() {}, setTimeout() {},
    document: { getElementById: (id: string) => (id === 'app' ? app : null), documentElement: el(), body: el(), createElement: el },
    localStorage: { getItem: () => null, setItem() {} }, window: {} as any,
  };
  return runInNewContext(`(()=>{${script}
    render=save=()=>{}; // only the rules matter here, not the drawing
    S.mode='${mode}';S.colors=PCOL.slice(0,${n});newGame(PCOL.slice(0,${n}));
    return {get S(){return S},begin(){S.phase='turn'},end:endTurn,undo,claim,next(){startRound((S.first+1)%S.names.length)},
      pick(i,rot){S.sel=i;S.rot=rot},targets:()=>[...targets()].sort(),players:playerTargets,tapCell,tapPlayer,
      discard(){snap();finishAction(null)}}})()`, page);
}

const plain = (x: unknown) => JSON.parse(JSON.stringify(x));
const face = (c: any) => (({ id, ...rest }) => rest)(c);
function compare(o: any, s: GameState) {
  const S = plain(o.S), board = Object.fromEntries(Object.entries<any>(S.board).map(([k, x]) =>
    [k, x.kind === 'goal' ? { ...x, goal: x.goal === 'gold' ? 'gold' : 'coal' } : x]));
  const mine = Object.fromEntries(Object.entries<any>(s.board).map(([k, { curve, ...x }]) => [k, x]));
  expect(mine).toEqual(board);
  expect(s.broken).toEqual(S.broken);
  expect(s.claims).toEqual(S.claims);
  expect([s.phase, s.cur, s.round, s.scores, s.gold]).toEqual([S.phase, S.cur, S.round, S.scores, S.gold]);
  expect(s.roles.indexOf('mole')).toBe(S.roles.indexOf('sab'));
  if (s.phase === 'roundEnd') expect(s.result!.gains).toEqual(S.result.res);
  else {
    expect(s.hands.map((h) => h.map(face))).toEqual(S.hands.map((h: any[]) => h.map(face)));
    expect(s.deck.map(face)).toEqual(S.deck.map(face));
  }
}

/** Play 40 random games side by side with index.html. Each mode has its own test file, so they run in parallel. */
export function checkParity(mode: Mode) {
  const ends: Record<string, number> = {};
  for (let seed = 0; seed < 40; seed++) {
    const n = 3 + (seed % 8);
    const rng = seeded(seed), choose = seeded(seed + 999), any = <T>(a: T[]): T => a[Math.floor(choose() * a.length)]!;
    const o = original(seed, n, mode);
    let s = newGame(n, mode, rng, fullDeck(mode)).state;
    const go = (a: Action) => (s = act(s, s.cur, a, rng).state);

    for (let round = 1; round <= 3; round++) {
      s = beginPlay(s).state;
      o.begin();
      compare(o, s);
      while (s.phase === 'turn') {
        // Every playable move for every card must match, not only the one we make.
        const hand = s.hands[s.cur]!, moves: { a: Action; run: () => void; up: number }[] = [];
        hand.forEach((card, i) => {
          for (const rot of card.t === 'path' ? [0, 1] : [0]) {
            o.pick(i, rot);
            const theirs: string[] = plain(o.targets());
            let ours: string[] = [];
            if (card.t === 'path' && !anyBroken(s.broken[s.cur]!)) {
              const cells = legalCells(s.board, rot ? flip(card.e) : card.e);
              ours = cells.map(key);
              // Favour digging upwards, so that tunnels do reach the goals.
              for (const cell of cells) moves.push({ a: { type: 'dig', card: card.id, cell, flipped: !!rot }, up: 9 - cell.r, run: () => (o.pick(i, rot), o.tapCell(key(cell))) });
            } else if (card.t === 'rock') {
              ours = Object.keys(s.board).filter((k) => s.board[k]!.kind === 'path');
              for (const k of ours) {
                const [c, r] = k.split(',').map(Number);
                moves.push({ a: { type: 'rock', card: card.id, cell: { c: c!, r: r! } }, up: 0, run: () => (o.pick(i, 0), o.tapCell(k)) });
              }
            } else if (card.t === 'map') {
              ours = GOALS.map(key);
              GOALS.forEach((g, goal) => moves.push({ a: { type: 'map', card: card.id, goal }, up: 0, run: () => (o.pick(i, 0), o.tapCell(key(g))) }));
            }
            expect(ours.sort()).toEqual(theirs);
            const targets = Object.fromEntries(s.broken.map((_, q) => [q, affectedTools(card, q, s.cur, s.broken)]).filter(([, t]) => (t as string[]).length));
            expect(targets).toEqual(plain(o.players()));
            for (const q of Object.keys(targets)) moves.push({ a: { type: 'use', card: card.id, target: +q }, up: 0, run: () => (o.pick(i, 0), o.tapPlayer(+q)) });
          }
        });
        const digs = moves.filter((m) => m.up).sort((a, b) => b.up - a.up).slice(0, 3);
        const discard = () => { const i = Math.floor(choose() * hand.length); return { a: { type: 'discard', card: hand[i]!.id } as Action, up: 0, run: () => (o.pick(i, 0), o.discard()) }; };
        const move = () => (digs.length && choose() < 0.7 ? any(digs) : moves.length && choose() < 0.8 ? any(moves) : discard());

        const m = move(), claim = () => {
          const checked = Object.keys(s.known[s.cur]!);
          if (!checked.length || choose() < 0.5) return false;
          const goal = +any(checked), v = any(['gold', 'coal'] as const);
          o.claim(goal, v); go({ type: 'claim', goal, v });
          return true;
        };
        claim();
        m.run(); go(m.a);
        // Only a Map leaves something to decide. The original has an End turn button, but here turns end by themselves.
        if (s.acted && !claim()) go({ type: 'endTurn' });
        if (o.S.phase === 'turn') {
          o.end();
          if (o.S.phase === 'pass') o.begin();
        }
        compare(o, s);
      }
      ends[s.result!.why] = (ends[s.result!.why] ?? 0) + 1;
      if (round < 3) { o.next(); s = nextRound(s, rng).state; }
    }
  }
  console.log(`${mode}: 120 rounds ended by`, ends);
  expect(Object.keys(ends).sort()).toEqual(['coal', 'gold', 'out']);
}
