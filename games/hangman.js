/* Hangman — take turns guessing letters of a shared word. Five words a game.
 *
 *  - A right letter scores 10 for each place it appears and you go again.
 *  - A wrong letter adds a stroke to the gallows and the turn passes.
 *  - You may guess the whole word instead: right scores 10 for each letter
 *    still hidden plus 20; wrong costs a stroke and the turn.
 *  - Six wrong guesses and the word is lost; nobody scores the rest of it.
 */
'use strict';
const C = require('./common');
const { SPELL } = require('./words');

const WORDS = 5, MISSES = 6;

function nextWord(state) {
  state.index += 1;
  if (state.index >= state.words.length) { state.over = true; state.turn = -1; return; }
  state.tried = []; state.misses = 0;
}

function create(seats) {
  const state = {
    game: 'hangman', players: C.players(seats), turn: 0,
    words: C.shuffle(SPELL).slice(0, WORDS), index: -1,
    tried: [], misses: 0, lastWord: null, log: [], over: false
  };
  nextWord(state);
  return state;
}

const hiddenLeft = (state) => state.words[state.index].split('').filter((ch) => !state.tried.includes(ch)).length;

function finishWord(state, text) {
  const word = state.words[state.index];
  state.lastWord = word;
  C.say(state, `${text} The word was "${word}".`);
  const last = state.turn;
  nextWord(state);
  if (!state.over) state.turn = (last + 1) % state.players.length;
}

function miss(state, text) {
  state.misses += 1;
  if (state.misses >= MISSES) return finishWord(state, text + ' Out of guesses.');
  C.say(state, text);
  state.turn = (state.turn + 1) % state.players.length;
}

/** Actions: { type: 'letter', letter } · { type: 'word', text } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  const me = state.players[seat], word = state.words[state.index];

  if (action && action.type === 'letter') {
    const letter = C.norm(action.letter).slice(0, 1);
    if (!letter) return { error: 'Pick a letter.' };
    if (state.tried.includes(letter)) return { error: 'That letter has been tried.' };
    state.tried.push(letter);
    const hits = word.split('').filter((ch) => ch === letter).length;
    if (!hits) { miss(state, `${me.name} tried ${letter.toUpperCase()} — not in the word.`); return { state }; }
    me.score += hits * 10;
    if (hiddenLeft(state) === 0) finishWord(state, `${me.name} finished the word.`);
    else C.say(state, `${me.name} found ${letter.toUpperCase()} (+${hits * 10}).`);
    return { state };
  }

  if (action && action.type === 'word') {
    const guess = C.norm(action.text);
    if (!guess) return { error: 'Type the word.' };
    if (guess !== word) { miss(state, `${me.name} guessed "${guess}" — wrong.`); return { state }; }
    const gained = hiddenLeft(state) * 10 + 20;
    me.score += gained;
    finishWord(state, `${me.name} guessed the word (+${gained}).`);
    return { state };
  }
  return { error: 'Unknown action.' };
}

function view(state) {
  const word = state.over ? '' : state.words[state.index];
  return {
    game: 'hangman', turn: state.turn,
    number: Math.min(state.index + 1, state.words.length), total: state.words.length,
    mask: word.split('').map((ch) => (state.tried.includes(ch) ? ch : '_')).join(''),
    tried: state.tried, misses: state.misses, maxMisses: MISSES, lastWord: state.lastWord,
    players: C.publicPlayers(state), log: state.log.slice(-12), over: state.over
  };
}

module.exports = {
  id: 'hangman', name: 'Hangman', minPlayers: 2, maxPlayers: 8,
  create, act, view, status: C.status
};
