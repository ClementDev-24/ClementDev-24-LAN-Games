'use strict';
/* Rules of the newer table games, checked on positions set up by hand. */
const test = require('node:test');
const assert = require('node:assert/strict');

const seats = (n) => Array.from({ length: n }, (_, i) => ({ name: 'P' + (i + 1), userId: 100 + i }));
const ok = (r) => { assert.ok(r && r.state, r && r.error); return r.state; };
const refused = (r, pattern) => { assert.ok(r && r.error, 'expected a refusal'); if (pattern) assert.match(r.error, pattern); };

// ----------------------------------------------------------- Crazy Eights
const Eights = require('../games/crazy8');

test('crazy eights: an eight needs a suit and then sets it', () => {
  const st = Eights.create(seats(2));
  st.turn = 0; st.discard = ['4C']; st.suit = 'C';
  st.hands[0] = ['8H', 'KD', '4S']; st.hands[1] = ['2D', '9S', 'KH'];
  refused(Eights.act(st, 0, { type: 'play', card: 'KD' }), /match/);
  refused(Eights.act(st, 0, { type: 'play', card: '8H' }), /suit/);
  ok(Eights.act(st, 0, { type: 'play', card: '8H', suit: 'D' }));
  assert.equal(st.suit, 'D');
  assert.deepEqual(Eights.playable(st, 1), ['2D']);
});

test('crazy eights: draw before passing; going out scores what the others hold', () => {
  const st = Eights.create(seats(3));
  st.turn = 0; st.discard = ['4C']; st.suit = 'C';
  st.hands = [['5C'], ['KS', '8D'], ['AH', '3S']];
  refused(Eights.act(st, 0, { type: 'pass' }), /Draw/);
  ok(Eights.act(st, 0, { type: 'draw' }));
  refused(Eights.act(st, 0, { type: 'draw' }), /already/);
  st.hands[0] = ['5C'];
  ok(Eights.act(st, 0, { type: 'play', card: '5C' }));
  // K 10 + 8 50 + A 1 + 3 = 64
  assert.equal(st.players[0].score, 64);
  assert.equal(st.lastRound.winner, 0);
  assert.equal(st.round, 2, 'a new round is dealt');
});

// ----------------------------------------------------------------- Spades
const Spades = require('../games/spades');

function spadesHand(bids, won) {
  const st = Spades.create(seats(4));
  st.bids = bids; st.won = won;
  return st;
}

test('spades: contracts, bags and sets', () => {
  let st = spadesHand([4, 2, 3, 2], [5, 2, 4, 2]);
  assert.equal(Spades.scoreTeam(st, 0).points, 72);         // bid 7, took 9: 70 + 2 bags
  assert.equal(st.teams[0].bags, 2);
  assert.equal(Spades.scoreTeam(st, 1).points, 40);         // bid 4, took 4
  st = spadesHand([5, 0, 4, 0], [4, 0, 4, 5]);
  assert.equal(Spades.scoreTeam(st, 0).points, -90);        // bid 9, took 8: set
});

test('spades: nil is a hundred either way, and its tricks are only bags', () => {
  let st = spadesHand([0, 3, 4, 3], [0, 3, 5, 5]);
  assert.equal(Spades.scoreTeam(st, 0).points, 100 + 40 + 1);
  st = spadesHand([0, 3, 4, 3], [2, 3, 3, 5]);
  // nil broken (-100); partner bid 4 took 3 — the nil bidder's two do not help: set (-40); 2 bags
  assert.equal(Spades.scoreTeam(st, 0).points, -100 - 40 + 2);
});

test('spades: the tenth bag costs a hundred', () => {
  const st = spadesHand([3, 1, 3, 1], [5, 1, 5, 1]);
  st.teams[0].bags = 7;
  const r = Spades.scoreTeam(st, 0);                        // bid 6, took 10: 60 + 4 bags, then -100
  assert.equal(r.penalty, 100);
  assert.equal(r.points, 64 - 100);
  assert.equal(st.teams[0].bags, 1);
});

