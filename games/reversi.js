/* Reversi — place a disc so it traps a run of the other colour, and flip it.
 *
 *  - A move is only legal if it flips at least one disc.
 *  - With no legal move your turn is skipped; when neither side can move the
 *    game ends and the most discs on the board wins.
 */
'use strict';
const C = require('./common');

const N = 8;
const WAYS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

const at = (b, x, y) => (x < 0 || y < 0 || x >= N || y >= N ? undefined : b[y * N + x]);

/** Every disc a move at (x, y) would turn over. */
function gains(board, x, y, seat) {
  if (at(board, x, y) !== null) return [];
  const out = [];
  for (const [dx, dy] of WAYS) {
    const run = [];
    let cx = x + dx, cy = y + dy;
    while (at(board, cx, cy) !== undefined && at(board, cx, cy) !== null && at(board, cx, cy) !== seat) {
      run.push([cx, cy]); cx += dx; cy += dy;
    }
    if (run.length && at(board, cx, cy) === seat) out.push(...run);
  }
  return out;
}

const legal = (board, seat) => {
  const out = [];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) if (gains(board, x, y, seat).length) out.push([x, y]);
  }
  return out;
};

function count(state) {
  state.players.forEach((p) => { p.score = 0; });
  state.board.forEach((v) => { if (v !== null && state.players[v]) state.players[v].score += 1; });
}

function create(seats) {
  const board = new Array(N * N).fill(null);
  const m = N / 2;
  board[(m - 1) * N + (m - 1)] = 1; board[(m - 1) * N + m] = 0;
  board[m * N + (m - 1)] = 0; board[m * N + m] = 1;
  const state = {
    game: 'reversi', players: C.players(seats), turn: 0, board,
    last: null, flipped: [], passed: null, log: [], over: false
  };
  count(state);
  return state;
}

/** Actions: { type: 'place', x, y } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  const x = Number(action && action.x), y = Number(action && action.y);
  if (!Number.isInteger(x) || !Number.isInteger(y)) return { error: 'Pick a square.' };

  const flips = gains(state.board, x, y, seat);
  if (!flips.length) return { error: 'That square would not flip anything.' };

  state.board[y * N + x] = seat;
  flips.forEach(([fx, fy]) => { state.board[fy * N + fx] = seat; });
  state.last = [x, y];
  state.flipped = flips;
  count(state);

  const other = (seat + 1) % state.players.length;
  state.passed = null;
  if (legal(state.board, other).length) {
    state.turn = other;
  } else if (legal(state.board, seat).length) {
    state.passed = other;
    C.say(state, `${state.players[other].name} has no move and is skipped.`);
    state.turn = seat;
  } else {
    state.over = true;
    state.turn = -1;
    C.say(state, 'Neither player can move — the board is counted.');
  }
  return { state };
}

const view = (state, seat) => ({
  game: 'reversi', n: N, board: state.board, turn: state.turn,
  last: state.last, flipped: state.flipped, passed: state.passed,
  moves: seat === state.turn && !state.over ? legal(state.board, seat) : [],
  players: C.publicPlayers(state), log: state.log.slice(-12), over: state.over
});

module.exports = {
  id: 'reversi', name: 'Reversi', minPlayers: 2, maxPlayers: 2,
  create, act, view, status: C.status
};
