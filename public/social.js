/* Home-page social layer: the game picker, the combined lobby (chess games and
   uno/ludo/snakes tables), the global people list with live status, and
   one-to-one chat. Shares the socket opened by app.js. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var socket = window.GameSocket;
  if (!socket) return;

  var chessGames = [];
  var tableList = [];
  var chessLabel = function (tc) { return tc.base === 0 ? 'Untimed' : tc.base + '+' + tc.inc; };

  var people = [];        // every account, for messaging offline players too
  var onlineById = {};    // id -> presence entry
  var me = null;
  var dmWith = null;
  var dmMessages = [];
  var unread = {};

  var GAME_BLURB = {
    uno: 'UNO — 2 to 6 players. Match colour or number, and remember to call UNO on your second-to-last card.',
    ludo: 'Ludo — 2 to 4 players. Roll a 6 to leave the yard, capture opponents, and get all four tokens home.',
    snakes: 'Snakes & Ladders — 2 to 4 players. First to land exactly on 100 wins.',
    monopoly: 'Monopoly — 2 to 6 players. Buy streets, collect whole colour groups to double the rent, then build. Declining a property leaves it unowned, and a game that reaches round 60 is won by the richest estate.',
    snake: 'Snake Arena — 2 to 6 players, all moving at once. Hit a wall or another snake and you are out; last one moving takes the round. First to three rounds.',
    tanks: 'Tank Battle — 2 to 6 players, all moving at once. Three hits destroys a tank and shells bounce once. First to five kills, or the most after four minutes.',
    race: 'Circuit Race — 2 to 6 players. Pick a circuit. Cars slide if you turn in too fast, bump each other, and have a nitro tank on space. Leaving the tarmac slows you to a crawl.',
    bike: 'Bike Race — 2 to 6 players on the same circuits. Bikes launch harder and turn sharper than cars but have less grip, so they slide wide. Nitro on space.',
    drag: 'Drag Race — 2 to 6 players, three heats over a quarter-mile. One button: launch on green, then change up each time the needle is in the green band.',
    trails: 'Trail Bikes — 2 to 6 players, all moving at once. Every bike leaves a wall behind it; hit one and you are out. Hold space to boost. First to three rounds.',
    pool: 'Pocket Pool — 2 to 4 players taking turns. Every ball you pot is a point and another shot; potting the cue ball costs a point.',
    carrom: 'Carrom — 2 to 4 players taking turns. Flick the striker from your line to pocket coins: black 1, white 2, the queen 5 once covered. Pocketing the striker costs a point.',
    draw: 'Draw & Guess — 2 to 10 players. One person draws a word while everyone else types guesses; the faster the guess, the more it scores.',
    quiz: 'Quiz — 2 to 12 players. Ten questions, 15 seconds each, everyone answers at once. Faster right answers score more.',
    anagram: 'Anagram Race — 2 to 10 players. Eight scrambled words; the first to unscramble each one scores most.',
    hangman: 'Hangman — 2 to 8 players taking turns to guess letters. Five words; six wrong guesses loses a word.',
    checkers: 'Draughts — 2 players. Men step forward and jump to take; taking is compulsory and a jump that can continue must. Reach the far row to be crowned.',
    reversi: 'Reversi — 2 players. Place a disc so it traps a run of theirs and flips it. No legal move means your turn is skipped; the most discs wins.',
    connect4: 'Connect Four — 2 players. Drop discs down seven columns; four in a line wins, a full board is a draw.',
    dots: 'Dots & Boxes — 2 to 4 players. Draw a line between two dots; close a box and it is yours and you go again.',
    mancala: 'Mancala — 2 players. Sow seeds anticlockwise; land in your store to go again, land in an empty pit of yours to capture. The fuller store wins.',
    morris: "Nine Men's Morris — 2 players. Place nine men each, then slide them along the lines. Three in a row takes one of theirs; down to two men loses.",
    battleship: 'Battleship — 2 players. Hide five ships, then take shots at their sea. A hit earns another shot; sink all five to win.',
    yahtzee: 'Dice Royale — 2 to 6 players. Five dice, three rolls a turn, thirteen boxes to fill. Sixty-three in the top six earns a bonus.',
    hearts: 'Hearts — 3 or 4 players. Take as few tricks as you can: every heart is a point and the queen of spades is thirteen. Lowest score wins.',
    bluff: 'Bluff — 3 to 6 players. Put cards face down and claim a rank, true or not. Call a liar and the pile goes to whoever was wrong. Empty your hand to win.',
    memory: 'Memory Pairs — 2 to 6 players. Turn two cards over; a pair scores and you go again. The most pairs wins.',
    air: 'Air Hockey — 2 players. Your mallet stays in your half; a moving mallet hits far harder than a parked one. First to seven.',
    football: 'Car Football — 2 to 6 players in two teams, red and blue by seat. Drive the ball into their goal; space is a boost. First to five.',
    sumo: 'Sumo Push — 2 to 6 players. Shove everyone else off a platform that keeps shrinking. Space is a charge. First to three rounds.',
    paddle: 'Paddle Battle — 2 to 4 players, one side of the square each. Five lives; the ball speeds up and the paddles shrink. Last one standing wins.',
    dogfight: 'Space Dogfight — 2 to 6 players. Thrust, turn and shoot in a field that wraps round. One hit destroys a ship, and the rocks are no kinder. First to seven kills.',
    bomb: 'Bomb Arena — 2 to 4 players. Blow up crates for pick-ups and catch the others in the blast. Last one alive takes the round; first to three rounds.',
    splat: 'Paint Splat — 2 to 6 players. Ninety seconds to cover the floor in your colour; painting over theirs takes it off them. Space dashes.',
    hill: 'Hill Climb — 2 to 6 players. A side-on scramble over rolling ground to a flag at 1800 m. Lean in the air and land on your wheels.',
    bingo: 'Bingo — 2 to 12 players. Numbers are called every few seconds; tap them on your card. Lines score ten, a full card fifty and ends the game.',
    crazy8: 'Crazy Eights — 2 to 6 players. Match the top card by suit or rank; an eight is wild and names the next suit. Go out first to score what the others hold. First to 100.',
    spades: 'Spades — 4 players in two partnerships, seats 1 & 3 against 2 & 4. Bid your tricks, spades always trump. Bags add up; nil is worth a hundred. First pair to 300.',
    holdem: "Texas Hold'em — 2 to 8 players, no limit, 1000 chips each. Two cards of your own, five on the board. Blinds double every ten hands; the last with chips wins.",
    gomoku: 'Gomoku — 2 players on a 15 × 15 board. Black goes first. Five or more in an unbroken line, any direction, wins.',
    backgammon: 'Backgammon — 2 players. Race fifteen checkers home and bear them off. Hit lone checkers to send them to the bar. A gammon is worth 2, a backgammon 3.',
    liars: "Liar's Dice — 2 to 6 players, five hidden dice each. Bid on how many of a face are on the whole table — ones are wild — or call the last bid a lie. Lose a die when you are wrong.",
    farkle: 'Farkle — 2 to 6 players. Roll six dice, keep the scorers, then bank or push your luck. A roll with nothing to keep loses the turn. First to 5000 sets the finish.',
    typing: 'Typing Race — 2 to 10 players. Five sentences, everyone types at once and sees the others race. Only the correct part counts; first to finish scores most.',
    oddone: 'Odd One Out — 3 to 10 players. Everyone gets the secret word except one. Give a one-word clue each, then vote out the bluffer — who can still steal the round by guessing the word.',
    blocks: 'Falling Blocks — 2 to 4 players, each with their own well and the same pieces. Clear two rows or more at once to send rubbish to the others. Last one standing takes the round; first to two.',
    golf: 'Mini Golf — 2 to 8 players, all putting at once on six holes with water, sand, slopes and bumpers. Drag back from your ball to aim; fewest strokes wins.',
    curling: 'Curling — 2 to 4 players in two teams, three ends of four stones each. Pick your line, weight and turn, then sweep to carry the stone home.',
    blobs: 'Blob Arena — 2 to 8 players, three minutes. Eat food and smaller blobs to grow, dash to catch them, and steer clear of mines once you are big.',
    go: 'Go — 2 players on a 9×9 board. Surround territory and capture stones; most area plus komi wins. Two passes in a row end the game.'
  };

  // ------------------------------------------------------------ game picker
  var currentGame = 'chess';
  Array.prototype.forEach.call(document.querySelectorAll('.game-tab'), function (tab) {
    tab.addEventListener('click', function () {
      document.querySelectorAll('.game-tab').forEach(function (t) { t.classList.remove('is-active'); });
      tab.classList.add('is-active');
      currentGame = tab.dataset.game;
      var isChess = currentGame === 'chess';
      $('createForm').classList.toggle('hidden', !isChess);
      $('tableForm').classList.toggle('hidden', isChess);
      if (!isChess) $('tableRules').textContent = GAME_BLURB[currentGame] || '';
      $('trackField').classList.toggle('hidden', currentGame !== 'race' && currentGame !== 'bike');
      renderLobby();
    });
  });

  $('tableForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var options = (currentGame === 'race' || currentGame === 'bike') ? { track: $('trackPick').value } : null;
    socket.emit('table:create', { game: currentGame, name: $('tableName').value, options: options }, function (res) {
      if (res && res.ok) location.href = '/table.html#/t/' + res.id;
      else toast((res && res.error) || 'Could not open the table.');
    });
  });

  // ------------------------------------------------------------ lobby
  socket.on('tables:list', function (list) {
    tableList = list || [];
    renderLobby();
  });

  window.Lobby = {
    setChess: function (list, labelFn) {
      chessGames = list || [];
      if (labelFn) chessLabel = labelFn;
      renderLobby();
    }
  };

  function card(title, tagText, tagClass, subtitle, actions) {
    var el = document.createElement('div');
    el.className = 'game-card';

    var main = document.createElement('div');
    main.className = 'gc-main';
    var name = document.createElement('div');
    name.className = 'gc-name';
    name.textContent = title;
    var tag = document.createElement('span');
    tag.className = 'tag ' + tagClass;
    tag.textContent = tagText;
    name.appendChild(tag);

    var sub = document.createElement('div');
    sub.className = 'gc-sub';
    sub.textContent = subtitle;

    main.appendChild(name);
    main.appendChild(sub);

    var act = document.createElement('div');
    act.className = 'gc-actions';
    actions.forEach(function (a) {
      var b = document.createElement('button');
      b.className = a.primary ? 'btn btn-small btn-primary' : 'btn btn-small';
      b.textContent = a.label;
      b.addEventListener('click', a.onClick);
      act.appendChild(b);
    });

    el.appendChild(main);
    el.appendChild(act);
    return el;
  }

  /** The picked game's name, as its tab shows it. */
  function activeName() {
    var tab = document.querySelector('.game-tab.is-active .gt-name');
    return tab ? tab.textContent : 'game';
  }

  function renderLobby() {
    var box = $('gamesList');
    if (!box) return;
    box.textContent = '';

    var showChess = currentGame === 'chess';
    var entries = [];

    if (showChess) {
      chessGames.forEach(function (g) {
        var seatFree = (!g.players.w || !g.players.b) && g.phase === 'waiting';
        var mySeat = me && [g.players.w, g.players.b].find(function (p) { return p && p.userId === me.id; });
        var actions = [];
        if (mySeat && !mySeat.connected && g.phase !== 'over') {
          actions.push({ label: 'Rejoin', primary: true, onClick: function () { location.hash = '#/g/' + g.id; } });
        } else if (seatFree) {
          actions.push({ label: 'Play', primary: true, onClick: function () { location.hash = '#/g/' + g.id; } });
        }
        actions.push({ label: 'Watch', onClick: function () { location.hash = '#/g/' + g.id; } });
        entries.push(card(
          g.name,
          g.phase === 'active' ? 'live' : g.phase === 'waiting' ? 'waiting' : (g.result || 'finished'),
          g.phase === 'active' ? 'tag-live' : g.phase === 'waiting' ? 'tag-wait' : 'tag-over',
          (g.players.w ? g.players.w.name : '—') + ' vs ' + (g.players.b ? g.players.b.name : '—') +
            ' · ' + chessLabel(g.tc) + ' · ' + g.moves + ' moves · ' + g.spectators + ' watching · #' + g.id,
          actions
        ));
      });
    } else {
      tableList.filter(function (t) { return t.game === currentGame; }).forEach(function (t) {
        var canSit = t.phase === 'waiting' && t.seatsTaken < t.maxPlayers;
        var actions = [];
        if (canSit) actions.push({ label: 'Join', primary: true, onClick: function () { location.href = '/table.html#/t/' + t.id; } });
        actions.push({ label: 'Watch', onClick: function () { location.href = '/table.html#/t/' + t.id; } });
        entries.push(card(
          t.name,
          t.phase === 'active' ? 'live' : t.phase === 'waiting' ? 'waiting' : 'finished',
          t.phase === 'active' ? 'tag-live' : t.phase === 'waiting' ? 'tag-wait' : 'tag-over',
          (t.players.join(', ') || 'nobody yet') +
            ' · ' + t.seatsTaken + '/' + t.maxPlayers + ' seats · ' +
            t.spectators + ' watching · #' + t.id,
          actions
        ));
      });
    }

    if (!entries.length) {
      var p = document.createElement('p');
      p.className = 'empty';
      p.textContent = showChess
        ? 'No chess games yet. Create the first one.'
        : 'No ' + activeName() + ' tables open. Start one on the left.';
      box.appendChild(p);
      return;
    }
    entries.forEach(function (e) { box.appendChild(e); });
  }

  // ------------------------------------------------------------ presence
  socket.on('presence:list', function (list) {
    onlineById = {};
    (list || []).forEach(function (p) { onlineById[p.id] = p; });
    var n = (list || []).length;
    $('onlineCount').textContent = n + ' online';
    renderPeople();
    if (dmWith) renderDmHeader();
  });

  function loadPeople() {
    socket.emit('dm:people', {}, function (res) {
      if (!res || !res.ok) return;
      people = res.people;
      unread = {};
      people.forEach(function (p) { if (p.unread) unread[p.id] = p.unread; });
      renderPeople();
    });
  }

  var STATUS_LABEL = { playing: 'playing', watching: 'watching', idle: 'online' };

  function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }

  function fmtLastSeen(iso) {
    if (!iso) return 'offline';
    var then = new Date(iso), now = new Date();
    var diffMs = now - then;
    if (diffMs < 60000) return 'last seen just now';
    if (diffMs < 3600000) return 'last seen ' + Math.floor(diffMs / 60000) + 'm ago';
    if (sameDay(then, now)) {
      return 'last seen at ' + then.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    var yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (sameDay(then, yesterday)) return 'last seen yesterday';
    return 'last seen ' + then.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  function dayLabel(d) {
    var now = new Date();
    if (sameDay(d, now)) return 'Today';
    var yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (sameDay(d, yesterday)) return 'Yesterday';
    var opts = { month: 'long', day: 'numeric' };
    if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
    return d.toLocaleDateString([], opts);
  }

  function inviteToGame(person) {
    socket.emit('game:invite', { toUserId: person.id }, function (res) {
      if (!res || !res.ok) return toast((res && res.error) || 'Could not send the invite.');
      toast('Invite sent to ' + person.name + '.');
    });
  }

  function renderPeople() {
    var box = $('peopleList');
    if (!box) return;
    box.textContent = '';

    var sorted = people.slice().sort(function (a, b) {
      var oa = onlineById[a.id] ? 0 : 1, ob = onlineById[b.id] ? 0 : 1;
      if (oa !== ob) return oa - ob;
      return a.name.localeCompare(b.name);
    });

    if (!sorted.length) {
      var p = document.createElement('p');
      p.className = 'empty';
      p.textContent = 'Nobody else has registered yet.';
      box.appendChild(p);
      return;
    }

    sorted.forEach(function (person) {
      var pres = onlineById[person.id];
      var wrap = document.createElement('div');
      wrap.className = 'person-row';

      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'person' + (pres ? ' is-online' : '');

      var dot = document.createElement('span');
      dot.className = 'person-dot ' + (pres ? 'st-' + pres.status : 'st-offline');

      var name = document.createElement('span');
      name.className = 'person-name';
      name.textContent = person.name;

      var status = document.createElement('span');
      status.className = 'person-status';
      status.textContent = pres
        ? (pres.status === 'idle' ? 'online' : STATUS_LABEL[pres.status] + (pres.detail ? ' ' + pres.detail : ''))
        : fmtLastSeen(person.lastSeen);

      row.appendChild(dot);
      row.appendChild(name);
      row.appendChild(status);

      if (unread[person.id]) {
        var badge = document.createElement('span');
        badge.className = 'person-badge';
        badge.textContent = unread[person.id];
        row.appendChild(badge);
      }

      row.addEventListener('click', function () { openDm(person); });
      wrap.appendChild(row);

      if (pres) {
        var invite = document.createElement('button');
        invite.type = 'button';
        invite.className = 'person-invite';
        invite.title = 'Invite ' + person.name + ' to your game';
        invite.textContent = 'Invite';
        invite.addEventListener('click', function (e) {
          e.stopPropagation();
          inviteToGame(person);
        });
        wrap.appendChild(invite);
      }

      box.appendChild(wrap);
    });
  }

  // ------------------------------------------------------------ direct chat
  function openDm(person) {
    dmWith = person;
    socket.emit('dm:open', { withUser: person.id }, function (res) {
      if (!res || !res.ok) return toast((res && res.error) || 'Could not open the chat.');
      dmMessages = res.messages || [];
      delete unread[person.id];
      // tell the page-wide notifier this conversation is on screen, so it
      // neither announces nor counts what is being read right now
      window.DmOpenWith = person.id;
      if (window.DmNotify) window.DmNotify.clear(person.id);
      $('dmBox').classList.remove('hidden');
      $('peopleList').classList.add('hidden');
      renderDmHeader();
      renderDm();
      renderPeople();
      $('dmInput').focus();
    });
  }

  function renderDmHeader() {
    if (!dmWith) return;
    $('dmWith').textContent = dmWith.name;
    var pres = onlineById[dmWith.id];
    $('dmStatus').textContent = pres
      ? (pres.status === 'idle' ? 'online' : STATUS_LABEL[pres.status] + (pres.detail ? ' ' + pres.detail : ''))
      : fmtLastSeen(dmWith.lastSeen);
    $('dmStatus').className = 'dm-status ' + (pres ? 'st-' + pres.status : 'st-offline');
  }

  function renderDm() {
    var log = $('dmLog');
    log.textContent = '';
    if (!dmMessages.length) {
      var p = document.createElement('p');
      p.className = 'empty';
      p.textContent = 'No messages yet — say hello.';
      log.appendChild(p);
      return;
    }
    var lastDay = null;
    dmMessages.forEach(function (m) {
      var when = new Date(m.created_at || m.at);
      if (!lastDay || !sameDay(when, lastDay)) {
        var sep = document.createElement('div');
        sep.className = 'day-sep';
        sep.textContent = dayLabel(when);
        log.appendChild(sep);
        lastDay = when;
      }
      var mine = me && (m.sender_id === me.id || m.from === me.id);
      var row = document.createElement('div');
      row.className = 'dm-msg' + (mine ? ' mine' : '');
      var body = document.createElement('span');
      body.className = 'dm-body';
      body.textContent = m.body;
      var time = document.createElement('span');
      time.className = 'dm-time';
      time.textContent = when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      row.appendChild(body);
      row.appendChild(time);
      log.appendChild(row);
    });
    log.scrollTop = log.scrollHeight;
  }

  $('dmBack').addEventListener('click', function () {
    dmWith = null;
    window.DmOpenWith = null;
    $('dmBox').classList.add('hidden');
    $('peopleList').classList.remove('hidden');
  });

  $('dmForm').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!dmWith) return;
    var text = $('dmInput').value;
    if (!text.trim()) return;
    socket.emit('dm:send', { to: dmWith.id, text: text }, function (res) {
      if (!res || !res.ok) toast((res && res.error) || 'Message not sent.');
    });
    $('dmInput').value = '';
  });

  socket.on('dm:message', function (msg) {
    var other = (me && msg.from === me.id) ? msg.to : msg.from;
    if (dmWith && other === dmWith.id) {
      dmMessages.push(msg);
      renderDm();
      socket.emit('dm:markRead', { withUser: dmWith.id });
    } else if (!me || msg.from !== me.id) {
      // the badge beside the person; the notice and the nav count belong to
      // dm-notify.js, which every page loads
      unread[msg.from] = (unread[msg.from] || 0) + 1;
      renderPeople();
    }
  });

  socket.on('auth:me', function (user) {
    me = user;
    loadPeople();
  });

  socket.on('connect', function () {
    socket.emit('presence:refresh');
    loadPeople();
  });

  var toastTimer = null;
  function toast(msg) {
    var el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.add('hidden'); }, 3200);
  }

  // people are also refreshed when someone new registers and appears online
  setInterval(loadPeople, 60000);
})();