test('spades: no spade lead until broken, and spades trump', () => {
  const st = Spades.create(seats(4));
  st.phase = 'play'; st.turn = 0; st.trick = []; st.broken = false;
  st.hands = [['AS', '2H'], ['KH', '3S'], ['QH', '4C'], ['JH', '5D']];
  refused(Spades.act(st, 0, { type: 'play', card: 'AS' }), /not broken/);
  ok(Spades.act(st, 0, { type: 'play', card: '2H' }));
  refused(Spades.act(st, 1, { type: 'play', card: '3S' }), /follow/);
  ok(Spades.act(st, 1, { type: 'play', card: 'KH' }));
  st.hands[2] = ['4C', '2S'];
  ok(Spades.act(st, 2, { type: 'play', card: '2S' }));      // no hearts left: trumps in
  ok(Spades.act(st, 3, { type: 'play', card: 'JH' }));
  assert.equal(st.lastTrick.winner, 2);
  assert.equal(st.broken, true);
});

// --------------------------------------------------------------- Hold'em
const Holdem = require('../games/holdem');

test("hold'em: hand ranks, including the wheel", () => {
  const r = (s) => Holdem.best(s.split(' ')).score;
  const order = [
    'AS KS QS JS TS 2D 3C',       // straight flush
    '9S 9H 9D 9C 2H 3D 4C',       // quads
    'KS KH KD 2C 2H 7D 8S',       // full house
    'AH 9H 7H 4H 2H KD QS',       // flush
    '6S 5H 4D 3C 2H KD QS',       // six-high straight
    'AS 2H 3D 4C 5H 9D JS',       // the wheel, five-high
    'QS QH QD 7C 2H 3D 9S',       // trips
    'JS JH 4D 4C AH 7D 9S',       // two pair
    'TS TH AD 7C 3H 2D 9S',       // pair
    'AS QH 9D 7C 4H 3D 2S'        // high card
  ];
  for (let i = 1; i < order.length; i++) assert.ok(Holdem.cmp(r(order[i - 1]), r(order[i])) > 0, order[i - 1] + ' beats ' + order[i]);
  assert.equal(Holdem.best('AS 2H 3D 4C 5H 9D JS'.split(' ')).name, 'Straight');
  // kickers decide between two pairs of aces
  assert.ok(Holdem.cmp(r('AS AH KD 7C 3H 2D 4S'), r('AD AC QD 7S 3C 2H 4D')) > 0);
});

test("hold'em: all-ins make side pots", () => {
  const st = Holdem.create(seats(3));
  st.players.forEach((p) => { p.folded = false; p.out = false; });
  st.players[0].committed = 100; st.players[1].committed = 300; st.players[2].committed = 300;
  assert.deepEqual(Holdem.pots(st), [{ amount: 300, eligible: [0, 1, 2] }, { amount: 400, eligible: [1, 2] }]);
  st.players[2].folded = true;                              // folded chips stay in, the folder cannot win
  assert.deepEqual(Holdem.pots(st), [{ amount: 300, eligible: [0, 1] }, { amount: 400, eligible: [1] }]);
});

test("hold'em: heads-up, the button posts the small blind and acts first", () => {
  const st = Holdem.create(seats(2));
  assert.equal(st.sbSeat, st.dealer);
  assert.equal(st.turn, st.dealer);
  assert.equal(st.players[st.bbSeat].bet, 20);
});

test("hold'em: a short all-in does not reopen the raising", () => {
  const st = Holdem.create(seats(3));
  const x = st.turn;                                         // first to act, the button
  ok(Holdem.act(st, x, { type: 'raise', to: 100 }));
  const y = st.turn;                                         // small blind, 10 in
  st.players[y].chips = 140;                                 // all in makes 150: a raise of 50, short of 80
  ok(Holdem.act(st, y, { type: 'allin' }));
  assert.equal(st.currentBet, 150);
  const z = st.turn;                                         // big blind has not acted: may raise
  assert.ok(Holdem.view(st, z).you.canRaise);
  ok(Holdem.act(st, z, { type: 'call' }));
  assert.equal(st.turn, x);
  assert.equal(Holdem.view(st, x).you.canRaise, false);
  refused(Holdem.act(st, x, { type: 'raise', to: 400 }), /reopened/);
  ok(Holdem.act(st, x, { type: 'call' }));
  assert.equal(st.street, 'flop');
});

test("hold'em: everyone folding hands the blinds over", () => {
  const st = Holdem.create(seats(3));
  const bb = st.bbSeat, hand = st.hand;
  ok(Holdem.act(st, st.turn, { type: 'fold' }));
  ok(Holdem.act(st, st.turn, { type: 'fold' }));
  assert.equal(st.hand, hand + 1);
  assert.deepEqual(st.lastHand.pots, [{ amount: 30, winners: [bb], name: null }]);
});

// ----------------------------------------------------------------- Gomoku
const Gomoku = require('../games/gomoku');

