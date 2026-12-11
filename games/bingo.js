/* Bingo — numbers are called, you cross them off, lines score.
 *
 *  - Everyone gets their own five by five card with a free middle square.
 *  - A number is called every few seconds. Tap it on your card to cross it
 *    off; you can only cross off what has actually been called.
 *  - Each completed line — across, down or corner to corner — scores ten.
 *  - A full card scores fifty and ends the game there and then.
 */
'use strict';
const C = require('./common');

const DRAW_MS = 3400, CALLS = 54, LINE = 10, HOUSE = 50;
const COLS = [[1, 15], [16, 30], [31, 45], [46, 60], [61, 75]];
const HEADS = ['B', 'I', 'N', 'G', 'O'];

/** Five columns, five numbers each from that column's range, middle free. */
function card() {
  const grid = [];
  COLS.forEach(([lo, hi], col) => {
    const pool = [];
    for (let n = lo; n <= hi; n++) pool.push(n);
    const picked = C.shuffle(pool).slice(0, 5);
    picked.forEach((n, row) => { grid[row * 5 + col] = col === 2 && row === 2 ? 0 : n; });
  });
  return grid;
}

const LINES = (() => {
  const out = [];
  for (let r = 0; r < 5; r++) out.push([0, 1, 2, 3, 4].map((c) => r * 5 + c));
  for (let c = 0; c < 5; c++) out.push([0, 1, 2, 3, 4].map((r) => r * 5 + c));
  out.push([0, 6, 12, 18, 24]);
  out.push([4, 8, 12, 16, 20]);
  return out;
})();

function create(seats) {
  const pool = [];
  for (let n = 1; n <= 75; n++) pool.push(n);
  const state = {
    game: 'bingo', players: C.players(seats), turn: -1,
    bag: C.shuffle(pool), drawn: [], called: null,
    phase: 'countdown', until: Date.now() + 3000, log: [], over: false
  };
  state.players.forEach((p) => {
    p.card = card();
    p.marked = p.card.map((n) => n === 0);          // the free square starts crossed off
    p.lines = [];
    p.house = false;
  });
  return state;
}

function callNext(state, now) {
  const n = state.bag.pop();
  state.called = n;
  state.drawn.push(n);
  state.until = now + DRAW_MS;
  C.say(state, `${HEADS[COLS.findIndex(([lo, hi]) => n >= lo && n <= hi)]}-${n}.`);
}

function tick(state, now) {
  if (state.over) return null;
  if (state.phase === 'countdown') {
    if (now < state.until) return null;
    state.phase = 'play';
    callNext(state, now);
    return 'state';
  }
  if (now < state.until) return null;
  if (state.drawn.length >= CALLS || !state.bag.length) {
    state.over = true;
    state.phase = 'over';
    C.say(state, 'That is the last call.');
    return 'state';
  }
  callNext(state, now);
  return 'state';
}

/** Score any line that has just been completed. */
function check(state, player) {
  let gained = 0;
  LINES.forEach((line, i) => {
    if (player.lines.indexOf(i) >= 0) return;
    if (!line.every((at) => player.marked[at])) return;
    player.lines.push(i);
    gained += LINE;
  });
  if (!player.house && player.marked.every(Boolean)) {
    player.house = true;
    gained += HOUSE;
  }
  if (gained) {
    player.score += gained;
    C.say(state, player.house
      ? `${player.name} has a full card — bingo!`
      : `${player.name} completes a line (+${gained}).`);
  }
  return gained;
}

/** Actions: { type: 'mark', n } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (state.phase !== 'play') return { error: 'Wait for the first call.' };
  const me = state.players[seat];
  if (!me) return { error: 'Spectators have no card.' };
  const n = Number(action && action.n);
  if (!Number.isInteger(n)) return { error: 'Tap a number.' };
  const at = me.card.indexOf(n);
  if (at < 0) return { error: 'That number is not on your card.' };
  if (me.marked[at]) return { error: 'Already crossed off.' };
  if (state.drawn.indexOf(n) < 0) return { error: 'That number has not been called.' };

  me.marked[at] = true;
  check(state, me);
  if (me.house) {
    state.over = true;
    state.phase = 'over';
  }
  return { state };
}

const view = (state, seat) => {
  const me = state.players[seat];
  return {
    game: 'bingo', heads: HEADS, turn: -1, called: state.called,
    drawn: state.drawn, calls: CALLS, drawMs: DRAW_MS, endsIn: C.left(state),
    phase: state.phase,
    card: me ? me.card : null,
    marked: me ? me.marked : null,
    yourLines: me ? me.lines.length : 0,
    players: C.publicPlayers(state, (p) => ({ lines: p.lines.length, house: p.house })),
    log: state.log.slice(-12), over: state.over
  };
};

module.exports = {
  id: 'bingo', name: 'Bingo', minPlayers: 2, maxPlayers: 12,
  tickMs: 300, create, act, tick, view, status: C.status
};
