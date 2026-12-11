/* Texas Hold'em — no-limit, everyone starts with 1000 chips.
 *
 *  - Two to eight players. Two cards each face down, five shared on the board
 *    (three on the flop, one on the turn, one on the river), a betting round
 *    before each. The best five of your seven cards wins the pot.
 *  - Blinds start at 10/20 and double every ten hands. With two left the
 *    button posts the small blind and acts first before the flop.
 *  - Fold, check, call, bet or raise (at least the size of the last raise),
 *    or go all in. An all-in for less than a full raise does not reopen the
 *    betting to anyone who has already acted. All-ins make side pots.
 *  - Lose every chip and you are out. The last player with chips wins; if
 *    sixty hands go by first, the biggest stack does.
 */
'use strict';
const C = require('./common');
const K = require('./cards');

const START = 1000, SMALL = 10, LEVEL_HANDS = 10, MAX_HANDS = 60, MAX_PLAYERS = 8;
const CATS = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush',
  'Full house', 'Four of a kind', 'Straight flush'];

// ----------------------------------------------------------- hand ranks

/** [category, tie-breaks…] for exactly five cards; compare with `cmp`. */
function rank5(cards) {
  const vals = cards.map(K.value).sort((a, b) => b - a);
  const flush = cards.every((c) => K.suit(c) === K.suit(cards[0]));
  const uniq = [...new Set(vals)];
  let high = -1;
  if (uniq.length === 5) {
    if (uniq[0] - uniq[4] === 4) high = uniq[0];
    else if (uniq[0] === 12 && uniq[1] === 3) high = 3;          // A-2-3-4-5, the wheel
  }
  const groups = uniq.map((v) => [vals.filter((x) => x === v).length, v])
    .sort((a, b) => (b[0] - a[0]) || (b[1] - a[1]));
  const shape = groups.map((g) => g[0]).join('');
  const order = groups.map((g) => g[1]);
  if (high >= 0 && flush) return [8, high];
  if (shape === '41') return [7].concat(order);
  if (shape === '32') return [6].concat(order);
  if (flush) return [5].concat(vals);
  if (high >= 0) return [4, high];
  if (shape === '311') return [3].concat(order);
  if (shape === '221') return [2].concat(order);
  if (shape === '2111') return [1].concat(order);
  return [0].concat(vals);
}

function cmp(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d;
  }
  return 0;
}

/** Every way of picking k of the list, in order. */
function choose(list, k, from = 0, picked = [], out = []) {
  if (picked.length === k) { out.push(picked.slice()); return out; }
  for (let i = from; i <= list.length - (k - picked.length); i++) {
    picked.push(list[i]);
    choose(list, k, i + 1, picked, out);
    picked.pop();
  }
  return out;
}

/** The best five of five to seven cards: { score, cards, name }. */
function best(cards) {
  let top = null;
  choose(cards, 5).forEach((five) => {
    const score = rank5(five);
    if (!top || cmp(score, top.score) > 0) top = { score, cards: five };
  });
  top.name = CATS[top.score[0]];
  return top;
}

// ------------------------------------------------------------- seating

const inHand = (state) => state.players.filter((p) => !p.out && !p.folded);

/** The next seat after `from`, going round, that passes `ok`. */
function nextSeat(state, from, ok) {
  const n = state.players.length;
  for (let i = 1; i <= n; i++) {
    const s = (from + i) % n;
    if (ok(state.players[s])) return s;
  }
  return -1;
}

function put(state, p, amount) {
  const n = Math.max(0, Math.min(amount, p.chips));
  p.chips -= n;
  p.bet += n;
  p.committed += n;
  if (p.chips === 0) p.allin = true;
  return n;
}

// ---------------------------------------------------------------- hands

