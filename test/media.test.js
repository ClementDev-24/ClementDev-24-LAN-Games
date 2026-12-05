'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeIO, FakeSocket } = require('./fake-io');
const media = require('../media');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function setup() {
  const io = new FakeIO();
  const said = [];
  media.init(io);
  media.setAnnouncer((room, text) => said.push([room, text]));
  const mk = (name, userId) => {
    const s = new FakeSocket(io, { name, userId });
    media.attach(io, s);
    return s;
  };
  const enter = (s, room) => { s.join(room); media.joinRoom(s, room); };
  return { io, said, mk, enter };
}

test('a link loaded by one person reaches everyone in the room, sender included', async () => {
  const { mk, enter } = setup();
  const a = mk('Ann', 1), b = mk('Ben', 2), stranger = mk('Sam', 3);
  enter(a, 'table:A'); enter(b, 'table:A'); enter(stranger, 'table:B');
  const r = await a.fire('media:load', { videoId: 'dQw4w9WgXcQ' });
  assert.equal(r.ok, true);
  assert.equal(a.last('media:state').videoId, 'dQw4w9WgXcQ');
  assert.equal(b.last('media:state').videoId, 'dQw4w9WgXcQ');
  assert.equal(a.last('media:state').rev, b.last('media:state').rev);
  assert.equal(stranger.last('media:state').empty, true);
});

test('a late joiner starts where the room has got to', async () => {
  const { mk, enter } = setup();
  const a = mk('Ann', 1);
  enter(a, 'g1');
  await a.fire('media:load', { videoId: 'dQw4w9WgXcQ' });
  await sleep(300);
  const c = mk('Cat', 3);
  enter(c, 'g1');
  const st = c.last('media:state');
  assert.ok(st.pos >= 0.25 && st.pos < 1, 'pos ' + st.pos);
  assert.equal(st.playing, true);
});

test('pause, seek and play from anyone reach all screens', async () => {
  const { mk, enter } = setup();
  const a = mk('Ann', 1), b = mk('Ben', 2);
  enter(a, 'g2'); enter(b, 'g2');
  await a.fire('media:load', { videoId: 'dQw4w9WgXcQ' });
  await b.fire('media:control', { action: 'pause', pos: 42 });
  assert.equal(a.last('media:state').playing, false);
  assert.equal(a.last('media:state').pos, 42);
  assert.equal(a.last('media:state').by, 'Ben');
  await a.fire('media:control', { action: 'seek', pos: 90 });
  assert.equal(b.last('media:state').pos, 90);
  await a.fire('media:control', { action: 'play', pos: 90 });
  assert.equal(b.last('media:state').playing, true);
});

test('junk ids and strangers are refused', async () => {
  const { mk, enter } = setup();
  const a = mk('Ann', 1), out = mk('Out', 9);
  enter(a, 'g3');
  assert.equal((await a.fire('media:load', { videoId: '<script>' })).ok, false);
  assert.equal((await out.fire('media:load', { videoId: 'dQw4w9WgXcQ' })).ok, false);
});

test('queue: first link plays, the rest wait, and an ended video moves everyone on once', async () => {
  const { mk, enter } = setup();
  const a = mk('Ann', 1), b = mk('Ben', 2);
  enter(a, 'g4'); enter(b, 'g4');
  await a.fire('media:queue', { videoId: 'aaaaaaaaaaa' });
  assert.equal(b.last('media:state').videoId, 'aaaaaaaaaaa', 'empty room: queue plays at once');
  await b.fire('media:queue', { videoId: 'bbbbbbbbbbb' });
  await b.fire('media:queue', { videoId: 'ccccccccccc' });
  let st = a.last('media:state');
  assert.equal(st.queue.length, 2);
  assert.equal(st.queue[0].by, 'Ben');

  // both screens report "ended" for the same revision; only one step happens
  const rev = st.rev;
  await a.fire('media:next', { rev });
  await b.fire('media:next', { rev });
  st = a.last('media:state');
  assert.equal(st.videoId, 'bbbbbbbbbbb');
  assert.equal(st.queue.length, 1);

  // take one out
  await a.fire('media:unqueue', { id: st.queue[0].id });
  assert.equal(b.last('media:state').queue.length, 0);

  // ended with nothing queued: nothing changes
  const before = a.last('media:state').rev;
  await a.fire('media:next', { rev: before });
  assert.equal(a.last('media:state').rev, before);

  // a manual skip with nothing queued stops
  await b.fire('media:next', {});
  assert.equal(a.last('media:state').empty, true);
});

