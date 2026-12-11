/* Spades — four players in two partnerships, spades always trump.
 *
 *  - Partners sit opposite: seats 1 and 3 against seats 2 and 4.
 *  - Thirteen cards each. Everyone bids the tricks they expect to take, from
 *    nil (none at all) to thirteen; partners' bids add up to their contract.
 *  - Follow the suit led if you can. Spades cannot be led until one has been
 *    played on a trick, unless you hold nothing else.
 *  - Make the contract: ten a trick bid, and one for each trick over (a bag).
 *    Every tenth bag costs a hundred. Fall short: lose ten a trick bid.
 *    Nil made is a hundred, nil broken loses a hundred, and a nil bidder's
 *    tricks never count towards their partner's contract — only as bags.
 *  - First partnership to 300 at the end of a hand wins. Sinking to -200
 *    loses outright.
 */
'use strict';
const C = require('./common');
const K = require('./cards');

const TARGET = 300, FLOOR = -200;
const teamOf = (seat) => seat % 2;

function newHand(state) {
  const hands = K.deal(C.shuffle(K.deck()), 4);
  state.hands = hands.map((h) => K.sort(h));
  state.bids = [null, null, null, null];
  state.won = [0, 0, 0, 0];
  state.trick = [];
  state.lastTrick = null;
  state.broken = false;
  state.tricks = 0;
  state.hand += 1;
  state.dealer = (state.dealer + 1) % 4;
  state.turn = (state.dealer + 1) % 4;
  state.phase = 'bid';
  C.say(state, `Hand ${state.hand}. ${state.players[state.turn].name} bids first.`);
}

function create(seats) {
  const state = {
    game: 'spades', players: C.players(seats), turn: 0, hand: 0, dealer: -1, phase: 'bid',
    hands: [], bids: [], won: [], trick: [], lastTrick: null, broken: false, tricks: 0,
    teams: [{ points: 0, bags: 0 }, { points: 0, bags: 0 }], lastHand: null,
    log: [], over: false
  };
  state.players.forEach((p) => { p.team = teamOf(p.seat); });
  newHand(state);
  return state;
}

function playable(state, seat) {
  const hand = state.hands[seat] || [];
  if (state.trick.length) {
    const led = K.suit(state.trick[0].card);
    const follow = hand.filter((c) => K.suit(c) === led);
    return follow.length ? follow : hand;
  }
  if (state.broken) return hand;
  const other = hand.filter((c) => K.suit(c) !== 'S');
  return other.length ? other : hand;
}

/** One partnership's result for the hand just played. */
function scoreTeam(state, team) {
  const seats = [team, team + 2];
  let contract = 0, counted = 0, bags = 0, points = 0;
  const notes = [];
  seats.forEach((s) => {
    const bid = state.bids[s], took = state.won[s];
    if (bid === 0) {
      points += took === 0 ? 100 : -100;
      notes.push(`${state.players[s].name} ${took === 0 ? 'made' : 'broke'} nil`);
      bags += took;                            // a nil bidder's tricks are only ever bags
    } else {
      contract += bid;
      counted += took;
    }
  });
  if (contract > 0 && counted >= contract) {
    points += contract * 10;
    bags += counted - contract;
  } else if (contract > 0) {
    points -= contract * 10;                   // set: the tricks taken earn nothing
  }
  points += bags;                              // a point a bag
  const t = state.teams[team];
  t.bags += bags;
  let penalty = 0;
  while (t.bags >= 10) { t.bags -= 10; penalty += 100; }
  points -= penalty;
  t.points += points;
  return { team, contract, took: state.won[team] + state.won[team + 2], points, bags, penalty, notes };
}

function endHand(state) {
  const result = [scoreTeam(state, 0), scoreTeam(state, 1)];
  state.lastHand = { hand: state.hand, bids: state.bids.slice(), won: state.won.slice(), result };
  state.players.forEach((p) => { p.score = state.teams[p.team].points; });
  const names = (team) => `${state.players[team].name} & ${state.players[team + 2].name}`;
  C.say(state, result.map((r) => `${names(r.team)} ${r.points >= 0 ? '+' : ''}${r.points}` +
    (r.penalty ? ` (bag penalty ${r.penalty})` : '')).join(', ') + '.');

  const [a, b] = state.teams.map((t) => t.points);
  const done = ((a >= TARGET || b >= TARGET) && a !== b) || a <= FLOOR || b <= FLOOR;
  if (done) {
    state.over = true;
    state.turn = -1;
    state.phase = 'over';
    const win = a <= FLOOR ? 1 : b <= FLOOR ? 0 : a > b ? 0 : 1;
    state.winner = win;
    C.say(state, `${names(win)} win, ${state.teams[win].points} to ${state.teams[1 - win].points}.`);
    return;
  }
  newHand(state);
}

