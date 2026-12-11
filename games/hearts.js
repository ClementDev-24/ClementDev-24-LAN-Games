/* Hearts — win as few tricks as you can, and never the queen of spades.
 *
 *  - Three or four players. With three, the two of diamonds is left out so
 *    everyone holds the same number of cards.
 *  - The two of clubs leads. Follow the suit led if you can.
 *  - Hearts cannot be led until someone has had to discard one, and no heart
 *    or queen of spades may be played on the very first trick.
 *  - Each heart is one penalty point, the queen of spades thirteen. Take all
 *    twenty-six — shoot the moon — and everyone else takes them instead.
 *  - Hands are played until somebody passes fifty; the lowest score wins.
 */
'use strict';
const C = require('./common');
const K = require('./cards');

const LIMIT = 50;
const penalty = (card) => (K.suit(card) === 'H' ? 1 : card === 'QS' ? 13 : 0);
const trickPoints = (cards) => cards.reduce((n, c) => n + penalty(c), 0);

function newHand(state) {
  let pack = C.shuffle(K.deck());
  if (state.players.length === 3) pack = pack.filter((c) => c !== '2D');
  const hands = K.deal(pack, state.players.length);
  state.hands = hands.map((h) => K.sort(h));
  state.taken = state.players.map(() => 0);
  state.trick = [];
  state.lastTrick = null;
  state.broken = false;
  state.hand += 1;
  state.turn = state.hands.findIndex((h) => h.indexOf('2C') >= 0);
  state.tricks = 0;
  C.say(state, `Hand ${state.hand} — ${state.players[state.turn].name} leads with the two of clubs.`);
}

function create(seats) {
  const state = {
    game: 'hearts', players: C.players(seats), turn: 0, hand: 0,
    hands: [], trick: [], lastTrick: null, taken: [], broken: false, tricks: 0,
    log: [], over: false
  };
  state.players.forEach((p) => { p.points = 0; p.hearts = 0; });
  newHand(state);
  return state;
}

/** Which of a seat's cards may be played right now. */
function playable(state, seat) {
  const hand = state.hands[seat] || [];
  const first = state.trick.length === 0;
  const opening = state.tricks === 0;

  if (first) {
    if (opening) return hand.filter((c) => c === '2C');
    const safe = hand.filter((c) => K.suit(c) !== 'H');
    return state.broken || !safe.length ? hand : safe;         // hearts need breaking
  }
  const led = K.suit(state.trick[0].card);
  const follow = hand.filter((c) => K.suit(c) === led);
  if (follow.length) {
    if (!opening) return follow;
    const clean = follow.filter((c) => !penalty(c));
    return clean.length ? clean : follow;
  }
  if (opening) {
    const clean = hand.filter((c) => !penalty(c));
    if (clean.length) return clean;                            // no points on trick one
  }
  return hand;
}

function endHand(state) {
  const shooter = state.taken.findIndex((n) => n === 26);
  if (shooter >= 0) {
    state.players.forEach((p) => { if (p.seat !== shooter) p.points += 26; });
    C.say(state, `${state.players[shooter].name} shot the moon — everyone else takes 26.`);
  } else {
    state.players.forEach((p) => { p.points += state.taken[p.seat]; });
    C.say(state, 'Hand over: ' + state.players
      .map((p) => `${p.name} ${state.taken[p.seat]}`).join(', ') + '.');
  }
  state.players.forEach((p) => { p.score = p.points; });

  if (state.players.some((p) => p.points >= LIMIT)) {
    state.over = true;
    state.turn = -1;
    const low = Math.min(...state.players.map((p) => p.points));
    C.say(state, `Fifty passed. Lowest score is ${low}.`);
    return;
  }
  newHand(state);
}

function finishTrick(state) {
  const led = K.suit(state.trick[0].card);
  let best = state.trick[0];
  state.trick.forEach((p) => {
    if (K.suit(p.card) === led && K.value(p.card) > K.value(best.card)) best = p;
  });
  const points = trickPoints(state.trick.map((p) => p.card));
  state.taken[best.seat] += points;
  state.players[best.seat].hearts = state.taken[best.seat];
  state.lastTrick = { cards: state.trick.slice(), winner: best.seat, points };
  state.trick = [];
  state.tricks += 1;
  state.turn = best.seat;
  if (points) C.say(state, `${state.players[best.seat].name} takes the trick and ${points} point${points === 1 ? '' : 's'}.`);
  if (!state.hands[0].length) endHand(state);
}

/** Actions: { type: 'play', card } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  const card = String((action && action.card) || '').toUpperCase();
  const hand = state.hands[seat];
  if (hand.indexOf(card) < 0) return { error: 'You do not have that card.' };
  if (playable(state, seat).indexOf(card) < 0) {
    return { error: state.trick.length ? 'You have to follow suit.' : 'You cannot lead that.' };
  }

  hand.splice(hand.indexOf(card), 1);
  state.trick.push({ seat, card });
  if (K.suit(card) === 'H' && !state.broken) {
    state.broken = true;
    C.say(state, 'Hearts are broken.');
  }
  if (state.trick.length === state.players.length) finishTrick(state);
  else state.turn = (seat + 1) % state.players.length;
  return { state };
}

/* Fewest penalty points wins, so the standings run the other way from
 * every other game here. */
function status(state) {
  const sorted = [...state.players].sort((a, b) => (a.points - b.points) || (a.seat - b.seat));
  let place = 0, last = null;
  const standings = sorted.map((p, i) => {
    if (p.points !== last) { place = i + 1; last = p.points; }
    return { seat: p.seat, name: p.name, userId: p.userId, place, score: p.points };
  });
  return { over: state.over, standings, winnerSeat: state.over ? standings[0].seat : null };
}

const view = (state, seat) => ({
  game: 'hearts', turn: state.turn, hand: state.hand, limit: LIMIT,
  trick: state.trick, lastTrick: state.lastTrick, broken: state.broken, tricks: state.tricks,
  yourCards: state.hands[seat] || [],
  canPlay: seat === state.turn && !state.over ? playable(state, seat) : [],
  counts: state.hands.map((h) => h.length),
  players: C.publicPlayers(state, (p) => ({ points: p.points, taken: state.taken[p.seat] || 0 })),
  log: state.log.slice(-12), over: state.over
});

module.exports = {
  id: 'hearts', name: 'Hearts', minPlayers: 3, maxPlayers: 4,
  create, act, view, status
};
