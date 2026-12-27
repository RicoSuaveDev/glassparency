/**
 * =============================================================================
 * v2/engine/attachGlass.js — puts the 2.0 engine's glass INSIDE an element.
 * Glassparency 2.0 library (moved from the private lab's reference/engine2/
 * labGlass.js on 2026-12-13, code unchanged; the lab now imports it from here).
 * =============================================================================
 * The new engine (./engine.ts, bilalgursen/liquid-glass, MIT) draws every glass
 * with one shared WebGL2 context, then copies each result into a small 2D
 * <canvas> that lives INSIDE the glass's own element, behind its HTML. The
 * browser moves that canvas with the element, so glass and text can never
 * drift apart — and the glass sits ON TOP of the page, so an opaque page
 * background can't hide it (our 1.5.3 canvas sits UNDER the page: that is why
 * it was invisible in iOS WebKit).
 *
 * attachGlass(host, options) registers one glass:
 *   - adds the canvas (absolute, z-index -1, no pointer events) to `host`;
 *   - host becomes position:relative + isolation:isolate (so z-index -1 stays
 *     inside it, behind its text, above whatever is behind the host);
 *   - every frame the engine asks lens(): we answer with the host's shape,
 *     using the same defaults as their GlassLayer "clear" glass at rest
 *     (tuning to Apple is Phase 3 — this step only proves the renderer);
 *   - refraction.paint(back) draws what the capture engine captured
 *     behind the canvas (./pagePicture.js), right now.
 *
 * Not in this step (on purpose): press light, pull, squish/stretch, droplets,
 * rim mirror (reflection). Ours squish/stretch will drive the shape later —
 * it is NOT replaced by theirs.
 *
 * Returns dispose().
 * =============================================================================
 */
import { getGlassEngine, surfaceColorOf, DESIGN_HEIGHT } from './engine.ts';
import { drawBehind, gradeOnGpu, liveLayersFor, onLive, onPicture, onBackdrop, pictureNonce, slideOf } from './pagePicture.js';
import { ensureNoSelect } from './noSelect.js';
// (Plan Phase 1.2) 1.5.3's provider rules: can the engine draw here, and
// what to do when its WebGL context is lost (engine/glassState.js)
import { contextLost, glassMode, onGlassMode } from './glassState.js';
// GP2 engine change 13: custom outlines (SVG path, <svg> icon, text) — 1.5.3's own
// distance-field builder, unchanged (it imports nothing).
import { normalizeShape, shapeFieldFor, dropShapeField, shapeMaskCss, onShapesStale } from '../legacy/sdfShape.js';

/** Every glass attached now (repaintAll: 1.5.3's holdRender for the 2.0 engine). */
const LIVE = new Set();
let holdUntil = 0;
let holding = null; // the engine driver that keeps repainting, while one runs
/**
 * Paint every glass again on every frame for `ms` (1.5.3 GlassProvider's
 * holdRender(800) on transitionrun / animationstart): a CSS animation can move
 * what is behind glass, or glass itself, without telling anyone.
 */
export function repaintAll(ms = 0) {
  holdUntil = Math.max(holdUntil, performance.now() + ms);
  for (const g of LIVE) g.repaint();
  if (!ms || holding) return;
  const engine = glassMode() === 'on' ? getGlassEngine() : null;
  if (!engine) return;
  holding = engine.drive(() => {
    const on = performance.now() < holdUntil;
    if (on) for (const g of LIVE) g.repaint();
    else {
      holding?.();
      holding = null;
    }
    return on;
  });
}

/**
 * Motion without the engine (CSS glass: fallback / recovering): the same
 * `step(dt) => stillMoving` contract as engine.drive, on our own frames.
 */
function rafDrive(step) {
  let raf = 0;
  let last = performance.now();
  const tick = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (step(dt)) raf = requestAnimationFrame(tick);
    else raf = 0;
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}

