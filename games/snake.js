/* Snake arena — everyone steers at once.
 *
 *  - Hitting a wall, yourself or another snake knocks you out of the round.
 *  - The last snake moving wins the round; first to three rounds wins the game.
 *  - After a minute the walls start closing in, so a round cannot stall.
 *  - A game that reaches fifteen rounds ends on the scores as they stand.
 */
'use strict';
const C = require('./common');

const W = 36, H = 24, TARGET = 3, FOOD = 3;
const DIRS = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] };
const OPPOSITE = { u: 'd', d: 'u', l: 'r', r: 'l' };
const STARTS = [
  [5, 4, 'r'], [W - 6, H - 5, 'l'], [W - 6, 4, 'd'], [5, H - 5, 'u'],
  [W / 2, 4, 'd'], [W / 2 - 1, H - 5, 'u']
];

function placeFood(state) {
  const taken = new Set();
  state.snakes.forEach((s) => s.body.forEach((c) => taken.add(c[0] + ',' + c[1])));
  state.food.forEach((f) => taken.add(f[0] + ',' + f[1]));
  const k = state.inset;
  for (let tries = 0; tries < 200; tries++) {
    const x = k + Math.floor(Math.random() * (W - 2 * k));
    const y = k + Math.floor(Math.random() * (H - 2 * k));
    if (!taken.has(x + ',' + y)) { state.food.push([x, y]); return; }
  }
}

function startRound(state, now) {
  state.round += 1;
  state.inset = 0;
  state.snakes = state.players.map((p, i) => {
    const [x, y, dir] = STARTS[i];
    const [dx, dy] = DIRS[dir];
    const body = [];
    for (let n = 0; n < 4; n++) body.push([x - dx * n, y - dy * n]);
    return { seat: i, body, dir, next: dir, alive: true };
  });
  state.food = [];
  for (let i = 0; i < FOOD; i++) placeFood(state);
  state.phase = 'countdown';
  state.until = now + 3000;
}

function create(seats) {
  const state = {
    game: 'snake', players: C.players(seats), round: 0, turn: -1,
    snakes: [], food: [], inset: 0, phase: 'countdown', until: 0, playStart: 0,
    log: [], over: false
  };
  startRound(state, Date.now());
  return state;
}

function step(state, now) {
  // the walls close in once a round has run for a minute
  const shrink = Math.min(8, Math.max(0, Math.floor((now - state.playStart - 60000) / 4000) + 1));
  if (now - state.playStart > 60000 && shrink > state.inset) {
    state.inset = shrink;
    state.food = state.food.filter((f) => inside(state, f[0], f[1]));
    while (state.food.length < FOOD) placeFood(state);
  }

  const live = state.snakes.filter((s) => s.alive);
  live.forEach((s) => {
    s.dir = s.next;
    const [dx, dy] = DIRS[s.dir];
    const head = [s.body[0][0] + dx, s.body[0][1] + dy];
    const at = state.food.findIndex((f) => f[0] === head[0] && f[1] === head[1]);
    s.body.unshift(head);
    if (at >= 0) { state.food.splice(at, 1); s.ate = true; } else s.body.pop();
  });

  const count = new Map();
  live.forEach((s) => s.body.forEach((c) => {
    const k = c[0] + ',' + c[1];
    count.set(k, (count.get(k) || 0) + 1);
  }));
  const dead = live.filter((s) => {
    const [x, y] = s.body[0];
    return !inside(state, x, y) || count.get(x + ',' + y) > 1;
  });
  dead.forEach((s) => {
    s.alive = false; s.body = [];
    C.say(state, `${state.players[s.seat].name} crashed.`);
  });
  live.forEach((s) => { if (s.ate) { s.ate = false; placeFood(state); } });

  const alive = state.snakes.filter((s) => s.alive);
  if (alive.length > 1) return 'frame';

  if (alive.length === 1) {
    const p = state.players[alive[0].seat];
    p.score += 1;
    C.say(state, `${p.name} wins round ${state.round}.`);
    if (p.score >= TARGET) { state.over = true; state.phase = 'over'; return 'state'; }
  } else {
    C.say(state, `Round ${state.round} is a draw.`);
  }
  // nobody steering: stop an abandoned game from running for ever
  if (state.round >= 15) { state.over = true; state.phase = 'over'; return 'state'; }
  state.phase = 'roundEnd';
  state.until = now + 2500;
  return 'state';
}

const inside = (state, x, y) =>
  x >= state.inset && y >= state.inset && x < W - state.inset && y < H - state.inset;

function tick(state, now) {
  if (state.over) return null;
  if (state.phase === 'countdown') {
    if (now < state.until) return null;
    state.phase = 'play'; state.playStart = now;
    return 'state';
  }
  if (state.phase === 'roundEnd') {
    if (now < state.until) return null;
    startRound(state, now);
    return 'state';
  }
  return step(state, now);
}

function input(state, seat, data) {
  const s = state.snakes[seat];
  const dir = data && data.dir;
  if (!s || !s.alive || !DIRS[dir] || dir === OPPOSITE[s.dir]) return null;
  s.next = dir;
  return null;
}

const act = () => ({ error: 'Steer with the arrow keys.' });

const frame = (state) => ({
  phase: state.phase, endsIn: C.left(state), inset: state.inset, food: state.food,
  snakes: state.snakes.map((s) => ({ seat: s.seat, alive: s.alive, body: s.body }))
});

const view = (state) => Object.assign({
  game: 'snake', w: W, h: H, target: TARGET, round: state.round, turn: -1,
  players: C.publicPlayers(state), log: state.log.slice(-12), over: state.over
}, frame(state));

module.exports = {
  id: 'snake', name: 'Snake Arena', minPlayers: 2, maxPlayers: 6,
  tickMs: 125, create, act, input, tick, frame, view, status: C.status
};
