/* Drag race — a straight quarter-mile, three heats.
 *
 *  - One button does everything (space, or the up arrow): launch when the
 *    light goes green, then tap again to change up through five gears.
 *  - Change gear with the needle in the green band for the best pull. Too
 *    early and the engine bogs; hold it on the limiter and you lose time.
 *  - Go before the green and you are held on the line for a second.
 *  - Each heat scores by finishing order; the most points after three wins.
 */
'use strict';
const C = require('./common');

const DIST = 400, HEATS = 3, DT = 0.05, GEARS = 5;
const TOP = [0, 17, 30, 44, 58, 74];          // m/s where each gear runs out
const PULL = [0, 15, 10.5, 7.6, 5.6, 4.2];    // m/s² at the best revs in each gear
const BAND = [0.78, 0.93];                    // the green band, as a share of the rev range

function startHeat(state, now) {
  state.heat += 1;
  state.phase = 'stage';
  state.greenAt = now + 3000 + Math.floor(Math.random() * 2500);
  state.until = state.greenAt;
  state.finished = 0;
  state.cars = state.players.map((p) => ({
    seat: p.seat, x: 0, v: 0, gear: 1, launched: false, held: 0, jumped: false,
    time: null, place: null, reaction: null, shifts: []
  }));
}

function create(seats) {
  const state = {
    game: 'drag', players: C.players(seats), turn: -1, heat: 0, cars: [],
    phase: 'stage', greenAt: 0, until: 0, finished: 0, log: [], over: false
  };
  startHeat(state, Date.now());
  return state;
}

const revs = (c) => Math.min(1, c.v / TOP[c.gear]);

/** How hard the engine pulls at these revs: weak low down, best in the band, nothing on the limiter. */
function torque(r) {
  if (r >= 0.995) return 0.05;
  if (r < 0.35) return 0.45 + r;
  if (r < BAND[0]) return 0.8 + 0.2 * (r - 0.35) / (BAND[0] - 0.35);
  if (r <= BAND[1]) return 1;
  return 1 - 0.7 * (r - BAND[1]) / (1 - BAND[1]);
}

function endHeat(state, now) {
  state.cars.filter((c) => !c.place).sort((a, b) => b.x - a.x)
    .forEach((c) => { state.finished += 1; c.place = state.finished; });
  state.cars.forEach((c) => { state.players[c.seat].score += state.cars.length - c.place + 1; });
  const win = state.cars.find((c) => c.place === 1);
  C.say(state, `Heat ${state.heat}: ${state.players[win.seat].name}` +
    (win.time ? ` in ${(win.time / 1000).toFixed(2)}s.` : ' got furthest.'));
  if (state.heat >= HEATS) { state.over = true; state.phase = 'over'; return; }
  state.phase = 'heatEnd';
  state.until = now + 5000;
}

function tick(state, now) {
  if (state.over) return null;
  if (state.phase === 'heatEnd') {
    if (now < state.until) return null;
    startHeat(state, now);
    return 'state';
  }
  if (state.phase === 'stage') {
    if (now < state.greenAt) return null;
    state.phase = 'run';
    state.until = state.greenAt + 25000;      // nobody is left sitting on the line for ever
    return 'state';
  }

  let big = false;
  state.cars.forEach((c) => {
    if (c.place || !c.launched || now < c.held) return;
    if (c.reaction === null) c.reaction = Math.max(0, now - Math.max(state.greenAt, c.held));
    c.v = Math.min(TOP[c.gear], c.v + PULL[c.gear] * torque(revs(c)) * DT);
    c.x += c.v * DT;
    if (c.x >= DIST) {
      state.finished += 1;
      c.x = DIST; c.place = state.finished; c.time = now - state.greenAt;
      big = true;
    }
  });
  if (state.cars.every((c) => c.place) || now >= state.until) { endHeat(state, now); return 'state'; }
  return big ? 'state' : 'frame';
}

/** The one button: { go: true } */
function input(state, seat, data) {
  const c = state.cars[seat];
  if (!c || !data || !data.go || c.place) return null;
  const now = Date.now();
  if (state.phase === 'stage') {
    if (!c.jumped) { c.jumped = true; c.launched = true; c.held = state.greenAt + 1000; }
    return null;
  }
  if (state.phase !== 'run') return null;
  if (!c.launched) { c.launched = true; c.held = now; return null; }
  if (now < c.held || c.gear >= GEARS) return null;
  const r = revs(c);
  c.shifts.push(r >= BAND[0] && r <= BAND[1] ? 'good' : r < BAND[0] ? 'early' : 'late');
  c.gear += 1;
  return null;
}

const act = () => ({ error: 'Press space to launch and to change gear.' });

const frame = (state) => {
  const now = Date.now();
  return {
    phase: state.phase, endsIn: state.phase === 'heatEnd' ? C.left(state, now) : 0,
    runMs: state.phase === 'run' ? now - state.greenAt : 0,
    cars: state.cars.map((c) => ({
      seat: c.seat, x: Math.round(c.x * 10) / 10, kmh: Math.round(c.v * 3.6), gear: c.gear,
      revs: Math.round(revs(c) * 100), launched: c.launched, jumped: c.jumped,
      held: now < c.held, place: c.place, time: c.time, reaction: c.reaction,
      lastShift: c.shifts.length ? c.shifts[c.shifts.length - 1] : null
    }))
  };
};

const view = (state) => Object.assign({
  game: 'drag', dist: DIST, heats: HEATS, heat: state.heat, gears: GEARS, turn: -1,
  band: BAND.map((b) => Math.round(b * 100)),
  players: C.publicPlayers(state), log: state.log.slice(-12), over: state.over
}, frame(state));

module.exports = {
  id: 'drag', name: 'Drag Race', minPlayers: 2, maxPlayers: 6,
  tickMs: 50, create, act, input, tick, frame, view, status: C.status
};
