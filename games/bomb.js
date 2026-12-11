/* Bomb Arena — blow the crates up, and each other.
 *
 *  - Arrow keys walk you a square at a time; space leaves a bomb behind you.
 *  - A bomb goes off after a couple of seconds, throwing flame along the four
 *    directions until a wall stops it. Flame sets off other bombs.
 *  - Crates sometimes hide a pick-up: a longer blast, another bomb, or boots
 *    that make you quicker.
 *  - Last one alive takes the round. First to three rounds wins.
 */
'use strict';
const C = require('./common');

const W = 15, H = 11;                              // odd numbers, so the pillars line up
const WALL = 1, SOFT = 2;                          // grid values; 0 is clear
const FUSE = 2300, FLAME_MS = 480, STEP = 190, FAST = 34, MIN_STEP = 110;
const TARGET = 3, ROUND_MS = 110000, ROUND_CAP = 10;
const CORNERS = [[1, 1], [W - 2, H - 2], [W - 2, 1], [1, H - 2]];
const DIRS = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] };
const KINDS = ['range', 'bomb', 'speed'];

const at = (state, x, y) => (x < 0 || y < 0 || x >= W || y >= H ? WALL : state.grid[y * W + x]);
const set = (state, x, y, v) => { state.grid[y * W + x] = v; };

function layout(state) {
  const grid = new Array(W * H).fill(0);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
      if (edge || (x % 2 === 0 && y % 2 === 0)) grid[y * W + x] = WALL;
      else if (Math.random() < 0.72) grid[y * W + x] = SOFT;
    }
  }
  state.grid = grid;
  // elbow room where people start
  CORNERS.slice(0, state.players.length).forEach(([cx, cy]) => {
    [[0, 0], [1, 0], [0, 1], [2, 0], [0, 2]].forEach(([dx, dy]) => {
      const x = cx + (cx === 1 ? dx : -dx), y = cy + (cy === 1 ? dy : -dy);
      if (at(state, x, y) === SOFT) set(state, x, y, 0);
    });
  });
}

function startRound(state, now) {
  state.round += 1;
  layout(state);
  state.walkers = state.players.map((p, i) => ({
    seat: i, x: CORNERS[i][0], y: CORNERS[i][1], alive: true,
    step: STEP, bombs: 1, range: 2, out: 0, moveAt: 0, in: { u: 0, d: 0, l: 0, r: 0, fire: 0 }
  }));
  state.bombs = [];
  state.flames = [];
  state.drops = [];
  state.phase = 'countdown';
  state.until = now + 3000;
}

function create(seats) {
  const state = {
    game: 'bomb', players: C.players(seats), turn: -1, round: 0,
    grid: [], walkers: [], bombs: [], flames: [], drops: [],
    phase: 'countdown', until: 0, roundEnd: 0, log: [], over: false
  };
  state.players.forEach((p) => { p.rounds = 0; p.kills = 0; p.crates = 0; });
  startRound(state, Date.now());
  return state;
}

const bombAt = (state, x, y) => state.bombs.find((b) => b.x === x && b.y === y);
const dropAt = (state, x, y) => state.drops.findIndex((d) => d.x === x && d.y === y);

/** Flame from one bomb: the middle, then out along each direction.
 *  `fire` sets off any bomb the flame reaches, which is how chains work. */
function burst(state, bomb, now, fire) {
  const cells = [[bomb.x, bomb.y]];
  Object.keys(DIRS).forEach((key) => {
    const [dx, dy] = DIRS[key];
    for (let n = 1; n <= bomb.range; n++) {
      const x = bomb.x + dx * n, y = bomb.y + dy * n;
      const what = at(state, x, y);
      if (what === WALL) break;
      cells.push([x, y]);
      if (what === SOFT) {
        set(state, x, y, 0);
        state.players[bomb.seat].crates += 1;
        if (Math.random() < 0.32) state.drops.push({ x, y, kind: C.shuffle(KINDS)[0] });
        break;
      }
      const other = bombAt(state, x, y);
      if (other) fire(other);
      const drop = dropAt(state, x, y);
      if (drop >= 0) state.drops.splice(drop, 1);   // flame destroys a pick-up
    }
  });
  cells.forEach(([x, y]) => state.flames.push({ x, y, until: now + FLAME_MS, seat: bomb.seat }));
  const owner = state.walkers[bomb.seat];
  if (owner) owner.out = Math.max(0, owner.out - 1);
}

