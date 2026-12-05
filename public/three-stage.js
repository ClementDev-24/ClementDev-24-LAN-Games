/* three-stage.js — the shared 3D harness every game renderer sits on.
 *
 * One of these owns a canvas inside a host element: scene, camera, orbit
 * controls, studio lighting, shadows, a render loop and click picking. The game
 * renderers (chess3d.js, table3d.js) only build meshes and ask the stage to
 * draw them, so lighting and interaction behave identically across all five
 * games.
 *
 * Loaded as a module so it can import three; publishes `window.ThreeStage` and
 * fires `three-stage-ready` on window, because the game scripts that consume it
 * are classic scripts and therefore run before any module does.
 */
import * as THREE from './vendor/three.module.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';

/* One WebGL probe for the whole page. Creating a context is not free and a
 * failure here is permanent, so the renderers can cache the answer and fall
 * back to the 2D board without retrying. */
let webglOK = null;
function supported() {
  if (webglOK !== null) return webglOK;
  try {
    const c = document.createElement('canvas');
    webglOK = !!(window.WebGLRenderingContext &&
      (c.getContext('webgl2') || c.getContext('webgl')));
  } catch (e) {
    webglOK = false;
  }
  return webglOK;
}

/* A shared environment map. Image-based lighting is most of what separates
 * "plastic toy" from "photographed object", and generating it is expensive, so
 * every stage on the page borrows the same one. */
let envRT = null;
function environment(renderer) {
  if (!envRT) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    pmrem.dispose();
  }
  return envRT.texture;
}

/* Machines without a usable GPU fall back to a software rasteriser
 * (SwiftShader, llvmpipe), where shadow maps and a 2x pixel ratio cost whole
 * seconds a frame. Detect that once and render something plainer rather than
 * something unusable. */
let tierCache = null;
function tier(renderer) {
  if (tierCache) return tierCache;
  let name = '';
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) name = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
  } catch (e) { /* the extension is optional; assume a real GPU */ }
  tierCache = /swiftshader|software|llvmpipe|basic render|microsoft basic/i.test(name)
    ? 'low' : 'high';
  return tierCache;
}

const EASE = {
  out: (t) => 1 - Math.pow(1 - t, 3),
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  back: (t) => {
    const c = 1.70158 + 1;
    return 1 + c * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2);
  }
};

