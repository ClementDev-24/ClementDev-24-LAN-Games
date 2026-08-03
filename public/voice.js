/* In-game voice chat: a small WebRTC mesh between the players in a room.
 *
 * Media is peer to peer; the server only relays signalling. Microphone access
 * needs a secure context (HTTPS, or localhost), so the UI checks that first and
 * explains itself rather than failing silently.
 */
var Voice = (function () {
  'use strict';

  var ICE = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ];

  var socket = null;
  var localStream = null;
  var peers = {};        // socketId -> { pc, audio, name, analyser, speaking }
  var joined = false;
  var muted = false;
  var roster = [];
  var els = {};
  var meterTimer = null;

  var supported = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia &&
                     window.RTCPeerConnection);

  function why() {
    if (!window.isSecureContext) {
      return 'Voice needs HTTPS. Open this site over https:// (or on localhost) to use the microphone.';
    }
    if (!supported) return 'This browser does not support voice calls.';
    return null;
  }

  // ------------------------------------------------------------------ UI
  function build(container) {
    container.textContent = '';
    container.className = 'voice-bar';

    els.joinBtn = document.createElement('button');
    els.joinBtn.className = 'btn btn-small';
    els.joinBtn.textContent = '🎙 Join voice';
    els.joinBtn.addEventListener('click', function () { joined ? hangUp() : join(); });

    els.muteBtn = document.createElement('button');
    els.muteBtn.className = 'btn btn-small hidden';
    els.muteBtn.textContent = '🔇 Mute';
    els.muteBtn.addEventListener('click', toggleMute);

    els.status = document.createElement('span');
    els.status.className = 'voice-status';

    els.roster = document.createElement('div');
    els.roster.className = 'voice-roster';

    container.appendChild(els.joinBtn);
    container.appendChild(els.muteBtn);
    container.appendChild(els.status);
    container.appendChild(els.roster);

    var blocked = why();
    if (blocked) {
      els.joinBtn.disabled = true;
      els.status.textContent = blocked;
      els.status.classList.add('voice-warn');
    }
    renderRoster();
  }

  function renderRoster() {
    if (!els.roster) return;
    els.roster.textContent = '';
    if (!roster.length) {
      els.roster.textContent = joined ? '' : 'Nobody on the call yet.';
      return;
    }
    roster.forEach(function (p) {
      var chip = document.createElement('span');
      chip.className = 'voice-chip' + (p.muted ? ' is-muted' : '');
      chip.dataset.peer = p.id;

      var dot = document.createElement('span');
      dot.className = 'voice-dot';

      var name = document.createElement('span');
      name.textContent = p.name + (p.muted ? ' (muted)' : '');

      chip.appendChild(dot);
      chip.appendChild(name);
      els.roster.appendChild(chip);
    });
  }

  /* Status is kept as state, not read back off the DOM: pages that show the
   * call in the message panel have no voice bar to write it into. */
  var statusText = '';
  function setStatus(text, warn) {
    statusText = text || '';
    if (!els.status) return;
    els.status.textContent = statusText;
    els.status.classList.toggle('voice-warn', !!warn);
  }

  // -------------------------------------------------------------- joining
  function join(done) {
    var finish = typeof done === 'function' ? done : function () {};
    var blocked = why();
    if (blocked) { setStatus(blocked, true); return finish(new Error(blocked)); }

    setStatus('Asking for the microphone…');
    emitState();
    navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false
    }).then(function (stream) {
      localStream = stream;
      socket.emit('rtc:join', {}, function (res) {
        if (!res || !res.ok) {
          stopLocal();
          var msg = (res && res.error) || 'Could not join the call.';
          setStatus(msg, true);
          emitState();
          return finish(new Error(msg));
        }
        joined = true;
        if (els.joinBtn) {
          els.joinBtn.textContent = '📴 Leave voice';
          els.joinBtn.classList.add('btn-danger');
        }
        if (els.muteBtn) els.muteBtn.classList.remove('hidden');
        setStatus(res.peers.length ? 'Connecting…' : 'Waiting for them to answer…');
        // we joined last, so we make the offers
        res.peers.forEach(function (p) { createPeer(p.id, p.name, true); });
        startMeter();
        if (window.Sfx) Sfx.play('join');
        emitState();
        finish(null);
      });
    }).catch(function (err) {
      var msg = err.name === 'NotAllowedError'
        ? 'Microphone permission was denied.'
        : 'No microphone available (' + err.name + ').';
      setStatus(msg, true);
      emitState();
      finish(new Error(msg));
    });
  }

  function hangUp() {
    // if we were still ringing somebody, stop their phone too
    if (activeRoom && !joined) socket.emit('call:cancel', { roomId: activeRoom });
    socket.emit('rtc:leave');
    Object.keys(peers).forEach(closePeer);
    stopLocal();
    joined = false;
    muted = false;
    activeRoom = null;
    roster = [];
    if (els.joinBtn) {
      els.joinBtn.textContent = '🎙 Join voice';
      els.joinBtn.classList.remove('btn-danger');
    }
    if (els.muteBtn) {
      els.muteBtn.classList.add('hidden');
      els.muteBtn.textContent = '🔇 Mute';
    }
    setStatus('');
    renderRoster();
    stopMeter();
    if (window.Sfx) Sfx.play('leave');
    emitState();
  }

  function stopLocal() {
    if (localStream) localStream.getTracks().forEach(function (t) { t.stop(); });
    localStream = null;
  }

  function toggleMute() {
    if (!localStream) return;
    muted = !muted;
    localStream.getAudioTracks().forEach(function (t) { t.enabled = !muted; });
    if (els.muteBtn) {
      els.muteBtn.textContent = muted ? '🎤 Unmute' : '🔇 Mute';
      els.muteBtn.classList.toggle('btn-danger', muted);
    }
    socket.emit('rtc:state', { muted: muted });
    emitState();
  }

  // ---------------------------------------------------------------- mesh
  function createPeer(id, name, initiator) {
    if (peers[id]) return peers[id];

    var pc = new RTCPeerConnection({ iceServers: ICE });
    var audio = document.createElement('audio');
    audio.autoplay = true;
    audio.dataset.peer = id;
    document.body.appendChild(audio);

    var entry = { pc: pc, audio: audio, name: name };
    peers[id] = entry;

    if (localStream) {
      localStream.getTracks().forEach(function (t) { pc.addTrack(t, localStream); });
    }

    pc.onicecandidate = function (e) {
      if (e.candidate) socket.emit('rtc:signal', { to: id, data: { candidate: e.candidate } });
    };

    pc.ontrack = function (e) {
      audio.srcObject = e.streams[0];
      entry.remoteStream = e.streams[0];
      watchLevel(entry, e.streams[0]);
      setStatus('');
    };

    pc.onconnectionstatechange = function () {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') closePeer(id);
    };

    if (initiator) {
      pc.createOffer()
        .then(function (offer) { return pc.setLocalDescription(offer); })
        .then(function () { socket.emit('rtc:signal', { to: id, data: { sdp: pc.localDescription } }); })
        .catch(function (err) { console.warn('[voice] offer failed', err); });
    }
    return entry;
  }

  function closePeer(id) {
    var entry = peers[id];
    if (!entry) return;
    try { entry.pc.close(); } catch (e) { /* already gone */ }
    if (entry.audio && entry.audio.parentNode) entry.audio.parentNode.removeChild(entry.audio);
    delete peers[id];
  }

  /** Light up a caller's chip while they are actually speaking. */
  function watchLevel(entry, stream) {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      entry.actx = entry.actx || new AC();
      var src = entry.actx.createMediaStreamSource(stream);
      var analyser = entry.actx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      entry.analyser = analyser;
      entry.buffer = new Uint8Array(analyser.frequencyBinCount);
    } catch (err) { /* level meters are cosmetic */ }
  }

  function startMeter() {
    stopMeter();
    meterTimer = setInterval(function () {
      Object.keys(peers).forEach(function (id) {
        var entry = peers[id];
        if (!entry.analyser) return;
        entry.analyser.getByteFrequencyData(entry.buffer);
        var sum = 0;
        for (var i = 0; i < entry.buffer.length; i++) sum += entry.buffer[i];
        var speaking = (sum / entry.buffer.length) > 12;
        var chip = els.roster && els.roster.querySelector('[data-peer="' + id + '"]');
        if (chip) chip.classList.toggle('is-speaking', speaking);
      });
    }, 200);
  }

  function stopMeter() {
    if (meterTimer) clearInterval(meterTimer);
    meterTimer = null;
  }

  // -------------------------------------------------- calls started from a DM
  var listeners = [];
  var incoming = null;      // an invitation waiting to be answered
  var activeRoom = null;    // the invited room we are in or ringing

  /* Any UI can follow the call without owning it, which is what lets the
   * in-game bar and the message panel show the same call. */
  function emitState() {
    var snap = {
      joined: joined,
      muted: muted,
      roster: roster.slice(),
      status: statusText,
      incoming: incoming,
      roomId: activeRoom,
      ringing: !!activeRoom && joined && roster.length < 2
    };
    listeners.forEach(function (fn) { try { fn(snap); } catch (e) { /* one bad listener */ } });
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return function () {};
    listeners.push(fn);
    fn({
      joined: joined, muted: muted, roster: roster.slice(),
      status: statusText, incoming: incoming, roomId: activeRoom, ringing: false
    });
    return function () { listeners = listeners.filter(function (f) { return f !== fn; }); };
  }

  /** Ring one person, or several for a group call. */
  function startCall(userIds) {
    var ids = Array.isArray(userIds) ? userIds : [userIds];
    return new Promise(function (resolve, reject) {
      var blocked = why();
      if (blocked) return reject(new Error(blocked));
      if (joined) return reject(new Error('You are already on a call.'));

      socket.emit('call:start', { to: ids }, function (res) {
        if (!res || !res.ok) return reject(new Error((res && res.error) || 'Could not start the call.'));
        activeRoom = res.roomId;
        setStatus(res.ringing ? 'Ringing…' : 'Nobody there is online.');
        join(function (err) {
          if (err) { activeRoom = null; return reject(err); }
          resolve(res);
        });
      });
    });
  }

  function accept(roomId) {
    return new Promise(function (resolve, reject) {
      var blocked = why();
      if (blocked) return reject(new Error(blocked));
      socket.emit('call:accept', { roomId: roomId }, function (res) {
        if (!res || !res.ok) {
          incoming = null; emitState();
          return reject(new Error((res && res.error) || 'That call has already ended.'));
        }
        incoming = null;
        activeRoom = roomId;
        join(function (err) { err ? reject(err) : resolve(res); });
      });
    });
  }

  function decline(roomId) {
    socket.emit('call:decline', { roomId: roomId });
    if (incoming && incoming.roomId === roomId) incoming = null;
    emitState();
  }

  /** Add someone to a call already in progress. */
  function inviteMore(userIds) {
    var ids = Array.isArray(userIds) ? userIds : [userIds];
    return new Promise(function (resolve, reject) {
      if (!joined || !activeRoom) return reject(new Error('You are not on a call.'));
      socket.emit('call:invite', { roomId: activeRoom, to: ids }, function (res) {
        if (!res || !res.ok) return reject(new Error((res && res.error) || 'Could not invite them.'));
        resolve(res);
      });
    });
  }

  // ----------------------------------------------------------- signalling
  function wire() {
    socket.on('call:incoming', function (p) {
      if (joined && activeRoom === p.roomId) return;   // already here
      incoming = p;
      emitState();
      if (window.Sfx) { try { Sfx.play('chat'); } catch (e) { /* no sound */ } }
    });

    socket.on('call:cancelled', function (p) {
      if (incoming && incoming.roomId === p.roomId) { incoming = null; emitState(); }
    });

    socket.on('call:declined', function (p) {
      setStatus(p.name + ' declined the call.');
      emitState();
    });

    socket.on('call:accepted', function (p) {
      setStatus(p.name + ' is joining…');
      emitState();
    });

    socket.on('rtc:peer-joined', function (p) {
      // they will send us an offer; just be ready to receive it
      if (joined) setStatus(p.name + ' joined the call.');
    });

    socket.on('rtc:signal', function ({ from, data }) {
      if (!joined) return;
      var entry = peers[from] || createPeer(from, 'Player', false);
      var pc = entry.pc;

      if (data.sdp) {
        pc.setRemoteDescription(new RTCSessionDescription(data.sdp))
          .then(function () {
            if (data.sdp.type !== 'offer') return null;
            return pc.createAnswer()
              .then(function (answer) { return pc.setLocalDescription(answer); })
              .then(function () { socket.emit('rtc:signal', { to: from, data: { sdp: pc.localDescription } }); });
          })
          .catch(function (err) { console.warn('[voice] sdp failed', err); });
      } else if (data.candidate) {
        pc.addIceCandidate(new RTCIceCandidate(data.candidate))
          .catch(function (err) { console.warn('[voice] ice failed', err); });
      }
    });

    socket.on('rtc:peer-left', function ({ id }) { closePeer(id); });

    socket.on('rtc:roster', function (payload) {
      roster = payload.roster || [];
      renderRoster();
      if (joined && roster.length > 1) setStatus('');
      emitState();
    });
  }

  /** Call with the shared socket and the bar's container. Safe to call again
      when re-entering a room; socket handlers are only wired once. */
  var wired = false;

  /** Wire the signalling without building any UI — for pages with no game. */
  function attach(sock) {
    socket = sock;
    if (!wired) { wire(); wired = true; }
  }

  function init(sock, container) {
    attach(sock);
    build(container);
  }

  /** Leaving a room must also drop the call. */
  function reset() {
    if (joined) hangUp();
    roster = [];
    renderRoster();
    emitState();
  }

  return {
    init: init, attach: attach, reset: reset,
    isJoined: function () { return joined; },
    blockedReason: why,
    subscribe: subscribe,
    startCall: startCall, accept: accept, decline: decline,
    inviteMore: inviteMore, hangUp: hangUp, toggleMute: toggleMute
  };
})();
