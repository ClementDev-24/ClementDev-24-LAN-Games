/* Draw and guess.
 *
 *  - Players take turns drawing. The artist picks one of three words and has
 *    75 seconds; everyone else types guesses.
 *  - A correct guess scores more the sooner it comes (100 down to 40), and
 *    the artist earns 25 for each person who gets it.
 *  - Letters are revealed as hints at half time and three-quarter time.
 *  - With four players or fewer everyone draws twice, otherwise once.
 *
 * Pen strokes travel as `input` and are relayed straight to the other
 * screens; they are kept here only so a late arrival can catch up.
 */
'use strict';
const C = require('./common');
const { DRAW } = require('./words');

const CHOOSE_MS = 12000, DRAW_MS = 75000, REVEAL_MS = 5000, MAX_POINTS = 30000;

function nextTurn(state, now) {
  if (!state.order.length) { state.over = true; state.phase = 'over'; state.turn = -1; return; }
  state.turn = state.order.shift();
  state.turnId += 1;
  state.phase = 'choose';
  state.until = now + CHOOSE_MS;
  state.word = null;
  state.strokes = []; state.points = 0;
  state.guessed = [];
  state.hints = [];
  const fresh = DRAW.filter((w) => !state.used.includes(w));
  state.choices = C.shuffle(fresh.length >= 3 ? fresh : DRAW).slice(0, 3);
}

function create(seats) {
  const rounds = seats.length <= 4 ? 2 : 1;
  let order = [];
  for (let r = 0; r < rounds; r++) order = order.concat(seats.map((_s, i) => i));
  const state = {
    game: 'draw', players: C.players(seats), order, total: order.length, turn: -1, turnId: 0,
    phase: 'choose', until: 0, word: null, choices: [], used: [],
    strokes: [], points: 0, guessed: [], hints: [], log: [], over: false
  };
  nextTurn(state, Date.now());
  return state;
}

function begin(state, word, now) {
  state.word = word; state.used.push(word);
  state.phase = 'draw'; state.until = now + DRAW_MS;
  C.say(state, `${state.players[state.turn].name} is drawing.`);
}

function reveal(state, now) {
  state.phase = 'reveal'; state.until = now + REVEAL_MS;
  C.say(state, `The word was "${state.word}".`);
}

function tick(state, now) {
  if (state.over) return null;
  if (state.phase === 'choose' && now >= state.until) { begin(state, state.choices[0], now); return 'state'; }
  if (state.phase === 'draw') {
    if (now >= state.until) { reveal(state, now); return 'state'; }
    // one hint at half time, another at three-quarter time
    const gone = 1 - (state.until - now) / DRAW_MS;
    const due = gone >= 0.75 ? 2 : gone >= 0.5 ? 1 : 0;
    if (state.hints.length < due) {
      const hidden = [];
      for (let i = 0; i < state.word.length; i++) {
        if (/[a-z]/.test(state.word[i]) && !state.hints.includes(i)) hidden.push(i);
      }
      if (hidden.length > 2) state.hints.push(hidden[Math.floor(Math.random() * hidden.length)]);
      else state.hints.push(-1 - state.hints.length);
      return 'state';
    }
    return null;
  }
  if (state.phase === 'reveal' && now >= state.until) { nextTurn(state, now); return 'state'; }
  return null;
}

/** One edit apart — a typo, not a different word. */
function close(a, b) {
  if (Math.abs(a.length - b.length) > 1 || a.length < 3) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return true;
}

