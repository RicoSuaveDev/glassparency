/**
 * =============================================================================
 * v2/engine/pagePicture.js — what every 2.0 engine glass reads as "the page
 * behind me": Glassparency 1.5.3's page picture (../legacy/snapshot.js,
 * verbatim) plus 1.5.3's background pass. Glassparency 2.0 library.
 * =============================================================================
 * 2026-12-14 (plan Phase 1, RTB): 2.0 used to take its OWN picture here (the
 * whole root, at 2x, with its own copy of 1.5's scheduling). 2.0 is 1.5.3
 * with a new renderer, so the picture is now 1.5.3's, exactly as 1.5.3 took
 * it (snapshot.js, restored verbatim into ../legacy/):
 *   - only the area round the floating glass + global.snapshot.margin (480),
 *     at global.snapshot.scale (1x), the 8192 px cap, fullPage / mobileScale;
 *   - retaken when the root's DOM really changes (1.5.3's MutationObserver
 *     filter), debounced 120 ms / at most every 300 ms / backoff on failure,
 *     never mid-scroll, after a scroll box moved, after the window slid past
 *     the picture, on resize, on a theme change, not in a hidden tab;
 *   - reserveSnapshotArea / needPicture for glass about to appear.
 * Live glass (live.js, Chromium) is not in snapshot.js's "floating glass"
 * (it bends the real page), as in 1.5.3.
 *
 * What this module still adds, for the engine (attachGlass.js):
 *   drawBehind(ctx, box, grade, opts)  paints the backdrop pass, then the
 *        part of the picture behind `box`: the picture was taken at window
 *        rect (x, y, w, h) at scroll (scrollX, scrollY), so now it lies at
 *        x - (scrollX now - scrollX), same for y — 1.5.3's GlassCanvas slid
 *        its texture exactly like that between pictures.
 *   Material grades (Apple's measured colour curves) — the 2.0 LOOK, applied
 *        to a copy of the picture once per new picture.
 *   The 2.0 API the 2.0 controls call (setPictureRoot, invalidate,
 *        beforePicture, onPicture, getPictureRoot, the CSP nonce).
 *
 * 2.0's own (Apple) controls are not 1.5.3 registry entries yet (plan Phase
 * 3 moves them onto 1.5.3's code), so snapshot.js's capture rect doesn't know
 * them: until then each one reserves its area with 1.5.3's own
 * reserveSnapshotArea (drawBehind opts.reserve). TEMPORARY — goes with Phase 3.
 * =============================================================================
 */
import { addGlassPresets, getGlobal as legacyGlobal, glassRoot } from '../legacy/config';
import { needPicture, reserveSnapshotArea, scheduleSnapshot, setSnapshotNonce, snapshot, startSnapshots, subscribeSnapshot } from '../legacy/snapshot';
// 2.1: the selective capture engine is the default backdrop (setGlassCaptureEngine below)
import * as captureModule from '../capture/index.js';

// --- Material grades ----------------------------------------------------------
// What Apple's glass does to the colour of what is behind it, measured on the
// tab bar over solid swatches (captures/lab/apple/tabbar-{ramp,swatches*}) and
// fitted by tools/fit-grade notes (bar error 1.4/255 light, 2.9/255 dark):
//
//     out = curve(L) + q * (c - L)        per channel, sRGB 0–255, clamped
//
//   c = the backdrop colour, L = its luma (0.2126 R + 0.7152 G + 0.0722 B on
//   the sRGB values). The LUMA moves along a measured grey curve; the colour's
//   difference from its luma is added back scaled by q (chroma gain).
//   Optional `max`: a ceiling per channel (Apple's selection never passes ~242).
//
// A grade = { name, points: [[in, out], …] (grey curve, sRGB, rising `in`),
//             chroma: q, max?: 0–255 }.
// The page picture is graded ONCE per grade (when a new picture arrives) and
// the glass reads the graded copy: no per-frame pixel work.

/** 256-entry table of the grey curve (piecewise linear between the points). */
function curveOf(points) {
  const t = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    let k = 0;
    while (k < points.length - 2 && i > points[k + 1][0]) k++;
    const [x0, y0] = points[k];
    const [x1, y1] = points[k + 1];
    const f = x1 === x0 ? 0 : Math.max(0, Math.min(1, (i - x0) / (x1 - x0)));
    t[i] = y0 + (y1 - y0) * f;
  }
  return t;
}

/** Grades rows y .. y + h of a 2D context in place (`curve` = curveOf(grade.points)). */
function gradeRows(c, y, h, grade, curve) {
  const w = c.canvas.width;
  if (w < 1 || h < 1) return;
  const img = c.getImageData(0, y, w, h);
  const d = img.data; // Uint8ClampedArray: writes clamp to 0–255 by themselves
  const q = grade.chroma ?? 1;
  const top = grade.max ?? 255;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue; // transparent: nothing behind
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const base = curve[L | 0] + (curve[Math.min(255, (L | 0) + 1)] - curve[L | 0]) * (L - (L | 0));
    d[i] = Math.min(top, base + q * (r - L));
    d[i + 1] = Math.min(top, base + q * (g - L));
    d[i + 2] = Math.min(top, base + q * (b - L));
  }
  c.putImageData(img, 0, y);
}

/** Grades `src` (a canvas) into a new canvas. */
function gradeCanvas(src, grade) {
  const t0 = performance.now();
  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  const c = out.getContext('2d', { willReadFrequently: true });
  c.drawImage(src, 0, 0);
  gradeRows(c, 0, out.height, grade, curveOf(grade.points));
  console.info(`[pagePicture] grade "${grade.name}" ${Math.round(performance.now() - t0)} ms`);
  return out;
}

