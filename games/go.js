/* Go on a 9×9 board, Tromp–Taylor rules.
 *
 *  - Black (the first seat) plays first. White gets 6.5 points of komi, so
 *    there are no draws.
 *  - A group with no empty point next to it is captured. Playing a move that
 *    leaves your own group with none is not allowed (no suicide).
 *  - No move may recreate an earlier whole-board position (positional superko),
 *    which covers ko.
 *  - Two passes in a row end the game. Area scoring: your stones plus the
 *    empty points that touch only your colour. Capture dead stones before you
 *    pass — what is on the board is what counts.
 *  - You can resign at any time.
 */
'use strict';
const C = require('./common');

const N = 9, KOMI = 6.5, MAX_MOVES = 300;
const EMPTY = -1;

const idx = (x, y) => y * N + x;
function neighbours(i) {
  const x = i % N, y = (i - x) / N, out = [];
  if (x > 0) out.push(i - 1);
  if (x < N - 1) out.push(i + 1);
  if (y > 0) out.push(i - N);
  if (y < N - 1) out.push(i + N);
  return out;
}

/** The group at i and whether it has any liberty. */
function group(board, i) {
  const colour = board[i], seen = new Set([i]), stack = [i];
  let free = false;
  while (stack.length) {
    const j = stack.pop();
    neighbours(j).forEach((k) => {
      if (board[k] === EMPTY) free = true;
      else if (board[k] === colour && !seen.has(k)) { seen.add(k); stack.push(k); }
    });
  }
  return { stones: [...seen], free };
}

const key = (board) => board.map((c) => (c === EMPTY ? '.' : c)).join('');

/** Play colour at i on a copy of the board. Returns { board, captured } or { error }. */
function play(board, colour, i) {
  if (board[i] !== EMPTY) return { error: 'That point is taken.' };
  const next = board.slice();
  next[i] = colour;
  const captured = [];
  neighbours(i).forEach((k) => {
    if (next[k] !== EMPTY && next[k] !== colour) {
      const g = group(next, k);
      if (!g.free) g.stones.forEach((s) => { next[s] = EMPTY; captured.push(s); });
    }
  });
  if (!group(next, i).free) return { error: 'That would leave your stones with no liberty.' };
  return { board: next, captured };
}

/** Tromp–Taylor area: stones, plus empty regions that reach only one colour. */
function score(board) {
  const owner = board.slice(), area = [0, 0], seen = new Set();
  board.forEach((c, i) => { if (c !== EMPTY) area[c] += 1; });
  board.forEach((c, i) => {
    if (c !== EMPTY || seen.has(i)) return;
    const region = [i], stack = [i], touches = new Set();
    seen.add(i);
    while (stack.length) {
      const j = stack.pop();
      neighbours(j).forEach((k) => {
        if (board[k] === EMPTY) { if (!seen.has(k)) { seen.add(k); region.push(k); stack.push(k); } }
        else touches.add(board[k]);
      });
    }
    const who = touches.size === 1 ? [...touches][0] : EMPTY;
    region.forEach((j) => { owner[j] = who; });
    if (who !== EMPTY) area[who] += region.length;
  });
  return { area, owner, totals: [area[0], area[1] + KOMI] };
}

function create(seats) {
  const board = new Array(N * N).fill(EMPTY);
  const state = {
    game: 'go', players: C.players(seats), turn: 0, board, history: [key(board)],
    passes: 0, moves: 0, last: null, captures: [0, 0], lastCaptured: [],
    result: null, log: [], over: false
  };
  state.players[0].colour = '#22252d';
  state.players[1].colour = '#f1ede2';
  C.say(state, `${state.players[0].name} plays black and goes first. White has ${KOMI} komi.`);
  return state;
}

function finish(state, how) {
  const s = score(state.board);
  state.players[0].score = s.totals[0];
  state.players[1].score = s.totals[1];
  state.result = { how, area: s.area, owner: s.owner, totals: s.totals };
  state.over = true;
  state.turn = -1;
  if (how === 'resign') return;
  const win = s.totals[0] > s.totals[1] ? 0 : 1;
  state.winner = win;
  C.say(state, `Black ${s.totals[0]}, White ${s.totals[1]}. ${state.players[win].name} wins by ${Math.abs(s.totals[0] - s.totals[1])}.`);
}

/** Actions: { type: 'place', x, y } · { type: 'pass' } · { type: 'resign' } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (!action) return { error: 'Unknown action.' };
  if (action.type === 'resign') {
    if (seat !== 0 && seat !== 1) return { error: 'You are watching this one.' };
    state.winner = 1 - seat;
    C.say(state, `${state.players[seat].name} resigns.`);
    finish(state, 'resign');
    // the resigning side scores nothing, so the result reads the right way round
    state.players[seat].score = 0;
    state.players[1 - seat].score = 1;
    return { state };
  }
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  const me = state.players[seat];

  if (action.type === 'pass') {
    state.passes += 1;
    state.moves += 1;
    state.last = null;
    state.lastCaptured = [];
    C.say(state, `${me.name} passes.`);
    if (state.passes >= 2) { finish(state, 'passes'); return { state }; }
    state.turn = 1 - seat;
    return { state };
  }
  if (action.type !== 'place') return { error: 'Unknown action.' };
  const x = Number(action.x), y = Number(action.y);
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= N || y >= N) return { error: 'Pick a point on the board.' };
  const res = play(state.board, seat, idx(x, y));
  if (res.error) return { error: res.error };
  const k = key(res.board);
  if (state.history.includes(k)) return { error: 'That repeats an earlier position (ko). Play elsewhere first.' };

  state.board = res.board;
  state.history.push(k);
  state.captures[seat] += res.captured.length;
  state.lastCaptured = res.captured;
  state.last = [x, y];
  state.passes = 0;
  state.moves += 1;
  if (res.captured.length) C.say(state, `${me.name} captures ${res.captured.length} stone${res.captured.length > 1 ? 's' : ''}.`);
  if (state.moves >= MAX_MOVES) { C.say(state, 'Move limit reached — counting the board.'); finish(state, 'limit'); return { state }; }
  state.turn = 1 - seat;
  return { state };
}

function status(state) {
  const p = state.players;
  if (!state.over) {
    const s = score(state.board);
    return C.status(Object.assign({}, state, { players: p.map((q, i) => Object.assign({}, q, { score: s.totals[i] })) }));
  }
  const win = state.winner;
  const standings = [win, 1 - win].map((seat, i) => ({
    seat, name: p[seat].name, userId: p[seat].userId, place: i + 1, score: p[seat].score
  }));
  return { over: true, standings, tied: false, winnerSeat: win };
}

const view = (state) => {
  const live = state.over ? null : score(state.board);
  return {
    game: 'go', n: N, komi: KOMI, turn: state.turn, board: state.board, last: state.last,
    lastCaptured: state.lastCaptured, captures: state.captures, passes: state.passes, moves: state.moves,
    estimate: live ? live.totals : null, result: state.result, winner: state.over ? state.winner : null,
    players: C.publicPlayers(state, (q) => ({ captures: state.captures[q.seat] })),
    log: state.log.slice(-12), over: state.over
  };
};

module.exports = {
  id: 'go', name: 'Go', minPlayers: 2, maxPlayers: 2,
  create, act, view, status, score, play, KOMI
};