/** Actions: { type: 'pick', index } · { type: 'guess', text } · { type: 'clear' } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  const now = Date.now(), me = state.players[seat];
  const type = action && action.type;

  if (type === 'pick') {
    if (state.phase !== 'choose' || seat !== state.turn) return { error: 'It is not your pick.' };
    const word = state.choices[Number(action.index)];
    if (!word) return { error: 'Pick one of the three words.' };
    begin(state, word, now);
    return { state };
  }
  if (type === 'clear') {
    if (state.phase !== 'draw' || seat !== state.turn) return { error: 'Only the artist can clear the page.' };
    state.strokes = []; state.points = 0;
    return { state, relay: { t: 'clear', turnId: state.turnId } };
  }
  if (type === 'guess') {
    if (state.phase !== 'draw') return { error: 'Wait for the drawing to start.' };
    if (seat === state.turn) return { error: 'You are drawing — no guessing.' };
    if (state.guessed.includes(seat)) return { error: 'You already have it.' };
    const text = String(action.text || '').trim().slice(0, 40);
    const guess = C.norm(text), answer = C.norm(state.word);
    if (!guess) return { error: 'Type a guess.' };

    if (guess !== answer) {
      if (close(guess, answer)) return { error: `"${text}" is very close.` };
      C.say(state, `${me.name}: ${text}`);
      return { state };
    }
    const gained = Math.round(40 + 60 * Math.max(0, state.until - now) / DRAW_MS);
    me.score += gained;
    state.players[state.turn].score += 25;
    state.guessed.push(seat);
    C.say(state, `${me.name} got it (+${gained}).`);
    if (state.guessed.length >= state.players.length - 1) reveal(state, now);
    return { state };
  }
  return { error: 'Unknown action.' };
}

/** Pen data from the artist: { t:'s', c, w, x, y } starts a line, { t:'p', pts } extends it. */
function input(state, seat, data) {
  if (state.phase !== 'draw' || seat !== state.turn || !data) return null;
  const n = (v) => Math.max(0, Math.min(1000, Math.round(Number(v)) || 0));
  if (data.t === 's') {
    if (state.points >= MAX_POINTS) return null;
    const stroke = {
      c: /^#[0-9a-f]{6}$/i.test(data.c) ? data.c : '#1d1d1f',
      w: Math.max(2, Math.min(40, Number(data.w) || 6)),
      pts: [n(data.x), n(data.y)]
    };
    state.strokes.push(stroke); state.points += 1;
    return { relay: { t: 's', turnId: state.turnId, c: stroke.c, w: stroke.w, x: stroke.pts[0], y: stroke.pts[1] } };
  }
  if (data.t === 'p' && Array.isArray(data.pts) && state.strokes.length) {
    const pts = data.pts.slice(0, 400).map(n);
    if (pts.length % 2) pts.pop();
    if (!pts.length || state.points + pts.length / 2 > MAX_POINTS) return null;
    const stroke = state.strokes[state.strokes.length - 1];
    stroke.pts.push(...pts); state.points += pts.length / 2;
    return { relay: { t: 'p', turnId: state.turnId, pts } };
  }
  return null;
}

/** Everything drawn so far, for someone who has just opened the table. */
const sync = (state) => ({ t: 'sync', turnId: state.turnId, strokes: state.strokes });

function view(state, seat) {
  const knows = state.phase === 'reveal' || state.over || seat === state.turn ||
    (seat !== undefined && state.guessed.includes(seat));
  const word = state.word || '';
  return {
    game: 'draw', phase: state.phase, turn: state.turn, turnId: state.turnId,
    turnNo: state.total - state.order.length, turns: state.total,
    endsIn: C.left(state), drawMs: DRAW_MS,
    players: C.publicPlayers(state, (p) => ({ guessed: state.guessed.includes(p.seat) })),
    word: knows ? word : null,
    mask: word.split('').map((ch, i) => (/[a-z]/.test(ch) ? (state.hints.includes(i) ? ch : '_') : ch)).join(''),
    choices: state.phase === 'choose' && seat === state.turn ? state.choices : null,
    log: state.log.slice(-14), over: state.over
  };
}

module.exports = {
  id: 'draw', name: 'Draw & Guess', minPlayers: 2, maxPlayers: 10,
  tickMs: 500, create, act, input, tick, sync, view, status: C.status
};
