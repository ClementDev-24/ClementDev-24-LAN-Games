/* Bluff — put cards face down and say what they are. They need not be true.
 *
 *  - Three to six players. The pack is dealt out; the claim starts at aces and
 *    climbs a rank with every play.
 *  - On your turn, put one to four cards face down claiming the current rank,
 *    or call the last player a liar.
 *  - Called and lying: you take the whole pile. Called and honest: the caller
 *    takes it. Either way the pile is cleared and the claim starts again.
 *  - Empty your hand and survive the next player's chance to call, and you win.
 */
'use strict';
const C = require('./common');
const K = require('./cards');

const ORDER = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
const nextRank = (r) => ORDER[(ORDER.indexOf(r) + 1) % ORDER.length];

function create(seats) {
  const hands = K.deal(C.shuffle(K.deck()), seats.length).map((h) => K.sort(h));
  const state = {
    game: 'bluff', players: C.players(seats), turn: 0,
    hands, pile: [], rank: 'A', pending: null, reveal: null, log: [], over: false
  };
  state.players.forEach((p) => { p.cards = hands[p.seat].length; p.calls = 0; p.caught = 0; });
  C.say(state, `${state.players[0].name} starts — the claim is aces.`);
  return state;
}

const counts = (state) => state.players.forEach((p) => { p.cards = state.hands[p.seat].length; });
const nextSeat = (state, seat) => (seat + 1) % state.players.length;

/** Nobody called, so the face-down cards join the pile for good. */
function settle(state) {
  if (!state.pending) return false;
  state.pile.push(...state.pending.cards);
  const who = state.pending.seat;
  state.pending = null;
  if (!state.hands[who].length) {
    state.players[who].score = 1;
    state.over = true;
    state.turn = -1;
    C.say(state, `${state.players[who].name} is out of cards and wins.`);
    return true;
  }
  return false;
}

function takePile(state, seat, cards) {
  state.hands[seat] = K.sort(state.hands[seat].concat(cards));
  counts(state);
}

/** Actions: { type:'play', cards } · { type:'call' } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  const me = state.players[seat], kind = action && action.type;

  if (kind === 'call') {
    if (!state.pending) return { error: 'There is nothing to call yet.' };
    const liar = state.pending.seat, claimed = state.pending.rank;
    const shown = state.pending.cards;
    const honest = shown.every((c) => K.rank(c) === claimed);
    const loser = honest ? seat : liar;
    me.calls += 1;
    state.reveal = { by: seat, seat: liar, cards: shown, rank: claimed, honest, loser };
    takePile(state, loser, state.pile.concat(shown));
    state.pile = [];
    state.pending = null;
    if (!honest) state.players[liar].caught += 1;
    C.say(state, honest
      ? `${me.name} called — ${state.players[liar].name} was honest, so ${me.name} picks up ${state.hands[seat].length} cards.`
      : `${me.name} called it: ${state.players[liar].name} was bluffing and picks the pile up.`);
    state.rank = 'A';
    state.turn = honest ? liar : nextSeat(state, loser);
    // the honest player may have emptied their hand before being doubted
    if (!state.hands[liar].length && honest) {
      state.players[liar].score = 1;
      state.over = true;
      state.turn = -1;
      C.say(state, `${state.players[liar].name} is out of cards and wins.`);
    }
    return { state };
  }

  if (kind !== 'play') return { error: 'Play cards face down, or call a bluff.' };
  const cards = Array.isArray(action.cards) ? action.cards.map((c) => String(c).toUpperCase()) : [];
  if (!cards.length || cards.length > 4) return { error: 'Play one to four cards.' };
  const hand = state.hands[seat].slice();
  for (const c of cards) {
    const at = hand.indexOf(c);
    if (at < 0) return { error: 'You do not have those cards.' };
    hand.splice(at, 1);
  }

  const claimed = state.rank;
  if (settle(state)) return { state };               // the last play is safe now
  state.hands[seat] = hand;
  state.reveal = null;
  state.pending = { seat, cards, rank: claimed, n: cards.length };
  counts(state);
  C.say(state, `${me.name} plays ${cards.length} card${cards.length === 1 ? '' : 's'} as ${K.NAMES[claimed]}s.`);
  state.rank = nextRank(claimed);
  state.turn = nextSeat(state, seat);
  return { state };
}

const view = (state, seat) => ({
  game: 'bluff', turn: state.turn, rank: state.rank, pile: state.pile.length,
  pending: state.pending ? { seat: state.pending.seat, n: state.pending.n, rank: state.pending.rank } : null,
  reveal: state.reveal, names: K.NAMES,
  yourCards: state.hands[seat] || [],
  players: C.publicPlayers(state, (p) => ({ cards: p.cards, calls: p.calls, caught: p.caught })),
  log: state.log.slice(-12), over: state.over
});

module.exports = {
  id: 'bluff', name: 'Bluff', minPlayers: 3, maxPlayers: 6,
  create, act, view, status: C.status
};
