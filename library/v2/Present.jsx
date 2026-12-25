/**
 * =============================================================================
 * v2/Present.jsx — menus, pickers, popovers, sheets, alerts and dialogs the
 * SwiftUI way (Glassparency 2.0)
 * =============================================================================
 * The panels (Menu.jsx / Sheet.jsx: GlassMenuPanel, GlassPopoverPanel,
 * GlassSheetPanel, GlassAlertPanel) are Apple's measured glass. This file is
 * the part SwiftUI gives you for free: a button that opens them, where they
 * open, the dim behind them, and closing them again. It is written the way
 * SwiftUI is:
 *
 *   SwiftUI                                    Glassparency 2.0 (React)
 *   Menu("Options") {                          <GlassMenu label="Options">
 *     Button("Edit", action: edit)               <GlassButton action={edit}>Edit</GlassButton>
 *     Divider()                                  <GlassDivider />
 *     Button("Delete", role: .destructive) {}    <GlassButton role="destructive">Delete</GlassButton>
 *   }                                          </GlassMenu>
 *   Picker("Size", selection: $size) {         <GlassPicker label="Size" selection={size} onSelectionChange={setSize}>
 *     Text("Small").tag("s")                     <GlassButton tag="s">Small</GlassButton>
 *   }                                          </GlassPicker>
 *   Button("Info") { show = true }             <GlassPopover isPresented={show} onPresentedChange={setShow}
 *     .popover(isPresented: $show) { … }           content={…}><GlassButton action={() => setShow(true)}>Info</GlassButton></GlassPopover>
 *   .sheet(isPresented: $show) { content       <GlassSheet isPresented={show} onDismiss={() => setShow(false)}
 *     .presentationDetents([.medium, .large]) }    presentationDetents={['medium', 'large']}>…</GlassSheet>
 *   .alert("Title", isPresented: $show) {      <GlassAlert title="Title" isPresented={show} onDismiss={…} message="…">
 *     Button("OK") {} } message: { Text("…") }    <GlassButton>OK</GlassButton></GlassAlert>
 *   .confirmationDialog("Delete?", …) {…}     <GlassConfirmationDialog title="Delete?" isPresented={…} actions={…}>anchor</…>
 *   .contextMenu { Button("Copy") {} }         <GlassContextMenu menuItems={<GlassButton>Copy</GlassButton>}>target</GlassContextMenu>
 *
 * Menu / picker rows can be GlassButton (label or children = the text, icon,
 * action / onPress / onClick, role "destructive", checked), GlassDivider,
 * GlassSection (dividers round its rows) and a nested GlassMenu (a submenu
 * row with a chevron; picking it shows its rows in the panel). Or pass
 * `items` (GlassMenuPanel's rows) instead of children.
 *
 * Presentation state: `isPresented` + `onPresentedChange(bool)` (controlled,
 * SwiftUI's binding), or `defaultPresented` (uncontrolled). `onDismiss` is
 * called whenever it closes itself. Escape and a tap outside close it.
 * Instead of a trigger in children / label, `anchor` (an element) can be the
 * button: its clicks toggle it (what createMenu / createPopover use).
 *
 * WHERE THEY OPEN — Apple's measured iOS 27 places (the lab screens, pt):
 *   menu      its top 0.7 below the button's top, centred on it (+0.13);
 *             dark -1.67 / -1.33 more (Apple's dark still).
 *   picker    centred 1 pt left of the control, its top 1.5 above the button's.
 *   popover / confirmation dialog   above the button, the TAIL's tip 1 /
 *             1.17 pt below the button's top, the tip on the button's centre.
 *   alert     centred in the safe area (GlassProvider safeArea, default the
 *             CSS env(safe-area-inset-*)), page dimmed.
 *   sheet     from the bottom of the window (GlassSheetPanel), page dimmed.
 *   context   the target lifts (x1.127) over a dimmed page, the menu 16 pt
 *             above it, centred (or below when it doesn't fit above).
 * Everything stays 8 pt inside the window.
 *
 * The overlay layer (one per page, fixed over the window) is put INSIDE the
 * shared page picture's root (engine/pagePicture.js) once there is one, and
 * the picture is retaken when a dim comes or goes: the glass over a dim then
 * refracts the dimmed page, as Apple's does.
 *
 * (Animations — growing out of the button, the sheet rising, dragging it —
 * come next; this file opens and closes them at once.)
 * =============================================================================
 */
import { Children, Fragment, cloneElement, createContext, isValidElement, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useGlassDark, useGlassSettings } from './GlassProvider';
import { GlassButton } from './Button';
import { GlassMenuPanel, GlassPopoverPanel } from './Menu';
import { GlassSheetPanel, GlassAlertPanel } from './Sheet';
import { buttonLens, withTweak, menuButtonTweak, pickerButtonTweak, POPOVER_TAIL, DIALOG_TAIL } from './materials';
import { savedLens } from './saved'; // the user's tuner defaults (Save as defaults)

const EDGE = 8; // pt kept between an overlay and the window's edge
const SYS = '-apple-system, "SF Pro Text", system-ui, sans-serif';
/** Apple's page dim behind alerts, sheets and context menus (measured). */
const dimColour = (dark) => `rgba(0,0,0,${dark ? 0.478 : 0.2})`;

// --- The overlay layer --------------------------------------------------------
let layer = null;
let picture = null; // the engine's pagePicture module, once loaded
/** The one overlay element (fixed over the window), made on first use. */
function overlayLayer() {
  if (!layer && typeof document !== 'undefined') {
    layer = document.createElement('div');
    layer.setAttribute('data-gp-overlay', '');
    Object.assign(layer.style, { position: 'fixed', inset: '0', zIndex: '1000', pointerEvents: 'none' });
    document.body.appendChild(layer);
    import('./engine/pagePicture.js').then((m) => {
      picture = m;
      placeLayer();
      // in the root before EVERY capture (the first one too), not after
      m.beforePicture(() => placeLayer(false));
    });
  }
  return layer;
}
/** Moves the layer into the picture's root (once known), so a dim is pictured. */
function placeLayer(retake = true) {
  const root = picture?.getPictureRoot();
  if (root && layer && layer.parentNode !== root) {
    root.appendChild(layer);
    // inside the root it covers the root (absolute: snapDOM copies a fixed
    // element wrongly); panels are placed relative to it (Placed)
    if (getComputedStyle(root).position === 'static') root.style.position = 'relative';
    layer.style.position = 'absolute';
    // no stacking context of its own here: each overlay's box (Overlay) is
    // one at z 1000, so a context menu's panel (z 1002) can be drawn over
    // its lifted target (z 1001) while the dim stays under it
    layer.style.zIndex = 'auto';
    // Panels already placed were measured against the FIXED layer (window
    // pt); in the root it scrolls with the page, so each one measures again.
    // (The first overlay opened is mounted before pagePicture.js has loaded:
    // with the page scrolled it was placed scrollY too high and flew off the
    // top of the window as it grew — found 2026-12-14 recording the menu.)
    for (const f of placedAgain) f();
    if (retake) picture.invalidate();
  }
}
/** Placed panels' "measure again" (placeLayer calls them when the layer moves). */
const placedAgain = new Set();
/** A dim came or went: the glass over it must see the new page. */
const repicture = () => picture?.invalidate();

/** Safe-area insets (pt): GlassProvider-free default from CSS env(). */
const SafeAreaContext = createContext(null);
export const GlassSafeArea = SafeAreaContext.Provider;
function cssSafeArea() {
  if (typeof document === 'undefined') return { top: 0, bottom: 0 };
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom);visibility:hidden';
  document.body.appendChild(probe);
  const s = getComputedStyle(probe);
  const out = { top: parseFloat(s.paddingTop) || 0, bottom: parseFloat(s.paddingBottom) || 0 };
  probe.remove();
  return out;
}