class Stage {
  constructor(host, opts = {}) {
    const o = Object.assign({
      fov: 38,
      near: 0.1,
      far: 200,
      target: new THREE.Vector3(0, 0, 0),
      position: new THREE.Vector3(0, 11, 11),
      minDistance: 6,
      maxDistance: 30,
      maxPolarAngle: Math.PI / 2.08,   // never let the camera go under the table
      minPolarAngle: 0.18,
      background: 0x10131a,
      shadowRadius: 14,
      exposure: 1.0,
      enablePan: false
    }, opts);

    this.host = host;
    this.opts = o;
    this.clock = new THREE.Clock();
    this.ticks = [];
    this.tweens = [];
    this.pickables = [];
    this.pickCb = null;
    this.hoverCb = null;
    this.disposed = false;
    this.running = false;
    /* Render on demand. A board sits still most of the time, so a permanent
     * 60fps loop burns a laptop battery to redraw an identical image. Anything
     * that changes the picture sets this flag. */
    this.dirty = true;
    // Rolling cost of the first few draws, used to downgrade quality on a
    // machine that cannot keep up. The renderer string is not always exposed,
    // so measuring is more reliable than asking.
    this._frames = 0;
    this._cost = 0;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance'
    });
    /* Start cheap, then upgrade. Measuring after drawing a full-quality frame
     * is too late: on a software rasteriser that first frame alone can take
     * tens of seconds and freeze the tab, which is exactly the case this is
     * meant to protect against. So the first frame is always plain, and
     * shadows and pixel ratio are turned up only once one has proven fast. */
    this.tier = 'low';
    this.canUpgrade = tier(this.renderer) !== 'low';
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = o.exposure;
    this.renderer.shadowMap.enabled = false;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    this.renderer.domElement.style.outline = 'none';
    host.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    if (o.background !== null) this.scene.background = new THREE.Color(o.background);
    /* The environment map is the other thing that can freeze a slow machine:
     * generating it convolves a cubemap through a mip chain before a single
     * frame is drawn. It is attached by _upgrade(), once a plain frame has
     * shown the renderer is quick enough to afford it. */

    this.camera = new THREE.PerspectiveCamera(o.fov, 1, o.near, o.far);
    this.camera.position.copy(o.position);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(o.target);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.enablePan = o.enablePan;
    this.controls.minDistance = o.minDistance;
    this.controls.maxDistance = o.maxDistance;
    this.controls.maxPolarAngle = o.maxPolarAngle;
    this.controls.minPolarAngle = o.minPolarAngle;
    this.controls.rotateSpeed = 0.75;
    this.controls.addEventListener('change', () => { this.dirty = true; });
    this.controls.update();

    this._lights(o);

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this._bindPointer();

    /* Track the host's real box rather than the window's: the board shares a
     * CSS grid with the side panels, so it resizes when the panels do and not
     * only when the window does. */
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();

    this._loop = this._loop.bind(this);
    this.start();
  }

  _lights(o) {
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.35));
    /* Stands in for the environment map until (and if) that arrives, so the
     * plain-quality picture still has sky-above/ground-below shading rather
     * than looking flat. */
    // The sky colour comes from the interface colour theme, so a scene in a
    // warm theme is lit warm and one in a cool theme cool.
    let sky = 0xdfe9ff;
    try { sky = (window.ArchonTheme && window.ArchonTheme.colour('--stage-light', '')) || sky; } catch (e) { /* keep the default */ }
    this.hemi = new THREE.HemisphereLight(sky, 0x4a4036, 0.9);
    this.scene.add(this.hemi);

    // Key light: casts the shadows, so it carries the sense of depth.
    const key = new THREE.DirectionalLight(0xfff4e6, 2.6);
    key.position.set(6, 14, 7);
    key.castShadow = false;          // enabled by _upgrade() if the GPU keeps up
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 60;
    const r = o.shadowRadius;
    key.shadow.camera.left = -r;
    key.shadow.camera.right = r;
    key.shadow.camera.top = r;
    key.shadow.camera.bottom = -r;
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.022;
    this.scene.add(key);
    this.key = key;

    // Fill from the opposite side, no shadow, so dark pieces keep their form.
    const fill = new THREE.DirectionalLight(0xcfe0ff, 0.75);
    fill.position.set(-8, 7, -6);
    this.scene.add(fill);

    // Rim light from behind to separate silhouettes from the background.
    const rim = new THREE.DirectionalLight(0xffffff, 0.5);
    rim.position.set(0, 5, -12);
    this.scene.add(rim);
  }

  _bindPointer() {
    const el = this.renderer.domElement;
    let downAt = null;

    const toNDC = (ev) => {
      const b = el.getBoundingClientRect();
      this.pointer.x = ((ev.clientX - b.left) / b.width) * 2 - 1;
      this.pointer.y = -((ev.clientY - b.top) / b.height) * 2 + 1;
    };

    this._onDown = (ev) => { downAt = { x: ev.clientX, y: ev.clientY }; };

    /* Only treat it as a click if the pointer barely moved — otherwise every
     * camera drag that happens to end over a piece would also play a move. */
    this._onUp = (ev) => {
      if (!downAt) return;
      const moved = Math.hypot(ev.clientX - downAt.x, ev.clientY - downAt.y);
      downAt = null;
      if (moved > 6 || !this.pickCb) return;
      toNDC(ev);
      this.pickCb(this.hits(), ev);
    };

    this._onMove = (ev) => {
      if (!this.hoverCb) return;
      toNDC(ev);
      this.hoverCb(this.hits(), ev);
    };

    el.addEventListener('pointerdown', this._onDown);
    el.addEventListener('pointerup', this._onUp);
    el.addEventListener('pointermove', this._onMove);
  }

  hits() {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    return this.raycaster.intersectObjects(this.pickables, true);
  }

  onPick(cb) { this.pickCb = cb; }
  onHover(cb) { this.hoverCb = cb; }

  /** Register a per-frame callback. Returns an unsubscribe function. */
  tick(cb) {
    this.ticks.push(cb);
    return () => { this.ticks = this.ticks.filter((f) => f !== cb); };
  }

  /** Mark the picture as out of date, so the next frame redraws it. */
  invalidate() { this.dirty = true; }

  /** Animate `ms` worth of `step(progress 0..1)`, resolving when it finishes. */
  tween(ms, step, ease) {
    const e = ease || EASE.out;
    this.dirty = true;
    return new Promise((resolve) => {
      this.tweens.push({ t: 0, ms: Math.max(1, ms), step, ease: e, resolve });
    });
  }

  /** Abandon in-flight tweens — used when the board jumps to a new position. */
  clearTweens() {
    this.tweens.forEach((tw) => tw.resolve());
    this.tweens = [];
  }

  resize() {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  start() {
    if (this.running || this.disposed) return;
    this.running = true;
    this.clock.getDelta();
    this.raf = requestAnimationFrame(this._loop);
  }

  stop() {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = null;
  }

  _loop() {
    if (!this.running || this.disposed) return;
    this.raf = requestAnimationFrame(this._loop);
    const dt = Math.min(this.clock.getDelta(), 0.1);

    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tw = this.tweens[i];
      tw.t += dt * 1000;
      const p = Math.min(1, tw.t / tw.ms);
      tw.step(tw.ease(p), p);
      if (p >= 1) { this.tweens.splice(i, 1); tw.resolve(); }
    }

    for (const f of this.ticks) f(dt);

    // OrbitControls.update() reports whether damping actually moved the
    // camera, which is what lets the loop settle instead of spinning.
    if (this.controls.update()) this.dirty = true;
    if (this.tweens.length) this.dirty = true;
    if (this.dirty) {
      this.dirty = false;
      const t0 = performance.now();
      this.renderer.render(this.scene, this.camera);
      this._measure(performance.now() - t0);
    }
  }

  /** Decide, from the cost of real frames, whether this machine can afford
   *  shadows and a retina pixel ratio. The first frame includes shader
   *  compilation, so it gets generous headroom; after that the budget is
   *  tighter and a sustained slow frame drops back down. */
  _measure(ms) {
    this._frames++;
    if (this.tier === 'low') {
      if (!this.canUpgrade || this._frames > 1) return;
      if (ms < 40) this._upgrade();
      else this.canUpgrade = false;   // stay plain for the rest of the session
      return;
    }
    if (ms > 90) {                    // it was not affordable after all
      this.canUpgrade = false;
      this._downgrade();
    }
  }

  _upgrade() {
    this.tier = 'high';
    this.renderer.shadowMap.enabled = true;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    if (this.key) this.key.castShadow = true;
    this.scene.environment = environment(this.renderer);
    if (this.hemi) this.hemi.intensity = 0.25;   // the env map takes over
    this._recompile();
    this.resize();
  }

  _downgrade() {
    this.tier = 'low';
    this.renderer.shadowMap.enabled = false;
    this.renderer.setPixelRatio(1);
    if (this.key) this.key.castShadow = false;
    this.scene.environment = null;
    if (this.hemi) this.hemi.intensity = 0.9;
    this._recompile();
    this.resize();
  }

  /** Toggling shadowMap.enabled changes the shader each material needs. */
  _recompile() {
    this.scene.traverse((o) => {
      if (!o.material) return;
      (Array.isArray(o.material) ? o.material : [o.material])
        .forEach((m) => { m.needsUpdate = true; });
    });
    this.dirty = true;
  }

  /** Free the GL context. Browsers allow only a handful, so this matters. */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.clearTweens();
    if (this.ro) this.ro.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this._onDown);
    el.removeEventListener('pointerup', this._onUp);
    el.removeEventListener('pointermove', this._onMove);
    this.controls.dispose();
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => {
          Object.values(m).forEach((v) => {
            if (v && v.isTexture) v.dispose();
          });
          m.dispose();
        });
      }
    });
    this.renderer.dispose();
    if (el.parentNode) el.parentNode.removeChild(el);
  }
}

/* ------------------------------------------------------------------ helpers
 * Shared geometry utilities. Everything here is procedural: no model files to
 * download, which keeps the app working on a LAN with no internet.
 */

/** A rounded rectangle as a Shape, for extruding boards, cards and tiles. */
function roundedRect(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** A slab with bevelled edges — the base shape for every board in the app. */
function slab(w, h, depth, radius, bevel) {
  const g = new THREE.ExtrudeGeometry(roundedRect(w, h, radius), {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 6
  });
  g.rotateX(-Math.PI / 2);   // extrude along +Z, then lay it flat
  g.computeVertexNormals();
  return g;
}

/** Procedural canvas texture, so labels and card faces need no image files. */
function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

window.ThreeStage = {
  THREE,
  Stage,
  supported,
  tier: () => tierCache,
  create: (host, opts) => new Stage(host, opts),
  roundedRect,
  slab,
  canvasTexture,
  EASE
};
window.dispatchEvent(new Event('three-stage-ready'));
