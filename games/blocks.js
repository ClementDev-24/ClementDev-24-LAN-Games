/* Falling Blocks — head-to-head line clearing, everyone at once.
 *
 *  - Two to four players, each with their own ten-by-twenty well and the same
 *    run of pieces. Left and right slide, up turns, down drops faster, space
 *    drops all the way.
 *  - Fill a row edge to edge and it clears. Clearing two at once sends one
 *    row of rubbish to an opponent, three sends two, four sends four. Rubbish
 *    rises from the bottom with one gap; clearing rows cancels rubbish that
 *    is on its way to you first.
 *  - The pieces fall faster every thirty seconds. Run out of room and you are
 *    out of the round; the last one left takes it. After two and a half
 *    minutes the round goes to whoever has cleared the most rows.
 *  - First to two rounds wins. If everyone left runs out of room at the same
 *    moment, the most rows cleared takes the round; a dead heat takes nobody's.
 *    After five rounds the most rounds won decides it.
 */
'use strict';
const C = require('./common');

const W = 10, H = 20, TO_WIN = 2, MAX_ROUNDS = 5, ROUND_MS = 150000, COUNT_MS = 3000, BREAK_MS = 3000;
const LOCK_MS = 450, MAX_RESETS = 15, DAS_MS = 170, ARR_MS = 50, SOFT_MS = 40, RUBBISH = 7;
const LINE_POINTS = [0, 100, 300, 500, 800];
const SENDS = [0, 0, 1, 2, 4];

/* Seven shapes, each in the box it turns inside. */
const SHAPES = [
  { size: 4, cells: [[0, 1], [1, 1], [2, 1], [3, 1]] },   // I
  { size: 2, cells: [[0, 0], [1, 0], [0, 1], [1, 1]] },   // O
  { size: 3, cells: [[1, 0], [0, 1], [1, 1], [2, 1]] },   // T
  { size: 3, cells: [[1, 0], [2, 0], [0, 1], [1, 1]] },   // S
  { size: 3, cells: [[0, 0], [1, 0], [1, 1], [2, 1]] },   // Z
  { size: 3, cells: [[0, 0], [0, 1], [1, 1], [2, 1]] },   // J
  { size: 3, cells: [[2, 0], [0, 1], [1, 1], [2, 1]] }    // L
];
// every shape in all four turns: ROT[type][turn] = cells
const ROT = SHAPES.map((s) => {
  const out = [s.cells];
  for (let r = 1; r < 4; r++) out.push(out[r - 1].map(([x, y]) => [s.size - 1 - y, x]));
  return out;
});

const cellsOf = (pc) => ROT[pc.t][pc.r].map(([x, y]) => [pc.x + x, pc.y + y]);

function fits(well, pc) {
  return cellsOf(pc).every(([x, y]) => x >= 0 && x < W && y < H && (y < 0 || well[y * W + x] < 0));
}

function bag() { return C.shuffle([0, 1, 2, 3, 4, 5, 6]); }

function pieceAt(state, i) {
  while (state.seq.length <= i) state.seq.push(...bag());
  return state.seq[i];
}

function freshWell() { return new Array(W * H).fill(-1); }

function resetRound(state, now) {
  state.seq = [];
  state.phase = 'countdown';
  state.until = now + COUNT_MS;
  state.wells.forEach((w) => {
    Object.assign(w, {
      well: freshWell(), piece: null, next: 0, alive: true, lines: 0, points: 0, pending: [],
      dropAt: 0, lockAt: null, resets: 0, dasAt: 0, softAt: 0, taps: {}, target: w.seat
    });
  });
}

function create(seats) {
  const state = {
    game: 'blocks', players: C.players(seats), turn: -1, round: 1,
    seq: [], wells: [], phase: 'countdown', until: 0, roundStart: 0, synced: 0, dirty: true,
    roundWinner: null, log: [], over: false
  };
  state.players.forEach((p) => { p.totalLines = 0; p.rounds = 0; });
  state.wells = state.players.map((p) => ({ seat: p.seat, in: { u: 0, d: 0, l: 0, r: 0, fire: 0 } }));
  resetRound(state, Date.now());
  return state;
}

function speed(state, now) {
  const level = 1 + Math.floor(Math.max(0, now - state.roundStart) / 30000);
  return { level, every: Math.max(80, Math.round(900 * Math.pow(0.8, level - 1))) };
}

function spawn(state, w, now) {
  const t = pieceAt(state, w.next);
  w.next += 1;
  pieceAt(state, w.next);                              // so the preview is always there
  const size = SHAPES[t].size;
  w.piece = { t, r: 0, x: Math.floor((W - size) / 2), y: t === 0 ? -1 : 0 };
  w.lockAt = null;
  w.resets = 0;
  w.dropAt = now + speed(state, now).every;
  if (!fits(w.well, w.piece)) knockOut(state, w);
}

