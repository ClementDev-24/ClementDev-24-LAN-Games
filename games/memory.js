/* Memory Pairs — turn two cards over; keep them if they match.
 *
 *  - Thirty-six cards, eighteen pairs, face down in a six by six square.
 *  - A pair scores a point and you go again. A miss turns both back over
 *    after a moment and the turn passes.
 *  - The most pairs when the table is clear wins.
 */
'use strict';
const C = require('./common');

const PAIRS = 18, HIDE_MS = 1300;
const FACES = [
  '🍎', '🍋', '🍇', '🍉', '🍌', '🍒', '🥑', '🌽', '🍄', '⚽', '🎲', '🎸',
  '🚀', '⚓', '🔔', '🌙', '⭐', '❄️', '🔥', '🌵', '🦊', '🐢', '🐙', '🦉'
];

function create(seats) {
  const chosen = C.shuffle(FACES).slice(0, PAIRS);
  const cards = C.shuffle(chosen.concat(chosen)).map((face, i) => ({
    id: i, face, up: false, owner: null
  }));
  const state = {
    game: 'memory', players: C.players(seats), turn: 0, cards,
    open: [], until: 0, found: 0, log: [], over: false
  };
  state.players.forEach((p) => { p.pairs = 0; p.tries = 0; });
  return state;
}

/** Hide the two cards that did not match. */
function closeUp(state) {
  state.open.forEach((id) => { if (state.cards[id].owner === null) state.cards[id].up = false; });
  state.open = [];
  state.until = 0;
}

function tick(state, now) {
  if (state.over || !state.until || now < state.until) return null;
  closeUp(state);
  state.turn = (state.turn + 1) % state.players.length;
  return 'state';
}

/** Actions: { type: 'flip', card } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  if (state.until) {                                 // tapping ahead just hurries the hide along
    closeUp(state);
    state.turn = (seat + 1) % state.players.length;
    return { state };
  }
  const id = Number(action && action.card);
  const card = state.cards[id];
  if (!card) return { error: 'Pick a card.' };
  if (card.up || card.owner !== null) return { error: 'That card is already face up.' };

  card.up = true;
  state.open.push(id);
  if (state.open.length < 2) return { state };

  const me = state.players[seat];
  me.tries += 1;
  const [a, b] = state.open.map((i) => state.cards[i]);
  if (a.face === b.face) {
    a.owner = seat; b.owner = seat;
    me.pairs += 1;
    me.score = me.pairs;
    state.found += 1;
    state.open = [];
    C.say(state, `${me.name} finds a pair of ${a.face}.`);
    if (state.found >= PAIRS) {
      state.over = true;
      state.turn = -1;
      C.say(state, 'Every pair has been found.');
    }
    return { state };
  }
  state.until = Date.now() + HIDE_MS;                // shown, then hidden by the clock
  return { state };
}

const face = (card) => (card.up || card.owner !== null ? card.face : null);

const view = (state) => ({
  game: 'memory', turn: state.turn, pairs: PAIRS, found: state.found,
  hideMs: HIDE_MS, endsIn: state.until ? Math.max(0, state.until - Date.now()) : 0,
  cards: state.cards.map((c) => ({ id: c.id, face: face(c), up: c.up, owner: c.owner })),
  players: C.publicPlayers(state, (p) => ({ pairs: p.pairs, tries: p.tries })),
  log: state.log.slice(-12), over: state.over
});

module.exports = {
  id: 'memory', name: 'Memory Pairs', minPlayers: 2, maxPlayers: 6,
  tickMs: 250, create, act, tick, view, status: C.status
};
