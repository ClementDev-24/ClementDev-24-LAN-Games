/* Crazy Eights — match the card on top by suit or rank; eights are wild.
 *
 *  - Two to six players. Seven cards each with up to four players, five with
 *    more. One card starts the discard pile (never an eight).
 *  - On your turn play a card of the same suit or rank as the top card, or an
 *    eight at any time and name the suit that must follow.
 *  - Cannot or would rather not? Draw one. You may then play any card you
 *    can, or pass. An empty stock is made again from the discards.
 *  - The first to empty their hand takes the round and scores what is left in
 *    everyone else's: an eight 50, a picture card 10, an ace 1, the rest their
 *    pips. First to 100 wins.
 */
'use strict';
const C = require('./common');
const K = require('./cards');

const TARGET = 100;

const worth = (card) => {
  const r = K.rank(card);
  if (r === '8') return 50;
  if (r === 'T' || r === 'J' || r === 'Q' || r === 'K') return 10;
  if (r === 'A') return 1;
  return Number(r);
};

function newRound(state) {
  const n = state.players.length;
  const size = n <= 4 ? 7 : 5;
  const pack = C.shuffle(K.deck());
  state.hands = state.players.map(() => K.sort(pack.splice(0, size)));
  // the first card turned up may not be an eight
  let at = pack.findIndex((c) => K.rank(c) !== '8');
  const first = pack.splice(at, 1)[0];
  state.stock = pack;
  state.discard = [first];
  state.suit = K.suit(first);
  state.drawn = false;
  state.round += 1;
  state.turn = (state.round - 1) % n;
  state.players.forEach((p) => { p.cards = state.hands[p.seat].length; });
  C.say(state, `Round ${state.round}: ${K.label(first)} turned up. ${state.players[state.turn].name} starts.`);
}

function create(seats) {
  const state = {
    game: 'crazy8', players: C.players(seats), turn: 0, round: 0,
    hands: [], stock: [], discard: [], suit: 'S', drawn: false, lastRound: null,
    log: [], over: false
  };
  state.players.forEach((p) => { p.cards = 0; p.rounds = 0; });
  newRound(state);
  return state;
}

const top = (state) => state.discard[state.discard.length - 1];

/** Which of a seat's cards may go on the pile right now. */
function playable(state, seat) {
  const t = top(state);
  return (state.hands[seat] || []).filter((c) =>
    K.rank(c) === '8' || K.suit(c) === state.suit || K.rank(c) === K.rank(t));
}

/** Turn the discards (all but the top) back into a fresh stock. */
function restock(state) {
  if (state.stock.length || state.discard.length < 2) return;
  const keep = state.discard.pop();
  state.stock = C.shuffle(state.discard);
  state.discard = [keep];
  C.say(state, 'The stock ran out — the discards are shuffled back in.');
}

const nextTurn = (state, seat) => {
  state.turn = (seat + 1) % state.players.length;
  state.drawn = false;
};

function endRound(state, winner) {
  const me = state.players[winner];
  let gained = 0;
  const left = state.players.map((p) => {
    const pts = state.hands[p.seat].reduce((n, c) => n + worth(c), 0);
    if (p.seat !== winner) gained += pts;
    return { seat: p.seat, cards: state.hands[p.seat].slice(), points: pts };
  });
  me.score += gained;
  me.rounds += 1;
  state.lastRound = { round: state.round, winner, gained, left };
  C.say(state, `${me.name} goes out and scores ${gained}.`);
  if (me.score >= TARGET) {
    state.over = true;
    state.turn = -1;
    C.say(state, `${me.name} reaches ${TARGET}.`);
    return;
  }
  newRound(state);
}

/** Actions: { type: 'play', card, suit? } · { type: 'draw' } · { type: 'pass' } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  const type = action && action.type;
  const hand = state.hands[seat];
  const me = state.players[seat];

  if (type === 'draw') {
    if (state.drawn) return { error: 'You have already drawn — play a card or pass.' };
    restock(state);
    if (!state.stock.length) return { error: 'There is nothing left to draw — pass instead.' };
    const card = state.stock.pop();
    hand.push(card);
    state.hands[seat] = K.sort(hand);
    state.drawn = true;
    me.cards = state.hands[seat].length;
    C.say(state, `${me.name} draws a card.`);
    return { state };
  }

  if (type === 'pass') {
    restock(state);
    if (!state.drawn && state.stock.length) return { error: 'Draw a card before you pass.' };
    C.say(state, `${me.name} passes.`);
    nextTurn(state, seat);
    return { state };
  }

  if (type !== 'play') return { error: 'Unknown action.' };
  const card = String(action.card || '').toUpperCase();
  if (hand.indexOf(card) < 0) return { error: 'You do not have that card.' };
  if (playable(state, seat).indexOf(card) < 0) return { error: 'That card does not match.' };
  let suit = K.suit(card);
  if (K.rank(card) === '8') {
    suit = String(action.suit || '').toUpperCase();
    if (K.SUITS.indexOf(suit) < 0) return { error: 'Name a suit for the eight.' };
  }

  hand.splice(hand.indexOf(card), 1);
  state.discard.push(card);
  state.suit = suit;
  me.cards = hand.length;
  C.say(state, K.rank(card) === '8'
    ? `${me.name} plays the ${K.label(card)} and calls ${K.SUIT_NAMES[suit]}.`
    : `${me.name} plays the ${K.label(card)}.`);
  if (!hand.length) { endRound(state, seat); return { state }; }
  nextTurn(state, seat);
  return { state };
}

function view(state, seat) {
  const mine = seat === state.turn && !state.over;
  // nothing to draw even after the discards go back in
  const dry = !state.stock.length && state.discard.length < 2;
  return {
    game: 'crazy8', turn: state.turn, round: state.round, target: TARGET,
    top: top(state), suit: state.suit, stock: state.stock.length, drawn: state.drawn,
    yourCards: state.hands[seat] || [],
    canPlay: mine ? playable(state, seat) : [],
    canDraw: mine && !state.drawn && !dry,
    canPass: mine && (state.drawn || dry),
    lastRound: state.lastRound,
    players: C.publicPlayers(state, (p) => ({ cards: p.cards, rounds: p.rounds })),
    log: state.log.slice(-12), over: state.over
  };
}

module.exports = {
  id: 'crazy8', name: 'Crazy Eights', minPlayers: 2, maxPlayers: 6,
  create, act, view, status: C.status, worth, playable
};
