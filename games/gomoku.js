/* Gomoku — five in a row on a fifteen by fifteen board.
 *
 *  - Two players take turns to place a stone on any empty point; the first
 *    seat plays black and goes first.
 *  - Five or more in an unbroken line — across, down or diagonally — wins.
 *  - A full board with no line is a draw.
 */
'use strict';
const C = require('./common');

const N = 15;
const at = (board, x, y) => (x < 0 || y < 0 || x >= N || y >= N ? null : board[y * N + x]);

/** The cells of the line of five or more through (x, y), or null. */
function lineAt(board, x, y) {
  const who = at(board, x, y);
  if (who === null) return null;
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const cells = [[x, y]];
    for (const sign of [1, -1]) {
      for (let n = 1; n < N; n++) {
        const cx = x + dx * n * sign, cy = y + dy * n * sign;
        if (at(board, cx, cy) !== who) break;
        cells.push([cx, cy]);
      }
    }
    if (cells.length >= 5) return cells.sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
  }
  return null;
}

function create(seats) {
  const state = {
    game: 'gomoku', players: C.players(seats), turn: 0,
    board: new Array(N * N).fill(null), last: null, line: null, moves: 0,
    log: [], over: false
  };
  state.players[0].colour = '#22252d';
  state.players[1].colour = '#f4efe2';
  state.players.forEach((p) => { p.stones = 0; });
  C.say(state, `${state.players[0].name} plays black and goes first.`);
  return state;
}

/** Actions: { type: 'place', x, y } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  const x = Number(action && action.x), y = Number(action && action.y);
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= N || y >= N) {
    return { error: 'Pick a point on the board.' };
  }
  if (state.board[y * N + x] !== null) return { error: 'That point is taken.' };

  state.board[y * N + x] = seat;
  state.last = [x, y];
  state.moves += 1;
  const me = state.players[seat];
  me.stones += 1;

  const line = lineAt(state.board, x, y);
  if (line) {
    state.line = line;
    me.score = 1;
    state.over = true;
    state.turn = -1;
    C.say(state, `${me.name} makes ${line.length} in a row.`);
    return { state };
  }
  if (state.moves >= N * N) {
    state.over = true;
    state.turn = -1;
    C.say(state, 'The board is full — a draw.');
    return { state };
  }
  state.turn = 1 - seat;
  return { state };
}

const view = (state) => ({
  game: 'gomoku', n: N, board: state.board, turn: state.turn,
  last: state.last, line: state.line,
  players: C.publicPlayers(state, (p) => ({ stones: p.stones })),
  log: state.log.slice(-12), over: state.over
});

module.exports = {
  id: 'gomoku', name: 'Gomoku', minPlayers: 2, maxPlayers: 2,
  create, act, view, status: C.status
};
