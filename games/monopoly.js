/* Monopoly.
 *
 * Rules implemented:
 *  - 40-space board, two dice, $200 for passing GO.
 *  - Doubles roll again; three doubles in one turn sends you to jail.
 *  - Landing on an unowned property offers it at the printed price. Declining
 *    leaves it unowned (the house rule most people play — there is no auction).
 *  - Street rent doubles while one player holds the whole colour group, and is
 *    replaced by the house/hotel rate once anything is built. Railway rent is
 *    25/50/100/200 by how many you hold; utilities charge 4x or 10x the dice.
 *  - Houses must be built evenly across a complete, unmortgaged colour group,
 *    four houses before a hotel, and the bank only has 32 houses and 12 hotels.
 *  - Mortgage for half the price, pay 10% interest to lift it, no rent while
 *    mortgaged.
 *  - Jail: pay $50, use a card, or try for doubles; after three failed turns
 *    you pay and move.
 *  - A debt larger than your cash must be settled by selling or mortgaging.
 *    With nothing left to sell you declare bankruptcy and your estate passes to
 *    whoever you owed (or back to the bank).
 *  - Last player standing wins. A game that reaches the round cap is settled on
 *    net worth, so a table cannot run all afternoon.
 */
'use strict';

const GO_SALARY = 200;
const JAIL_FINE = 50;
const JAIL_SPACE = 10;
const START_CASH = 1500;
const MAX_ROUNDS = 60;          // then the richest estate wins

const TOKEN_COLOURS = ['#e05a4c', '#4ea8de', '#6bbf59', '#e8c33d', '#b07fe0', '#e59a3c'];

/* Group sizes matter for the "owns the whole set" checks. */
const GROUP_SIZE = {
  brown: 2, lightblue: 3, pink: 3, orange: 3,
  red: 3, yellow: 3, green: 3, darkblue: 2
};

const S = (name, group, price, rent, house) =>
  ({ type: 'street', name, group, price, rent, house });

const BOARD = [
  { type: 'go', name: 'GO' },
  S('Mediterranean Avenue', 'brown', 60, [2, 10, 30, 90, 160, 250], 50),
  { type: 'chest', name: 'Community Chest' },
  S('Baltic Avenue', 'brown', 60, [4, 20, 60, 180, 320, 450], 50),
  { type: 'tax', name: 'Income Tax', amount: 200 },
  { type: 'rail', name: 'Reading Railroad', price: 200 },
  S('Oriental Avenue', 'lightblue', 100, [6, 30, 90, 270, 400, 550], 50),
  { type: 'chance', name: 'Chance' },
  S('Vermont Avenue', 'lightblue', 100, [6, 30, 90, 270, 400, 550], 50),
  S('Connecticut Avenue', 'lightblue', 120, [8, 40, 100, 300, 450, 600], 50),
  { type: 'jail', name: 'Jail / Just Visiting' },
  S('St. Charles Place', 'pink', 140, [10, 50, 150, 450, 625, 750], 100),
  { type: 'utility', name: 'Electric Company', price: 150 },
  S('States Avenue', 'pink', 140, [10, 50, 150, 450, 625, 750], 100),
  S('Virginia Avenue', 'pink', 160, [12, 60, 180, 500, 700, 900], 100),
  { type: 'rail', name: 'Pennsylvania Railroad', price: 200 },
  S('St. James Place', 'orange', 180, [14, 70, 200, 550, 750, 950], 100),
  { type: 'chest', name: 'Community Chest' },
  S('Tennessee Avenue', 'orange', 180, [14, 70, 200, 550, 750, 950], 100),
  S('New York Avenue', 'orange', 200, [16, 80, 220, 600, 800, 1000], 100),
  { type: 'parking', name: 'Free Parking' },
  S('Kentucky Avenue', 'red', 220, [18, 90, 250, 700, 875, 1050], 150),
  { type: 'chance', name: 'Chance' },
  S('Indiana Avenue', 'red', 220, [18, 90, 250, 700, 875, 1050], 150),
  S('Illinois Avenue', 'red', 240, [20, 100, 300, 750, 925, 1100], 150),
  { type: 'rail', name: 'B&O Railroad', price: 200 },
  S('Atlantic Avenue', 'yellow', 260, [22, 110, 330, 800, 975, 1150], 150),
  S('Ventnor Avenue', 'yellow', 260, [22, 110, 330, 800, 975, 1150], 150),
  { type: 'utility', name: 'Water Works', price: 150 },
  S('Marvin Gardens', 'yellow', 280, [24, 120, 360, 850, 1025, 1200], 150),
  { type: 'gotojail', name: 'Go To Jail' },
  S('Pacific Avenue', 'green', 300, [26, 130, 390, 900, 1100, 1275], 200),
  S('North Carolina Avenue', 'green', 300, [26, 130, 390, 900, 1100, 1275], 200),
  { type: 'chest', name: 'Community Chest' },
  S('Pennsylvania Avenue', 'green', 320, [28, 150, 450, 1000, 1200, 1400], 200),
  { type: 'rail', name: 'Short Line', price: 200 },
  { type: 'chance', name: 'Chance' },
  S('Park Place', 'darkblue', 350, [35, 175, 500, 1100, 1300, 1500], 200),
  { type: 'tax', name: 'Luxury Tax', amount: 75 },
  S('Boardwalk', 'darkblue', 400, [50, 200, 600, 1400, 1700, 2000], 200)
];