function newHand(state) {
  const live = state.players.filter((p) => !p.out);
  if (live.length < 2 || state.hand >= MAX_HANDS) return finish(state);

  state.hand += 1;
  const level = Math.floor((state.hand - 1) / LEVEL_HANDS);
  state.sb = SMALL * Math.pow(2, level);
  state.bb = state.sb * 2;
  if (state.hand > 1 && (state.hand - 1) % LEVEL_HANDS === 0) {
    C.say(state, `Blinds go up to ${state.sb}/${state.bb}.`);
  }
  state.dealer = nextSeat(state, state.dealer, (p) => !p.out);

  state.deck = C.shuffle(K.deck());
  state.board = [];
  state.street = 'preflop';
  state.hands = state.players.map((p) => (p.out ? [] : [state.deck.pop(), state.deck.pop()]));
  state.players.forEach((p) => {
    p.bet = 0; p.committed = 0; p.folded = p.out; p.allin = false;
    p.acted = false; p.mayRaise = true; p.startChips = p.chips;
  });

  const heads = live.length === 2;
  state.sbSeat = heads ? state.dealer : nextSeat(state, state.dealer, (p) => !p.out);
  state.bbSeat = nextSeat(state, state.sbSeat, (p) => !p.out);
  put(state, state.players[state.sbSeat], state.sb);
  put(state, state.players[state.bbSeat], state.bb);
  state.currentBet = state.bb;
  state.minRaise = state.bb;
  C.say(state, `Hand ${state.hand}: ${state.players[state.dealer].name} has the button, blinds ${state.sb}/${state.bb}.`);
  progress(state, state.bbSeat);
}

/** Bets so far are swept into the middle; the street starts again at zero. */
function sweep(state) {
  state.players.forEach((p) => { p.bet = 0; });
  state.currentBet = 0;
}

function deal(state, n) {
  for (let i = 0; i < n; i++) state.board.push(state.deck.pop());
}

const NEXT = { preflop: ['flop', 3], flop: ['turn', 1], turn: ['river', 1] };

/** After every action: whose turn, or on to the next street, or the showdown. */
function progress(state, from) {
  for (;;) {
    const live = inHand(state);
    if (live.length === 1) return uncontested(state, live[0]);
    const canAct = live.filter((p) => !p.allin);
    const pending = new Set(canAct
      .filter((p) => p.bet < state.currentBet || (!p.acted && canAct.length > 1))
      .map((p) => p.seat));
    if (pending.size) {
      state.turn = nextSeat(state, from, (p) => pending.has(p.seat));
      return null;
    }
    sweep(state);
    if (state.street === 'river' || canAct.length <= 1) {
      deal(state, 5 - state.board.length);
      return showdown(state);
    }
    const [street, cards] = NEXT[state.street];
    state.street = street;
    deal(state, cards);
    state.minRaise = state.bb;
    canAct.forEach((p) => { p.acted = false; p.mayRaise = true; });
    from = state.dealer;
  }
}

/** Pots from what everyone has put in: a main pot, and a side pot at every
 *  all-in level. Folded chips count; folded players cannot win. */
function pots(state) {
  const levels = [...new Set(state.players.map((p) => p.committed).filter((n) => n > 0))]
    .sort((a, b) => a - b);
  const out = [];
  let prev = 0;
  levels.forEach((level) => {
    const amount = state.players.reduce((sum, p) =>
      sum + Math.min(p.committed, level) - Math.min(p.committed, prev), 0);
    const eligible = state.players.filter((p) => !p.folded && !p.out && p.committed >= level).map((p) => p.seat);
    prev = level;
    if (!amount) return;
    const last = out[out.length - 1];
    if (!eligible.length && last) { last.amount += amount; return; }
    if (last && last.eligible.join() === eligible.join()) { last.amount += amount; return; }
    out.push({ amount, eligible });
  });
  return out;
}

function uncontested(state, p) {
  const total = state.players.reduce((n, q) => n + q.committed, 0);
  p.chips += total;
  state.lastHand = {
    hand: state.hand, board: state.board.slice(), shown: [],
    pots: [{ amount: total, winners: [p.seat], name: null }]
  };
  C.say(state, `${p.name} takes ${total} — everyone else folded.`);
  return endHand(state);
}

