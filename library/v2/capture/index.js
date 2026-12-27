/**
 * =============================================================================
 * capture/index.js — selective, content-aware DOM capture
 * =============================================================================
 * A standalone engine (no Glassparency imports) that captures ONLY what lies
 * behind a set of target elements, as layers you can draw every frame:
 *
 *   import { createCapture } from './capture/index.js';
 *   const cap = createCapture({ root: document.body });
 *   const region = cap.add(glassEl, { pad: 48 });   // registry of targets
 *   region.draw(ctx, { left, top });                 // what is behind it
 *   cap.onChange((region) => redraw());              // new capture / video frame
 *
 * How it works:
 *   1. Registry: each target's box (getBoundingClientRect) + `pad` CSS px is
 *      its capture AREA. Targets never appear in captures (glass never sees
 *      itself); `visible: true` targets appear in the OTHER targets' captures.
 *   2. Walk (walker.js): ONE TreeWalker pass over the root for all areas that
 *      need it, culling everything outside them, producing a display list in
 *      CSS paint order with each item tagged html / image / video / canvas /
 *      iframe.
 *   3. Layers: per region, the items in its area are cut at every LIVE item
 *      (a <video>, a <canvas>): the runs between are painted once into cached
 *      canvases ("static" layers), the live items are drawn fresh on every
 *      draw(). A video under HTML captions = static, live, static.
 *   4. Content awareness: region.kinds (what is behind it), region.direct
 *      (one image / video / canvas covers the whole area: draw it straight),
 *      region.live / region.animated.
 *   5. Staying current without re-walking: a MutationObserver marks only the
 *      regions a change touches; scrolling slides the cached layers until the
 *      target leaves its captured area; video frames (requestVideoFrameCallback)
 *      and live canvases only redraw, never re-walk; running CSS animations
 *      under a target re-walk that region each frame.
 *
 * The engine never taints its canvases (see paint.js), so layers can be
 * uploaded to WebGL.
 * =============================================================================
 */
import { scan } from './walker.js';
import { createPainter } from './paint.js';
import { fitPlacement } from './css.js';

const DEFAULTS = {
  root: null, // default document.body
  ignore: '[data-capture-ignore]',
  pad: 32,
  scale: null, // device px per CSS px of the static layers; default min(devicePixelRatio, 2)
  pageBackground: true,
  pageColor: null,
  fast: false,
  sync: true, // draw() captures first when its region is out of date (else it waits for the next frame)
  postProcess: null, // (canvas, region) => void, on each static layer after it is painted
  scrollAhead: 300, // ms of scrolling to capture ahead of a moving page
  maxAhead: 900, // px, at most
  // Bands (touch devices): each region's capture is a stack of horizontal bands anchored to the
  // PAGE (band i = page y i*h .. (i+1)*h), not one area that is walked and painted again whole
  // whenever the target leaves it. Scrolling only slides the bands; a band is captured once, as it
  // comes near (at most `prefetch` bands a frame, ahead in the direction the page moves), and the
  // ones the page has scrolled past are dropped. A band that is added changes nothing the region
  // already showed, so it is not a new picture (no version bump, no repaint, no texture upload).
  // A region with live media (video / canvas) or position: fixed content behind it goes back to
  // the one-area capture.
  // Captured bands stay cached where they are on the page (scrolling back shows them again, nothing
  // walked) until a change touches one; the least recently used go first past `cacheMP` megapixels
  // of band canvases (all regions together). region.gpuLayers() hands bands to a GPU compositor as
  // layers: each uploaded once, then only placed while the page scrolls.
  cpuCanvases: false, // band canvases kept in CPU memory (willReadFrequently): see bands
  bands: false, // true, or { height: CSS px (default: the target's height + 2 pad, 128..512), prefetch: 2, cacheMP: 16 }
};
/** Extra width a band region captures on each side of target + pad (CSS px): room to move sideways. */
const BAND_SLACK = 24;
/**
 * Gives a canvas's memory back now. iOS Safari caps the memory of all canvases together (224-384 MB
 * by version) and keeps a canvas that is merely let go for a while: one sized 0 x 0 first is freed.
 */
const freeCanvas = (c) => {
  if (c) c.width = c.height = 0;
};

// (items carry their screen bounding box: qx, qy, qw, qh; group markers are always kept)
const intersects = (it, a) => it.t === 'begin' || it.t === 'end' || (it.qx + it.qw > a.x0 && it.qx < a.x1 && it.qy + it.qh > a.y0 && it.qy < a.y1);
const isLive = (it) => it.t === 'media' && it.live;

/** Drops group markers with nothing left between them (their content was culled). */
function pruneGroups(items) {
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < items.length - 1; i++) {
      if (items[i].t === 'begin' && items[i + 1].t === 'end') {
        items.splice(i, 2);
        changed = true;
        i--;
      }
    }
  }
  return items;
}

/** Cuts a display list into static runs and live parts; a group that holds a live item stays whole (live). */
function segmentsOf(items) {
  const segs = [];
  let run = null;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    let live = null;
    if (it.t === 'begin') {
      let d = 0;
      let j = i;
      for (; j < items.length; j++) {
        if (items[j].t === 'begin') d++;
        else if (items[j].t === 'end' && --d === 0) break;
      }
      const span = items.slice(i, j + 1);
      if (span.some(isLive)) {
        live = span;
        i = j;
      }
    } else if (isLive(it)) live = [it];
    if (live) {
      segs.push({ live: true, items: live, fixed: live.some((x) => x.fixed) });
      run = null;
    } else {
      if (!run) segs.push((run = { live: false, items: [], canvas: null }));
      run.items.push(it);
    }
  }
  return segs;
}

