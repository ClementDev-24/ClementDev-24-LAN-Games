/* Curling — two teams, three ends, four stones a team each end.
 *
 *  - The thrower picks a target (the skip's broom), a weight and a turn. The
 *    stone curls the way it turns, and curls more as it slows down.
 *  - While the stone is on its way to the tee line, anyone on the throwing
 *    team can hold space to sweep: it travels further and curls less.
 *  - A stone that stops short of the far hog line without touching another
 *    is taken off. So is anything that crosses the back line or hits a side.
 *  - After each end, the team with the stone nearest the button scores one
 *    for every stone nearer than the other team's best. Only stones touching
 *    the house count.
 *  - The team that scores throws first in the next end; the other has the
 *    last stone (the hammer). Level after three ends: one extra end.
 *
 * Distances are in centimetres on a real sheet; time runs a little faster
 * than on real ice so a draw takes about eight seconds.
 */
'use strict';
const C = require('./common');
const P = require('./physics');

const HOG_FAR = 2195, TEE = 2835, BACK = 3018, HALF = 237.5, HACK = -640;
const STONE = 14.5, HOUSE = 183, RINGS = [183, 122, 61, 15];
const DECEL = 80, SWEEP_DECEL = 0.88, CURL = 22, SWEEP_CURL = 0.55, CURL_SPEED = 120;
const DRAW_MIN = 2150, DRAW_MAX = 3150, TAKEOUT = 1000, DRAW_SHARE = 0.7;
const ENDS = 3, STONES = 4, MAX_EXTRA = 1;
const AIM_MS = 30000, SETTLE_MS = 1600, END_MS = 5000, SUB = 6;

const teamOf = (seat) => seat % 2;

/** Weight 0..1 to release speed: most of the slider is draw weight, the top is takeout. */
function speedFor(weight) {
  const w = P.clamp(weight, 0, 1);
  if (w <= DRAW_SHARE) return Math.sqrt(2 * DECEL * (DRAW_MIN + w / DRAW_SHARE * (DRAW_MAX - DRAW_MIN)));
  const top = Math.sqrt(2 * DECEL * DRAW_MAX);
  return top + (w - DRAW_SHARE) / (1 - DRAW_SHARE) * (TAKEOUT - top);
}

function startEnd(state, now) {
  state.end += 1;
  state.stones = [];
  state.thrown = [0, 0];
  state.next = state.first;              // the team throwing the next stone
  state.live = null;
  beginAim(state, now);
  C.say(state, `End ${state.end}. ${teamName(state, 1 - state.first)} have the hammer.`);
}

function teamName(state, team) {
  return state.players.filter((p) => teamOf(p.seat) === team).map((p) => p.name).join(' & ');
}

/** Whose throw it is: team members take turns, starting with someone new each end. */
function throwerOf(state) {
  const team = state.next;
  const members = state.players.filter((p) => teamOf(p.seat) === team);
  return members[(state.thrown[team] + state.end - 1) % members.length].seat;
}

function beginAim(state, now) {
  state.phase = 'aim';
  state.thrower = throwerOf(state);
  state.aim = { broom: 0, weight: 0.5, spin: 1 };
  state.until = now + AIM_MS;
}

function create(seats) {
  const state = {
    game: 'curling', players: C.players(seats), turn: -1, end: 0, ends: ENDS,
    first: 0, stones: [], thrown: [0, 0], next: 0, live: null, ids: 0,
    phase: 'aim', thrower: 0, aim: null, until: 0, sweeping: false, aimMoved: false,
    teams: [{ points: 0, ends: [] }, { points: 0, ends: [] }],
    lastEnd: null, log: [], over: false
  };
  state.players.forEach((p) => { p.team = teamOf(p.seat); p.sweep = false; p.score = 0; });
  startEnd(state, Date.now());
  return state;
}

function release(state, aim, now) {
  const v = speedFor(aim.weight);
  const angle = Math.atan2(P.clamp(aim.broom, -200, 200), TEE);
  const s = {
    id: ++state.ids, team: state.next, by: state.thrower, x: 0, y: 0,
    vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, r: STONE, m: 1,
    spin: aim.spin > 0 ? 1 : -1, curl: true, touched: false, rot: 0, out: false
  };
  state.stones.push(s);
  state.live = s.id;
  state.thrown[state.next] += 1;
  state.phase = 'run';
  state.until = 0;
  state.lastAim = { broom: Math.round(aim.broom), weight: aim.weight, spin: s.spin };
  state.thrownAt = now;
}

