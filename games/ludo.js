/* Ludo.
 *
 * Board model: a 52-cell shared ring, plus a private 5-cell home column per
 * player and a final home slot.
 *
 *   token.progress = -1        in the yard (not yet on the board)
 *                    0..50     on the ring, absolute cell = (start + progress) % 52
 *                    51..55    in the home column
 *                    56        home
 *
 * Rules implemented:
 *  - A 6 is needed to bring a token out of the yard.
 *  - Landing on a lone opponent token sends it back to the yard, unless the
 *    square is safe. Safe squares are the four start cells and the four stars.
 *  - Home must be reached by exact count; a larger roll cannot be used.
 *  - A 6, a capture, or getting a token home all earn another turn. Three
 *    consecutive sixes forfeit the turn.
 *  - A player with no legal move passes automatically.
 */
'use strict';

const RING = 52;
const HOME_ENTRY = 51;        // progress 51..55 are the home column
const HOME = 56;
const TOKENS = 4;

const SEAT_INFO = [
  { colour: '#e05a4c', name: 'Red',    start: 0 },
  { colour: '#6bbf59', name: 'Green',  start: 13 },
  { colour: '#e8c33d', name: 'Yellow', start: 26 },
  { colour: '#4ea8de', name: 'Blue',   start: 39 }
];

// Start cells and the four stars are safe from capture.
const SAFE_CELLS = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

const absCell = (player, progress) =>
  progress >= 0 && progress <= 50 ? (player.start + progress) % RING : null;

function create(seats) {
  return {
    game: 'ludo',
    players: seats.map((s, i) => ({
      seat: i,
      name: s.name,
      userId: s.userId,
      colour: SEAT_INFO[i % 4].colour,
      colourName: SEAT_INFO[i % 4].name,
      start: SEAT_INFO[i % 4].start,
      tokens: Array.from({ length: TOKENS }, () => -1),
      finished: false,
      place: null
    })),
    turn: 0,
    dice: null,
    awaitingMove: false,   // a die has been rolled and a token must be chosen
    sixStreak: 0,
    finishedCount: 0,
    log: [],
    over: false,
    winners: []
  };
}

function say(state, text) {
  state.log.push(text);
  if (state.log.length > 60) state.log = state.log.slice(-40);
}

function nextTurn(state) {
  const n = state.players.length;
  let t = state.turn;
  for (let i = 0; i < n; i++) {
    t = (t + 1) % n;
    if (!state.players[t].finished) return t;
  }
  return state.turn;
}

/** Which tokens of `player` could legally move with this die? */
function legalMoves(state, seat, die) {
  const player = state.players[seat];
  const moves = [];
  player.tokens.forEach((progress, index) => {
    if (progress === HOME) return;
    if (progress === -1) {
      if (die === 6) moves.push({ index, from: -1, to: 0 });
      return;
    }
    const target = progress + die;
    if (target > HOME) return;                       // must reach home exactly
    // cannot land on your own token unless it is on a safe cell
    if (target <= 50) {
      const cell = (player.start + target) % RING;
      const ownThere = player.tokens.some((p, i) =>
        i !== index && p >= 0 && p <= 50 && (player.start + p) % RING === cell);
      if (ownThere && !SAFE_CELLS.has(cell)) return;
    }
    moves.push({ index, from: progress, to: target });
  });
  return moves;
}

