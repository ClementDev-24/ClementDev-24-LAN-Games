/* Mancala — sow seeds around the board and gather the most in your store.
 *
 *  - Six pits a side, four seeds in each, and a store at your right-hand end.
 *  - Lift every seed from one of your pits and drop them one by one going
 *    anticlockwise, into your own store but never the other player's.
 *  - Last seed in your store: go again.
 *  - Last seed in an empty pit of your own: take it, and everything facing it.
 *  - When one side is bare the other sweeps their pits into their store, and
 *    the fuller store wins.
 */
'use strict';
const C = require('./common');

const PITS = 6, SEEDS = 4;
const STORE = [PITS, PITS * 2 + 1];                  // 6 and 13
const mine = (seat, i) => (seat === 0 ? i >= 0 && i < PITS : i > PITS && i < STORE[1]);
const facing = (i) => PITS * 2 - i;                  // the pit across the board

function create(seats) {
  const board = [];
  for (let i = 0; i < STORE[1] + 1; i++) board.push(STORE.indexOf(i) >= 0 ? 0 : SEEDS);
  const state = {
    game: 'mancala', players: C.players(seats), turn: 0, board,
    last: null, took: null, again: false, log: [], over: false
  };
  return state;
}

const sideEmpty = (state, seat) => {
  for (let i = 0; i < STORE[1] + 1; i++) if (mine(seat, i) && state.board[i]) return false;
  return true;
};

function tally(state) {
  state.players.forEach((p) => { p.score = state.board[STORE[p.seat]]; });
}

/** One side is bare: the other pockets what is left and the game is counted. */
function sweep(state) {
  state.players.forEach((p) => {
    for (let i = 0; i < STORE[1] + 1; i++) {
      if (mine(p.seat, i) && state.board[i]) { state.board[STORE[p.seat]] += state.board[i]; state.board[i] = 0; }
    }
  });
  tally(state);
  state.over = true;
  state.turn = -1;
  C.say(state, 'One side is empty — the rest is swept up.');
}

/** Actions: { type: 'sow', pit } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  const pit = Number(action && action.pit);
  if (!Number.isInteger(pit) || !mine(seat, pit)) return { error: 'Pick one of your own pits.' };
  if (!state.board[pit]) return { error: 'That pit is empty.' };

  const me = state.players[seat], other = (seat + 1) % 2;
  let hand = state.board[pit], at = pit;
  state.board[pit] = 0;
  while (hand > 0) {
    at = (at + 1) % (STORE[1] + 1);
    if (at === STORE[other]) continue;               // never the other store
    state.board[at] += 1;
    hand -= 1;
  }
  state.last = { from: pit, to: at };
  state.took = null;
  state.again = false;

  if (at === STORE[seat]) {
    state.again = true;
    C.say(state, `${me.name} lands in their store and goes again.`);
  } else if (mine(seat, at) && state.board[at] === 1 && state.board[facing(at)]) {
    const taken = state.board[facing(at)] + 1;
    state.board[STORE[seat]] += taken;
    state.board[at] = 0; state.board[facing(at)] = 0;
    state.took = { pit: at, from: facing(at), seeds: taken };
    C.say(state, `${me.name} captures ${taken} seeds.`);
  }
  tally(state);

  if (sideEmpty(state, 0) || sideEmpty(state, 1)) { sweep(state); return { state }; }
  if (!state.again) state.turn = other;
  return { state };
}

const view = (state) => ({
  game: 'mancala', pits: PITS, stores: STORE, board: state.board, turn: state.turn,
  last: state.last, took: state.took, again: state.again,
  players: C.publicPlayers(state), log: state.log.slice(-12), over: state.over
});

module.exports = {
  id: 'mancala', name: 'Mancala', minPlayers: 2, maxPlayers: 2,
  create, act, view, status: C.status
};
