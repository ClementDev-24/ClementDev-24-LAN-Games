/* Hill Climb — a side-on scramble over rolling ground to the flag.
 *
 *  - Up is the throttle, down the brake and reverse.
 *  - In the air, left and right rotate you. Land on your wheels: come down
 *    too far from flat and you are stuck for a couple of seconds.
 *  - The ground is the same for everybody, generated fresh each game.
 *  - First to the flag at eighteen hundred metres. Four minutes at the most.
 */
'use strict';
const C = require('./common');
const P = require('./physics');

const FINISH = 1800, LIMIT = 240000;
// the engine has to out-pull gravity on the steepest part of the course, or
// the climb simply stalls: POWER sits comfortably above GRAVITY * the slope term
const GRAVITY = 420, POWER = 260, BRAKE = 300, DRAG = 0.6, TOP = 62, SPIN = 3.2;
const FLIP = 1.15, CRASH_MS = 2200;
const STEP = 4;                                     // metres between ground samples

/** Ground height from a few sine waves — smooth, and the same every sample. */
function ground(seed, x) {
  const a = Math.sin((x + seed * 13) * 0.021) * 26;
  const b = Math.sin((x + seed * 31) * 0.0073) * 48;
  const c = Math.sin((x + seed * 7) * 0.045) * 6;
  const ramp = Math.min(1, x / 160);                // a flat run-in, so nobody is stuck on the line
  return (a + b + c) * ramp;
}

const slopeAt = (seed, x) => Math.atan2(ground(seed, x + 2) - ground(seed, x - 2), 4);

function create(seats) {
  const seed = Math.floor(Math.random() * 1000);
  const state = {
    game: 'hill', players: C.players(seats), turn: -1, seed, finish: FINISH,
    phase: 'countdown', until: Date.now() + 3000, endAt: 0, closeAt: 0, synced: 0,
    cars: [], log: [], over: false
  };
  state.cars = state.players.map((p) => ({
    seat: p.seat, x: 6 + p.seat * 3, y: ground(seed, 6 + p.seat * 3), vx: 0, vy: 0,
    a: 0, air: false, crash: 0, best: 0, done: 0, flips: 0,
    in: { u: 0, d: 0, l: 0, r: 0 }
  }));
  state.players.forEach((p) => { p.metres = 0; p.flips = 0; p.pos = 0; });
  return state;
}

function finishFor(state, car, now) {
  car.done = now;
  const me = state.players[car.seat];
  const already = state.players.filter((p) => p.pos).length;
  me.pos = already + 1;
  // anyone home beats anyone still out on the course, whatever their distance
  me.score = 2000 - me.pos;
  C.say(state, `${me.name} is home in ${me.pos === 1 ? 'first' : me.pos === 2 ? 'second' : 'place ' + me.pos}.`);
  if (!state.closeAt) state.closeAt = now + 30000;  // the rest get half a minute
}

