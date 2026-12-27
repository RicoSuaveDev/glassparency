/**
 * =============================================================================
 * v2/legacy/bridge.js — 1.5's glass elements drawn by the 2.0 engine
 * =============================================================================
 * Glassparency 1.5's controls (checkbox, radio, range slider, block slider,
 * lens bar / sidebar, progress, tooltip, toaster, <Glass group>, useGlass,
 * the <glass-ui> element…) never draw anything themselves: each glass part
 * registers its element in registry.js — { el, group, props, state } — through
 * useGlass.attachGlass, and 1.5's renderer (GlassCanvas.jsx) drew whatever was
 * registered. 2.0 keeps those modules exactly as they were (this folder) and
 * swaps ONLY the renderer for this bridge: for every registered element it
 * puts 2.0 engine glass inside the element (../engine/attachGlass.js), with a
 * lens made from the element's resolved 1.5 config group (lensOf below), and
 * keeps it in step as the registry changes (state, props, config, theme,
 * suspended).
 *
 * What it also does that 1.5's renderer did:
 *   - <html data-glass="on"> once the engine runs, and data-glass-drawn on each
 *     element whose glass is on screen: glass.css (1.5's, injected once) then
 *     hands the element's CSS look over to the glass, exactly as in 1.5;
 *   - requestRender() (squish, presses, motion) repaints every glass, so an
 *     element scaled / stretched by CSS transforms is drawn where it is.
 *
 * Starts by itself when this module is imported (v2/legacy/index.js); the
 * engine is loaded on the first registered element.
 * =============================================================================
 */
import { addRenderer, allEntries, getEntry, placement, subscribeProps, subscribeStructure } from './registry';
import { resolveGlass, subscribeConfig } from './config';
import { rgbOf } from './controls';
// (Plan Phase 1, RTB) 1.5.3's live glass, restored verbatim: in Chromium the
// browser bends the REAL page under floating glass every frame (an SVG
// filter through backdrop-filter, drawn on the element's ::before). live.js
// decides per element (group "sampler": auto / live / webgl) and marks the
// entry's liveMode ('live' | 'tint'); 1.5.3's GlassCanvas.jsx skipped those
// entries, and so does this bridge (see sync()).
import { scheduleLiveSync, startLive } from './live';
import glassCss from './glass.css?inline';
// (Plan Phase 1.2) 1.5.3's provider rules: engine glass only while it can draw
import { glassMode, onGlassMode } from '../engine/glassState.js';

const attached = new Map(); // id → { el, handle, key }
let engineMod = null; // ../engine/attachGlass.js once loaded
let engineCore = null; // ../engine/engine.ts (for wake())
let loading = null;
let cssDone = false;

/**
 * The 2.0 GlassProvider owns glass.css (1.5.3's provider did: a CSP nonce,
 * injectStyles={false}). Once it has spoken, the bridge adds nothing itself.
 */
export function providerOwnsCss() {
  cssDone = true;
}

/** glass.css on the page once (1.5's provider did this) — without a provider. */
function injectCss() {
  if (cssDone || typeof document === 'undefined') return;
  cssDone = true;
  if (document.querySelector('style[data-glassparency-legacy]')) return;
  const s = document.createElement('style');
  s.setAttribute('data-glassparency-legacy', '');
  s.textContent = glassCss;
  document.head.appendChild(s);
}

/** A 1.5 tint (colour, var(), or { from, via, to, angle }) as one CSS colour. */
function tintColorOf(tint, el) {
  if (tint && typeof tint === 'object') {
    // 1.5 gradient tint: the engine tints with one colour — the gradient's average
    // (from / via / to). Read as CSS so var(--…) resolves against the element.
    const stops = [tint.from, tint.via, tint.to].filter(Boolean).map((c) => rgbOf(c, el)).filter(Boolean);
    if (!stops.length) return '#ffffff';
    const avg = [0, 1, 2].map((i) => stops.reduce((s, c) => s + c[i], 0) / stops.length);
    return `rgb(${avg.map(Math.round).join(',')})`;
  }
  const rgb = rgbOf(tint || '#ffffff', el);
  return rgb ? `rgb(${rgb.map(Math.round).join(',')})` : '#ffffff';
}

/**
 * The 2.0 engine lens of one resolved 1.5 config group. 1.5's keys are
 * physical glass, and so are the engine's, so most carry over one to one:
 *   tint / tintOpacity      the frost colour and how much it covers (tintColor / tint)
 *   blur, saturation        same meaning (CSS px of blur; × colour)
 *   thickness, bevel, ior   the glass's height, its rim width and index of
 *                           refraction = the engine's Snell bezel { height,
 *                           width, ior } (2.0's measured Apple rims use it too)
 *   chromaticAberration     dispersion
 *   rimLight, innerGlow,    the engine's rim / inner / reflection light (×)
 *   reflection
 *   shadowOpacity           drop shadow strength
 *   border*                 a line on the edge (outline)
 *   minify                  shrinks what's behind (negative magnify)
 *   corners                 'squircle' corners
 *   pressGlow               the light under a held finger (pointerLight)
 *   shape (custom)          the outline (customShape → attachGlass shape)
 */
