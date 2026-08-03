/* UNO.
 *
 * Standard 108-card deck: per colour 0 once and 1-9 twice, plus two each of
 * skip / reverse / draw-two (100 cards), plus four wilds and four wild draw-fours.
 *
 * Rules implemented:
 *  - Play a card matching the current colour or the top card's value, or any wild.
 *  - Skip, reverse and draw-two behave normally; with two players a reverse acts
 *    as a skip.
 *  - Draw-two and draw-four make the next player draw and lose their turn.
 *  - If you cannot play you draw one card, and may play it immediately if legal.
 *  - You must call UNO as you play your second-to-last card. If you do not,
 *    anyone can catch you before the next card is played and you draw two.
 *  - When the draw pile runs out the discard pile is reshuffled back into it.
 *
 * Hands are private: view() only ever reveals the requesting seat's cards.
 */
'use strict';

const COLOURS = ['red', 'yellow', 'green', 'blue'];
const VALUES = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'reverse', 'draw2'];

let nextCardId = 1;
const card = (colour, value) => ({ id: nextCardId++, colour, value });

function buildDeck() {
  const deck = [];
  COLOURS.forEach((colour) => {
    deck.push(card(colour, '0'));
    for (let i = 1; i <= 9; i++) { deck.push(card(colour, String(i))); deck.push(card(colour, String(i))); }
    ['skip', 'reverse', 'draw2'].forEach((v) => { deck.push(card(colour, v)); deck.push(card(colour, v)); });
  });
  for (let i = 0; i < 4; i++) { deck.push(card('wild', 'wild')); deck.push(card('wild', 'wild4')); }
  return deck;
}

function shuffle(cards) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

function create(seats) {
  const deck = shuffle(buildDeck());
  const players = seats.map((s, i) => ({
    seat: i, name: s.name, userId: s.userId,
    hand: deck.splice(0, 7), calledUno: false, finished: false, place: null
  }));

  // The opening card cannot be a wild draw four; put those back and redraw.
  let first = deck.pop();
  while (first.value === 'wild4') { deck.unshift(first); first = deck.pop(); }

  const state = {
    game: 'uno',
    players,
    deck,
    discard: [first],
    colour: first.colour === 'wild' ? COLOURS[Math.floor(Math.random() * 4)] : first.colour,
    turn: 0,
    direction: 1,
    pendingDraw: 0,          // accumulated from draw2 / wild4
    drawnThisTurn: null,     // card drawn this turn that may still be played
    finishedCount: 0,
    unoWindow: null,         // { seat } who may still be caught
    log: [],
    over: false,
    winners: []
  };

  // The opening card's effect applies to the first player.
  if (first.value === 'skip') { state.turn = advance(state, 1); say(state, 'Opening skip — first player loses their turn.'); }
  else if (first.value === 'reverse') { state.direction = -1; state.turn = advance(state, 1); }
  else if (first.value === 'draw2') { state.pendingDraw = 2; }
  say(state, 'Game started.');
  return state;
}

function say(state, text) {
  state.log.push(text);
  if (state.log.length > 60) state.log = state.log.slice(-40);
}

/** Seat `steps` places along the current direction, skipping finished players. */
function advance(state, steps) {
  const n = state.players.length;
  let t = state.turn;
  let moved = 0;
  while (moved < steps) {
    t = (t + state.direction + n) % n;
    if (!state.players[t].finished) moved++;
    if (state.players.every((p) => p.finished)) break;
  }
  return t;
}

/** Refill the draw pile from the discard pile, keeping the top card. */
function ensureDeck(state, count) {
  if (state.deck.length >= count) return;
  const top = state.discard.pop();
  const recycled = state.discard.map((c) =>
    c.value === 'wild' || c.value === 'wild4' ? { ...c, colour: 'wild' } : c);
  state.deck = state.deck.concat(shuffle(recycled));
  state.discard = [top];
  say(state, 'Discard pile reshuffled into the draw pile.');
}

function drawCards(state, player, n) {
  const taken = [];
  for (let i = 0; i < n; i++) {
    ensureDeck(state, 1);
    if (!state.deck.length) break;         // pathological: nothing left anywhere
    taken.push(state.deck.pop());
  }
  player.hand.push(...taken);
  if (player.hand.length > 1) player.calledUno = false;
  return taken;
}

const topCard = (state) => state.discard[state.discard.length - 1];

function playable(state, c) {
  if (state.pendingDraw > 0) return false;   // must resolve the penalty first
  if (c.colour === 'wild') return true;
  const top = topCard(state);
  return c.colour === state.colour || c.value === top.value;
}

function finishIfDone(state, player) {
  if (player.hand.length !== 0) return false;
  player.finished = true;
  state.finishedCount += 1;
  player.place = state.finishedCount;
  state.winners.push(player.seat);
  say(state, `${player.name} went out in place ${player.place}!`);

  const remaining = state.players.filter((p) => !p.finished);
  if (remaining.length <= 1) {
    remaining.forEach((p) => { p.place = state.finishedCount + 1; });
    state.over = true;
    state.turn = -1;
  }
  return true;
}

