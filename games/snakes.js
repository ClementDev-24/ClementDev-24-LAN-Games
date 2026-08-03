/* Snakes and Ladders.
 *
 * Rules implemented:
 *  - Board 1..100, everyone starts off-board at 0.
 *  - Roll a d6 and advance. Landing on a ladder foot climbs it; landing on a
 *    snake head slides down.
 *  - You must land on 100 exactly; an overshoot forfeits the move.
 *  - Rolling a 6 earns another turn, but three sixes in a row forfeits the turn
 *    (this stops a lucky streak running forever).
 */
'use strict';

const LADDERS = {
  1: 38, 4: 14, 9: 31, 21: 42, 28: 84, 36: 44, 51: 67, 71: 91, 80: 100
};
const SNAKES = {
  16: 6, 47: 26, 49: 11, 56: 53, 62: 19, 64: 60, 87: 24, 93: 73, 95: 75, 98: 78
};

const TOKEN_COLOURS = ['#e05a4c', '#4ea8de', '#6bbf59', '#e8c33d'];

function create(seats, rng) {
  return {
    game: 'snakes',
    players: seats.map((s, i) => ({
      seat: i, name: s.name, userId: s.userId,
      square: 0, colour: TOKEN_COLOURS[i % TOKEN_COLOURS.length], finished: false, place: null
    })),
    turn: 0,
    dice: null,
    sixStreak: 0,
    log: [],
    finishedCount: 0,
    over: false,
    winners: [],
    rngState: rng
  };
}

const roll = (state) => 1 + Math.floor(Math.random() * 6);

function nextTurn(state) {
  const n = state.players.length;
  let t = state.turn;
  for (let i = 0; i < n; i++) {
    t = (t + 1) % n;
    if (!state.players[t].finished) return t;
  }
  return state.turn;
}

function say(state, text) {
  state.log.push(text);
  if (state.log.length > 60) state.log = state.log.slice(-40);
}

/** Actions: { type: 'roll' } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  if (!action || action.type !== 'roll') return { error: 'Unknown action.' };

  const me = state.players[seat];
  const die = roll(state);
  state.dice = die;

  // three sixes in a row and the turn is forfeited
  state.sixStreak = die === 6 ? state.sixStreak + 1 : 0;
  if (state.sixStreak === 3) {
    say(state, `${me.name} rolled a third 6 — turn forfeited.`);
    state.sixStreak = 0;
    state.turn = nextTurn(state);
    return { state };
  }

  const target = me.square + die;
  if (target > 100) {
    say(state, `${me.name} rolled ${die} — needs exactly ${100 - me.square} to finish.`);
    state.turn = nextTurn(state);
    return { state };
  }

  me.square = target;
  let note = `${me.name} rolled ${die} → ${target}`;

  if (LADDERS[target]) {
    me.square = LADDERS[target];
    note += ` and climbed a ladder to ${me.square}`;
  } else if (SNAKES[target]) {
    me.square = SNAKES[target];
    note += ` and slid down a snake to ${me.square}`;
  }

  if (me.square === 100) {
    me.finished = true;
    state.finishedCount += 1;
    me.place = state.finishedCount;
    note += ' — home!';
    state.winners.push(me.seat);
  }
  say(state, note);

  // the game ends when only one player is still going
  const stillPlaying = state.players.filter((p) => !p.finished);
  if (stillPlaying.length <= 1) {
    stillPlaying.forEach((p) => { p.place = state.finishedCount + 1; });
    state.over = true;
    state.turn = -1;
    return { state };
  }

  if (die === 6 && !me.finished) {
    say(state, `${me.name} rolled a 6 and goes again.`);
  } else {
    state.turn = nextTurn(state);
  }
  return { state };
}

/** Everything here is public information, so every seat sees the same view. */
function view(state) {
  return {
    game: 'snakes',
    players: state.players.map((p) => ({
      seat: p.seat, name: p.name, square: p.square,
      colour: p.colour, finished: p.finished, place: p.place
    })),
    turn: state.turn,
    dice: state.dice,
    log: state.log.slice(-12),
    over: state.over,
    snakes: SNAKES,
    ladders: LADDERS
  };
}

const status = (state) => ({
  over: state.over,
  standings: [...state.players].sort((a, b) => (a.place || 99) - (b.place || 99))
    .map((p) => ({ seat: p.seat, name: p.name, userId: p.userId, place: p.place })),
  winnerSeat: state.winners.length ? state.winners[0] : null
});

module.exports = {
  id: 'snakes',
  name: 'Snakes & Ladders',
  minPlayers: 2,
  maxPlayers: 4,
  create, act, view, status,
  LADDERS, SNAKES
};