// =============================================================================
// Taking the picture — Glassparency 1.5's snapshot.js, ported whole
// =============================================================================
// Everything 1.5 did to keep its page picture current, as 1.5 did it
// (client/src/glass/snapshot.js), on 2.0's one picture of the root:
//   - retaken only when the page ACTUALLY changes (MutationObserver on the
//     root, subtree: nodes, text, attributes), debounced (debounceMs 120),
//     at most every minIntervalMs (300), and a page that never stops changing
//     (an endless animation) still gets one at most debounceMs +
//     minIntervalMs after the first change asked;
//   - NOT counted as changes (1.5's filter, line for line): what snapDOM
//     itself does to the live page while it copies (busy), text "changes"
//     to the same text, the glass's own nodes ([data-glass-host]: canvases,
//     squish transforms, presses), our data-glass* bookkeeping, style
//     changes that only touch --glass-* / --gp-* variables;
//   - never mid-scroll (a torn picture): waits until scrolling has rested
//     180 ms; a scroll BOX (not the window) that moved = its content slid
//     inside the picture → retaken 250 ms after (the window's own scroll
//     only slides the picture: drawBehind reads the root's rect);
//   - window resize → retaken 250 ms after;
//   - light ↔ dark (1.5's theme, 2.0's config / colour scheme, a class on
//     <html> / <body>) → retaken at once (30 ms, the min interval skipped);
//   - a hidden tab (1.5's power saving) takes none; the one that was due is
//     taken when the tab is shown again;
//   - a failed capture backs off (minIntervalMs × 2^n, ≤ 30 s), warns once;
//   - snapDOM is downloaded with the first picture, not with the page;
//   - 1.5's snapDOM plugins: left-out elements hidden IN PLACE (opacity 0 —
//     snapDOM's exclude drops margins and shifted everything below), the
//     ellipsis hold (snapDOM rewrites live "…" text while copying), and
//     backdrop-filter switched off in the copy (it multiplied the page);
//   - fast: false (the page keeps painting during a big capture), stats.
// What differs from 1.5, because 2.0 has a different renderer:
//   - the picture is of the WHOLE root (each glass reads its own part every
//     frame, at the root's current place), so 1.5's capture rect, margin,
//     fullPage and "does the picture cover the glass" checks have nothing
//     to decide: the window's scroll never needs a new picture;
//   - window-fixed backgrounds stay IN the picture: 1.5 took them out
//     because its WebGL background pass drew them; 2.0 has no such pass.
// =============================================================================
import { getGlassConfigVersion, subscribeGlassConfig } from '../config';
import { getGlassTheme, subscribeConfig as subscribeLegacyConfig } from '../legacy/config';
import { pausedWhileHidden, subscribeGlassPower } from '../legacy/power';
import { stats } from '../legacy/registry';


// =============================================================================
// The 2.0 API over 1.5.3's snapshot.js
// =============================================================================
let rootPack = null; // the addGlassPresets pack that sets global.root
let release = null; // startSnapshots()'s stop
const before = new Set(); // called once the root is known (see beforePicture)

/**
 * Point the picture at the page's content element (2.0's GlassProvider `root`).
 * 1.5.3 read the root from config (global.root, a selector), so the element
 * gets a marker attribute and global.root becomes that selector; a selector
 * given as-is is used as-is. Then 1.5.3's snapshots start (1.5.3: each
 * floating canvas called startSnapshots on mount).
 */
export function setPictureRoot(el) {
  if (!el) return;
  el.setAttribute('data-glass-picture-root', '');
  rootPack?.();
  rootPack = addGlassPresets({ global: { root: '[data-glass-picture-root]' } });
  backdropEls = null;
  for (const fn of before) fn(el);
  rootEl = el;
  startPictures();
  wakeLive();
}
let rootEl = null;
/** (Re)starts what pictures the page: snapDOM's page pictures, or nothing for the capture engine (it walks on demand). */
function startPictures() {
  release?.();
  release = captureEngine === 'snapshot' ? startSnapshots() : () => {};
}

/** The element the picture is of (1.5.3's glassRoot(); null until set). */
export const getPictureRoot = () => (release ? glassRoot() : null);

/** The page changed: take a new picture (1.5.3's scheduleSnapshot). */
export function invalidate() {
  if (captureEngine === 'walker') walkerCapture?.invalidate();
  else scheduleSnapshot();
}

/**
 * Be called with the root once it is known (Present.jsx moves its overlay
 * layer into the root, so a dim is in the picture). 1.5.3's snapshot.js has
 * no per-capture hook; the layer only has to move once. Returns the unsubscribe.
 */
export function beforePicture(fn) {
  before.add(fn);
  const r = getPictureRoot();
  if (r) fn(r);
  return () => before.delete(fn);
}

/** Be told when a new picture is ready (1.5.3's subscribeSnapshot). Returns the unsubscribe. */
export function onPicture(fn) {
  const off = subscribeSnapshot(fn);
  pictureListeners.add(fn);
  return () => {
    off();
    pictureListeners.delete(fn);
  };
}
// (the capture engine's "new picture": a region walked again because the page under it changed)
const pictureListeners = new Set();
// a new picture: the root's DOM may have changed, re-read its backdrop elements
subscribeSnapshot(() => {
  backdropEls = null;
});

/** CSP nonce: snapshot.js's one <style> (1.5.3 setSnapshotNonce) and noSelect.js's. */
let styleNonce = '';
export const pictureNonce = () => styleNonce;
export const setPictureNonce = (n) => {
  styleNonce = n || '';
  setSnapshotNonce(n);
};

/**
 * Draw what lies behind a box into `ctx`.
 * @param ctx   2D context whose origin (0,0) = the box's top-left, 1 unit = 1 CSS px.
 * @param box   the box's CURRENT viewport rect {left, top, width, height} (CSS px).
 * @param grade optional material grade (the graded copy of the picture is drawn).
 * @param opts  { picture: false } = the backdrop pass only — 1.5.3's BASE-layer
 *              glass never saw page HTML (its canvas sat under the page and
 *              refracted the background only). { reserve: key, area: DOMRect }
 *              = keep that on-screen rect in the picture (2.0's own controls,
 *              until Phase 3).
 * @returns a key that changes when what is drawn changes (the engine
 *          re-uploads only then), or null when there is nothing yet.
 */
