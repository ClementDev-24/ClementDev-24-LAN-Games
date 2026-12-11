/* Sumo Push — stay on the platform. Shove everyone else off it.
 *
 *  - Arrow keys to move, space for a short charge that hits much harder.
 *  - Nobody dies in the middle: you only go out over the edge, and the edge
 *    creeps inwards as the round goes on.
 *  - Last one standing takes the round. First to three rounds wins.
 */
'use strict';
const C = require('./common');
const P = require('./physics');

const W = 760, H = 760, CX = W / 2, CY = H / 2;
const START_R = 330, MIN_R = 120, SHRINK_AFTER = 12000, SHRINK_RATE = 14;
const TARGET = 3, ROUND_CAP = 12;
const BODY = 26, ACCEL = 950, TOP = 290, CHARGE = 3200, CHARGE_MS = 260, COOL_MS = 1800;

function startRound(state, now) {
  state.round += 1;
  state.radius = START_R;
  state.playStart = 0;
  const spots = P.around(state.players.length, CX, CY, START_R * 0.55);
  state.fighters = state.players.map((p, i) => ({
    seat: i, x: spots[i][0], y: spots[i][1], vx: 0, vy: 0, r: BODY, m: 1,
    alive: true, charge: 0, cool: 0, pushes: 0, in: { u: 0, d: 0, l: 0, r: 0, fire: 0 }
  }));
  state.phase = 'countdown';
  state.until = now + 3000;
}

function create(seats) {
  const state = {
    game: 'sumo', players: C.players(seats), turn: -1, round: 0,
    radius: START_R, fighters: [], phase: 'countdown', until: 0, playStart: 0,
    log: [], over: false
  };
  state.players.forEach((p) => { p.rounds = 0; p.pushes = 0; });
  startRound(state, Date.now());
  return state;
}

function endRound(state, now) {
  const alive = state.fighters.filter((f) => f.alive);
  if (alive.length === 1) {
    const p = state.players[alive[0].seat];
    p.rounds += 1;
    p.score = p.rounds;
    C.say(state, `${p.name} takes round ${state.round}.`);
    if (p.rounds >= TARGET) { state.over = true; state.phase = 'over'; return 'state'; }
  } else {
    C.say(state, `Round ${state.round}: everyone went over the edge.`);
  }
  if (state.round >= ROUND_CAP) { state.over = true; state.phase = 'over'; return 'state'; }
  state.phase = 'roundEnd';
  state.until = now + 2500;
  return 'state';
}

function tick(state, now) {
  if (state.over) return null;
  if (state.phase === 'countdown') {
    if (now < state.until) return null;
    state.phase = 'play';
    state.playStart = now;
    state.until = 0;
    return 'state';
  }
  if (state.phase === 'roundEnd') {
    if (now < state.until) return null;
    startRound(state, now);
    return 'state';
  }

  const dt = 0.05;
  const over = now - state.playStart - SHRINK_AFTER;
  if (over > 0) state.radius = Math.max(MIN_R, START_R - over / 1000 * SHRINK_RATE);

  const live = state.fighters.filter((f) => f.alive);
  live.forEach((f) => {
    if (f.in.fire && !f.charge && !f.cool) { f.charge = CHARGE_MS; f.cool = COOL_MS; }
    if (f.charge > 0) f.charge -= dt * 1000;
    if (f.cool > 0) f.cool -= dt * 1000;
    const power = f.charge > 0 ? CHARGE : ACCEL;
    f.vx += ((f.in.r ? 1 : 0) - (f.in.l ? 1 : 0)) * power * dt;
    f.vy += ((f.in.d ? 1 : 0) - (f.in.u ? 1 : 0)) * power * dt;
    P.friction(f, 0.18, dt);
    if (f.charge <= 0) P.cap(f, TOP);
    P.move(f, dt);
  });

  P.collide(live, 1.05, (a, b, speed) => {
    if (speed > 120) {
      const hitter = a.charge > 0 ? a : (b.charge > 0 ? b : null);
      if (hitter) { hitter.pushes += 1; state.players[hitter.seat].pushes += 1; }
    }
  });

  let fell = false;
  live.forEach((f) => {
    if (P.len(f.x - CX, f.y - CY) > state.radius + f.r * 0.6) {
      f.alive = false;
      fell = true;
      C.say(state, `${state.players[f.seat].name} is off the platform.`);
    }
  });

  if (state.fighters.filter((f) => f.alive).length <= 1) return endRound(state, now);
  return fell ? 'state' : 'frame';
}

function input(state, seat, data) {
  const f = state.fighters[seat];
  if (!f || !f.alive || !data) return null;
  f.in = { u: !!data.u, d: !!data.d, l: !!data.l, r: !!data.r, fire: !!data.fire };
  return null;
}

const act = () => ({ error: 'Move with the arrow keys.' });

const frame = (state) => ({
  phase: state.phase, endsIn: C.left(state), radius: P.round1(state.radius), round: state.round,
  fighters: state.fighters.map((f) => ({
    seat: f.seat, x: P.round1(f.x), y: P.round1(f.y), alive: f.alive,
    charge: f.charge > 0, cool: Math.max(0, Math.round(f.cool))
  }))
});

const view = (state) => Object.assign({
  game: 'sumo', w: W, h: H, cx: CX, cy: CY, startR: START_R, body: BODY,
  target: TARGET, turn: -1,
  players: C.publicPlayers(state, (p) => ({ rounds: p.rounds, pushes: p.pushes })),
  log: state.log.slice(-12), over: state.over
}, frame(state));

module.exports = {
  id: 'sumo', name: 'Sumo Push', minPlayers: 2, maxPlayers: 6,
  tickMs: 50, create, act, input, tick, frame, view, status: C.status
};
