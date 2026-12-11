/* Air Hockey — two mallets, one puck, two goals.
 *
 *  - Your mallet stays in your own half; steer it with the arrow keys.
 *  - The puck keeps its speed off the walls and takes it off your mallet, so a
 *    moving mallet hits much harder than a parked one.
 *  - First to seven, or whoever leads after three minutes.
 */
'use strict';
const C = require('./common');
const P = require('./physics');

const W = 860, H = 460, WALL = 14;
const GOAL = 150;                                   // how tall the mouth is
const TARGET = 7, LIMIT = 180000;
const MALLET = 26, PUCK = 17;
const PUSH = 2600, MALLET_TOP = 620, PUCK_TOP = 1150;

function placePuck(state, toward) {
  state.puck = { x: W / 2, y: H / 2, vx: toward ? toward * 120 : 0, vy: P.rand(-60, 60), r: PUCK, m: 1 };
}

function placeMallets(state) {
  state.mallets = state.players.map((p, i) => ({
    seat: i, x: i === 0 ? 110 : W - 110, y: H / 2, vx: 0, vy: 0, r: MALLET, m: 4,
    in: { u: 0, d: 0, l: 0, r: 0 }
  }));
}

function create(seats) {
  const state = {
    game: 'air', players: C.players(seats), turn: -1,
    phase: 'countdown', until: Date.now() + 2500, endAt: 0,
    mallets: [], puck: null, hit: null, log: [], over: false
  };
  state.players.forEach((p) => { p.goals = 0; p.shots = 0; });
  placeMallets(state);
  placePuck(state);
  return state;
}

const halfOf = (seat) => (seat === 0 ? [WALL + MALLET, W / 2 - MALLET] : [W / 2 + MALLET, W - WALL - MALLET]);

function goal(state, seat) {
  const scorer = state.players[seat];
  scorer.goals += 1;
  scorer.score = scorer.goals;
  C.say(state, `${scorer.name} scores — ${state.players.map((p) => p.goals).join(' : ')}.`);
  if (scorer.goals >= TARGET) {
    state.over = true;
    state.phase = 'over';
    return;
  }
  state.phase = 'countdown';
  state.until = Date.now() + 2000;
  placeMallets(state);
  placePuck(state, seat === 0 ? -1 : 1);
}

function tick(state, now) {
  if (state.over) return null;
  if (state.phase === 'countdown') {
    if (now < state.until) return null;
    state.phase = 'play';
    if (!state.endAt) state.endAt = now + LIMIT;
    state.until = state.endAt;
    return 'state';
  }
  const dt = 0.05;

  state.mallets.forEach((m) => {
    m.vx += ((m.in.r ? 1 : 0) - (m.in.l ? 1 : 0)) * PUSH * dt;
    m.vy += ((m.in.d ? 1 : 0) - (m.in.u ? 1 : 0)) * PUSH * dt;
    P.friction(m, 0.02, dt);
    P.cap(m, MALLET_TOP);
    P.move(m, dt);
    const [lo, hi] = halfOf(m.seat);
    if (m.x < lo) { m.x = lo; m.vx = Math.max(0, m.vx); }
    if (m.x > hi) { m.x = hi; m.vx = Math.min(0, m.vx); }
    if (m.y < WALL + m.r) { m.y = WALL + m.r; m.vy = Math.max(0, m.vy); }
    if (m.y > H - WALL - m.r) { m.y = H - WALL - m.r; m.vy = Math.min(0, m.vy); }
  });

  const puck = state.puck;
  P.friction(puck, 0.75, dt);
  P.move(puck, dt);

  // the long walls, and the short ones either side of each goal mouth
  if (puck.y < WALL + puck.r) { puck.y = WALL + puck.r; puck.vy = Math.abs(puck.vy) * 0.95; }
  if (puck.y > H - WALL - puck.r) { puck.y = H - WALL - puck.r; puck.vy = -Math.abs(puck.vy) * 0.95; }
  const inMouth = Math.abs(puck.y - H / 2) < GOAL / 2;
  if (puck.x < WALL + puck.r) {
    if (inMouth) { goal(state, 1); return 'state'; }
    puck.x = WALL + puck.r; puck.vx = Math.abs(puck.vx) * 0.95;
  }
  if (puck.x > W - WALL - puck.r) {
    if (inMouth) { goal(state, 0); return 'state'; }
    puck.x = W - WALL - puck.r; puck.vx = -Math.abs(puck.vx) * 0.95;
  }

  state.hit = null;
  state.mallets.forEach((m) => {
    const speed = P.hit(m, puck, 1);
    if (speed > 30) {
      state.players[m.seat].shots += 1;
      state.hit = { x: puck.x, y: puck.y, seat: m.seat };
    }
  });
  P.cap(puck, PUCK_TOP);

  if (now >= state.endAt) {
    state.over = true;
    state.phase = 'over';
    C.say(state, 'Time.');
    return 'state';
  }
  return 'frame';
}

function input(state, seat, data) {
  const m = state.mallets[seat];
  if (!m || !data) return null;
  m.in = { u: !!data.u, d: !!data.d, l: !!data.l, r: !!data.r };
  return null;
}

const act = () => ({ error: 'Move your mallet with the arrow keys.' });

const frame = (state) => ({
  phase: state.phase, endsIn: C.left(state), hit: state.hit,
  puck: { x: P.round1(state.puck.x), y: P.round1(state.puck.y) },
  mallets: state.mallets.map((m) => ({ seat: m.seat, x: P.round1(m.x), y: P.round1(m.y) })),
  goals: state.players.map((p) => p.goals)
});

const view = (state) => Object.assign({
  game: 'air', w: W, h: H, wall: WALL, goal: GOAL, mallet: MALLET, puckR: PUCK,
  target: TARGET, turn: -1,
  players: C.publicPlayers(state, (p) => ({ goals: p.goals, shots: p.shots })),
  log: state.log.slice(-12), over: state.over
}, frame(state));

module.exports = {
  id: 'air', name: 'Air Hockey', minPlayers: 2, maxPlayers: 2,
  tickMs: 50, create, act, input, tick, frame, view, status: C.status
};
