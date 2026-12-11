/* Backgammon — race your fifteen checkers round the board and off it.
 *
 *  - Two players. The first seat (ivory) moves from the 24-point down to its
 *    home board on points 1–6; the second (charcoal) moves the other way.
 *  - Each player opens by rolling one die; the higher starts, playing both.
 *  - Move a checker by each die (doubles move four times). A point held by
 *    two or more of theirs is closed; land on a lone one — a blot — and it
 *    goes to the bar, and must come back in through your home board before
 *    any other move.
 *  - You must use both dice if you can, and the larger one if only one fits.
 *  - With all fifteen home you may bear off. First to bear off all fifteen
 *    wins: 2 points for a gammon (they bore off none), 3 for a backgammon
 *    (none off and one still on the bar or in your home board).
 */
'use strict';
const C = require('./common');

const BAR = -1;
const roll = () => 1 + Math.floor(Math.random() * 6);

// --------------------------------------------------------------- board

const own = (P, seat, i) => (seat === 0 ? Math.max(0, P.board[i]) : Math.max(0, -P.board[i]));
const theirs = (P, seat, i) => own(P, 1 - seat, i);
const isHome = (seat, i) => (seat === 0 ? i <= 5 : i >= 18);

function allHome(P, seat) {
  if (P.bar[seat]) return false;
  for (let i = 0; i < 24; i++) if (own(P, seat, i) && !isHome(seat, i)) return false;
  return true;
}

/** Where a checker leaving `from` by `die` lands: 0–23, or 'off'. */
function target(seat, from, die) {
  const dest = from === BAR ? (seat === 0 ? 24 - die : die - 1) : (seat === 0 ? from - die : from + die);
  return dest < 0 || dest > 23 ? 'off' : dest;
}

function legalOne(P, seat, from, die) {
  if (P.bar[seat] && from !== BAR) return false;
  if (from === BAR) { if (!P.bar[seat]) return false; } else if (!own(P, seat, from)) return false;
  const dest = target(seat, from, die);
  if (dest !== 'off') return theirs(P, seat, dest) < 2;
  if (!allHome(P, seat)) return false;
  const need = seat === 0 ? from + 1 : 24 - from;          // the exact die to bear this one off
  if (die === need) return true;
  // a bigger die bears off the furthest checker only
  if (seat === 0) { for (let i = from + 1; i <= 5; i++) if (own(P, seat, i)) return false; }
  else { for (let i = 18; i < from; i++) if (own(P, seat, i)) return false; }
  return true;
}

function apply(P, seat, from, die) {
  const Q = { board: P.board.slice(), bar: P.bar.slice(), off: P.off.slice() };
  const sign = seat === 0 ? 1 : -1;
  if (from === BAR) Q.bar[seat] -= 1; else Q.board[from] -= sign;
  const dest = target(seat, from, die);
  let hit = false;
  if (dest === 'off') {
    Q.off[seat] += 1;
  } else {
    if (theirs(Q, seat, dest) === 1) {
      Q.board[dest] = 0;
      Q.bar[1 - seat] += 1;
      hit = true;
    }
    Q.board[dest] += sign;
  }
  return { Q, dest, hit };
}

const key = (P, dice) => P.board.join(',') + '|' + P.bar.join(',') + '|' + P.off.join(',') + '|' + dice.join('');
const FROMS = [BAR].concat(Array.from({ length: 24 }, (_, i) => i));

/** The most dice that can be played from here, in any order. */
function maxUse(P, seat, dice, memo) {
  if (!dice.length) return 0;
  const k = key(P, dice);
  if (memo.has(k)) return memo.get(k);
  let most = 0;
  const tried = new Set();
  for (let d = 0; d < dice.length && most < dice.length; d++) {
    if (tried.has(dice[d])) continue;
    tried.add(dice[d]);
    const rest = dice.slice(0, d).concat(dice.slice(d + 1));
    for (const from of FROMS) {
      if (!legalOne(P, seat, from, dice[d])) continue;
      most = Math.max(most, 1 + maxUse(apply(P, seat, from, dice[d]).Q, seat, rest, memo));
      if (most === dice.length) break;
    }
  }
  memo.set(k, most);
  return most;
}

/** Every move that can start the longest play the dice allow. */
function legalMoves(P, seat, dice) {
  const memo = new Map();
  const total = maxUse(P, seat, dice, memo);
  if (!total) return [];
  const out = [];
  const tried = new Set();
  dice.forEach((die, d) => {
    if (tried.has(die)) return;
    tried.add(die);
    const rest = dice.slice(0, d).concat(dice.slice(d + 1));
    FROMS.forEach((from) => {
      if (!legalOne(P, seat, from, die)) return;
      if (1 + maxUse(apply(P, seat, from, die).Q, seat, rest, memo) === total) {
        out.push({ from, die, to: target(seat, from, die) });
      }
    });
  });
  // one die playable but not both: it has to be the larger, if that one fits
  if (total === 1 && dice.length === 2 && dice[0] !== dice[1]) {
    const hi = Math.max(dice[0], dice[1]);
    if (out.some((m) => m.die === hi)) return out.filter((m) => m.die === hi);
  }
  return out.sort((a, b) => a.die - b.die);
}