function endRound(state, now) {
  const alive = state.walkers.filter((w) => w.alive);
  if (alive.length === 1) {
    const p = state.players[alive[0].seat];
    p.rounds += 1;
    p.score = p.rounds;
    C.say(state, `${p.name} takes round ${state.round}.`);
    if (p.rounds >= TARGET) { state.over = true; state.phase = 'over'; return 'state'; }
  } else {
    C.say(state, `Round ${state.round} ends with nobody left.`);
  }
  if (state.round >= ROUND_CAP) { state.over = true; state.phase = 'over'; return 'state'; }
  state.phase = 'roundEnd';
  state.until = now + 2800;
  return 'state';
}

function tick(state, now) {
  if (state.over) return null;
  if (state.phase === 'countdown') {
    if (now < state.until) return null;
    state.phase = 'play';
    state.roundEnd = now + ROUND_MS;
    state.until = state.roundEnd;
    return 'state';
  }
  if (state.phase === 'roundEnd') {
    if (now < state.until) return null;
    startRound(state, now);
    return 'state';
  }

  let big = false;
  const live = state.walkers.filter((w) => w.alive);

  live.forEach((w) => {
    if (now < w.moveAt) return;
    const dir = ['u', 'd', 'l', 'r'].find((k) => w.in[k]);
    if (!dir) return;
    const [dx, dy] = DIRS[dir];
    const nx = w.x + dx, ny = w.y + dy;
    if (at(state, nx, ny) !== 0 || bombAt(state, nx, ny)) return;
    w.x = nx; w.y = ny;
    w.moveAt = now + w.step;
    const drop = dropAt(state, nx, ny);
    if (drop >= 0) {
      const kind = state.drops.splice(drop, 1)[0].kind;
      if (kind === 'range') w.range = Math.min(7, w.range + 1);
      else if (kind === 'bomb') w.bombs = Math.min(6, w.bombs + 1);
      else w.step = Math.max(MIN_STEP, w.step - FAST);
      big = true;
    }
  });

  live.forEach((w) => {
    if (!w.in.fire || w.out >= w.bombs || bombAt(state, w.x, w.y)) return;
    state.bombs.push({ seat: w.seat, x: w.x, y: w.y, at: now, until: now + FUSE, range: w.range });
    w.out += 1;
    big = true;
  });

  const due = state.bombs.filter((b) => now >= b.until);
  if (due.length) {
    const gone = new Set();
    const fire = (bomb) => {
      if (gone.has(bomb)) return;
      gone.add(bomb);
      burst(state, bomb, now, fire);
    };
    due.forEach(fire);
    state.bombs = state.bombs.filter((b) => !gone.has(b));
    big = true;
  }

  state.flames = state.flames.filter((f) => now < f.until);
  live.forEach((w) => {
    const flame = state.flames.find((f) => f.x === w.x && f.y === w.y);
    if (!flame) return;
    w.alive = false;
    big = true;
    const me = state.players[w.seat];
    if (flame.seat === w.seat) {
      C.say(state, `${me.name} blew themselves up.`);
    } else {
      const killer = state.players[flame.seat];
      killer.kills += 1;
      C.say(state, `${killer.name} caught ${me.name} in the blast.`);
    }
  });

  if (state.walkers.filter((w) => w.alive).length <= 1) return endRound(state, now);
  if (now >= state.roundEnd) {
    C.say(state, 'The round runs out of time.');
    state.walkers.forEach((w) => { w.alive = false; });
    return endRound(state, now);
  }
  return big ? 'state' : 'frame';
}

function input(state, seat, data) {
  const w = state.walkers[seat];
  if (!w || !w.alive || !data) return null;
  w.in = { u: !!data.u, d: !!data.d, l: !!data.l, r: !!data.r, fire: !!data.fire };
  return null;
}

const act = () => ({ error: 'Walk with the arrow keys and drop bombs with space.' });

const frame = (state) => ({
  phase: state.phase, endsIn: C.left(state), round: state.round,
  walkers: state.walkers.map((w) => ({
    seat: w.seat, x: w.x, y: w.y, alive: w.alive, range: w.range, bombs: w.bombs, quick: w.step < STEP
  })),
  bombs: state.bombs.map((b) => ({ x: b.x, y: b.y, seat: b.seat, fuse: Math.max(0, b.until - Date.now()) })),
  flames: state.flames.map((f) => ({ x: f.x, y: f.y })),
  drops: state.drops.map((d) => ({ x: d.x, y: d.y, kind: d.kind }))
});

const view = (state) => Object.assign({
  game: 'bomb', w: W, h: H, grid: state.grid, target: TARGET, fuse: FUSE, turn: -1,
  players: C.publicPlayers(state, (p) => ({ rounds: p.rounds, kills: p.kills, crates: p.crates })),
  log: state.log.slice(-12), over: state.over
}, frame(state));

module.exports = {
  id: 'bomb', name: 'Bomb Arena', minPlayers: 2, maxPlayers: 4,
  tickMs: 60, create, act, input, tick, frame, view, status: C.status
};
