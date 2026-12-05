'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeIO, FakeSocket } = require('./fake-io');

// Results must not be written anywhere real.
const db = require('../db');
const recorded = [];
db.recordMatch = async (m) => { recorded.push(m); };

const media = require('../media');
const tables = require('../tables');

function setup() {
  const io = new FakeIO();
  tables.init(io);
  media.init(io);
  const mk = (id, name) => {
    const s = new FakeSocket(io, { user: { id, display_name: name }, userId: id, name });
    tables.attach(io, s);
    media.attach(io, s);
    return s;
  };
  return { io, mk };
}

async function openUno(mk) {
  const a = mk(101, 'Ann'), b = mk(102, 'Ben');
  const created = await a.fire('table:create', { game: 'uno', name: 'Test' });
  const id = created.id;
  await a.fire('table:join', { tableId: id });
  await b.fire('table:join', { tableId: id });
  await a.fire('table:start');
  assert.equal(a.last('table:state').phase, 'active');
  return { a, b, id };
}

test('joining a table hands over the shared video state', async () => {
  const { mk } = setup();
  const { a } = await openUno(mk);
  assert.ok(a.last('media:state'), 'media state sent on join');
  assert.match(a.last('media:state').room, /^table:/);
});

test('someone gone for a minute: the player left can end the game and wins', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const { mk } = setup();
  const { a, b } = await openUno(mk);
  b.disconnect();
  const seatB = a.last('table:state').seats.find((s) => s.name === 'Ben');
  assert.equal(seatB.connected, false);
  assert.ok(seatB.awayFor != null);

  const early = await a.fire('table:claim');
  assert.equal(early.ok, false, 'too soon');

  t.mock.timers.tick(61000);
  const res = await a.fire('table:claim');
  assert.equal(res.ok, true);
  const st = a.last('table:state');
  assert.equal(st.phase, 'over');
  assert.equal(st.result.standings[0].name, 'Ann');
  assert.equal(st.result.tied, false);
  assert.match(st.result.text, /Ann wins: Ben left/);
  const rec = recorded[recorded.length - 1];
  assert.equal(rec.winnerUserId, 101);
});

test('play again: everyone still here agrees, then a new game starts', async () => {
  const { mk } = setup();
  const { a, b } = await openUno(mk);
  const id = a.data.tableId;
  // Reach "over" through the public flow: Ben drops, a minute passes, Ann
  // claims, then Ben comes back to the finished table.
  const realNow = Date.now;
  let offset = 0;
  Date.now = () => realNow() + offset;
  try {
    b.disconnect();
    offset = 61000;
    assert.equal((await a.fire('table:claim')).ok, true);
  } finally {
    Date.now = realNow;
  }
  const b2 = mk(102, 'Ben');
  await b2.fire('table:join', { tableId: id });
  assert.equal(b2.last('table:state').phase, 'over');

  await a.fire('table:again');
  let st = b2.last('table:state');
  assert.equal(st.phase, 'over', 'waits for Ben');
  assert.deepEqual(st.again, [101]);

  await b2.fire('table:again');
  st = a.last('table:state');
  assert.equal(st.phase, 'active', 'new game started');
  assert.equal(st.seats.length, 2);
});

test('a broken engine move is refused, not a crash', async () => {
  const { mk } = setup();
  const { a } = await openUno(mk);
  const uno = tables.ENGINES.uno;
  const real = uno.act;
  uno.act = () => { throw new Error('boom'); };
  try {
    await a.fire('table:action', { action: { type: 'draw' } });
    assert.match(a.last('table:error'), /could not be made/);
  } finally {
    uno.act = real;
  }
});

test('turn-based tables round-trip through a snapshot', async () => {
  const { mk } = setup();
  const { id } = await openUno(mk);
  let source = null;
  tables.registerSnapshot({ register: (name, src) => { source = src; } });
  const dumped = JSON.parse(JSON.stringify(source.dump()));
  const mine = dumped.find((t) => t.id === id);
  assert.ok(mine, 'table is in the snapshot');
  assert.equal(mine.phase, 'active');
  assert.equal(mine.seats.length, 2);
  // restoring an id that is still live is skipped, not duplicated
  assert.equal(source.restore([mine]), 0);
  // a fresh id restores
  const copy = Object.assign({}, mine, { id: 'ZZZZZZ' });
  assert.equal(source.restore([copy]), 1);
  assert.ok(tables.summary('ZZZZZZ'));
});