/**
 * Their GlassLayer "clear" defaults at rest (press = 0), kept in one place.
 * Every one can be overridden per glass through attachGlass(host, options):
 *   tint        frost: how much the tint colour covers the backdrop (0–1)
 *   tintColor   CSS colour of that tint (default: white on light, black on dark)
 *   blur        frosted blur of the backdrop, CSS px (gaussian deviation)
 *   saturation  × how vivid the backdrop shows through (engine tune.saturation)
 *   shadow      drop shadow strength (their at-rest default 0.066)
 *   outline     { color: css, alpha, width } a flat line ON the edge
 *   grade       { name, points } — Apple-style brightness curve applied to the
 *               page picture (pagePicture.js "Material grades"); use with tint 0
 *   bezel       { depth, bend, zoom?, split?, shine? } — edge bend (negative bend = outward)
 *   rim         × their rim light (0 = none); fresnel/inner/reflection/caustic
 *               likewise (engine `tune` fields, 1 = their look)
 *   shadeHeight CSS px: shade this glass at ONE fixed scale (1 design unit =
 *               shadeHeight / DESIGN_HEIGHT px) whatever its size, so each
 *               glass is drawn at its own size, not as one 120-unit glass
 *               scaled to fit (user 2026-12-23: big buttons came out jagged).
 *               Unset = shaded for its own height, as before.
 *   supersample drawn with this many times its on-screen pixels (1–4) and
 *               shrunk onto its canvas: smooth edges on every detail of the
 *               rim (user 2026-12-23: 3x on buttons). Unset = 1.
 *   inset       CSS px the glass sits inside the element's box, all round
 *               (default 0).
 *   edgeSoftness on-screen px the outer edge fades out over, centred on
 *               it (anti-aliasing; user 2026-12-23). Unset = one drawn px.
 *   shape       a custom outline instead of the element's rounded box
 *               (engine change 13, 1.5.3's shape: { … }):
 *                 { path: 'M…', viewBox?, fillRule?: 'nonzero'|'evenodd', fit?: 'contain'|'fill' }
 *                 { svg: '<svg …>…</svg>', fit? }   (stroked icons work too)
 *                 { text: 'Hello' | true }          (true = the element's own text,
 *                                                    in its own computed font)
 *               The outline fills the element's box. Text glass makes the
 *               element's own glyphs see-through while it draws them (they
 *               stay selectable and readable by screen readers).
 */
export const CLEAR_DEFAULTS = {
  tint: 0.6, // frost: how much the tint colour covers the backdrop (GlassLayer `tint`)
  blur: 0, // frosted blur, CSS px (GlassLayer `blur`)
  shadow: 0.12 * 0.55,
  refract: 44, // lerp(44, 37, press) at rest
  magnify: 0,
  dispersion: 0.12,
  blurCenter: 0.35,
  blurEdge: 2.2,
};

/** host → { n: glasses on it, and its style / attribute from before the first } */
const HOSTS = new WeakMap();
/** The canvases our glass is drawn into (engine GP2 change 24: glass that other glass reads on the GPU). */
const GLASS_CANVASES = new WeakSet();
/** GP2 change 24 on: touch devices (window.__glassUnderGpu overrides, for testing); desktop keeps the CPU painter. */
const UNDER_GPU =
  typeof window !== 'undefined' && window.__glassUnderGpu !== undefined ? !!window.__glassUnderGpu : typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

/**
 * Engine GP2 change 24: runs a glass's `under` painter against a context that only records. When
 * all it does is draw other glass canvases with plain opacity (save / restore / globalAlpha /
 * filter 'none' / drawImage(canvas, x, y, w, h)), those draws come back as GPU layers (the engine
 * composites the other glass's last frame from a GPU copy: no readback, no upload) and the painter
 * is not run on the CPU. Anything else it does (a filter, a fill, a transform: the tab bar while it
 * is lifted) returns null, and the painter runs as before, so it looks exactly the same either way.
 */
function recordUnder(under, box) {
  let ok = true;
  let alpha = 1;
  let filter = 'none';
  const stack = [];
  const ops = [];
  const no = () => {
    ok = false;
  };
  const rec = new Proxy(
    {},
    {
      get(_, k) {
        if (k === 'save') return () => stack.push([alpha, filter]);
        if (k === 'restore')
          return () => {
            const st = stack.pop();
            if (st) [alpha, filter] = st;
          };
        if (k === 'drawImage')
          return (src, ...a) => {
            if (a.length !== 4 || (filter && filter !== 'none') || !GLASS_CANVASES.has(src)) return no();
            ops.push({ source: src, alpha, dst: { x: a[0], y: a[1], w: a[2], h: a[3] } });
          };
        if (k === 'globalAlpha') return alpha;
        if (k === 'filter') return filter;
        return no;
      },
      set(_, k, v) {
        if (k === 'globalAlpha') alpha = v;
        else if (k === 'filter') filter = v || 'none';
        else ok = false;
        return true;
      },
    }
  );
  try {
    under(rec, box);
  } catch {
    return null;
  }
  return ok ? ops : null;
}