export function drawBehind(ctx, box, grade = null, opts = {}) {
  if (!release) return null;
  // 1. the background pass (1.5.3 drew it under everything, every frame); a split sliding
  // backdrop (engine GP2 change 18) paints it alone (opts.layer 'window') and the page alone ('page')
  const bk = opts.layer === 'page' ? null : drawBackdrop(ctx, box, grade);
  if (opts.picture === false || opts.layer === 'window') return bk === null ? null : `bk:${bk}`;
  // EXPERIMENTAL (2.1, branch experimental): the selective capture engine instead of the page picture
  if (captureEngine === 'walker') return drawBehindWalker(ctx, box, grade, opts, bk);
  // opts.area = the glass's on-screen rect {left, top, right, bottom} (a
  // DOMRect). Checked: a NaN here goes straight into 1.5.3's capture rect.
  const a = opts.area;
  if (opts.reserve && a && Number.isFinite(a.left) && Number.isFinite(a.top) && Number.isFinite(a.right) && Number.isFinite(a.bottom)) {
    const pad = 24; // (snapshot.js pictureCoversGlass: room for the rim to bend in a little page)
    reserveSnapshotArea(opts.reserve, { left: a.left - pad, top: a.top - pad, right: a.right + pad, bottom: a.bottom + pad });
  } else if (!opts.reserve) needPicture(); // (1.5.3: a floating canvas that drew glass asked for this every frame)
  const s = snapshot;
  if (!s.canvas) return bk === null ? null : `bk:${bk}`;
  // 2. the picture, slid by the scroll since it was taken
  let src = s.canvas;
  const x = s.x - (window.scrollX - s.scrollX);
  const y = s.y - (window.scrollY - s.scrollY);
  if (grade) {
    // only the picture's rows round this glass get graded (see gradedPicture);
    // the glass canvas's own height in device px is more than its CSS px: room to spare
    const k = s.h ? s.canvas.height / s.h : 1;
    const from = box.top - y - 128;
    const to = box.top - y + (ctx.canvas?.height || 0) + 128;
    src = gradedPicture(grade, from * k, to * k);
  }
  const dx = x - box.left;
  const dy = y - box.top;
  // A glass kept IN the picture ([data-glass-in-picture], snapshot.js leftOut) must not see
  // itself there — its own glass, text and any glass inside it (e.g. a pill's button): its own
  // box is left out of what it draws, so it shows what is behind it, as unmarked glass does.
  // Other glass still sees it. (opts.self = the glass element; unmarked glass: no change.)
  const self = opts.self;
  // (marked itself or on an ancestor, as snapshot.js leftOut reads it)
  if (self && self.closest?.('[data-glass-in-picture]')) {
    const r = self.getBoundingClientRect();
    const rad = Math.min(r.height / 2, r.width / 2, parseFloat(getComputedStyle(self).borderTopLeftRadius) || 0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(-1e5, -1e5, 2e5, 2e5);
    ctx.roundRect(r.left - box.left, r.top - box.top, r.width, r.height, rad);
    ctx.clip('evenodd');
    ctx.drawImage(src, dx, dy, s.w, s.h);
    ctx.restore();
  } else ctx.drawImage(src, dx, dy, s.w, s.h);
  return `${grade ? grade.name : ''}:${s.version}:${Math.round(dx * 4)}:${Math.round(dy * 4)}:${bk ?? ''}`;
}

// --- Where material grades run (2.1) -----------------------------------------------------------
// 'gpu' (default): the glass shader grades every read of the page picture (engine.ts GP2 change 15),
// so neither the page picture nor the capture layers are recoloured on the CPU. 'cpu': as 2.0.
let gradeMode = 'gpu';
export function setGlassGradeMode(mode) {
  gradeMode = mode === 'cpu' ? 'cpu' : 'gpu';
  backdropChanged();
}
export const gradeOnGpu = () => gradeMode === 'gpu';

// --- Live layers on the GPU (2.1) ---------------------------------------------------------------
// 'gpu' (default): with the capture engine, a <video> / <canvas> behind glass is handed to the glass
// engine as a texture source (engine.ts GP2 change 16) and composited on the GPU; its frames only
// re-composite, they never repaint or re-upload the 2D backdrop. 'cpu': drawn into the backdrop.
let liveMode = 'gpu';
export function setGlassLiveMode(mode) {
  liveMode = mode === 'cpu' ? 'cpu' : 'gpu';
  backdropChanged();
}
const liveListeners = new Set();
/** Be told when the live layers behind a glass element have a new frame: fn(element). */
export function onLive(fn) {
  liveListeners.add(fn);
  return () => liveListeners.delete(fn);
}
/** The live layers behind `host` for the glass engine (canvas CSS px from `box`), or null (none / drawn on the CPU). */
export function liveLayersFor(host, box) {
  if (captureEngine !== 'walker' || liveMode !== 'gpu' || !walkerCapture) return null;
  const r = walkerRegions.get(host);
  if (!r || !r.gpuLive) return null;
  return r.gpuLayers(box);
}

// --- The capture engine (../capture/): the default backdrop since 2.1 ----------------------------
// 'walker' (default): each glass captures only what is behind it, with the DOM walker (one walk for
// every glass that needs one, region layers cached, <video> / <canvas> live on the GPU, no
// whole-page snapDOM picture, snapDOM never loaded). 'snapshot': 2.0's snapDOM page picture.
// If the capture engine ever throws, the page falls back to 'snapshot' by itself (warned once).
let captureEngine = 'walker';
let walkerCapture = null;
let walkerRegions = new WeakMap(); // glass element -> its capture region
const walkerModule = captureModule;

export function setGlassCaptureEngine(kind) {
  const next = kind === 'snapshot' ? 'snapshot' : 'walker';
  if (next === captureEngine) return;
  captureEngine = next;
  if (captureEngine !== 'walker' && walkerCapture) {
    walkerCapture.destroy();
    walkerCapture = null;
    walkerRegions = new WeakMap();
  }
  if (rootEl) startPictures();
  backdropChanged();
}
export const getGlassCaptureEngine = () => captureEngine;
/** The capture engine instance (stats, regions), null until a glass first draws with it. */
export const getWalkerCapture = () => walkerCapture;

function walker() {
  if (walkerCapture || !walkerModule) return walkerCapture;
  walkerCapture = walkerModule.createCapture({
    root: glassRoot() || document.body,
    // glass never sees glass (each glass's own element is a target too), except [data-glass-in-picture]
    ignore: '[data-glass-ignore], [data-capture-ignore], [data-glass-host]:not([data-glass-in-picture]):not([data-glass-in-picture] *), [data-glass-host] > canvas',
    pad: 48,
    // the page colour is filled in by the engine where nothing paints; the backdrop pass is drawn first
    pageBackground: false,
    postProcess: (canvas, region) => {
      const g = region.grade;
      if (!g) return;
      const c = canvas.getContext('2d', { willReadFrequently: true });
      gradeRows(c, 0, canvas.height, g, (region.curve ??= curveOf(g.points)));
    },
  });
  walkerCapture.onChange((region) => {
    // a new frame of a live layer the GPU composites: only that glass re-composites
    if (region.gpuLive && region.version === region.seenVersion) {
      for (const fn of liveListeners) fn(region.el);
      return;
    }
    region.seenVersion = region.version;
    for (const fn of pictureListeners) fn();
    // (the glass repaints; the backdrop itself has not changed: a sliding backdrop's key has the
    // region's own version, backdropVersion is left alone)
    for (const fn of backdropListeners) fn();
  });
  if (typeof window !== 'undefined') window.__glassCapture = walkerCapture; // (experimental: for the bench / devtools)
  return walkerCapture;
}

let walkerFailed = false;
/**
 * The page-picture path's self cut-out (drawBehind): for a glass marked [data-glass-in-picture]
 * (itself or an ancestor), a clip that leaves out its own box; null for any other glass.
 */
function selfClipOf(self, box) {
  if (!self || !self.closest?.('[data-glass-in-picture]')) return null;
  const r = self.getBoundingClientRect();
  const rad = Math.min(r.height / 2, r.width / 2, parseFloat(getComputedStyle(self).borderTopLeftRadius) || 0);
  return (ctx) => {
    ctx.beginPath();
    ctx.rect(-1e5, -1e5, 2e5, 2e5);
    ctx.roundRect(r.left - box.left, r.top - box.top, r.width, r.height, rad);
    ctx.clip('evenodd');
  };
}
function drawBehindWalker(ctx, box, grade, opts, bk) {
  try {
    return drawBehindWalkerNow(ctx, box, grade, opts, bk);
  } catch (err) {
    if (!walkerFailed) console.warn('glassparency: the capture engine failed; using page pictures (snapDOM) instead', err);
    walkerFailed = true;
    setGlassCaptureEngine('snapshot');
    return bk === null ? null : `bk:${bk}`;
  }
}
function drawBehindWalkerNow(ctx, box, grade, opts, bk) {
  const host = opts.self;
  const cap = walker();
  if (!host || !cap) return bk === null ? null : `bk:${bk}`;
  let r = walkerRegions.get(host);
  if (!r) {
    r = cap.add(host, { pad: 48, visible: !!host.closest('[data-glass-in-picture]') });
    walkerRegions.set(host, r);
  }
  if ((r.grade?.name ?? null) !== (grade?.name ?? null)) {
    r.grade = grade;
    r.curve = null;
    r.invalidate();
  }
  // A glass kept IN the picture ([data-glass-in-picture]) must not see itself there: its own box
  // is left out of what it draws, exactly as the page-picture path does (drawBehind; lost when
  // this path was written: a slider's lens refracted its own resting knob, a ring on press).
  const selfClip = selfClipOf(host, box);
  if (selfClip) {
    ctx.save();
    selfClip(ctx);
  }
  // Live layers on the GPU: only the static layers under them are painted here.
  r.gpuLive = liveMode === 'gpu' && !grade && r.live && r.gpuLayers(box) !== null;
  if (r.gpuLive) {
    r.drawBase(ctx, box);
    if (selfClip) ctx.restore();
    return `wg:${r.keyStatic()}:${Math.round(box.left * 4)}:${Math.round(box.top * 4)}:${bk ?? ''}`;
  }
  // A sliding backdrop (engine GP2 change 18) is painted `extent` past the canvas: the region
  // is walked again, wider, when what it captured does not reach that far.
  const ext = opts.extent;
  if (ext && opts.width > 0 && opts.height > 0) r.need({ left: box.left - ext.left, top: box.top - ext.top, right: box.left + opts.width + ext.right, bottom: box.top + opts.height + ext.bottom });
  r.draw(ctx, box);
  if (selfClip) ctx.restore();
  return `w:${r.key()}:${Math.round(box.left * 4)}:${Math.round(box.top * 4)}:${grade ? grade.name : ''}:${bk ?? ''}`;
}

/**
 * 2.1 (engine GP2 change 18): what a glass's backdrop shows, wherever the glass is, for a backdrop
 * that slides: a key that changes whenever it would come out different (the region's walk and live
 * frame, the grade, the background pass), what it is fixed to — `page` (the region scrolls with
 * the document), `mixed` (it holds position: fixed / sticky content, or the background pass, which
 * is fixed to the window, draws something) — and its density. null: the capture engine is not
 * drawing it.
 */
export function slideOf(host, grade, how = {}) {
  if (captureEngine !== 'walker' || walkerFailed || !release) return null;
  // Background only (options.picture false): what is fixed to the window, and the backdrops where they are in it.
  if (how.picture === false) {
    // (images only: composited on the GPU wherever they are, nothing painted)
    const layers = how.under ? null : windowLayersOf(grade);
    if (layers) return { key: 'none', winLayers: layers, anchor: 'split', density: Math.min(window.devicePixelRatio || 1, 2) };
    const windowed = windowedBackdrop();
    const w = windowKeyOf(grade, !windowed);
    return { key: `${w.key}:${how.under ?? ''}`, anchor: how.under ? 'mixed' : windowed ? 'window' : 'page', density: Math.min(window.devicePixelRatio || 1, 2) };
  }
  const r = walkerRegions.get(host);
  if (!r || !r.area) return null;
  // The background pass (fixed to the window: global.background, global.backgroundImage) and the
  // page's own [data-glass-backdrop] elements: its own key, as drawn at the window's origin
  // (positions in the window, image sources, clips, a live video's frame), for the window's
  // texture of a split backdrop; and whether any of it is fixed to the window.
  // (live layers on the GPU: only the static base is painted, its walk is all that changes it)
  const pageKey = `${r.gpuLive ? `g${r.version}` : r.contentKey()}:${grade ? grade.name : ''}`;
  // Its own box is cut out of what it draws (selfClipOf): that hole moves with the glass, so it is
  // one texture, painted again whenever the glass moves on the page.
  if (host.closest?.('[data-glass-in-picture]')) {
    const q = host.getBoundingClientRect();
    const at = `${Math.round((q.left + window.scrollX) * 4)},${Math.round((q.top + window.scrollY) * 4)},${Math.round(q.width * 4)},${Math.round(q.height * 4)}`;
    return { key: `${pageKey}:${windowKeyOf(grade).key}:${how.under ?? ''}:self${at}`, anchor: 'mixed', density: r.scale || 2 };
  }
  // Glass painted under it (glass on glass): one texture, painted again when that glass is drawn again or the page scrolls.
  if (how.under) return { key: `${pageKey}:${r.opaque ? '' : windowKeyOf(grade).key}:${how.under}`, anchor: 'mixed', density: r.scale || 2 };
  // An opaque region hides all of that: only the page shows.
  if (r.opaque) return { key: pageKey, anchor: 'page', density: r.scale || 2 };
  const windowed = windowedBackdrop();
  // The background pass is images: the page slides, the images are composited on the GPU.
  if (!r.hasFixed && (windowed || backdropsOf().length)) {
    const layers = windowLayersOf(grade);
    if (layers) return { key: pageKey, winLayers: layers, anchor: 'split', density: r.scale || 2 };
  }
  // Nothing fixed to the window: one texture, slid with the page (the backdrop elements keyed where they are on it).
  if (!windowed && !r.hasFixed) return { key: `${pageKey}:${windowKeyOf(grade, true).key}`, anchor: 'page', density: r.scale || 2 };
  const win = windowKeyOf(grade).key;
  // position: fixed content in the region itself: one texture, painted again on scroll.
  if (r.hasFixed) return { key: `${pageKey}:${win}`, anchor: 'mixed', density: r.scale || 2 };
  // The page over the window's background: two textures.
  return { key: pageKey, winKey: win, anchor: 'split', density: r.scale || 2 };
}

/**
 * 2.1 (engine GP2 change 20): the background pass as images the GPU composites, when that is all it
 * is: global.backgroundImage and [data-glass-backdrop] <img> / <video> / <canvas> elements, each
 * where it is now, cut to its element and its clipping parent. Each image is uploaded once (a video
 * or a canvas once per frame) and placed on every frame the glass is drawn, so nothing is painted
 * or uploaded when the glass or the page moves, whatever is fixed or clipped to what. null when
 * any of it is something else (a theme, a colour or CSS background, a CPU grade): it is painted.
 * Returns the layers for a canvas whose top-left is at `box` (window CSS px).
 */
function windowLayersOf(grade) {
  if (grade) return null;
  const g = legacyGlobal?.() || {};
  if (g.background && g.background !== 'auto') return null;
  for (const el of backdropsOf()) {
    if (!el.isConnected) continue;
    // (a CSS gradient can't be a texture: painted)
    if (!(el instanceof HTMLImageElement || el instanceof HTMLVideoElement || el instanceof HTMLCanvasElement) && /gradient\(/.test(getComputedStyle(el).backgroundImage)) return null;
  }
  return (box) => {
    const out = [];
    if (g.backgroundImage) {
      const e = imageOf(g.backgroundImage);
      if (e) {
        const p = placeImage(e.img.naturalWidth, e.img.naturalHeight, window.innerWidth, window.innerHeight, 'cover', '50% 50%');
        out.push({ source: e.img, version: 1, dst: { x: p.x - box.left, y: p.y - box.top, w: p.w, h: p.h } });
      }
    }
    for (const el of backdropsOf()) {
      if (!el.isConnected || !drawable(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const media = el instanceof HTMLImageElement || el instanceof HTMLVideoElement || el instanceof HTMLCanvasElement;
      const iw = media ? el.videoWidth || el.naturalWidth || el.width : 1;
      const ih = media ? el.videoHeight || el.naturalHeight || el.height : 1;
      if (!iw || !ih) continue;
      // (cut to the element, and to its clipping parent with that one's corner radius)
      let c0x = r.left;
      let c0y = r.top;
      let c1x = r.right;
      let c1y = r.bottom;
      let rad = 0;
      const clipEl = clipOf(el);
      if (clipEl) {
        const cr = clipEl.getBoundingClientRect();
        c0x = Math.max(c0x, cr.left);
        c0y = Math.max(c0y, cr.top);
        c1x = Math.min(c1x, cr.right);
        c1y = Math.min(c1y, cr.bottom);
        if (c1x <= c0x || c1y <= c0y) continue;
        rad = Math.min(cr.width / 2, cr.height / 2, parseFloat(getComputedStyle(clipEl).borderTopLeftRadius) || 0);
      }
      const clip = { x: c0x - box.left, y: c0y - box.top, w: c1x - c0x, h: c1y - c0y, r: rad };
      const cs = getComputedStyle(el);
      if (!media) {
        // An element's CSS background: its colour, then its picture (laid out against the window
        // with background-attachment: fixed, as drawBackdrop does)
        const bg = cs.backgroundColor;
        if (bg && bg !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(bg)) out.push({ source: colourOf(bg), version: 1, dst: { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height }, clip });
        const url = urlOf(cs.backgroundImage);
        const e = url ? imageOf(url) : null;
        if (e) {
          const fixed = /^fixed/.test(cs.backgroundAttachment);
          const p = fixed
            ? placeImage(e.img.naturalWidth, e.img.naturalHeight, window.innerWidth, window.innerHeight, cs.backgroundSize, cs.backgroundPosition)
            : placeImage(e.img.naturalWidth, e.img.naturalHeight, r.width, r.height, cs.backgroundSize, cs.backgroundPosition);
          const ox = fixed ? 0 : r.left;
          const oy = fixed ? 0 : r.top;
          out.push({ source: e.img, version: 1, dst: { x: ox + p.x - box.left, y: oy + p.y - box.top, w: p.w, h: p.h }, clip });
        }
        continue;
      }
      const fit = cs.objectFit === 'cover' || cs.objectFit === 'contain' ? cs.objectFit : `${r.width}px ${r.height}px`;
      const p = placeImage(iw, ih, r.width, r.height, fit, cs.objectPosition);
      const source = el instanceof HTMLImageElement ? imageOf(el.currentSrc)?.img : el;
      if (!source) continue;
      out.push({
        source,
        version: el instanceof HTMLImageElement ? 1 : liveFrame,
        dst: { x: r.left + p.x - box.left, y: r.top + p.y - box.top, w: p.w, h: p.h },
        clip,
      });
    }
    return out;
  };
}

/** A 1 x 1 canvas of a CSS colour, as a layer's source (windowLayersOf). */
const colours = new Map();
function colourOf(css) {
  let c = colours.get(css);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = 1;
    const x = c.getContext('2d');
    x.fillStyle = css;
    x.fillRect(0, 0, 1, 1);
    colours.set(css, c);
  }
  return c;
}

/** A 2D context that draws nothing: drawBackdrop's key without its drawing (windowKeyOf). */
const noCtx = (() => {
  const nop = () => {};
  const gradient = { addColorStop: nop };
  return new Proxy({}, { get: (_, k) => (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => gradient : nop), set: () => true });
})();
/**
 * The background pass's key as drawn at the window's origin (see slideOf): changes whenever what
 * it draws in the window changes — a backdrop element that moves in it, a new image source or
 * frame, a theme — plus every backdrop change heard (an image loaded).
 */
function windowKeyOf(grade, onPage = false) {
  // (onPage: as drawn at the page's origin instead, for what scrolls with the page)
  const at = onPage ? { left: -window.scrollX, top: -window.scrollY } : { left: 0, top: 0 };
  return { key: `${drawBackdrop(noCtx, at, grade)}:v${backdropVersion}` };
}
/** Is anything the background pass draws fixed to the window (a theme, global.backgroundImage, a fixed backdrop element)? */
function windowedBackdrop() {
  const g = legacyGlobal?.() || {};
  if ((g.background && g.background !== 'auto') || g.backgroundImage) return true;
  for (const el of backdropsOf()) if (el.isConnected && fixedOf(el)) return true;
  return false;
}

/**
 * What the glass would refract at `box` (window px, its top-left; ctx units =
 * CSS px from there): the backdrop pass, then the page picture where it
 * covers — WITHOUT asking for a new picture or reserving an area. For the
 * auto text colour (useGlassText.js), which only reads what is there.
 * @returns false when there is no picture root yet
 */
export function drawUnder(ctx, box) {
  if (!release) return false;
  drawBackdrop(ctx, box, null);
  if (captureEngine === 'walker') {
    // one small walk of just that box, painted straight into ctx. The glass is included, as drawn
    // (its canvas): the label's colour has to read against the glass as it shows, as 2.0's page
    // picture (which had the glass canvases in it) gave it.
    const cap = walker();
    if (cap && box.width > 0 && box.height > 0) cap.paintArea(ctx, box, { withTargets: false, ignore: '[data-glass-ignore], [data-capture-ignore]' });
    return true;
  }
  const s = snapshot;
  if (s.canvas && s.w && s.h) {
    const x = s.x - (window.scrollX - s.scrollX);
    const y = s.y - (window.scrollY - s.scrollY);
    ctx.drawImage(s.canvas, x - box.left, y - box.top, s.w, s.h);
  }
  return true;
}

/** Let go of a box's reservation (attachGlass dispose). */
export const releaseArea = (key) => reserveSnapshotArea(key, null);

/**
 * Keep an on-screen rect (window px: a DOMRect) in 1.5.3's page picture, for
 * the auto text colour (useGlassText.js). Added 2026-12-23: auto text read
 * only the picture that some drawn glass had asked for, so on a page where
 * nothing was drawing glass (2.0 segmented bars at rest: their pill is
 * opaque, the lens hidden) there was no picture at all, and the labels went
 * by the plain page colour (always dark ink on a dark page). Takes a new
 * picture only when the current one doesn't cover the rect (1.5.3's own
 * reserveSnapshotArea rule). Release with releaseArea(key).
 */
export function reserveArea(key, a) {
  if (!release || !a || ![a.left, a.top, a.right, a.bottom].every(Number.isFinite)) return;
  reserveSnapshotArea(key, { left: a.left, top: a.top, right: a.right, bottom: a.bottom });
}

/**
 * The picture graded, strip by strip: only the rows a graded glass actually
 * draws from (rows y0 .. y1, canvas px) are graded, each strip once per
 * picture per grade. Grading the whole picture (a whole-page picture on a
 * phone, twice: the tab bar's bar and selection grades) took far longer than
 * the capture itself and froze the page after every new picture
 * (2026-12-25, the showcase on an iPhone). The rest is the ungraded copy,
 * which nothing graded draws from.
 */
const BAND = 256; // canvas rows per strip
let gradedFor = -1;
const graded = new Map(); // grade name → { canvas, ctx, curve, done }
function gradedPicture(grade, y0, y1) {
  const src = snapshot.canvas;
  if (gradedFor !== snapshot.version) {
    graded.clear();
    gradedFor = snapshot.version;
  }
  let g = graded.get(grade.name);
  if (!g) {
    const canvas = document.createElement('canvas');
    canvas.width = src.width;
    canvas.height = src.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(src, 0, 0);
    g = { canvas, ctx, curve: curveOf(grade.points), done: new Uint8Array(Math.ceil(src.height / BAND)) };
    graded.set(grade.name, g);
  }
  const a = Math.max(0, Math.floor(y0 / BAND));
  const b = Math.min(g.done.length - 1, Math.floor(y1 / BAND));
  for (let i = a; i <= b; i++) {
    if (g.done[i]) continue;
    gradeRows(g.ctx, i * BAND, Math.min(BAND, src.height - i * BAND), grade, g.curve);
    g.done[i] = 1;
  }
  return g.canvas;
}

// =============================================================================
// The backdrop, drawn live — Glassparency 1.5's background pass (pageBackground.js)
// =============================================================================
// 1.5.3 never PHOTOGRAPHED the page background: its renderer redrew it every
// frame (the page colour, a configured gradient theme, global.backgroundImage)
// and photographed only the HTML content. That is why its refraction followed
// the background at full frame rate, with no capture in between. 2.0 does the
// same, behind each glass, on every repaint, before the picture is drawn over
// it (the picture leaves these out, so it is transparent where they are):
//
//   [data-glass-backdrop] elements inside the root — the page's own backdrop,
//       drawn from the LIVE element where it is now:
//         <img>, <video>, <canvas>  → the element itself (cover / contain per
//                                     its object-fit). A playing video or a
//                                     canvas: every glass repaints EVERY frame
//                                     (no cap) for as long as one is on the page;
//         any other element        → its background-color and its
//                                     background-image url (background-size
//                                     cover / contain / auto, -position);
//         a gradient background    → can't be redrawn: it stays in the
//                                     picture instead (as 1.5's CSS fallback).
//   global.backgroundImage (1.5 config, configureGlass) — the picture fixed to
//       the window, cover (1.5's pageImageShader).
//   global.background — 1.5's gradient theme(s) { base: { top, bottom },
//       glows: [{ rx, ry, at, rgb, alpha, stop }] } over the window (1.5's
//       pageBackgroundShader); "auto" = the page's own colour (the engine
//       already fills empty picture with it).
// Images are loaded with CORS (the back picture goes to WebGL): one that has
// no CORS can't be drawn, and its element stays in the picture.

const images = new Map(); // url → { img, ok, graded: Map }
const backdropListeners = new Set(); // repaint the glass (a backdrop loaded / moved / played)
let liveFrame = 0; // bumps every frame while a video / canvas backdrop is on the page
let liveRaf = 0;

/** Be told when the backdrop changed (repaint, no new picture). Returns the unsubscribe. */
export function onBackdrop(fn) {
  backdropListeners.add(fn);
  return () => backdropListeners.delete(fn);
}
/** Counts the backdrop's changes (an image loaded, a backdrop element changed): in a sliding backdrop's key. */
let backdropVersion = 0;
function backdropChanged() {
  backdropVersion++;
  for (const fn of backdropListeners) fn();
}

/** An image by url, loaded once with CORS; null until it has loaded (or when it can't be). */
function imageOf(url) {
  let e = images.get(url);
  if (!e) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    e = { img, ok: false, failed: false, graded: new Map() };
    images.set(url, e);
    img.onload = () => {
      e.ok = true;
      backdropChanged();
      // the picture left this element out only once it could be drawn: until
      // then it was IN the picture — take one without it
      invalidate();
    };
    img.onerror = () => {
      e.failed = true;
      invalidate(); // (it stays in the picture now)
    };
    img.src = url;
  }
  return e.ok ? e : null;
}
/** The first url(...) of a computed background-image, or null (none, or a gradient). */
function urlOf(bgImage) {
  if (!bgImage || bgImage === 'none' || /gradient\(/.test(bgImage)) return null;
  const m = /url\(\s*["']?([^"')]+)["']?\s*\)/.exec(bgImage);
  return m ? m[1] : null;
}
/** A graded copy of an image (once per grade; the picture's grade, so the two match). */
function gradedImage(e, grade) {
  if (!grade) return e.img;
  let g = e.graded.get(grade.name);
  if (!g) {
    const c = document.createElement('canvas');
    const k = Math.min(1, 2048 / Math.max(e.img.naturalWidth, e.img.naturalHeight));
    c.width = Math.max(1, Math.round(e.img.naturalWidth * k));
    c.height = Math.max(1, Math.round(e.img.naturalHeight * k));
    c.getContext('2d').drawImage(e.img, 0, 0, c.width, c.height);
    e.graded.set(grade.name, (g = gradeCanvas(c, grade)));
  }
  return g;
}

/** Can this backdrop element be drawn live (so the picture leaves it out)? */
function drawable(el) {
  if (el instanceof HTMLVideoElement || el instanceof HTMLCanvasElement) return true;
  if (el instanceof HTMLImageElement) return !!el.currentSrc && !!imageOf(el.currentSrc);
  const cs = getComputedStyle(el);
  if (/gradient\(/.test(cs.backgroundImage)) return false;
  const url = urlOf(cs.backgroundImage);
  return url ? !!imageOf(url) : true; // a plain colour is always drawable
}

/** Where an image of iw × ih goes in a box w × h: CSS cover / contain / auto / "Wpx Hpx", position x% y%. */
function placeImage(iw, ih, w, h, size, pos) {
  let dw = iw;
  let dh = ih;
  const s = (size || 'auto').trim();
  if (s === 'cover' || s === 'contain') {
    const k = s === 'cover' ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih);
    dw = iw * k;
    dh = ih * k;
  } else if (s !== 'auto') {
    const [a, b = 'auto'] = s.split(/\s+/);
    const len = (v, full) => (v.endsWith('%') ? (parseFloat(v) / 100) * full : parseFloat(v));
    if (a !== 'auto') dw = len(a, w);
    dh = b !== 'auto' ? len(b, h) : (a !== 'auto' ? (ih * dw) / iw : ih);
    if (a === 'auto' && b !== 'auto') dw = (iw * dh) / ih;
  }
  const [px = '50%', py = '50%'] = (pos || '50% 50%').split(/\s+/);
  const at = (v, free) => (v.endsWith('%') ? (parseFloat(v) / 100) * free : parseFloat(v) || 0);
  return { x: at(px, w - dw), y: at(py, h - dh), w: dw, h: dh };
}

/** The [data-glass-backdrop] elements in the root (re-read when the root's DOM changes). */
let backdropEls = null;
let clipCache = new WeakMap(); // backdrop element → its clipping ancestor (or null)
/** Is this element (or one of its parents) position: fixed? Cached until the backdrops are listed again. */
let fixedCache = new WeakMap();
function fixedOf(el) {
  let f = fixedCache.get(el);
  if (f === undefined) {
    f = false;
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      if (getComputedStyle(e).position === 'fixed') {
        f = true;
        break;
      }
    }
    fixedCache.set(el, f);
  }
  return f;
}
function backdropsOf() {
  const root = getPictureRoot();
  if (!backdropEls) {
    backdropEls = root ? [...root.querySelectorAll('[data-glass-backdrop]')] : [];
    fixedCache = new WeakMap();
    clipCache = new WeakMap();
  }
  return backdropEls;
}

/**
 * The ancestor whose clip-path clips a backdrop, or null. A backdrop pinned to
 * the window (position: fixed, covering it) and shown only through a clipped
 * ancestor (a photo window on the page) is drawn only inside that ancestor:
 * drawn by its own box alone, every glass anywhere on the page showed the
 * photo (e.g. a nav bar over plain page). Only clip-path counts: overflow
 * does not clip a fixed element.
 */
function clipOf(el) {
  if (clipCache.has(el)) return clipCache.get(el);
  let clip = null;
  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    if (getComputedStyle(p).clipPath !== 'none') {
      clip = p;
      break;
    }
  }
  clipCache.set(el, clip);
  return clip;
}

/** A video / canvas backdrop on the page → repaint every frame (no cap) while there is one. */
function liveTick() {
  liveRaf = 0;
  const live = backdropsOf().some((el) => (el instanceof HTMLVideoElement && !el.paused && !el.ended) || el instanceof HTMLCanvasElement);
  if (!live) return;
  liveFrame += 1;
  backdropChanged();
  liveRaf = requestAnimationFrame(liveTick);
}
function wakeLive() {
  if (!liveRaf && typeof requestAnimationFrame !== 'undefined') liveRaf = requestAnimationFrame(liveTick);
}
if (typeof document !== 'undefined') {
  // a video starting to play anywhere on the page wakes the per-frame repaint
  document.addEventListener('play', wakeLive, true);
}

/** 1.5's gradient theme over the window (pageBackgroundShader, in Canvas 2D). */
function drawTheme(ctx, box, spec) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  ctx.save();
  ctx.translate(-box.left, -box.top); // window px
  const lg = ctx.createLinearGradient(0, 0, 0, vh);
  lg.addColorStop(0, spec.base?.top || '#ffffff');
  lg.addColorStop(1, spec.base?.bottom || spec.base?.top || '#ffffff');
  ctx.fillStyle = lg;
  ctx.fillRect(0, 0, vw, vh);
  // CSS paints the first listed glow on top: drawn last-to-first
  for (const g of [...(spec.glows || [])].reverse()) {
    const [r, gg, b] = (g.rgb || [0, 0, 0]).map((c) => Math.round(c));
    const cx = (g.at?.[0] ?? 0.5) * vw;
    const cy = (g.at?.[1] ?? 0.5) * vh;
    const rx = Math.max(1, g.rx || 1);
    const ry = Math.max(1, g.ry || 1);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    rg.addColorStop(0, `rgba(${r},${gg},${b},${g.alpha ?? 0})`);
    rg.addColorStop(Math.min(1, Math.max(0.001, g.stop ?? 0.6)), `rgba(${r},${gg},${b},0)`);
    rg.addColorStop(1, `rgba(${r},${gg},${b},0)`);
    ctx.fillStyle = rg;
    ctx.fillRect(-cx, (-cy * rx) / ry, vw, (vh * rx) / ry);
    ctx.restore();
  }
  ctx.restore();
}