function knockOut(state, w) {
  if (!w.alive) return;
  w.alive = false;
  w.piece = null;
  C.say(state, `${state.players[w.seat].name} runs out of room.`);
}

function tryMove(w, dx, dy, now) {
  const moved = { t: w.piece.t, r: w.piece.r, x: w.piece.x + dx, y: w.piece.y + dy };
  if (!fits(w.well, moved)) return false;
  w.piece = moved;
  touch(w, now);
  return true;
}

function tryTurn(w, now) {
  for (const dy of [0, -1]) {
    for (const dx of [0, -1, 1, -2, 2]) {
      const turned = { t: w.piece.t, r: (w.piece.r + 1) % 4, x: w.piece.x + dx, y: w.piece.y + dy };
      if (fits(w.well, turned)) { w.piece = turned; touch(w, now); return true; }
    }
  }
  return false;
}

/** A piece that moves while resting gets a little longer before it locks. */
function touch(w, now) {
  if (w.lockAt !== null && w.resets < MAX_RESETS) { w.lockAt = now + LOCK_MS; w.resets += 1; }
}

function nextTarget(state, w) {
  const n = state.wells.length;
  for (let i = 1; i <= n; i++) {
    const s = (w.target + i) % n;
    if (s !== w.seat && state.wells[s].alive) { w.target = s; return state.wells[s]; }
  }
  return null;
}

function addRubbish(state, w) {
  let rows = w.pending.reduce((a, b) => a + b, 0);
  if (!rows) return;
  w.pending = [];
  rows = Math.min(rows, H);
  // anything pushed off the top ends the round for them
  for (let i = 0; i < rows * W; i++) if (w.well[i] >= 0) { knockOut(state, w); return; }
  const hole = Math.floor(Math.random() * W);
  const added = [];
  for (let r = 0; r < rows; r++) for (let x = 0; x < W; x++) added.push(x === hole ? -1 : RUBBISH);
  w.well = w.well.slice(rows * W).concat(added);
}

function lock(state, w, now) {
  const cells = cellsOf(w.piece);
  if (cells.some(([, y]) => y < 0)) { knockOut(state, w); return; }
  cells.forEach(([x, y]) => { w.well[y * W + x] = w.piece.t; });
  w.piece = null;

  const full = [];
  for (let y = 0; y < H; y++) {
    let filled = true;
    for (let x = 0; x < W; x++) if (w.well[y * W + x] < 0) { filled = false; break; }
    if (filled) full.push(y);
  }
  if (full.length) {
    const keep = [];
    for (let y = 0; y < H; y++) if (full.indexOf(y) < 0) keep.push(...w.well.slice(y * W, y * W + W));
    w.well = new Array(full.length * W).fill(-1).concat(keep);
    w.lines += full.length;
    w.points += LINE_POINTS[full.length];
    state.players[w.seat].totalLines += full.length;
    let send = SENDS[full.length];
    while (send > 0 && w.pending.length) {             // cancel what is coming first
      const take = Math.min(send, w.pending[0]);
      w.pending[0] -= take; send -= take;
      if (!w.pending[0]) w.pending.shift();
    }
    if (send > 0) {
      const target = nextTarget(state, w);
      if (target) target.pending.push(send);
    }
    if (full.length === 4) C.say(state, `${state.players[w.seat].name} clears four rows at once!`);
  } else {
    addRubbish(state, w);
  }
  if (w.alive) spawn(state, w, now);
}

function step(state, w, now) {
  if (!w.alive || !w.piece) return;
  const k = w.in, taps = w.taps;
  w.taps = {};
  for (let i = 0; i < Math.min(taps.u || 0, 3); i++) tryTurn(w, now);
  if (taps.fire) {
    let rows = 0;
    while (tryMove(w, 0, 1, now)) rows++;
    w.points += rows * 2;
    lock(state, w, now);
    return;
  }
  const shift = Math.max(-W, Math.min(W, (taps.r || 0) - (taps.l || 0)));
  if (taps.l || taps.r) {
    for (let i = 0; i < Math.abs(shift); i++) if (!tryMove(w, Math.sign(shift), 0, now)) break;
    w.dasAt = now + DAS_MS;
  } else if ((k.l || k.r) && !(k.l && k.r) && now >= w.dasAt) { tryMove(w, k.l ? -1 : 1, 0, now); w.dasAt = now + ARR_MS; }
  if (k.d && now >= w.softAt) {
    if (tryMove(w, 0, 1, now)) w.points += 1;
    w.softAt = now + SOFT_MS;
  }
  if (now >= w.dropAt) {
    tryMove(w, 0, 1, now);
    w.dropAt = now + speed(state, now).every;
  }
  const resting = !fits(w.well, { t: w.piece.t, r: w.piece.r, x: w.piece.x, y: w.piece.y + 1 });
  if (!resting) w.lockAt = null;
  else if (w.lockAt === null) w.lockAt = now + LOCK_MS;
  else if (now >= w.lockAt) lock(state, w, now);
}

