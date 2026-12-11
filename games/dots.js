/* Dots & Boxes — join two dots with a line; close a box and it is yours.
 *
 *  - Six by six boxes, so eighty-four lines to be drawn.
 *  - Closing a box scores a point and you draw again, so a good chain runs on.
 *  - The game ends when every line is drawn; the most boxes wins.
 */
'use strict';
const C = require('./common');

const R = 6, COL = 6;                       // boxes down and across
const hIndex = (x, y) => y * COL + x;       // horizontal lines: (COL) per row, R+1 rows
const vIndex = (x, y) => y * (COL + 1) + x; // vertical lines: (COL+1) per row, R rows

function create(seats) {
  return {
    game: 'dots', players: C.players(seats), turn: 0,
    h: new Array((R + 1) * COL).fill(null),
    v: new Array(R * (COL + 1)).fill(null),
    boxes: new Array(R * COL).fill(null),
    last: null, closed: [], drawn: 0, log: [], over: false
  };
}

const boxDone = (state, x, y) =>
  state.h[hIndex(x, y)] !== null && state.h[hIndex(x, y + 1)] !== null &&
  state.v[vIndex(x, y)] !== null && state.v[vIndex(x + 1, y)] !== null;

/** Actions: { type: 'line', dir: 'h' | 'v', x, y } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  const dir = action && action.dir, x = Number(action && action.x), y = Number(action && action.y);
  if (dir !== 'h' && dir !== 'v') return { error: 'Pick a line.' };
  if (!Number.isInteger(x) || !Number.isInteger(y)) return { error: 'Pick a line.' };

  const lines = dir === 'h' ? state.h : state.v;
  const wide = dir === 'h' ? COL : COL + 1;
  const tall = dir === 'h' ? R + 1 : R;
  if (x < 0 || y < 0 || x >= wide || y >= tall) return { error: 'That line is off the board.' };
  const at = dir === 'h' ? hIndex(x, y) : vIndex(x, y);
  if (lines[at] !== null) return { error: 'That line is already drawn.' };

  lines[at] = seat;
  state.drawn += 1;
  state.last = { dir, x, y };
  const me = state.players[seat];

  // only the boxes either side of the new line can have been closed by it
  const touch = dir === 'h' ? [[x, y - 1], [x, y]] : [[x - 1, y], [x, y]];
  const closed = [];
  touch.forEach(([bx, by]) => {
    if (bx < 0 || by < 0 || bx >= COL || by >= R) return;
    if (state.boxes[by * COL + bx] !== null) return;
    if (boxDone(state, bx, by)) {
      state.boxes[by * COL + bx] = seat;
      me.score += 1;
      closed.push([bx, by]);
    }
  });
  state.closed = closed;
  if (closed.length) C.say(state, `${me.name} closes ${closed.length === 2 ? 'two boxes' : 'a box'} and goes again.`);

  if (state.drawn >= state.h.length + state.v.length) {
    state.over = true;
    state.turn = -1;
    C.say(state, 'Every line is drawn.');
  } else if (!closed.length) {
    state.turn = (seat + 1) % state.players.length;
  }
  return { state };
}

const view = (state) => ({
  game: 'dots', r: R, c: COL, h: state.h, v: state.v, boxes: state.boxes,
  turn: state.turn, last: state.last, closed: state.closed,
  total: state.h.length + state.v.length, drawn: state.drawn,
  players: C.publicPlayers(state), log: state.log.slice(-12), over: state.over
});

module.exports = {
  id: 'dots', name: 'Dots & Boxes', minPlayers: 2, maxPlayers: 4,
  create, act, view, status: C.status
};
