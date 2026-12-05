/* Bits shared by the arcade and party engines (snake, tanks, race, pool,
 * draw, quiz, anagram, hangman). */
'use strict';

const COLOURS = [
  '#e0453a', '#2f7fd6', '#3aa655', '#e8b020', '#9a55d4', '#f07a1f',
  '#16a5a5', '#e0569a', '#7a8a2c', '#6c6f7d', '#a0623a', '#3a4fc4'
];

const players = (seats, extra) => seats.map((s, i) => Object.assign({
  seat: i, name: s.name, userId: s.userId, colour: COLOURS[i % COLOURS.length], score: 0
}, extra ? extra(i) : null));

function say(state, text) {
  state.log.push(text);
  if (state.log.length > 60) state.log = state.log.slice(-40);
}

function shuffle(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Highest score first; equal scores share a place. */
function standings(state) {
  const sorted = [...state.players].sort((a, b) => (b.score - a.score) || (a.seat - b.seat));
  let place = 0, last = null;
  return sorted.map((p, i) => {
    if (p.score !== last) { place = i + 1; last = p.score; }
    return { seat: p.seat, name: p.name, userId: p.userId, place, score: p.score };
  });
}

const status = (state) => {
  const st = standings(state);
  return { over: state.over, standings: st, winnerSeat: state.over && st.length ? st[0].seat : null };
};

const publicPlayers = (state, extra) => state.players.map((p) => Object.assign(
  { seat: p.seat, name: p.name, colour: p.colour, score: p.score }, extra ? extra(p) : null));

const left = (state, now) => Math.max(0, (state.until || 0) - (now || Date.now()));

/** Lower-case letters only, so "Ice-cream " matches "ice cream". */
const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z]/g, '');

module.exports = { COLOURS, players, say, shuffle, standings, status, publicPlayers, left, norm };