function tick(state, now) {
  if (state.over) return null;
  if (state.phase === 'countdown') {
    if (now < state.until) return null;
    state.phase = 'play';
    state.endAt = now + LIMIT;
    state.until = state.endAt;
    return 'state';
  }
  const dt = 0.05, seed = state.seed;

  state.cars.forEach((car) => {
    if (car.done) return;
    if (car.crash > now) return;

    const gas = (car.in.u ? 1 : 0), brake = (car.in.d ? 1 : 0);
    const floor = ground(seed, car.x);

    if (car.air) {
      car.a += ((car.in.r ? 1 : 0) - (car.in.l ? 1 : 0)) * SPIN * dt;
      car.vy += GRAVITY * dt;
      car.x += car.vx * dt;
      car.y += car.vy * dt;
      const under = ground(seed, car.x);
      if (car.y >= under) {                         // touchdown
        car.y = under;
        car.air = false;
        const slope = slopeAt(seed, car.x);
        const off = Math.atan2(Math.sin(car.a - slope), Math.cos(car.a - slope));
        if (Math.abs(off) > FLIP) {
          car.crash = now + CRASH_MS;
          car.vx *= 0.1;
          car.flips += 1;
          state.players[car.seat].flips += 1;
          C.say(state, `${state.players[car.seat].name} lands badly.`);
        } else {
          car.vx = Math.max(0, car.vx * Math.cos(off)) ;
        }
        car.a = slope;
        car.vy = 0;
      }
      return;
    }

    const slope = slopeAt(seed, car.x);
    car.a = slope;
    let accel = gas * POWER - brake * BRAKE;
    accel += Math.sin(slope) * GRAVITY * 0.5;       // gravity along the hill: uphill costs
    car.vx += accel * dt;
    car.vx *= Math.pow(DRAG, dt);
    car.vx = P.clamp(car.vx, -28, TOP);
    car.x = Math.max(0, car.x + car.vx * dt * Math.cos(slope));
    const next = ground(seed, car.x);
    // ground height grows downwards, so a positive drop means the hill is
    // falling away in front of the car
    const drop = (next - floor) / Math.max(0.001, Math.abs(car.vx * dt));
    if (car.vx > TOP * 0.34 && drop > 0.42) {       // over a crest: off the ground
      car.air = true;
      car.vy = car.vx * Math.sin(slope) * 0.7;
      car.y = floor;
    } else {
      car.y = next;
    }
    car.best = Math.max(car.best, car.x);
    state.players[car.seat].metres = Math.round(car.best);
    if (car.x >= FINISH) finishFor(state, car, now);
  });

  const racing = state.cars.filter((c) => !c.done);
  if (!racing.length) { state.over = true; state.phase = 'over'; return 'state'; }
  if (state.closeAt && now >= state.closeAt) {
    state.over = true;
    state.phase = 'over';
    C.say(state, 'Time is up for the rest of the field.');
    return 'state';
  }
  if (now >= state.endAt) {
    state.over = true;
    state.phase = 'over';
    C.say(state, 'Four minutes — the furthest along wins.');
    return 'state';
  }
  // nobody home yet: the metres covered are the score
  state.players.forEach((p) => { if (!p.pos) p.score = Math.round(p.metres); });
  if (now - state.synced > 2000) { state.synced = now; return 'state'; }
  return 'frame';
}

function input(state, seat, data) {
  const car = state.cars[seat];
  if (!car || !data) return null;
  car.in = { u: !!data.u, d: !!data.d, l: !!data.l, r: !!data.r };
  return null;
}

const act = () => ({ error: 'Throttle and brake with the arrow keys.' });

/** The ground near a point, so a client can draw it without the formula. */
function hills(state, from, to) {
  const out = [];
  for (let x = Math.max(0, Math.floor(from / STEP) * STEP); x <= to; x += STEP) {
    out.push(P.round1(ground(state.seed, x)));
  }
  return out;
}

const frame = (state) => ({
  phase: state.phase, endsIn: C.left(state),
  cars: state.cars.map((c) => ({
    seat: c.seat, x: P.round1(c.x), y: P.round1(c.y), a: P.round1(c.a),
    air: c.air, crash: Math.max(0, Math.round(c.crash - Date.now())),
    done: !!c.done, speed: Math.round(Math.abs(c.vx))
  }))
});

const view = (state) => Object.assign({
  game: 'hill', seed: state.seed, finish: FINISH, step: STEP, turn: -1,
  hills: hills(state, 0, FINISH + 60),
  players: C.publicPlayers(state, (p) => ({ metres: p.metres, flips: p.flips, pos: p.pos })),
  log: state.log.slice(-12), over: state.over
}, frame(state));

module.exports = {
  id: 'hill', name: 'Hill Climb', minPlayers: 2, maxPlayers: 6,
  tickMs: 50, create, act, input, tick, frame, view, status: C.status
};