function endRound(state, now, winner) {
  state.phase = 'roundEnd';
  state.until = now + BREAK_MS;
  state.roundWinner = winner ? winner.seat : null;
  const p = winner ? state.players[winner.seat] : null;
  if (p) {
    p.rounds += 1;
    p.score = p.rounds;
    C.say(state, `${p.name} takes round ${state.round}.`);
  } else {
    C.say(state, `Round ${state.round}: a dead heat — nobody takes it.`);
  }
  if ((p && p.rounds >= TO_WIN) || state.round >= MAX_ROUNDS) {
    state.over = true;
    state.phase = 'over';
    const top = [...state.players].sort((a, b) => (b.rounds - a.rounds) || (b.totalLines - a.totalLines))[0];
    C.say(state, p && p.rounds >= TO_WIN ? `${p.name} wins the match.` : `Five rounds played — ${top.name} has the most.`);
  }
}

/** The best of those who were still in, by rows then points; null on a dead heat. */
function bestOf(list) {
  const sorted = list.slice().sort((a, b) => (b.lines - a.lines) || (b.points - a.points));
  const [a, b] = sorted;
  if (!a) return null;
  return b && a.lines === b.lines && a.points === b.points ? null : a;
}

function tick(state, now) {
  if (state.over) return null;
  if (state.phase === 'countdown') {
    if (now < state.until) return null;
    state.phase = 'play';
    state.roundStart = now;
    state.until = now + ROUND_MS;
    state.wells.forEach((w) => spawn(state, w, now));
    return 'state';
  }
  if (state.phase === 'roundEnd') {
    if (now < state.until) return null;
    state.round += 1;
    state.roundWinner = null;
    resetRound(state, now);
    return 'state';
  }
  const before = state.wells.filter((w) => w.alive);
  state.wells.forEach((w) => step(state, w, now));
  const alive = state.wells.filter((w) => w.alive);
  if (alive.length <= 1) { endRound(state, now, alive[0] || bestOf(before)); return 'state'; }
  if (now >= state.until) {
    C.say(state, 'Time! The most rows cleared takes it.');
    endRound(state, now, bestOf(alive));
    return 'state';
  }
  if (now - state.synced > 2000) { state.synced = now; return 'state'; }
  return 'frame';
}

/** Held keys. Presses between two ticks are counted, so quick taps that
 *  arrive together (or bunched up by the network) each still count. */
function input(state, seat, data) {
  const w = state.wells[seat];
  if (!w || !data) return null;
  const next = { u: !!data.u, d: !!data.d, l: !!data.l, r: !!data.r, fire: !!data.fire };
  ['u', 'l', 'r', 'fire'].forEach((k) => {
    if (next[k] && !w.in[k]) w.taps[k] = Math.min((w.taps[k] || 0) + 1, W);
  });
  w.in = next;
  return null;
}

const act = () => ({ error: 'Use the arrow keys and space.' });

const wellText = (well) => well.map((c) => (c < 0 ? '.' : String(c))).join('');

const frame = (state) => ({
  phase: state.phase, endsIn: C.left(state), level: state.phase === 'play' ? speed(state, Date.now()).level : 1,
  round: state.round, roundWinner: state.roundWinner,
  wells: state.wells.map((w) => ({
    seat: w.seat, well: wellText(w.well), piece: w.piece, next: w.piece ? state.seq[w.next] : null,
    pending: (w.pending || []).reduce((a, b) => a + b, 0), alive: w.alive, lines: w.lines, points: w.points
  }))
});

const view = (state) => Object.assign({
  game: 'blocks', w: W, h: H, toWin: TO_WIN, turn: -1, roundMs: ROUND_MS, shapes: ROT,
  players: C.publicPlayers(state, (p) => ({ rounds: p.rounds, totalLines: p.totalLines })),
  log: state.log.slice(-12), over: state.over
}, frame(state));

module.exports = {
  id: 'blocks', name: 'Falling Blocks', minPlayers: 2, maxPlayers: 4,
  tickMs: 50, create, act, input, tick, frame, view, status: C.status
};
