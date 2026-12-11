/* Screens for the clock-driven games added with the second tabletop set:
   typing race, odd one out and falling blocks. They register with arcade.js
   through Arcade.add, the same way arcade-action.js does. */
(function () {
  'use strict';
  var K = window.Arcade.kit;
  var el = K.el, on = K.on, text = K.text, show = K.show, canvas = K.canvas,
    bigText = K.bigText, pad = K.pad, DPAD = K.DPAD, timerBar = K.timerBar, runBar = K.runBar;

  var nameOf = function (v, seat) { return (v.seats[seat] || {}).name || ''; };
  var colourOf = function (v, seat) { var p = v.state.players[seat]; return p ? p.colour : '#888'; };
  function head(c) {
    var h = el('div', 'party-head');
    c.left = el('div', 'party-meta');
    c.right = el('div', 'party-meta');
    h.appendChild(c.left); h.appendChild(c.right);
    c.root.appendChild(h);
  }
  /** A one-line form that clears itself after sending. */
  function lineForm(placeholder, label, max, send) {
    var form = el('form', 'party-form');
    var input = el('input');
    input.maxLength = max; input.placeholder = placeholder; input.autocomplete = 'off';
    input.setAttribute('autocapitalize', 'off'); input.spellcheck = false;
    var b = el('button', 'btn btn-primary', label);
    b.type = 'submit';
    form.appendChild(input); form.appendChild(b);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!input.value.trim()) return;
      send(input.value);
      input.value = '';
    });
    form.input = input;
    return form;
  }

  // =================================================================
  // Typing Race
  // =================================================================
  window.Arcade.add('typing', {
    build: function (c) {
      head(c);
      c.root.appendChild(timerBar(c));
      c.text = el('div', 'ty-text');
      c.root.appendChild(c.text);
      c.input = el('input', 'ty-input');
      c.input.autocomplete = 'off'; c.input.spellcheck = false;
      c.input.setAttribute('autocapitalize', 'off'); c.input.setAttribute('autocorrect', 'off');
      c.input.placeholder = 'Type the sentence here';
      c.root.appendChild(c.input);
      on(c.input, 'paste', function (e) { e.preventDefault(); });
      on(c.input, 'drop', function (e) { e.preventDefault(); });
      on(c.input, 'input', function () {
        c.ctx.input({ text: c.input.value });
        paint(c);
      });
      c.lanes = el('div', 'ty-lanes');
      c.root.appendChild(c.lanes);
      c.roundKey = null;
    },
    update: function (c) {
      var v = c.ctx.view, st = v.state, me = c.ctx.mySeat;
      text(c.left, 'Sentence ' + st.number + ' of ' + st.total);
      text(c.right, st.phase === 'countdown' ? 'Get ready…' : st.phase === 'race' ? 'Go!' : st.phase === 'reveal' ? 'Next one coming' : 'Done');
      var key = st.number + ':' + st.phase;
      if (c.roundKey !== key) {
        c.roundKey = key;
        if (st.phase !== 'race') c.input.value = '';      // a blank box for every new sentence
      }
      var mine = me !== null && st.players[me];
      var racing = v.phase === 'active' && st.phase === 'race' && mine && !mine.place;
      c.input.disabled = !racing;
      show(c.input, me !== null);
      if (racing && document.activeElement !== c.input) c.input.focus();
      paint(c);
      lanes(c);
    },
    frame: function (c) { lanes(c); },
    draw: function (c) {
      var v = c.ctx.view;
      runBar(c, v.state.raceMs, v.phase === 'active' && v.state.phase === 'race');
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.over) return 'Race over.';
      if (mine === null) return 'You are watching.';
      if (st.phase === 'countdown') return 'The sentence appears when the count ends.';
      var me = st.players[mine];
      if (st.phase === 'race') return me && me.place ? 'Finished — waiting for the others.' : 'Type it exactly. A typo stops you until you fix it.';
      return 'Next sentence coming up.';
    },
    note: function (p) { return p.score + ' pts' + (p.bestWpm ? ' · best ' + p.bestWpm + ' wpm' : ''); }
  });

  /** The sentence, coloured by what has been typed so far on this screen. */
  function paint(c) {
    var st = c.ctx.view.state, s = st.sentence;
    c.text.textContent = '';
    if (!s) { c.text.appendChild(el('span', 'ty-wait', 'Get ready…')); return; }
    var typed = c.input.value, n = 0;
    while (n < typed.length && n < s.length && typed[n] === s[n]) n++;
    var wrong = Math.min(s.length, typed.length) - n;
    c.text.appendChild(el('span', 'ty-done', s.slice(0, n)));
    if (wrong > 0) c.text.appendChild(el('span', 'ty-bad', s.slice(n, n + wrong)));
    var rest = s.slice(n + Math.max(0, wrong));
    if (rest) {
      c.text.appendChild(el('span', 'ty-next', rest[0]));
      c.text.appendChild(el('span', 'ty-rest', rest.slice(1)));
    }
  }
  function lanes(c) {
    var v = c.ctx.view, st = v.state;
    var progress = st.progress || [];
    c.lanes.textContent = '';
    progress.forEach(function (p) {
      var lane = el('div', 'ty-lane' + (p.typo ? ' has-typo' : ''));
      var who = el('span', 'ty-who', nameOf(v, p.seat));
      who.style.color = colourOf(v, p.seat);
      lane.appendChild(who);
      var track = el('span', 'ty-track');
      var fill = el('i');
      fill.style.width = (st.length ? Math.min(100, p.typed / st.length * 100) : 0).toFixed(1) + '%';
      fill.style.background = colourOf(v, p.seat);
      track.appendChild(fill);
      lane.appendChild(track);
      lane.appendChild(el('span', 'ty-place', p.place ? '#' + p.place + ' · ' + p.wpm + ' wpm' : ''));
      c.lanes.appendChild(lane);
    });
  }

  // =================================================================
  // Odd One Out
  // =================================================================
  window.Arcade.add('oddone', {
    build: function (c) {
      head(c);
      c.root.appendChild(timerBar(c));
      c.secret = el('div', 'oo-secret');
      c.root.appendChild(c.secret);
      c.clues = el('ol', 'oo-clues');
      c.root.appendChild(c.clues);
      c.clueForm = lineForm('Your clue — a word or two', 'Give clue', 24, function (t) { c.ctx.act({ type: 'clue', text: t }); });
      c.root.appendChild(c.clueForm);
      c.votes = el('div', 'oo-votes');
      c.root.appendChild(c.votes);
      c.guessForm = lineForm('What is the word?', 'Guess', 30, function (t) { c.ctx.act({ type: 'guess', text: t }); });
      c.root.appendChild(c.guessForm);
      c.reveal = el('div', 'oo-reveal');
      c.root.appendChild(c.reveal);
    },
    update: function (c) {
      var v = c.ctx.view, st = v.state, me = c.ctx.mySeat, live = v.phase === 'active';
      text(c.left, 'Round ' + st.round + ' of ' + st.rounds + ' · ' + st.category);
      text(c.right, { clue: 'Clues', vote: 'Voting', guess: 'Last chance', reveal: 'Reveal', over: 'Game over' }[st.phase] || '');

      c.secret.textContent = '';
      c.secret.className = 'oo-secret';
      if (st.youAreOdd) {
        c.secret.classList.add('is-odd');
        c.secret.appendChild(el('strong', null, 'You are the odd one out'));
        c.secret.appendChild(el('span', null, 'Everyone else knows a ' + st.category.toLowerCase() + '. Blend in.'));
      } else if (st.word) {
        c.secret.appendChild(el('span', null, (st.phase === 'reveal' || v.phase === 'over' ? 'The word was' : 'The secret word')));
        c.secret.appendChild(el('strong', null, st.word));
      } else {
        c.secret.appendChild(el('span', null, 'Category'));
        c.secret.appendChild(el('strong', null, st.category));
      }

      c.clues.textContent = '';
      st.clues.forEach(function (cl) {
        var li = el('li');
        var who = el('span', 'oo-who', nameOf(v, cl.seat));
        who.style.color = colourOf(v, cl.seat);
        li.appendChild(who);
        li.appendChild(el('span', 'oo-clue' + (cl.text ? '' : ' is-none'), cl.text || 'no clue'));
        if (st.oddSeat === cl.seat) li.classList.add('is-odd');
        c.clues.appendChild(li);
      });
      if (st.phase === 'clue' && st.turn >= 0) {
        var wait = el('li', 'is-waiting');
        wait.appendChild(el('span', 'oo-who', nameOf(v, st.turn)));
        wait.appendChild(el('span', 'oo-clue is-none', st.turn === me ? 'your turn…' : 'thinking…'));
        c.clues.appendChild(wait);
      }
      show(c.clueForm, live && st.phase === 'clue' && st.turn === me);
      if (live && st.phase === 'clue' && st.turn === me && document.activeElement !== c.clueForm.input) c.clueForm.input.focus();

      c.votes.textContent = '';
      var voting = live && st.phase === 'vote' && me !== null;
      show(c.votes, st.phase === 'vote');
      if (st.phase === 'vote') {
        c.votes.appendChild(el('span', 'bd-hint', voting ? 'Who is the odd one out?' : 'Voting…'));
        st.players.forEach(function (p) {
          var b = el('button', 'btn oo-vote' + (st.yourVote === p.seat ? ' is-picked' : ''), p.name + (st.voted.indexOf(p.seat) >= 0 ? ' ✓' : ''));
          b.type = 'button';
          b.style.borderColor = p.colour;
          b.disabled = !voting || p.seat === me;
          b.addEventListener('click', function () { c.ctx.act({ type: 'vote', seat: p.seat }); });
          c.votes.appendChild(b);
        });
      }
      show(c.guessForm, live && st.phase === 'guess' && me !== null && me === st.oddSeat);

      c.reveal.textContent = '';
      if (st.tally && (st.phase === 'reveal' || st.phase === 'guess' || v.phase === 'over')) {
        var list = el('ul', 'oo-tally');
        st.tally.forEach(function (n, s) {
          if (!n) return;
          list.appendChild(el('li', null, nameOf(v, s) + ': ' + n + ' vote' + (n === 1 ? '' : 's')));
        });
        c.reveal.appendChild(el('p', 'party-answer', st.caught
          ? nameOf(v, st.oddSeat) + ' was caught' + (st.guess !== null && st.guessRight !== null
            ? (st.guessRight ? ' — but guessed the word!' : ' and did not guess the word.') : '.')
          : (st.oddSeat !== null ? nameOf(v, st.oddSeat) + ' got away with it.' : '')));
        c.reveal.appendChild(list);
      }
    },
    draw: function (c) {
      var v = c.ctx.view;
      runBar(c, v.state.phaseMs, v.phase === 'active' && v.state.phase !== 'over');
    },
    banner: function (v, mine) {
      var st = v.state;
      if (st.over) return 'Game over.';
      if (st.phase === 'clue') {
        if (st.turn === mine) return st.youAreOdd ? 'Your clue — bluff: you do not know the word.' : 'Your clue — show you know it, without giving it away.';
        return 'Clues: ' + nameOf(v, st.turn) + ' is thinking…';
      }
      if (st.phase === 'vote') return mine === null ? 'They are voting.' : 'Vote for the odd one out.';
      if (st.phase === 'guess') return mine === st.oddSeat ? 'Caught! Guess the word to steal 2 points.' : nameOf(v, st.oddSeat) + ' is guessing the word…';
      return 'Next round coming up.';
    },
    note: function (p) { return p.score + ' pts'; }
  });

  // =================================================================
  // Falling Blocks
  // =================================================================
  var BLOCK = ['#3cc7d6', '#e8c020', '#9a55d4', '#3aa655', '#e0453a', '#2f6fd6', '#f07a1f', '#6c6f7d'];
  var S = 20, WELL_W = 200, WELL_H = 400, SIDE = 84, TOP = 30, GAP = 18;

  function cellAt(g, x, y, size, colour, ghost) {
    if (ghost) {
      g.strokeStyle = colour; g.lineWidth = 2;
      g.strokeRect(x + 2, y + 2, size - 4, size - 4);
      return;
    }
    g.fillStyle = colour; g.fillRect(x, y, size, size);
    g.fillStyle = 'rgba(255,255,255,.28)'; g.fillRect(x, y, size, 3); g.fillRect(x, y, 3, size);
    g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(x, y + size - 3, size, 3); g.fillRect(x + size - 3, y, 3, size);
  }

  window.Arcade.add('blocks', {
    build: function (c) {
      var n = c.ctx.view.state.wells.length;
      c.hud = el('div', 'arcade-hud');
      c.root.appendChild(c.hud);
      c.cv = canvas(n * (WELL_W + SIDE + GAP) + GAP, TOP + WELL_H + 24);
      c.root.appendChild(c.cv.node);
      c.root.appendChild(pad(DPAD.concat([{ k: 'fire', label: 'Drop', text: 'Drop' }])));
    },
    update: function () {},
    key: function (c) {
      var k = c.keys;
      c.ctx.input({ u: !!k.u, d: !!k.d, l: !!k.l, r: !!k.r, fire: !!k.fire });
    },
    draw: function (c) {
      var v = c.ctx.view, st = v.state, g = c.cv.g, me = c.ctx.mySeat;
      var shapes = st.shapes;
      var mine = (st.wells || []).filter(function (w) { return w.seat === me; })[0];
      text(c.hud, 'Round ' + st.round + ' · first to ' + st.toWin +
        (st.phase === 'play' ? ' · level ' + st.level + ' · ' + K.clock(c.deadline - performance.now()) + ' left' : '') +
        (mine ? ' · you: ' + mine.lines + ' rows, ' + mine.points + ' pts' : ''));

      g.fillStyle = '#121624'; g.fillRect(0, 0, c.cv.w, c.cv.h);
      // your own well first
      var order = (st.wells || []).slice().sort(function (a, b) { return (a.seat === me ? -1 : 0) - (b.seat === me ? -1 : 0); });
      order.forEach(function (w, i) {
        var ox = GAP + i * (WELL_W + SIDE + GAP), oy = TOP;
        var col = colourOf(v, w.seat);
        g.save();
        g.font = '800 15px system-ui, sans-serif'; g.textBaseline = 'middle';
        g.fillStyle = col; g.fillText(nameOf(v, w.seat) + (w.seat === me ? ' (you)' : ''), ox, TOP / 2);
        g.restore();
        g.fillStyle = '#0a0d16'; g.fillRect(ox, oy, WELL_W, WELL_H);
        g.strokeStyle = w.seat === me ? '#ffffff' : 'rgba(255,255,255,.35)'; g.lineWidth = w.seat === me ? 3 : 2;
        g.strokeRect(ox - 1, oy - 1, WELL_W + 2, WELL_H + 2);
        g.strokeStyle = 'rgba(255,255,255,.04)'; g.lineWidth = 1;
        for (var gx = 1; gx < 10; gx++) { g.beginPath(); g.moveTo(ox + gx * S, oy); g.lineTo(ox + gx * S, oy + WELL_H); g.stroke(); }
        for (var y = 0; y < 20; y++) for (var x = 0; x < 10; x++) {
          var ch = w.well[y * 10 + x];
          if (ch !== '.') cellAt(g, ox + x * S, oy + y * S, S, BLOCK[+ch]);
        }
        if (w.piece && shapes) {
          var cells = shapes[w.piece.t][w.piece.r];
          // where it would land, for your own well
          if (w.seat === me) {
            var drop = 0;
            var fits = function (dy) {
              return cells.every(function (q) {
                var cx = w.piece.x + q[0], cy = w.piece.y + q[1] + dy;
                return cx >= 0 && cx < 10 && cy < 20 && (cy < 0 || w.well[cy * 10 + cx] === '.');
              });
            };
            while (fits(drop + 1)) drop++;
            cells.forEach(function (q) {
              var gy = w.piece.y + q[1] + drop;
              if (gy >= 0) cellAt(g, ox + (w.piece.x + q[0]) * S, oy + gy * S, S, BLOCK[w.piece.t], true);
            });
          }
          cells.forEach(function (q) {
            var py = w.piece.y + q[1];
            if (py >= 0) cellAt(g, ox + (w.piece.x + q[0]) * S, oy + py * S, S, BLOCK[w.piece.t]);
          });
        }
        // rubbish on its way: a red bar up the left edge
        if (w.pending) {
          var ph = Math.min(20, w.pending) * S;
          g.fillStyle = '#e0453a'; g.fillRect(ox - 7, oy + WELL_H - ph, 5, ph);
        }
        // the side panel: next piece and figures
        var sx = ox + WELL_W + 10;
        g.save();
        g.fillStyle = 'rgba(255,255,255,.65)'; g.font = '700 12px system-ui, sans-serif';
        g.fillText('NEXT', sx, oy + 12);
        if (w.next !== null && w.next !== undefined && shapes) {
          shapes[w.next][0].forEach(function (q) { cellAt(g, sx + q[0] * 15, oy + 22 + q[1] * 15, 15, BLOCK[w.next]); });
        }
        g.fillStyle = '#fff'; g.font = '800 14px system-ui, sans-serif';
        g.fillText(w.lines + ' rows', sx, oy + 110);
        g.fillText(w.points + ' pts', sx, oy + 130);
        var p = st.players[w.seat];
        if (p) g.fillText('★'.repeat(p.rounds || 0), sx, oy + 152);
        g.restore();
        if (!w.alive && st.phase !== 'countdown') {
          g.fillStyle = 'rgba(10,12,18,.65)'; g.fillRect(ox, oy, WELL_W, WELL_H);
          g.save(); g.fillStyle = '#fff'; g.font = '800 28px system-ui, sans-serif'; g.textAlign = 'center';
          g.fillText('OUT', ox + WELL_W / 2, oy + WELL_H / 2); g.restore();
        }
      });
      if (st.phase === 'countdown') bigText(g, c.cv.w, c.cv.h, String(K.secondsLeft() || 'Go'), '← → move · ↑ turn · ↓ faster · space drops');
      else if (v.phase === 'over') bigText(g, c.cv.w, c.cv.h, 'Game over');
      else if (st.phase === 'roundEnd') bigText(g, c.cv.w, c.cv.h, st.roundWinner !== null && st.roundWinner !== undefined ? nameOf(v, st.roundWinner) + ' takes it' : 'Dead heat');
    },
    banner: function (v, mine) {
      var st = v.state;
      if (mine === null) return 'You are watching.';
      if (st.phase === 'countdown') return 'Get ready…';
      return 'Clear rows to send rubbish to the others. Two at once or more counts.';
    },
    note: function (p) { return (p.rounds || 0) + ' round' + (p.rounds === 1 ? '' : 's') + ' · ' + (p.totalLines || 0) + ' rows'; }
  });
})();