/** One small slice of time for every stone on the ice. */
function step(state, dt) {
  const live = state.stones.find((s) => s.id === state.live);
  const sweep = !!(live && state.sweeping && live.x < TEE);
  const moving = state.stones.filter((s) => !s.out && (s.vx || s.vy));
  moving.forEach((s) => {
    const sp = Math.hypot(s.vx, s.vy);
    const isLive = s === live;
    const decel = DECEL * (isLive && sweep ? SWEEP_DECEL : 1);
    const next = Math.max(0, sp - decel * dt);
    if (next === 0) { s.vx = s.vy = 0; return; }
    if (isLive && s.curl) {
      // sideways push grows as the stone slows: most of the curl is near the end
      const lat = s.spin * CURL * (sweep ? SWEEP_CURL : 1) / (0.18 + sp / CURL_SPEED);
      const nx = -s.vy / sp, ny = s.vx / sp;      // to the stone's right when spin is 1
      s.vx += nx * lat * dt;
      s.vy += ny * lat * dt;
    }
    const now = Math.hypot(s.vx, s.vy) || 1;
    s.vx *= next / now; s.vy *= next / now;
    s.x += s.vx * dt; s.y += s.vy * dt;
    s.rot += s.spin * next * dt * 0.0036;
  });
  const onIce = state.stones.filter((s) => !s.out);
  P.collide(onIce, 0.9, (a, b) => {
    a.touched = b.touched = true;
    a.curl = b.curl = false;                      // a struck stone runs straight
  });
  onIce.forEach((s) => {
    if (Math.abs(s.y) + s.r > HALF || s.x - s.r > BACK) {
      s.out = true; s.vx = s.vy = 0;
    }
  });
}

const stopped = (state) => state.stones.every((s) => s.out || (!s.vx && !s.vy));

function distToTee(s) { return Math.hypot(s.x - TEE, s.y); }

/** Score the end: { team, points } (team null for a blank end). */
function scoreEnd(state) {
  const inHouse = state.stones.filter((s) => !s.out && distToTee(s) <= HOUSE + s.r)
    .sort((a, b) => distToTee(a) - distToTee(b));
  if (!inHouse.length) return { team: null, points: 0 };
  const team = inHouse[0].team;
  const theirs = inHouse.find((s) => s.team !== team);
  const limit = theirs ? distToTee(theirs) : Infinity;
  return { team, points: inHouse.filter((s) => s.team === team && distToTee(s) < limit).length };
}

function settle(state, now) {
  const live = state.stones.find((s) => s.id === state.live);
  if (live && !live.out && !live.touched && live.x + live.r < HOG_FAR) {
    live.out = true;
    C.say(state, 'Short of the hog line — that stone comes off.');
  } else if (live && live.out) {
    C.say(state, 'Out of play.');
  }
  state.stones = state.stones.filter((s) => !s.out);
  state.live = null;
  state.sweeping = false;
  state.players.forEach((p) => { p.sweep = false; });
  state.phase = 'settle';
  state.until = now + SETTLE_MS;
}

function endOfEnd(state, now) {
  const res = scoreEnd(state);
  state.lastEnd = { end: state.end, team: res.team, points: res.points };
  state.teams.forEach((t, i) => t.ends.push(res.team === i ? res.points : 0));
  if (res.team === null) {
    C.say(state, `End ${state.end} is blank. The hammer stays.`);
  } else {
    state.teams[res.team].points += res.points;
    C.say(state, `${teamName(state, res.team)} score ${res.points} in end ${state.end}.`);
    state.first = res.team;            // the team that scored throws first next end
  }
  state.players.forEach((p) => { p.score = state.teams[p.team].points; });
  const [a, b] = state.teams.map((t) => t.points);
  if (state.end >= ENDS && (a !== b || state.end >= ENDS + MAX_EXTRA)) {
    state.over = true;
    state.phase = 'over';
    state.until = 0;
    state.winner = a === b ? null : a > b ? 0 : 1;
    return;
  }
  if (state.end >= ENDS) C.say(state, 'All square — one extra end.');
  state.phase = 'endScore';
  state.until = now + END_MS;
}

