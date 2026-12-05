/* The colour theme for the whole interface.

   Loaded synchronously in <head> on every page, before the stylesheets paint,
   so a chosen theme is on <html> from the first frame and there is no flash
   of the default one. The palettes themselves live in style.css, keyed on
   html[data-ui-theme]; this file only decides which one is switched on.

   The choice is kept in localStorage under the same 'chess_settings' object
   the board themes use, and saved to the account by the settings page, so it
   follows the user to another device the first time the lobby loads there. */
var ArchonTheme = (function () {
  'use strict';

  // swatch = [page, surface, primary, accent], used by the settings picker.
  var THEMES = [
    { id: 'midnight', name: 'Midnight', blurb: 'Deep navy with a yellow lead.',        swatch: ['#141a33', '#232c54', '#ffd23f', '#6fd3ff'] },
    { id: 'chalk',    name: 'Chalk',    blurb: 'Bright and light, cobalt on white.',   swatch: ['#e6ecf5', '#ffffff', '#2f5bea', '#ffc93c'] },
    { id: 'forest',   name: 'Forest',   blurb: 'Dark green with amber and coral.',     swatch: ['#0f2a20', '#1a4032', '#f4b740', '#ff8a5c'] },
    { id: 'oak',      name: 'Oak',      blurb: 'The wooden table: oak, baize, brass.', swatch: ['#241a12', '#3a2a1c', '#c6a052', '#4f9c6b'] },
    { id: 'candy',    name: 'Candy',    blurb: 'Light pink with raspberry and teal.',  swatch: ['#ffe3ec', '#fff8fb', '#e23d80', '#19b5a5'] },
    { id: 'arcade',   name: 'Arcade',   blurb: 'Violet night, magenta and cyan.',      swatch: ['#120a24', '#221541', '#ff4fa3', '#3de8e0'] },
    { id: 'contrast', name: 'Contrast', blurb: 'Black and white, maximum legibility.', swatch: ['#000000', '#141414', '#ffe600', '#00e5ff'] }
  ];
  var KEY = 'chess_settings';

  function known(id) {
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return true;
    return false;
  }

  /** With nothing chosen yet, follow the device: light OS, light theme. */
  function fallback() {
    try {
      if (window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches) return 'chalk';
    } catch (e) { /* older browsers: fall through */ }
    return 'midnight';
  }

  function stored() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY) || '{}');
      return known(s.uiTheme) ? s.uiTheme : null;
    } catch (e) { return null; }
  }

  function current() { return document.documentElement.dataset.uiTheme; }

  /** Switch theme. `remember` false is for adopting the account's saved value. */
  function set(id, remember) {
    if (!known(id)) id = fallback();
    var changed = current() !== id;
    document.documentElement.dataset.uiTheme = id;
    if (remember !== false) {
      try {
        var s = JSON.parse(localStorage.getItem(KEY) || '{}');
        s.uiTheme = id;
        localStorage.setItem(KEY, JSON.stringify(s));
      } catch (e) { /* private window: the theme still applies for this page */ }
    }
    // The 3D boards read their colours from the theme, so they need telling.
    if (changed) {
      try { window.dispatchEvent(new CustomEvent('archon:theme', { detail: { id: id } })); }
      catch (e) { /* no CustomEvent constructor: nothing is listening that old */ }
    }
    return id;
  }

  /** Read one of the theme's colours, for canvas and WebGL code. */
  function colour(name, fallbackValue) {
    try {
      var v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      return v || fallbackValue;
    } catch (e) { return fallbackValue; }
  }

  set(stored() || fallback(), false);

  return { THEMES: THEMES, known: known, current: current, set: set, colour: colour };
})();