test('gomoku: four is not enough, five wins, six counts too', () => {
  const st = Gomoku.create(seats(2));
  const place = (seat, x, y) => ok(Gomoku.act(st, seat, { type: 'place', x, y }));
  for (let i = 0; i < 4; i++) { place(0, i, 7); if (i < 3) place(1, i, 0); }
  assert.equal(st.over, false);
  place(1, 14, 14);
  place(0, 5, 7);                                            // a gap at 4: five apart, not five in a row
  assert.equal(st.over, false);
  place(1, 13, 14);
  place(0, 4, 7);                                            // fills it: six in a row
  assert.equal(st.over, true);
  assert.equal(st.line.length, 6);
  refused(Gomoku.act(st, 1, { type: 'place', x: 9, y: 9 }), /over/);
});

// ------------------------------------------------------------- Backgammon
const BG = require('../games/backgammon');
const empty = () => ({ board: new Array(24).fill(0), bar: [0, 0], off: [0, 0] });

test('backgammon: 167 pips each at the start', () => {
  const st = BG.create(seats(2));
  assert.equal(BG.pips(st, 0), 167);
  assert.equal(BG.pips(st, 1), 167);
});

test('backgammon: a checker on the bar comes in first, and a closed board keeps it out', () => {
  const P = empty();
  P.board[12] = 14; P.bar[0] = 1;
  for (let i = 18; i < 24; i++) P.board[i] = -2;
  assert.deepEqual(BG.legalMoves(P, 0, [3, 5]), []);
  P.board[21] = 0;                                           // the 4-point opens (index 24 - 3 = 21)
  const moves = BG.legalMoves(P, 0, [3, 5]);
  assert.ok(moves.length && moves.every((m) => m.from === -1 || m.from === 21 || m.from === 12));
  assert.ok(moves.some((m) => m.from === -1 && m.die === 3 && m.to === 21));
  assert.ok(!moves.some((m) => m.from === 12 && m.die === 5), 'nothing else moves while one is on the bar');
});

test('backgammon: when only one die can be played it must be the larger', () => {
  const P = empty();
  // ivory's last checker on the 6-point (index 5) with charcoal blocking 6 → index 1? Build it plainly:
  P.board[10] = 1;                     // ivory on the 11-point
  P.board[9] = -2;                     // a 1 is blocked (to index 9)
  P.board[4] = -2;                     // 1 then 5 → index 4: blocked; 5 then 1 → index 5 then 4: blocked
  P.board[0] = 14;                     // the rest of ivory is home but not all are, so no bearing off
  P.board[23] = -13;
  const moves = BG.legalMoves(P, 0, [1, 5]);
  assert.deepEqual(moves.map((m) => [m.from, m.die]).filter((m) => m[0] === 10), [[10, 5]]);
});

test('backgammon: bearing off — exact die, or a bigger one from the furthest point', () => {
  const P = empty();
  P.board[3] = 2; P.board[1] = 1; P.off[0] = 12; P.board[23] = -15;
  const moves = BG.legalMoves(P, 0, [6, 2]);
  assert.ok(moves.some((m) => m.from === 3 && m.die === 6 && m.to === 'off'), 'a 6 takes the furthest, on the 4-point');
  assert.ok(!moves.some((m) => m.from === 1 && m.die === 6), 'not a nearer one while the 4-point is filled');
  assert.ok(moves.some((m) => m.from === 1 && m.die === 2 && m.to === 'off'));
});

test('backgammon: a hit goes to the bar; bearing off the last wins a gammon', () => {
  const st = BG.create(seats(2));
  Object.assign(st, empty(), { turn: 0, phase: 'move', dice: [1] });
  st.board[0] = 1; st.off[0] = 14; st.board[20] = -15;
  assert.ok(BG.legalMoves(st, 0, [1]).length);
  ok(BG.act(st, 0, { type: 'move', from: 0, die: 1 }));
  assert.equal(st.over, true);
  assert.equal(st.players[0].score, 2);                      // none of charcoal's off, none in ivory's home
  const st2 = BG.create(seats(2));
  Object.assign(st2, empty(), { turn: 0, phase: 'move', dice: [2] });
  st2.board[5] = 1; st2.board[3] = -1; st2.board[0] = 14; st2.board[20] = -14;
  ok(BG.act(st2, 0, { type: 'move', from: 5, die: 2 }));
  assert.equal(st2.bar[1], 1);
  assert.equal(st2.board[3], 1);
});

