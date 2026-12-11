/* Liar's Dice — bid on what is under everyone's cups, and call the liars.
 *
 *  - Two to six players, five dice each, rolled in secret every round.
 *  - Bid a quantity and a face: "four 5s" says there are at least four dice
 *    showing 5 on the whole table. Ones are wild — they count as every face —
 *    so nobody bids on them.
 *  - Each bid must beat the last: more dice, or the same number of a higher
 *    face. Or call the last bid a lie.
 *  - On a call every cup is lifted. If the bid stands, the caller loses a die;
 *    if not, the bidder does. The loser opens the next round.
 *  - Lose your last die and you are out. The last player with dice wins.
 */
'use strict';
const C = require('./common');

const START = 5;
const roll = () => 1 + Math.floor(Math.random() * 6);
const live = (state) => state.players.filter((p) => p.count > 0);
const total = (state) => state.players.reduce((n, p) => n + p.count, 0);

function nextLive(state, from) {
  const n = state.players.length;
  for (let i = 1; i <= n; i++) {
    const s = (from + i) % n;
    if (state.players[s].count > 0) return s;
  }
  return -1;
}

function newRound(state, opener) {
  state.round += 1;
  state.cups = state.players.map((p) => Array.from({ length: p.count }, roll).sort((a, b) => a - b));
  state.bid = null;
  state.turn = state.players[opener].count > 0 ? opener : nextLive(state, opener);
  state.rollNo += 1;
  C.say(state, `Round ${state.round}: ${total(state)} dice on the table. ${state.players[state.turn].name} opens.`);
}

function create(seats) {
  const state = {
    game: 'liars', players: C.players(seats), turn: 0, round: 0, rollNo: 0,
    cups: [], bid: null, reveal: null, out: 0, log: [], over: false
  };
  state.players.forEach((p) => { p.count = START; p.place = null; p.calls = 0; });
  newRound(state, 0);
  return state;
}

const beats = (a, b) => !b || a.n > b.n || (a.n === b.n && a.face > b.face);
const counted = (state, face) => state.cups.reduce((n, cup) => n + cup.filter((d) => d === face || d === 1).length, 0);

/** Actions: { type: 'bid', n, face } · { type: 'call' } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  const me = state.players[seat];
  const type = action && action.type;

  if (type === 'bid') {
    const bid = { seat, n: Number(action.n), face: Number(action.face) };
    if (!Number.isInteger(bid.face) || bid.face < 2 || bid.face > 6) return { error: 'Bid on a face from 2 to 6 — ones are wild.' };
    if (!Number.isInteger(bid.n) || bid.n < 1 || bid.n > total(state)) return { error: `Bid between 1 and ${total(state)} dice.` };
    if (!beats(bid, state.bid)) return { error: 'Bid more dice, or the same number of a higher face.' };
    state.bid = bid;
    C.say(state, `${me.name} bids ${bid.n} × ${bid.face}.`);
    state.turn = nextLive(state, seat);
    return { state };
  }

  if (type !== 'call') return { error: 'Unknown action.' };
  if (!state.bid) return { error: 'There is no bid to call yet — open the bidding.' };
  const bid = state.bid;
  const found = counted(state, bid.face);
  const stands = found >= bid.n;
  const loser = stands ? seat : bid.seat;
  const bidder = state.players[bid.seat];
  me.calls += 1;
  state.reveal = {
    round: state.round, bid, caller: seat, found, stands, loser,
    cups: state.cups.map((cup) => cup.slice())
  };
  C.say(state, `${me.name} calls ${bidder.name} a liar. There ${found === 1 ? 'is' : 'are'} ${found} × ${bid.face} — ` +
    `${stands ? 'the bid stands' : 'a lie'}, ${state.players[loser].name} loses a die.`);

  const lost = state.players[loser];
  lost.count -= 1;
  if (lost.count === 0) {
    state.out += 1;
    lost.place = state.players.length - state.out + 1;
    C.say(state, `${lost.name} is out of dice.`);
  }
  const left = live(state);
  if (left.length === 1) {
    left[0].place = 1;
    left[0].score = 1;
    state.over = true;
    state.turn = -1;
    state.bid = null;
    C.say(state, `${left[0].name} is the last with dice.`);
    return { state };
  }
  newRound(state, loser);
  return { state };
}

function status(state) {
  // knocked-out players hold the place they went out in; the rest share the top
  const standings = state.players.map((p) => ({
    seat: p.seat, name: p.name, userId: p.userId,
    place: p.place || 1, score: p.count
  }));
  standings.sort((a, b) => (a.place - b.place) || (b.score - a.score));
  return { over: state.over, standings, tied: false, winnerSeat: state.over ? standings[0].seat : null };
}

const view = (state, seat) => ({
  game: 'liars', turn: state.turn, round: state.round, rollNo: state.rollNo,
  bid: state.bid, total: total(state), reveal: state.reveal,
  yourDice: (seat !== undefined && state.cups[seat]) || [],
  players: C.publicPlayers(state, (p) => ({ count: p.count, out: p.count === 0, calls: p.calls })),
  log: state.log.slice(-12), over: state.over
});

module.exports = {
  id: 'liars', name: "Liar's Dice", minPlayers: 2, maxPlayers: 6,
  create, act, view, status, beats
};
