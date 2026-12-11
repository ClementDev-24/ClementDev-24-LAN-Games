/* Game sound effects, synthesised with the Web Audio API.
 *
 * Everything is generated at runtime — no audio files to download, so this
 * works offline and adds nothing to page weight. Browsers block audio until
 * the user interacts with the page, so the context is created lazily and
 * resumed on the first gesture.
 */
var Sfx = (function () {
  'use strict';

  var ctx = null;
  var master = null;
  var enabled = true;
  var unlocked = false;

  function context() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  // Browsers require a gesture before audio may start.
  ['pointerdown', 'keydown'].forEach(function (ev) {
    window.addEventListener(ev, function once() {
      unlocked = true;
      context();
      window.removeEventListener(ev, once);
    }, { once: true });
  });

  /** A single shaped oscillator note. */
  function tone(opts) {
    var c = context();
    if (!c) return;
    var osc = c.createOscillator();
    var gain = c.createGain();
    var t0 = c.currentTime + (opts.delay || 0);
    var dur = opts.duration || 0.12;

    osc.type = opts.type || 'sine';
    osc.frequency.setValueAtTime(opts.freq, t0);
    if (opts.slideTo) osc.frequency.exponentialRampToValueAtTime(opts.slideTo, t0 + dur);

    var peak = opts.gain === undefined ? 0.3 : opts.gain;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(0.012, dur / 3));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  /** Filtered white noise — used for dice rattles and card swishes. */
  function noise(opts) {
    var c = context();
    if (!c) return;
    var dur = opts.duration || 0.15;
    var frames = Math.floor(c.sampleRate * dur);
    var buffer = c.createBuffer(1, frames, c.sampleRate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < frames; i++) {
      // fade the noise out so it does not click at the end
      data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
    }
    var src = c.createBufferSource();
    src.buffer = buffer;

    var filter = c.createBiquadFilter();
    filter.type = opts.filter || 'bandpass';
    filter.frequency.value = opts.freq || 1200;
    filter.Q.value = opts.q || 1;

    var gain = c.createGain();
    var t0 = c.currentTime + (opts.delay || 0);
    gain.gain.setValueAtTime(opts.gain === undefined ? 0.25 : opts.gain, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  var SOUNDS = {
    // --- chess ---
    move:    function () { tone({ freq: 320, type: 'triangle', duration: 0.07, gain: 0.28 }); },
    capture: function () {
      tone({ freq: 180, type: 'square', duration: 0.1, gain: 0.22 });
      noise({ freq: 800, duration: 0.09, gain: 0.18 });
    },
    check:   function () {
      tone({ freq: 660, type: 'square', duration: 0.09, gain: 0.2 });
      tone({ freq: 880, type: 'square', duration: 0.12, gain: 0.2, delay: 0.1 });
    },
    castle:  function () {
      tone({ freq: 300, type: 'triangle', duration: 0.07 });
      tone({ freq: 380, type: 'triangle', duration: 0.08, delay: 0.08 });
    },

    // --- dice games ---
    dice: function () {
      noise({ freq: 2200, duration: 0.1, gain: 0.22, q: 2 });
      noise({ freq: 1500, duration: 0.09, gain: 0.2, q: 2, delay: 0.1 });
      noise({ freq: 900, duration: 0.12, gain: 0.24, q: 2, delay: 0.19 });
    },
    hop:    function () { tone({ freq: 420, slideTo: 620, type: 'sine', duration: 0.09, gain: 0.22 }); },
    ladder: function () {
      [0, 1, 2, 3].forEach(function (i) {
        tone({ freq: 440 * Math.pow(1.18, i), type: 'sine', duration: 0.08, gain: 0.2, delay: i * 0.05 });
      });
    },
    snake: function () {
      tone({ freq: 700, slideTo: 160, type: 'sawtooth', duration: 0.45, gain: 0.2 });
    },
    capturedToken: function () {
      tone({ freq: 520, slideTo: 140, type: 'square', duration: 0.28, gain: 0.2 });
    },

    // --- cards ---
    card:  function () { noise({ freq: 3000, duration: 0.09, gain: 0.16, filter: 'highpass' }); },
    draw:  function () { noise({ freq: 1800, duration: 0.13, gain: 0.14, filter: 'highpass' }); },
    wild:  function () {
      [523, 659, 784].forEach(function (f, i) {
        tone({ freq: f, type: 'triangle', duration: 0.12, gain: 0.18, delay: i * 0.05 });
      });
    },
    uno: function () {
      tone({ freq: 880, type: 'square', duration: 0.1, gain: 0.22 });
      tone({ freq: 1174, type: 'square', duration: 0.16, gain: 0.22, delay: 0.11 });
    },

    // --- sport and arena games ---
    putt:  function () { tone({ freq: 1250, type: 'sine', duration: 0.05, gain: 0.2 }); noise({ freq: 2600, duration: 0.04, gain: 0.08, filter: 'highpass' }); },
    cup:   function () {
      [1180, 980, 1320].forEach(function (f, i) { tone({ freq: f, type: 'triangle', duration: 0.07, gain: 0.16, delay: i * 0.07 }); });
      tone({ freq: 220, slideTo: 140, type: 'sine', duration: 0.18, gain: 0.2, delay: 0.2 });
    },
    splash: function () { noise({ freq: 700, duration: 0.35, gain: 0.26, q: 0.7 }); noise({ freq: 2400, duration: 0.2, gain: 0.1, delay: 0.05, filter: 'highpass' }); },
    bump:  function () { tone({ freq: 520, slideTo: 760, type: 'square', duration: 0.07, gain: 0.12 }); },
    clack: function () { noise({ freq: 1400, duration: 0.07, gain: 0.32, q: 3 }); tone({ freq: 180, type: 'sine', duration: 0.08, gain: 0.2 }); },
    gulp:  function () { tone({ freq: 420, slideTo: 120, type: 'sine', duration: 0.22, gain: 0.26 }); },
    pop:   function () { tone({ freq: 300, slideTo: 900, type: 'sine', duration: 0.09, gain: 0.2 }); },
    stone: function () { noise({ freq: 3200, duration: 0.035, gain: 0.3, q: 4 }); tone({ freq: 880, type: 'triangle', duration: 0.05, gain: 0.12 }); },

    // --- general ---
    turn:  function () { tone({ freq: 740, type: 'sine', duration: 0.14, gain: 0.22 }); },
    join:  function () {
      tone({ freq: 523, type: 'sine', duration: 0.1, gain: 0.18 });
      tone({ freq: 784, type: 'sine', duration: 0.14, gain: 0.18, delay: 0.09 });
    },
    leave: function () {
      tone({ freq: 620, type: 'sine', duration: 0.1, gain: 0.16 });
      tone({ freq: 420, type: 'sine', duration: 0.14, gain: 0.16, delay: 0.09 });
    },
    chat:  function () { tone({ freq: 980, type: 'sine', duration: 0.07, gain: 0.16 }); },
    error: function () { tone({ freq: 160, type: 'sawtooth', duration: 0.18, gain: 0.18 }); },
    win: function () {
      [523, 659, 784, 1047].forEach(function (f, i) {
        tone({ freq: f, type: 'triangle', duration: 0.22, gain: 0.24, delay: i * 0.11 });
      });
    },
    lose: function () {
      [523, 440, 349, 262].forEach(function (f, i) {
        tone({ freq: f, type: 'triangle', duration: 0.24, gain: 0.2, delay: i * 0.12 });
      });
    }
  };

  function play(name) {
    if (!enabled) return;
    var fn = SOUNDS[name];
    if (!fn) return;
    try { fn(); } catch (err) { /* audio is never worth breaking a page over */ }
  }

  return {
    play: play,
    setEnabled: function (on) { enabled = !!on; },
    isEnabled: function () { return enabled; },
    isUnlocked: function () { return unlocked; },
    names: Object.keys(SOUNDS)
  };
})();
