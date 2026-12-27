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
  ownedBy: null, // selector: a target never sees the inside of the nearest such ancestor of it (the control it belongs to)
  sync: true, // draw() captures first when its region is out of date (else it waits for the next frame)
  animatedEvery: 0, // ms between re-walks of a region with running CSS animations (0 = every frame)
  postProcess: null, // (canvas, region) => void, on each static layer after it is painted
  scrollAhead: 300, // ms of scrolling to capture ahead of a moving page
  maxAhead: 900, // px, at most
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
  const stats = { scans: 0, last: null, regionsWalked: 0 };

  const painter = createPainter({
    onAsset: () => {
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
      /** Draws what is behind the target with viewport point (box.left, box.top) at the context origin. */
      draw(ctx, box) {
        return drawRegion(region, ctx, box);
      },
      /** Draws only the static layers under the first live one (the rest: gpuLayers). */
      drawBase(ctx, box) {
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
        region.dirty = true;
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
    const due = [];
    for (const r of regions) {
      if (!r.el.isConnected) continue;
      const rect = r.el.getBoundingClientRect();
      r.rect = rect;
      if (rect.width < 1 || rect.height < 1) continue;
      if (everything || r.dirty || !covers(r, rect) || (r.hasFixed && (window.scrollX !== r.sx || window.scrollY !== r.sy)) || (r.animated && now - r.walkedAt >= Math.max(12, opt.animatedEvery))) due.push(r);
    }
    // Mutations: only the regions whose captured area the changed element overlaps.
    if (pendingEls.size) {
      for (const el of pendingEls) {
        if (!el.isConnected) continue;
        const q = el.getBoundingClientRect();
        for (const r of regions) {
          if (due.includes(r) || !r.area) continue;
          const [dx, dy] = shiftOf(r);
          if (q.right > r.area.x0 - dx && q.left < r.area.x1 - dx && q.bottom > r.area.y0 - dy && q.top < r.area.y1 - dy) due.push(r);
        }
      }
      pendingEls.clear();
    }
    everything = false;
    if (!due.length) return [];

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
    const res = scan(root, due.map((r) => r.area), { targets, ignore: opt.ignore, pageBackground: opt.pageBackground, pageColor: opt.pageColor, fast: opt.fast });
    stats.scans++;
    stats.regionsWalked += due.length;
    stats.last = { ...res.stats, regions: due.length };
    scrollers = res.scrollers;
    const scale = scaleOf();
    for (const r of due) build(r, res.items, scale, now);
    watchMedia();
    for (const r of due) notify(r);
    return due;
  }

  function build(r, all, scale, now) {
    const t0 = performance.now();
    const a = r.area;
    // (and never the inside of the control it belongs to: a slider's lens leaves out the slider's own knob)
    const own = opt.ownedBy ? r.el.parentElement?.closest(opt.ownedBy) : null;
    const items = pruneGroups(all.filter((it) => intersects(it, a) && !(it.owners && it.owners.includes(r.el)) && !(own && it.el && own.contains(it.el))));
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
      if (opt.postProcess) opt.postProcess(canvas, r);
      s.canvas = canvas;
    }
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

  function gpuLayersOf(r, box) {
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

  function drawRegion(r, ctx, box, baseOnly = false) {
    if (opt.sync) {
      const rect = r.el.getBoundingClientRect();
      r.rect = rect;
      if (r.dirty || everything || pendingEls.size || !covers(r, rect) || (r.hasFixed && (window.scrollX !== r.sx || window.scrollY !== r.sy))) flush();
    }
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

  const ro = new ResizeObserver(() => {
    everything = true;
    schedule();
  });
  ro.observe(root);

  const onScroll = (e) => {
    const t = e.target;
    if (t && t.nodeType === 1 && scrollers.has(t)) {
      for (const r of regions) if (r.area) r.dirty = true; // (a scroll box moved its content: re-walk)
    }
    schedule();
  };
  const onResize = () => {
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
  document.addEventListener('play', () => watchMedia(), true);
  document.fonts?.addEventListener?.('loadingdone', onResize);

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
      ro.disconnect();
      document.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('resize', onResize);
      document.removeEventListener('load', onLoad, true);
      document.removeEventListener('loadeddata', onLoad, true);
      document.fonts?.removeEventListener?.('loadingdone', onResize);
      for (const [v, h] of videoLoops) v.cancelVideoFrameCallback?.(h);
      videoLoops.clear();
      cancelAnimationFrame(raf);
      if (liveRaf > 0) cancelAnimationFrame(liveRaf);
      liveRaf = 0;
      regions.clear();
      targets.clear();
    },
  };
}

export { scan } from './walker.js';
export { createPainter } from './paint.js';
