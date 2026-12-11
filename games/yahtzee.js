/* Dice Royale — five dice, three rolls, thirteen boxes to fill.
 *
 *  - Roll, keep the dice you like, roll the rest, up to three rolls a turn.
 *  - Then write the throw into one of your boxes. Each box is used once.
 *  - Sixty-three or more in the top six scores a 35 bonus.
 *  - When everyone's sheet is full the biggest total wins.
 */
'use strict';
const C = require('./common');

const CATS = [
  { id: 'ones', label: 'Ones', upper: true }, { id: 'twos', label: 'Twos', upper: true },
  { id: 'threes', label: 'Threes', upper: true }, { id: 'fours', label: 'Fours', upper: true },
  { id: 'fives', label: 'Fives', upper: true }, { id: 'sixes', label: 'Sixes', upper: true },
  { id: 'three', label: 'Three of a kind' }, { id: 'four', label: 'Four of a kind' },
  { id: 'house', label: 'Full house' }, { id: 'small', label: 'Small straight' },
  { id: 'large', label: 'Large straight' }, { id: 'royale', label: 'Royale' },
  { id: 'chance', label: 'Chance' }
];
const FACES = ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes'];
const BONUS_AT = 63, BONUS = 35, ROLLS = 3, DICE = 5;

const roll = () => 1 + Math.floor(Math.random() * 6);
const counts = (dice) => {
  const n = [0, 0, 0, 0, 0, 0, 0];
  dice.forEach((d) => { n[d] += 1; });
  return n;
};
const sum = (dice) => dice.reduce((a, b) => a + b, 0);

/** What a throw is worth in a given box. */
function worth(cat, dice) {
  const n = counts(dice), has = (k) => n.some((c) => c >= k);
  const face = FACES.indexOf(cat);
  if (face >= 0) return n[face + 1] * (face + 1);
  switch (cat) {
    case 'three': return has(3) ? sum(dice) : 0;
    case 'four': return has(4) ? sum(dice) : 0;
    case 'house': return n.some((c) => c === 3) && n.some((c) => c === 2) ? 25 : 0;
    case 'small': return [1, 2, 3].some((s) => n[s] && n[s + 1] && n[s + 2] && n[s + 3]) ? 30 : 0;
    case 'large': return (n[1] && n[2] && n[3] && n[4] && n[5]) || (n[2] && n[3] && n[4] && n[5] && n[6]) ? 40 : 0;
    case 'royale': return has(5) ? 50 : 0;
    case 'chance': return sum(dice);
    default: return 0;
  }
}

function sheetTotal(sheet) {
  let upper = 0, lower = 0;
  CATS.forEach((c) => {
    const v = sheet[c.id];
    if (v == null) return;
    if (c.upper) upper += v; else lower += v;
  });
  const bonus = upper >= BONUS_AT ? BONUS : 0;
  return { upper, lower, bonus, total: upper + bonus + lower };
}

function newTurn(state) {
  state.dice = [];
  state.held = [false, false, false, false, false];
  state.rolls = 0;
}

function create(seats) {
  const state = {
    game: 'yahtzee', players: C.players(seats), turn: 0, round: 1,
    dice: [], held: [], rolls: 0, log: [], over: false
  };
  state.players.forEach((p) => { p.sheet = {}; p.totals = { upper: 0, lower: 0, bonus: 0, total: 0 }; });
  newTurn(state);
  return state;
}

/** Actions: { type:'roll' } · { type:'hold', die } · { type:'score', cat } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  const me = state.players[seat], kind = action && action.type;

  if (kind === 'roll') {
    if (state.rolls >= ROLLS) return { error: 'No rolls left — write the throw down.' };
    for (let i = 0; i < DICE; i++) if (!state.rolls || !state.held[i]) state.dice[i] = roll();
    state.rolls += 1;
    if (state.rolls === 1) state.held = [false, false, false, false, false];
    return { state };
  }

  if (kind === 'hold') {
    if (!state.rolls) return { error: 'Roll first.' };
    const i = Number(action.die);
    if (!Number.isInteger(i) || i < 0 || i >= DICE) return { error: 'Which die?' };
    if (state.rolls >= ROLLS) return { error: 'No rolls left — write the throw down.' };
    state.held[i] = !state.held[i];
    return { state };
  }

  if (kind === 'score') {
    if (!state.rolls) return { error: 'Roll first.' };
    const cat = String(action.cat || '');
    if (!CATS.some((c) => c.id === cat)) return { error: 'Unknown box.' };
    if (me.sheet[cat] != null) return { error: 'That box is already filled.' };
    const got = worth(cat, state.dice);
    me.sheet[cat] = got;
    me.totals = sheetTotal(me.sheet);
    me.score = me.totals.total;
    const label = CATS.find((c) => c.id === cat).label;
    C.say(state, got ? `${me.name} scores ${got} for ${label.toLowerCase()}.` : `${me.name} takes a zero in ${label.toLowerCase()}.`);

    if (state.players.every((p) => CATS.every((c) => p.sheet[c.id] != null))) {
      state.over = true;
      state.turn = -1;
      return { state };
    }
    state.turn = (seat + 1) % state.players.length;
    if (state.turn === 0) state.round += 1;
    newTurn(state);
    return { state };
  }
  return { error: 'Unknown action.' };
}

function view(state, seat) {
  const open = {};
  if (state.rolls && state.players[seat]) {
    CATS.forEach((c) => { if (state.players[seat].sheet[c.id] == null) open[c.id] = worth(c.id, state.dice); });
  }
  return {
    game: 'yahtzee', cats: CATS, turn: state.turn, round: state.round, rounds: CATS.length,
    dice: state.dice, held: state.held, rolls: state.rolls, maxRolls: ROLLS,
    would: open, bonusAt: BONUS_AT,
    players: C.publicPlayers(state, (p) => ({ sheet: p.sheet, totals: p.totals })),
    log: state.log.slice(-12), over: state.over
  };
}

module.exports = {
  id: 'yahtzee', name: 'Dice Royale', minPlayers: 2, maxPlayers: 6,
  create, act, view, status: C.status
};