function pips(P, seat) {
  let n = P.bar[seat] * 25;
  for (let i = 0; i < 24; i++) n += own(P, seat, i) * (seat === 0 ? i + 1 : 24 - i);
  return n;
}

// --------------------------------------------------------------- turns

function create(seats) {
  const board = new Array(24).fill(0);
  // the usual start, seat 0 positive: 2 on the 24-point, 5 on 13, 3 on 8, 5 on 6
  [[23, 2], [12, 5], [7, 3], [5, 5]].forEach(([i, n]) => { board[i] = n; board[23 - i] = -n; });
  const state = {
    game: 'backgammon', players: C.players(seats), turn: 0,
    board, bar: [0, 0], off: [0, 0], dice: [], rolled: [], rollNo: 0,
    phase: 'move', lastMove: null, log: [], over: false
  };
  state.players[0].colour = '#f4efe2';
  state.players[1].colour = '#2b2f3a';
  let a, b;
  do { a = roll(); b = roll(); } while (a === b);
  state.turn = a > b ? 0 : 1;
  state.rolled = [a, b];
  state.dice = [a, b];
  state.rollNo = 1;
  C.say(state, `Opening roll: ${state.players[0].name} ${a}, ${state.players[1].name} ${b}. ` +
    `${state.players[state.turn].name} plays the ${Math.max(a, b)}-${Math.min(a, b)}.`);
  return state;
}

function endTurn(state) {
  state.turn = 1 - state.turn;
  state.dice = [];
  state.phase = 'roll';
}

function win(state, seat) {
  const loser = 1 - seat;
  let points = 1, kind = 'a single game';
  if (state.off[loser] === 0) {
    let deep = state.bar[loser] > 0;
    for (let i = 0; i < 24; i++) if (own(state, loser, i) && isHome(seat, i)) deep = true;
    points = deep ? 3 : 2;
    kind = deep ? 'a backgammon' : 'a gammon';
  }
  state.players[seat].score = points;
  state.over = true;
  state.turn = -1;
  state.dice = [];
  state.phase = 'over';
  C.say(state, `${state.players[seat].name} bears off the last checker — ${kind}, worth ${points}.`);
}

/** Actions: { type: 'roll' } · { type: 'move', from (-1 for the bar), die } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  const type = action && action.type;
  const me = state.players[seat];

  if (type === 'roll') {
    if (state.phase !== 'roll') return { error: 'Move your checkers first.' };
    const a = roll(), b = roll();
    state.rolled = [a, b];
    state.dice = a === b ? [a, a, a, a] : [a, b];
    state.rollNo += 1;
    state.phase = 'move';
    if (!legalMoves(state, seat, state.dice).length) {
      C.say(state, `${me.name} rolls ${a}-${b} and cannot move.`);
      endTurn(state);
    } else {
      C.say(state, `${me.name} rolls ${a}-${b}.`);
    }
    return { state };
  }

  if (type !== 'move') return { error: 'Unknown action.' };
  if (state.phase !== 'move') return { error: 'Roll the dice first.' };
  const from = Number(action.from), die = Number(action.die);
  const legal = legalMoves(state, seat, state.dice);
  if (!legal.some((m) => m.from === from && m.die === die)) {
    return { error: state.bar[seat] ? 'Bring your checker in from the bar first.' : 'That move is not allowed.' };
  }
  const { Q, dest, hit } = apply(state, seat, from, die);
  state.board = Q.board; state.bar = Q.bar; state.off = Q.off;
  state.dice.splice(state.dice.indexOf(die), 1);
  state.lastMove = { seat, from, to: dest, hit };
  if (hit) C.say(state, `${me.name} hits a blot.`);

  if (state.off[seat] === 15) { win(state, seat); return { state }; }
  if (!state.dice.length || !legalMoves(state, seat, state.dice).length) endTurn(state);
  return { state };
}

function view(state, seat) {
  const mine = seat === state.turn && state.phase === 'move' && !state.over;
  return {
    game: 'backgammon', turn: state.turn, phase: state.phase,
    board: state.board, bar: state.bar, off: state.off,
    dice: state.dice, rolled: state.rolled, rollNo: state.rollNo, lastMove: state.lastMove,
    legal: mine ? legalMoves(state, seat, state.dice) : [],
    players: C.publicPlayers(state, (p) => ({ off: state.off[p.seat], pips: pips(state, p.seat) })),
    log: state.log.slice(-12), over: state.over
  };
}

module.exports = {
  id: 'backgammon', name: 'Backgammon', minPlayers: 2, maxPlayers: 2,
  create, act, view, status: C.status, legalMoves, pips
};