// The mapping's own factors (fitted with tools/autotune.py against the 1.5.3
// renderer's shots, the lab's legacy screens). The lab can override them for
// a run (globalThis.__GLASS15_TUNE__, its &l15= parameter).
const MAP = { tint: 1, blur: 1, rim: 1, inner: 1, fresnel: 0.3, shine: 0.5, shadow: 1, border: 1, bevel: 1, thickness: 1 };
const mapK = () => (globalThis.__GLASS15_TUNE__ ? { ...MAP, ...globalThis.__GLASS15_TUNE__ } : MAP);

export function lensOf(p, el) {
  const K = mapK();
  return {
    tint: Math.min(1, (p.tintOpacity ?? 0.3) * K.tint),
    tintColor: tintColorOf(p.tint, el),
    blur: (p.blur ?? 0) * K.blur,
    // 1.5's material: s' = brightness × (L + saturation × (c − L)) on the
    // refracted page (GlassCanvas glassSat / glassBright) — exactly the
    // engine's page grade with a straight grey curve L × brightness and chroma
    // gain brightness × saturation (pagePicture.js "Material grades").
    grade: gradeOf(p.brightness ?? 1, p.saturation ?? 1),
    saturation: 1,
    bezel: {
      depth: 31.5,
      bend: 0,
      snell: { width: Math.max(0.5, (p.bevel ?? 12) * K.bevel), height: Math.max(0.5, (p.thickness ?? 30) * K.thickness), ior: p.ior ?? 1.3, power: 4 },
      detail: [0.4, 4, 1],
      split: 0,
      shine: K.shine,
    },
    dispersion: p.chromaticAberration ?? 0,
    rim: (p.rimLight ?? 0.5) * K.rim,
    inner: (p.innerGlow ?? 0) * K.inner,
    reflection: p.reflection ?? 0,
    fresnel: K.fresnel,
    caustic: 0,
    shadow: (p.shadowOpacity ?? 0) * K.shadow,
    outline: (p.borderOpacity ?? 0) > 0 ? { color: tintColorOf(p.borderColor || '#ffffff', el), alpha: Math.min(1, p.borderOpacity * K.border), width: p.borderWidth ?? 1 } : undefined,
    magnify: -(p.minify ?? 0),
    corners: p.corners === 'squircle' ? 'squircle' : undefined,
    pointerLight: (p.pressGlow ?? 0) > 0,
    // 1.5.3 custom shapes (shape: { path } / { svg } / { text }, <GlassText>): resolveGlass's
    // normalized customShape, drawn by the engine as its outline (engine change 13; 1.5.3's
    // GlassCanvas.jsx drew it from the same sdfShape.js field).
    shape: p.customShape || undefined,
  };
}

/** The page grade of a 1.5 brightness / saturation (null = unchanged). */
function gradeOf(bright, sat) {
  if (Math.abs(bright - 1) < 1e-3 && Math.abs(sat - 1) < 1e-3) return null;
  const b = Math.round(bright * 1000) / 1000;
  const s = Math.round(sat * 1000) / 1000;
  return { name: `gp15:${b}:${s}`, points: [[0, 0], [255, 255 * b]], chroma: b * s };
}

/** Load the engine (once), then sync. */
function ensureEngine() {
  if (engineMod || loading) return;
  loading = Promise.all([import('../engine/attachGlass.js'), import('../engine/engine.ts')]).then(([m, core]) => {
    engineMod = m;
    engineCore = core;
    sync();
  });
}

