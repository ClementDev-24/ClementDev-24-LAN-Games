/* Car Football — two teams of cars shoving a big ball into a goal.
 *
 *  - Seats alternate: red, blue, red, blue. Red defends the left goal.
 *  - Arrow keys drive; space is a short boost with a cooldown.
 *  - Cars bump each other and the ball, and the ball is heavy enough that it
 *    takes a proper run-up to move it.
 *  - Five goals, or whoever leads after four minutes.
 */
'use strict';
const C = require('./common');
const P = require('./physics');

const W = 960, H = 600, WALL = 10;
const GOAL = 190, TARGET = 5, LIMIT = 240000;
const CAR = 17, BALL = 30;
const ACCEL = 620, TOP = 330, BOOST = 1500, BOOST_TOP = 520, BOOST_MS = 900, COOL_MS = 3500;
const TEAMS = [
  { id: 0, name: 'Red', colour: '#e0453a' },
  { id: 1, name: 'Blue', colour: '#2f7fd6' }
];

const teamOf = (seat) => seat % 2;

function kickOff(state, toward) {
  state.ball = { x: W / 2, y: H / 2, vx: toward ? toward * 90 : 0, vy: P.rand(-50, 50), r: BALL, m: 2.4 };
  const reds = state.players.filter((p) => p.team === 0).length;
  const blues = state.players.length - reds;
  let r = 0, b = 0;
  state.cars = state.players.map((p) => {
    const mine = p.team === 0;
    const n = mine ? reds : blues, i = mine ? r++ : b++;
    return {
      seat: p.seat, team: p.team,
      x: mine ? W * 0.25 : W * 0.75,
      y: H * (i + 1) / (n + 1),
      vx: 0, vy: 0, r: CAR, m: 1, a: mine ? 0 : Math.PI,
      boost: 0, cool: 0, in: { u: 0, d: 0, l: 0, r: 0, fire: 0 }
    };
  });
}

function create(seats) {
  const state = {
    game: 'football', players: C.players(seats, (i) => ({ team: teamOf(i) })), turn: -1,
    phase: 'countdown', until: Date.now() + 2500, endAt: 0,
    cars: [], ball: null, goals: [0, 0], hit: null, log: [], over: false
  };
  state.players.forEach((p) => { p.touches = 0; p.goals = 0; });
  kickOff(state);
  return state;
}

function scored(state, team) {
  state.goals[team] += 1;
  state.players.forEach((p) => { if (p.team === team) p.score = state.goals[team]; });
  C.say(state, `${TEAMS[team].name} scores — ${state.goals[0]} : ${state.goals[1]}.`);
  if (state.goals[team] >= TARGET) {
    state.over = true;
    state.phase = 'over';
    return;
  }
  state.phase = 'countdown';
  state.until = Date.now() + 2200;
  kickOff(state, team === 0 ? -1 : 1);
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

  state.cars.forEach((car) => {
    const turn = (car.in.r ? 1 : 0) - (car.in.l ? 1 : 0);
    const gas = (car.in.u ? 1 : 0) - (car.in.d ? 1 : 0);
    car.a += turn * 3.2 * dt;
    if (car.in.fire && !car.boost && !car.cool) { car.boost = BOOST_MS; car.cool = COOL_MS; }
    if (car.boost > 0) car.boost -= dt * 1000;
    if (car.cool > 0) car.cool -= dt * 1000;
    const power = car.boost > 0 ? BOOST : ACCEL;
    car.vx += Math.cos(car.a) * power * gas * dt;
    car.vy += Math.sin(car.a) * power * gas * dt;
    P.friction(car, 0.25, dt);
    P.cap(car, car.boost > 0 ? BOOST_TOP : TOP);
    P.move(car, dt);
    P.walls(car, W, H, 0.3);
  });

  const ball = state.ball;
  P.friction(ball, 0.55, dt);
  P.move(ball, dt);
  if (ball.y < WALL + ball.r) { ball.y = WALL + ball.r; ball.vy = Math.abs(ball.vy) * 0.9; }
  if (ball.y > H - WALL - ball.r) { ball.y = H - WALL - ball.r; ball.vy = -Math.abs(ball.vy) * 0.9; }
  const inMouth = Math.abs(ball.y - H / 2) < GOAL / 2;
  if (ball.x < WALL + ball.r) {
    if (inMouth) { scored(state, 1); return 'state'; }
    ball.x = WALL + ball.r; ball.vx = Math.abs(ball.vx) * 0.9;
  }
  if (ball.x > W - WALL - ball.r) {
    if (inMouth) { scored(state, 0); return 'state'; }
    ball.x = W - WALL - ball.r; ball.vx = -Math.abs(ball.vx) * 0.9;
  }

  P.collide(state.cars, 0.6);
  state.hit = null;
  state.cars.forEach((car) => {
    const speed = P.hit(car, ball, 1);
    if (speed > 40) {
      state.players[car.seat].touches += 1;
      state.hit = { x: ball.x, y: ball.y, seat: car.seat };
    }
  });
  P.cap(ball, 900);

  if (now >= state.endAt) {
    state.over = true;
    state.phase = 'over';
    C.say(state, 'Full time.');
    return 'state';
  }
  return 'frame';
}

function input(state, seat, data) {
  const car = state.cars[seat];
  if (!car || !data) return null;
  car.in = { u: !!data.u, d: !!data.d, l: !!data.l, r: !!data.r, fire: !!data.fire };
  return null;
}

const act = () => ({ error: 'Drive with the arrow keys.' });

const frame = (state) => ({
  phase: state.phase, endsIn: C.left(state), goals: state.goals, hit: state.hit,
  ball: { x: P.round1(state.ball.x), y: P.round1(state.ball.y) },
  cars: state.cars.map((c) => ({
    seat: c.seat, x: P.round1(c.x), y: P.round1(c.y), a: P.round1(c.a),
    boost: c.boost > 0, cool: Math.max(0, Math.round(c.cool))
  }))
});

const view = (state) => Object.assign({
  game: 'football', w: W, h: H, wall: WALL, goal: GOAL, carR: CAR, ballR: BALL,
  target: TARGET, teams: TEAMS, turn: -1,
  players: C.publicPlayers(state, (p) => ({ team: p.team, touches: p.touches })),
  log: state.log.slice(-12), over: state.over
}, frame(state));

/* A team game: everyone on the winning side shares first place, and that is
 * a win rather than a draw. Level on goals really is a draw. */
function status(state) {
  const st = C.status(state);
  st.tied = state.goals[0] === state.goals[1];
  return st;
}

module.exports = {
  id: 'football', name: 'Car Football', minPlayers: 2, maxPlayers: 6,
  tickMs: 50, create, act, input, tick, frame, view, status
};
