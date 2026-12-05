/* Watch-together for the YouTube box, plus quick reactions.
 *
 * Every game room and table has one shared player state, kept here. Anyone in
 * the room can load a link, queue one, play, pause, seek or skip, and the
 * change goes to everyone in that room, so all screens show the same video at
 * the same point. Volume and mute stay on each person's own screen and never
 * pass through here.
 *
 * Only ids, titles and a position travel through the server, never any audio
 * or video.
 *
 * Position is kept as "pos seconds at server time `at`". While playing, the
 * live position is pos + (now - at). Each message carries the position
 * worked out at send time, so clients never need to agree on a clock.
 *
 * The same room tracking carries emoji reactions, which need nothing more
 * than "send this to everyone in my room".
 */
'use strict';

const VIDEO = /^[A-Za-z0-9_-]{11}$/;
const LIST = /^[A-Za-z0-9_-]{2,64}$/;
const QUEUE_MAX = 25;
const REACTIONS = ['👍', '😂', '😮', '🔥', '👏', '😭', '🎉', '❤️'];

/**
 * room -> { videoId, listId, index, playing, pos, at, rev, by, action,
 *           title, announced, queue: [{ id, videoId, listId, by }] }
 * A room with nothing playing may still have a queue.
 */
const rooms = new Map();
let io = null;
let seq = 0;               // one counter for every room, so a revision never repeats
let qid = 0;
let announce = () => {};

function init(server) {
  io = server;
  // Forget a room's video once its last viewer has gone.
  io.of('/').adapter.on('delete-room', (room) => rooms.delete(room));
}

/** fn(room, text): put a line in that room's chat. */
function setAnnouncer(fn) { announce = typeof fn === 'function' ? fn : () => {}; }

const livePos = (s) => (s.playing ? s.pos + (Date.now() - s.at) / 1000 : s.pos);
const hasTrack = (s) => !!(s && (s.videoId || s.listId));

const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);

function view(room) {
  const s = rooms.get(room);
  const queue = s ? s.queue.map((q) => ({ id: q.id, videoId: q.videoId, listId: q.listId, by: q.by })) : [];
  if (!hasTrack(s)) {
    return { room, empty: true, queue, rev: s ? s.rev : undefined, by: s && s.by, action: s && s.action };
  }
  return {
    room,
    videoId: s.videoId,
    listId: s.listId,
    index: s.index,
    playing: s.playing,
    pos: Math.max(0, livePos(s)),
    rev: s.rev,
    by: s.by,
    action: s.action,
    title: s.title || null,
    queue
  };
}

const broadcast = (room) => io && io.to(room).emit('media:state', view(room));

function stateFor(room) {
  let s = rooms.get(room);
  if (!s) {
    s = { videoId: null, listId: null, index: 0, playing: false, pos: 0, at: Date.now(),
      rev: ++seq, by: null, action: null, title: null, announced: true, queue: [] };
    rooms.set(room, s);
  }
  return s;
}

/** Put a track on for everyone, from the start. */
function startTrack(room, s, track, by) {
  Object.assign(s, {
    videoId: track.videoId || null, listId: track.listId || null, index: 0,
    playing: true, pos: 0, at: Date.now(), rev: ++seq, by, action: 'load',
    title: null, announced: false
  });
  // The title comes from the first screen that loads it. If none reports one
  // soon, say something plainer.
  const rev = s.rev;
  setTimeout(() => {
    const now = rooms.get(room);
    if (now && now.rev === rev && !now.announced) {
      now.announced = true;
      announce(room, `🎵 ${by} started a video.`);
    }
  }, 5000).unref();
}

/** Called when a socket enters a game room or table: hand it what is playing. */
function joinRoom(socket, room) {
  socket.data.mediaRoom = room;
  socket.emit('media:state', view(room));
}

/** Called when a socket leaves its room: it is back to playing on its own. */
function leaveRoom(socket, room) {
  if (room && socket.data.mediaRoom !== room) return;
  socket.data.mediaRoom = null;
  if (socket.connected) socket.emit('media:state', { room: null });
}

function parseTrack(p) {
  const v = VIDEO.test(String((p && p.videoId) || '')) ? String(p.videoId) : null;
  const l = LIST.test(String((p && p.listId) || '')) ? String(p.listId) : null;
  return v || l ? { videoId: v, listId: v ? null : l } : null;
}

