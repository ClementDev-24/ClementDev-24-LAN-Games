/* Nine Men's Morris — three in a line lets you take one of theirs.
 *
 *  - First each player puts their nine men on the board, one a turn.
 *  - Then men slide along a line to a neighbouring empty point.
 *  - Making a row of three — a mill — takes one of the opponent's men. A man
 *    standing in a mill is safe while they have any that are not.
 *  - Down to three men you may jump to any empty point. Down to two, or with
 *    nothing left to move, you lose.
 */
'use strict';
const C = require('./common');

// Three nested squares, numbered along each row from the outside in.
const NEXT = [
  [1, 9], [0, 2, 4], [1, 14], [4, 10], [1, 3, 5, 7], [4, 13], [7, 11], [4, 6, 8],
  [7, 12], [0, 10, 21], [3, 9, 11, 18], [6, 10, 15], [8, 13, 17], [5, 12, 14, 20],
  [2, 13, 23], [11, 16], [15, 17, 19], [12, 16], [10, 19], [16, 18, 20, 22],
  [13, 19], [9, 22], [19, 21, 23], [14, 22]
];
const MILLS = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8], [9, 10, 11], [12, 13, 14], [15, 16, 17], [18, 19, 20], [21, 22, 23],
  [0, 9, 21], [3, 10, 18], [6, 11, 15], [1, 4, 7], [16, 19, 22], [8, 12, 17], [5, 13, 20], [2, 14, 23]
];
const POINTS = [
  [0, 0], [3, 0], [6, 0], [1, 1], [3, 1], [5, 1], [2, 2], [3, 2], [4, 2],
  [0, 3], [1, 3], [2, 3], [4, 3], [5, 3], [6, 3], [2, 4], [3, 4], [4, 4],
  [1, 5], [3, 5], [5, 5], [0, 6], [3, 6], [6, 6]
];
const MEN = 9;

const inMill = (board, at, seat) =>
  MILLS.some((m) => m.indexOf(at) >= 0 && m.every((p) => board[p] === seat));

const owned = (board, seat) => board.reduce((n, v) => n + (v === seat ? 1 : 0), 0);

/** Where a seat could move from and to, as [from, to] pairs. */
function slides(state, seat) {
  const out = [];
  const flying = state.players[seat].placed >= MEN && owned(state.board, seat) === 3;
  state.board.forEach((v, at) => {
    if (v !== seat) return;
    const to = flying ? state.board.map((_, i) => i) : NEXT[at];
    to.forEach((t) => { if (state.board[t] === null) out.push([at, t]); });
  });
  return out;
}

/** Men that may be taken: anything outside a mill, or anything at all if the
 *  opponent has nothing but mills. */
function takeable(state, seat) {
  const theirs = [];
  state.board.forEach((v, at) => { if (v === seat) theirs.push(at); });
  const open = theirs.filter((at) => !inMill(state.board, at, seat));
  return open.length ? open : theirs;
}

function create(seats) {
  const state = {
    game: 'morris', players: C.players(seats), turn: 0,
    board: new Array(24).fill(null), phase: 'place', mill: null,
    last: null, winner: null, log: [], over: false
  };
  state.players.forEach((p) => { p.placed = 0; p.left = MEN; p.taken = 0; });
  return state;
}

function finish(state, text, winner) {
  state.over = true;
  state.turn = -1;
  state.phase = 'over';
  state.winner = winner;
  C.say(state, text);
}

/* The score shown is men taken, which is not what decides the game: being
 * reduced to two men loses however many you took on the way. */
function status(state) {
  if (state.winner === null) return C.status(state);
  return {
    over: state.over,
    winnerSeat: state.winner,
    standings: [state.winner, (state.winner + 1) % 2].map((seat, i) => {
      const p = state.players[seat];
      return { seat, name: p.name, userId: p.userId, place: i + 1, score: p.score };
    })
  };
}

/** Hand over, unless the next player has lost. */
function pass(state, seat) {
  const other = (seat + 1) % 2;
  state.turn = other;
  state.phase = state.players.every((p) => p.placed >= MEN) ? 'move' : 'place';
  if (state.phase === 'move') {
    if (owned(state.board, other) < 3) return finish(state, `${state.players[other].name} is down to two men.`, seat);
    if (!slides(state, other).length) return finish(state, `${state.players[other].name} cannot move.`, seat);
  }
}

/** A mill was made: this player now takes one of the other's men. */
function awaitTake(state, seat) {
  state.phase = 'remove';
  state.mill = seat;
  C.say(state, `${state.players[seat].name} has a mill — taking a man.`);
}

/** Actions: { type:'place', at } · { type:'move', from, to } · { type:'take', at } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  const me = state.players[seat], other = (seat + 1) % 2;
  const kind = action && action.type;

  if (state.phase === 'remove') {
    if (kind !== 'take') return { error: 'Take one of their men.' };
    const at = Number(action.at);
    if (takeable(state, other).indexOf(at) < 0) return { error: 'That man cannot be taken.' };
    state.board[at] = null;
    state.players[other].left -= 1;
    me.taken += 1;
    me.score = me.taken;
    state.last = { take: at };
    state.mill = null;
    C.say(state, `${me.name} takes a man (${state.players[other].left} left).`);
    if (state.players[other].placed >= MEN && owned(state.board, other) < 3) {
      finish(state, `${state.players[other].name} is down to two men.`, seat);
      return { state };
    }
    pass(state, seat);
    return { state };
  }

  if (state.phase === 'place') {
    if (kind !== 'place') return { error: 'Place a man.' };
    const at = Number(action.at);
    if (!Number.isInteger(at) || at < 0 || at >= 24) return { error: 'Pick a point.' };
    if (state.board[at] !== null) return { error: 'That point is taken.' };
    if (me.placed >= MEN) return { error: 'All your men are on the board.' };
    state.board[at] = seat;
    me.placed += 1;
    state.last = { to: at };
    if (inMill(state.board, at, seat)) { awaitTake(state, seat); return { state }; }
    pass(state, seat);
    return { state };
  }

  if (kind !== 'move') return { error: 'Move one of your men.' };
  const from = Number(action.from), to = Number(action.to);
  const ok = slides(state, seat).some((m) => m[0] === from && m[1] === to);
  if (!ok) return { error: 'That is not a legal move.' };
  state.board[from] = null;
  state.board[to] = seat;
  state.last = { from, to };
  if (inMill(state.board, to, seat)) { awaitTake(state, seat); return { state }; }
  pass(state, seat);
  return { state };
}

const view = (state, seat) => ({
  game: 'morris', points: POINTS, next: NEXT, board: state.board,
  turn: state.turn, phase: state.phase, last: state.last, men: MEN,
  moves: seat === state.turn && state.phase === 'move' ? slides(state, seat) : [],
  canTake: seat === state.turn && state.phase === 'remove' ? takeable(state, (seat + 1) % 2) : [],
  players: C.publicPlayers(state, (p) => ({ placed: p.placed, left: p.left, taken: p.taken })),
  log: state.log.slice(-12), over: state.over
});

module.exports = {
  id: 'morris', name: "Nine Men's Morris", minPlayers: 2, maxPlayers: 2,
  create, act, view, status
};
