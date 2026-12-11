/* Draughts — the English game, on the dark squares of an eight by eight board.
 *
 *  - Men step one square diagonally forward and capture by jumping forward
 *    over a neighbour onto the empty square beyond.
 *  - Captures are compulsory, and a jump that can be followed by another must
 *    be: the piece keeps going until it has no jump left.
 *  - A man reaching the far row is crowned and may then move and capture
 *    backwards too. Being crowned ends the turn, even mid-jump.
 *  - You lose when you have no pieces, or none of them can move. Sixty moves
 *    with no capture and no crowning is a draw.
 */
'use strict';
const C = require('./common');

const N = 8, QUIET_LIMIT = 60;
const MAN = [[[-1, -1], [1, -1]], [[-1, 1], [1, 1]]];      // forward, by seat
const ALL = [[-1, -1], [1, -1], [-1, 1], [1, 1]];

const idx = (x, y) => y * N + x;
const onBoard = (x, y) => x >= 0 && y >= 0 && x < N && y < N;
const at = (b, x, y) => (onBoard(x, y) ? b[idx(x, y)] : undefined);
const crownRow = (seat) => (seat === 0 ? 0 : N - 1);

function ways(piece, seat) {
  return piece.k ? ALL : MAN[seat];
}

/** Every legal move for a seat. Jumps outrank steps; a chain must continue. */
function moves(state, seat) {
  const b = state.board, jumps = [], steps = [];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const piece = at(b, x, y);
      if (!piece || piece.s !== seat) continue;
      if (state.chain !== null && state.chain !== idx(x, y)) continue;
      for (const [dx, dy] of ways(piece, seat)) {
        const nx = x + dx, ny = y + dy;
        const near = at(b, nx, ny);                  // undefined means off the board
        if (near && near.s !== seat && at(b, nx + dx, ny + dy) === null) {
          jumps.push({ from: [x, y], to: [nx + dx, ny + dy], over: [nx, ny] });
        } else if (state.chain === null && near === null) {
          steps.push({ from: [x, y], to: [nx, ny] });
        }
      }
    }
  }
  return jumps.length ? jumps : (state.chain === null ? steps : []);
}

const pieces = (state, seat) => state.board.filter((p) => p && p.s === seat).length;

function create(seats) {
  const board = new Array(N * N).fill(null);
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < N; x++) if ((x + y) % 2 === 1) board[idx(x, y)] = { s: 1, k: false };
  }
  for (let y = N - 3; y < N; y++) {
    for (let x = 0; x < N; x++) if ((x + y) % 2 === 1) board[idx(x, y)] = { s: 0, k: false };
  }
  const state = {
    game: 'checkers', players: C.players(seats), turn: 0, board,
    chain: null, last: null, quiet: 0, log: [], over: false
  };
  state.players.forEach((p) => { p.men = 12; p.kings = 0; });
  return state;
}

function tally(state) {
  state.players.forEach((p) => {
    const mine = state.board.filter((q) => q && q.s === p.seat);
    p.men = mine.length;
    p.kings = mine.filter((q) => q.k).length;
  });
}

function finish(state, text, winner) {
  state.over = true;
  state.turn = -1;
  state.chain = null;
  if (winner !== null && winner !== undefined) state.players[winner].score = 1;
  C.say(state, text);
}

/** Hand the move on, and end the game if the next player is stuck. */
function pass(state, seat) {
  const other = (seat + 1) % state.players.length;
  state.turn = other;
  state.chain = null;
  if (!pieces(state, other)) return finish(state, `${state.players[seat].name} has taken every piece.`, seat);
  if (!moves(state, other).length) {
    return finish(state, `${state.players[other].name} cannot move — ${state.players[seat].name} wins.`, seat);
  }
  if (state.quiet >= QUIET_LIMIT) {
    return finish(state, `Sixty moves with nothing taken — a draw.`, null);
  }
}

/** Actions: { type: 'move', from: [x, y], to: [x, y] } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  const from = action && action.from, to = action && action.to;
  if (!Array.isArray(from) || !Array.isArray(to)) return { error: 'Pick a piece and a square.' };

  const legal = moves(state, seat);
  const chosen = legal.find((m) =>
    m.from[0] === from[0] && m.from[1] === from[1] && m.to[0] === to[0] && m.to[1] === to[1]);
  if (!chosen) {
    return { error: legal.some((m) => m.over) ? 'You have to take.' : 'That is not a legal move.' };
  }

  const piece = state.board[idx(from[0], from[1])];
  state.board[idx(from[0], from[1])] = null;
  state.board[idx(to[0], to[1])] = piece;
  state.last = { from, to, over: chosen.over || null };
  const me = state.players[seat];

  if (chosen.over) {
    state.board[idx(chosen.over[0], chosen.over[1])] = null;
    state.quiet = 0;
  } else {
    state.quiet += 1;
  }

  let crowned = false;
  if (!piece.k && to[1] === crownRow(seat)) {
    piece.k = true;
    crowned = true;
    state.quiet = 0;
    C.say(state, `${me.name} crowns a king.`);
  }
  tally(state);

  // Still jumping? The same piece carries on, and only it may move.
  if (chosen.over && !crowned) {
    state.chain = idx(to[0], to[1]);
    if (moves(state, seat).length) return { state };
  }
  pass(state, seat);
  return { state };
}

const view = (state, seat) => ({
  game: 'checkers', n: N, board: state.board, turn: state.turn, last: state.last,
  chain: state.chain, quiet: state.quiet, quietLimit: QUIET_LIMIT,
  moves: seat === state.turn && !state.over ? moves(state, seat) : [],
  players: C.publicPlayers(state, (p) => ({ men: p.men, kings: p.kings })),
  log: state.log.slice(-12), over: state.over
});

module.exports = {
  id: 'checkers', name: 'Draughts', minPlayers: 2, maxPlayers: 2,
  create, act, view, status: C.status
};