/** Actions: { type:'roll' } then { type:'move', token:<index> } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  if (!action) return { error: 'Unknown action.' };

  const me = state.players[seat];

  // ---------------------------------------------------------- roll
  if (action.type === 'roll') {
    if (state.awaitingMove) return { error: 'Move a token first.' };
    const die = 1 + Math.floor(Math.random() * 6);
    state.dice = die;
    state.sixStreak = die === 6 ? state.sixStreak + 1 : 0;

    if (state.sixStreak === 3) {
      say(state, `${me.name} rolled a third 6 — turn forfeited.`);
      state.sixStreak = 0;
      state.dice = null;
      state.turn = nextTurn(state);
      return { state };
    }

    const moves = legalMoves(state, seat, die);
    if (!moves.length) {
      say(state, `${me.name} rolled ${die} but has no legal move.`);
      state.dice = null;
      if (die !== 6) state.sixStreak = 0;
      state.turn = nextTurn(state);
      return { state };
    }
    state.awaitingMove = true;
    say(state, `${me.name} rolled ${die}.`);
    return { state };
  }

  // ---------------------------------------------------------- move
  if (action.type !== 'move') return { error: 'Unknown action.' };
  if (!state.awaitingMove) return { error: 'Roll the dice first.' };

  const die = state.dice;
  const moves = legalMoves(state, seat, die);
  const chosen = moves.find((m) => m.index === Number(action.token));
  if (!chosen) return { error: 'That token cannot make this move.' };

  me.tokens[chosen.index] = chosen.to;
  let captured = false;
  let note = `${me.name} moved a token`;

  if (chosen.from === -1) {
    note = `${me.name} brought a token out.`;
  }

  // capture: any opponent token alone on this ring cell goes back to the yard
  if (chosen.to <= 50) {
    const cell = (me.start + chosen.to) % RING;
    if (!SAFE_CELLS.has(cell)) {
      state.players.forEach((other) => {
        if (other.seat === seat) return;
        other.tokens.forEach((p, i) => {
          if (p >= 0 && p <= 50 && (other.start + p) % RING === cell) {
            other.tokens[i] = -1;
            captured = true;
            note = `${me.name} captured ${other.name}'s token!`;
          }
        });
      });
    }
  }

  let reachedHome = false;
  if (chosen.to === HOME) {
    reachedHome = true;
    note = `${me.name} sent a token home.`;
    if (me.tokens.every((p) => p === HOME)) {
      me.finished = true;
      state.finishedCount += 1;
      me.place = state.finishedCount;
      state.winners.push(me.seat);
      note = `${me.name} finished in place ${me.place}!`;
    }
  }
  say(state, note);

  state.awaitingMove = false;
  state.dice = null;

  const stillPlaying = state.players.filter((p) => !p.finished);
  if (stillPlaying.length <= 1) {
    stillPlaying.forEach((p) => { p.place = state.finishedCount + 1; });
    state.over = true;
    state.turn = -1;
    return { state };
  }

  // a six, a capture or a token reaching home all earn another roll
  if ((die === 6 || captured || reachedHome) && !me.finished) {
    say(state, `${me.name} rolls again.`);
  } else {
    state.sixStreak = 0;
    state.turn = nextTurn(state);
  }
  return { state };
}

function view(state, seat) {
  return {
    game: 'ludo',
    players: state.players.map((p) => ({
      seat: p.seat, name: p.name, colour: p.colour, colourName: p.colourName,
      start: p.start, tokens: p.tokens.slice(),
      cells: p.tokens.map((t) => absCell(p, t)),
      finished: p.finished, place: p.place
    })),
    turn: state.turn,
    dice: state.dice,
    awaitingMove: state.awaitingMove,
    // only the player to move needs the move list
    moves: (seat === state.turn && state.awaitingMove && state.dice)
      ? legalMoves(state, seat, state.dice) : [],
    log: state.log.slice(-12),
    over: state.over,
    safeCells: [...SAFE_CELLS],
    ring: RING,
    homeAt: HOME
  };
}

const status = (state) => ({
  over: state.over,
  standings: [...state.players].sort((a, b) => (a.place || 99) - (b.place || 99))
    .map((p) => ({ seat: p.seat, name: p.name, userId: p.userId, place: p.place })),
  winnerSeat: state.winners.length ? state.winners[0] : null
});

module.exports = {
  id: 'ludo',
  name: 'Ludo',
  minPlayers: 2,
  maxPlayers: 4,
  create, act, view, status,
  legalMoves, SAFE_CELLS, HOME, RING
};
