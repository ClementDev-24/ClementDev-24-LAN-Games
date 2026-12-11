/* Paint Splat — ninety seconds to cover the floor in your colour.
 *
 *  - Everyone rolls around at once, painting the square they are on. Painting
 *    over someone else's colour takes it off them.
 *  - Space is a dash: quicker for a moment, then a short wait before the next.
 *  - Most squares when the time runs out wins. Nobody can be knocked out.
 */
'use strict';
const C = require('./common');

const W = 44, H = 28, LIMIT = 90000;
const STEP = 110, DASH_STEP = 55, DASH_MS = 1600, COOL_MS = 4000;
const DIRS = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] };

function create(seats) {
  const state = {
    game: 'splat', players: C.players(seats), turn: -1,
    grid: new Array(W * H).fill(null), fresh: [],
    phase: 'countdown', until: Date.now() + 3000, endAt: 0, synced: 0,
    log: [], over: false
  };
  const spots = [[2, 2], [W - 3, H - 3], [W - 3, 2], [2, H - 3], [Math.floor(W / 2), 2], [Math.floor(W / 2), H - 3]];
  state.rollers = state.players.map((p, i) => ({
    seat: i, x: spots[i][0], y: spots[i][1], dir: 'r',
    dash: 0, cool: 0, moveAt: 0, in: { u: 0, d: 0, l: 0, r: 0, fire: 0 }
  }));
  state.players.forEach((p) => { p.cells = 0; p.dashes = 0; });
  state.rollers.forEach((r) => paint(state, r));
  return state;
}

function paint(state, roller) {
  const at = roller.y * W + roller.x;
  const was = state.grid[at];
  if (was === roller.seat) return;
  if (was !== null) state.players[was].cells -= 1;
  state.grid[at] = roller.seat;
  const me = state.players[roller.seat];
  me.cells += 1;
  me.score = me.cells;
  state.fresh.push([roller.x, roller.y, roller.seat]);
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
  state.fresh = [];

  state.rollers.forEach((r) => {
    if (r.in.fire && !r.dash && !r.cool) {
      r.dash = DASH_MS;
      r.cool = COOL_MS + DASH_MS;
      state.players[r.seat].dashes += 1;
    }
    if (r.dash > 0) r.dash -= 60;
    if (r.cool > 0) r.cool -= 60;
    if (now < r.moveAt) return;
    const key = ['u', 'd', 'l', 'r'].find((k) => r.in[k]);
    if (key) r.dir = key;
    if (!key) return;
    const [dx, dy] = DIRS[r.dir];
    r.x = Math.max(0, Math.min(W - 1, r.x + dx));
    r.y = Math.max(0, Math.min(H - 1, r.y + dy));
    r.moveAt = now + (r.dash > 0 ? DASH_STEP : STEP);
    paint(state, r);
  });

  if (now >= state.endAt) {
    state.over = true;
    state.phase = 'over';
    const top = [...state.players].sort((a, b) => b.cells - a.cells)[0];
    C.say(state, `Time — ${top.name} covered ${top.cells} squares.`);
    return 'state';
  }
  // the squares each player holds only travel with a full state, so send one
  // every couple of seconds to keep the seat strip and the scores honest
  if (now - state.synced > 2000) { state.synced = now; return 'state'; }
  return 'frame';
}

function input(state, seat, data) {
  const r = state.rollers[seat];
  if (!r || !data) return null;
  r.in = { u: !!data.u, d: !!data.d, l: !!data.l, r: !!data.r, fire: !!data.fire };
  return null;
}

const act = () => ({ error: 'Roll around with the arrow keys.' });

const frame = (state) => ({
  phase: state.phase, endsIn: C.left(state), fresh: state.fresh,
  rollers: state.rollers.map((r) => ({
    seat: r.seat, x: r.x, y: r.y, dash: r.dash > 0, cool: Math.max(0, Math.round(r.cool))
  })),
  cells: state.players.map((p) => p.cells)
});

const view = (state) => Object.assign({
  game: 'splat', w: W, h: H, grid: state.grid, turn: -1, limit: LIMIT,
  players: C.publicPlayers(state, (p) => ({ cells: p.cells, dashes: p.dashes })),
  log: state.log.slice(-12), over: state.over
}, frame(state));

module.exports = {
  id: 'splat', name: 'Paint Splat', minPlayers: 2, maxPlayers: 6,
  tickMs: 60, create, act, input, tick, frame, view, status: C.status
};