BOARD.forEach((sp, i) => { sp.i = i; });

const RAIL_RENT = [0, 25, 50, 100, 200];

// ------------------------------------------------------------------ helpers

const alive = (state) => state.players.filter((p) => !p.bankrupt);
const groupSpaces = (group) => BOARD.filter((s) => s.type === 'street' && s.group === group);
const ownerOf = (state, i) => (state.owner[i] === undefined ? null : state.owner[i]);
const housesOn = (state, i) => state.houses[i] || 0;
const isMortgaged = (state, i) => !!state.mortgaged[i];

function say(state, text) {
  state.log.push(text);
  if (state.log.length > 80) state.log = state.log.slice(-50);
}

function ownsGroup(state, seat, group) {
  const spaces = groupSpaces(group);
  return spaces.length === GROUP_SIZE[group]
    && spaces.every((s) => ownerOf(state, s.i) === seat);
}

const countType = (state, seat, type) =>
  BOARD.filter((s) => s.type === type && ownerOf(state, s.i) === seat).length;

/** What a seat's whole estate is worth, used to settle a capped game. */
function netWorth(state, seat) {
  let total = state.players[seat].cash;
  BOARD.forEach((sp) => {
    if (ownerOf(state, sp.i) !== seat) return;
    total += isMortgaged(state, sp.i) ? Math.floor(sp.price / 2) : sp.price;
    if (sp.type === 'street') total += housesOn(state, sp.i) * sp.house;
  });
  return total;
}

/** Rent owed for landing on `i`, given the dice that brought you there. */
function rentFor(state, i, diceTotal) {
  const sp = BOARD[i];
  const seat = ownerOf(state, i);
  if (seat === null || isMortgaged(state, i)) return 0;

  if (sp.type === 'rail') return RAIL_RENT[countType(state, seat, 'rail')] || 0;
  if (sp.type === 'utility') {
    return diceTotal * (countType(state, seat, 'utility') === 2 ? 10 : 4);
  }
  if (sp.type !== 'street') return 0;

  const built = housesOn(state, i);
  if (built > 0) return sp.rent[built];
  return ownsGroup(state, seat, sp.group) ? sp.rent[0] * 2 : sp.rent[0];
}

// --------------------------------------------------------------- money moves

/** Hand money over. A shortfall becomes a debt the player has to settle. */
function charge(state, seat, amount, toSeat) {
  const me = state.players[seat];
  if (amount <= 0) return;

  if (me.cash >= amount) {
    me.cash -= amount;
    if (toSeat !== null && toSeat !== undefined) state.players[toSeat].cash += amount;
    return;
  }
  // Cannot cover it now: the rest of the turn is spent raising the money.
  state.pending = {
    type: 'debt',
    to: toSeat === null || toSeat === undefined ? null : toSeat,
    amount
  };
  say(state, `${me.name} owes $${amount} and must raise it.`);
}