/* Actions:
 *   { type:'play', card:<id>, colour:'red'|... }   colour required for wilds
 *   { type:'draw' }
 *   { type:'pass' }                                only after drawing
 *   { type:'uno' }                                 declare for yourself
 *   { type:'catch', seat:<n> }                     catch someone who forgot
 */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (!action) return { error: 'Unknown action.' };
  const me = state.players[seat];
  if (!me) return { error: 'You are not in this game.' };

  // --- catching a missed UNO can happen out of turn
  if (action.type === 'catch') {
    const target = state.players[Number(action.seat)];
    if (!state.unoWindow || !target || state.unoWindow.seat !== target.seat) {
      return { error: 'There is nobody to catch.' };
    }
    if (target.seat === seat) return { error: 'You cannot catch yourself.' };
    drawCards(state, target, 2);
    say(state, `${me.name} caught ${target.name} not saying UNO — two cards drawn.`);
    state.unoWindow = null;
    return { state };
  }

  if (action.type === 'uno') {
    if (me.hand.length > 2) return { error: 'Too early to call UNO.' };
    me.calledUno = true;
    if (state.unoWindow && state.unoWindow.seat === seat) state.unoWindow = null;
    say(state, `${me.name} called UNO!`);
    return { state };
  }

  if (seat !== state.turn) return { error: 'It is not your turn.' };

  // --- draw
  if (action.type === 'draw') {
    if (state.drawnThisTurn) return { error: 'You already drew — play that card or pass.' };

    if (state.pendingDraw > 0) {
      const n = state.pendingDraw;
      drawCards(state, me, n);
      state.pendingDraw = 0;
      say(state, `${me.name} drew ${n} and lost the turn.`);
      state.drawnThisTurn = null;
      state.unoWindow = null;
      state.turn = advance(state, 1);
      return { state };
    }

    const taken = drawCards(state, me, 1);
    const drawn = taken[0];
    say(state, `${me.name} drew a card.`);
    if (drawn && playable(state, drawn)) {
      state.drawnThisTurn = drawn.id;      // may play it or pass
      return { state };
    }
    state.drawnThisTurn = null;
    state.unoWindow = null;
    state.turn = advance(state, 1);
    return { state };
  }

  // --- pass (only legal right after drawing an unplayable-by-choice card)
  if (action.type === 'pass') {
    if (!state.drawnThisTurn) return { error: 'You can only pass after drawing.' };
    state.drawnThisTurn = null;
    state.unoWindow = null;
    say(state, `${me.name} passed.`);
    state.turn = advance(state, 1);
    return { state };
  }

  // --- play a card
  if (action.type !== 'play') return { error: 'Unknown action.' };

  const index = me.hand.findIndex((c) => c.id === Number(action.card));
  if (index < 0) return { error: 'You do not have that card.' };
  const chosen = me.hand[index];

  if (state.pendingDraw > 0) return { error: `Draw ${state.pendingDraw} first.` };
  if (state.drawnThisTurn && chosen.id !== state.drawnThisTurn) {
    return { error: 'You may only play the card you just drew.' };
  }
  if (!playable(state, chosen)) return { error: 'That card does not match.' };

  let colour = chosen.colour;
  if (chosen.colour === 'wild') {
    colour = String(action.colour || '');
    if (!COLOURS.includes(colour)) return { error: 'Choose a colour for the wild card.' };
  }

  me.hand.splice(index, 1);
  state.discard.push(chosen);
  state.colour = colour;
  state.drawnThisTurn = null;
  state.unoWindow = null;

  const label = chosen.colour === 'wild'
    ? `${chosen.value === 'wild4' ? 'a wild draw four' : 'a wild'} and chose ${colour}`
    : `${chosen.colour} ${chosen.value}`;
  say(state, `${me.name} played ${label}.`);

  // going out
  if (finishIfDone(state, me)) {
    if (state.over) return { state };
    state.turn = advance(state, 1);
    return { state };
  }

  // forgot to call UNO on the second-to-last card?
  if (me.hand.length === 1 && !me.calledUno) {
    state.unoWindow = { seat: me.seat };
  }
  if (me.hand.length !== 1) me.calledUno = false;

  // card effects
  let steps = 1;
  switch (chosen.value) {
    case 'skip':
      steps = 2;
      say(state, 'Next player is skipped.');
      break;
    case 'reverse':
      if (state.players.filter((p) => !p.finished).length === 2) {
        steps = 2;                       // heads-up: reverse acts as a skip
      } else {
        state.direction *= -1;
        say(state, 'Direction reversed.');
      }
      break;
    case 'draw2':
      state.pendingDraw = 2;
      break;
    case 'wild4':
      state.pendingDraw = 4;
      break;
    default:
      break;
  }

  state.turn = advance(state, steps);
  return { state };
}

/** Only `seat` sees their own hand; everyone else is a card count. */
function view(state, seat) {
  const mine = state.players[seat];
  return {
    game: 'uno',
    players: state.players.map((p) => ({
      seat: p.seat, name: p.name, cards: p.hand.length,
      calledUno: p.calledUno, finished: p.finished, place: p.place,
      catchable: !!(state.unoWindow && state.unoWindow.seat === p.seat)
    })),
    hand: mine ? mine.hand.map((c) => ({
      id: c.id, colour: c.colour, value: c.value, playable: playable(state, c)
    })) : [],
    top: topCard(state),
    colour: state.colour,
    turn: state.turn,
    direction: state.direction,
    pendingDraw: state.pendingDraw,
    mustPlayDrawn: state.drawnThisTurn,
    deckCount: state.deck.length,
    log: state.log.slice(-12),
    over: state.over
  };
}

const status = (state) => ({
  over: state.over,
  standings: [...state.players].sort((a, b) => (a.place || 99) - (b.place || 99))
    .map((p) => ({ seat: p.seat, name: p.name, userId: p.userId, place: p.place })),
  winnerSeat: state.winners.length ? state.winners[0] : null
});

module.exports = {
  id: 'uno',
  name: 'UNO',
  minPlayers: 2,
  maxPlayers: 6,
  create, act, view, status,
  COLOURS, buildDeck, playable
};
