/* Quiz — ten questions, everyone answers at once.
 *
 *  - 15 seconds a question. A right answer is worth 500 plus up to 500 more
 *    for speed; a wrong answer scores nothing.
 *  - The answer is shown as soon as everyone has locked in.
 */
'use strict';
const C = require('./common');
const { QUIZ } = require('./words');

const QUESTIONS = 10, ANSWER_MS = 15000, REVEAL_MS = 4500;

function ask(state, now) {
  state.index += 1;
  if (state.index >= state.questions.length) { state.over = true; state.phase = 'over'; return; }
  state.phase = 'question';
  state.until = now + ANSWER_MS;
  state.answers = {};
}

function create(seats) {
  const state = {
    game: 'quiz', players: C.players(seats, () => ({ right: 0 })), turn: -1,
    questions: C.shuffle(QUIZ).slice(0, QUESTIONS).map(([text, ...options]) => {
      const mixed = C.shuffle(options);
      return { text, options: mixed, correct: mixed.indexOf(options[0]) };
    }),
    index: -1, phase: 'question', until: 0, answers: {}, log: [], over: false
  };
  ask(state, Date.now());
  return state;
}

function reveal(state, now) {
  const q = state.questions[state.index];
  state.players.forEach((p) => {
    const a = state.answers[p.seat];
    if (a && a.choice === q.correct) { p.score += a.points; p.right += 1; }
  });
  const right = state.players.filter((p) => state.answers[p.seat] && state.answers[p.seat].choice === q.correct);
  C.say(state, `Q${state.index + 1}: ${q.options[q.correct]} — ` +
    (right.length ? right.map((p) => p.name).join(', ') + ' got it.' : 'nobody got it.'));
  state.phase = 'reveal';
  state.until = now + REVEAL_MS;
}

function tick(state, now) {
  if (state.over || now < state.until) return null;
  if (state.phase === 'question') reveal(state, now);
  else ask(state, now);
  return 'state';
}

/** Actions: { type: 'answer', choice } */
function act(state, seat, action) {
  if (state.over) return { error: 'The quiz is over.' };
  if (!action || action.type !== 'answer') return { error: 'Unknown action.' };
  if (state.phase !== 'question') return { error: 'Wait for the next question.' };
  if (state.answers[seat]) return { error: 'Your answer is locked in.' };
  const choice = Number(action.choice);
  if (!(choice >= 0 && choice < 4)) return { error: 'Pick one of the four answers.' };

  const now = Date.now();
  state.answers[seat] = {
    choice, points: 500 + Math.round(500 * Math.max(0, state.until - now) / ANSWER_MS)
  };
  if (Object.keys(state.answers).length >= state.players.length) reveal(state, now);
  return { state };
}

function view(state, seat) {
  const q = state.questions[Math.min(state.index, state.questions.length - 1)];
  const shown = state.phase === 'reveal' || state.over;
  const mine = seat === undefined ? null : state.answers[seat];
  return {
    game: 'quiz', phase: state.phase, turn: -1,
    number: Math.min(state.index + 1, state.questions.length), total: state.questions.length,
    endsIn: C.left(state), answerMs: ANSWER_MS,
    question: q.text, options: q.options,
    correct: shown ? q.correct : null,
    yourChoice: mine ? mine.choice : null,
    players: C.publicPlayers(state, (p) => {
      const a = state.answers[p.seat];
      return {
        right: p.right, answered: !!a,
        choice: shown && a ? a.choice : null,
        gained: shown && a && a.choice === q.correct ? a.points : 0
      };
    }),
    log: state.log.slice(-12), over: state.over
  };
}

module.exports = {
  id: 'quiz', name: 'Quiz', minPlayers: 2, maxPlayers: 12,
  tickMs: 250, create, act, tick, view, status: C.status
};
