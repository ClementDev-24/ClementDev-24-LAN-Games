/* Picture-in-Picture: keep playing in a small always-on-top window while you
 * work in another app.
 *
 * Primary path is the Document Picture-in-Picture API, which hosts real DOM in
 * a floating window. The live board nodes are *moved* into it rather than
 * copied, so every existing click handler, socket update and render keeps
 * working untouched — it is the same elements in the same JS context.
 *
 * Browsers without that API (Firefox, Safari today) get a compact popup window
 * instead: a normal window running the page in `?compact=1` mode. It cannot
 * float on top, but it is small and independent.
 */
var PiP = (function () {
  'use strict';

  var supported = 'documentPictureInPicture' in window;
  var pipWindow = null;
  var moved = [];        // { node, parent, next } so everything goes back exactly
  var placeholder = null;
  var onCloseCb = null;

  /** Clone the page's styles into the PiP document — it starts with none. */
  function copyStyles(target) {
    Array.prototype.forEach.call(
      document.querySelectorAll('link[rel="stylesheet"], style'),
      function (node) { target.document.head.appendChild(node.cloneNode(true)); }
    );
    // The interface colour theme lives on <html>; the floating window is a
    // separate document and starts without it.
    if (document.documentElement.dataset.uiTheme) {
      target.document.documentElement.dataset.uiTheme = document.documentElement.dataset.uiTheme;
    }
    // Themes are driven by data attributes on <body>, so carry those across.
    ['pieceTheme', 'boardTheme', 'coords', 'hints'].forEach(function (key) {
      if (document.body.dataset[key] !== undefined) {
        target.document.body.dataset[key] = document.body.dataset[key];
      }
    });
  }

  function remember(node) {
    moved.push({ node: node, parent: node.parentNode, next: node.nextSibling });
  }

  function restore() {
    moved.forEach(function (m) {
      if (m.next && m.next.parentNode === m.parent) m.parent.insertBefore(m.node, m.next);
      else m.parent.appendChild(m.node);
    });
    moved = [];
    if (placeholder && placeholder.parentNode) placeholder.parentNode.removeChild(placeholder);
    placeholder = null;
    pipWindow = null;
    if (onCloseCb) { var cb = onCloseCb; onCloseCb = null; cb(); }
  }

  /**
   * open({ nodes, anchor, width, height, title, onClose })
   *   nodes  - elements to move into the floating window, in order
   *   anchor - element that gets the "playing in PiP" placeholder
   */
  function open(opts) {
    if (!supported) return Promise.reject(new Error('unsupported'));
    if (pipWindow) { pipWindow.focus(); return Promise.resolve(pipWindow); }

    return window.documentPictureInPicture.requestWindow({
      width: opts.width || 380,
      height: opts.height || 560,
      disallowReturnToOpener: false
    }).then(function (win) {
      pipWindow = win;
      copyStyles(win);
      win.document.body.classList.add('pip-body');
      win.document.title = opts.title || 'Archon Gaming';

      var wrap = win.document.createElement('div');
      wrap.className = 'pip-wrap';
      win.document.body.appendChild(wrap);

      (opts.nodes || []).forEach(function (node) {
        if (!node) return;
        remember(node);
        wrap.appendChild(node);
      });

      if (opts.anchor) {
        placeholder = document.createElement('div');
        placeholder.className = 'pip-placeholder';
        var msg = document.createElement('p');
        msg.textContent = 'Playing in the Picture-in-Picture window.';
        var back = document.createElement('button');
        back.className = 'btn btn-small';
        back.textContent = 'Bring it back';
        back.addEventListener('click', close);
        placeholder.appendChild(msg);
        placeholder.appendChild(back);
        opts.anchor.appendChild(placeholder);
      }

      onCloseCb = opts.onClose || null;
      win.addEventListener('pagehide', restore);
      return win;
    });
  }

  function close() {
    if (pipWindow) pipWindow.close();   // pagehide fires and restores the DOM
  }

  /** Fallback: a small ordinary window running the page in compact mode. */
  function openPopup() {
    var url = location.pathname + '?compact=1' + location.hash;
    var win = window.open(url, 'archon_pip', 'width=420,height=620,popup=yes');
    if (win) win.focus();
    return win;
  }

  return {
    supported: supported,
    open: open,
    close: close,
    openPopup: openPopup,
    isOpen: function () { return !!pipWindow; },
    /* Moved nodes leave the main document, so lookups must be able to reach
       into the PiP document too. Pages use these instead of document.*  */
    doc: function () { return pipWindow ? pipWindow.document : null; },
    byId: function (id) {
      return document.getElementById(id) ||
        (pipWindow ? pipWindow.document.getElementById(id) : null);
    },
    query: function (sel) {
      return document.querySelector(sel) ||
        (pipWindow ? pipWindow.document.querySelector(sel) : null);
    }
  };
})();
