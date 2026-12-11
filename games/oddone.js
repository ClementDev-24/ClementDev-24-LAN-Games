/* Odd One Out — everyone knows the secret word except one of you.
 *
 *  - Three to ten players, four rounds. Each round everyone is shown the same
 *    category and secret word, except the odd one out, who sees only the
 *    category.
 *  - Going round once, each player gives a one-word clue that shows they
 *    know the word without giving it away. The odd one out has to bluff.
 *  - Then everyone votes for who they think it is.
 *  - Every vote for the odd one out scores its voter a point. If the most
 *    votes land on them alone, they are caught — but may still guess the
 *    word: right is 2 points to them, wrong is a point to everyone else.
 *    Not caught, they score 3.
 */
'use strict';
const C = require('./common');
const { ODD } = require('./words');

const ROUNDS = 4, CLUE_MS = 40000, VOTE_MS = 45000, GUESS_MS = 30000, REVEAL_MS = 8000;

const clean = (s, max) => String(s == null ? '' : s).replace(/[^\p{L}\p{N}' -]/gu, '').replace(/\s+/g, ' ').trim().slice(0, max);

function startRound(state, now) {
  state.round += 1;
  if (state.round > ROUNDS) {
    state.over = true;
    state.phase = 'over';
    state.turn = -1;
    const top = [...state.players].sort((a, b) => b.score - a.score)[0];
    C.say(state, `Four rounds done — ${top.name} leads with ${top.score}.`);
    return;
  }
  const n = state.players.length;
  const pick = state.topics[(state.round - 1) % state.topics.length];
  const odd = state.oddOrder[(state.round - 1) % n];
  state.r = {
    cat: pick.cat, word: C.shuffle(pick.words)[0], odd,
    clues: [], votes: {}, caught: null, guess: null, guessRight: null, tally: null
  };
  state.phase = 'clue';
  // the odd one out never has to go first
  state.turn = (odd + 1 + Math.floor(Math.random() * (n - 1))) % n;
  state.first = state.turn;
  state.until = now + CLUE_MS;
  C.say(state, `Round ${state.round}: the category is ${pick.cat}. ${state.players[state.turn].name} gives the first clue.`);
}

function create(seats) {
  const state = {
    game: 'oddone', players: C.players(seats), turn: -1, round: 0,
    topics: C.shuffle(ODD), oddOrder: C.shuffle(seats.map((_, i) => i)),
    r: null, phase: 'clue', first: 0, until: 0, log: [], over: false
  };
  state.players.forEach((p) => { p.caughtOut = 0; p.escapes = 0; p.spotted = 0; });
  startRound(state, Date.now());
  return state;
}

function giveClue(state, seat, text) {
  state.r.clues.push({ seat, text });
  C.say(state, text ? `${state.players[seat].name}: “${text}”` : `${state.players[seat].name} gives no clue.`);
  const n = state.players.length;
  if (state.r.clues.length >= n) {
    state.phase = 'vote';
    state.turn = -1;
    state.until = Date.now() + VOTE_MS;
    C.say(state, 'Everyone has given a clue. Vote for the odd one out.');
    return;
  }
  state.turn = (seat + 1) % n;
  state.until = Date.now() + CLUE_MS;
}

function countVotes(state) {
  const r = state.r;
  const tally = state.players.map(() => 0);
  Object.values(r.votes).forEach((s) => { tally[s] += 1; });
  r.tally = tally;
  const most = Math.max(...tally);
  const top = tally.map((n, s) => (n === most ? s : -1)).filter((s) => s >= 0);
  // a point for every vote that found them
  Object.entries(r.votes).forEach(([voter, target]) => {
    if (target === r.odd) { state.players[voter].score += 1; state.players[voter].spotted += 1; }
  });
  const odd = state.players[r.odd];
  if (most > 0 && top.length === 1 && top[0] === r.odd) {
    r.caught = true;
    state.phase = 'guess';
    state.turn = r.odd;
    state.until = Date.now() + GUESS_MS;
    odd.caughtOut += 1;
    C.say(state, `Caught! ${odd.name} was the odd one out — one guess at the word to steal it back.`);
  } else {
    r.caught = false;
    odd.score += 3;
    odd.escapes += 1;
    C.say(state, `${odd.name} was the odd one out and got away with it (+3). The word was “${r.word}”.`);
    toReveal(state);
  }
}

function settleGuess(state, text) {
  const r = state.r;
  const odd = state.players[r.odd];
  r.guess = text || null;
  r.guessRight = !!text && C.norm(text) === C.norm(r.word);
  if (r.guessRight) {
    odd.score += 2;
    C.say(state, `${odd.name} guesses “${text}” — right! (+2)`);
  } else {
    state.players.forEach((p) => { if (p.seat !== r.odd) p.score += 1; });
    C.say(state, `${odd.name} ${text ? `guesses “${text}”` : 'runs out of time'} — the word was “${r.word}”. A point to everyone else.`);
  }
  toReveal(state);
}

function toReveal(state) {
  state.phase = 'reveal';
  state.turn = -1;
  state.until = Date.now() + REVEAL_MS;
}

function tick(state, now) {
  if (state.over || now < state.until) return null;
  if (state.phase === 'clue') giveClue(state, state.turn, '');
  else if (state.phase === 'vote') countVotes(state);
  else if (state.phase === 'guess') settleGuess(state, '');
  else if (state.phase === 'reveal') startRound(state, now);
  return 'state';
}

/** Actions: { type: 'clue', text } · { type: 'vote', seat } · { type: 'guess', text } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  const type = action && action.type;
  const r = state.r;

  if (type === 'clue') {
    if (state.phase !== 'clue') return { error: 'It is not time for clues.' };
    if (seat !== state.turn) return { error: 'Wait for your turn to give a clue.' };
    const text = clean(action.text, 24);
    if (!text) return { error: 'Type a clue.' };
    if (text.split(' ').length > 2) return { error: 'Keep it to a word or two.' };
    if (seat !== r.odd && C.norm(text).includes(C.norm(r.word))) return { error: 'That gives the word away.' };
    giveClue(state, seat, text);
    return { state };
  }

  if (type === 'vote') {
    if (state.phase !== 'vote') return { error: 'It is not time to vote.' };
    const target = Number(action.seat);
    if (!Number.isInteger(target) || !state.players[target]) return { error: 'Vote for a player.' };
    if (target === seat) return { error: 'You cannot vote for yourself.' };
    const first = r.votes[seat] === undefined;
    r.votes[seat] = target;
    if (first) C.say(state, `${state.players[seat].name} has voted.`);
    if (Object.keys(r.votes).length >= state.players.length) countVotes(state);
    return { state };
  }

  if (type === 'guess') {
    if (state.phase !== 'guess') return { error: 'There is nothing to guess yet.' };
    if (seat !== r.odd) return { error: 'Only the odd one out guesses.' };
    const text = clean(action.text, 30);
    if (!text) return { error: 'Type your guess.' };
    settleGuess(state, text);
    return { state };
  }
  return { error: 'Unknown action.' };
}

function view(state, seat) {
  const r = state.r;
  const open = state.phase === 'reveal' || state.over;
  const odd = !!r && seat !== undefined && seat === r.odd;
  return {
    game: 'oddone', turn: state.turn, phase: state.phase, round: Math.min(state.round, ROUNDS), rounds: ROUNDS,
    endsIn: C.left(state), phaseMs: { clue: CLUE_MS, vote: VOTE_MS, guess: GUESS_MS, reveal: REVEAL_MS }[state.phase] || 1,
    category: r ? r.cat : '',
    // spectators see no more than the odd one out until the reveal
    word: !r ? null : open || (seat !== undefined && !odd) ? r.word : null,
    youAreOdd: odd && !open,
    oddSeat: r && open ? r.odd : (r && r.caught ? r.odd : null),
    clues: r ? r.clues : [],
    voted: r ? Object.keys(r.votes).map(Number) : [],
    yourVote: r && seat !== undefined && r.votes[seat] !== undefined ? r.votes[seat] : null,
    votes: r && (open || state.phase === 'guess') ? r.votes : null,
    tally: r && (open || state.phase === 'guess') ? r.tally : null,
    caught: r ? r.caught : null, guess: r ? r.guess : null, guessRight: r ? r.guessRight : null,
    players: C.publicPlayers(state, (p) => ({ escapes: p.escapes, spotted: p.spotted })),
    log: state.log.slice(-12), over: state.over
  };
}

module.exports = {
  id: 'oddone', name: 'Odd One Out', minPlayers: 3, maxPlayers: 10,
  tickMs: 250, create, act, tick, view, status: C.status
};