test('the title is announced in chat once, by the first screen that reports it', async () => {
  const { mk, enter, said } = setup();
  const a = mk('Ann', 1), b = mk('Ben', 2);
  enter(a, 'g5'); enter(b, 'g5');
  await a.fire('media:load', { videoId: 'dQw4w9WgXcQ' });
  const rev = a.last('media:state').rev;
  await a.fire('media:title', { rev, title: 'Song One' });
  await b.fire('media:title', { rev, title: 'Song One' });
  await a.fire('media:title', { rev: rev - 1, title: 'Old' });
  const lines = said.filter(([room]) => room === 'g5');
  assert.equal(lines.length, 1);
  assert.match(lines[0][1], /Ann is playing “Song One”/);
});

test('playlist steps reported by several screens count once', async () => {
  const { mk, enter } = setup();
  const a = mk('Ann', 1), b = mk('Ben', 2);
  enter(a, 'g6'); enter(b, 'g6');
  await a.fire('media:load', { listId: 'PLabc123' });
  const r0 = a.last('media:state').rev;
  await a.fire('media:control', { action: 'index', index: 1 });
  await b.fire('media:control', { action: 'index', index: 1 });
  const st = b.last('media:state');
  assert.equal(st.index, 1);
  assert.ok(st.rev > r0);
  assert.equal(a.all('media:state').filter((s) => s.index === 1).length, 1);
});

test('stop clears for all; the room is forgotten when it empties; leaving says so', async () => {
  const { mk, enter } = setup();
  const a = mk('Ann', 1), b = mk('Ben', 2);
  enter(a, 'g7'); enter(b, 'g7');
  await a.fire('media:load', { videoId: 'dQw4w9WgXcQ' });
  await b.fire('media:stop');
  assert.equal(a.last('media:state').empty, true);
  await a.fire('media:load', { videoId: 'dQw4w9WgXcQ' });

  b.leave('g7'); media.leaveRoom(b, 'g7');
  assert.equal(b.last('media:state').room, null);
  a.leave('g7'); media.leaveRoom(a, 'g7');

  const c = mk('Cat', 3);
  enter(c, 'g7');
  assert.equal(c.last('media:state').empty, true);
});

test('reactions: only the fixed set, only to your room, not too fast', async () => {
  const { mk, enter } = setup();
  const a = mk('Ann', 1), b = mk('Ben', 2), other = mk('Oz', 3);
  enter(a, 'g8'); enter(b, 'g8'); enter(other, 'g9');
  await a.fire('room:react', { emoji: '🔥' });
  await a.fire('room:react', { emoji: '🔥' });            // too soon, dropped
  await a.fire('room:react', { emoji: '<img src=x>' });   // not in the set
  assert.equal(b.all('room:react').length, 1);
  assert.equal(b.last('room:react').name, 'Ann');
  assert.equal(other.all('room:react').length, 0);
});

test('flood guard', async () => {
  const { mk, enter } = setup();
  const a = mk('Ann', 1);
  enter(a, 'g10');
  let refused = 0;
  for (let i = 0; i < 20; i++) if (!(await a.fire('media:load', { videoId: 'dQw4w9WgXcQ' })).ok) refused++;
  assert.ok(refused >= 5);
});
