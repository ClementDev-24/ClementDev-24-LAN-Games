/* Quick reactions: a row of emoji above the chat. A tap floats the emoji up
 * the screen of everyone in the same game or table, with the sender's name.
 * The server only relays a fixed set (media.js), to the room you are in.
 */
(function () {
  'use strict';

  var EMOJI = ['👍', '😂', '😮', '🔥', '👏', '😭', '🎉', '❤️'];
  var socket = window.GameSocket;
  if (!socket) return;

  var layer = null;
  function ensureLayer() {
    if (layer) return layer;
    layer = document.createElement('div');
    layer.className = 'react-layer';
    layer.setAttribute('aria-live', 'polite');
    document.body.appendChild(layer);
    return layer;
  }

  function float(msg) {
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var el = document.createElement('div');
    el.className = 'react-float' + (reduce ? ' still' : '');
    el.style.left = (12 + Math.random() * 76) + '%';
    var face = document.createElement('span');
    face.className = 'react-emoji';
    face.textContent = msg.emoji;
    var who = document.createElement('span');
    who.className = 'react-name';
    who.textContent = msg.name || '';
    el.appendChild(face);
    el.appendChild(who);
    ensureLayer().appendChild(el);
    setTimeout(function () { el.remove(); }, reduce ? 1800 : 2600);
  }

  socket.on('room:react', float);

  function mount() {
    var form = document.getElementById('chatForm');
    if (!form || document.getElementById('reactBar')) return;
    var bar = document.createElement('div');
    bar.id = 'reactBar';
    bar.className = 'react-bar';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Send a reaction');
    var last = 0;
    EMOJI.forEach(function (e) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'react-btn';
      b.textContent = e;
      b.title = 'React ' + e;
      b.addEventListener('click', function () {
        var now = Date.now();
        if (now - last < 600) return;     // matches the server's limit
        last = now;
        socket.emit('room:react', { emoji: e });
      });
      bar.appendChild(b);
    });
    form.parentNode.insertBefore(bar, form);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
