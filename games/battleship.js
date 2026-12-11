/* Battleship — hide five ships on a ten by ten sea, then hunt for theirs.
 *
 *  - Carrier 5, battleship 4, cruiser 3, submarine 3, destroyer 2. Ships may
 *    touch but not overlap, and lie straight across or down.
 *  - Both players lay out their fleet; firing starts when both are ready.
 *  - A hit earns another shot, so a good run keeps going. Sink all five to win.
 */
'use strict';
const C = require('./common');

const N = 10;
const FLEET = [
  { name: 'Carrier', len: 5 }, { name: 'Battleship', len: 4 }, { name: 'Cruiser', len: 3 },
  { name: 'Submarine', len: 3 }, { name: 'Destroyer', len: 2 }
];

const cellsOf = (x, y, dir, len) => {
  const out = [];
  for (let i = 0; i < len; i++) out.push(dir === 'h' ? [x + i, y] : [x, y + i]);
  return out;
};

/** Vet a whole fleet in one go: right ships, on the sea, not on top of each other. */
function layout(raw) {
  if (!Array.isArray(raw) || raw.length !== FLEET.length) return null;
  const taken = new Set(), ships = [];
  for (let i = 0; i < FLEET.length; i++) {
    const s = raw[i] || {};
    const x = Number(s.x), y = Number(s.y), dir = s.dir === 'v' ? 'v' : 'h', len = FLEET[i].len;
    if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
    const cells = cellsOf(x, y, dir, len);
    for (const [cx, cy] of cells) {
      if (cx < 0 || cy < 0 || cx >= N || cy >= N) return null;
      if (taken.has(cx + ',' + cy)) return null;
      taken.add(cx + ',' + cy);
    }
    ships.push({ name: FLEET[i].name, len, x, y, dir, cells, hits: 0, sunk: false });
  }
  return ships;
}

function create(seats) {
  const state = {
    game: 'battleship', players: C.players(seats), turn: -1, phase: 'place',
    fleets: [null, null],
    shots: [new Array(N * N).fill(null), new Array(N * N).fill(null)],  // shots fired BY a seat
    last: null, log: [], over: false
  };
  state.players.forEach((p) => { p.ready = false; p.sunk = 0; p.shots = 0; p.hits = 0; });
  return state;
}

const shipAt = (fleet, x, y) => fleet.find((s) => s.cells.some((c) => c[0] === x && c[1] === y));

/** Actions: { type:'place', ships } · { type:'fire', x, y } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  const me = state.players[seat], other = (seat + 1) % 2;

  if (state.phase === 'place') {
    if (!action || action.type !== 'place') return { error: 'Lay out your fleet first.' };
    if (me.ready) return { error: 'Your fleet is already at sea.' };
    const ships = layout(action.ships);
    if (!ships) return { error: 'That fleet does not fit.' };
    state.fleets[seat] = ships;
    me.ready = true;
    C.say(state, `${me.name} is ready.`);
    if (state.players.every((p) => p.ready)) {
      state.phase = 'fire';
      state.turn = 0;
      C.say(state, 'Both fleets are at sea. Open fire.');
    }
    return { state };
  }

  if (seat !== state.turn) return { error: 'It is not your turn.' };
  if (!action || action.type !== 'fire') return { error: 'Pick a square to fire at.' };
  const x = Number(action.x), y = Number(action.y);
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= N || y >= N) {
    return { error: 'That square is off the sea.' };
  }
  const mine = state.shots[seat];
  if (mine[y * N + x] !== null) return { error: 'You have already fired there.' };

  const ship = shipAt(state.fleets[other], x, y);
  me.shots += 1;
  state.last = { seat, x, y, hit: !!ship };

  if (!ship) {
    mine[y * N + x] = 'miss';
    state.turn = other;
    return { state };
  }

  mine[y * N + x] = 'hit';
  me.hits += 1;
  ship.hits += 1;
  if (ship.hits >= ship.len) {
    ship.sunk = true;
    me.sunk += 1;
    me.score = me.sunk;
    C.say(state, `${me.name} sinks the ${ship.name}.`);
    if (state.fleets[other].every((s) => s.sunk)) {
      state.over = true;
      state.turn = -1;
      C.say(state, `${me.name} has sunk the whole fleet.`);
      return { state };
    }
  }
  return { state };                                  // a hit fires again
}

/** You see your own ships, and only the results of your own shots. */
function view(state, seat) {
  const other = seat === 0 || seat === 1 ? (seat + 1) % 2 : null;
  return {
    game: 'battleship', n: N, fleet: FLEET, turn: state.turn, phase: state.phase, last: state.last,
    yours: seat === undefined || seat === null ? null : state.fleets[seat],
    yourShots: other === null ? null : state.shots[seat],
    theirShots: other === null ? null : state.shots[other],
    theirSunk: other === null ? [] : (state.fleets[other] || []).filter((s) => s.sunk)
      .map((s) => ({ name: s.name, len: s.len })),
    players: C.publicPlayers(state, (p) => ({ ready: p.ready, sunk: p.sunk, shots: p.shots, hits: p.hits })),
    log: state.log.slice(-12), over: state.over
  };
}

module.exports = {
  id: 'battleship', name: 'Battleship', minPlayers: 2, maxPlayers: 2,
  create, act, view, status: C.status, FLEET
};