function moveTo(state, seat, target, { pass = true } = {}) {
  const me = state.players[seat];
  if (pass && target < me.pos) {
    me.cash += GO_SALARY;
    say(state, `${me.name} passed GO and collected $${GO_SALARY}.`);
  }
  me.pos = target;
}

function sendToJail(state, seat) {
  const me = state.players[seat];
  me.pos = JAIL_SPACE;
  me.jail = true;
  me.jailTurns = 0;
  state.doubles = 0;
  say(state, `${me.name} goes to jail.`);
}

// ------------------------------------------------------------------- cards

/* Each card is a short description plus what it does. Decks hold indices only,
 * so nothing but plain data ever lives in the game state. */
const CHANCE = [
  { text: 'Advance to GO. Collect $200.', run: (st, s) => { st.players[s].cash += GO_SALARY; st.players[s].pos = 0; } },
  { text: 'Advance to Illinois Avenue.', run: (st, s) => moveTo(st, s, 24) },
  { text: 'Advance to St. Charles Place.', run: (st, s) => moveTo(st, s, 11) },
  { text: 'Take a trip to Reading Railroad.', run: (st, s) => moveTo(st, s, 5) },
  { text: 'Advance to Boardwalk.', run: (st, s) => moveTo(st, s, 39, { pass: false }) },
  { text: 'Go to Jail.', run: (st, s) => sendToJail(st, s) },
  { text: 'Bank pays you a dividend of $50.', run: (st, s) => { st.players[s].cash += 50; } },
  { text: 'Your building loan matures. Collect $150.', run: (st, s) => { st.players[s].cash += 150; } },
  { text: 'Speeding fine $15.', run: (st, s) => charge(st, s, 15, null) },
  { text: 'Pay poor tax of $15.', run: (st, s) => charge(st, s, 15, null) },
  { text: 'Get out of jail free.', run: (st, s) => { st.players[s].getOut += 1; } },
  { text: 'Go back three spaces.', run: (st, s) => { st.players[s].pos = (st.players[s].pos + 37) % 40; } },
  { text: 'Pay each player $50.', run: (st, s) => {
    const others = alive(st).filter((p) => p.seat !== s);
    others.forEach((p) => { p.cash += 50; });
    charge(st, s, 50 * others.length, null);
  } },
  { text: 'You have won a crossword competition. Collect $100.', run: (st, s) => { st.players[s].cash += 100; } },
  { text: 'Advance to the nearest railway.', run: (st, s) => {
    const rails = [5, 15, 25, 35];
    const next = rails.find((r) => r > st.players[s].pos);
    moveTo(st, s, next === undefined ? rails[0] : next);
  } },
  { text: 'General repairs: $25 per house, $100 per hotel.', run: (st, s) => charge(st, s, repairBill(st, s, 25, 100), null) }
];

const CHEST = [
  { text: 'Advance to GO. Collect $200.', run: (st, s) => { st.players[s].cash += GO_SALARY; st.players[s].pos = 0; } },
  { text: 'Bank error in your favour. Collect $200.', run: (st, s) => { st.players[s].cash += 200; } },
  { text: "Doctor's fee. Pay $50.", run: (st, s) => charge(st, s, 50, null) },
  { text: 'From sale of stock you get $50.', run: (st, s) => { st.players[s].cash += 50; } },
  { text: 'Get out of jail free.', run: (st, s) => { st.players[s].getOut += 1; } },
  { text: 'Go to Jail.', run: (st, s) => sendToJail(st, s) },
  { text: 'Holiday fund matures. Collect $100.', run: (st, s) => { st.players[s].cash += 100; } },
  { text: 'Income tax refund. Collect $20.', run: (st, s) => { st.players[s].cash += 20; } },
  { text: 'It is your birthday. Collect $10 from each player.', run: (st, s) => {
    alive(st).filter((p) => p.seat !== s).forEach((p) => { charge(st, p.seat, 10, s); });
  } },
  { text: 'Life insurance matures. Collect $100.', run: (st, s) => { st.players[s].cash += 100; } },
  { text: 'Hospital fees. Pay $50.', run: (st, s) => charge(st, s, 50, null) },
  { text: 'School fees. Pay $50.', run: (st, s) => charge(st, s, 50, null) },
  { text: 'Receive $25 consultancy fee.', run: (st, s) => { st.players[s].cash += 25; } },
  { text: 'Street repairs: $40 per house, $115 per hotel.', run: (st, s) => charge(st, s, repairBill(st, s, 40, 115), null) },
  { text: 'You have won second prize in a beauty contest. Collect $10.', run: (st, s) => { st.players[s].cash += 10; } },
  { text: 'You inherit $100.', run: (st, s) => { st.players[s].cash += 100; } }
];