// ------------------------------------------------------------ Liar's Dice
const Liars = require('../games/liars');

test("liar's dice: bids climb, ones are wild, and a call costs someone a die", () => {
  const st = Liars.create(seats(3));
  st.turn = 0;
  st.cups = [[1, 3, 3, 5, 6], [2, 3, 4, 4, 6], [1, 1, 2, 5, 5]];
  refused(Liars.act(st, 0, { type: 'bid', n: 2, face: 1 }), /wild/);
  refused(Liars.act(st, 0, { type: 'call' }), /no bid/);
  ok(Liars.act(st, 0, { type: 'bid', n: 4, face: 3 }));
  refused(Liars.act(st, 1, { type: 'bid', n: 4, face: 2 }), /more dice|higher/);
  ok(Liars.act(st, 1, { type: 'bid', n: 5, face: 3 }));
  ok(Liars.act(st, 2, { type: 'call' }));                    // 3s: two, plus three ones = 6 ≥ 5: stands
  assert.equal(st.reveal.found, 6);
  assert.equal(st.reveal.loser, 2);
  assert.equal(st.players[2].count, 4);
  assert.equal(st.turn, 2, 'the loser opens');
});

test("liar's dice: the last one with dice wins", () => {
  const st = Liars.create(seats(2));
  st.players[0].count = 1; st.players[1].count = 1;
  st.cups = [[4], [2]]; st.turn = 0;
  ok(Liars.act(st, 0, { type: 'bid', n: 2, face: 4 }));
  ok(Liars.act(st, 1, { type: 'call' }));
  assert.equal(st.over, true);
  assert.deepEqual(Liars.status(st).standings.map((s) => [s.seat, s.place]), [[1, 1], [0, 2]]);
});

// ----------------------------------------------------------------- Farkle
const Farkle = require('../games/farkle');

test('farkle: scoring dice', () => {
  const s = (d) => Farkle.scoreAll(d);
  assert.equal(s([1]), 100);
  assert.equal(s([5, 5]), 100);
  assert.equal(s([2, 2, 2]), 200);
  assert.equal(s([1, 1, 1]), 1000);
  assert.equal(s([4, 4, 4, 4]), 800);
  assert.equal(s([3, 3, 3, 3, 3, 3]), 2400);
  assert.equal(s([1, 2, 3, 4, 5, 6]), 1500);
  assert.equal(s([2, 2, 3, 3, 6, 6]), 1500);
  assert.equal(s([1, 1, 1, 5]), 1050);
  assert.equal(s([2]), -1);
  assert.equal(s([1, 2]), -1);
  assert.equal(Farkle.scores([2, 3, 4, 6, 6, 2]), false);
  assert.equal(Farkle.scores([2, 3, 4, 6, 6, 5]), true);
});

test('farkle: keep, roll on, bank; a farkle loses the turn', () => {
  const st = Farkle.create(seats(2));
  st.rolled = true; st.dice = [1, 5, 2, 3, 4, 6]; st.left = 6;
  refused(Farkle.act(st, 0, { type: 'bank', keep: [0, 2] }), /score/);
  refused(Farkle.act(st, 0, { type: 'bank', keep: [] }), /at least/);
  ok(Farkle.act(st, 0, { type: 'bank', keep: [0, 1, 2, 3, 4, 5] }));   // a straight
  assert.equal(st.players[0].score, 1500);
  assert.equal(st.turn, 1);
  // seat 2 keeps a 1, rolls on, and farkles
  st.rolled = true; st.dice = [1, 2, 3, 4, 6, 6]; st.left = 6;
  // the five dice left come up 2 3 4 6 2: nothing scores
  const faces = [0.2, 0.4, 0.55, 0.9, 0.2];
  const real = Math.random; Math.random = () => faces.shift();
  try { ok(Farkle.act(st, 1, { type: 'roll', keep: [0] })); } finally { Math.random = real; }
  assert.equal(st.players[1].score, 0);
  assert.equal(st.turn, 0);
  assert.equal(st.lastTurn.farkle, true);
});

test('farkle: passing the target gives everyone else one last turn', () => {
  const st = Farkle.create(seats(3));
  st.players[0].score = 4900;
  st.rolled = true; st.dice = [1, 2, 3, 4, 6, 6]; st.left = 6;
  ok(Farkle.act(st, 0, { type: 'bank', keep: [0] }));
  assert.equal(st.finalFrom, 0);
  for (const seat of [1, 2]) {
    assert.equal(st.over, false);
    st.rolled = true; st.dice = [5, 2, 3, 4, 6, 6]; st.left = 6;
    ok(Farkle.act(st, seat, { type: 'bank', keep: [0] }));
  }
  assert.equal(st.over, true);
  assert.equal(Farkle.status(st).standings[0].seat, 0);
});

