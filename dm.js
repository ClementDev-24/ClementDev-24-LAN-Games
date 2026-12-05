/* Direct messages between two users, stored in Postgres and delivered live. */
'use strict';

const db = require('./db');
const presence = require('./presence');

const clean = (s, max) => {
  const str = String(s == null ? '' : s);
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c >= 32 && c !== 127) out += str[i];
  }
  return out.trim().slice(0, max);
};

function attach(io, socket) {
  const me = socket.data.user;

  socket.on('dm:people', async (_payload, ack) => {
    try {
      const [users, unread] = await Promise.all([db.allUsers(500), db.unreadCounts(me.id)]);
      const unreadBy = {};
      unread.forEach((r) => { unreadBy[r.sender_id] = r.n; });
      const people = users
        .filter((u) => u.id !== me.id)
        .map((u) => ({
          id: u.id, name: u.name, rating: u.rating, unread: unreadBy[u.id] || 0,
          lastSeen: u.last_seen_at
        }));
      if (typeof ack === 'function') ack({ ok: true, people });
    } catch (err) {
      console.error('[dm] people:', err.message);
      if (typeof ack === 'function') ack({ ok: false, error: 'Could not load people.' });
    }
  });

  socket.on('dm:open', async ({ withUser } = {}, ack) => {
    try {
      const other = Number(withUser);
      if (!other || other === me.id) return ack && ack({ ok: false, error: 'Pick someone else.' });
      const messages = await db.conversation(me.id, other, 100);
      await db.markRead(me.id, other);
      if (typeof ack === 'function') ack({ ok: true, withUser: other, messages });
      socket.emit('dm:read', { withUser: other });
    } catch (err) {
      console.error('[dm] open:', err.message);
      if (typeof ack === 'function') ack({ ok: false, error: 'Could not open the conversation.' });
    }
  });

  socket.on('dm:send', async ({ to, text } = {}, ack) => {
    try {
      const other = Number(to);
      const body = clean(text, 1000);
      if (!other || other === me.id || !body) {
        return ack && ack({ ok: false, error: 'Nothing to send.' });
      }
      const recipient = await db.findUserById(other);
      if (!recipient) return ack && ack({ ok: false, error: 'That person no longer exists.' });

      const now = Date.now();
      if (now - (socket.data.lastDm || 0) < 250) {
        return ack && ack({ ok: false, error: 'Slow down a moment.' });
      }
      socket.data.lastDm = now;

      const row = await db.insertDm(me.id, other, body);
      const payload = {
        id: row.id,
        from: me.id,
        fromName: me.display_name,
        to: other,
        body: row.body,
        at: row.created_at
      };
      // echo to every tab the sender has open, and deliver to the recipient
      presence.emitTo(me.id, 'dm:message', payload);
      presence.emitTo(other, 'dm:message', payload);
      if (typeof ack === 'function') ack({ ok: true, message: payload });
    } catch (err) {
      console.error('[dm] send:', err.message);
      if (typeof ack === 'function') ack({ ok: false, error: 'Message could not be sent.' });
    }
  });

  socket.on('dm:markRead', async ({ withUser } = {}) => {
    try {
      await db.markRead(me.id, Number(withUser));
    } catch (err) { /* not worth surfacing */ }
  });
}

module.exports = { attach };