function repairBill(state, seat, perHouse, perHotel) {
  let bill = 0;
  BOARD.forEach((sp) => {
    if (sp.type !== 'street' || ownerOf(state, sp.i) !== seat) return;
    const n = housesOn(state, sp.i);
    bill += n === 5 ? perHotel : n * perHouse;
  });
  return bill;
}

function shuffled(n) {
  const a = [];
  for (let i = 0; i < n; i++) a.push(i);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

function drawCard(state, seat, which) {
  const deck = which === 'chance' ? CHANCE : CHEST;
  const order = which === 'chance' ? state.chanceDeck : state.chestDeck;
  const at = which === 'chance' ? state.chanceAt : state.chestAt;

  const card = deck[order[at % order.length]];
  if (which === 'chance') state.chanceAt = (at + 1) % order.length;
  else state.chestAt = (at + 1) % order.length;

  say(state, `${state.players[seat].name} drew: ${card.text}`);
  card.run(state, seat);
  state.lastCard = { deck: which, text: card.text };
  return card;
}

// ------------------------------------------------------------------- create

function create(seats) {
  return {
    game: 'monopoly',
    players: seats.map((s, i) => ({
      seat: i, name: s.name, userId: s.userId,
      cash: START_CASH, pos: 0, jail: false, jailTurns: 0, getOut: 0,
      bankrupt: false, place: null,
      colour: TOKEN_COLOURS[i % TOKEN_COLOURS.length]
    })),
    owner: {},
    houses: {},
    mortgaged: {},
    bank: { houses: 32, hotels: 12 },
    turn: 0,
    round: 1,
    dice: null,
    doubles: 0,
    rolled: false,
    pending: null,
    lastCard: null,
    chanceDeck: shuffled(CHANCE.length), chanceAt: 0,
    chestDeck: shuffled(CHEST.length), chestAt: 0,
    log: [],
    over: false,
    outCount: 0,
    winners: []
  };
}

// -------------------------------------------------------------- turn engine

function nextSeat(state) {
  const n = state.players.length;
  let t = state.turn;
  for (let i = 0; i < n; i++) {
    t = (t + 1) % n;
    if (!state.players[t].bankrupt) {
      if (t <= state.turn) state.round += 1;    // wrapped past the last seat
      return t;
    }
  }
  return state.turn;
}

/** Work out what the square you just landed on does to you. */
function resolveLanding(state, seat, diceTotal) {
  const me = state.players[seat];
  const sp = BOARD[me.pos];

  if (sp.type === 'gotojail') { sendToJail(state, seat); return; }
  if (sp.type === 'tax') {
    say(state, `${me.name} pays ${sp.name} of $${sp.amount}.`);
    charge(state, seat, sp.amount, null);
    return;
  }
  if (sp.type === 'chance' || sp.type === 'chest') {
    drawCard(state, seat, sp.type === 'chance' ? 'chance' : 'chest');
    // a card can move you somewhere that itself needs resolving
    const moved = BOARD[state.players[seat].pos];
    if (!state.pending && !state.players[seat].jail
        && (moved.type === 'street' || moved.type === 'rail' || moved.type === 'utility')) {
      resolveProperty(state, seat, diceTotal);
    }
    return;
  }
  if (sp.type === 'street' || sp.type === 'rail' || sp.type === 'utility') {
    resolveProperty(state, seat, diceTotal);
  }
}

function resolveProperty(state, seat, diceTotal) {
  const me = state.players[seat];
  const sp = BOARD[me.pos];
  const owner = ownerOf(state, me.pos);

  if (owner === null) {
    state.pending = { type: 'buy', space: me.pos };
    return;
  }
  if (owner === seat) return;
  if (isMortgaged(state, me.pos)) {
    say(state, `${sp.name} is mortgaged — no rent.`);
    return;
  }
  const rent = rentFor(state, me.pos, diceTotal);
  say(state, `${me.name} pays $${rent} rent to ${state.players[owner].name} for ${sp.name}.`);
  charge(state, seat, rent, owner);
}

/** Everything a seat could still sell, used to decide if they are finished. */
function canRaiseMoney(state, seat) {
  return BOARD.some((sp) => {
    if (ownerOf(state, sp.i) !== seat) return false;
    if (sp.type === 'street' && housesOn(state, sp.i) > 0) return true;
    return !isMortgaged(state, sp.i);
  });
}

function goBankrupt(state, seat) {
  const me = state.players[seat];
  const debt = state.pending && state.pending.type === 'debt' ? state.pending : null;
  const creditor = debt && debt.to !== null ? debt.to : null;

  // Hand the estate over: to whoever was owed, otherwise back to the bank.
  BOARD.forEach((sp) => {
    if (ownerOf(state, sp.i) !== seat) return;
    if (creditor === null) {
      delete state.owner[sp.i];
      delete state.mortgaged[sp.i];
      if (sp.type === 'street') {
        const n = housesOn(state, sp.i);
        if (n === 5) state.bank.hotels += 1; else state.bank.houses += n;
        delete state.houses[sp.i];
      }
    } else {
      state.owner[sp.i] = creditor;
    }
  });
  if (creditor !== null) {
    state.players[creditor].cash += me.cash;
    say(state, `${me.name} is bankrupt — everything passes to ${state.players[creditor].name}.`);
  } else {
    say(state, `${me.name} is bankrupt — the estate returns to the bank.`);
  }

  me.cash = 0;
  me.bankrupt = true;
  state.outCount += 1;
  me.place = state.players.length - state.outCount + 1;
  state.pending = null;
}

/** Close the game out, ranking anyone still solvent by what they are worth. */
function settle(state, reason) {
  const left = alive(state)
    .map((p) => ({ p, worth: netWorth(state, p.seat) }))
    .sort((a, b) => b.worth - a.worth);

  left.forEach((entry, idx) => { entry.p.place = idx + 1; });
  state.winners = left.map((e) => e.p.seat);
  state.over = true;
  state.turn = -1;
  state.pending = null;
  if (left.length) {
    say(state, `${left[0].p.name} wins${reason ? ' — ' + reason : ''}.`);
  }
}

function endTurn(state) {
  const rolledDoubles = state.dice && state.dice[0] === state.dice[1];
  const me = state.players[state.turn];

  if (rolledDoubles && !me.jail && !me.bankrupt && state.doubles > 0) {
    state.rolled = false;                       // same seat rolls again
    say(state, `${me.name} rolled doubles and goes again.`);
    return;
  }
  state.doubles = 0;
  state.rolled = false;
  state.dice = null;
  state.turn = nextSeat(state);

  if (state.round > MAX_ROUNDS) settle(state, 'richest estate at the round limit');
}

// ---------------------------------------------------------------- actions

function actRoll(state, seat) {
  const me = state.players[seat];
  if (state.rolled) return { error: 'You have already rolled — finish your turn.' };
  if (me.jail) return { error: 'You are in jail. Pay the fine, use a card, or roll for doubles.' };

  const d1 = 1 + Math.floor(Math.random() * 6);
  const d2 = 1 + Math.floor(Math.random() * 6);
  state.dice = [d1, d2];
  state.rolled = true;

  if (d1 === d2) {
    state.doubles += 1;
    if (state.doubles === 3) {
      say(state, `${me.name} rolled a third double.`);
      sendToJail(state, seat);
      state.rolled = true;
      return { state };
    }
  } else {
    state.doubles = 0;
  }

  const total = d1 + d2;
  const target = (me.pos + total) % 40;
  say(state, `${me.name} rolled ${d1}+${d2}=${total}.`);
  moveTo(state, seat, target);
  say(state, `${me.name} lands on ${BOARD[target].name}.`);
  resolveLanding(state, seat, total);
  return { state };
}

function actBuy(state, seat) {
  if (!state.pending || state.pending.type !== 'buy') return { error: 'Nothing to buy.' };
  const i = state.pending.space;
  const sp = BOARD[i];
  const me = state.players[seat];
  if (me.cash < sp.price) return { error: `You need $${sp.price}.` };

  me.cash -= sp.price;
  state.owner[i] = seat;
  state.pending = null;
  say(state, `${me.name} bought ${sp.name} for $${sp.price}.`);
  return { state };
}

function actDecline(state, seat) {
  if (!state.pending || state.pending.type !== 'buy') return { error: 'Nothing to decline.' };
  say(state, `${state.players[seat].name} passed on ${BOARD[state.pending.space].name}.`);
  state.pending = null;
  return { state };
}

function actBuild(state, seat, i) {
  const sp = BOARD[i];
  if (!sp || sp.type !== 'street') return { error: 'You cannot build there.' };
  if (ownerOf(state, i) !== seat) return { error: 'You do not own that.' };
  if (!ownsGroup(state, seat, sp.group)) return { error: 'You need the whole colour group first.' };

  const group = groupSpaces(sp.group);
  if (group.some((g) => isMortgaged(state, g.i))) {
    return { error: 'Lift the mortgage on that group first.' };
  }
  const have = housesOn(state, i);
  if (have >= 5) return { error: 'That already has a hotel.' };
  const lowest = Math.min(...group.map((g) => housesOn(state, g.i)));
  if (have > lowest) return { error: 'Houses must go up evenly across the group.' };

  const toHotel = have === 4;
  if (toHotel && state.bank.hotels < 1) return { error: 'The bank has no hotels left.' };
  if (!toHotel && state.bank.houses < 1) return { error: 'The bank has no houses left.' };

  const me = state.players[seat];
  if (me.cash < sp.house) return { error: `A house on ${sp.name} costs $${sp.house}.` };

  me.cash -= sp.house;
  state.houses[i] = have + 1;
  if (toHotel) { state.bank.hotels -= 1; state.bank.houses += 4; }
  else state.bank.houses -= 1;

  say(state, `${me.name} built ${toHotel ? 'a hotel' : 'a house'} on ${sp.name}.`);
  return { state };
}

function actSell(state, seat, i) {
  const sp = BOARD[i];
  if (!sp || sp.type !== 'street') return { error: 'Nothing to sell there.' };
  if (ownerOf(state, i) !== seat) return { error: 'You do not own that.' };
  const have = housesOn(state, i);
  if (have < 1) return { error: 'Nothing built there.' };

  const group = groupSpaces(sp.group);
  const highest = Math.max(...group.map((g) => housesOn(state, g.i)));
  if (have < highest) return { error: 'Sell evenly across the group.' };

  state.houses[i] = have - 1;
  if (have === 5) { state.bank.hotels += 1; state.bank.houses -= 4; }
  else state.bank.houses += 1;

  const back = Math.floor(sp.house / 2);
  state.players[seat].cash += back;
  say(state, `${state.players[seat].name} sold ${have === 5 ? 'a hotel' : 'a house'} on ${sp.name} for $${back}.`);
  return { state };
}

function actMortgage(state, seat, i) {
  const sp = BOARD[i];
  if (!sp || ownerOf(state, i) !== seat) return { error: 'You do not own that.' };
  if (isMortgaged(state, i)) return { error: 'Already mortgaged.' };
  if (sp.type === 'street') {
    const group = groupSpaces(sp.group);
    if (group.some((g) => housesOn(state, g.i) > 0)) {
      return { error: 'Sell the buildings on that group first.' };
    }
  }
  const raised = Math.floor(sp.price / 2);
  state.mortgaged[i] = true;
  state.players[seat].cash += raised;
  say(state, `${state.players[seat].name} mortgaged ${sp.name} for $${raised}.`);
  return { state };
}

function actUnmortgage(state, seat, i) {
  const sp = BOARD[i];
  if (!sp || ownerOf(state, i) !== seat) return { error: 'You do not own that.' };
  if (!isMortgaged(state, i)) return { error: 'That is not mortgaged.' };
  // integer arithmetic on purpose: (price/2) * 1.1 lands on 220.00000000000003
  // for a $400 street, and Math.ceil would quietly overcharge a dollar.
  const cost = Math.ceil((Math.floor(sp.price / 2) * 11) / 10);
  if (state.players[seat].cash < cost) return { error: `Lifting it costs $${cost}.` };
  state.players[seat].cash -= cost;
  delete state.mortgaged[i];
  say(state, `${state.players[seat].name} lifted the mortgage on ${sp.name} for $${cost}.`);
  return { state };
}

function actJail(state, seat, how) {
  const me = state.players[seat];
  if (!me.jail) return { error: 'You are not in jail.' };

  if (how === 'card') {
    if (me.getOut < 1) return { error: 'You have no get-out-of-jail card.' };
    me.getOut -= 1;
    me.jail = false;
    say(state, `${me.name} used a get-out-of-jail card.`);
    return { state };
  }
  if (how === 'pay') {
    if (me.cash < JAIL_FINE) return { error: `The fine is $${JAIL_FINE}.` };
    me.cash -= JAIL_FINE;
    me.jail = false;
    say(state, `${me.name} paid the $${JAIL_FINE} fine.`);
    return { state };
  }

  // try for doubles
  const d1 = 1 + Math.floor(Math.random() * 6);
  const d2 = 1 + Math.floor(Math.random() * 6);
  state.dice = [d1, d2];
  state.rolled = true;
  me.jailTurns += 1;

  if (d1 === d2) {
    me.jail = false;
    state.doubles = 0;
    const total = d1 + d2;
    say(state, `${me.name} rolled ${d1}+${d2} — out of jail.`);
    moveTo(state, seat, (me.pos + total) % 40);
    say(state, `${me.name} lands on ${BOARD[me.pos].name}.`);
    resolveLanding(state, seat, total);
    state.dice = [d1, d2 + 1];      // not doubles any more: no extra roll
    return { state };
  }

  if (me.jailTurns >= 3) {
    say(state, `${me.name} failed three times and pays the fine.`);
    charge(state, seat, JAIL_FINE, null);
    me.jail = false;
    const total = d1 + d2;
    if (!state.pending) {
      moveTo(state, seat, (me.pos + total) % 40);
      say(state, `${me.name} lands on ${BOARD[me.pos].name}.`);
      resolveLanding(state, seat, total);
    }
    return { state };
  }
  say(state, `${me.name} rolled ${d1}+${d2} — still in jail.`);
  return { state };
}

function actSettleDebt(state, seat) {
  const debt = state.pending;
  if (!debt || debt.type !== 'debt') return { error: 'You owe nothing.' };
  const me = state.players[seat];
  if (me.cash < debt.amount) return { error: `You still need $${debt.amount - me.cash}.` };

  me.cash -= debt.amount;
  if (debt.to !== null) state.players[debt.to].cash += debt.amount;
  say(state, `${me.name} settled $${debt.amount}.`);
  state.pending = null;
  return { state };
}

function actBankrupt(state, seat) {
  if (!state.pending || state.pending.type !== 'debt') {
    return { error: 'You can only declare bankruptcy against a debt.' };
  }
  if (canRaiseMoney(state, seat)) {
    return { error: 'You still have property to sell or mortgage.' };
  }
  goBankrupt(state, seat);
  if (alive(state).length <= 1) { settle(state, 'last player standing'); return { state }; }
  endTurn(state);
  return { state };
}

/**
 * Actions: roll | buy | decline | build | sell | mortgage | unmortgage
 *          jailPay | jailCard | jailRoll | settle | bankrupt | endTurn
 */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (seat !== state.turn) return { error: 'It is not your turn.' };
  const me = state.players[seat];
  if (me.bankrupt) return { error: 'You are out of the game.' };

  const type = action && action.type;
  const i = Number(action && action.space);

  // A debt freezes everything except raising the money.
  if (state.pending && state.pending.type === 'debt') {
    const allowed = ['sell', 'mortgage', 'settle', 'bankrupt'];
    if (allowed.indexOf(type) < 0) {
      return { error: `Settle the $${state.pending.amount} you owe first.` };
    }
  }
  // An open offer has to be answered before anything else.
  if (state.pending && state.pending.type === 'buy'
      && ['buy', 'decline', 'mortgage', 'sell'].indexOf(type) < 0) {
    return { error: 'Buy it or pass on it first.' };
  }

  let out;
  switch (type) {
    case 'roll':        out = actRoll(state, seat); break;
    case 'buy':         out = actBuy(state, seat); break;
    case 'decline':     out = actDecline(state, seat); break;
    case 'build':       out = actBuild(state, seat, i); break;
    case 'sell':        out = actSell(state, seat, i); break;
    case 'mortgage':    out = actMortgage(state, seat, i); break;
    case 'unmortgage':  out = actUnmortgage(state, seat, i); break;
    case 'jailPay':     out = actJail(state, seat, 'pay'); break;
    case 'jailCard':    out = actJail(state, seat, 'card'); break;
    case 'jailRoll':    out = actJail(state, seat, 'roll'); break;
    case 'settle':      out = actSettleDebt(state, seat); break;
    case 'bankrupt':    out = actBankrupt(state, seat); break;
    case 'endTurn':
      if (!state.rolled) return { error: 'Roll first.' };
      if (state.pending) return { error: 'Deal with what is in front of you first.' };
      endTurn(state);
      out = { state };
      break;
    default: return { error: 'Unknown action.' };
  }

  if (out.error) return out;

  // Somebody with nothing left to sell is finished whether they say so or not.
  if (state.pending && state.pending.type === 'debt' && !canRaiseMoney(state, seat)
      && state.players[seat].cash < state.pending.amount) {
    goBankrupt(state, seat);
    if (alive(state).length <= 1) settle(state, 'last player standing');
    else endTurn(state);
  }
  return { state };
}

