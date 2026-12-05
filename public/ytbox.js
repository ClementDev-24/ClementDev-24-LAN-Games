/* A YouTube window that floats over the game, so music or a video can run
 * while you play.
 *
 * In a game or at a table the player is shared. Whoever pastes a link plays it
 * for everyone in the room, and play, pause, seek and playlist steps reach
 * every screen, so everyone watches the same thing at the same moment. Someone
 * who joins late starts at the point the others have reached. The server keeps
 * the shared state (media.js). Each screen checks its own position against it
 * every second and seeks back into line if it drifts.
 *
 * "Queue" lines a link up after the current one; when a video ends every
 * screen moves on to the next together. The title of whatever starts playing
 * is posted in the room's chat.
 *
 * Volume and mute stay on each person's own screen. Closing the window only
 * stops it for you. A new link from someone else brings you back.
 *
 * In the lobby nobody else is around, so the player is yours alone, and where
 * you were up to is kept in localStorage.
 *
 * The player uses YouTube's IFrame API. If that script cannot be reached (an
 * offline LAN, say) it drops back to a plain embed, which can start at the
 * right point but cannot follow pause or seek.
 */
(function () {
  'use strict';

  var KEY = 'archon.ytbox';
  var API = 'https://www.youtube.com/iframe_api';
  var DRIFT = 2;              // seconds out of line before we seek back
  var SETTLE = 1500;          // ms to ignore player events after we move it

  var player = null;          // YT.Player when the API is up
  var playerReady = false;
  var plain = null;           // fallback iframe
  var current = { videoId: null, listId: null };
  var apiState = 'idle';      // idle | loading | ready | failed
  var lastState = -1;         // last YT player state we were told about
  var lastError = null;       // a refusal from YouTube outranks any other note
  var apiWaiters = [];
  var saveTimer = null;

  // shared (watch-together) state
  var room = null;            // the room we share with, or null when on our own
  var shared = null;          // last media:state from the server, or null
  var sharedAt = 0;           // performance.now() when `shared` arrived
  var optedOut = false;       // closed the window while in a room
  var settleUntil = 0;        // player events before this are our own doing
  var sawPlaying = false;     // the player has actually played since we last moved it
  var sample = null;          // { t, wall } for spotting a seek made in the player
  var titleSentRev = null;    // the revision we last reported a title for
  var endedSentRev = null;    // the revision we last reported "ended" for

  var now = function () { return performance.now(); };

  // ------------------------------------------------------------------ store
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
  }
  function save(patch) {
    try {
      var next = load();
      Object.keys(patch).forEach(function (k) { next[k] = patch[k]; });
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch (e) { /* private window, or storage disabled */ }
  }
  var saved = load();
  var volumePref = function () {
    var s = load();
    return { volume: typeof s.volume === 'number' ? s.volume : 45, muted: !!s.muted };
  };

  // ------------------------------------------------------------------ links
  /** Pull a video and/or playlist id out of anything someone might paste. */
  function parse(input) {
    var text = String(input || '').trim();
    if (!text) return null;
    var out = { videoId: null, listId: null };

    if (/^[A-Za-z0-9_-]{11}$/.test(text)) { out.videoId = text; return out; }

    var url;
    try { url = new URL(text.indexOf('http') === 0 ? text : 'https://' + text); }
    catch (e) { return null; }

    var host = url.hostname.replace(/^www\./, '');
    var path = url.pathname;

    if (host === 'youtu.be') out.videoId = path.slice(1).split('/')[0];
    else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      if (path === '/watch') out.videoId = url.searchParams.get('v');
      else if (path.indexOf('/shorts/') === 0) out.videoId = path.split('/')[2];
      else if (path.indexOf('/embed/') === 0) out.videoId = path.split('/')[2];
      else if (path.indexOf('/live/') === 0) out.videoId = path.split('/')[2];
    } else return null;

    out.listId = url.searchParams.get('list');
    if (out.videoId && !/^[A-Za-z0-9_-]{11}$/.test(out.videoId)) out.videoId = null;
    if (out.listId && !/^[A-Za-z0-9_-]{2,64}$/.test(out.listId)) out.listId = null;
    // A video link wins over the playlist it came from. Following a single
    // video is reliable on every screen; a playlist is only followed when the
    // link names nothing else.
    if (out.videoId) out.listId = null;
    return (out.videoId || out.listId) ? out : null;
  }

  // -------------------------------------------------------------------- API
  function withApi(cb) {
    if (apiState === 'ready') return cb(true);
    if (apiState === 'failed') return cb(false);
    apiWaiters.push(cb);
    if (apiState === 'loading') return;
    apiState = 'loading';

    // the API calls one global hook, so chain anything already there
    var prior = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = function () {
      if (typeof prior === 'function') { try { prior(); } catch (e) { /* theirs */ } }
      apiState = 'ready';
      apiWaiters.splice(0).forEach(function (f) { f(true); });
    };

    var s = document.createElement('script');
    s.src = API;
    s.async = true;
    s.onerror = function () {
      apiState = 'failed';
      apiWaiters.splice(0).forEach(function (f) { f(false); });
    };
    document.head.appendChild(s);

    // a firewalled network never errors, it just never arrives
    setTimeout(function () {
      if (apiState === 'loading') {
        apiState = 'failed';
        apiWaiters.splice(0).forEach(function (f) { f(false); });
      }
    }, 8000);
  }

  // ------------------------------------------------------------------ panel
  var launcher = document.createElement('button');
  launcher.type = 'button';
  launcher.id = 'ytLauncher';
  launcher.className = 'yt-launcher';
  launcher.title = 'Music and video';
  launcher.innerHTML = '<span>&#9654;</span>';

  var panel = document.createElement('div');
  panel.id = 'ytPanel';
  panel.className = 'yt-panel hidden';
  panel.innerHTML = [
    '<div class="yt-head" id="ytHead">',
    '  <strong class="yt-title" id="ytTitle">Music &amp; video</strong>',
    '  <button type="button" class="yt-icon" id="ytMin" title="Minimise (keeps playing)">&#8211;</button>',
    '  <button type="button" class="yt-icon" id="ytClose" title="Close (stops it for you only)">&#10005;</button>',
    '</div>',
    '<div class="yt-body" id="ytBody">',
    '  <p class="yt-sync hidden" id="ytSync"></p>',
    '  <div class="yt-stage" id="ytStage"><div class="yt-empty" id="ytEmpty">Paste a YouTube link below.</div></div>',
    '  <div class="yt-bar">',
    '    <input id="ytUrl" placeholder="YouTube link or video id" autocomplete="off" spellcheck="false">',
    '    <button type="button" class="btn btn-small btn-primary" id="ytGo">Play</button>',
    '    <button type="button" class="btn btn-small hidden" id="ytQueueBtn" title="Play after the current video">Queue</button>',
    '  </div>',
    '  <div class="yt-bar yt-vol">',
    '    <button type="button" class="yt-icon" id="ytMute" title="Mute (just for you)">&#128266;</button>',
    '    <input type="range" id="ytVol" min="0" max="100" step="1" title="Volume (just for you)">',
    '    <span class="yt-volnum" id="ytVolNum"></span>',
    '    <button type="button" class="yt-icon hidden" id="ytSkip" title="Skip to the next queued video, for everyone">&#9197;</button>',
    '    <button type="button" class="yt-icon hidden" id="ytStop" title="Stop for everyone">&#9632;</button>',
    '  </div>',
    '  <p class="yt-note" id="ytNote"></p>',
    '  <ol class="yt-queue hidden" id="ytQueue"></ol>',
    '</div>',
    '<div class="yt-resize" id="ytResize" title="Drag to resize"></div>'
  ].join('');

  var $ = function (id) { return document.getElementById(id); };
  var isOpen = function () { return !panel.classList.contains('hidden'); };
  var socket = null;

  function note(text, link) {
    var el = $('ytNote');
    el.textContent = text || '';
    if (link) {
      el.appendChild(document.createTextNode(' '));
      var a = document.createElement('a');
      a.href = link;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = 'Open on YouTube';
      el.appendChild(a);
    }
  }

  /** A note with one button in it. */
  function noteAction(text, label, fn) {
    note(text);
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-small';
    b.textContent = label;
    b.addEventListener('click', function () { note(''); fn(); });
    var el = $('ytNote');
    el.appendChild(document.createTextNode(' '));
    el.appendChild(b);
  }

  /* YouTube's own numbering. 101 and 150 are the same thing: the owner has
   * switched embedding off, which nothing on our side can change. */
  function errorText(code) {
    if (code === 101 || code === 150) {
      return 'The owner of this video does not allow it to play on other sites.';
    }
    if (code === 100) return 'That video is private, deleted, or does not exist.';
    if (code === 5) return 'The player could not load this video in your browser.';
    if (code === 2) return 'That link was not understood by YouTube.';
    return 'YouTube would not play that video (error ' + code + ').';
  }

  /** The bits of the panel that change between sharing and playing alone. */
  function syncModeUi() {
    var inRoom = !!room;
    $('ytGo').textContent = inRoom ? 'Play now' : 'Play';
    $('ytGo').title = inRoom ? 'Play this now for everyone here' : '';
    $('ytStop').classList.toggle('hidden', !inRoom || !shared || shared.empty);
    $('ytSkip').classList.toggle('hidden', !inRoom || !shared || shared.empty);
    $('ytQueueBtn').classList.toggle('hidden', !inRoom);
    renderQueue();
    var line = $('ytSync');
    line.classList.toggle('hidden', !inRoom);
    line.textContent = inRoom
      ? (optedOut ? 'You closed the shared video. Open this window again to rejoin.'
                  : 'Shared with everyone here. Play, pause and seek reach all screens.')
      : '';
  }

  /** "Up next": a thumbnail, who added it, and a button to take it out. */
  function renderQueue() {
    var list = $('ytQueue');
    var items = (room && shared && shared.queue) || [];
    list.textContent = '';
    list.classList.toggle('hidden', !items.length);
    items.forEach(function (q, i) {
      var li = document.createElement('li');
      li.className = 'yt-q';
      if (q.videoId) {
        var img = document.createElement('img');
        img.alt = '';
        img.loading = 'lazy';
        img.src = 'https://i.ytimg.com/vi/' + encodeURIComponent(q.videoId) + '/default.jpg';
        li.appendChild(img);
      }
      var label = document.createElement('span');
      label.className = 'yt-q-label';
      label.textContent = (i === 0 ? 'Next: ' : '') + (q.videoId ? 'video' : 'playlist') +
        ' added by ' + (q.by || 'someone');
      li.appendChild(label);
      var open = document.createElement('a');
      open.href = q.videoId ? 'https://www.youtube.com/watch?v=' + encodeURIComponent(q.videoId)
        : 'https://www.youtube.com/playlist?list=' + encodeURIComponent(q.listId);
      open.target = '_blank';
      open.rel = 'noopener noreferrer';
      open.textContent = '↗';
      open.title = 'Open on YouTube';
      li.appendChild(open);
      var rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'yt-icon';
      rm.title = 'Remove from the queue';
      rm.innerHTML = '&#10005;';
      rm.addEventListener('click', function () {
        if (socket) socket.emit('media:unqueue', { id: q.id }, function () {});
      });
      li.appendChild(rm);
      list.appendChild(li);
    });
  }

  // ------------------------------------------------------------- playback
  function mountPlain(track, startAt, shouldPlay) {
    var stage = $('ytStage');
    stage.textContent = '';
    plain = null;
    if (!shouldPlay && room) {
      var paused = document.createElement('div');
      paused.className = 'yt-empty';
      paused.textContent = 'Paused for everyone.';
      stage.appendChild(paused);
      return;
    }
    var src = track.listId && !track.videoId
      ? 'https://www.youtube.com/embed/videoseries?list=' + encodeURIComponent(track.listId) +
        '&index=' + (track.index || 0)
      : 'https://www.youtube.com/embed/' + encodeURIComponent(track.videoId) +
        '?autoplay=1&start=' + Math.floor(startAt || 0);
    plain = document.createElement('iframe');
    plain.className = 'yt-frame';
    plain.src = src;
    plain.allow = 'autoplay; encrypted-media; picture-in-picture';
    plain.allowFullscreen = true;
    plain.referrerPolicy = 'strict-origin-when-cross-origin';
    stage.appendChild(plain);
    $('ytVol').disabled = true;
    $('ytMute').disabled = true;
    note(room
      ? 'The YouTube API did not load, so pause and seek from others cannot reach this screen.'
      : 'Using YouTube’s own controls. Our volume slider needs the YouTube API, which did not load.');
  }

  var ready = function () { return !!(player && playerReady && player.getPlayerState); };

  /** Put a track on the player, starting at `startAt`, playing or paused. */
  function play(track, startAt, shouldPlay) {
    lastError = null;
    lastState = -1;
    sawPlaying = false;
    sample = null;
    settleUntil = now() + SETTLE;
    current = { videoId: track.videoId || null, listId: track.listId || null, index: track.index || 0 };
    var at = Math.floor(startAt || 0);
    save({ videoId: current.videoId, listId: current.listId, time: at });
    note('');

    withApi(function (ok) {
      if (!ok) return mountPlain(current, at, shouldPlay);

      if (ready()) return cueOrLoad(current, at, shouldPlay);

      if (!player) {
        var stage = $('ytStage');
        stage.textContent = '';
        var host = document.createElement('div');
        host.id = 'ytHost';
        stage.appendChild(host);

        /* global YT */
        player = new YT.Player(host, {
          host: 'https://www.youtube.com',
          videoId: current.videoId || undefined,
          playerVars: {
            autoplay: shouldPlay && current.videoId ? 1 : 0,
            rel: 0, modestbranding: 1, playsinline: 1,
            start: at,
            // YouTube wants to know who is embedding it; some videos refuse
            // to load at all without it
            origin: window.location.origin
          },
          events: { onReady: onReady, onStateChange: onStateChange, onError: onError }
        });
      }
      // Created but not ready yet: onReady works out what to load from
      // `current` and the shared state.
    });
  }

  function cueOrLoad(track, at, shouldPlay) {
    settleUntil = now() + SETTLE;
    if (track.videoId) {
      var v = { videoId: track.videoId, startSeconds: at };
      if (shouldPlay) player.loadVideoById(v); else player.cueVideoById(v);
    } else if (track.listId) {
      var l = { list: track.listId, listType: 'playlist', index: track.index || 0, startSeconds: at };
      if (shouldPlay) player.loadPlaylist(l); else player.cuePlaylist(l);
    }
  }

  function onReady(e) {
    playerReady = true;
    var pref = volumePref();
    e.target.setVolume(pref.volume);
    if (pref.muted) e.target.mute();
    syncVolumeUi(pref.volume, pref.muted);
    startSaving();

    // Loading took a moment, so pick up from where the room is now.
    if (room && shared && !shared.empty) {
      cueOrLoad(current, expectedPos(), shared.playing);
    } else if (current.listId && !current.videoId) {
      cueOrLoad(current, 0, true);
    } else {
      e.target.playVideo();
    }

    // Browsers refuse to start audio until the person has interacted
    // with the page. Rather than sit there looking broken, say so.
    setTimeout(function () {
      // a refusal from YouTube is the real story; never paper over it
      if (lastError) return;
      var wanted = !room || (shared && shared.playing);
      if (wanted && lastState !== 1 && lastState !== 3) {
        note(room
          ? 'Press play on the video to join in. Your browser blocked sound until you interact with the page.'
          : 'Press play on the video. Your browser blocked sound until you interact with the page.');
      }
    }, 2500);
  }

  function onStateChange(e) {
    lastState = e.data;
    var d = player.getVideoData && player.getVideoData();
    if (d && d.title) {
      $('ytTitle').textContent = d.title;
      // Whoever learns the title first tells the room; it goes in the chat.
      if (room && shared && !shared.empty && !shared.title && titleSentRev !== shared.rev &&
          sameTrack(shared) && socket) {
        titleSentRev = shared.rev;
        socket.emit('media:title', { rev: shared.rev, title: d.title });
      }
    }

    // A video ended: move the room on to the next queued one. Every screen
    // reports it; the server only acts on the first.
    if (e.data === 0 && room && shared && !shared.empty && !optedOut && socket &&
        endedSentRev !== shared.rev && shared.queue && shared.queue.length) {
      var lastOfList = true;
      if (current.listId && !current.videoId && player.getPlaylist && player.getPlaylistIndex) {
        var pl = player.getPlaylist() || [];
        lastOfList = player.getPlaylistIndex() >= pl.length - 1;
      }
      if (lastOfList) {
        endedSentRev = shared.rev;
        socket.emit('media:next', { rev: shared.rev }, function () {});
      }
    }

    var firstPlay = e.data === 1 && !sawPlaying;
    if (e.data === 1) {               // playing
      startSaving();
      if (!lastError) note('');
      sawPlaying = true;
    }
    if (!room || !shared || shared.empty || optedOut) return;

    // Someone joining late who had to press play themselves: pull them up
    // to where everyone else is, instead of starting the video again from 0.
    if (firstPlay && shared.playing && Math.abs(player.getCurrentTime() - expectedPos()) > DRIFT) {
      settleUntil = now() + SETTLE;
      player.seekTo(expectedPos(), true);
      return;
    }

    if (now() < settleUntil) return;

    // A playlist moving on by itself: tell the room which track we are on.
    if (current.listId && !current.videoId && (e.data === 1 || e.data === -1) && player.getPlaylistIndex) {
      var idx = player.getPlaylistIndex();
      if (idx >= 0 && idx !== shared.index) {
        emitControl('index', 0, idx);
        return;
      }
    }

    // The player's own buttons: pass them on.
    if (e.data === 2 && shared.playing && sawPlaying) {
      emitControl('pause', player.getCurrentTime());
    } else if (e.data === 1 && !shared.playing) {
      emitControl('play', player.getCurrentTime());
    }
  }

  function onError(e) {
    lastError = e && e.data;
    var link = current.videoId
      ? 'https://www.youtube.com/watch?v=' + current.videoId
      : (current.listId ? 'https://www.youtube.com/playlist?list=' + current.listId : null);
    note(errorText(lastError) + ' Try a different link.', link);
  }

  /** Remember where we are, so the next page keeps the track going. */
  function startSaving() {
    if (saveTimer) return;
    saveTimer = setInterval(function () {
      if (!ready()) return;
      try {
        var t = player.getCurrentTime();
        if (typeof t === 'number' && t > 0) save({ time: t });
      } catch (e) { /* player torn down */ }
    }, 5000);
  }

  function stopAll() {
    if (saveTimer) { clearInterval(saveTimer); saveTimer = null; }
    try { if (player && player.destroy) player.destroy(); } catch (e) { /* already gone */ }
    player = null;
    playerReady = false;
    plain = null;
    sample = null;
    current = { videoId: null, listId: null };
    var stage = $('ytStage');
    if (stage) {
      stage.textContent = '';
      var empty = document.createElement('div');
      empty.className = 'yt-empty';
      empty.textContent = 'Paste a YouTube link below.';
      stage.appendChild(empty);
    }
    $('ytTitle').textContent = 'Music & video';
    $('ytVol').disabled = false;
    $('ytMute').disabled = false;
  }

  function syncVolumeUi(vol, muted) {
    $('ytVol').value = vol;
    $('ytVolNum').textContent = muted ? 'muted' : vol + '%';
    $('ytMute').innerHTML = muted ? '&#128263;' : '&#128266;';
  }

  // ------------------------------------------------------- watching together
  /** Where the room's video should be right now, in seconds. */
  function expectedPos() {
    if (!shared || shared.empty) return 0;
    return shared.playing ? shared.pos + (now() - sharedAt) / 1000 : shared.pos;
  }

  function emitControl(action, pos, index) {
    if (!socket || !room) return;
    socket.emit('media:control', { action: action, pos: pos, index: index }, function (res) {
      if (res && !res.ok && res.error) note(res.error);
    });
  }

  var sameTrack = function (s) {
    return s.videoId === current.videoId && s.listId === current.listId &&
      (!s.listId || s.videoId || s.index === current.index);
  };

  /** Bring this screen in line with the room. */
  function applyShared() {
    if (!room || optedOut) return;
    if (!shared || shared.empty) {
      if (player || plain) stopAll();
      syncModeUi();
      return;
    }
    if (!isOpen()) showPanel();

    var at = expectedPos();
    var track = { videoId: shared.videoId, listId: shared.listId, index: shared.index };

    // Plain embeds cannot be steered, only rebuilt.
    if (apiState === 'failed') return mountPlain(track, at, shared.playing);

    if (!sameTrack(shared) || (!player && !plain)) return play(track, at, shared.playing);
    if (!ready()) return;      // onReady will catch up

    // Same video and playlist, but a different track in it.
    if (shared.listId && !shared.videoId && player.getPlaylistIndex &&
        player.getPlaylistIndex() !== shared.index) {
      settleUntil = now() + SETTLE;
      current.index = shared.index;
      player.playVideoAt(shared.index);
      return;
    }

    var state = player.getPlayerState();
    var t = player.getCurrentTime();
    settleUntil = now() + SETTLE;
    sample = null;
    if (Math.abs(t - at) > (shared.action === 'seek' ? 0.75 : DRIFT)) player.seekTo(at, true);
    if (shared.playing && state !== 1 && state !== 3) player.playVideo();
    if (!shared.playing && state !== 2 && state !== 5) player.pauseVideo();
  }

  /* Once a second: spot a seek made with YouTube's own scrubber, and nudge
   * this screen back into line if it has drifted (an ad, a slow connection,
   * a sleeping laptop). */
  setInterval(function () {
    if (!room || !shared || shared.empty || optedOut || !ready()) return;
    var state, t;
    try { state = player.getPlayerState(); t = player.getCurrentTime(); }
    catch (e) { return; }
    var wall = now();

    if (wall < settleUntil) { sample = null; return; }
    // Buffering or ended: keep the last good sample so a scrub that passes
    // through buffering is still caught when playback resumes.
    if (state !== 1 && state !== 2) return;

    // Since the last sample the video can have moved forward by at most the
    // time that passed (less if it stalled or paused). Landing outside that
    // window means someone dragged the scrubber on this screen.
    if (sample) {
      var most = (wall - sample.wall) / 1000;
      if (t < sample.t - (DRIFT + 0.5) || t > sample.t + most + DRIFT + 0.5) {
        sample = { t: t, wall: wall };
        emitControl('seek', t);
        return;
      }
    }
    sample = { t: t, wall: wall };

    if (shared.playing && state === 1 && Math.abs(t - expectedPos()) > DRIFT) {
      settleUntil = wall + SETTLE;
      sample = null;
      player.seekTo(expectedPos(), true);
    } else if (!shared.playing && state === 1) {
      settleUntil = wall + SETTLE;
      player.pauseVideo();
    }
  }, 1000);

  function describe(s) {
    if (!s.by || !s.action) return '';
    var verb = { load: 'started a video', play: 'pressed play', pause: 'paused',
      seek: 'skipped ahead or back', index: 'moved to the next track', stop: 'stopped the video',
      queue: 'added a video to the queue', unqueue: 'took a video out of the queue' }[s.action];
    return verb ? s.by + ' ' + verb + '.' : '';
  }

  function onMediaState(s) {
    if (!s) return;

    // Back on our own (left the table): keep whatever was playing, quietly.
    if (!s.room) {
      room = null;
      shared = null;
      optedOut = false;
      syncModeUi();
      return;
    }

    if (shared && s.room === room && typeof s.rev === 'number' && typeof shared.rev === 'number' &&
        s.rev < shared.rev) return;                       // arrived out of order

    var entering = s.room !== room;
    room = s.room;
    shared = s;
    sharedAt = now();

    // A brand-new link pulls back in anyone who had closed the window.
    if (s.action === 'load') optedOut = false;

    if (entering && s.empty && (player || plain) && (current.videoId || current.listId)) {
      // We walked in with our own music going. Everyone here should hear the
      // same thing, so it stops, with an offer to play it for the room.
      var mine = { videoId: current.videoId, listId: current.listId };
      stopAll();
      syncModeUi();
      noteAction('Your own track stopped because this room shares one player.', 'Play it for everyone',
        function () { loadForRoom(mine); });
      return;
    }

    applyShared();
    syncModeUi();
    if (!entering && !lastError) {
      var msg = describe(s);
      if (msg) note(msg);
    }
  }

  function loadForRoom(track) {
    if (!socket) return note('Sharing needs the game connection.');
    socket.emit('media:load', { videoId: track.videoId, listId: track.listId }, function (res) {
      if (!res || !res.ok) note((res && res.error) || 'Could not play that for everyone.');
    });
  }

  // ---------------------------------------------------------- drag & resize
  function dragBy(handle, onMove) {
    handle.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.yt-icon')) return;      // buttons are not handles
      handle.setPointerCapture(e.pointerId);
      var sx = e.clientX, sy = e.clientY;
      var start = panel.getBoundingClientRect();
      function move(ev) { onMove(ev.clientX - sx, ev.clientY - sy, start); }
      function up(ev) {
        handle.releasePointerCapture(ev.pointerId);
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        var r = panel.getBoundingClientRect();
        save({ box: { left: r.left, top: r.top, w: r.width, h: r.height } });
      }
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
      e.preventDefault();
    });
  }

  function placePanel(box) {
    if (!box) return;
    var w = Math.max(240, Math.min(box.w || 340, window.innerWidth - 16));
    var h = Math.max(180, Math.min(box.h || 300, window.innerHeight - 16));
    panel.style.width = w + 'px';
    panel.style.height = h + 'px';
    panel.style.left = Math.max(8, Math.min(box.left, window.innerWidth - w - 8)) + 'px';
    panel.style.top = Math.max(8, Math.min(box.top, window.innerHeight - 60)) + 'px';
    panel.style.right = 'auto';
    panel.style.bottom = 'auto';
  }

  // ------------------------------------------------------------------ wiring
  function showPanel() {
    panel.classList.remove('hidden');
    launcher.classList.add('is-open');
  }

  function openPanel() {
    showPanel();
    if (room) {
      // Reopening after closing it rejoins whatever the room is watching.
      optedOut = false;
      syncModeUi();
      if (shared && !shared.empty) return applyShared();
      if (!player && !plain && saved.videoId) {
        var last = { videoId: saved.videoId, listId: saved.listId };
        noteAction('Nothing is playing here.', 'Play your last track for everyone',
          function () { loadForRoom(last); });
      }
      return;
    }
    if (!player && !plain && (saved.videoId || saved.listId)) {
      if (saved.videoId) $('ytUrl').value = 'https://youtu.be/' + saved.videoId;
      play({ videoId: saved.videoId, listId: saved.listId }, saved.time || 0, true);
    }
  }

  function wire() {
    launcher.addEventListener('click', function () {
      if (isOpen()) { panel.classList.add('hidden'); launcher.classList.remove('is-open'); }
      else openPanel();
    });

    $('ytClose').addEventListener('click', function () {
      stopAll();
      if (room) optedOut = true;
      syncModeUi();
      panel.classList.add('hidden');
      launcher.classList.remove('is-open');
    });

    // minimising hides the video but leaves the audio running
    $('ytMin').addEventListener('click', function () {
      panel.classList.toggle('is-min');
      save({ min: panel.classList.contains('is-min') });
    });

    $('ytGo').addEventListener('click', submit);
    $('ytUrl').addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });

    function submit() {
      var parsed = parse($('ytUrl').value);
      if (!parsed) return note('That does not look like a YouTube link.');
      $('ytUrl').value = '';
      // In a room the server plays it for everyone, this screen included, so
      // nobody starts ahead of anyone else.
      if (room) return loadForRoom(parsed);
      play(parsed, 0, true);
    }

    $('ytQueueBtn').addEventListener('click', function () {
      var parsed = parse($('ytUrl').value);
      if (!parsed) return note('That does not look like a YouTube link.');
      if (!socket || !room) return note('The queue is for games and tables.');
      $('ytUrl').value = '';
      socket.emit('media:queue', { videoId: parsed.videoId, listId: parsed.listId }, function (res) {
        if (!res || !res.ok) note((res && res.error) || 'Could not queue that.');
      });
    });

    $('ytSkip').addEventListener('click', function () {
      if (!socket || !room) return;
      socket.emit('media:next', {}, function (res) {
        if (res && !res.ok && res.error) note(res.error);
      });
    });

    $('ytStop').addEventListener('click', function () {
      if (!socket || !room) return;
      socket.emit('media:stop', null, function () {});
    });

    $('ytVol').addEventListener('input', function () {
      var v = Number($('ytVol').value);
      save({ volume: v, muted: false });
      if (ready()) { player.unMute(); player.setVolume(v); }
      syncVolumeUi(v, false);
    });

    $('ytMute').addEventListener('click', function () {
      var next = !volumePref().muted;
      if (ready()) { if (next) player.mute(); else player.unMute(); }
      save({ muted: next });
      syncVolumeUi(Number($('ytVol').value), next);
    });

    dragBy($('ytHead'), function (dx, dy, start) {
      panel.style.left = Math.max(0, start.left + dx) + 'px';
      panel.style.top = Math.max(0, start.top + dy) + 'px';
      panel.style.right = 'auto';
      panel.style.bottom = 'auto';
    });
    dragBy($('ytResize'), function (dx, dy, start) {
      panel.style.width = Math.max(240, start.width + dx) + 'px';
      panel.style.height = Math.max(160, start.height + dy) + 'px';
    });

    // ---- watching together ------------------------------------------------
    socket = window.GameSocket || null;
    if (socket) {
      socket.on('media:state', onMediaState);
      socket.on('media:title', function (m) {
        if (shared && m && m.rev === shared.rev) shared.title = m.title;
      });
      // The room's state may have been sent before this script was listening.
      var ask = function () { socket.emit('media:sync', null, onMediaState); };
      if (socket.connected) ask();
      socket.on('connect', function () { setTimeout(ask, 500); });
    }
  }

  function mount() {
    document.body.appendChild(launcher);
    document.body.appendChild(panel);
    wire();
    placePanel(saved.box);
    if (saved.min) panel.classList.add('is-min');
    var pref = volumePref();
    syncVolumeUi(pref.volume, pref.muted);
    syncModeUi();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }
})();