function attach(server, socket) {
  const ok = (ack, extra) => typeof ack === 'function' && ack(Object.assign({ ok: true }, extra));
  const fail = (ack, error) => typeof ack === 'function' && ack({ ok: false, error });

  // A loose flood guard: plenty for real use, too little for a spam script.
  function tooFast() {
    const now = Date.now();
    const hits = (socket.data.mediaHits || []).filter((t) => now - t < 5000);
    hits.push(now);
    socket.data.mediaHits = hits;
    return hits.length > 15;
  }

  socket.on('media:sync', (_p, ack) => {
    const room = socket.data.mediaRoom;
    if (typeof ack === 'function') ack(room ? view(room) : { room: null });
  });

  // Play this now, for everyone.
  socket.on('media:load', (p, ack) => {
    const room = socket.data.mediaRoom;
    if (!room) return fail(ack, 'Join a game or table to play for everyone.');
    if (tooFast()) return fail(ack, 'Slow down a moment.');
    const track = parseTrack(p);
    if (!track) return fail(ack, 'That does not look like a YouTube link.');
    startTrack(room, stateFor(room), track, socket.data.name);
    broadcast(room);
    ok(ack);
  });

  // Play this after what is on now (or now, if nothing is).
  socket.on('media:queue', (p, ack) => {
    const room = socket.data.mediaRoom;
    if (!room) return fail(ack, 'Join a game or table to queue for everyone.');
    if (tooFast()) return fail(ack, 'Slow down a moment.');
    const track = parseTrack(p);
    if (!track) return fail(ack, 'That does not look like a YouTube link.');
    const s = stateFor(room);
    if (!hasTrack(s)) {
      startTrack(room, s, track, socket.data.name);
    } else {
      if (s.queue.length >= QUEUE_MAX) return fail(ack, `The queue is full (${QUEUE_MAX}).`);
      s.queue.push(Object.assign({ id: ++qid, by: socket.data.name }, track));
      s.rev = ++seq;
      s.action = 'queue';
      s.by = socket.data.name;
    }
    broadcast(room);
    ok(ack);
  });

  socket.on('media:unqueue', ({ id } = {}, ack) => {
    const room = socket.data.mediaRoom;
    const s = room && rooms.get(room);
    if (!s) return fail(ack, 'Nothing is queued.');
    const before = s.queue.length;
    s.queue = s.queue.filter((q) => q.id !== Number(id));
    if (s.queue.length === before) return ok(ack);
    s.rev = ++seq;
    s.action = 'unqueue';
    s.by = socket.data.name;
    broadcast(room);
    ok(ack);
  });

  /* Move on to the next queued video. With `rev`, this is a screen saying
   * "my video ended": every screen says it, so only the first report for the
   * current revision counts, and with nothing queued it changes nothing. A
   * press of Skip has no `rev`, and with nothing queued it stops. */
  socket.on('media:next', ({ rev } = {}, ack) => {
    const room = socket.data.mediaRoom;
    const s = room && rooms.get(room);
    if (!s || !hasTrack(s)) return ok(ack);
    const auto = rev != null;
    if (auto && Number(rev) !== s.rev) return ok(ack);
    if (!auto && tooFast()) return fail(ack, 'Slow down a moment.');
    const next = s.queue.shift();
    if (next) {
      startTrack(room, s, next, next.by);
      if (!auto) s.by = socket.data.name;
    } else if (auto) {
      return ok(ack);
    } else {
      Object.assign(s, { videoId: null, listId: null, playing: false, rev: ++seq,
        by: socket.data.name, action: 'stop' });
    }
    broadcast(room);
    ok(ack);
  });

  // The first screen to learn the title passes it on; it goes in the chat.
  socket.on('media:title', ({ rev, title } = {}) => {
    const room = socket.data.mediaRoom;
    const s = room && rooms.get(room);
    const t = clean(title, 120);
    if (!s || !t || Number(rev) !== s.rev || s.title) return;
    s.title = t;
    if (!s.announced) {
      s.announced = true;
      announce(room, `🎵 ${s.by} is playing “${t}”.`);
    }
    // Not a new revision: nothing about playback changed.
    if (io) io.to(room).emit('media:title', { rev: s.rev, title: t });
  });

  socket.on('media:control', ({ action, pos, index } = {}, ack) => {
    const room = socket.data.mediaRoom;
    const s = room && rooms.get(room);
    if (!hasTrack(s)) return fail(ack, 'Nothing is playing.');
    if (tooFast()) return fail(ack, 'Slow down a moment.');

    const p = Math.max(0, Math.min(Number(pos) || 0, 86400));
    if (action === 'play') {
      s.playing = true; s.pos = p;
    } else if (action === 'pause') {
      s.playing = false; s.pos = p;
    } else if (action === 'seek') {
      s.pos = p;
    } else if (action === 'index') {
      // Each screen moves on through a playlist by itself, so several report
      // the same step; only the first one counts.
      const i = Math.floor(Number(index));
      if (!s.listId || !Number.isFinite(i) || i < 0 || i > 5000) return fail(ack, 'Bad index.');
      if (i === s.index) return ok(ack);
      s.index = i; s.pos = 0; s.playing = true;
    } else {
      return fail(ack, 'Unknown action.');
    }
    s.at = Date.now();
    s.rev = ++seq;
    s.by = socket.data.name;
    s.action = action;
    broadcast(room);
    ok(ack);
  });

  // Stop for everyone, and clear the queue.
  socket.on('media:stop', (_p, ack) => {
    const room = socket.data.mediaRoom;
    if (!room || !rooms.has(room)) return ok(ack);
    rooms.delete(room);
    io.to(room).emit('media:state', { room, empty: true, queue: [], rev: ++seq, by: socket.data.name, action: 'stop' });
    ok(ack);
  });

  // ---- reactions -----------------------------------------------------------
  socket.on('room:react', ({ emoji } = {}) => {
    const room = socket.data.mediaRoom;
    if (!room || !REACTIONS.includes(emoji)) return;
    const now = Date.now();
    if (now - (socket.data.lastReact || 0) < 600) return;
    socket.data.lastReact = now;
    io.to(room).emit('room:react', { emoji, name: socket.data.name, userId: socket.data.userId });
  });
}

module.exports = { init, attach, joinRoom, leaveRoom, setAnnouncer, REACTIONS };
