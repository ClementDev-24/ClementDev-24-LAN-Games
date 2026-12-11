/* Typing Race — everyone types the same sentence at once.
 *
 *  - Five sentences. Each starts after a three-second count and runs for up
 *    to a minute; everyone sees everyone else's progress as they type.
 *  - Only the correct part counts: a typo stops your bar until you fix it.
 *  - Finish first for 100, then 80, 65, 50, 40, and 30 for anyone after.
 *    Most points over the five sentences wins; words a minute are kept too.
 */
'use strict';
const C = require('./common');
const { TYPE } = require('./words');

const ROUNDS = 5, COUNT_MS = 3000, RACE_MS = 60000, REVEAL_MS = 4500;
const POINTS = [100, 80, 65, 50, 40];

function begin(state, now) {
  state.index += 1;
  if (state.index >= state.sentences.length) {
    state.over = true;
    state.phase = 'over';
    const top = [...state.players].sort((a, b) => b.score - a.score)[0];
    C.say(state, `That's the lot — ${top.name} leads with ${top.score}.`);
    return;
  }
  state.phase = 'countdown';
  state.until = now + COUNT_MS;
  state.players.forEach((p) => { p.typed = 0; p.typo = false; p.place = null; p.wpm = null; });
  state.finished = 0;
}

function create(seats) {
  const state = {
    game: 'typing', players: C.players(seats), turn: -1,
    sentences: C.shuffle(TYPE).slice(0, ROUNDS), index: -1,
    phase: 'countdown', until: 0, startedAt: 0, finished: 0, dirty: false,
    log: [], over: false
  };
  state.players.forEach((p) => { p.typed = 0; p.typo = false; p.place = null; p.wpm = null; p.bestWpm = 0; p.wins = 0; });
  begin(state, Date.now());
  return state;
}

function reveal(state, now) {
  state.phase = 'reveal';
  state.until = now + REVEAL_MS;
  const first = state.players.find((p) => p.place === 1);
  C.say(state, first ? `Sentence ${state.index + 1}: ${first.name} first at ${first.wpm} wpm.`
    : `Sentence ${state.index + 1}: nobody finished.`);
}

function tick(state, now) {
  if (state.over) return null;
  if (state.phase === 'countdown') {
    if (now < state.until) return null;
    state.phase = 'race';
    state.startedAt = now;
    state.until = now + RACE_MS;
    return 'state';
  }
  if (state.phase === 'race') {
    if (now >= state.until || state.finished >= state.players.length) { reveal(state, now); return 'state'; }
    if (state.dirty) { state.dirty = false; return 'frame'; }
    return null;
  }
  if (now >= state.until) { begin(state, now); return 'state'; }
  return null;
}

/** The text so far, many times a second. Only the correct prefix counts. */
function input(state, seat, data) {
  const p = state.players[seat];
  if (!p || state.phase !== 'race' || p.place) return null;
  const text = String((data && data.text) || '').slice(0, 400);
  const target = state.sentences[state.index];
  let n = 0;
  while (n < text.length && n < target.length && text[n] === target[n]) n++;
  p.typed = n;
  p.typo = text.length > n;
  if (text === target) {
    const now = Date.now();
    const ms = Math.max(1, now - state.startedAt);
    state.finished += 1;
    p.place = state.finished;
    p.wpm = Math.round((target.length / 5) / (ms / 60000));
    p.bestWpm = Math.max(p.bestWpm, p.wpm);
    if (p.place === 1) p.wins += 1;
    const gained = POINTS[p.place - 1] || 30;
    p.score += gained;
    C.say(state, `${p.name} finishes ${ordinal(p.place)} (+${gained}, ${p.wpm} wpm).`);
    // the clock notices everyone is done and sends the reveal to every screen
  }
  state.dirty = true;
  return null;
}

const ordinal = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd'
  : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');

const act = () => ({ error: 'Just type.' });

const frame = (state) => ({
  phase: state.phase, endsIn: C.left(state),
  progress: state.players.map((p) => ({ seat: p.seat, typed: p.typed, typo: p.typo, place: p.place, wpm: p.wpm }))
});

const view = (state) => Object.assign({
  game: 'typing', turn: -1, raceMs: RACE_MS,
  number: Math.min(state.index + 1, state.sentences.length), total: state.sentences.length,
  // nobody sees the sentence before the count ends
  sentence: state.phase === 'countdown' ? null : state.sentences[Math.min(state.index, state.sentences.length - 1)],
  length: (state.sentences[Math.min(state.index, state.sentences.length - 1)] || '').length,
  players: C.publicPlayers(state, (p) => ({ wpm: p.wpm, bestWpm: p.bestWpm, wins: p.wins, place: p.place })),
  log: state.log.slice(-12), over: state.over
}, frame(state));

module.exports = {
  id: 'typing', name: 'Typing Race', minPlayers: 2, maxPlayers: 10,
  tickMs: 100, create, act, input, tick, frame, view, status: C.status
};