// --- Presentation state (SwiftUI's isPresented binding) ------------------------
function usePresented({ isPresented, defaultPresented = false, onPresentedChange, onDismiss }) {
  const [inner, setInner] = useState(defaultPresented);
  const open = isPresented ?? inner;
  const set = (v) => {
    if (isPresented === undefined) setInner(v);
    onPresentedChange?.(v);
    if (!v) onDismiss?.();
  };
  // Escape closes the top-most one (each listener closes its own; fine: one at a time)
  useEffect(() => {
    if (!open) return undefined;
    const key = (e) => e.key === 'Escape' && set(false);
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  return [open, set];
}

/** `anchor` element (createMenu & co.): its clicks toggle. */
function useAnchorToggle(anchor, open, setOpen) {
  const latest = useRef(null);
  latest.current = () => setOpen(!open);
  useEffect(() => {
    if (!anchor) return undefined;
    const click = () => latest.current();
    anchor.addEventListener('click', click);
    return () => anchor.removeEventListener('click', click);
  }, [anchor]);
}

/** Where a panel goes, from the button's rect and the panel's size (viewport pt). */
function clampBox(left, top, w, h) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  // iOS lays views out on device pixels: 1/3 pt on a 3x iPhone (Apple's
  // measured places are all on that grid)
  const px = (v) => Math.round(v * 3) / 3;
  return { left: px(Math.max(EDGE, Math.min(left, vw - EDGE - w))), top: px(Math.max(EDGE, Math.min(top, vh - EDGE - h))) };
}

/**
 * A panel in the overlay, placed by `place(panelRect)` before it is painted
 * (off-screen for the first, unpainted, layout pass). Children = the panel.
 */
function Placed({ place, children }) {
  const box = useRef(null);
  const [pos, setPos] = useState(null);
  // the layer moved into the page's root: render again, so the effect below
  // measures against where the layer is now
  const [, again] = useState(0);
  useEffect(() => {
    const f = () => again((n) => n + 1);
    placedAgain.add(f);
    return () => placedAgain.delete(f);
  }, []);
  // Every render, before paint (a child's layout effects run before its
  // parent's, so the button may be measured only on a later pass): only a
  // changed place sets state, so this settles at once.
  useLayoutEffect(() => {
    if (!box.current) return;
    // (exact size: offsetWidth / offsetHeight round 240.67 to 241)
    const r = box.current.getBoundingClientRect();
    const v = place(r.width, r.height); // in window pt
    // ... into the layer's pt (it covers the root, which may be scrolled)
    const L = box.current.offsetParent?.getBoundingClientRect() || { left: 0, top: 0 };
    const p = { left: v.left - L.left, top: v.top - L.top };
    if (!pos || p.left !== pos.left || p.top !== pos.top) setPos(p);
  });
  return (
    <div ref={box} style={{ position: 'absolute', left: pos ? pos.left : -10000, top: pos ? pos.top : -10000, pointerEvents: 'auto' }}>
      {children}
    </div>
  );
}

// --- Motion: a panel grows out of its button, and shrinks back into it ----------------
// Measured on Apple's pull-down menu (iPhone 17, iOS 26: a 60 fps recording,
// the panel's box tracked frame by frame, a damped spring fitted to its width
// and to its height — tools/measure.mjs fit):
//   open:  height (response 0.252 s, damping 0.702 — it swells ~5 % past full
//          and settles) and width (0.258 s, 0.690) together (the tracker saw the
//          width only once wider than the button: its "0.04 s later" was that);
//   close: the width goes first (0.274 s, 0.766), the height ~0.02 s later
//          (0.352 s, 0.836) — no swell.
// The panel's top stays on the button's top; its sides and bottom travel.
// omega = 2π / response (rad/s), zeta = the damping fraction.
const GROW = {
  open: { h: { omega: 24.95, zeta: 0.702, delay: 0 }, w: { omega: 24.4, zeta: 0.69, delay: 0 } },
  close: { h: { omega: 17.85, zeta: 0.836, delay: 0.0229 }, w: { omega: 22.95, zeta: 0.766, delay: 0 } },
};
// A plain picker's panel (a text label, no button) does not hang from the
// label's top: a small blob on the label swells while its CENTRE runs to the
// panel's centre — faster than it grows, a little past it and back (Apple's
// plain .menu picker, same recording method; c = the centre's spring; the
// open's numbers grid-fitted to the tracked box, 3.7 pt rms).
const GROW_CENTRE = {
  open: {
    h: { omega: 26, zeta: 0.85, delay: 0 },
    w: { omega: 20, zeta: 0.7, delay: 0 },
    c: { omega: 28, zeta: 0.42, delay: 0 },
  },
  // (closing it shrinks about its centre first, then the blob runs up to the
  // label: grid-fitted, 11 pt rms — Apple's blob also rises ~8 pt above the
  // label before it turns back into it, which this does not do)
  close: {
    h: { omega: 13, zeta: 0.85, delay: 0 },
    w: { omega: 14, zeta: 0.7, delay: 0 },
    c: { omega: 16, zeta: 0.6, delay: 0.06 },
  },
};
// A .glass picker button: as the menu's, but its height leads more (and swells
// more) and its width starts later; closing, its height lingers a moment
// (the close grid-fitted to the tracked box).
const GROW_PICKER = {
  open: { h: { omega: 27.15, zeta: 0.598, delay: 0 }, w: { omega: 26.7, zeta: 0.698, delay: 0.03 } },
  close: { h: { omega: 18, zeta: 0.8, delay: 0.06 }, w: { omega: 26, zeta: 0.8, delay: 0.02 } },
};
const MOTIONS = { menu: GROW, picker: GROW_PICKER, plain: GROW_CENTRE };
const MOVED = ['left', 'top', 'width', 'height', 'borderRadius']; // what Grow sets on the panel
const STEP = 1 / 240; // the spring's integration step (s)
/** One step of a damped spring towards `to` (semi-implicit Euler, as 1.5's). */
function springStep(c, to, { omega, zeta }, dt) {
  c.v += (-omega * omega * (c.x - to) - 2 * zeta * omega * c.v) * dt;
  c.x += c.v * dt;
}
/** smoothstep: 0 below e0, 1 above e1. */
const smooth = (e0, e1, x) => {
  const u = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return u * u * (3 - 2 * u);
};
const lerp = (a, b, t) => a + (b - a) * t;
/**
 * Test hook (the parity lab only): globalThis.__GLASS_MOTION_AT__ = seconds
 * freezes every Grow at that time after its start, so one frame can be
 * pictured and compared with Apple's frame at the same time.
 */
const frozenAt = () => (typeof globalThis.__GLASS_MOTION_AT__ === 'number' ? globalThis.__GLASS_MOTION_AT__ : null);

/**
 * The panel (one element: its root is the glass host) growing out of the box
 * `from()` returns (the button, window pt) to its own place, and back when
 * `open` turns false — then onClosed(). The box Placed measures keeps the
 * panel's full size throughout, so it is placed where it will end.
 * animateOnMount: grow on the first render too (a menu opened by a tap is
 * mounted open); a menu shown open from the start just is open.
 */
function Grow({ open, from, onClosed, radius = 34, animateOnMount = true, motion = 'menu', children }) {
  const centre = motion === 'plain';
  const outer = useRef(null);
  const host = useRef(null);
  const [size, setSize] = useState(null); // the panel's own (full) size
  const anim = useRef(null);
  const closedRef = useRef(onClosed);
  closedRef.current = onClosed;

  // the panel at progress (h, w): 0 = the button, 1 = itself
  // q: how far the landing is (corners squared, rows sharp), 0–1, on a clock
  // r: how far the rows are in (shown and sharp), 0–1
  // pc: the centre's progress (centre mode; else the height's)
  const paint = (ph, pw, q, r = q, pc = ph) => {
    const el = host.current;
    const o = outer.current?.getBoundingClientRect();
    const fr = anim.current?.fr;
    if (!el || !o || !size || !fr) return;
    // the button's box in the panel's own coordinates (read each frame: the
    // panel is placed — Placed — after it first renders, and may follow a scroll)
    // Near the button Apple's panel is a blob ~1.35 x the button's height wide,
    // on its centre: opening, the button pinches into it and it swells; closing,
    // the panel narrows to the button's width and pinches into the blob only in
    // its last stretch (Apple's frames 12–17). So the width's far end depends
    // on how tall it still is.
    // (a plain label's blob is round, ~1.7 x the label's height, and stays
    // its own until it widens — Apple's frame 4: 56 x 56 pt)
    const blob = centre ? fr.height * 1.7 : Math.min(fr.width, fr.height * 1.35);
    const bw = centre ? blob : lerp(blob, fr.width, smooth(0.1, 0.45, ph));
    const F = { left: fr.left - o.left + (fr.width - bw) / 2, top: fr.top - o.top, width: bw, height: fr.height };
    const w = Math.max(1, lerp(F.width, size.w, pw));
    const h = Math.max(1, lerp(F.height, size.h, ph));
    const left = lerp(F.left, 0, pw);
    // centre mode: placed by its centre (the blob's on the label, then the
    // panel's); else its top travels with its height (it hangs from the button)
    const top = centre ? lerp(F.top + F.height / 2, size.h / 2, pc) - h / 2 : lerp(F.top, 0, ph);
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
    // an oval blob while it grows (round ends: half its smaller side), the
    // panel's corners only as it lands (Apple's frames 18–24)
    const p = Math.min(ph, pw);
    el.style.borderRadius = `${Math.min(lerp(Math.min(w, h) / 2, radius, smooth(0.6, 1, q)), w / 2, h / 2)}px`;
    el.style.setProperty('--gp-cx', `${-left}px`);
    el.style.setProperty('--gp-cy', `${-top}px`);
    // the rows show early but blurred, and sharpen as it lands (Apple's frames
    // 17–24); closing, they blur and go first
    el.style.setProperty('--gp-content', Math.min(smooth(0.25, 0.8, p), r < 1 && !open ? r : 1).toFixed(3));
    el.style.setProperty('--gp-blur', `${((1 - r) * 8).toFixed(2)}px`);
  };
  // The panel's own inline values of what the motion sets (React's: it does
  // not set them again on its own), kept when a motion starts from rest.
  const own = useRef(null);
  const keep = () => {
    const el = host.current;
    if (el && !own.current) own.current = MOVED.map((k) => el.style[k]);
  };
  // back to the panel's own style (at rest: nothing of the motion is left)
  const rest = () => {
    const el = host.current;
    if (!el) return;
    if (own.current) MOVED.forEach((k, i) => (el.style[k] = own.current[i]));
    own.current = null;
    for (const k of ['--gp-cx', '--gp-cy', '--gp-content', '--gp-blur']) el.style.removeProperty(k);
  };

  // measure the full size once (before anything is painted)
  useLayoutEffect(() => {
    if (size || !host.current) return;
    const r = host.current.getBoundingClientRect();
    setSize({ w: r.width, h: r.height });
  });

  // run the springs whenever `open` changes (and on mount); shown open from
  // the start: no motion until it first closes (a flag, not "first run":
  // StrictMode runs effects twice on mount)
  const still = useRef(!animateOnMount && open);
  useLayoutEffect(() => {
    if (!size) return undefined;
    if (still.current) {
      if (open && frozenAt() == null) return undefined;
      still.current = false;
    }
    const fr = from?.();
    if (!fr) {
      if (!open) closedRef.current?.();
      return undefined;
    }
    const prev = anim.current;
    const goal = open ? 1 : 0;
    const P = (MOTIONS[motion] || GROW)[open ? 'open' : 'close'];
    const ch = prev ? { ...prev.ch } : { x: open ? 0 : 1, v: 0 };
    const cw = prev ? { ...prev.cw } : { x: open ? 0 : 1, v: 0 };
    const cc = prev ? { ...prev.cc } : { x: open ? 0 : 1, v: 0 };
    const a = { fr, ch: { ...ch }, cw: { ...cw }, cc: { ...cc }, t: 0 };
    keep();
    anim.current = a;
    const advance = (dt) => {
      for (let n = Math.max(1, Math.round(dt / STEP)), i = 0; i < n; i++) {
        a.t += dt / n;
        if (a.t >= P.h.delay) springStep(a.ch, goal, P.h, dt / n);
        if (a.t >= P.w.delay) springStep(a.cw, goal, P.w, dt / n);
        if (P.c && a.t >= P.c.delay) springStep(a.cc, goal, P.c, dt / n);
      }
    };
    // the landing on a clock (Apple: rows sharp and corners square ~0.17 s into
    // the open, as the swell peaks; closing, both undone by ~0.2 s)
    const land = () => (open ? smooth(0.05, 0.17, a.t) : 1 - smooth(0.03, 0.2, a.t));
    // closing, the rows blur away first (Apple: gone ~0.07 s in)
    const rows = () => (open ? land() : 1 - smooth(0, 0.07, a.t));
    const done = () =>
      [a.ch, a.cw, ...(P.c ? [a.cc] : [])].every((c) => Math.abs(c.x - goal) < 0.001 && Math.abs(c.v) < 0.01);
    const finish = () => {
      anim.current = null;
      rest();
      if (!open) closedRef.current?.();
    };
    let raf = 0;
    const at = frozenAt();
    if (at != null) {
      // frozen (the lab): that moment, held (painted every frame: the panel
      // is placed after this runs)
      advance(at);
      if (at > 2 && done()) {
        finish();
        return undefined;
      }
      const hold = () => {
        paint(a.ch.x, a.cw.x, land(), rows(), P.c ? a.cc.x : a.ch.x);
        raf = requestAnimationFrame(hold);
      };
      hold();
      return () => cancelAnimationFrame(raf);
    }
    paint(a.ch.x, a.cw.x, land(), rows(), P.c ? a.cc.x : a.ch.x);
    let last = performance.now();
    const tick = (now) => {
      advance(Math.min(0.05, (now - last) / 1000));
      last = now;
      if (done()) return finish();
      paint(a.ch.x, a.cw.x, land(), rows(), P.c ? a.cc.x : a.ch.x);
      raf = requestAnimationFrame(tick);
      return undefined;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open, size]); // eslint-disable-line react-hooks/exhaustive-deps

  const child = Children.only(children);
  return (
    // (shrinking away, it no longer takes presses)
    <div ref={outer} style={{ position: 'relative', width: size?.w, height: size?.h, pointerEvents: open ? undefined : 'none' }}>
      {cloneElement(child, {
        ref: (el) => {
          host.current = el;
          const r = child.ref;
          if (typeof r === 'function') r(el);
          else if (r) r.current = el;
        },
      })}
    </div>
  );
}

// --- Motion: a panel scales out of a point (a popover out of its tail's tip) --------
// Measured on Apple's .popover (iPhone 17, the same recording method as the
// menu's): the whole popover — glass, tail and content — scales about its
// tail's tip, its bottom never moving.
//   open:  from 0.2 (fading in over the first ~0.1 s) to 1, response 0.26 s,
//          damping 0.85 (it touches ~101 % and settles) — fit 2.1 pt rms;
//   close: towards 0.1, response 0.39 s, damping 0.6, fading out by 0.19 s,
//          when it is gone (grid-fitted, 3.2 pt rms).
const POP = {
  open: { from: 0.2, omega: 24.2, zeta: 0.85, fade: [0, 0.1] },
  close: { to: 0.1, omega: 16, zeta: 0.6, fade: [0.08, 0.19], gone: 0.2 },
};
// --- Motion: alert + confirmation dialog -----------------------------------------
// Measured on Apple's .alert and .confirmationDialog (iPhone 17 recordings,
// captures/alert-finegrid-light-{alertmo,alertclose,dialogopen,dialogclose}.mp4;
// the panel's box from where the grid's texture stops, its opacity from how
// much texture shows through it, the dim from a page patch):
//   alert open:   scales from 1.15 to 1 about its centre — omega 17, damping
//                 0.8 (0.6 % rms) — while it fades in on a spring, omega 25.5,
//                 damping 1.1 (2.3 % rms); the page dim follows the very same
//                 curve as the alert's opacity.
//   alert close:  no scale: it (and the dim) fade out on omega 22.5, damping
//                 0.95 (0.8 % rms), gone in ~0.28 s.
//   dialog open:  out of its tail's tip like the popover — the popover's
//                 spring fits it as well (0.6 % rms); no dim.
//   dialog close: quicker than the popover: towards 0 (omega 15.5, damping
//                 0.75; 0.4 % rms), fading over 0.04 .. 0.13 s, gone at 0.14 s.
const ALERT_MOTION = {
  open: { from: 1.15, omega: 17, zeta: 0.8, fadeSpring: { omega: 25.5, zeta: 1.1 } },
  close: { to: 1, omega: 17, zeta: 1, fadeSpring: { omega: 22.5, zeta: 0.95 } },
};
const DIALOG_MOTION = {
  open: POP.open,
  close: { to: 0, omega: 15.5, zeta: 0.75, fade: [0.04, 0.13], gone: 0.14 },
};
/**
 * The child scaled (and faded) about `origin()` ({ x, y } in its own px)
 * from `motion.open.from` to 1, and back when `open` turns false — then
 * onClosed(). The box Placed measures is the child's full size throughout.
 * The fade is a smoothstep over motion.*.fade ([from, to] s), or a spring
 * when motion.*.fadeSpring ({ omega, zeta }) is given. onAlpha(alpha) hears
 * every painted opacity (the alert's dim follows it); onOpened() runs when
 * the open motion has settled.
 */
function Scale({ open, origin, onClosed, onOpened, onAlpha, motion = POP, animateOnMount = true, children }) {
  const box = useRef(null);
  const closedRef = useRef(onClosed);
  closedRef.current = onClosed;
  const openedRef = useRef(onOpened);
  openedRef.current = onOpened;
  const alphaRef = useRef(onAlpha);
  alphaRef.current = onAlpha;
  const cur = useRef(null); // { x, v }: the scale now (a close cut short starts there)
  // shown open from the start: no motion until it first closes (a flag, not
  // "first run": StrictMode runs this effect twice on mount)
  const still = useRef(!animateOnMount && open);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    if (still.current) {
      if (open && frozenAt() == null) return undefined;
      still.current = false;
    }
    const M = open ? motion.open : motion.close;
    const goal = open ? 1 : M.to;
    // (frozen — the lab — always from the start: StrictMode runs this twice)
    const c = cur.current && frozenAt() == null ? { ...cur.current } : { x: open ? M.from : 1, v: 0 };
    // (frozen: from the start too — StrictMode's second run would read the
    // first run's painted opacity)
    const a0 = frozenAt() == null ? Number(el.style.opacity || (open ? 0 : 1)) : open ? 0 : 1;
    // a spring fade (the alert's): its progress 0 → 1, from where it is now
    const fs = M.fadeSpring;
    const fa = { x: open ? a0 : 1 - a0, v: 0 };
    let t = 0;
    const o = origin?.() || { x: el.offsetWidth / 2, y: el.offsetHeight / 2 };
    el.style.transformOrigin = `${o.x}px ${o.y}px`;
    const paint = () => {
      const f = fs ? clamp01(fa.x) : smooth(M.fade[0], M.fade[1], t);
      const alpha = fs ? (open ? f : 1 - f) : open ? Math.max(a0, f) : Math.min(a0, 1 - f);
      el.style.transform = `scale(${c.x.toFixed(4)})`;
      el.style.opacity = alpha.toFixed(3);
      alphaRef.current?.(alpha);
      cur.current = c;
    };
    const finish = () => {
      cur.current = null;
      el.style.transform = '';
      el.style.transformOrigin = '';
      el.style.opacity = '';
      if (!open) {
        el.style.opacity = '0'; // (gone until it unmounts)
        alphaRef.current?.(0);
        closedRef.current?.();
      } else {
        alphaRef.current?.(1);
        openedRef.current?.();
      }
    };
    const advance = (dt) => {
      for (let n = Math.max(1, Math.round(dt / STEP)), i = 0; i < n; i++) {
        t += dt / n;
        springStep(c, goal, M, dt / n);
        if (fs) springStep(fa, 1, fs, dt / n);
      }
    };
    const faded = () => (fs ? Math.abs(fa.x - 1) < 0.002 && Math.abs(fa.v) < 0.01 : t >= (open ? M.fade[1] : M.gone));
    const done = () => (open ? Math.abs(c.x - 1) < 0.001 && Math.abs(c.v) < 0.01 && faded() : faded());
    const at = frozenAt();
    if (at != null) {
      advance(at);
      if (at > 2 && done()) finish();
      else paint();
      return undefined;
    }
    paint();
    let raf = 0;
    let last = performance.now();
    const tick = (now) => {
      advance(Math.min(0.05, (now - last) / 1000));
      last = now;
      if (done()) return finish();
      paint();
      raf = requestAnimationFrame(tick);
      return undefined;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    // (shrinking away, it no longer takes presses)
    <div ref={box} style={{ pointerEvents: open ? undefined : 'none' }}>
      {children}
    </div>
  );
}

/**
 * open → shown: stays true while the panel shrinks back after `open` turns
 * false. Returns [shown, onClosed].
 */
function useShown(open) {
  const [closing, setClosing] = useState(false);
  const [was, setWas] = useState(open);
  if (was !== open) {
    // (React's "state from the previous render" pattern: no effect, no flash)
    setWas(open);
    setClosing(!open);
  }
  return [open || closing, () => setClosing(false)];
}

/** A full-window layer: the dim (colour) or a clear tap-catcher, closing on tap.
 *  boxRef: its element (the alert fades its dim in and out through it). */
function Backdrop({ colour, onTap, boxRef }) {
  useEffect(() => {
    if (!colour) return undefined;
    repicture();
    return repicture;
  }, [colour]);
  return <div ref={boxRef} onPointerDown={onTap} style={{ position: 'absolute', inset: 0, background: colour || 'transparent', pointerEvents: 'auto' }} />;
}

/** A box over exactly the window, inside the layer (which may cover a whole,
 *  scrolled page): what a sheet stands on. */
function WindowBox({ children }) {
  const box = useRef(null);
  // The window from the FIRST render on: it is measured against the layer
  // now (Overlay's box covers the layer exactly). It used to start as 100% of
  // the layer — inside the page's root that is the whole page (2615 px in the
  // UI lab), so a sheet's rise, which reads its box as it starts, rose from
  // the bottom of the PAGE, off-screen, then jumped into place on the next
  // render (found 2026-12-14 recording the sheet frame by frame).
  const [at, setAt] = useState(() => {
    const L = overlayLayer()?.getBoundingClientRect() || { left: 0, top: 0 };
    return { left: -L.left, top: -L.top, width: window.innerWidth, height: window.innerHeight };
  });
  // (the layer moved into the root: measure again — see placeLayer)
  const [, again] = useState(0);
  useEffect(() => {
    const f = () => again((n) => n + 1);
    placedAgain.add(f);
    return () => placedAgain.delete(f);
  }, []);
  useLayoutEffect(() => {
    const L = box.current?.offsetParent?.getBoundingClientRect();
    if (!L) return;
    const next = { left: -L.left, top: -L.top, width: window.innerWidth, height: window.innerHeight };
    if (next.left !== at.left || next.top !== at.top || next.width !== at.width || next.height !== at.height) setAt(next);
  });
  return (
    <div ref={box} style={{ position: 'absolute', ...at, pointerEvents: 'none' }}>
      {children}
    </div>
  );
}

/** Renders into the overlay layer. */
function Overlay({ children, z = 1000 }) {
  const el = overlayLayer();
  return el
    ? createPortal(<div style={{ position: 'absolute', inset: 0, zIndex: z, pointerEvents: 'none' }}>{children}</div>, el)
    : null;
}

// --- Rows from children --------------------------------------------------------
/** GlassDivider: a separator between menu rows (SwiftUI Divider()). */
export function GlassDivider() {
  return null;
}
/** GlassSection: its rows with dividers round them (SwiftUI Section { }). */
export function GlassSection() {
  return null;
}

/** The plain text of a React child (a row's label). */
function textOf(node) {
  if (node == null || node === false) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isValidElement(node)) return textOf(node.props.children);
  return '';
}

/**
 * Menu rows (GlassMenuPanel items) from SwiftUI-style children. A row's
 * `run` is its action; `tag` its picker value; `rows` a submenu's rows.
 */
function rowsFrom(children) {
  const out = [];
  const walk = (list) => {
    Children.forEach(list, (c) => {
      if (!isValidElement(c)) return;
      const p = c.props;
      if (c.type === Fragment) walk(p.children);
      else if (c.type === GlassDivider) out.push('separator');
      else if (c.type === GlassSection) {
        out.push('separator');
        walk(p.children);
        out.push('separator');
      } else if (c.type === GlassMenu)
        out.push({ label: typeof p.label === 'string' ? p.label : textOf(p.label), icon: p.icon, submenu: true, rows: rowsFrom(p.children), items: p.items });
      else
        out.push({
          label: p.label ?? textOf(p.children),
          icon: p.icon && !isValidElement(p.icon) ? p.icon : undefined,
          destructive: p.role === 'destructive' || !!p.destructive,
          checked: p.checked,
          tag: p.tag,
          run: p.action ?? p.onPress ?? p.onClick,
        });
    });
  };
  walk(children);
  // no leading / trailing / doubled dividers
  return out.filter((r, i, a) => r !== 'separator' || (i > 0 && i < a.length - 1 && a[i - 1] !== 'separator'));
}

// --- GlassMenu ---------------------------------------------------------------
/** The menu button's default look: a .glass button (the menu's measured lens). */
function MenuTrigger({ label, icon, onClick, tune }) {
  const dark = useGlassDark();
  // its own glass (the user's saved menu button, else the button glass + the menu's tweak)
  return <GlassButton icon={icon} label={label} onClick={onClick} lens={savedLens('menu', 'button', dark, withTweak(buttonLens(dark), menuButtonTweak(dark)))} tune={tune} />;
}

/**
 * The trigger box: the caller's element (label as an element), or ours. While
 * open the button is replaced by an empty box of its size: Apple's button
 * turns INTO the panel. Returns [node, rectRef].
 */
function useTrigger({ label, icon, open, toggle, hideWhileOpen, triggerTune, Default = MenuTrigger }) {
  const box = useRef(null);
  const rect = useRef(null);
  // the button's size, for the empty box that stands in for it while open
  // (state: an open-from-the-start menu re-renders once it is measured,
  // before anything is painted)
  const [size, setSize] = useState(null);
  const press = () => {
    rect.current = box.current?.getBoundingClientRect() || null;
    if (rect.current) setSize({ w: rect.current.width, h: rect.current.height });
    toggle();
  };
  // measured each render too (a controlled open has no click)
  useLayoutEffect(() => {
    if (box.current && (!open || !rect.current)) {
      const r = box.current.getBoundingClientRect();
      if (r.width) {
        rect.current = r;
        if (!size || size.w !== r.width || size.h !== r.height) setSize({ w: r.width, h: r.height });
      }
    }
  });
  if (label === undefined) return [null, rect];
  const inner =
    open && hideWhileOpen && size ? (
      <span style={{ display: 'block', width: size.w, height: size.h }} />
    ) : isValidElement(label) ? (
      <span onClick={press} style={{ display: 'contents' }}>{label}</span>
    ) : (
      <Default label={label} icon={icon} onClick={press} tune={triggerTune} />
    );
  return [
    <span ref={box} style={{ display: 'inline-block', verticalAlign: 'middle' }}>{inner}</span>,
    { get current() { return box.current?.getBoundingClientRect() || null; } },
  ];
}

/**
 * SwiftUI Menu: a button that opens a menu of its children. Props: label
 * (text, or an element = your own button), icon ({ src, w, h }), children
 * (rows) or items, onSelect(row, index), isPresented / defaultPresented /
 * onPresentedChange / onDismiss, anchor (an element instead of label),
 * width / height / checkIcon / chevronIcon / tune (the panel's), triggerTune.
 */
export function GlassMenu({
  label, icon, children, items, onSelect, isPresented, defaultPresented, onPresentedChange, onDismiss,
  anchor, width = 251.33, height, checkIcon, chevronIcon, tune, triggerTune, variant = 'menu',
}) {
  const dark = useGlassDark();
  const [open, setOpen] = usePresented({ isPresented, defaultPresented, onPresentedChange, onDismiss });
  const [trail, setTrail] = useState([]); // open submenus (their rows)
  useAnchorToggle(anchor, open, setOpen);
  const [shown, closed] = useShown(open);
  // (the button stays away until the panel has shrunk back into it)
  const [trigger, rect] = useTrigger({ label, icon, open: shown, toggle: () => setOpen(!open), hideWhileOpen: true, triggerTune });
  const firstOpen = useRef(open); // shown open from the start: no grow
  useEffect(() => {
    if (shown) return;
    setTrail([]);
    firstOpen.current = false; // later opens grow
  }, [shown]);
  const top = trail.length ? trail[trail.length - 1] : items ? items.map((r) => (typeof r === 'object' ? { ...r, run: r.onSelect } : r)) : rowsFrom(children);
  const rows = top.map((r) => {
    if (r === 'separator' || r?.separator) return r;
    return {
      ...r,
      onSelect: undefined,
      chevron: undefined,
    };
  });
  const pick = (row, i) => {
    const r = top[i] ?? row;
    if (r.submenu && (r.rows || r.items)) {
      setTrail((t) => [...t, r.rows || r.items]);
      return;
    }
    r.run?.();
    onSelect?.(r, i);
    setOpen(false);
  };
  const place = (w, h) => {
    const r = anchor ? anchor.getBoundingClientRect() : rect.current;
    if (!r) return { left: EDGE, top: EDGE };
    const cx = r.left + r.width / 2;
    return clampBox(cx - w / 2 + 0.13 + (dark ? -1.67 : 0), r.top + 0.7 + (dark ? -1.33 : 0), w, h);
  };
  return (
    <>
      {trigger}
      {shown && (
        <Overlay>
          {open && <Backdrop onTap={() => setOpen(false)} />}
          <Placed place={place}>
            <Grow open={open} from={() => (anchor ? anchor.getBoundingClientRect() : rect.current)} onClosed={closed} radius={tune?.radius ?? 34} animateOnMount={!firstOpen.current}>
              <GlassMenuPanel variant={variant} items={rows} width={width} height={trail.length ? undefined : height} checkIcon={checkIcon} chevronIcon={chevronIcon} tune={tune} onSelect={pick} />
            </Grow>
          </Placed>
        </Overlay>
      )}
    </>
  );
}

// --- GlassPicker (.pickerStyle(.menu)) ---------------------------------------------
/** SF Symbols-like chevron.up.chevron.down (8.67 x 12.67 pt), drawn. */
function UpDown({ color }) {
  return (
    <svg aria-hidden="true" width="8.67" height="12.67" viewBox="0 0 8.67 12.67" style={{ flex: 'none', color }}>
      <path d="M1 4.6 L4.33 1.2 L7.67 4.6 M1 8.07 L4.33 11.47 L7.67 8.07" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function PickerTrigger({ label, onClick, glass, tint, buttonLens: buttonOver }) {
  const dark = useGlassDark();
  // (glass: the GlassButton's auto text colour — useGlassText.js)
  const colour = glass ? `var(--glass-text, ${dark ? '#fff' : '#000'})` : tint ?? (dark ? 'rgb(0,145,255)' : 'rgb(0,136,255)');
  const content = (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, color: colour, font: `400 16.75px/1 ${SYS}`, letterSpacing: '-0.43px', whiteSpace: 'nowrap' }}>
      {label}
      <UpDown color={colour} />
    </span>
  );
  // tune.button = lens overrides of this .glass button (the glass tuner's picker button)
  if (glass) return <GlassButton onClick={onClick} lens={savedLens('picker', 'button', dark, withTweak(buttonLens(dark), pickerButtonTweak(dark)))} tune={buttonOver ? { lens: buttonOver } : undefined}>{content}</GlassButton>;
  return (
    <button type="button" onClick={onClick} style={{ height: 33.33, border: 0, padding: 0, background: 'transparent', outline: 'none', WebkitTapHighlightColor: 'transparent' }}>
      {content}
    </button>
  );
}

/**
 * SwiftUI Picker in a menu (.pickerStyle(.menu)): shows the selected row's
 * text + chevrons; opens the picker panel with a check on the selection.
 * Props: label (accessible name), selection / defaultSelection /
 * onSelectionChange (or onChange), children (rows with tag) or options
 * ([{ value, label }]), buttonStyle 'plain' (default, tinted text) | 'glass',
 * tint, trigger (your own element instead of ours), anchor, width / height /
 * checkIcon / tune (the panel's), isPresented & co.
 */
export function GlassPicker({
  label, selection, defaultSelection, onSelectionChange, onChange, children, options, buttonStyle = 'plain', tint, trigger: triggerEl,
  anchor, width = 250.67, height, checkIcon, tune, isPresented, defaultPresented, onPresentedChange, onDismiss,
}) {
  const [inner, setInner] = useState(defaultSelection);
  const value = selection !== undefined ? selection : inner;
  const choose = (v) => {
    if (selection === undefined) setInner(v);
    onSelectionChange?.(v);
    onChange?.(v);
  };
  const [open, setOpen] = usePresented({ isPresented, defaultPresented, onPresentedChange, onDismiss });
  useAnchorToggle(anchor, open, setOpen);
  const rows = options ? options.map((o) => ({ label: o.label ?? String(o.value), tag: o.value })) : rowsFrom(children);
  const current = rows.find((r) => r !== 'separator' && r.tag === value);
  const shown = triggerEl ?? (current?.label || label || '');
  const glass = buttonStyle === 'glass';
  // ONE component type for as long as glass / tint stay the same: a new
  // function on every render was a new type to React, so any re-render of the
  // page (a stepper changing) threw the button away and mounted a fresh one —
  // its glass and auto text started over (the button vanished for a moment).
  const buttonOver = tune?.button; // lens overrides of the .glass button
  const buttonKey = JSON.stringify(buttonOver ?? null);
  const Default = useMemo(() => function PickerDefault({ label: l, onClick }) {
    return <PickerTrigger label={l} onClick={onClick} glass={glass} tint={tint} buttonLens={buttonOver} />;
  }, [glass, tint, buttonKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [present, closed] = useShown(open);
  const firstOpen = useRef(open); // shown open from the start: no grow
  useEffect(() => {
    if (!present) firstOpen.current = false;
  }, [present]);
  // the .glass button turns into the panel (Apple's: it is away while open);
  // a plain label stays where it is, under the panel
  const [trigger, rect] = useTrigger({ label: anchor ? undefined : shown, open: present, toggle: () => setOpen(!open), hideWhileOpen: glass, Default });
  const place = (w, h) => {
    const r = anchor ? anchor.getBoundingClientRect() : rect.current;
    if (!r) return { left: EDGE, top: EDGE };
    return clampBox(r.left + r.width / 2 - w / 2 - 1, r.top - 1.5 * (glass ? 1 : 0), w, h);
  };
  return (
    <>
      <span aria-label={label} style={{ display: 'contents' }}>{trigger}</span>
      {present && (
        <Overlay>
          {open && <Backdrop onTap={() => setOpen(false)} />}
          <Placed place={place}>
            <Grow open={open} from={() => (anchor ? anchor.getBoundingClientRect() : rect.current)} onClosed={closed} radius={tune?.radius ?? 34} animateOnMount={!firstOpen.current} motion={glass ? 'picker' : 'plain'}>
            <GlassMenuPanel
              variant="picker"
              width={width}
              height={height}
              checkIcon={checkIcon}
              tune={tune}
              items={rows.map((r) => (r === 'separator' ? r : { label: r.label, icon: r.icon, checked: r.tag === value }))}
              onSelect={(_, i) => {
                choose(rows[i].tag);
                setOpen(false);
              }}
            />
            </Grow>
          </Placed>
        </Overlay>
      )}
    </>
  );
}

// --- Anchored panels: popover, confirmation dialog -----------------------------
/** The anchor of a modifier-style component: its children, measured. */
function useAnchorBox(children, anchor) {
  const box = useRef(null);
  const node = anchor || children == null ? children ?? null : <span ref={box} style={{ display: 'inline-block', verticalAlign: 'middle' }}>{children}</span>;
  const rectOf = () => (anchor ? anchor.getBoundingClientRect() : box.current?.getBoundingClientRect() || null);
  return [node, rectOf];
}
/** Above the anchor, the tail's tip `gap` pt below its top, on its centre. */
function placeOverTail(r, w, h, tail, gap) {
  if (!r) return { left: EDGE, top: EDGE };
  const cx = r.left + r.width / 2;
  return clampBox(cx - tail.tipX - w / 2, r.top + gap - tail.tipY - h / 2, w, h);
}

/**
 * SwiftUI .popover(isPresented:): children = the view it's attached to (the
 * button), `content` = what the popover shows. Or 1.5's form: `label` (+ icon)
 * makes a .glass button that toggles it. Props: width (240.67), height
 * (98.33), tail (POPOVER_TAIL overrides, or false), tune, anchor, isPresented & co.
 */
export function GlassPopover({
  children, content, label, icon, width = 240.67, height = 98.33, tail, tune, anchor, triggerTune,
  isPresented, defaultPresented, onPresentedChange, onDismiss,
}) {
  const [open, setOpen] = usePresented({ isPresented, defaultPresented, onPresentedChange, onDismiss });
  useAnchorToggle(anchor, open, setOpen);
  const own = label !== undefined && !anchor ? <MenuTrigger label={label} icon={icon} onClick={() => setOpen(!open)} tune={triggerTune} /> : null;
  const [node, rectOf] = useAnchorBox(own ?? children, anchor);
  const t = { ...POPOVER_TAIL, ...(tail || {}) };
  const [shown, closed] = useShown(open);
  const firstOpen = useRef(open); // shown open from the start: no motion
  useEffect(() => {
    if (!shown) firstOpen.current = false;
  }, [shown]);
  return (
    <>
      {node}
      {shown && (
        <Overlay>
          {open && <Backdrop onTap={() => setOpen(false)} />}
          <Placed place={(w, h) => placeOverTail(rectOf(), w, h, t, 1)}>
            {/* it scales about its tail's tip (the centre, offset by the tip) */}
            <Scale open={open} onClosed={closed} animateOnMount={!firstOpen.current} origin={() => ({ x: width / 2 + t.tipX, y: height / 2 + t.tipY })}>
              <GlassPopoverPanel width={width} height={height} tail={tail} tune={tune}>
                {own ? children : content}
              </GlassPopoverPanel>
            </Scale>
          </Placed>
        </Overlay>
      )}
    </>
  );
}

/** Alert / dialog actions from children (GlassButton) or an actions array. */
function actionsFrom(children, actions, close) {
  const list = actions && !isValidElement(actions) && Array.isArray(actions) ? actions : rowsFrom(actions ?? children).filter((r) => r !== 'separator');
  return list.map((a) => ({
    label: a.label,
    destructive: a.destructive || a.role === 'destructive',
    cancel: a.role === 'cancel' || a.cancel,
    onPress: () => {
      (a.run ?? a.onPress ?? a.action)?.();
      close();
    },
  }));
}

/**
 * SwiftUI .confirmationDialog: Apple's iOS 27 dialog with a tail down to the
 * button it came from. children = that button; actions = its buttons
 * (GlassButton elements, or [{ label, role, action }]); title, message,
 * isPresented & co, anchor, tail, tune.
 */
export function GlassConfirmationDialog({ children, title, message, actions, anchor, tail, tune, isPresented, defaultPresented, onPresentedChange, onDismiss }) {
  const [open, setOpen] = usePresented({ isPresented, defaultPresented, onPresentedChange, onDismiss });
  useAnchorToggle(anchor, open, setOpen);
  const [node, rectOf] = useAnchorBox(children, anchor);
  const t = { ...DIALOG_TAIL, ...(tail || {}) };
  const [shown, closed] = useShown(open);
  const firstOpen = useRef(open); // shown open from the start: no motion
  useEffect(() => {
    if (!shown) firstOpen.current = false;
  }, [shown]);
  // the tail's tip in the panel's own px: its box is measured once placed
  const panel = useRef(null);
  const tip = () => {
    const el = panel.current;
    return { x: (el?.offsetWidth ?? 0) / 2 + t.tipX, y: (el?.offsetHeight ?? 0) / 2 + t.tipY };
  };
  return (
    <>
      {node}
      {shown && (
        <Overlay>
          {open && <Backdrop onTap={() => setOpen(false)} />}
          <Placed place={(w, h) => placeOverTail(rectOf(), w, h, t, 1.17)}>
            {/* it scales out of its tail's tip, as the popover */}
            <Scale open={open} onClosed={closed} onOpened={repicture} animateOnMount={!firstOpen.current} motion={DIALOG_MOTION} origin={tip}>
              <div ref={panel}>
                <GlassAlertPanel variant="dialog" title={title} message={message} actions={actionsFrom(null, actions, () => setOpen(false))} tail={tail} tune={tune} />
              </div>
            </Scale>
          </Placed>
        </Overlay>
      )}
    </>
  );
}

// --- GlassAlert --------------------------------------------------------------
/**
 * SwiftUI .alert(title, isPresented:) { buttons } message: { text }: a
 * centred glass box over the dimmed page. children = its buttons
 * (GlassButton, role "cancel" / "destructive"; none = one "OK"), or actions
 * ([{ label, role, action }]). Two buttons sit side by side (a cancel one
 * on the left, as SwiftUI puts it); more stack. Props: title, message,
 * isPresented & co, tune.
 */
export function GlassAlert({ title, message, children, actions, tune, isPresented, defaultPresented, onPresentedChange, onDismiss, style, ...rest }) {
  const dark = useGlassDark();
  const safeCtx = useContext(SafeAreaContext);
  const [open, setOpen] = usePresented({ isPresented, defaultPresented, onPresentedChange, onDismiss });
  // (rest / style: 1.5's panel props, kept for people who placed the box themselves)
  let list = actionsFrom(children, actions, () => setOpen(false));
  if (!list.length) list = [{ label: 'OK', onPress: () => setOpen(false) }];
  if (list.length === 2 && list[1].cancel && !list[0].cancel) list = [list[1], list[0]];
  const place = (w, h) => {
    const safe = safeCtx || cssSafeArea();
    const vh = window.innerHeight;
    const cy = (safe.top + vh - safe.bottom) / 2;
    return clampBox((window.innerWidth - w) / 2, cy - h / 2, w, h);
  };
  const [shown, closed] = useShown(open);
  const firstOpen = useRef(open); // shown open from the start: no motion
  useEffect(() => {
    if (!shown) firstOpen.current = false;
  }, [shown]);
  // the dim fades with the alert (Apple's dim and alert share one curve)
  const dim = useRef(null);
  const dimAlpha = (a) => {
    if (dim.current) dim.current.style.opacity = a >= 1 ? '' : a.toFixed(3);
  };
  if (!shown) return null;
  return (
    <Overlay>
      <Backdrop colour={dimColour(dark)} onTap={() => {}} boxRef={dim} />
      <Placed place={place}>
        {/* settled: the glass sees the page under the full dim */}
        <Scale open={open} onClosed={closed} onOpened={repicture} onAlpha={dimAlpha} animateOnMount={!firstOpen.current} motion={ALERT_MOTION}>
          <GlassAlertPanel {...rest} style={style} title={title} message={message} actions={list} tune={tune} />
        </Scale>
      </Placed>
    </Overlay>
  );
}

// --- GlassSheet --------------------------------------------------------------
/** 1.5's detents were fractions of the window: the nearest of Apple's three. */
const detentName = (d) => (typeof d === 'number' ? (d <= 0.3 ? 'small' : d <= 0.65 ? 'medium' : 'large') : d);

// --- Sheet motion ---------------------------------------------------------------
// Measured on Apple's .sheet (iPhone 17 recordings, the sheet's top edge per
// frame, captures/sheet-finegrid-light-{motion,dismiss}.mp4):
//   rise     from the window's bottom: omega 17, damping 0.95 (fit 4.1 pt rms)
//   settle   to a detent after a drag or a detent change: omega 16, damping
//            1.0 (2.1 pt rms) — UIKit's critically damped sheet spring
//   dismiss  back down: omega 21.5, damping 1.13, aimed 6 pt past the bottom
//            (3.4 pt rms)
// Between medium and large the glass sheet turns into the large one as its
// top rises: the side insets close as (1 - p)^0.6 of 7.67 pt (p: 0 at the
// medium top, 1 at large's 62 pt; fits Apple's edge to ~1 pt), the bottom
// gap drops from 9 to ~3 pt early, then under the screen (-40) at the end;
// the solid fades in as p passes 0.5 — at once going up, over 0.22 s coming
// down (Apple's frames). The page dim follows the sheet's rise.
const SHEET_MOTION = {
  rise: { omega: 17, zeta: 0.95 },
  settle: { omega: 16, zeta: 1.0 },
  dismiss: { omega: 21.5, zeta: 1.13, past: 6 },
  solidAt: 0.5,
  solidIn: 0.03,
  solidOut: 0.22,
};
const SHEET_EDGE = 7.67;
const SHEET_GAP = 9;
const LARGE_TOP = 62;
const LARGE_GAP = -40;
const clamp01 = (x) => Math.max(0, Math.min(1, x));

/**
 * SwiftUI .sheet(isPresented:onDismiss:) { content
 * .presentationDetents([...]) }: rises from the bottom over the dimmed page.
 * Drag it by its top (the grabber and the header) between its detents, or
 * down to dismiss it; a tap on the grabber steps to the next detent, a tap
 * on the dim closes it.
 * Props: isPresented & co (1.5: open / onClose), presentationDetents
 * (['small' | 'medium' | 'large'], default from the config; 1.5: detents as
 * fractions + detent index), onDetentChange(name, index), children (or a
 * function of the detent name it looks like now, for content laid out per
 * detent: 'large' as soon as a dragged sheet turns solid), tune.
 */
export function GlassSheet({
  children, isPresented, defaultPresented, onPresentedChange, onDismiss, open: open15, onClose,
  presentationDetents, detents, detent, onDetentChange, tune, height,
}) {
  const dark = useGlassDark();
  const [open, setOpen] = usePresented({
    isPresented: isPresented ?? open15,
    defaultPresented,
    onPresentedChange,
    onDismiss: () => {
      onDismiss?.();
      onClose?.();
    },
  });
  const configured = useGlassSettings('sheet', {}).presentationDetents;
  const list = (presentationDetents ?? (detents ? detents.map(detentName) : undefined)) || null;
  const names = list || configured || ['large'];
  const first = typeof detent === 'number' ? detent : 0;
  const [index, setIndex] = useState(first);
  const current = names[Math.min(index, names.length - 1)];
  const [shown, closed] = useShown(open);
  const [moving, setMoving] = useState(null); // null at rest, else 'glass' | 'solid'
  const panel = useRef(null);
  const dim = useRef(null);
  const sim = useRef({ mode: null, y: 0, v: 0, s: 0, to: 0, base: 0, t: 0, raf: 0 });
  const still = useRef(open); // shown open from the start: no rise (StrictMode-safe flag)
  const drag = useRef(null);
  const live = useRef({});
  live.current = { names, index, current, closed, setMoving, height };

  // The window the sheet stands in (WindowBox), and each detent's top there
  const win = () => {
    const box = panel.current?.offsetParent;
    return { W: box?.clientWidth || window.innerWidth, H: box?.clientHeight || window.innerHeight };
  };
  const topOf = (name, H) => (name === 'large' ? LARGE_TOP : H - SHEET_GAP - (live.current.height ?? (name === 'small' ? 223.67 : 450)));
  const tops = (H) => live.current.names.map((n) => topOf(n, H));
  // The sheet's box for a top edge y: resized between the detents (morphing
  // into the large sheet above the highest glass detent), slid as one
  // piece below `base` (the detent it rises to / falls from)
  const shape = (y, H, W) => {
    const ns = live.current.names;
    const glassTops = ns.filter((n) => n !== 'large').map((n) => topOf(n, H));
    const glassTop = glassTops.length ? Math.min(...glassTops) : topOf('medium', H);
    const at = (yy) => {
      const p = ns.includes('large') || yy < glassTop ? clamp01((glassTop - yy) / (glassTop - LARGE_TOP)) : 0;
      const inset = SHEET_EDGE * Math.pow(1 - p, 0.6);
      const gap = lerp(lerp(SHEET_GAP, 3, smooth(0, 0.35, p)), LARGE_GAP, smooth(0.88, 1, p));
      return { left: inset, top: yy, width: W - 2 * inset, height: H - gap - yy, p };
    };
    const b = sim.current.base;
    return y >= b ? { ...at(b), top: y } : at(y);
  };
  const paint = () => {
    const el = panel.current;
    if (!el) return;
    const { W, H } = win();
    const c = sim.current;
    const b = shape(c.y, H, W);
    el.style.setProperty('--gp-l', `${b.left}px`);
    el.style.setProperty('--gp-t', `${b.top}px`);
    el.style.setProperty('--gp-w', `${b.width}px`);
    el.style.setProperty('--gp-h', `${b.height}px`);
    el.style.setProperty('--gp-solid', c.s.toFixed(3));
    // the dim, by how far the sheet has risen to the detent it slides in
    // from / out to (Apple's dim tracks the sheet's rise to within 2 %)
    if (dim.current) dim.current.style.opacity = clamp01((H - c.y) / (H - c.base)).toFixed(3);
    const m = c.s >= 1 ? 'solid' : 'glass';
    if (c.m !== m) {
      c.m = m;
      live.current.setMoving(m);
    }
  };
  // one step of dt s: the spring (not while a finger holds it) and the solid
  const advance = (dt) => {
    const c = sim.current;
    const { W, H } = win();
    for (let n = Math.max(1, Math.round(dt / STEP)), i = 0; i < n; i++) {
      const h = dt / n;
      c.t += h;
      if (c.mode !== 'drag') {
        const M = SHEET_MOTION[c.mode];
        const k = { x: c.y, v: c.v };
        springStep(k, c.to, M, h);
        c.y = k.x;
        c.v = k.v;
      }
      const want = shape(c.y, H, W).p >= SHEET_MOTION.solidAt ? 1 : 0;
      if (want > c.s) c.s = Math.min(1, c.s + h / SHEET_MOTION.solidIn);
      else if (want < c.s) c.s = Math.max(0, c.s - h / SHEET_MOTION.solidOut);
    }
  };
  const done = () => {
    const c = sim.current;
    if (c.mode === 'dismiss') return c.y >= win().H;
    return c.mode !== 'drag' && Math.abs(c.y - c.to) < 0.3 && Math.abs(c.v) < 4 && (c.s === 0 || c.s === 1);
  };
  const finish = () => {
    const c = sim.current;
    cancelAnimationFrame(c.raf);
    const was = c.mode;
    c.mode = null;
    c.m = null;
    const el = panel.current;
    if (was === 'dismiss') {
      // Gone: keep its last (off-screen) shape and hide it until it unmounts.
      // Taking the motion's values off first let it fall back to its resting
      // CSS box for a frame (the large sheet: the whole window flashed grey
      // after every close — found 2026-12-14 recording the close).
      if (el) el.style.visibility = 'hidden';
      if (dim.current) dim.current.style.opacity = '0';
      live.current.closed();
      return;
    }
    if (el) ['--gp-l', '--gp-t', '--gp-w', '--gp-h', '--gp-solid'].forEach((v) => el.style.removeProperty(v));
    if (dim.current) dim.current.style.opacity = '';
    live.current.setMoving(null);
    repicture(); // the page under the glass, now dimmed
  };
  const tick = (now) => {
    const c = sim.current;
    advance(Math.min(0.05, (now - c.last) / 1000));
    c.last = now;
    if (done()) return finish();
    paint();
    c.raf = requestAnimationFrame(tick);
    return undefined;
  };
  // start (or redirect) a motion: mode, the top it goes to, the sliding base
  const run = (mode, to, base) => {
    const c = sim.current;
    const { H } = win();
    if (c.mode === null) {
      // from rest: where the resting sheet is
      c.y = topOf(live.current.current, H);
      c.v = 0;
      c.s = live.current.current === 'large' ? 1 : 0;
    }
    cancelAnimationFrame(c.raf);
    Object.assign(c, { mode, to, base, t: 0, last: performance.now() });
    const at = frozenAt();
    if (at != null && mode !== 'drag') {
      advance(at);
      if (at > 2 && done()) finish();
      else paint();
      return;
    }
    paint();
    if (mode !== 'drag') c.raf = requestAnimationFrame(tick);
  };

  // presented / dismissed
  useLayoutEffect(() => {
    if (!shown || !panel.current) return undefined;
    const { H } = win();
    if (open) {
      setIndex(first);
      if (still.current && frozenAt() == null) return undefined;
      still.current = false;
      const c = sim.current;
      panel.current.style.visibility = ''; // (hidden at the end of a dismiss)
      const name = names[Math.min(first, names.length - 1)];
      Object.assign(c, { mode: 'rise', y: H, v: 0, s: name === 'large' ? 1 : 0 });
      run('rise', topOf(name, H), topOf(name, H));
    } else {
      still.current = false;
      const c = sim.current;
      // (a sheet at rest slides down in its own detent's shape)
      run('dismiss', H + SHEET_MOTION.dismiss.past, c.mode === null ? topOf(current, H) : Math.min(c.y, c.base));
    }
    return undefined;
  }, [open, shown]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => cancelAnimationFrame(sim.current.raf), []);

  // to a detent (a grabber tap, or the end of a drag)
  const goTo = (i, v = 0) => {
    const { H } = win();
    setIndex(i);
    if (i !== index) onDetentChange?.(names[i], i);
    sim.current.v = v;
    run('settle', topOf(names[i], H), Math.max(...tops(H)));
    if (sim.current.mode === 'settle' && v) sim.current.v = v;
  };
  // a tap on the grabber: the next detent (from the pointer-up below — the
  // sheet holds the pointer, so the grabber itself gets no click)
  const step = () => {
    if (names.length < 2 || !open) return;
    goTo((index + 1) % names.length);
  };

  // dragging it by its top
  const onPointerDown = (e) => {
    const el = panel.current;
    if (!open || !el || e.button > 0) return;
    const r = el.getBoundingClientRect();
    if (e.clientY - r.top > 60 || e.target.closest?.('button, [role="button"], a, input, textarea, select')) return;
    const { H } = win();
    const c = sim.current;
    if (c.mode === null) run('drag', 0, Math.max(...tops(H)));
    else {
      cancelAnimationFrame(c.raf);
      c.mode = 'drag';
      c.base = Math.min(c.y, Math.max(...tops(H)));
    }
    const grabber = !!e.target.closest?.('[data-gp-grabber]');
    drag.current = { id: e.pointerId, y0: c.y, py: e.clientY, moved: false, grabber, samples: [[performance.now(), e.clientY]] };
    el.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dy = e.clientY - d.py;
    if (Math.abs(dy) > 4) d.moved = true;
    const { H } = win();
    const c = sim.current;
    const topMost = Math.min(...tops(H));
    let y = d.y0 + dy;
    if (y < topMost) y = topMost - (topMost - y) * 0.25; // rubber band past the top detent
    const now = performance.now();
    d.samples.push([now, e.clientY]);
    while (d.samples.length > 2 && now - d.samples[0][0] > 80) d.samples.shift();
    const last = c.last ?? now;
    advance(Math.max(0, (now - last) / 1000));
    c.last = now;
    c.y = y;
    paint();
    if (!c.raf) c.raf = requestAnimationFrame(function solidOnly(t) {
      // the solid keeps fading while the finger rests
      if (c.mode !== 'drag') return;
      advance(Math.min(0.05, (t - c.last) / 1000));
      c.last = t;
      paint();
      c.raf = requestAnimationFrame(solidOnly);
    });
  };
  const onPointerUp = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const c = sim.current;
    cancelAnimationFrame(c.raf);
    c.raf = 0;
    const [t0, y0] = d.samples[0];
    const [t1, y1] = d.samples[d.samples.length - 1];
    const v = t1 > t0 ? ((y1 - y0) / (t1 - t0)) * 1000 : 0; // px/s
    drag.current = null;
    const { H } = win();
    if (!d.moved) {
      // a tap, not a drag: back to where it rests (or, on the grabber, on
      // to the next detent)
      c.mode = 'settle';
      if (d.grabber && names.length > 1) step();
      else goTo(index);
      return;
    }
    const ts = tops(H);
    const lowest = Math.max(...ts);
    const ahead = c.y + v * 0.18; // where it would coast to
    if (ahead > lowest + (H - lowest) * 0.5) {
      // pulled (or flicked) down past its lowest detent: dismissed
      c.v = v;
      c.mode = 'dismiss';
      setOpen(false);
      return;
    }
    let best = 0;
    ts.forEach((t, i) => {
      if (Math.abs(t - ahead) < Math.abs(ts[best] - ahead)) best = i;
    });
    c.mode = 'settle';
    goTo(best, v);
  };

  // the detent the sheet LOOKS like now (for content laid out per detent):
  // mid-drag, 'large' once it has turned solid, the highest glass detent
  // once a large sheet has turned back to glass (Apple's list does the same)
  const glassNames = names.filter((n) => n !== 'large');
  const highestGlass = glassNames.includes('medium') ? 'medium' : glassNames[0] || 'medium';
  const look = !moving ? current : moving === 'solid' ? 'large' : current === 'large' ? highestGlass : current;
  if (!shown) return null;
  return (
    <Overlay>
      <div ref={dim}>
        <Backdrop colour={dimColour(dark)} onTap={() => open && setOpen(false)} />
      </div>
      <WindowBox>
        <div style={{ pointerEvents: open ? 'auto' : 'none' }}>
          <GlassSheetPanel
            ref={panel}
            presentationDetents={[current]}
            height={height}
            tune={tune}
            moving={moving || undefined}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            {typeof children === 'function' ? children(look) : children}
          </GlassSheetPanel>
        </div>
      </WindowBox>
    </Overlay>
  );
}

// --- GlassContextMenu ----------------------------------------------------------
// Measured on Apple's .contextMenu (iPhone 17 recordings,
// captures/menu-finegrid-light-{ctxopen,ctxclose}.mp4; the card's box from its
// blue, its see-through from the grid inside it, the menu's box, the dim):
//   press:  on touch-down the card grows towards 1.07 (omega 22, damping 1.5;
//           0.4 % rms) while the finger stays;
//   lift:   0.78 s after the touch it lifts to its full size (omega 17,
//           damping 0.7; 0.4 % rms) — and the menu grows out of the card's
//           centre, from 0.1 (omega 20.5, damping 0.85; 0.6 % rms), fading
//           in over 0.01 .. 0.16 s, drawn in front of it;
//   drop:   on dismiss the card springs back to 1 (omega 21.5, damping 0.75;
//           0.3 % rms), the menu shrinks back into it, towards 0.1 (omega 16,
//           damping 0.4), faded by 0.11 s; the dropping card is seen under
//           the dim (Apple's original view takes over from the lifted copy),
//           darkening with it as it clears (taking over 0.02 .. 0.08 s);
//   both ways the card turns see-through for a moment (Apple cross-fades it
//           with its lifted copy): down to ~0.7 opacity at ~0.07 s, whole
//           again by ~0.2 s; the dim follows omega 14, damping ~0.7.
const CTX_MOTION = {
  press: { to: 1.07, omega: 22, zeta: 1.5 },
  lift: { omega: 17, zeta: 0.7 },
  drop: { omega: 21.5, zeta: 0.75 },
  hold: 0.78,
  dip: { depth: 0.3, peak: 0.07 },
  dimIn: { omega: 14, zeta: 0.65 },
  dimOut: { omega: 14, zeta: 0.7 },
  menu: {
    open: { from: 0.1, omega: 20.5, zeta: 0.85, fade: [0.01, 0.16] },
    close: { to: 0.1, omega: 16, zeta: 0.4, fade: [0, 0.11], gone: 0.12 },
  },
};
/** The card's see-through dip, 0 → 1 → 0: peaks at `peak` s, ~gone by 3x. */
const ctxDip = (t, peak) => {
  const u = t / peak;
  return u <= 0 ? 0 : u * u * u * Math.exp(3 * (1 - u));
};
/**
 * SwiftUI .contextMenu { buttons }: a long press lifts the target (x1.127)
 * over the dimmed page and the context menu (the clearer long-press glass)
 * grows out of it; the press itself already swells it a little, as Apple's.
 * children = the target: ONE element that takes a ref and style (a DOM
 * element or a forwardRef component). menuItems = its rows (GlassButton /
 * GlassDivider / ...), or items. Props: onSelect, width (251), height, tune,
 * isPresented & co.
 */
export function GlassContextMenu({ children, menuItems, items, onSelect, width = 251, height, tune, isPresented, defaultPresented, onPresentedChange, onDismiss }) {
  const dark = useGlassDark();
  const [open, setOpen] = usePresented({ isPresented, defaultPresented, onPresentedChange, onDismiss });
  const [shown, closed] = useShown(open);
  const closedRef = useRef(closed);
  closedRef.current = closed;
  const target = useRef(null);
  const dim = useRef(null);
  const timer = useRef(0);
  const rows = items ? items.map((r) => (typeof r === 'object' ? { ...r, run: r.onSelect } : r)) : rowsFrom(menuItems);
  const LIFT = 1.127;
  const child = Children.only(children);
  const base = child.props.style?.transform ?? '';

  // --- the card's motion: one driver for its scale, its dip and the dim ---
  // m.s: the scale spring; m.d: the dim (0..1); m.t: time since the lift /
  // drop began (the dip); m.goal / m.sp, m.dimGoal / m.dimSp: where they go.
  const m = useRef(null);
  if (!m.current) m.current = { s: { x: 1, v: 0 }, d: { x: 0, v: 0 }, t: 9, goal: 1, sp: CTX_MOTION.drop, dimGoal: 0, dimSp: CTX_MOTION.dimOut, raf: 0, done: null };
  const paint = () => {
    const M = m.current;
    const el = target.current;
    if (el) {
      // at rest: no transform left behind (a scale(1) still re-rasterises it)
      const rest = Math.abs(M.s.x - 1) < 0.0005 && M.goal === 1;
      el.style.transform = rest ? base : `${base} scale(${M.s.x.toFixed(4)})`.trim();
      const a = 1 - CTX_MOTION.dip.depth * ctxDip(M.t, CTX_MOTION.dip.peak);
      el.style.opacity = a > 0.999 ? '' : a.toFixed(3);
      // dropping: under the dim (the dim's own black alpha times how much is left)
      // (the hand-over itself takes 0.02 .. 0.08 s: still bright at first)
      const b = M.dropping ? 1 - (dark ? 0.478 : 0.2) * clamp01(M.d.x) * smooth(0.02, 0.08, M.t) : 1;
      el.style.filter = b > 0.999 ? '' : `brightness(${b.toFixed(3)})`;
    }
    if (dim.current) dim.current.style.opacity = M.d.x >= 0.999 ? '' : clamp01(M.d.x).toFixed(3);
  };
  const advance = (dt) => {
    const M = m.current;
    for (let n = Math.max(1, Math.round(dt / STEP)), i = 0; i < n; i++) {
      springStep(M.s, M.goal, M.sp, dt / n);
      springStep(M.d, M.dimGoal, M.dimSp, dt / n);
      M.t += dt / n;
    }
  };
  const settled = () => {
    const M = m.current;
    return Math.abs(M.s.x - M.goal) < 0.0005 && Math.abs(M.s.v) < 0.005 && Math.abs(M.d.x - M.dimGoal) < 0.002 && Math.abs(M.d.v) < 0.01 && M.t > 0.4;
  };
  const stop = () => cancelAnimationFrame(m.current.raf);
  /** Springs towards (goal, dimGoal); dip: restart the see-through dip; done(): once settled. */
  const drive = (goal, sp, dimGoal, dimSp, dip, done) => {
    const M = m.current;
    Object.assign(M, { goal, sp, dimGoal, dimSp, done: done || null, dropping: !!done });
    if (dip) M.t = 0;
    stop();
    const at = frozenAt();
    if (at != null) {
      advance(at);
      paint();
      return;
    }
    let last = performance.now();
    const tick = (now) => {
      advance(Math.min(0.05, (now - last) / 1000));
      last = now;
      paint();
      if (settled()) {
        M.t = 9;
        M.s.x = M.goal;
        M.d.x = M.dimGoal;
        paint();
        const d = M.done;
        M.done = null;
        d?.();
        return;
      }
      M.raf = requestAnimationFrame(tick);
    };
    M.raf = requestAnimationFrame(tick);
  };
  useEffect(() => () => stop(), []); // eslint-disable-line react-hooks/exhaustive-deps

  // shown lifted from the start: no motion until it first closes (a flag,
  // not "first run": StrictMode runs the effect twice on mount)
  const still = useRef(open);
  useLayoutEffect(() => {
    const M = m.current;
    if (still.current) {
      if (open && frozenAt() == null) {
        Object.assign(M, { s: { x: LIFT, v: 0 }, d: { x: 1, v: 0 }, goal: LIFT, dimGoal: 1, t: 9 });
        paint();
        return;
      }
      still.current = false;
      if (open) M.s = { x: CTX_MOTION.press.to, v: 0 }; // (the lab: as after a long press)
    }
    if (open) {
      if (frozenAt() != null) Object.assign(M, { s: { x: CTX_MOTION.press.to, v: 0 }, d: { x: 0, v: 0 } });
      drive(LIFT, CTX_MOTION.lift, 1, CTX_MOTION.dimIn, true);
    } else if (shown) {
      if (frozenAt() != null) Object.assign(M, { s: { x: LIFT, v: 0 }, d: { x: 1, v: 0 } });
      drive(1, CTX_MOTION.drop, 0, CTX_MOTION.dimOut, true, () => closedRef.current());
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const lifted = cloneElement(child, {
    ref: (el) => {
      target.current = el;
      const r = child.ref;
      if (typeof r === 'function') r(el);
      else if (r) r.current = el;
    },
    onPointerDown: (e) => {
      child.props.onPointerDown?.(e);
      if (open) return;
      // the press swells it while the finger stays; held long enough, it lifts
      drive(CTX_MOTION.press.to, CTX_MOTION.press, 0, CTX_MOTION.dimOut, false);
      timer.current = setTimeout(() => setOpen(true), CTX_MOTION.hold * 1000);
    },
    onPointerUp: (e) => {
      child.props.onPointerUp?.(e);
      clearTimeout(timer.current);
      if (!open) drive(1, CTX_MOTION.drop, 0, CTX_MOTION.dimOut, false);
    },
    onPointerLeave: (e) => {
      child.props.onPointerLeave?.(e);
      clearTimeout(timer.current);
      if (!open) drive(1, CTX_MOTION.drop, 0, CTX_MOTION.dimOut, false);
    },
    onContextMenu: (e) => {
      e.preventDefault();
      setOpen(true);
    },
    style: {
      ...child.props.style,
      boxShadow: shown ? '0 8px 30px rgba(0,0,0,0.25)' : child.props.style?.boxShadow,
      zIndex: shown ? 1001 : child.props.style?.zIndex,
    },
  });
  /** The target's box once lifted (scaled about its centre): from its
   *  untransformed height and its on-screen centre, the same mid-motion. */
  const liftBox = () => {
    const el = target.current;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const half = ((el.offsetHeight || r.height) * LIFT) / 2;
    return { cx, top: cy - half, bottom: cy + half };
  };
  const place = (w, h) => {
    if (!target.current) return { left: EDGE, top: EDGE };
    const { cx, top, bottom } = liftBox();
    const above = top - 16.04 - h;
    return clampBox(cx - 0.17 - w / 2, above >= EDGE ? above : bottom + 16.04, w, h);
  };
  // the menu grows out of the card's centre (Apple's frames: its top and
  // bottom edges both point there), in the menu's own px
  const menuOrigin = (w, h) => {
    if (!target.current) return { x: w / 2, y: h };
    const { top, bottom } = liftBox();
    const half = (bottom - top) / 2;
    const above = top - 16.04 - h >= EDGE;
    return { x: w / 2 + 0.17, y: above ? h + 16.04 + half : -16.04 - half };
  };
  const menuBox = useRef(null);
  return (
    <>
      {lifted}
      {shown && (
        <Overlay>
          <Backdrop colour={dimColour(dark)} onTap={() => open && setOpen(false)} boxRef={dim} />
        </Overlay>
      )}
      {shown && (
        // over the lifted target (z 1001): Apple's menu grows out of it, in front
        <Overlay z={1002}>
          <Placed place={place}>
            <Scale
              open={open}
              onClosed={() => {}}
              onOpened={repicture}
              animateOnMount={!still.current}
              motion={CTX_MOTION.menu}
              origin={() => menuOrigin(menuBox.current?.offsetWidth ?? width, menuBox.current?.offsetHeight ?? 0)}
            >
              <div ref={menuBox}>
                <GlassMenuPanel
                  variant="context"
                  items={rows.map((r) => (r === 'separator' ? r : { ...r, onSelect: undefined }))}
                  width={width}
                  height={height}
                  tune={tune}
                  onSelect={(row, i) => {
                    rows[i].run?.();
                    onSelect?.(rows[i], i);
                    setOpen(false);
                  }}
                />
              </div>
            </Scale>
          </Placed>
        </Overlay>
      )}
    </>
  );
}
