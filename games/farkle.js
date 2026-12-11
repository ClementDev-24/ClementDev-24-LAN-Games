/* Farkle — push your luck with six dice.
 *
 *  - Two to six players. Roll six dice and set aside at least one scoring
 *    die or set: a 1 is 100, a 5 is 50, three of a kind is 100 times the
 *    face (three 1s are 1000), and each extra die of the kind doubles it.
 *    A 1-to-6 straight or three pairs is 1500.
 *  - Then bank what this turn has made, or roll the dice you have left. Set
 *    all six aside and you roll all six again.
 *  - A roll with nothing to score is a farkle: the turn's points are lost.
 *  - The first to bank 5000 sets the finish; everyone else has one more turn
 *    to beat them. The highest total wins.
 */
'use strict';
const C = require('./common');

const TARGET = 5000, DICE = 6;
const roll = () => 1 + Math.floor(Math.random() * 6);

const counts = (dice) => {
  const n = [0, 0, 0, 0, 0, 0, 0];
  dice.forEach((d) => { n[d] += 1; });
  return n;
};

/** What a set of dice scores if every one of them scores, or -1 if any is dead. */
function scoreAll(dice) {
  if (!dice.length) return -1;
  const n = counts(dice);
  if (dice.length === 6 && n.slice(1).every((c) => c === 1)) return 1500;
  if (dice.length === 6 && n.slice(1).filter((c) => c === 2).length === 3) return 1500;
  let points = 0;
  for (let f = 1; f <= 6; f++) {
    const c = n[f];
    if (c >= 3) points += (f === 1 ? 1000 : f * 100) * Math.pow(2, c - 3);
    else if (f === 1) points += c * 100;
    else if (f === 5) points += c * 50;
    else if (c) return -1;
  }
  return points;
}

/** Whether a roll has anything to set aside at all. */
function scores(dice) {
  const n = counts(dice);
  if (n[1] || n[5]) return true;
  if (n.some((c) => c >= 3)) return true;
  return scoreAll(dice) > 0;           // three pairs or a straight
}

function newTurn(state, seat) {
  state.turn = seat;
  state.dice = [];
  state.left = DICE;
  state.turnPoints = 0;
  state.rolled = false;
}

function create(seats) {
  const state = {
    game: 'farkle', players: C.players(seats), turn: 0, target: TARGET,
    dice: [], left: DICE, turnPoints: 0, rolled: false, rollNo: 0,
    finalFrom: null, lastTurn: null, log: [], over: false
  };
  state.players.forEach((p) => { p.farkles = 0; p.best = 0; });
  newTurn(state, 0);
  C.say(state, `${state.players[0].name} rolls first. First to ${TARGET} sets the finish.`);
  return state;
}

function passTurn(state) {
  const n = state.players.length;
  const next = (state.turn + 1) % n;
  if (state.finalFrom !== null && next === state.finalFrom) {
    state.over = true;
    state.turn = -1;
    const top = [...state.players].sort((a, b) => b.score - a.score)[0];
    C.say(state, `Last turns done — ${top.name} finishes on ${top.score}.`);
    return;
  }
  newTurn(state, next);
}

/** The kept dice must be indexes into the current roll, every one scoring. */
function keepScore(state, keep) {
  if (!Array.isArray(keep)) return { error: 'Pick the dice to keep.' };
  const idx = [...new Set(keep.map(Number))];
  if (idx.some((i) => !Number.isInteger(i) || i < 0 || i >= state.dice.length)) return { error: 'Pick dice from this roll.' };
  if (!idx.length) return { error: 'Keep at least one scoring die.' };
  const pts = scoreAll(idx.map((i) => state.dice[i]));
  if (pts < 0) return { error: 'Every die you keep has to score.' };
  return { pts, n: idx.length };
}

function rollDice(state, me) {
  state.dice = Array.from({ length: state.left }, roll);
  state.rolled = true;
  state.rollNo += 1;
  if (!scores(state.dice)) {
    me.farkles += 1;
    C.say(state, `${me.name} rolls ${state.dice.join(' ')} — farkle!${state.turnPoints ? ` ${state.turnPoints} lost.` : ''}`);
    state.lastTurn = { seat: me.seat, dice: state.dice.slice(), farkle: true, points: 0 };
    passTurn(state);
  }
}

/** Actions: { type: 'roll', keep: [i…] } · { type: 'bank', keep: [i…] }
 *  The first roll of a turn keeps nothing. */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  const me = state.players[seat];
  const type = action && action.type;
  if (type !== 'roll' && type !== 'bank') return { error: 'Unknown action.' };

  if (!state.rolled) {
    if (type === 'bank') return { error: 'Roll first.' };
    rollDice(state, me);
    return { state };
  }

  const kept = keepScore(state, action.keep);
  if (kept.error) return kept;
  state.turnPoints += kept.pts;
  state.left -= kept.n;

  if (type === 'bank') {
    me.score += state.turnPoints;
    me.best = Math.max(me.best, state.turnPoints);
    C.say(state, `${me.name} banks ${state.turnPoints} (${me.score}).`);
    state.lastTurn = { seat, dice: state.dice.slice(), farkle: false, points: state.turnPoints };
    if (state.finalFrom === null && me.score >= TARGET) {
      state.finalFrom = seat;
      C.say(state, `${me.name} passes ${TARGET} — everyone else has one more turn.`);
    }
    passTurn(state);
    return { state };
  }

  if (state.left === 0) {
    state.left = DICE;
    C.say(state, `${me.name} has hot dice — all six again on ${state.turnPoints}.`);
  }
  rollDice(state, me);
  return { state };
}

function view(state, seat) {
  return {
    game: 'farkle', turn: state.turn, target: TARGET,
    dice: state.dice, left: state.left, turnPoints: state.turnPoints, rolled: state.rolled,
    rollNo: state.rollNo, finalFrom: state.finalFrom, lastTurn: state.lastTurn,
    players: C.publicPlayers(state, (p) => ({ farkles: p.farkles, best: p.best })),
    log: state.log.slice(-12), over: state.over
  };
}

module.exports = {
  id: 'farkle', name: 'Farkle', minPlayers: 2, maxPlayers: 6,
  create, act, view, status: C.status, scoreAll, scores
};