/**
 * Draws the live backdrop behind a glass box (see the section header).
 * @returns a key for it (changes when what it draws changes), or null when there is none.
 */
function drawBackdrop(ctx, box, grade) {
  let key = '';
  const g = legacyGlobal?.() || {};
  // 1.5 global.background theme (not "auto")
  const theme = g.background && g.background !== 'auto' ? (g.background.light || g.background.dark ? g.background[document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'] || g.background.light : g.background) : null;
  if (theme) {
    drawTheme(ctx, box, theme);
    key += `t:${Math.round(box.left * 4)}:${Math.round(box.top * 4)}`;
  }
  // 1.5 global.backgroundImage: fixed to the window, cover
  if (g.backgroundImage) {
    const e = imageOf(g.backgroundImage);
    if (e) {
      const src = gradedImage(e, grade);
      const p = placeImage(e.img.naturalWidth, e.img.naturalHeight, window.innerWidth, window.innerHeight, 'cover', '50% 50%');
      ctx.drawImage(src, p.x - box.left, p.y - box.top, p.w, p.h);
      key += `|i:${g.backgroundImage}:${Math.round(box.left * 4)}:${Math.round(box.top * 4)}`;
    }
  }
  // the page's own [data-glass-backdrop] elements, where they are now
  for (const el of backdropsOf()) {
    if (!el.isConnected || !drawable(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const x = r.left - box.left;
    const y = r.top - box.top;
    // shown through a clipping ancestor: only inside it (see clipOf)
    const clipEl = clipOf(el);
    let clipKey = '';
    let cr = null;
    let crad = 0;
    if (clipEl) {
      cr = clipEl.getBoundingClientRect();
      if (cr.right <= r.left || cr.left >= r.right || cr.bottom <= r.top || cr.top >= r.bottom) continue;
      crad = Math.min(cr.width / 2, cr.height / 2, parseFloat(getComputedStyle(clipEl).borderTopLeftRadius) || 0);
      clipKey = `:c${Math.round((cr.left - box.left) * 4)}:${Math.round((cr.top - box.top) * 4)}:${Math.round(cr.width)}:${Math.round(cr.height)}`;
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, r.width, r.height);
    ctx.clip();
    if (cr) {
      ctx.beginPath();
      ctx.roundRect(cr.left - box.left, cr.top - box.top, cr.width, cr.height, crad);
      ctx.clip();
    }
    if (el instanceof HTMLVideoElement || el instanceof HTMLCanvasElement || el instanceof HTMLImageElement) {
      const iw = el.videoWidth || el.naturalWidth || el.width;
      const ih = el.videoHeight || el.naturalHeight || el.height;
      if (iw && ih) {
        const cs = getComputedStyle(el);
        const fit = cs.objectFit === 'cover' || cs.objectFit === 'contain' ? cs.objectFit : `${r.width}px ${r.height}px`;
        const p = placeImage(iw, ih, r.width, r.height, fit, cs.objectPosition);
        const src = el instanceof HTMLImageElement ? gradedImage(imageOf(el.currentSrc), grade) : el;
        ctx.drawImage(src, x + p.x, y + p.y, p.w, p.h);
      }
      // keyed by where it lies RELATIVE TO THE GLASS (x, y), not by its own
      // window position: a backdrop fixed to the window never moves, but the
      // glass scrolling over it does — keyed by r.left/top alone, the key
      // never changed while scrolling, the engine never re-uploaded, and every
      // glass froze over the backdrop until something else changed (found
      // 2026-12-14 by measuring 60 scroll frames: 0 changed)
      key += `|e:${Math.round(x * 4)}:${Math.round(y * 4)}:${Math.round(r.width)}:${Math.round(r.height)}:${el instanceof HTMLImageElement ? el.currentSrc : liveFrame}${clipKey}`;
    } else {
      const cs = getComputedStyle(el);
      const bg = cs.backgroundColor;
      if (bg && bg !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(bg)) {
        ctx.fillStyle = bg;
        ctx.fillRect(x, y, r.width, r.height);
      }
      const url = urlOf(cs.backgroundImage);
      const e = url ? imageOf(url) : null;
      // background-attachment: fixed = the picture is laid out against the
      // WINDOW, not the element (the UI lab's photo is): it stays put while
      // the element and the glass scroll over it. Laid out against the
      // element instead, the photo slid away under the glass on scroll and
      // the glass showed grey (found 2026-12-14 scrolling the 2.0 lab).
      // 1.5.3 painted its background fixed to the window too (pageBackground.js).
      const fixed = /^fixed/.test(cs.backgroundAttachment);
      if (e) {
        if (fixed) {
          const p = placeImage(e.img.naturalWidth, e.img.naturalHeight, window.innerWidth, window.innerHeight, cs.backgroundSize, cs.backgroundPosition);
          ctx.drawImage(gradedImage(e, grade), p.x - box.left, p.y - box.top, p.w, p.h); // (clipped to the element above)
        } else {
          const p = placeImage(e.img.naturalWidth, e.img.naturalHeight, r.width, r.height, cs.backgroundSize, cs.backgroundPosition);
          ctx.drawImage(gradedImage(e, grade), x + p.x, y + p.y, p.w, p.h);
        }
      }
      // (relative to the glass: see the |e key above; a fixed picture also
      // by where the glass is in the window, which changes on every scroll)
      key += `|b:${Math.round(x * 4)}:${Math.round(y * 4)}:${Math.round(r.width)}:${Math.round(r.height)}:${bg}:${url || ''}${fixed ? `:f${Math.round(box.left * 4)}:${Math.round(box.top * 4)}:${window.innerWidth}:${window.innerHeight}` : ''}${clipKey}`;
    }
    ctx.restore();
  }
  return key || null;
}