function finishTrick(state) {
  // the best card is the highest spade, or failing that the highest of the suit led
  let best = state.trick[0];
  state.trick.forEach((p) => {
    const s = K.suit(p.card), bs = K.suit(best.card);
    if (s === bs ? K.value(p.card) > K.value(best.card) : s === 'S') best = p;
  });
  state.won[best.seat] += 1;
  state.lastTrick = { cards: state.trick.slice(), winner: best.seat };
  state.trick = [];
  state.tricks += 1;
  state.turn = best.seat;
  if (state.tricks === 13) endHand(state);
}

/** Actions: { type: 'bid', n } · { type: 'play', card } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  const me = state.players[seat];
  const type = action && action.type;

  if (state.phase === 'bid') {
    if (type !== 'bid') return { error: 'Bid first.' };
    const n = Number(action.n);
    if (!Number.isInteger(n) || n < 0 || n > 13) return { error: 'Bid nil or one to thirteen.' };
    state.bids[seat] = n;
    C.say(state, `${me.name} bids ${n === 0 ? 'nil' : n}.`);
    state.turn = (seat + 1) % 4;
    if (state.bids.every((b) => b !== null)) {
      state.phase = 'play';
      state.turn = (state.dealer + 1) % 4;
      C.say(state, `${state.players[state.turn].name} leads.`);
    }
    return { state };
  }

  if (type !== 'play') return { error: 'Play a card.' };
  const card = String(action.card || '').toUpperCase();
  const hand = state.hands[seat];
  if (hand.indexOf(card) < 0) return { error: 'You do not have that card.' };
  if (playable(state, seat).indexOf(card) < 0) {
    return { error: state.trick.length ? 'You have to follow suit.' : 'Spades are not broken yet.' };
  }
  hand.splice(hand.indexOf(card), 1);
  state.trick.push({ seat, card });
  if (K.suit(card) === 'S' && !state.broken) {
    state.broken = true;
    C.say(state, 'Spades are broken.');
  }
  if (state.trick.length === 4) finishTrick(state);
  else state.turn = (seat + 1) % 4;
  return { state };
}

/* Partners share a place: the winning pair is first together, which is not a
 * draw. */
function status(state) {
  const order = state.over ? [state.winner, 1 - state.winner]
    : (state.teams[0].points >= state.teams[1].points ? [0, 1] : [1, 0]);
  const standings = [];
  order.forEach((team, i) => {
    [team, team + 2].filter((s) => state.players[s]).forEach((s) => {
      const p = state.players[s];
      standings.push({ seat: s, name: p.name, userId: p.userId, place: i * 2 + 1, score: state.teams[team].points });
    });
  });
  return { over: state.over, standings, tied: false, winnerSeat: state.over ? state.winner : null };
}

const view = (state, seat) => ({
  game: 'spades', turn: state.turn, phase: state.phase, hand: state.hand, target: TARGET,
  dealer: state.dealer, bids: state.bids, won: state.won,
  trick: state.trick, lastTrick: state.lastTrick, broken: state.broken, tricks: state.tricks,
  teams: state.teams, lastHand: state.lastHand,
  yourCards: state.hands[seat] || [],
  canPlay: seat === state.turn && state.phase === 'play' && !state.over ? playable(state, seat) : [],
  counts: state.hands.map((h) => h.length),
  players: C.publicPlayers(state, (p) => ({
    team: p.team, bid: state.bids[p.seat], won: state.won[p.seat] || 0
  })),
  log: state.log.slice(-12), over: state.over
});

module.exports = {
  id: 'spades', name: 'Spades', minPlayers: 4, maxPlayers: 4,
  create, act, view, status, scoreTeam
};
