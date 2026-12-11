/* A standard 52-card pack, for hearts and bluff.
 *
 * A card is a string: rank then suit, "QS" for the queen of spades, "TD" for
 * the ten of diamonds. Short strings travel well over the socket and are easy
 * to read in a log line. */
'use strict';

const SUITS = ['S', 'H', 'D', 'C'];
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
const NAMES = {
  2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight',
  9: 'nine', T: 'ten', J: 'jack', Q: 'queen', K: 'king', A: 'ace'
};
const SUIT_NAMES = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };

const deck = () => {
  const out = [];
  SUITS.forEach((s) => RANKS.forEach((r) => out.push(r + s)));
  return out;
};

const rank = (card) => card[0];
const suit = (card) => card[1];
const value = (card) => RANKS.indexOf(card[0]);
const label = (card) => `${NAMES[card[0]]} of ${SUIT_NAMES[card[1]]}`;

/** Suits grouped, high cards first inside each — how a hand is held. */
function sort(hand) {
  return hand.slice().sort((a, b) =>
    (SUITS.indexOf(suit(a)) - SUITS.indexOf(suit(b))) || (value(b) - value(a)));
}

/** Deal round-robin, so an odd pack is shared out as evenly as it can be. */
function deal(cards, players) {
  const hands = [];
  for (let i = 0; i < players; i++) hands.push([]);
  cards.forEach((card, i) => hands[i % players].push(card));
  return hands;
}

module.exports = { SUITS, RANKS, NAMES, SUIT_NAMES, deck, rank, suit, value, label, sort, deal };
