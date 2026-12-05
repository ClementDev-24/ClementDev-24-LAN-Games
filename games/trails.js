/* Trail bikes — every bike leaves a solid wall behind it.
 *
 *  - Everyone moves at once and nobody can stop. Hit a wall, the edge or any
 *    trail (your own included) and you are out of the round.
 *  - The last bike running takes the round; first to three rounds wins.
 *  - Holding boost (space) doubles your speed while the tank lasts.
 */
'use strict';
const C = require('./common');

const W = 80, H = 50, TARGET = 3;
const DIRS = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] };
const OPPOSITE = { u: 'd', d: 'u', l: 'r', r: 'l' };
const STARTS = [
  [10, 12, 'r'], [W - 11, H - 13, 'l'], [W - 11, 12, 'l'], [10, H - 13, 'r'],
  [W / 2, 6, 'd'], [W / 2, H - 7, 'u']
];

function startRound(state, now) {
  state.round += 1;
  state.grid = {};
  state.bikes = state.players.map((p, i) => {
    const [x, y, dir] = STARTS[i];
    state.grid[x + ',' + y] = i;
    return { seat: i, x, y, dir, next: dir, alive: true, trail: [[x, y]], boost: 1, b: false };
  });
  state.phase = 'countdown';
  state.until = now + 3000;
  state.stepNo = 0;
}

function create(seats) {
  const state = {
    game: 'trails', players: C.players(seats), round: 0, turn: -1,
    bikes: [], grid: {}, phase: 'countdown', until: 0, stepNo: 0, fresh: [], log: [], over: false
  };
  startRound(state, Date.now());
  return state;
}

/** Move the given bikes one cell. Two bikes entering the same cell both crash. */
function advance(state, movers) {
  const targets = movers.map((b) => {
    b.dir = b.next;
    const [dx, dy] = DIRS[b.dir];
    return [b.x + dx, b.y + dy];
  });
  movers.forEach((b, i) => {
    const [x, y] = targets[i], key = x + ',' + y;
    const clash = targets.some((t, j) => j !== i && t[0] === x && t[1] === y);
    if (x < 0 || y < 0 || x >= W || y >= H || state.grid[key] !== undefined || clash) {
      b.alive = false;
      C.say(state, `${state.players[b.seat].name} crashed.`);
      return;
    }
    b.x = x; b.y = y; b.trail.push([x, y]);
    state.fresh.push([b.seat, x, y]);
  });
  movers.forEach((b) => { if (b.alive) state.grid[b.x + ',' + b.y] = b.seat; });
}

function step(state, now) {
  state.stepNo += 1;
  state.fresh = [];
  const live = state.bikes.filter((b) => b.alive);
  live.forEach((b) => {
    b.burning = b.b && b.boost > 0.03;
    b.boost = b.burning ? Math.max(0, b.boost - 0.035) : Math.min(1, b.boost + 0.006);
  });
  // everyone moves on even steps; bikes on boost also move on the odd ones
  const movers = live.filter((b) => state.stepNo % 2 === 0 || b.burning);
  if (movers.length) advance(state, movers);

  const alive = state.bikes.filter((b) => b.alive);
  if (alive.length > 1) return 'frame';

  if (alive.length === 1) {
    const p = state.players[alive[0].seat];
    p.score += 1;
    C.say(state, `${p.name} wins round ${state.round}.`);
    if (p.score >= TARGET) { state.over = true; state.phase = 'over'; return 'state'; }
  } else {
    C.say(state, `Round ${state.round} is a draw.`);
  }
  if (state.round >= 15) { state.over = true; state.phase = 'over'; return 'state'; }
  state.phase = 'roundEnd';
  state.until = now + 2500;
  return 'state';
}

function tick(state, now) {
  if (state.over) return null;
  if (state.phase === 'countdown') {
    if (now < state.until) return null;
    state.phase = 'play';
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
  const b = state.bikes[seat];
  if (!b || !b.alive || !data) return null;
  if (data.b !== undefined) b.b = !!data.b;
  if (DIRS[data.dir] && data.dir !== OPPOSITE[b.dir]) b.next = data.dir;
  return null;
}

const act = () => ({ error: 'Steer with the arrow keys.' });

/* Trails only ever grow, so a frame carries just the cells added this step;
   the full trails go out with each complete view. */
const frame = (state) => ({
  phase: state.phase, endsIn: C.left(state), fresh: state.fresh,
  heads: state.bikes.map((b) => ({ seat: b.seat, x: b.x, y: b.y, dir: b.dir, alive: b.alive, boost: Math.round(b.boost * 100), burn: !!b.burning }))
});

const view = (state) => Object.assign({
  game: 'trails', w: W, h: H, target: TARGET, round: state.round, turn: -1,
  trails: state.bikes.map((b) => b.trail),
  players: C.publicPlayers(state), log: state.log.slice(-12), over: state.over
}, frame(state), { fresh: [] });

module.exports = {
  id: 'trails', name: 'Trail Bikes', minPlayers: 2, maxPlayers: 6,
  tickMs: 45, create, act, input, tick, frame, view, status: C.status
};