// ------------------------------------------------------------ Typing Race
const Typing = require('../games/typing');

test('typing race: only the correct prefix counts, and finishing order scores', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 });
  const st = Typing.create(seats(3));
  Typing.tick(st, Date.now() + 3001);
  assert.equal(st.phase, 'race');
  const target = st.sentences[st.index];
  Typing.input(st, 0, { text: target.slice(0, 5) + 'X' });
  assert.equal(st.players[0].typed, 5);
  assert.equal(st.players[0].typo, true);
  t.mock.timers.tick(20000);
  Typing.input(st, 1, { text: target });
  Typing.input(st, 0, { text: target });
  assert.equal(st.players[1].score, 100);
  assert.equal(st.players[0].score, 80);
  assert.ok(st.players[1].wpm > 0);
  Typing.input(st, 2, { text: target });
  assert.equal(Typing.tick(st, Date.now()), 'state');
  assert.equal(st.phase, 'reveal');
});

// ------------------------------------------------------------ Odd One Out
const Odd = require('../games/oddone');

function oddGame(n) {
  const st = Odd.create(seats(n));
  st.r.odd = n - 1; st.r.word = 'banana'; st.r.cat = 'Fruit';
  st.turn = 0; st.r.clues = [];
  return st;
}

test('odd one out: the odd one cannot see the word, nor can anyone watching', () => {
  const st = oddGame(4);
  assert.equal(Odd.view(st, 0).word, 'banana');
  assert.equal(Odd.view(st, 3).word, null);
  assert.equal(Odd.view(st, 3).youAreOdd, true);
  assert.equal(Odd.view(st, undefined).word, null);
  assert.equal(Odd.view(st, undefined).category, 'Fruit');
});

test('odd one out: clues in turn, then votes; caught, the odd one may still steal it', () => {
  const st = oddGame(4);
  refused(Odd.act(st, 1, { type: 'clue', text: 'yellow' }), /turn/);
  refused(Odd.act(st, 0, { type: 'clue', text: 'Bananas' }), /away/);
  for (let s = 0; s < 4; s++) ok(Odd.act(st, s, { type: 'clue', text: 'clue' + s }));
  assert.equal(st.phase, 'vote');
  refused(Odd.act(st, 2, { type: 'vote', seat: 2 }), /yourself/);
  ok(Odd.act(st, 0, { type: 'vote', seat: 3 }));
  assert.equal(Odd.view(st, 1).votes, null, 'votes stay hidden until counted');
  ok(Odd.act(st, 1, { type: 'vote', seat: 3 }));
  ok(Odd.act(st, 2, { type: 'vote', seat: 0 }));
  ok(Odd.act(st, 3, { type: 'vote', seat: 0 }));             // 3 is caught: two votes to one... 0 has two too
  assert.equal(st.r.caught, false, 'a tie at the top lets them off');
  assert.equal(st.players[3].score, 3);
  assert.equal(st.players[0].score, 1);
  assert.equal(st.players[1].score, 1);
});

test('odd one out: caught and the guess is right — two points to them', () => {
  const st = oddGame(3);
  for (let s = 0; s < 3; s++) ok(Odd.act(st, s, { type: 'clue', text: 'c' + s }));
  ok(Odd.act(st, 0, { type: 'vote', seat: 2 }));
  ok(Odd.act(st, 1, { type: 'vote', seat: 2 }));
  ok(Odd.act(st, 2, { type: 'vote', seat: 0 }));
  assert.equal(st.phase, 'guess');
  refused(Odd.act(st, 0, { type: 'guess', text: 'banana' }), /Only/);
  ok(Odd.act(st, 2, { type: 'guess', text: 'Banana' }));
  assert.equal(st.players[2].score, 2);
  assert.equal(st.players[0].score, 1);
  assert.equal(st.phase, 'reveal');
});

// ---------------------------------------------------------- Falling Blocks
const Blocks = require('../games/blocks');

function blocksGame() {
  const st = Blocks.create(seats(2));
  const now = Date.now() + 3001;
  Blocks.tick(st, now);
  assert.equal(st.phase, 'play');
  return { st, now };
}