function showdown(state) {
  const live = inHand(state);
  const ranked = {};
  live.forEach((p) => { ranked[p.seat] = best(state.hands[p.seat].concat(state.board)); });
  const results = pots(state).map((pot) => {
    let top = null, winners = [];
    pot.eligible.forEach((s) => {
      const d = top ? cmp(ranked[s].score, top) : 1;
      if (d > 0) { top = ranked[s].score; winners = [s]; } else if (d === 0) winners.push(s);
    });
    // split evenly; odd chips go to the winners nearest the button's left
    winners.sort((a, b) => ((a - state.dealer - 1 + 64) % state.players.length) -
      ((b - state.dealer - 1 + 64) % state.players.length));
    const share = Math.floor(pot.amount / winners.length);
    let odd = pot.amount - share * winners.length;
    winners.forEach((s) => { state.players[s].chips += share + (odd > 0 ? 1 : 0); odd -= 1; });
    return { amount: pot.amount, winners, name: ranked[winners[0]].name };
  });
  state.lastHand = {
    hand: state.hand, board: state.board.slice(),
    shown: live.map((p) => ({ seat: p.seat, cards: state.hands[p.seat].slice(), name: ranked[p.seat].name, best: ranked[p.seat].cards })),
    pots: results
  };
  results.forEach((r, i) => {
    const who = r.winners.map((s) => state.players[s].name).join(' and ');
    C.say(state, `${who} ${r.winners.length > 1 ? 'split' : 'wins'} ${results.length > 1 ? (i ? 'a side pot' : 'the main pot') : 'the pot'} of ${r.amount} with ${r.name.toLowerCase()}.`);
  });
  return endHand(state);
}

function endHand(state) {
  state.players.forEach((p) => {
    p.bet = 0;
    if (!p.out && p.chips === 0) {
      p.out = true;
      p.bustHand = state.hand;
      C.say(state, `${p.name} is out of chips.`);
    }
    p.score = p.chips;
  });
  state.turn = -1;
  newHand(state);
  return null;
}

function finish(state) {
  state.over = true;
  state.turn = -1;
  state.street = 'over';
  const top = [...state.players].sort((a, b) => b.chips - a.chips)[0];
  C.say(state, state.players.filter((p) => !p.out).length === 1
    ? `${top.name} has every chip.`
    : `Sixty hands played — ${top.name} has the biggest stack.`);
}

function create(seats) {
  const state = {
    game: 'holdem', players: C.players(seats.slice(0, MAX_PLAYERS)), turn: -1, hand: 0, dealer: -1,
    sb: SMALL, bb: SMALL * 2, sbSeat: -1, bbSeat: -1, street: 'preflop', deck: [], board: [], hands: [],
    currentBet: 0, minRaise: SMALL * 2, lastHand: null, log: [], over: false
  };
  state.players.forEach((p) => {
    Object.assign(p, { chips: START, bet: 0, committed: 0, folded: false, allin: false,
      out: false, acted: false, mayRaise: true, bustHand: 0, startChips: START, score: START });
  });
  // a random first button; newHand moves it on one
  state.dealer = Math.floor(Math.random() * state.players.length);
  newHand(state);
  return state;
}

// -------------------------------------------------------------- actions

function raiseTo(state, p, to) {
  const raise = to - state.currentBet;
  put(state, p, to - p.bet);
  if (raise >= state.minRaise) {
    state.minRaise = raise;
    // a full raise: everyone else has to answer it, and may raise again
    state.players.forEach((q) => {
      if (q !== p && !q.folded && !q.out && !q.allin) { q.acted = false; q.mayRaise = true; }
    });
  }
  state.currentBet = to;
}

