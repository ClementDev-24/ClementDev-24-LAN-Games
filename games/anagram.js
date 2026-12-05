/* Anagram race — eight scrambled words, everyone unscrambles at once.
 *
 *  - 30 seconds a word. The first to solve it scores 100, the next 70,
 *    then 50, and 30 for anyone after that.
 *  - The round ends early once everyone has it.
 */
'use strict';
const C = require('./common');
const { SPELL } = require('./words');

const ROUNDS = 8, SOLVE_MS = 30000, REVEAL_MS = 3500, POINTS = [100, 70, 50];

function scramble(word) {
  for (let i = 0; i < 20; i++) {
    const s = C.shuffle(word.split('')).join('');
    if (s !== word) return s;
  }
  return word.split('').reverse().join('');
}

function deal(state, now) {
  state.index += 1;
  if (state.index >= state.words.length) { state.over = true; state.phase = 'over'; return; }
  state.phase = 'solve';
  state.until = now + SOLVE_MS;
  state.solved = [];
  state.letters = scramble(state.words[state.index]);
}

function create(seats) {
  const state = {
    game: 'anagram', players: C.players(seats), turn: -1,
    words: C.shuffle(SPELL).slice(0, ROUNDS), index: -1,
    phase: 'solve', until: 0, solved: [], letters: '', log: [], over: false
  };
  deal(state, Date.now());
  return state;
}

function reveal(state, now) {
  state.phase = 'reveal'; state.until = now + REVEAL_MS;
  C.say(state, `Word ${state.index + 1} was "${state.words[state.index]}".`);
}

function tick(state, now) {
  if (state.over || now < state.until) return null;
  if (state.phase === 'solve') reveal(state, now);
  else deal(state, now);
  return 'state';
}

/** Actions: { type: 'guess', text } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (!action || action.type !== 'guess') return { error: 'Unknown action.' };
  if (state.phase !== 'solve') return { error: 'Wait for the next word.' };
  if (state.solved.includes(seat)) return { error: 'You already solved this one.' };
  if (C.norm(action.text) !== state.words[state.index]) return { error: 'Not that one — try again.' };

  const me = state.players[seat];
  const gained = POINTS[state.solved.length] || 30;
  me.score += gained;
  state.solved.push(seat);
  C.say(state, `${me.name} solved it (+${gained}).`);
  if (state.solved.length >= state.players.length) reveal(state, Date.now());
  return { state };
}

function view(state, seat) {
  const shown = state.phase === 'reveal' || state.over;
  const word = state.words[Math.min(state.index, state.words.length - 1)];
  return {
    game: 'anagram', phase: state.phase, turn: -1,
    number: Math.min(state.index + 1, state.words.length), total: state.words.length,
    endsIn: C.left(state), solveMs: SOLVE_MS,
    letters: state.letters,
    word: shown || (seat !== undefined && state.solved.includes(seat)) ? word : null,
    players: C.publicPlayers(state, (p) => ({ solved: state.solved.includes(p.seat) })),
    log: state.log.slice(-12), over: state.over
  };
}

module.exports = {
  id: 'anagram', name: 'Anagram Race', minPlayers: 2, maxPlayers: 10,
  tickMs: 250, create, act, tick, view, status: C.status
};
