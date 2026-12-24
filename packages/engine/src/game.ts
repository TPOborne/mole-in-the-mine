import { affectedTools, anyBroken, canCollapse, canPlace, GOALS, key, revealGoals, START } from './board';
import { balanceFor, buildDeck, edges, flip, goldPool, handSize, shuffle } from './deck';
import type { Action, Balance, Board, BoardCard, Card, GameEvent, GameState, Mode, Rng, RoundResult } from './types';

export const ROUNDS = 3;
export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 10;
/** What each Mole gets for a win, as in Saboteur: 4 alone, 3 each for two or three. */
export const moleGold = (moles: number) => (moles === 1 ? 4 : 3);

/** Thrown when an action breaks the rules. The state passed in is never changed. */
export class RuleError extends Error {}
function check(ok: unknown, why: string): asserts ok {
  if (!ok) throw new RuleError(why);
}

export type Step = { state: GameState; events: GameEvent[] };

/** Run a change on a copy of the state, collecting the public events it causes. */
function step(state: GameState, change: (s: GameState, emit: (e: GameEvent) => void) => void): Step {
  const s = structuredClone(state), events: GameEvent[] = [];
  change(s, (e) => events.push(e));
  s.log.push(...structuredClone(events));
  return { state: s, events };
}

export function newGame(n: number, mode: Mode, rng: Rng, balance: Balance = balanceFor(n, mode)): Step {
  check(Number.isInteger(n) && n >= MIN_PLAYERS && n <= MAX_PLAYERS, 'The game needs 3 to 10 players.');
  const zeros = () => Array<number>(n).fill(0);
  const blank: GameState = {
    n, mode, balance, round: 0, phase: 'reveal', first: 0, cur: 0, ready: [], roles: [], deck: [], hands: [], broken: [],
    board: {}, known: [], claims: [], discards: 0, acted: false, undo: null, gold: goldPool(rng), scores: zeros(),
    hist: [], result: null, log: [],
  };
  const first = Math.floor(rng() * n);
  return step(blank, (s, emit) => startRound(s, first, rng, emit));
}

/** Leave the round results: on to the next round, or to the final podium. */
export function nextRound(state: GameState, rng: Rng): Step {
  check(state.phase === 'roundEnd', 'The round is still going.');
  return step(state, (s, emit) => {
    if (s.round >= ROUNDS) s.phase = 'gameEnd';
    else startRound(s, (s.first + 1) % s.n, rng, emit);
  });
}

function startRound(s: GameState, first: number, rng: Rng, emit: (e: GameEvent) => void) {
  const each = <T>(f: () => T): T[] => Array.from({ length: s.n }, f);
  s.round++;
  s.roles = each(() => 'miner');
  for (let left = s.balance.moles; left > 0; ) {
    const p = Math.floor(rng() * s.n);
    if (s.roles[p] === 'mole') continue;
    s.roles[p] = 'mole';
    left--;
  }
  // IDs are given out after the shuffle, so an ID says nothing about what the card is.
  s.deck = buildDeck(s.mode, rng).slice(0, s.balance.cards).map((c, i): Card => ({ ...c, id: `${s.round}-${i}` }));
  s.hands = each(() => s.deck.splice(0, handSize(s.n)));
  s.broken = each(() => ({ pick: false, lamp: false, cart: false }));
  const goals: Pick<Extract<BoardCard, { kind: 'goal' }>, 'goal' | 'curve'>[] =
    shuffle([{ goal: 'gold' }, { goal: 'coal', curve: 'NW' }, { goal: 'coal', curve: 'SW' }], rng);
  s.board = { [key(START)]: { kind: 'start', e: edges('NESW'), dead: false } };
  GOALS.forEach((cell, i) => {
    s.board[key(cell)] = { kind: 'goal', e: edges('NESW'), dead: false, revealed: false, ...goals[i] };
  });
  s.known = each(() => ({}));
  s.claims = [[], [], []];
  s.ready = each(() => false);
  Object.assign(s, { first, cur: first, phase: 'reveal', discards: 0, acted: false, undo: null, result: null, log: [] });
  emit({ type: 'roundStart', round: s.round, first });
}

/** Start play once everyone has seen their role, or when the server stops waiting for them. */
export function beginPlay(state: GameState): Step {
  check(state.phase === 'reveal', 'Play has already started.');
  return step(state, (s, emit) => {
    s.phase = 'turn';
    emit({ type: 'turn', p: s.cur });
  });
}

/** Finish the current turn for a player who has dropped out, discarding a random card if they had not played. */
export function skipTurn(state: GameState, rng: Rng): Step {
  check(state.phase === 'turn', 'No turn to skip.');
  return step(state, (s, emit) => {
    if (!s.acted) {
      s.hands[s.cur]!.splice(Math.floor(rng() * s.hands[s.cur]!.length), 1);
      s.discards++;
      emit({ type: 'discard', p: s.cur });
    }
    endTurn(s, rng, emit);
  });
}

