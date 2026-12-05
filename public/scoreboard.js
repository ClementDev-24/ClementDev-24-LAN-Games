/* Leaderboard and game history, read straight from Postgres. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var me = null;

  function api(url) {
    return fetch(url).then(function (r) {
      if (r.status === 401) { location.href = '/login.html'; throw new Error('Signed out.'); }
      return r.json();
    });
  }

  function cell(row, text, cls) {
    var td = document.createElement('td');
    td.textContent = text;
    if (cls) td.className = cls;
    row.appendChild(td);
    return td;
  }

  var when = function (iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  var resultClass = function (r) {
    return r === '1-0' ? 'res-w' : r === '0-1' ? 'res-b' : 'res-d';
  };

  // Chess carries a rating and draws; the other games are simply won or not.
  var COLUMNS = {
    rated: ['#', 'Player', 'Rating', 'Played', 'W', 'D', 'L', 'Points', 'Win %'],
    plain: ['#', 'Player', 'Played', 'Won', 'Lost', 'Points', 'Win %']
  };

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  var pct = function (part, played) {
    return played ? Math.round(part / played * 100) + '%' : '—';
  };

  /* Build one panel for a single game's board. */
  function renderBoard(board) {
    var panel = el('section', 'panel');
    var head = el('div', 'panel-head');
    head.appendChild(el('h2', null, board.label));
    if (board.resetAt) {
      head.appendChild(el('span', 'tag', 'since ' + when(board.resetAt)));
    }
    panel.appendChild(head);

    var cols = board.rated ? COLUMNS.rated : COLUMNS.plain;
    var scroll = el('div', 'table-scroll');
    var table = el('table', 'score-table');
    var thead = el('thead');
    var hrow = el('tr');
    cols.forEach(function (c) { hrow.appendChild(el('th', null, c)); });
    thead.appendChild(hrow);
    table.appendChild(thead);

    var body = el('tbody');
    var played = board.rows.filter(function (r) { return r.played > 0; });
    if (!played.length) {
      var tr = el('tr');
      var td = el('td', 'empty', 'No ' + board.label + ' games have been played yet.');
      td.colSpan = cols.length;
      tr.appendChild(td);
      body.appendChild(tr);
    } else {
      board.rows.forEach(function (r, i) {
        var tr = el('tr');
        if (me && r.id === me.id) tr.className = 'is-me';
        cell(tr, String(i + 1));
        cell(tr, r.name + (me && r.id === me.id ? ' (you)' : ''));
        if (board.rated) {
          cell(tr, String(r.rating), 'strong');
          cell(tr, String(r.played));
          cell(tr, String(r.wins));
          cell(tr, String(r.draws));
          cell(tr, String(r.losses));
          cell(tr, String(r.points), 'strong');
          cell(tr, pct(r.wins + r.draws / 2, r.played));
        } else {
          cell(tr, String(r.played));
          cell(tr, String(r.wins));
          cell(tr, String(r.losses));
          cell(tr, String(r.points), 'strong');
          cell(tr, pct(r.wins, r.played));
        }
        body.appendChild(tr);
      });
    }
    table.appendChild(body);
    scroll.appendChild(table);
    panel.appendChild(scroll);
    return panel;
  }

  function renderBoards(boards) {
    var host = $('boards');
    host.textContent = '';
    // Chess always shows; with a dozen other games, only those that have been played do.
    boards.filter(function (b) {
      return b.rated || b.rows.some(function (r) { return r.played > 0; });
    }).forEach(function (b) { host.appendChild(renderBoard(b)); });
  }

  function renderHistory(games) {
    var body = $('historyTable').querySelector('tbody');
    body.textContent = '';
    if (!games.length) {
      var tr = document.createElement('tr');
      var td = document.createElement('td');
      td.colSpan = 7; td.className = 'empty';
      td.textContent = 'You have not finished a game yet.';
      tr.appendChild(td); body.appendChild(tr);
      return;
    }
    games.forEach(function (g) {
      var tr = document.createElement('tr');
      cell(tr, when(g.ended_at));
      cell(tr, g.white_name);
      cell(tr, g.black_name);
      cell(tr, g.result, resultClass(g.result));
      cell(tr, g.reason || '—');
      cell(tr, String(g.move_count));
      cell(tr, g.base_minutes === 0 ? 'untimed' : g.base_minutes + '+' + g.increment_seconds);
      body.appendChild(tr);
    });
  }

  function renderRecent(games) {
    var body = $('recentTable').querySelector('tbody');
    body.textContent = '';
    if (!games.length) {
      var tr = document.createElement('tr');
      var td = document.createElement('td');
      td.colSpan = 6; td.className = 'empty';
      td.textContent = 'Nothing here yet.';
      tr.appendChild(td); body.appendChild(tr);
      return;
    }
    games.forEach(function (g) {
      var tr = document.createElement('tr');
      cell(tr, when(g.ended_at));
      cell(tr, g.white_name);
      cell(tr, g.black_name);
      cell(tr, g.result, resultClass(g.result));
      cell(tr, g.reason || '—');
      cell(tr, String(g.move_count));
      body.appendChild(tr);
    });
  }

  function load() {
    api('/api/scoreboard').then(function (d) {
      renderBoards(d.boards || []);
      renderRecent(d.recent || []);
    });
    api('/api/history').then(function (d) { renderHistory(d.games || []); }).catch(function () {});
  }

  $('refreshBtn').addEventListener('click', load);
  $('logoutBtn').addEventListener('click', function () {
    fetch('/api/auth/logout', { method: 'POST' }).then(function () { location.href = '/login.html'; });
  });

  api('/api/auth/me').then(function (d) {
    if (!d.user) { location.href = '/login.html'; return; }
    me = d.user;
    $('whoami').textContent = me.name + ' · ' + me.rating;
    var adminLink = $('adminLink');
    if (adminLink && me.isAdmin) adminLink.classList.remove('hidden');
    load();
  });
})();