/** Put / update / take off engine glass so it matches the registry. */
function sync() {
  const entries = allEntries();
  if (entries.length) {
    injectCss();
    ensureEngine();
  }
  if (!engineMod) return;
  // Can't draw here (fallback), or the WebGL context is being recovered: no
  // engine glass and no <html data-glass="on"> — 1.5.3's own CSS glass
  // (cssGlass.js, glass.css) shows, exactly as 1.5.3's provider did. Back on:
  // everything is attached again (onGlassMode below).
  if (glassMode() !== 'on') {
    if (typeof document !== 'undefined') delete document.documentElement.dataset.glass;
    for (const [id, a] of attached) {
      a.handle();
      a.el.removeAttribute('data-glass-drawn');
      attached.delete(id);
      if (getEntry(id)?.liveMode) scheduleLiveSync(a.el);
    }
    return;
  }
  if (typeof document !== 'undefined') document.documentElement.dataset.glass = 'on';
  // 1.5.3 GlassProvider.jsx: `useEffect(() => (active ? startLive() : undefined), [active])`
  // — live glass starts once glass is running. (startLive is idempotent.)
  startLive();
  const live = new Set();
  for (const e of entries) {
    const el = e.el;
    if (!el?.isConnected) continue;
    const p = resolveGlass(e.group, e.props, e.state);
    if (!p.enabled) continue;
    // Drawn by live.js (1.5.3 GlassCanvas.jsx: "entry.liveMode: drawn by the
    // browser instead (live.js) — skip here"): no engine glass on it. Left out
    // of `live`, so engine glass it had before is taken off below.
    if (e.liveMode) continue;
    live.add(e.id);
    const lens = lensOf(p, el);
    // A 1.5.3 registry entry: snapshot.js's own capture rect already covers
    // it (no reserveSnapshotArea). BASE-layer glass sees the background only,
    // never the page's HTML: 1.5.3 drew it on the base canvas UNDER the page,
    // and snapshot.js pictures only what floating glass needs.
    lens.registry = true;
    lens.picture = placement(e.id).layer !== 'base';
    const key = JSON.stringify(lens);
    // Glass inside glass (a lens on a bar, a knob on a track, a button on a
    // card): 1.5 drew it one tier up, refracting the glass under it. The 2.0
    // page picture leaves glass out, so paint the parent's glass under it.
    lens.under = underParent(el);
    let a = attached.get(e.id);
    if (a && a.el !== el) {
      a.handle();
      attached.delete(e.id);
      a = null;
    }
    if (!a) {
      // Drawn FIRST: while 1.5's CSS fallback shows, glass.css makes a static
      // element relative ([data-gp-css-static]); marked drawn, that rule goes.
      // The engine must see the element's real position, or it skips making it
      // relative and the glass canvas lands on the nearest positioned parent.
      el.setAttribute('data-glass-drawn', '');
      const handle = engineMod.attachGlass(el, lens);
      a = { el, handle, key };
      attached.set(e.id, a);
    } else if (a.key !== key) {
      a.handle.set?.(lens);
      a.key = key;
    }
    // Suspended (a morph film is drawing it instead): not shown.
    a.handle.opacity?.(e.suspended ? 0 : 1);
  }
  for (const [id, a] of attached) {
    if (live.has(id)) continue;
    a.handle();
    // (live.js marks its own elements data-glass-live; drawn is the engine's)
    a.el.removeAttribute('data-glass-drawn');
    attached.delete(id);
    // Taken over by live.js: the engine has just put the element's own
    // position back (attachGlass dispose). live.js decided "needs
    // position: relative?" while the engine's relative was still on, so
    // it must look again, or its glass ::before escapes a static element.
    if (getEntry(id)?.liveMode) scheduleLiveSync(a.el);
  }
}

/**
 * `under` for a glass nested in another bridged glass: draws the parent's
 * glass canvas (prepended inside the parent by the engine) where it is on
 * screen, onto the picture behind this glass. null when not nested.
 */
function underParent(el) {
  const parent = el.parentElement?.closest('[data-glass-id]');
  if (!parent) return undefined;
  const under = (ctx, box) => {
    const c = parent.querySelector(':scope > canvas[aria-hidden]');
    if (!c || !c.width) return;
    const r = c.getBoundingClientRect();
    ctx.drawImage(c, r.left - box.left, r.top - box.top, r.width, r.height);
  };
  // What it draws, for a sliding backdrop (engine GP2 change 18): changes when the parent's glass
  // is drawn again, or moves against this one.
  under.key = () => {
    const c = parent.querySelector(':scope > canvas[aria-hidden]');
    if (!c || !c.width) return 'none';
    const r = c.getBoundingClientRect();
    const h = el.getBoundingClientRect();
    return `${engineCore?.getGlassEngine()?.drawn?.(c) ?? -1}:${Math.round((r.left - h.left) * 4)},${Math.round((r.top - h.top) * 4)},${c.width},${c.height}`;
  };
  return under;
}

/** requestRender(): something may have moved or been scaled — repaint every glass. */
function repaintAll() {
  for (const a of attached.values()) {
    a.handle.touch?.();
    a.handle.repaint?.();
  }
  if (glassMode() === 'on') engineCore?.getGlassEngine()?.wake(); // (not: make an engine while it can't draw)
}

// Coalesced to one sync per frame (a control's press changes state, props and
// config in one go).
let queued = 0;
function queueSync() {
  if (queued || typeof requestAnimationFrame === 'undefined') return;
  queued = requestAnimationFrame(() => {
    queued = 0;
    sync();
  });
}

subscribeStructure(queueSync);
subscribeProps(queueSync);
subscribeConfig(queueSync);
onGlassMode(queueSync); // on ↔ CSS glass (fallback / a lost context and back)
addRenderer(() => {
  repaintAll();
  queueSync();
});