/** Apply one player's action. Throws `RuleError` if it is not allowed. */
export function act(state: GameState, p: number, a: Action, rng: Rng): Step {
  check(Number.isInteger(p) && p >= 0 && p < state.n, 'Unknown player.');

  if (a.type === 'ready') {
    check(state.phase === 'reveal', 'Play has already started.');
    const done = step(state, (s) => void (s.ready[p] = true));
    return done.state.ready.every(Boolean) ? beginPlay(done.state) : done;
  }

  check(state.phase === 'turn', 'Nobody can play right now.');
  check(p === state.cur, 'It is not your turn.');

  switch (a.type) {
    case 'claim':
      check(Number.isInteger(a.goal) && state.known[p]![a.goal], 'You can only claim a goal you have checked.');
      check(a.v === 'gold' || a.v === 'coal', 'Claim gold or coal.');
      return step(state, (s, emit) => {
        s.claims[a.goal] = [...s.claims[a.goal]!.filter((c) => c.p !== p), { p, v: a.v }];
        emit({ type: 'claim', p, goal: a.goal, v: a.v });
      });
    case 'undo':
      check(state.undo, 'There is nothing to undo.');
      return step(state, (s, emit) => {
        // Only the card comes back. A claim made since then has been seen, so it stays.
        Object.assign(s, s.undo, { undo: null, acted: false });
        emit({ type: 'undo', p });
      });
    case 'endTurn':
      check(state.acted, 'Play or discard a card first.');
      return step(state, (s, emit) => endTurn(s, rng, emit));
    default:
      return playCard(state, p, a, rng);
  }
}

type CardAction = Extract<Action, { card: string }>;

function playCard(state: GameState, p: number, a: CardAction, rng: Rng): Step {
  check(!state.acted, 'You have already played a card this turn.');
  const card = state.hands[p]!.find((c) => c.id === a.card);
  check(card, 'That card is not in your hand.');

  return step(state, (s, emit) => {
    const { board, hands, broken, discards } = state;
    s.undo = structuredClone({ board, hands, broken, discards });
    s.hands[p] = s.hands[p]!.filter((c) => c.id !== a.card);
    s.acted = true;
    if (a.type !== 'dig') s.discards++;

    switch (a.type) {
      case 'dig': {
        check(card.t === 'path', 'That is not a tunnel card.');
        check(!anyBroken(s.broken[p]!), 'You can’t dig with broken tools.');
        const e = a.flipped ? flip(card.e) : card.e, cell = { c: a.cell.c, r: a.cell.r };
        check(canPlace(s.board, e, cell), 'That card doesn’t fit there.');
        s.board[key(cell)] = { kind: 'path', e, dead: card.dead, p };
        emit({ type: 'dig', p, cell, e, dead: card.dead });
        const { found, flipped } = revealGoals(s.board);
        for (const f of flipped) emit({ type: 'reveal', ...f });
        if (found) endRound(s, found, rng, emit);
        break;
      }
      case 'use': {
        check(card.t === 'break' || card.t === 'fix', 'That is not a Break or Fix card.');
        check(Number.isInteger(a.target), 'Unknown player.');
        const tools = affectedTools(card, a.target, p, s.broken);
        check(tools.length, 'That card does nothing to that player.');
        for (const t of tools) s.broken[a.target]![t] = card.t === 'break';
        emit({ type: 'use', p, target: a.target, card: card.t, cardTools: card.tools, tools });
        break;
      }
      case 'map': {
        check(card.t === 'map', 'That is not a Map card.');
        const goal = Number.isInteger(a.goal) && GOALS[a.goal] && s.board[key(GOALS[a.goal]!)];
        check(goal && goal.kind === 'goal' && !goal.revealed, 'Pick a face-down goal card.');
        s.known[p]![a.goal] = goal.goal!;
        s.undo = null;
        emit({ type: 'map', p, goal: a.goal });
        break;
      }
      case 'rock': {
        check(card.t === 'rock', 'That is not a Rockfall card.');
        const cell = { c: a.cell.c, r: a.cell.r };
        check(canCollapse(s.board, cell), 'Only tunnel cards can be collapsed.');
        delete s.board[key(cell)];
        emit({ type: 'rock', p, cell });
        break;
      }
      case 'discard':
        emit({ type: 'discard', p });
        break;
      default:
        throw new RuleError('Unknown action.');
    }
  });
}

/** Draw a replacement, then pass to the next player who still has cards. */
function endTurn(s: GameState, rng: Rng, emit: (e: GameEvent) => void) {
  const drawn = s.deck.shift();
  if (drawn) {
    s.hands[s.cur]!.push(drawn);
    emit({ type: 'draw', p: s.cur });
  }
  s.acted = false;
  s.undo = null;
  for (let i = 1; i <= s.n; i++) {
    const next = (s.cur + i) % s.n;
    if (!s.hands[next]!.length) continue;
    s.cur = next;
    emit({ type: 'turn', p: next });
    return;
  }
  endRound(s, 'out', rng, emit);
}

function endRound(s: GameState, why: RoundResult['why'], rng: Rng, emit: (e: GameEvent) => void) {
  const gains = Array<number>(s.n).fill(0), winner = why === 'gold' ? 'miners' : 'mole';
  if (winner === 'miners') {
    // Ten players can use up the 28 gold cards by round 3, so shuffle in a fresh set.
    if (s.gold.length < s.n) s.gold.push(...goldPool(rng));
    const cards = s.gold.splice(0, s.n).sort((a, b) => b - a);
    const order = gains.map((_, i) => (s.cur + i) % s.n).filter((q) => s.roles[q] === 'miner');
    cards.forEach((v, i) => (gains[order[i % order.length]!]! += v));
  } else s.roles.forEach((r, p) => { if (r === 'mole') gains[p] = moleGold(s.balance.moles); });
  gains.forEach((v, i) => (s.scores[i]! += v));
  s.hist.push(gains);
  GOALS.forEach((cell, goal) => {
    const g = s.board[key(cell)]!;
    if (g.kind !== 'goal' || g.revealed) return;
    g.revealed = true;
    if (g.goal === 'coal') g.e = edges('NW');
    emit({ type: 'reveal', goal, kind: g.goal! });
  });
  s.result = { winner, why, finder: s.cur, gains };
  s.undo = null;
  s.phase = 'roundEnd';
  emit({ type: 'roundEnd', winner });
}