function tick(state, now) {
  if (state.over) return null;
  if (state.phase === 'aim') {
    if (now >= state.until) {
      C.say(state, `${state.players[state.thrower].name} ran out of time; the stone goes down the middle.`);
      release(state, { broom: 0, weight: 0.45, spin: Math.random() < 0.5 ? 1 : -1 }, now);
      return 'state';
    }
    if (state.aimMoved) { state.aimMoved = false; return 'frame'; }
    return null;
  }
  if (state.phase === 'run') {
    state.sweeping = state.players.some((p) => p.sweep && p.team === state.next);
    const dt = 0.05 / SUB;
    for (let i = 0; i < SUB; i++) step(state, dt);
    if (stopped(state)) { settle(state, now); return 'state'; }
    return 'frame';
  }
  if (state.phase === 'settle') {
    if (now < state.until) return null;
    if (state.thrown[0] >= STONES && state.thrown[1] >= STONES) { endOfEnd(state, now); return 'state'; }
    state.next = state.thrown[0] === state.thrown[1] ? state.first : 1 - state.next;
    beginAim(state, now);
    return 'state';
  }
  if (state.phase === 'endScore') {
    if (now < state.until) return null;
    startEnd(state, now);
    return 'state';
  }
  return null;
}

function cleanAim(a) {
  if (!a) return null;
  const broom = Number(a.broom), weight = Number(a.weight), spin = Number(a.spin);
  if (![broom, weight, spin].every(Number.isFinite)) return null;
  return { broom: P.clamp(broom, -200, 200), weight: P.clamp(weight, 0, 1), spin: spin > 0 ? 1 : -1 };
}

/** Actions: { type: 'throw', broom (cm left/right of the centre line), weight (0..1), spin (1 or -1) } */
function act(state, seat, action) {
  if (state.over) return { error: 'The game is over.' };
  if (!action || action.type !== 'throw') return { error: 'Unknown action.' };
  if (state.phase !== 'aim') return { error: 'Wait for the stones to stop.' };
  if (seat !== state.thrower) return { error: 'It is not your throw.' };
  const aim = cleanAim(action);
  if (!aim) return { error: 'Set the line, weight and turn first.' };
  release(state, aim, Date.now());
  return { state };
}

/** Held space while a stone runs (sweeping), and the thrower's aim while they line it up. */
function input(state, seat, data) {
  const p = state.players[seat];
  if (!p || !data) return null;
  if (state.phase === 'run') p.sweep = !!data.fire;
  if (state.phase === 'aim' && seat === state.thrower && data.aim) {
    const aim = cleanAim(data.aim);
    if (aim) { state.aim = aim; state.aimMoved = true; }
  }
  return null;
}

/** Partners share a place; level teams at the end are a draw. */
function status(state) {
  const [a, b] = state.teams.map((t) => t.points);
  const tied = a === b;
  const order = a >= b ? [0, 1] : [1, 0];
  const firstSize = state.players.filter((p) => p.team === order[0]).length;
  const standings = [];
  order.forEach((team, i) => {
    state.players.filter((p) => p.team === team).forEach((p) => {
      standings.push({
        seat: p.seat, name: p.name, userId: p.userId,
        place: tied || i === 0 ? 1 : firstSize + 1, score: state.teams[team].points
      });
    });
  });
  return { over: state.over, standings, tied: state.over && tied, winnerSeat: state.over && !tied ? standings[0].seat : null };
}

const round = (v) => Math.round(v * 10) / 10;
const frame = (state) => ({
  phase: state.phase, endsIn: C.left(state), live: state.live, sweeping: state.sweeping,
  aim: state.phase === 'aim' ? state.aim : null,
  stones: state.stones.filter((s) => !s.out).map((s) => [s.id, s.team, round(s.x), round(s.y), Math.round(s.rot * 100) / 100])
});

const view = (state) => Object.assign({
  game: 'curling', turn: state.phase === 'aim' ? state.thrower : -1, thrower: state.thrower,
  next: state.next, end: state.end, ends: ENDS, perEnd: STONES, thrown: state.thrown, first: state.first,
  teams: state.teams, lastEnd: state.lastEnd, lastAim: state.lastAim || null,
  sheet: { hogFar: HOG_FAR, tee: TEE, back: BACK, half: HALF, hack: HACK, stone: STONE, rings: RINGS },
  slider: { drawShare: DRAW_SHARE, drawMin: DRAW_MIN, drawMax: DRAW_MAX },
  players: C.publicPlayers(state, (p) => ({ team: p.team })),
  log: state.log.slice(-12), over: state.over
}, frame(state));

module.exports = {
  id: 'curling', name: 'Curling', minPlayers: 2, maxPlayers: 4,
  tickMs: 50, create, act, input, tick, frame, view, status,
  speedFor, step, scoreEnd, TEE, HOG_FAR, BACK, HALF, STONE, HOUSE, DECEL
};