// -------------------------------------------------------------------- view

/** All of it is public knowledge, so every seat gets the same picture. */
function view(state, seat) {
  const spaces = BOARD.map((sp) => ({
    i: sp.i, type: sp.type, name: sp.name,
    group: sp.group || null,
    price: sp.price || null,
    house: sp.house || null,
    amount: sp.amount || null,
    owner: ownerOf(state, sp.i),
    houses: housesOn(state, sp.i),
    mortgaged: isMortgaged(state, sp.i),
    rentNow: sp.type === 'street' ? rentFor(state, sp.i, 7) : null
  }));

  return {
    game: 'monopoly',
    spaces,
    players: state.players.map((p) => ({
      seat: p.seat, name: p.name, colour: p.colour, cash: p.cash, pos: p.pos,
      jail: p.jail, getOut: p.getOut, bankrupt: p.bankrupt, place: p.place,
      worth: netWorth(state, p.seat),
      owns: BOARD.filter((sp) => ownerOf(state, sp.i) === p.seat).map((sp) => sp.i)
    })),
    turn: state.turn,
    round: state.round,
    maxRounds: MAX_ROUNDS,
    dice: state.dice,
    rolled: state.rolled,
    pending: state.pending,
    lastCard: state.lastCard,
    bank: state.bank,
    yourSeat: seat === undefined ? null : seat,
    log: state.log.slice(-14),
    over: state.over
  };
}

const status = (state) => ({
  over: state.over,
  standings: [...state.players]
    .sort((a, b) => (a.place || 99) - (b.place || 99))
    .map((p) => ({ seat: p.seat, name: p.name, userId: p.userId, place: p.place })),
  winnerSeat: state.winners.length ? state.winners[0] : null
});

module.exports = {
  id: 'monopoly',
  name: 'Monopoly',
  minPlayers: 2,
  maxPlayers: 6,
  create, act, view, status,
  BOARD, MAX_ROUNDS
};