test('falling blocks: two rows at once send one row of rubbish', () => {
  const { st, now } = blocksGame();
  const w = st.wells[0];
  // bottom two rows full except the first two columns; an O piece fills the gap
  for (let y = 18; y < 20; y++) for (let x = 2; x < 10; x++) w.well[y * 10 + x] = 2;
  w.piece = { t: 1, r: 0, x: 0, y: 0 };
  Blocks.input(st, 0, { fire: true });
  Blocks.tick(st, now + 50);
  assert.equal(w.lines, 2);
  assert.equal(w.well.filter((c) => c >= 0).length, 0, 'the well is clear again');
  assert.deepEqual(st.wells[1].pending, [1]);
  // the rubbish arrives when they next lock a piece without clearing
  const o = st.wells[1];
  o.piece = { t: 1, r: 0, x: 0, y: 0 };
  Blocks.input(st, 1, { fire: true });
  Blocks.tick(st, now + 100);
  const bottom = o.well.slice(190, 200);
  assert.equal(bottom.filter((c) => c === 7).length, 9, 'a rubbish row with one gap');
});

test('falling blocks: quick taps that land in the same tick each move the piece', () => {
  const { st, now } = blocksGame();
  const w = st.wells[0];
  w.piece = { t: 1, r: 0, x: 4, y: 0 };
  for (let i = 0; i < 3; i++) { Blocks.input(st, 0, { l: true }); Blocks.input(st, 0, {}); }
  Blocks.tick(st, now + 50);
  assert.equal(w.piece.x, 1, 'three taps, three columns');
  // a flood of taps stops at the wall instead of looping
  for (let i = 0; i < 500; i++) { Blocks.input(st, 0, { l: true }); Blocks.input(st, 0, {}); }
  Blocks.tick(st, now + 100);
  assert.equal(w.piece.x, 0);
});

test('falling blocks: no room for the next piece knocks you out and ends the round', () => {
  const { st, now } = blocksGame();
  const w = st.wells[1];
  // stacked to two rows from the top, a gap in every row so nothing clears
  for (let y = 2; y < 20; y++) for (let x = 1; x < 10; x++) w.well[y * 10 + x] = 3;
  w.piece = { t: 1, r: 0, x: 4, y: 0 };                      // an O locks in the last two rows…
  Blocks.input(st, 1, { fire: true });                       // …and the next piece has nowhere to go
  Blocks.tick(st, now + 50);
  assert.equal(w.alive, false);
  assert.equal(st.phase, 'roundEnd');
  assert.equal(st.players[0].rounds, 1);
});

// ---------------------------------------------------------------- Mini Golf
const Golf = require('../games/golf');

function golfPlaying(n, hole) {
  const st = Golf.create(seats(n));
  if (hole) { st.hole = hole; st.balls.forEach((b) => { b.x = Golf.HOLES[hole].tee[0]; b.y = Golf.HOLES[hole].tee[1]; }); }
  st.phase = 'play'; st.until = Date.now() + 60000;
  return st;
}

test('mini golf: a gentle putt drops, a hard one runs over the cup', () => {
  const lane = { course: [[0, 0], [2000, 0], [2000, 500], [0, 500]], cup: [400, 250] };   // long enough not to bounce back
  assert.equal(Golf.simulate(lane, [340, 250], 0, 0.2).result, 'holed');
  const hard = Golf.simulate(lane, [340, 250], 0, 1);
  assert.notEqual(hard.result, 'holed');
  assert.ok(hard.x > 450, 'it kept rolling past');
});

test('mini golf: water costs a stroke and puts the ball back', () => {
  const st = golfPlaying(2, 2);                         // The Moat: water straight ahead of the tee
  const tee = Golf.HOLES[2].tee;
  ok(Golf.act(st, 0, { type: 'shoot', angle: 0, power: 0.6 }));
  const b = st.balls[0];
  assert.equal(b.shot.result, 'water');
  assert.equal(b.strokes, 2);
  assert.deepEqual([Math.round(b.x), Math.round(b.y)], tee);
  refused(Golf.act(st, 0, { type: 'shoot', angle: 0, power: 0.3 }), /rolling/);
});