export function attachGlass(host, options = {}) {
  // controls never select their label text (noSelect.js) — added on first use
  ensureNoSelect(pictureNonce());
  // The engine draws only while glassState says it can (1.5.3 provider
  // rules); otherwise the CSS glass look below, until it can again.
  let engine = null;
  const o = { ...CLEAR_DEFAULTS, ...options };

  // The canvas lives inside the host, behind its content (isolation keeps
  // z-index -1 from dropping below the host's own parent).
  // (What we change on the host is remembered, so dispose() can put it back:
  // a 1.5.3 element that live.js takes over after the engine drew it must end
  // up exactly as 1.5.3 had it — no data-glass-host (that would hide it from
  // the page picture), no forced isolation / position.)
  // Counted per host: two glasses can share one (the tab bar knob cross-fades
  // two looks), and only the LAST one to go puts the host back.
  let held = HOSTS.get(host);
  if (!held) {
    held = { n: 0, position: host.style.position, isolation: host.style.isolation, host: host.hasAttribute('data-glass-host') };
    HOSTS.set(host, held);
  }
  held.n += 1;
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  host.style.isolation = 'isolate';
  host.setAttribute('data-glass-host', '');
  const canvas = document.createElement('canvas');
  GLASS_CANVASES.add(canvas);
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute;z-index:-1;max-width:none;pointer-events:none;width:0;height:0';
  host.prepend(canvas);
  // 2.1 (engine GP2 change 17): the engine hands its frames over to a bitmap renderer where it can
  // (no copy); else a 2D context it copies into. (An engine made later, after a lost context, picks
  // the same way, so the context made here keeps fitting it.)
  // The context is made once an engine draws this glass (a canvas keeps the first kind it gets):
  // the engine may only come after the glass (glass mode still pending).
  let bitmap = null;
  let ctx = null;
  const ensureContext = () => {
    if (bitmap || ctx || !engine) return;
    if (engine.present === 'bitmap') bitmap = canvas.getContext('bitmaprenderer');
    if (!bitmap) ctx = canvas.getContext('2d');
    view.bitmap = bitmap;
    view.ctx = ctx;
  };
  const clearCanvas = () => {
    if (bitmap) bitmap.transferFromImageBitmap(null);
    else if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
  };

  // Measured on refresh (the engine asks for one when sizes may have changed).
  let w = 0;
  let h = 0;
  let corner = null; // px; null = pill
  // How much of this glass shows (its canvas's opacity), for two looks on one
  // host cross-fading (the tab bar knob: frosted at rest, clear while lifted).
  // At 0 the glass isn't drawn at all. Starts at options.opacity (default 1).
  let alpha = o.opacity ?? 1;
  if (alpha < 1) canvas.style.opacity = String(Math.max(0, alpha));
  let surface = [1, 1, 1];
  let color = [1, 1, 1];

  // Room around the glass for its drop shadow (as GlassLayer keeps at rest),
  // and for an outward bezel, which reads the page past the glass's own edge.
  const outward = o.bezel && o.bezel.bend < 0 ? Math.ceil(-o.bezel.bend) + 2 : 0;
  // GP2 change 8: a tail (o.tail, CSS px from the host centre) reaches past the host: room for it
  let PAD_X = Math.max(8, outward, o.tail ? 40 : 0);
  let PAD_TOP = Math.max(10, outward, o.tail ? 40 : 0);
  // GP2 (2026-12-23): Apple's ring shadow (o.apple.ring, CSS px) reaches its blur past the edge
  // moved down by its offset: room for it on each side (worked out every frame, as the tuner
  // changes it live through set()).
  // (Its sizes scale with the glass, as the engine's ringAt: (shorter side / 100)^sizeScale.)
  const ringRoom = () => {
    const r = o.apple && o.apple.ring;
    if (!r || !(r.amount > 0)) return null;
    const f = Math.pow(Math.max(1, Math.min(w, h)) / 100, r.sizeScale ?? 1);
    const reach = Math.max(0.01, r.blur ?? 8) * f + 1;
    const off = (r.offset ?? 4) * f;
    return { side: Math.ceil(reach), top: Math.ceil(Math.max(0, reach - off)), bottom: Math.ceil(reach + off) };
  };

  let lastBox = null; // (where the backdrop was last painted: the live layers are placed from it)
  let underGpu = null; // (engine GP2 change 24: the other glass under this one as GPU layers, this frame; null = none / painted on the CPU)
  const view = {
    canvas,
    ctx,
    bitmap,
    dirty: true,
    visible: true,
    step: () => false, // nothing animates in step 1
    // (1.5.3: CSS glass while the context is lost, then a rebuild — glassState.js)
    lost: () => contextLost(),
    lens: (refresh) => {
      if (refresh || !w) {
        w = host.offsetWidth;
        h = host.offsetHeight;
        const st = getComputedStyle(host);
        const px = parseFloat(st.borderTopLeftRadius) || 0;
        corner = px >= Math.min(w, h) / 2 - 0.5 ? null : px;
        const s = engine.resolveColor(surfaceColorOf(host.parentElement));
        surface = [s[0], s[1], s[2]];
        // Clear glass: white tint on a light page, black on a dark one (GlassLayer).
        const lum = 0.2126 * surface[0] + 0.7152 * surface[1] + 0.0722 * surface[2];
        const custom = o.tintColor ? engine.resolveColor(o.tintColor) : null;
        color = custom ? [custom[0], custom[1], custom[2]] : lum > 0.5 ? [1, 1, 1] : [0, 0, 0];
      }
      if (w < 2 || h < 2 || alpha <= 0) return null;
      const rect = host.getBoundingClientRect();
      // GP2 change 13: a custom outline's distance field (made for the glass's box below; while
      // the size keeps changing the last one is stretched, a new one follows once it holds).
      // None yet (an <svg> still loading, text with no glyphs): nothing is drawn until it is.
      const shape = shapeOf();
      // GP2 (2026-12-23, user: "bigger buttons ... using a preset shape size and stretching
      // it"): a host stretched UNEVENLY by CSS (our squish's stretch while a button is dragged:
      // 1.42 wide x 1.09 tall) stretched the glass drawn at its layout size, so a capsule's
      // round ends came out oval and its pixels were resampled. Apple's stretched glass keeps
      // its round ends: its real size changes. So then the glass is built at its stretched
      // on-screen size (gw x gh, corners kept round) and its canvas is scaled back by the
      // inverse of the stretch about the glass's centre (canvasUnstretch below), leaving it
      // exactly as drawn. Unscaled or evenly scaled glass: as before (gw = w, gh = h).
      const layout = layoutSize();
      const sx = layout.w > 0 ? rect.width / layout.w : 1;
      const sy = layout.h > 0 ? rect.height / layout.h : 1;
      const uneven = Math.abs(sx - sy) > 0.005 && sx > 0 && sy > 0;
      const gw = uneven ? w * sx : w;
      const gh = uneven ? h * sy : h;
      // Shaded for its own height, unless o.shadeHeight fixes the scale (GP2 2026-12-23, user:
      // "size the glass itself to the size of the button. DO NOT STRETCH ONE SINGULAR GLASS TO
      // FIT ALL"). The unit (CSS px per design unit) is h / 120 by default: every glass was the
      // one 120-unit design glass scaled to its height, so on a 51 px button the bevel, rim and
      // bend all grew with it and the edge came out hard and stepped next to a 28.5 px one.
      // With shadeHeight every glass shares one unit and only its shape (its half size in
      // design units) follows its real size.
      const field = shape ? shapeFieldFor(host, shape, gw, gh, wake) : null;
      textHidden(!!(field && shape.kind === 'text'));
      if (shape && !field) return null;
      const sh = o.shadeHeight > 0 ? o.shadeHeight : gh;
      const unit = sh / DESIGN_HEIGHT;
      const bevel = DESIGN_HEIGHT * 0.42;
      // (a custom outline has no corners: its bevel is the full one, as a pill's)
      const round = corner === null || !!field;
      const radius = round ? 999 : uneven ? corner * Math.min(sx, sy) : corner;
      // Shadow room below (GlassLayer, glass that casts one, press 0).
      const below = (22 * 0.5 * 1.6 + 34 * 0.6 * 1.5) / DESIGN_HEIGHT;
      const room = ringRoom();
      PAD_X = Math.max(8, outward, o.tail ? 40 : 0, room ? room.side : 0);
      PAD_TOP = Math.max(10, outward, o.tail ? 40 : 0, room ? room.top : 0);
      const padBottom = Math.max(Math.round(sh * Math.max(0.8, below + 0.08) + 4), room ? room.bottom : 0);
      // Lab morph (morph2): o.live() gives this frame's shape on the engine's own terms, all CSS
      // px: { bodyX, hx, hy, droplets: [{ x, y, r, k }] } (the body's offset from the host
      // centre and half size, and up to four circles melted on, from the host centre)
      const live0 = o.live ? o.live() : null;
      // (stretched: its sizes too, as the glass's)
      const live = live0 && uneven
        ? { ...live0, bodyX: (live0.bodyX ?? 0) * sx, hx: live0.hx != null ? live0.hx * sx : undefined, hy: live0.hy != null ? live0.hy * sy : undefined, droplets: live0.droplets?.map((d) => ({ ...d, x: d.x * sx, y: d.y * sy, r: d.r * Math.min(sx, sy), k: d.k * Math.min(sx, sy) })) }
        : live0;
      // The glass's centre in canvas units; the canvas is placed so that it sits on the
      // host's centre (unstretched: the same place as always, -PAD_X / -PAD_TOP).
      const cX = PAD_X + gw / 2;
      const cY = PAD_TOP + gh / 2;
      canvasUnstretch(uneven ? sx : 1, uneven ? sy : 1, cX, cY);
      return {
        left: w / 2 - cX - host.clientLeft,
        top: h / 2 - cY - host.clientTop,
        width: gw + 2 * PAD_X,
        height: gh + PAD_TOP + padBottom,
        unit,
        cx: cX,
        cy: cY,
        // (o.inset: the glass this many CSS px inside the element's box, all round; GP2 2026-12-23,
        // Apple's .glass button outline is 0.25 pt inside its layout box)
        hx: live?.hx ?? Math.max(1, gw / 2 - (o.inset > 0 ? o.inset : 0)),
        hy: live?.hy ?? Math.max(1, gh / 2 - (o.inset > 0 ? o.inset : 0)),
        radius,
        // GP2 engine change 7: o.corners 'squircle' = 1.5.3's squircle corners (rim.js SQUIRCLE_N 4).
        cornerN: o.corners === 'squircle' ? (o.cornerN ?? 4) : 0, // exponent: o.cornerN (default 4)
        // GP2 (2026-12-23): how far that corner reaches along each side, x its radius (default 1.6, 1.5.3's)
        cornerExtent: o.corners === 'squircle' && o.cornerExtent > 0 ? o.cornerExtent : 1.6,
        // GP2 (2026-12-23): o.whiteLayer 0-1 = white laid over the glass, in the glass's own shape
        whiteLayer: o.whiteLayer > 0 ? o.whiteLayer : 0,
        // GP2 (2026-12-23): o.glow = light let in at a point { x, y (CSS px from the glass's centre), r, amount }
        // (a held .glassProminent button's glow; engine GlassLens.glow). Unset = the engine's own press flash.
        ...(o.glow && o.glow.amount > 0 ? { glow: o.glow } : {}),
        // GP2 change 8: { tipX, tipY, width, inset?, k?, r? } in CSS px from the host centre
        tail: o.tail,
        bodyX: live?.bodyX ?? 0,
        droplets: live?.droplets,
        bevel: round ? bevel : Math.min(bevel, (radius / unit) * 1.2),
        band: round ? undefined : bevel * 0.35,
        // GP2 change 13: the custom outline (engine GlassLens.shapeField)
        ...(field ? { shapeField: field } : {}),
        shadow: o.shadow,
        // 2.1: the material grade on the GPU (engine GlassLens.grade). Glass that paints other glass
        // under itself (o.under: the tab bar's lifted lens) keeps the CPU grade, which leaves that out.
        ...(o.grade && !o.under && gradeOnGpu() ? { grade: o.grade } : {}),
        // (2026-12-23, the glass tuner) softness / offset / flush tunable; defaults unchanged
        shadowSoftness: o.shadowSoftness ?? 34 * 0.6,
        shadowOffset: o.shadowOffset ?? 22 * 0.5,
        shadowFlush: o.shadowFlush,
        strength: 1,
        color,
        surface,
        edgeClear: 0.2,
        outline: o.outline ? outlineRgb() : undefined,
        tune: {
          rim: o.rim,
          fresnel: o.fresnel,
          inner: o.inner,
          innerDeep: o.innerDeep, // GP2
          reflection: o.reflection,
          caustic: o.caustic,
          saturation: o.saturation,
          rimWidth: o.rimWidth, // (2026-12-23, the glass tuner)
        },
        // GP2 (2026-12-23): Apple's measured lighting (engine GlassLens.apple), off unless given
        apple: o.apple,
        // The kit's rim light that leaned towards the mouse: OFF for every 2.0 glass
        // (2026-12-23, the user: Apple has none, "we don't need it").
        cursorLight: false,
        // The engine's light under a held finger (their press light). On by
        // default; options.pointerLight false turns it off (Apple's tab bar
        // shows none: ours turned the whole bar grey while dragging).
        pointerLight: o.pointerLight !== false,
        refraction: {
          // 2.1 (engine GP2 change 16): the live layers behind this glass (a <video>, a <canvas>),
          // composited on the GPU; positioned from where the backdrop was last painted.
          // (where the canvas is now: a sliding backdrop, GP2 change 18, is not painted every time it moves)
          live: () => {
            const box = { left: rect.left + rect.width / 2 - cX, top: rect.top + rect.height / 2 - cY };
            const layers = liveLayersFor(host, box);
            // GP2 change 24: other glass under this one, on the GPU (see recordUnder). Scaled by CSS
            // (the tab bar's resting pill is): placed scaled back about the canvas's centre, as the
            // CPU painter draws it (paint, below)
            underGpu = null;
            if (UNDER_GPU && o.under && typeof o.under.key === 'function') {
              const sx = gw ? rect.width / gw : 1;
              const sy = gh ? rect.height / gh : 1;
              const ops = recordUnder(o.under, box);
              if (ops) {
                const back = (d) => ({ x: cX + (d.x - cX) / sx, y: cY + (d.y - cY) / sy, w: d.w / sx, h: d.h / sy });
                underGpu = ops.map((op) => ({ source: op.source, version: op.source.glassFrames ?? 0, dst: back(op.dst), alpha: op.alpha, glass: true }));
                return layers ? [...layers, ...underGpu] : underGpu;
              }
            }
            return layers;
          },
          // `back` origin = the canvas's top-left, 1 unit = 1 CSS px.
          // 2.1 (engine GP2 change 18): a backdrop that slides while the glass or the page moves
          // (pagePicture.js slideOf): not under a lifted lens (what it draws moves on its own) nor
          // scaled by CSS (its picture is drawn scaled back).
          slide: () => {
            // (glass under it that says what it draws: a 1.5 control on other glass, legacy/bridge.js)
            if (o.under && typeof o.under.key !== 'function') return null;
            // (other glass under it on the GPU, change 24: the backdrop itself is the page alone)
            // (the grade the paint below uses on the CPU: glass with other glass under it keeps it, change 25)
            const s = slideOf(host, o.grade && (o.under || !gradeOnGpu()) ? o.grade : null, { picture: o.picture !== false, under: o.under && !underGpu ? o.under.key() : null });
            if (!s) return s;
            // Scaled by CSS (a press's squish): the picture is drawn scaled back (paint, below), so
            // it is painted again for every quarter percent of scale. Where the canvas is, unscaled.
            const sx = gw ? rect.width / gw : 1;
            const sy = gh ? rect.height / gh : 1;
            if (Math.abs(sx - 1) > 1e-4 || Math.abs(sy - 1) > 1e-4) {
              const k = `|s${Math.round(sx * 400)},${Math.round(sy * 400)}`;
              s.key += k;
              if (s.winKey !== undefined) s.winKey += k;
            }
            s.origin = { x: rect.left + rect.width / 2 - cX, y: rect.top + rect.height / 2 - cY };
            return s;
          },
          // (one declared parameter: the engine gives a painter of more a front layer; `extent`
          // comes third, for a sliding backdrop)
          paint: (back, ...more) => {
            const extent = more[1];
            const layer = more[2]; // ('page' | 'window': one half of a split sliding backdrop)
            // A host scaled by CSS (our squish swells the tab bar) scales this
            // canvas too, and with it the page drawn in it: magnified, it no
            // longer lined up with the page around the glass. So the picture
            // is drawn scaled back by the same amount about the host's centre
            // — the glass's SHAPE swells, what's behind it stays put (as 1.5.3,
            // which reads the box every frame). Unscaled: the plain offset.
            // (Stretched unevenly, the canvas is in on-screen px already: gw x gh, ratio 1.)
            const sx = gw ? rect.width / gw : 1;
            const sy = gh ? rect.height / gh : 1;
            // (cX, cY: the host's centre in canvas units, from above)
            const box = { left: rect.left + rect.width / 2 - cX, top: rect.top + rect.height / 2 - cY };
            lastBox = box;
            const scaled = Math.abs(sx - 1) > 1e-4 || Math.abs(sy - 1) > 1e-4;
            if (scaled) {
              back.save();
              back.translate(cX, cY);
              back.scale(1 / sx, 1 / sy);
              back.translate(-cX, -cY);
            }
            // options.picture false = background only (1.5.3 base-layer glass)
            const cpuGrade = o.grade && (o.under || !gradeOnGpu()) ? o.grade : null;
            const key = drawBehind(back, box, cpuGrade, { picture: o.picture !== false, self: host, extent, layer, width: gw + 2 * PAD_X, height: gh + PAD_TOP + padBottom });
            // options.under(ctx, box): paint more on top of the page picture —
            // other GLASS this one sits on (the page picture leaves glass out).
            // The tab bar's lifted lens draws the bar's own glass and items
            // here, so it refracts the bar as Apple's does, not just the page.
            // What it draws can change any frame: always re-uploaded.
            if (o.under && key !== null && !underGpu) {
              o.under(back, box);
              if (scaled) back.restore();
              lastKey = null;
              return true;
            }
            if (scaled) back.restore();
            const changed = key !== lastKey || scaled;
            lastKey = key;
            return changed;
          },
          refract: o.refract,
          magnify: o.magnify,
          dispersion: o.dispersion,
          blurCenter: o.blurCenter,
          blurEdge: o.blurEdge,
          frost: o.tint,
          blur: o.blur,
          // Optional bezel bend (engine: Glisse's profile). Apple's bars bend
          // OUTWARD: the rim band shows what lies past the edge, squeezed in
          // (negative `bend`). { depth, bend, zoom?, split?, shine? } in CSS px.
          bezel: o.bezel,
        },
        screenX: rect.left + rect.width / 2,
        // GP2 (2026-12-23): on screen vs layout size (a CSS scale such as the segmented swell):
        // the engine draws that many more pixels, so the canvas is not stretched.
        // (Against the host's exact layout size: offsetWidth is rounded to a whole px.)
        // (Stretched unevenly, the canvas is already in on-screen px: 1.)
        screenScale: uneven ? 1 : sx,
        // GP2 (2026-12-23): o.supersample = drawn with that many times the pixels and shrunk
        // onto the canvas (engine GlassLens.supersample): smooth edges. Unset = 1.
        supersample: o.supersample > 1 ? o.supersample : 1,
        // GP2 (2026-12-23): o.edgeSoftness = the edge fades over that many on-screen px (anti-aliasing)
        edgeSoftness: o.edgeSoftness > 0 ? o.edgeSoftness : 0,
        screenY: rect.top + rect.height / 2,
      };
    },
  };
  let lastKey = null;
  // --- GP2 change 13: custom outlines ------------------------------------------
  // o.shape normalized once per value (normalizeShape: 1.5.3's validation; a
  // normalized shape — resolveGlass's customShape — passes through as it is).
  let shapeRaw;
  let shapeNorm = null;
  function shapeOf() {
    if (o.shape !== shapeRaw) {
      shapeRaw = o.shape;
      shapeNorm = !o.shape ? null : o.shape.kind ? o.shape : normalizeShape(o.shape);
      // (a 1.5.3 registry element: useGlass's applyShape owns the attribute)
      if (!o.registry) {
        host.removeAttribute('data-glass-shape');
        if (shapeNorm) host.setAttribute('data-glass-shape', shapeNorm.kind);
      }
    }
    return shapeNorm;
  }
  // Text glass: the glyphs ARE the glass, so the element's own text turns
  // see-through while the engine draws it (1.5.3 glass.css
  // [data-glass-shape='text'][data-glass-drawn]), and comes back otherwise.
  let textWas = null;
  function textHidden(on) {
    if (on && !textWas) {
      textWas = [host.style.color, host.style.webkitTextFillColor, host.style.textShadow];
      host.style.color = 'transparent';
      host.style.webkitTextFillColor = 'transparent';
      host.style.textShadow = 'none';
    } else if (!on && textWas) {
      [host.style.color, host.style.webkitTextFillColor, host.style.textShadow] = textWas;
      textWas = null;
    }
  }
  // Web fonts arrived: text outlines are made again in the real font.
  const offStale = onShapesStale(() => {
    if (shapeNorm) wake();
  });
  /** The host's exact layout size, CSS px (offsetWidth / offsetHeight are rounded). */
  function layoutSize() {
    const st = getComputedStyle(host);
    const n = (v) => parseFloat(v) || 0;
    const bb = st.boxSizing === 'border-box';
    return {
      w: bb ? n(st.width) : n(st.width) + n(st.paddingLeft) + n(st.paddingRight) + n(st.borderLeftWidth) + n(st.borderRightWidth),
      h: bb ? n(st.height) : n(st.height) + n(st.paddingTop) + n(st.paddingBottom) + n(st.borderTopWidth) + n(st.borderBottomWidth),
    };
  }
  /** GP2 (2026-12-23): undo an uneven CSS stretch on the canvas, about the glass's centre (cX, cY: canvas units). */
  let unstretched = '';
  function canvasUnstretch(sx, sy, cX, cY) {
    const t = sx === 1 && sy === 1 ? '' : `scale(${(1 / sx).toFixed(5)}, ${(1 / sy).toFixed(5)})`;
    const key = `${t}|${cX}|${cY}`;
    if (key === unstretched) return;
    unstretched = key;
    canvas.style.transform = t;
    canvas.style.transformOrigin = t ? `${cX}px ${cY}px` : '';
  }
  /** The outline option resolved to the engine's 0–1 RGB. */
  function outlineRgb() {
    const c = engine.resolveColor(o.outline.color || '#000');
    return { color: [c[0], c[1], c[2]], alpha: (o.outline.alpha ?? 1) * c[3], width: o.outline.width ?? 1 };
  }

  const wake = () => {
    view.dirty = true;
    engine?.wake();
  };
  // Scroll: the glass shape is unchanged, what is behind it may have moved.
  const onScroll = (e) => {
    view.repaint = true;
    // (a box that scrolls moves what lies behind the glass in a way a sliding backdrop can't follow)
    if (e.target !== document && e.target !== document.documentElement && e.target !== document.body) view.boxScrolled = true;
    engine?.wake();
  };
  addEventListener('scroll', onScroll, { passive: true, capture: true });
  const ro = new ResizeObserver(wake);
  ro.observe(host);
  const io = new IntersectionObserver(([e]) => {
    view.visible = e.isIntersecting;
    wake();
  });
  io.observe(host);
  // the live backdrop changed (an image loaded, a backdrop moved, a video
  // frame): paint again on this frame — no new picture needed
  // a live layer behind this glass has a new frame: composite it (nothing is repainted)
  const offLive = onLive((el) => {
    if (el !== host) return;
    view.live = true;
    engine?.wake();
  });
  const offBackdrop = onBackdrop(() => {
    view.repaint = true;
    engine?.wake();
  });
  const offPicture = onPicture(() => {
    view.repaint = true;
    // the page changed, so what surrounds the glass did too: the picture the
    // rim mirrors (reflection) is taken again (the engine's GlassView.around
    // contract: "whoever changes the surroundings some other way sets 'changed'")
    view.around = 'changed';
    engine?.wake();
  });

  // --- Engine or CSS glass (glassState.js) -----------------------------------
  // The CSS look: 1.5.3's fallback idea (cssGlass.js: the browser's own
  // backdrop-filter frost + the glass's tint + a hairline rim) from this
  // glass's own options, so a control looks like frosted glass, not like
  // nothing, wherever the engine can't draw.
  let cssOn = null; // the host's own values of what the CSS look sets
  const CSS_KEYS = ['backdropFilter', 'webkitBackdropFilter', 'backgroundColor', 'boxShadow', 'mask', 'webkitMask'];
  const cssLook = (on) => {
    if (on && !cssOn) {
      cssOn = CSS_KEYS.map((k) => host.style[k]);
      const tint = o.tintColor || (surfaceIsDark() ? '#000' : '#fff');
      const a = Math.max(0, Math.min(1, o.tint ?? 0.3));
      const blur = Math.max(4, o.blur || 8);
      const filter = `blur(${blur}px) saturate(${o.saturation ?? 1.6})`;
      host.style.backdropFilter = filter;
      host.style.webkitBackdropFilter = filter;
      host.style.backgroundColor = `color-mix(in srgb, ${tint} ${Math.round(a * 100)}%, transparent)`;
      host.style.boxShadow = 'inset 0 0 0 0.5px rgba(255,255,255,0.35), 0 4px 16px rgba(0,0,0,0.12)';
      // GP2 change 13: a custom outline masks the CSS look to it (1.5.3's shapeMaskCss)
      const shape = shapeOf();
      const mask = shape ? shapeMaskCss(host, shape) : null;
      if (mask) {
        host.style.boxShadow = 'none';
        host.style.mask = `${mask} center / 100% 100% no-repeat`;
        host.style.webkitMask = host.style.mask;
      }
      host.setAttribute('data-gp-css-glass', '');
    } else if (!on && cssOn) {
      CSS_KEYS.forEach((k, i) => (host.style[k] = cssOn[i]));
      cssOn = null;
      host.removeAttribute('data-gp-css-glass');
    }
  };
  function surfaceIsDark() {
    const m = /rgba?\(([^)]*)\)/.exec(getComputedStyle(host.parentElement || document.body).color);
    // light text around it = a dark page
    if (!m) return false;
    const [r, g, b] = m[1].split(',').map(parseFloat);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 140;
  }
  /** Draw with the engine (a new one after a lost context), or the CSS look. */
  const follow = () => {
    const want = glassMode() === 'on' ? getGlassEngine() : null;
    if (want === engine) {
      cssLook(!engine);
      return;
    }
    if (engine) engine.remove(view);
    engine = want;
    if (engine) {
      ensureContext();
      clearCanvas();
      view.dirty = true;
      lastKey = null;
      engine.add(view);
      cssLook(false);
    } else {
      clearCanvas();
      cssLook(true);
    }
  };
  const offMode = onGlassMode(follow);
  follow();
  const live = { repaint: () => { view.repaint = true; engine?.wake(); } };
  LIVE.add(live);

  let disposed = false;
  const dispose = () => {
    if (disposed) return; // (a second call must not count the host down twice)
    disposed = true;
    LIVE.delete(live);
    offMode();
    engine?.remove(view);
    cssLook(false);
    removeEventListener('scroll', onScroll, { capture: true });
    ro.disconnect();
    io.disconnect();
    offPicture();
    offBackdrop();
    offLive();
    canvas.remove();
    // GP2 change 13: the outline's field and what text glass changed on the host
    offStale();
    dropShapeField(host);
    textHidden(false);
    if (shapeNorm && !o.registry) host.removeAttribute('data-glass-shape');
    // the last glass on this host: put it back as it was (see `held` above)
    held.n -= 1;
    if (held.n <= 0) {
      HOSTS.delete(host);
      host.style.position = held.position;
      host.style.isolation = held.isolation;
      if (!held.host) host.removeAttribute('data-glass-host');
    }
  };
  // --- Motion (Glassparency 2.0 lab, step 2: the tab bar knob) --------------
  // The returned dispose() also carries two hooks for glass that MOVES:
  //   dispose.drive(step)  hands `step(dt) => stillMoving` to the engine's
  //                        own `drive`: it runs at the start of every engine
  //                        frame, BEFORE any glass is measured, so a host it
  //                        moves / resizes is drawn where it is on that same
  //                        frame (a loop of our own would draw a frame late).
  //                        Returns a function that lets go of it sooner.
  //   dispose.touch()      the host moved or changed size: re-read its size
  //                        and draw it again on this frame (call from step).
  //   dispose.set(partial) change options live (e.g. the look while held);
  //                        redrawn on the next frame.
  // (CSS glass: no engine frames — the same step on our own frames)
  dispose.drive = (step) => (engine ? engine.drive(step) : rafDrive(step));
  dispose.touch = () => {
    view.dirty = true;
  };
  // What is behind it moved or the host was scaled (its size didn't change):
  // paint it again on this frame, without re-reading sizes.
  dispose.repaint = () => {
    view.repaint = true;
  };
  dispose.opacity = (a) => {
    a = Math.max(0, Math.min(1, a));
    if (a === alpha) return;
    const wasHidden = alpha <= 0;
    alpha = a;
    canvas.style.opacity = a >= 1 ? '' : a.toFixed(3);
    // Shown again (or hidden): draw it (or clear it) on this frame.
    if (wasHidden || a <= 0) view.dirty = true;
  };
  dispose.set = (partial) => {
    Object.assign(o, partial);
    wake();
  };
  return dispose;
}
