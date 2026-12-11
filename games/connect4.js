/* Connect Four — drop a disc down a column; four in a line wins.
 *
 *  - Seven columns, six rows. A disc falls to the lowest free square.
 *  - Four in a row — across, up or diagonally — ends the game.
 *  - A full board with no line is a draw.
 */
'use strict';
const C = require('./common');

const W = 7, H = 6;

const at = (board, x, y) => (x < 0 || y < 0 || x >= W || y >= H ? null : board[y * W + x]);

/** The four cells making the line through (x, y), or null. */
function lineAt(board, x, y) {
  const who = at(board, x, y);
  if (who === null) return null;
  const ways = [[1, 0], [0, 1], [1, 1], [1, -1]];
  for (const [dx, dy] of ways) {
    const cells = [[x, y]];
    for (const sign of [1, -1]) {
      for (let n = 1; n < 4; n++) {
        const cx = x + dx * n * sign, cy = y + dy * n * sign;
        if (at(board, cx, cy) !== who) break;
        cells.push([cx, cy]);
      }
    }
    if (cells.length >= 4) return cells;
  }
  return null;
}

function create(seats) {
  return {
    game: 'connect4', players: C.players(seats), turn: 0,
    board: new Array(W * H).fill(null), last: null, line: null,
    moves: 0, log: [], over: false
  };
}

/** Actions: { type: 'drop', column } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  const x = Number(action && action.column);
  if (!Number.isInteger(x) || x < 0 || x >= W) return { error: 'Pick a column.' };

  let y = -1;
  for (let row = H - 1; row >= 0; row--) if (at(state.board, x, row) === null) { y = row; break; }
  if (y < 0) return { error: 'That column is full.' };

  state.board[y * W + x] = seat;
  state.last = [x, y];
  state.moves += 1;
  const me = state.players[seat];

  const line = lineAt(state.board, x, y);
  if (line) {
    state.line = line;
    me.score = 1;
    state.over = true;
    state.turn = -1;
    C.say(state, `${me.name} connects four.`);
    return { state };
  }
  if (state.moves >= W * H) {
    state.over = true;
    state.turn = -1;
    C.say(state, 'The board is full — a draw.');
    return { state };
  }
  state.turn = (seat + 1) % state.players.length;
  return { state };
}

const view = (state) => ({
  game: 'connect4', w: W, h: H, board: state.board, turn: state.turn,
  last: state.last, line: state.line,
  players: C.publicPlayers(state), log: state.log.slice(-12), over: state.over
});

module.exports = {
  id: 'connect4', name: 'Connect Four', minPlayers: 2, maxPlayers: 2,
  create, act, view, status: C.status
};