test('mini golf: seven strokes picks up for eight; the clock adds two; fewest wins', () => {
  const st = golfPlaying(2);
  const b0 = st.balls[0];
  for (let i = 0; i < 7; i++) {
    b0.busyUntil = 0;
    ok(Golf.act(st, 0, { type: 'shoot', angle: Math.PI, power: 0.05 }));   // dribble backwards
  }
  assert.equal(b0.strokes, 8);
  assert.equal(b0.done, true);
  refused(Golf.act(st, 0, { type: 'shoot', angle: 0, power: 0.5 }), /finished/);
  ok(Golf.act(st, 1, { type: 'shoot', angle: Math.PI, power: 0.05 }));
  st.balls.forEach((b) => { b.busyUntil = 0; });
  st.until = Date.now() - 1;
  assert.equal(Golf.tick(st, Date.now()), 'state');
  assert.equal(st.phase, 'holeEnd');
  assert.equal(st.players[1].cards[0], 3, 'one stroke taken plus two for the clock');
  assert.equal(Golf.status(st).standings[0].seat, 1);
});

test('mini golf: the round ends after the last hole', () => {
  const st = golfPlaying(2, Golf.HOLES.length - 1);
  st.balls.forEach((b) => { b.done = true; b.strokes = 3; });
  Golf.tick(st, Date.now());
  assert.equal(st.over, true);
});

// ------------------------------------------------------------------ Curling
const Curl = require('../games/curling');

function stone(id, team, x, y) {
  return { id, team, x, y, vx: 0, vy: 0, r: Curl.STONE, m: 1, spin: 1, curl: false, touched: false, rot: 0, out: false };
}

test('curling: the nearest team scores each stone inside the other side\'s best', () => {
  const st = Curl.create(seats(2));
  st.stones = [stone(1, 0, Curl.TEE + 10, 0), stone(2, 0, Curl.TEE - 50, 20), stone(3, 1, Curl.TEE, 90),
    stone(4, 0, Curl.TEE + 150, 0), stone(5, 1, Curl.TEE + 400, 0)];
  assert.deepEqual(Curl.scoreEnd(st), { team: 0, points: 2 });
  st.stones = [stone(1, 1, Curl.TEE + 400, 0)];
  assert.deepEqual(Curl.scoreEnd(st), { team: null, points: 0 });
});

test('curling: a throw runs, short stones come off, and the teams alternate', () => {
  const st = Curl.create(seats(2));
  assert.equal(st.thrower, 0);
  refused(Curl.act(st, 1, { type: 'throw', broom: 0, weight: 0.5, spin: 1 }), /not your/);
  ok(Curl.act(st, 0, { type: 'throw', broom: 0, weight: 0, spin: 1 }));   // lightest weight: short of the hog
  let now = Date.now();
  for (let i = 0; i < 400 && st.phase === 'run'; i++) Curl.tick(st, now += 50);
  assert.equal(st.phase, 'settle');
  assert.equal(st.stones.length, 0, 'the short stone was removed');
  Curl.tick(st, now += 2000);
  assert.equal(st.phase, 'aim');
  assert.equal(st.thrower, 1);
});

test('curling: sweeping carries a stone further and straighter', () => {
  const run = (sweep) => {
    const v = Curl.speedFor(0.35);
    const s = Object.assign(stone(1, 0, 0, 0), { vx: v, curl: true });
    const st = { stones: [s], live: 1, sweeping: sweep };
    for (let i = 0; i < 4000 && (s.vx || s.vy); i++) Curl.step(st, 1 / 120);
    return s;
  };
  const plain = run(false), swept = run(true);
  assert.ok(swept.x > plain.x + 150, `swept ${swept.x} vs ${plain.x}`);
  assert.ok(Math.abs(swept.y) < Math.abs(plain.y));
});

// --------------------------------------------------------------- Blob Arena
const Blobs = require('../games/blobs');

function blobsPlaying(n) {
  const st = Blobs.create(seats(n));
  st.phase = 'play'; st.until = Date.now() + 60000;
  st.blobs.forEach((b) => { b.shieldUntil = 0; });
  st.mines = [];
  return st;
}

test('blob arena: a blob a fifth bigger swallows a smaller one it covers', () => {
  const st = blobsPlaying(2);
  const [a, b] = st.blobs;
  Object.assign(a, { x: 500, y: 500, m: 100, r: Blobs.radius(100) });
  Object.assign(b, { x: 510, y: 500, m: 90, r: Blobs.radius(90) });
  Blobs.tick(st, Date.now());
  assert.equal(b.alive, true, 'not big enough yet');
  Object.assign(b, { m: 40, r: Blobs.radius(40) });
  assert.equal(Blobs.tick(st, Date.now()), 'state');
  assert.equal(b.alive, false);
  assert.ok(a.m > 130);
  assert.equal(st.players[0].eats, 1);
});