/** Actions: fold · check · call · raise { to } (your total bet this round) · allin */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  const p = state.players[seat];
  const type = action && action.type;
  const toCall = Math.min(state.currentBet - p.bet, p.chips);

  if (type === 'fold') {
    p.folded = true;
    C.say(state, `${p.name} folds.`);
  } else if (type === 'check') {
    if (p.bet < state.currentBet) return { error: `It is ${toCall} to call.` };
    C.say(state, `${p.name} checks.`);
  } else if (type === 'call') {
    if (toCall <= 0) return { error: 'Nothing to call — check instead.' };
    put(state, p, toCall);
    C.say(state, p.allin ? `${p.name} calls all in for ${toCall}.` : `${p.name} calls ${toCall}.`);
  } else if (type === 'raise' || type === 'allin') {
    const most = p.bet + p.chips;
    const to = type === 'allin' ? most : Math.floor(Number(action.to));
    if (!Number.isFinite(to)) return { error: 'Say how much.' };
    if (to <= state.currentBet) {
      if (type !== 'allin') return { error: `Raise to more than ${state.currentBet}.` };
      put(state, p, p.chips);                                        // all in, and short of a call
      C.say(state, `${p.name} calls all in.`);
    } else {
      if (!p.mayRaise) return { error: 'The betting has not been reopened — call or fold.' };
      if (to > most) return { error: `You only have ${most}.` };
      if (to < state.currentBet + state.minRaise && to < most) {
        return { error: `The smallest raise is to ${state.currentBet + state.minRaise}.` };
      }
      const opened = state.currentBet === 0;
      raiseTo(state, p, to);
      C.say(state, `${p.name} ${p.allin ? 'goes all in for' : opened ? 'bets' : 'raises to'} ${to}.`);
    }
  } else {
    return { error: 'Unknown action.' };
  }
  p.acted = true;
  p.mayRaise = false;
  progress(state, seat);
  return { state };
}

// ---------------------------------------------------------------- views

function status(state) {
  const sorted = [...state.players].sort((a, b) =>
    (b.chips - a.chips) || (b.bustHand - a.bustHand) || (b.startChips - a.startChips) || (a.seat - b.seat));
  let place = 0, last = null;
  const standings = sorted.map((p, i) => {
    const key = p.chips + ':' + (p.chips ? 0 : p.bustHand + ':' + p.startChips);
    if (key !== last) { place = i + 1; last = key; }
    return { seat: p.seat, name: p.name, userId: p.userId, place, score: p.chips };
  });
  return { over: state.over, standings, winnerSeat: state.over ? standings[0].seat : null };
}

function view(state, seat) {
  const me = seat === undefined ? null : state.players[seat];
  const mine = me && seat === state.turn && !state.over;
  const toCall = me ? Math.min(Math.max(0, state.currentBet - me.bet), me.chips) : 0;
  const most = me ? me.bet + me.chips : 0;
  return {
    game: 'holdem', turn: state.turn, hand: state.hand, maxHands: MAX_HANDS,
    street: state.street, board: state.board, dealer: state.dealer,
    sbSeat: state.sbSeat, bbSeat: state.bbSeat, sb: state.sb, bb: state.bb,
    pot: state.players.reduce((n, p) => n + p.committed, 0),
    currentBet: state.currentBet,
    yourCards: (me && state.hands[seat]) || [],
    you: mine ? {
      toCall, canCheck: toCall === 0,
      canRaise: me.mayRaise && me.chips > toCall,
      minTo: Math.min(state.currentBet + state.minRaise, most), maxTo: most
    } : null,
    lastHand: state.lastHand,
    players: C.publicPlayers(state, (p) => ({
      chips: p.chips, bet: p.bet, folded: p.folded && !p.out, allin: p.allin, out: p.out
    })),
    log: state.log.slice(-12), over: state.over
  };
}

module.exports = {
  id: 'holdem', name: "Texas Hold'em", minPlayers: 2, maxPlayers: MAX_PLAYERS,
  create, act, view, status, best, rank5, cmp, pots
};