/** Is `c` a CSS colour with no transparency (rgb(), or rgba() / color() with alpha 1)? */
const solid = (c) => !!c && (/^rgb\(/.test(c) || /^rgba\(.*,\s*1\)$/.test(c) || (/^#/.test(c) && (c.length === 4 || c.length === 7)));
/** A box item that paints solid colour over all of itself, as it scrolls with the page. */
function solidBox(it) {
  if (it.t !== 'box' || !it.bg || it.fixed || it.M || it.alpha < 1 || it.clips.length || it.animated) return false;
  if (it.radii && it.radii.some((q) => q[0] > 0 || q[1] > 0)) return false;
  if (it.bgClip && it.bgClip !== 'border-box' && it.bgClip !== 'padding-box') return false;
  return solid(it.bg);
}
const NO_INSET = [0, 0, 0, 0];
/** How much wider than asked a region is walked again for `need` (CSS px). */
const NEED_MORE = 32;
/** How far apart the points are that the opaque test checks (CSS px). */
const OPAQUE_GRID = 8;

export function createCapture(options = {}) {
  const opt = { ...DEFAULTS, ...options };
  const root = opt.root || document.body;
  const scaleOf = () => opt.scale || Math.min(window.devicePixelRatio || 1, 2);
  const targets = new Map(); // el -> { visible }
  const regions = new Set();
  const listeners = new Set();
  const pendingEls = new Set();
  let everything = true; // re-walk every region on the next flush
  let raf = 0;
  let tick = 0;
  const stats = { scans: 0, last: null, regionsWalked: 0, walkMs: 0, paintMs: 0, paintPx: 0, flushMaxMs: 0, why: {} };

  const painter = createPainter({
    onAsset: () => {
      stats.why['all:asset'] = (stats.why['all:asset'] || 0) + 1;
      everything = true;
      schedule();
    },
  });

  const notify = (region) => {
    for (const fn of listeners) fn(region);
  };

  function isExcluded(n) {
    for (let e = n; e; e = e.parentElement || e.getRootNode?.().host) {
      const t = targets.get(e);
      if (t && !t.visible) return true;
      if (e === root) break;
    }
    return !!(opt.ignore && n.closest?.(opt.ignore));
  }

  // --- Regions ------------------------------------------------------------------------------

  function makeRegion(el, o) {
    const region = {
      el,
      pad: o.pad ?? opt.pad,
      visible: !!o.visible,
      rect: null,
      want: null, // { x0, y0, x1, y1 } page px: more to capture on the next walk (need)
      area: null, // { x0, y0, x1, y1 } viewport px when walked
      sx: 0,
      sy: 0,
      segments: [],
      kinds: new Set(),
      direct: null,
      live: false,
      animated: false,
      hasFixed: false,
      opaque: false,
      version: 0,
      frame: 0,
      dirty: true,
      walkedAt: 0,
      stats: { items: 0, paintMs: 0 },
      banded: !!opt.bands && o.bands !== false,
      bands: new Map(), // band index -> { canvas, dirty, animated, kinds }
      bx: null, // { x0, x1 } page px: the bands' width
      bandH: 0,
      /** Draws what is behind the target with viewport point (box.left, box.top) at the context origin. */
      draw(ctx, box) {
        return drawRegion(region, ctx, box);
      },
      /** Draws only the static layers under the first live one (the rest: gpuLayers). */
      drawBase(ctx, box) {
        // (bands: all of it is in gpuLayers)
        if (region.banded) return true;
        return drawRegion(region, ctx, box, true);
      },
      /**
       * Everything above drawBase as layers for a GPU compositor, in CSS px from (box.left, box.top):
       * live media as { source, version, dst, uv, clip, alpha }, static layers above them as canvases.
       * null when a live part can't be handed over that way (a transform, a clip-path, a group).
       */
      gpuLayers(box) {
        return gpuLayersOf(region, box);
      },
      /** key() without the live frames: changes when drawBase() would draw something different. */
      keyStatic() {
        if (region.banded) return `b${region.version}`; // (drawBase draws nothing: scrolling changes nothing in it)
        const [dx, dy] = shiftOf(region);
        return `${region.version}:${dx.toFixed(2)}:${dy.toFixed(2)}`;
      },
      /** What it shows, wherever the target is: changes with each walk and each live frame. */
      contentKey() {
        return `${region.version}:${region.live ? region.frame : 0}`;
      },
      /**
       * Make sure what was captured reaches at least `rect` (viewport px now): when it does not,
       * the region is walked again at once, NEED_MORE px wider still, before this returns.
       */
      need(rect) {
        if (!region.area) return;
        const [dx, dy] = shiftOf(region);
        const a = region.area;
        if (rect.left >= a.x0 - dx - 0.5 && rect.top >= a.y0 - dy - 0.5 && rect.right <= a.x1 - dx + 0.5 && rect.bottom <= a.y1 - dy + 0.5) return;
        const sx = window.scrollX;
        const sy = window.scrollY;
        region.want = { x0: rect.left - NEED_MORE + sx, y0: rect.top - NEED_MORE + sy, x1: rect.right + NEED_MORE + sx, y1: rect.bottom + NEED_MORE + sy };
        region.dirty = 'need';
        flush();
      },
      /** A string that changes whenever draw() would draw something different. */
      key() {
        const [dx, dy] = shiftOf(region);
        return `${region.version}:${region.live ? region.frame : 0}:${dx.toFixed(2)}:${dy.toFixed(2)}`;
      },
      invalidate() {
        region.dirty = true;
        schedule();
      },
    };
    return region;
  }

  // Scroll velocity (px per ms, smoothed), for capturing ahead while scrolling.
  const velocity = { x: 0, y: 0, at: 0, sx: window.scrollX, sy: window.scrollY };
  function trackScroll(now) {
    const dt = now - velocity.at;
    const dx = window.scrollX - velocity.sx;
    const dy = window.scrollY - velocity.sy;
    if (dt > 0 && dt < 200) {
      velocity.x = velocity.x * 0.5 + (dx / dt) * 0.5;
      velocity.y = velocity.y * 0.5 + (dy / dt) * 0.5;
    } else if (dt >= 200) {
      velocity.x = dx && dt < 1000 ? dx / dt : 0;
      velocity.y = dy && dt < 1000 ? dy / dt : 0;
    }
    velocity.at = now;
    velocity.sx = window.scrollX;
    velocity.sy = window.scrollY;
  }

  /** How far the page content moved since the region was walked (window scroll). */
  const shiftOf = (r) => (r.hasFixed ? [0, 0] : [window.scrollX - r.sx, window.scrollY - r.sy]);

  /** Is the target (now at viewport `rect`) still inside what was captured? */
  function covers(r, rect) {
    if (!r.area) return false;
    const [dx, dy] = shiftOf(r);
    const a = r.area;
    return rect.left >= a.x0 - dx - 0.5 && rect.top >= a.y0 - dy - 0.5 && rect.right <= a.x1 - dx + 0.5 && rect.bottom <= a.y1 - dy + 0.5;
  }

  // --- Walking and layers -------------------------------------------------------------------

  function flush() {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    const now = performance.now();
    trackScroll(now);
    const banded = flushBands(now);
    const due = [];
    for (const r of regions) {
      if (r.banded || !r.el.isConnected) continue;
      const rect = r.el.getBoundingClientRect();
      r.rect = rect;
      if (rect.width < 1 || rect.height < 1) continue;
      const why = everything ? 'everything' : r.dirty ? (r.dirty === true ? 'dirty' : r.dirty) : !covers(r, rect) ? 'cover' : r.hasFixed && (window.scrollX !== r.sx || window.scrollY !== r.sy) ? 'fixed' : r.animated ? 'animated' : null;
      if (why) {
        stats.why[why] = (stats.why[why] || 0) + 1;
        due.push(r);
      }
    }
    // Mutations: only the regions whose captured area the changed element overlaps.
    if (pendingEls.size) {
      for (const el of pendingEls) {
        if (!el.isConnected) continue;
        const q = el.getBoundingClientRect();
        for (const r of regions) {
          if (r.banded || due.includes(r) || !r.area) continue;
          const [dx, dy] = shiftOf(r);
          if (q.right > r.area.x0 - dx && q.left < r.area.x1 - dx && q.bottom > r.area.y0 - dy && q.top < r.area.y1 - dy) due.push(r);
        }
      }
      pendingEls.clear();
    }
    everything = false;
    if (!due.length) return banded;

    // Scrolling: capture further ahead in the direction the page moves (how far = speed x
    // scrollAhead ms, at most maxAhead px), so a fixed target over scrolling content re-walks
    // every few hundred ms instead of every few frames.
    const ax = Math.min(opt.maxAhead, Math.abs(velocity.x) * opt.scrollAhead);
    const ay = Math.min(opt.maxAhead, Math.abs(velocity.y) * opt.scrollAhead);
    for (const r of due) {
      const q = r.rect;
      r.area = {
        x0: q.left - r.pad - (velocity.x < 0 ? ax : 0),
        y0: q.top - r.pad - (velocity.y < 0 ? ay : 0),
        x1: q.right + r.pad + (velocity.x > 0 ? ax : 0),
        y1: q.bottom + r.pad + (velocity.y > 0 ? ay : 0),
      };
      const w = r.want;
      if (w) {
        const sx = window.scrollX;
        const sy = window.scrollY;
        r.area.x0 = Math.min(r.area.x0, w.x0 - sx);
        r.area.y0 = Math.min(r.area.y0, w.y0 - sy);
        r.area.x1 = Math.max(r.area.x1, w.x1 - sx);
        r.area.y1 = Math.max(r.area.y1, w.y1 - sy);
        r.want = null;
      }
    }
    const tScan = performance.now();
    const res = scan(root, due.map((r) => r.area), { targets, ignore: opt.ignore, pageBackground: opt.pageBackground, pageColor: opt.pageColor, fast: opt.fast });
    const tWalked = performance.now();
    stats.walkMs += tWalked - tScan;
    stats.scans++;
    stats.regionsWalked += due.length;
    stats.last = { ...res.stats, regions: due.length };
    scrollers = res.scrollers;
    const scale = scaleOf();
    for (const r of due) build(r, res.items, scale, now);
    const tBuilt = performance.now();
    stats.paintMs += tBuilt - tWalked;
    stats.flushMaxMs = Math.max(stats.flushMaxMs, tBuilt - tScan);
    watchMedia();
    for (const r of due) notify(r);
    return due;
  }

  // --- Bands (opt.bands) ---------------------------------------------------------------------

  const bandPool = []; // canvases of dropped bands, for reuse (a few)
  let bandSeq = 0; // each band picture's version (a GPU compositor uploads a source again when it changes)
  let bandPx = 0; // device px of all band canvases
  const dropBand = (r, i) => {
    const b = r.bands.get(i);
    if (b?.canvas) {
      bandPx -= b.canvas.width * b.canvas.height;
      if (bandPool.length < 6) bandPool.push(b.canvas);
      else freeCanvas(b.canvas);
    }
    r.bands.delete(i);
  };
  /** Past the cache's size: drops the least recently used bands, never ones a region is using now. */
  function trimBands(capPx) {
    if (bandPx <= capPx) return;
    const all = [];
    for (const r of regions) for (const [i, b] of r.bands) if (i < r.keep0 || i > r.keep1) all.push({ r, i, used: b.used });
    all.sort((a, b) => a.used - b.used);
    for (const e of all) {
      if (bandPx <= capPx) break;
      dropBand(e.r, e.i);
    }
  }
  /** Back to the one-area capture (live media or fixed content behind it), from the next walk. */
  function unband(r, media = false) {
    for (const i of [...r.bands.keys()]) dropBand(r, i);
    r.banded = false;
    r.unbandedBy = media ? 'media' : 'fixed'; // (media: back to bands when it stops playing)
    r.bx = null;
    r.area = null;
    r.dirty = true;
  }

  /**
   * Keeps every band region's bands current: the bands behind the target (and anything `need`
   * asked for) now, the ones ahead a few a frame. Returns the regions whose picture changed.
   */
  function flushBands(now) {
    const list = [...regions].filter((r) => r.banded && r.el.isConnected);
    if (!list.length) return [];
    const cfg = typeof opt.bands === 'object' && opt.bands ? opt.bands : {};
    const sx = window.scrollX;
    const sy = window.scrollY;
    const v = velocity.y;
    const ahead = 64 + Math.min(opt.maxAhead, Math.abs(v) * opt.scrollAhead);
    const jobs = []; // { r, i, sync }
    const pending = [];
    const changed = new Set();
    for (const r of list) {
      const q = r.el.getBoundingClientRect();
      r.rect = q;
      if (q.width < 1 || q.height < 1) continue;
      // page px
      let nx0 = q.left + sx - r.pad;
      let nx1 = q.right + sx + r.pad;
      let ny0 = q.top + sy - r.pad;
      let ny1 = q.bottom + sy + r.pad;
      if (r.want) {
        nx0 = Math.min(nx0, r.want.x0);
        nx1 = Math.max(nx1, r.want.x1);
        ny0 = Math.min(ny0, r.want.y0);
        ny1 = Math.max(ny1, r.want.y1);
        r.want = null;
      }
      // a new width (the target moved sideways past the bands, or grew): start over
      if (everything && r.bands.size) {
        stats.why['dirty:everything'] = (stats.why['dirty:everything'] || 0) + 1;
        for (const b of r.bands.values()) b.dirty = true; // (kept, shown until walked again)
      }
      if (!r.bx || nx0 < r.bx.x0 || nx1 > r.bx.x1) {
        if (r.bands.size) {
          changed.add(r);
          stats.why['reset-width'] = (stats.why['reset-width'] || 0) + 1;
        }
        for (const i of [...r.bands.keys()]) dropBand(r, i);
        // at least the window's width (+ pad): a glass that moves sideways (a lens, a knob, a
        // tab bar's selection) stays inside its bands
        r.bx = { x0: Math.floor(Math.min(nx0, sx - r.pad) - BAND_SLACK), x1: Math.ceil(Math.max(nx1, sx + window.innerWidth + r.pad) + BAND_SLACK) };
        r.bandH = cfg.height || Math.max(128, Math.min(512, Math.ceil((q.height + 2 * r.pad) / 32) * 32));
      }
      const B = r.bandH;
      // the page under it changed (a walk asked for by invalidate / an animation / a scroll box)
      if (r.dirty && r.dirty !== 'need' && r.bands.size) {
        stats.why[`dirty:${r.dirty === true ? (r.animated ? 'animated' : 'invalidate') : r.dirty}`] = (stats.why[`dirty:${r.dirty === true ? (r.animated ? 'animated' : 'invalidate') : r.dirty}`] || 0) + 1;
        for (const b of r.bands.values()) b.dirty = true;
      }
      r.dirty = false;
      // mutations: only the bands the changed element overlaps
      for (const el of pendingEls) {
        if (!el.isConnected) continue;
        const e = el.getBoundingClientRect();
        if (e.right + sx <= r.bx.x0 || e.left + sx >= r.bx.x1) continue;
        for (const [i, b] of r.bands) {
          if (e.bottom + sy > i * B && e.top + sy < (i + 1) * B) {
            if (!b.dirty) {
              const k = `dirty:mut:${el.tagName}.${String(el.className || '').split(' ')[0]}`;
              stats.why[k] = (stats.why[k] || 0) + 1;
            }
            b.dirty = true;
          }
        }
      }
      const i0 = Math.floor(ny0 / B);
      const i1 = Math.floor((ny1 - 0.001) / B);
      const p0 = Math.floor((ny0 - (v < 0 ? ahead : 64)) / B);
      const p1 = Math.floor((ny1 + (v > 0 ? ahead : 64)) / B);
      // (bands out of this range stay cached: trimBands drops the least recently used past the cap)
      for (let i = p0; i <= p1; i++) {
        const b = r.bands.get(i);
        if (b) b.used = now;
      }
      r.keep0 = p0;
      r.keep1 = p1;
      for (let i = i0; i <= i1; i++) {
        const b = r.bands.get(i);
        if (!b || b.dirty) jobs.push({ r, i, sync: true, why: b ? 'dirty' : 'missing' });
      }
      for (let i = p0; i <= p1; i++) {
        if (i >= i0 && i <= i1) continue;
        const b = r.bands.get(i);
        if (!b || b.dirty) pending.push({ r, i, d: i < i0 ? i0 - i : i - i1 });
      }
      r.need0 = i0;
      r.need1 = i1;
    }
    // ahead: the nearest first, a few a frame
    pending.sort((a, b) => a.d - b.d);
    // (a fling outruns 2 a frame: more while the page moves fast)
    const prefetch = (cfg.prefetch ?? 2) * (Math.abs(v) > 1.5 ? 2 : 1);
    for (const j of pending.slice(0, prefetch)) jobs.push(j);
    if (jobs.length) {
      const areas = jobs.map(({ r, i }) => ({ x0: r.bx.x0 - sx, y0: i * r.bandH - sy, x1: r.bx.x1 - sx, y1: (i + 1) * r.bandH - sy }));
      const t0 = performance.now();
      const res = scan(root, areas, { targets, ignore: opt.ignore, pageBackground: opt.pageBackground, pageColor: opt.pageColor, fast: opt.fast });
      const t1 = performance.now();
      stats.walkMs += t1 - t0;
      stats.scans++;
      stats.last = { ...res.stats, regions: jobs.length };
      scrollers = res.scrollers;
      const scale = scaleOf();
      jobs.forEach((j, k) => {
        if (!j.r.banded) return; // (gone back to one area meanwhile)
        const wk = j.sync ? `band-${j.why}` : 'ahead';
        stats.why[wk] = (stats.why[wk] || 0) + 1;
        if (buildBand(j.r, j.i, areas[k], res.items, scale)) changed.add(j.r);
      });
      const t2 = performance.now();
      stats.paintMs += t2 - t1;
      stats.flushMaxMs = Math.max(stats.flushMaxMs, t2 - t0);
      stats.regionsWalked += jobs.length;
    }
    for (const r of list) {
      if (!r.banded || !r.bx || r.need0 === undefined) continue;
      // what is captured, as one area: the unbroken run of fresh bands round the target
      let lo = r.need0;
      let hi = r.need1;
      while (r.bands.get(lo - 1)?.dirty === false) lo--;
      while (r.bands.get(hi + 1)?.dirty === false) hi++;
      r.sx = sx;
      r.sy = sy;
      r.area = { x0: r.bx.x0 - sx, y0: lo * r.bandH - sy, x1: r.bx.x1 - sx, y1: (hi + 1) * r.bandH - sy };
      r.scale = scaleOf();
      r.hasFixed = false;
      r.live = false;
      r.opaque = false;
      r.direct = null;
      r.segments = [];
      let animated = false;
      const kinds = new Set();
      for (const b of r.bands.values()) {
        if (b.animated) animated = true;
        for (const k of b.kinds) kinds.add(k);
      }
      r.animated = animated;
      r.kinds = kinds;
      r.walkedAt = now;
    }
    const out = [...changed].filter((r) => r.banded);
    for (const r of out) {
      r.version++;
      notify(r);
    }
    if (jobs.length) {
      watchMedia();
      trimBands((cfg.cacheMP ?? 16) * 1e6);
    }
    // more to fetch ahead: on the next frame
    if (pending.length > prefetch) schedule();
    return out;
  }

  /** Walks one band into its canvas. Returns true when it replaced something the region showed. */
  function buildBand(r, i, a, all, scale) {
    const items = pruneGroups(all.filter((it) => intersects(it, a) && !(it.owners && it.owners.includes(r.el))));
    // live media (a playing video, a canvas) or fixed content can't be slid with the page: the
    // one-area capture. A paused video is a still picture: in the band (captured again on 'play').
    const still = (it) => it.kind === 'video' && (it.el.paused || it.el.ended);
    const stop = items.find((it) => (isLive(it) && !still(it)) || (it.fixed && it.t !== 'fill'));
    if (stop) {
      const why = `unband:${stop.fixed ? 'fixed' : stop.kind}:${stop.el?.tagName || ''}.${String(stop.el?.className || '').split(' ')[0]}`;
      stats.why[why] = (stats.why[why] || 0) + 1;
      unband(r, !stop.fixed);
      return false;
    }
    const old = r.bands.get(i);
    const w = Math.max(1, Math.ceil((r.bx.x1 - r.bx.x0) * scale));
    const h = Math.max(1, Math.round(r.bandH * scale));
    const canvas = old?.canvas || bandPool.pop() || document.createElement('canvas');
    if (old?.canvas) bandPx -= canvas.width * canvas.height;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    bandPx += w * h;
    // (opt.cpuCanvases: in CPU memory, so handing it to WebGL is a copy, not a wait for the GPU)
    const ctx = canvas.getContext('2d', opt.cpuCanvases ? { willReadFrequently: true } : undefined);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, r.bx.x1 - r.bx.x0, r.bandH);
    painter.paint(ctx, items, a.x0, a.y0, scale, a);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    stats.paintPx += w * h;
    if (opt.postProcess) opt.postProcess(canvas, r);
    const media = new Set(items.filter(still).map((it) => it.el));
    r.bands.set(i, { canvas, dirty: false, animated: items.some((it) => it.animated), kinds: new Set(items.map((it) => it.kind)), media, version: ++bandSeq, used: performance.now() });
    // a band it already had, captured again: what it shows changed (and the region's first picture)
    return !!old || r.version === 0;
  }

  /** Draws a band region: each band where the page has it now, edges on whole device pixels (no seams). */
  function drawBands(r, ctx, box) {
    if (!r.bx) return false;
    const m = ctx.getTransform();
    const kx = Math.hypot(m.a, m.b) || 1;
    const ky = Math.hypot(m.c, m.d) || 1;
    const B = r.bandH;
    const x0 = Math.round((r.bx.x0 - window.scrollX - box.left) * kx) / kx;
    const x1 = Math.round((r.bx.x1 - window.scrollX - box.left) * kx) / kx;
    const top = (i) => Math.round((i * B - window.scrollY - box.top) * ky) / ky;
    let any = false;
    for (const [i, b] of r.bands) {
      if (!b.canvas || i < r.keep0 - 1 || i > r.keep1 + 1) continue;
      const y0 = top(i);
      ctx.drawImage(b.canvas, x0, y0, x1 - x0, top(i + 1) - y0);
      any = true;
    }
    return any;
  }

  function build(r, all, scale, now) {
    const t0 = performance.now();
    const a = r.area;
    const items = pruneGroups(all.filter((it) => intersects(it, a) && !(it.owners && it.owners.includes(r.el))));
    // Cut at live items: static runs are painted once, live ones on every draw.
    const segs = segmentsOf(items);
    const old = r.segments.filter((s) => !s.live && s.canvas).map((s) => s.canvas);
    const w = Math.max(1, Math.ceil((a.x1 - a.x0) * scale));
    const h = Math.max(1, Math.ceil((a.y1 - a.y0) * scale));
    for (const s of segs) {
      if (s.live) continue;
      const canvas = old.shift() || document.createElement('canvas');
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, w, h);
      painter.paint(ctx, s.items, a.x0, a.y0, scale, a);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      stats.paintPx += w * h;
      if (opt.postProcess) opt.postProcess(canvas, r);
      s.canvas = canvas;
    }
    for (const c of old) freeCanvas(c); // (fewer static layers than before)
    r.segments = segs;
    r.kinds = new Set(items.map((it) => it.kind));
    r.live = segs.some((s) => s.live);
    r.animated = items.some((it) => it.animated);
    // Opaque: plain, unclipped boxes of solid colour that scroll with the page cover all of the
    // area (checked on a grid, OPAQUE_GRID px apart), so nothing painted under them (nor anything a
    // consumer paints under the region) shows. `from`: every point is covered by a box from there on.
    let from = 0;
    r.opaque = false;
    // (only the part of the area inside the document can ever show)
    const de = document.documentElement;
    const inDoc = { x0: Math.max(a.x0, -window.scrollX), y0: Math.max(a.y0, -window.scrollY), x1: Math.min(a.x1, de.scrollWidth - window.scrollX), y1: Math.min(a.y1, de.scrollHeight - window.scrollY) };
    const covers = [];
    for (let i = 0, depth = 0; i < items.length; i++) {
      const it = items[i];
      if (it.t === 'begin') depth++;
      else if (it.t === 'end') depth--;
      else if (!depth && solidBox(it)) covers.push(i);
    }
    if (covers.length && inDoc.x1 > inDoc.x0 && inDoc.y1 > inDoc.y0) {
      const nx = Math.max(2, Math.ceil((inDoc.x1 - inDoc.x0) / OPAQUE_GRID) + 1);
      const ny = Math.max(2, Math.ceil((inDoc.y1 - inDoc.y0) / OPAQUE_GRID) + 1);
      let low = Infinity;
      for (let j = 0; j < ny && low >= 0; j++) {
        const y = inDoc.y0 + ((inDoc.y1 - inDoc.y0) * j) / (ny - 1);
        for (let k = 0; k < nx; k++) {
          const x = inDoc.x0 + ((inDoc.x1 - inDoc.x0) * k) / (nx - 1);
          // the topmost solid box over this point
          let top = -1;
          for (let c = covers.length - 1; c >= 0; c--) {
            const it = items[covers[c]];
            const ins = it.bgClip === 'padding-box' && it.bw ? it.bw : NO_INSET;
            if (x >= it.x + ins[3] && x <= it.x + it.w - ins[1] && y >= it.y + ins[0] && y <= it.y + it.h - ins[2]) {
              top = covers[c];
              break;
            }
          }
          if (top < 0) {
            low = -1;
            break;
          }
          if (top < low) low = top;
        }
      }
      if (low >= 0 && low !== Infinity) {
        r.opaque = true;
        from = low;
      }
    }
    r.hasFixed = items.some((it, i) => i >= from && it.fixed && it.t !== 'fill');
    r.sx = window.scrollX;
    r.sy = window.scrollY;
    r.scale = scale;
    // Content awareness: the topmost thing in the area — if it is one image / video / canvas that
    // covers the whole target, a consumer can draw (or texture) that source straight.
    r.direct = null;
    const q = r.rect;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.t === 'begin' || it.t === 'end') {
        if (it.t === 'end') break; // (inside a group: composited, not one source)
        continue;
      }
      if (it.qx + it.qw <= q.left || it.qx >= q.right || it.qy + it.qh <= q.top || it.qy >= q.bottom) continue;
      if (it.t === 'media' && !it.M && it.x <= q.left && it.y <= q.top && it.x + it.w >= q.right && it.y + it.h >= q.bottom && !it.clips.length && it.alpha === 1) r.direct = { kind: it.kind, el: it.el, item: it };
      break;
    }
    r.version++;
    r.dirty = false;
    r.walkedAt = now;
    r.stats = { items: items.length, segments: segs.length, paintMs: performance.now() - t0 };
  }

  /**
   * A band region as GPU layers: each band where the page has it now (exact: the compositor puts
   * the edges on whole pixels of what it composites into), marked `page` (fixed to the page: a
   * compositor with a sliding backdrop composites them once and slides them with it). All the
   * bands kept round the target, so a backdrop painted with wide margins has them there too.
   */
  function bandLayersOf(r, box) {
    syncRegion(r);
    if (!r.bx) return null;
    const B = r.bandH;
    const x0 = r.bx.x0 - window.scrollX - box.left;
    const w = r.bx.x1 - r.bx.x0;
    const lo = Math.min(r.need0, r.keep0 ?? r.need0) - 1;
    const hi = Math.max(r.need1, r.keep1 ?? r.need1) + 1;
    const out = [];
    for (const [i, b] of r.bands) {
      if (!b.canvas || i < lo || i > hi) continue;
      out.push({ source: b.canvas, version: b.version, page: true, dst: { x: x0, y: i * B - window.scrollY - box.top, w, h: B } });
    }
    return out;
  }

  function gpuLayersOf(r, box) {
    if (r.banded) return bandLayersOf(r, box);
    if (!r.area || !r.live) return null;
    const [dx, dy] = shiftOf(r);
    const a = r.area;
    const out = [];
    let above = false;
    for (const s of r.segments) {
      if (s.live) {
        above = true;
        if (s.items.length !== 1) return null;
        const it = s.items[0];
        if (it.M || it.clips.some((c) => c.shape || c.M)) return null;
        const d = painter.drawable(it);
        if (!d) continue;
        const iw = d.videoWidth || d.naturalWidth || d.width;
        const ih = d.videoHeight || d.naturalHeight || d.height;
        if (!iw || !ih) continue;
        const sx = (it.fixed ? 0 : dx) + box.left;
        const sy = (it.fixed ? 0 : dy) + box.top;
        const [fx, fy, fw, fh] = fitPlacement(it.fit, it.opos, iw, ih, it.w, it.h);
        const x0 = it.x + fx;
        const y0 = it.y + fy;
        const cx0 = Math.max(x0, it.x);
        const cy0 = Math.max(y0, it.y);
        const cx1 = Math.min(x0 + fw, it.x + it.w);
        const cy1 = Math.min(y0 + fh, it.y + it.h);
        if (cx1 <= cx0 || cy1 <= cy0) continue;
        // One rounded clip: the box ∩ every overflow clip, with the largest corner among them.
        let c0x = it.box.x;
        let c0y = it.box.y;
        let c1x = it.box.x + it.box.w;
        let c1y = it.box.y + it.box.h;
        let rad = it.radii ? it.radii[0][0] : 0;
        for (const c of it.clips) {
          c0x = Math.max(c0x, c.x);
          c0y = Math.max(c0y, c.y);
          c1x = Math.min(c1x, c.x + c.w);
          c1y = Math.min(c1y, c.y + c.h);
          if (c.r) rad = Math.max(rad, c.r[0][0]);
        }
        out.push({
          source: d,
          version: r.frame,
          dst: { x: cx0 - sx, y: cy0 - sy, w: cx1 - cx0, h: cy1 - cy0 },
          uv: { u0: (cx0 - x0) / fw, v0: (cy0 - y0) / fh, u1: (cx1 - x0) / fw, v1: (cy1 - y0) / fh },
          clip: { x: c0x - sx, y: c0y - sy, w: c1x - c0x, h: c1y - c0y, r: rad },
          alpha: it.alpha,
        });
      } else if (above && s.canvas) {
        out.push({ source: s.canvas, version: r.version, dst: { x: a.x0 - dx - box.left, y: a.y0 - dy - box.top, w: a.x1 - a.x0, h: a.y1 - a.y0 } });
      }
    }
    return out;
  }

  /** opt.sync: captures first when the region is out of date (moved past what it holds, changed). */
  function syncRegion(r) {
    if (!opt.sync) return;
    const rect = r.el.getBoundingClientRect();
    r.rect = rect;
    if (r.dirty || everything || pendingEls.size || !covers(r, rect) || (r.hasFixed && (window.scrollX !== r.sx || window.scrollY !== r.sy))) flush();
  }

  function drawRegion(r, ctx, box, baseOnly = false) {
    syncRegion(r);
    if (r.banded) return drawBands(r, ctx, box);
    if (!r.area) return false;
    const [dx, dy] = shiftOf(r);
    const a = r.area;
    const x = a.x0 - dx - box.left;
    const y = a.y0 - dy - box.top;
    const w = a.x1 - a.x0;
    const h = a.y1 - a.y0;
    for (const s of r.segments) {
      if (baseOnly && s.live) break;
      if (s.live) painter.paint(ctx, s.items, box.left + (s.fixed ? 0 : dx), box.top + (s.fixed ? 0 : dy), r.scale || 1);
      else if (s.canvas) ctx.drawImage(s.canvas, x, y, w, h);
    }
    return true;
  }

  // --- Staying current ----------------------------------------------------------------------

  let scrollers = new Set();
  const mo = new MutationObserver((records) => {
    let any = false;
    for (const rec of records) {
      let n = rec.target;
      if (n.nodeType !== 1) n = n.parentElement;
      if (!n || isExcluded(n)) continue;
      pendingEls.add(n);
      any = true;
    }
    if (any) schedule();
  });
  mo.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });

  // Light / dark mode and other page-wide switches: a class or attribute on <html> / <body> (often
  // outside the root) or the system colour scheme recolours everything without one change inside
  // the root, so the observer above never saw it and the glass kept showing the old colours.
  const onPageWide = () => {
    stats.why['all:page-wide'] = (stats.why['all:page-wide'] || 0) + 1;
    everything = true;
    schedule();
  };
  const pageMo = new MutationObserver((records) => {
    // (the glass's own bookkeeping on <html> / <body> is not a change of the page)
    if (records.some((r) => !(r.attributeName || '').startsWith('data-glass'))) onPageWide();
  });
  for (const el of [document.documentElement, document.body]) if (el && el !== root) pageMo.observe(el, { attributes: true });
  const schemeQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
  schemeQuery?.addEventListener?.('change', onPageWide);

  // (only a real change of the root's size: iOS reports its box again while the address bar
  // slides in and out, and every band was thrown away on each of those)
  let roSize = '';
  const ro = new ResizeObserver((entries) => {
    const b = entries[entries.length - 1]?.contentRect;
    const size = b ? `${Math.round(b.width)}x${Math.round(b.height)}` : '';
    if (size && size === roSize) return;
    roSize = size;
    stats.why['all:root-size'] = (stats.why['all:root-size'] || 0) + 1;
    everything = true;
    schedule();
  });
  ro.observe(root);

  const onScroll = (e) => {
    const t = e.target;
    if (t && t.nodeType === 1 && scrollers.has(t)) {
      for (const r of regions) if (r.area) r.dirty = 'scroller'; // (a scroll box moved its content: re-walk)
    }
    schedule();
  };
  // A window resize moves nothing on the page unless its width changed (the layout reflows):
  // Safari's address bar sliding in and out while scrolling changes only the height.
  let winW = window.innerWidth;
  const onResize = () => {
    if (window.innerWidth === winW) return schedule();
    winW = window.innerWidth;
    stats.why['all:resize'] = (stats.why['all:resize'] || 0) + 1;
    everything = true;
    schedule();
  };
  const onFonts = () => {
    stats.why['all:fonts'] = (stats.why['all:fonts'] || 0) + 1;
    everything = true;
    schedule();
  };
  const onLoad = (e) => {
    const t = e.target;
    if (t && t.nodeType === 1 && root.contains(t)) {
      pendingEls.add(t);
      schedule();
    }
  };
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  window.addEventListener('resize', onResize, { passive: true });
  document.addEventListener('load', onLoad, true);
  document.addEventListener('loadeddata', onLoad, true);
  // a video stopped: regions that left bands for live media try bands again
  const onStop = () => {
    for (const r of regions) {
      if (r.banded || r.unbandedBy !== 'media') continue;
      r.banded = true;
      r.bx = null;
      r.area = null;
      r.dirty = true;
    }
    schedule();
  };
  document.addEventListener('pause', onStop, true);
  document.addEventListener('ended', onStop, true);
  document.addEventListener(
    'play',
    (e) => {
      // a video a band holds as a still picture started playing: walk that band again
      for (const r of regions) for (const b of r.bands.values()) if (b.media?.has(e.target)) b.dirty = true;
      watchMedia();
      schedule();
    },
    true
  );
  document.fonts?.addEventListener?.('loadingdone', onFonts);

  // Live media: a video frame or a live canvas redraws its regions (no re-walk).
  const videoLoops = new Map(); // video -> handle
  let liveRaf = 0;
  function watchMedia() {
    const videos = new Set();
    let canvasLive = false;
    let animated = false;
    for (const r of regions) {
      if (r.animated) animated = true;
      for (const s of r.segments) {
        if (!s.live) continue;
        for (const it of s.items) {
          if (!isLive(it)) continue;
          if (it.kind === 'video') videos.add(it.el);
          else canvasLive = true;
        }
      }
    }
    for (const v of videos) {
      if (videoLoops.has(v) || !v.requestVideoFrameCallback) continue;
      const onFrame = () => {
        if (!videoLoops.has(v)) return;
        videoLoops.set(v, v.requestVideoFrameCallback(onFrame));
        for (const r of regions) {
          if (r.segments.some((s) => s.live && s.items.some((it) => it.el === v))) {
            r.frame++;
            notify(r);
          }
        }
      };
      videoLoops.set(v, v.requestVideoFrameCallback(onFrame));
    }
    for (const [v, h] of videoLoops) {
      if (!videos.has(v)) {
        v.cancelVideoFrameCallback?.(h);
        videoLoops.delete(v);
      }
    }
    // Live canvases, videos without requestVideoFrameCallback and running animations: every frame.
    const needsTick = canvasLive || animated || [...videos].some((v) => !v.requestVideoFrameCallback && !v.paused);
    if (needsTick && !liveRaf) {
      const loop = () => {
        liveRaf = -1; // (running: a watchMedia() from the flush below must not start a second loop)
        tick++;
        let again = false;
        for (const r of regions) {
          const canvasOrOld = r.segments.some((s) => s.live && s.items.some((it) => isLive(it) && (it.kind === 'canvas' || !it.el.requestVideoFrameCallback)));
          if (canvasOrOld) {
            r.frame++;
            notify(r);
            again = true;
          }
          if (r.animated) {
            r.dirty = true;
            again = true;
          }
        }
        if (regions.size && [...regions].some((r) => r.animated)) flush();
        liveRaf = again ? requestAnimationFrame(loop) : 0;
      };
      liveRaf = requestAnimationFrame(loop);
    }
  }

  function schedule() {
    if (!raf) raf = requestAnimationFrame(() => {
      raf = 0;
      flush();
    });
  }

  return {
    /** Registers a target: what is behind it gets captured. */
    add(el, o = {}) {
      targets.set(el, { visible: !!o.visible });
      const r = makeRegion(el, o);
      regions.add(r);
      // Its own box changes do not show in it, but they do in other captures when visible.
      schedule();
      return r;
    },
    remove(r) {
      regions.delete(r);
      // (its canvases' memory back now: see freeCanvas)
      for (const i of [...r.bands.keys()]) dropBand(r, i);
      for (const sg of r.segments) if (!sg.live) freeCanvas(sg.canvas);
      r.segments = [];
      if (![...regions].some((x) => x.el === r.el)) targets.delete(r.el);
      schedule();
    },
    /**
     * Paints what is behind an arbitrary viewport box (CSS px {left, top, width, height}) straight
     * into ctx, origin = the box's top-left: one small walk, nothing cached (sampling a colour).
     * o.withTargets: false paints the targets too; o.ignore replaces the ignore selector.
     */
    paintArea(ctx, box, o = {}) {
      const area = { x0: box.left, y0: box.top, x1: box.left + box.width, y1: box.top + box.height };
      // o.ignore / o.withTargets false: a different selection (e.g. the targets themselves included)
      const res = scan(root, [area], { targets: o.withTargets === false ? new Map() : targets, ignore: o.ignore ?? opt.ignore, pageBackground: opt.pageBackground, pageColor: opt.pageColor, fast: opt.fast });
      painter.paint(ctx, pruneGroups(res.items.filter((it) => intersects(it, area))), box.left, box.top, 1, area);
    },
    /** Marks elements as targets without a region of their own (left out of every capture). */
    exclude(el, visible = false) {
      targets.set(el, { visible });
    },
    regions,
    flush,
    invalidate() {
      everything = true;
      schedule();
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    get stats() {
      return { ...stats, tainted: painter.stats.tainted, pendingAssets: painter.stats.pending, frame: tick };
    },
    destroy() {
      mo.disconnect();
      pageMo.disconnect();
      schemeQuery?.removeEventListener?.('change', onPageWide);
      ro.disconnect();
      document.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('resize', onResize);
      document.removeEventListener('load', onLoad, true);
      document.removeEventListener('loadeddata', onLoad, true);
      document.removeEventListener('pause', onStop, true);
      document.removeEventListener('ended', onStop, true);
      document.fonts?.removeEventListener?.('loadingdone', onFonts);
      for (const [v, h] of videoLoops) v.cancelVideoFrameCallback?.(h);
      videoLoops.clear();
      cancelAnimationFrame(raf);
      if (liveRaf > 0) cancelAnimationFrame(liveRaf);
      liveRaf = 0;
      for (const r of regions) {
        for (const b of r.bands.values()) freeCanvas(b.canvas);
        for (const sg of r.segments) if (!sg.live) freeCanvas(sg.canvas);
      }
      for (const c of bandPool) freeCanvas(c);
      bandPool.length = 0;
      regions.clear();
      targets.clear();
    },
  };
}

export { scan } from './walker.js';
export { createPainter } from './paint.js';