test('blob arena: food lands in the same place on every screen and frames carry it only when it changes', () => {
  const st = blobsPlaying(2);
  assert.deepEqual(Blobs.foodAt(st.seed, st.size, 5, 3), Blobs.foodAt(st.seed, st.size, 5, 3));
  st.food.forEach(([x, y]) => assert.ok(x >= 0 && y >= 0 && x <= st.size && y <= st.size));
  Blobs.frame(st);
  st.blobs.forEach((b) => { b.x = 200; b.y = 200; b.in = { ax: 0, ay: 0 }; });
  st.food = st.food.map(() => [st.size - 5, st.size - 5]);    // nothing within reach
  const f = Blobs.frame(st);
  assert.equal(f.food, undefined);
  st.food[0] = [st.blobs[0].x, st.blobs[0].y];
  Blobs.tick(st, Date.now());
  assert.equal(typeof Blobs.frame(st).food, 'string');
});

test('blob arena: a mine bursts a big blob but not a small one', () => {
  const st = blobsPlaying(2);
  const [a, b] = st.blobs;
  st.mines = [{ x: 300, y: 300 }];
  Object.assign(a, { x: 300, y: 300, m: 300, r: Blobs.radius(300) });
  Object.assign(b, { x: 1500, y: 1500, m: 30, r: Blobs.radius(30) });
  Blobs.tick(st, Date.now());
  assert.ok(a.m < 180, 'lost almost half');
  assert.ok(st.crumbs.length >= 6);
  Object.assign(b, { x: st.mines[0].x, y: st.mines[0].y });
  const before = b.m;
  Blobs.tick(st, Date.now());
  assert.ok(b.m >= before - 1);
});

// ----------------------------------------------------------------------- Go
const Go = require('../games/go');
const at = (x, y) => y * 9 + x;

function goBoard(black, white) {
  const st = Go.create(seats(2));
  black.forEach(([x, y]) => { st.board[at(x, y)] = 0; });
  white.forEach(([x, y]) => { st.board[at(x, y)] = 1; });
  st.history = [st.board.map((c) => (c === -1 ? '.' : c)).join('')];
  return st;
}

test('go: surrounding a stone captures it; suicide is refused', () => {
  const st = goBoard([[3, 4], [5, 4], [4, 3]], [[4, 4]]);
  ok(Go.act(st, 0, { type: 'place', x: 4, y: 5 }));
  assert.equal(st.board[at(4, 4)], -1);
  assert.equal(st.captures[0], 1);
  const s2 = goBoard([[1, 0], [0, 1]], []);
  s2.turn = 1;
  refused(Go.act(s2, 1, { type: 'place', x: 0, y: 0 }), /liberty/);
});

test('go: ko — the stone just taken cannot be retaken at once', () => {
  //  . B W .      black takes at (2,1); white may not take back at (1,1) straight away
  //  B W . W
  //  . B W .
  const st = goBoard([[1, 0], [0, 1], [1, 2]], [[2, 0], [1, 1], [3, 1], [2, 2]]);
  ok(Go.act(st, 0, { type: 'place', x: 2, y: 1 }));
  assert.equal(st.board[at(1, 1)], -1);
  refused(Go.act(st, 1, { type: 'place', x: 1, y: 1 }), /ko/);
  ok(Go.act(st, 1, { type: 'place', x: 7, y: 7 }));
  ok(Go.act(st, 0, { type: 'place', x: 7, y: 1 }));
  ok(Go.act(st, 1, { type: 'place', x: 1, y: 1 }));          // allowed now
});

test('go: two passes count area plus komi', () => {
  const st = goBoard([[4, 0], [4, 1], [4, 2], [4, 3], [4, 4], [4, 5], [4, 6], [4, 7], [4, 8]], []);
  ok(Go.act(st, 0, { type: 'pass' }));
  ok(Go.act(st, 1, { type: 'pass' }));
  assert.equal(st.over, true);
  assert.deepEqual(st.result.totals, [81, Go.KOMI]);
  assert.equal(Go.status(st).standings[0].seat, 0);
});

test('go: resigning hands the game over', () => {
  const st = goBoard([], []);
  ok(Go.act(st, 0, { type: 'resign' }));
  const r = Go.status(st);
  assert.equal(r.winnerSeat, 1);
  assert.equal(r.standings[0].seat, 1);
});
