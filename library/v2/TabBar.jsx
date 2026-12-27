/**
 * =============================================================================
 * v2/TabBar.jsx — GlassTabBar (Glassparency 2.0): Apple's iOS 27 tab bar
 * =============================================================================
 * Ported from the private lab (reference/web/parity.jsx LabTabBar, pushed with
 * its Apple scores) with no change to its look or motion: the code below is
 * the lab's, line for line, with the scheme from GlassProvider, the tabs from
 * props and the &lens= tuning as the `tune` prop. The lab renders THIS
 * component.
 *
 * Apple's tab bar, measured (iOS 27, iPhone 17; captures/phase2/apple-tabbar-*):
 *   bar        362 x 63 pt, left 20, bottom 21 (y 790–853), pill: a solid 3D
 *              capsule whose rim folds the page (Snell rim, GP2 bezel.snell)
 *   selection  a flat, frosted, darker pill (no rim, no shadow, no bend)
 *   lifted     pressed / dragged / flying to a tab, the selection turns into a
 *              clear lens a little bigger than the knob (x1.17 x 1.42 held)
 *              that shows the bar and its items bent and minified
 *   colour     items black / white; the accent sits exactly where the knob is
 * Motion: OUR 1.5.3 tab-bar lens (spring, lift, speed stretch, bar squish) —
 * unchanged constants (ours is better than Apple's and must not change).
 *
 * Props: tabs (array of { label, icon: image URL drawn as a mask, w, h: icon
 * ink pt, cx?: centre along the bar pt, badge? }), value, defaultValue,
 * onChange(index), accent (CSS colour, Apple's blue), fixed (position: fixed
 * instead of absolute; default place = Apple's, bottom centre of a 402 pt
 * screen — override with style), tune (advanced, the lab's &lens= JSON), ref,
 * any <div> attribute.
 * =============================================================================
 */
import { forwardRef, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { spring } from '../widgets';
import { createSquish, stretchFor } from '../squish';
import { resolveGlass } from '../config';
import { useGlassDark, useGlassSettings } from './GlassProvider';
import { useGlassHost, mergeLens } from './useGlassHost';
// (only when an override is given: mergeLens always adds a bezel object)
const withOver = (base, over) => (over ? mergeLens(base, over) : base);
import { useGlassText } from './useGlassText';
import { GRADES } from './materials';
import { savedLens } from './saved'; // the user's tuner defaults (Save as defaults)

/** Apple's 4-tab layout (pt from the bar's left; icon ink sizes of the SF Symbols used). */
export const TAB_BAR_LAYOUT = [
  { cx: 52.3, w: 27, h: 24 }, // house.fill
  { cx: 138, w: 23, h: 21 }, // calendar
  { cx: 223.3, w: 26.3, h: 26.3 }, // wrench.and.screwdriver.fill
  { cx: 309.2, w: 22, h: 22.3 }, // magnifyingglass
];

export function barLens(dark) { // (exported for the glass tuner)
  return {
    tint: 0, // clear glass: the colour comes from the grade
    grade: dark ? GRADES.barDark : GRADES.barLight,
    // Apple's bar is a SOLID 3D CAPSULE (user, 2026-12-11). Measured with
    // single-line probes (tools/line-probe.*): past ~10 pt in from the rim the
    // page shows where it is; inside that band the rim MIRRORS it — a point t pt
    // in shows what lies (20 − t) pt in (top edge: a line 14 pt in also shows
    // 5.7 pt in; 16 -> 4; the end caps the same, radially, ~10.5). The page's
    // outer 10 pt under the glass never shows. That fold is the round, "minified"
    // look of the ends. (engine2/engine.ts GP2 change: bezel.fold.)
    blur: 0,
    // snell: light traced through a squircle rim (Snell's law), fitted to Apple's
    // line probes (0.5 pt rms): it folds the page ~9.5 pt in, round and oval,
    // as Apple's ends do. detail: fine lines faint over a soft copy.
    bezel: { depth: 31.5, bend: 0, snell: { width: 20.5, height: 31.5, ior: 1.8, power: 4 }, detail: [0.4, 4, 1], split: 0, shine: 0.5 },
    saturation: 1,
    shadow: 0.01,
    outline: { color: '#000', alpha: dark ? 0.0 : 0.16, width: 1 },
    // Their gloss turned down: Apple shows a thin rim and little else.
    rim: 0.6,
    fresnel: 0.3,
    inner: 0,
    reflection: 0,
    caustic: 0,
    // No light under a held finger: Apple's bar doesn't light up when pressed
    // (ours turned grey while dragging, 2026-12-11). Only matters while pressed.
    pointerLight: false,
  };
}
// Apple's selection knob is NOT a lens: a flat, frosted, darker pill — over a
// 4 pt checker it shows almost no pattern and no bend, no rim, no colour
// fringes (user, 2026-12-11: ours was "too glassy"). So: no refraction, no
// dispersion, no edge blur, and a frost.
export function selectionLens(dark) { // (exported for the glass tuner)
  return {
    tint: 0,
    grade: dark ? GRADES.selDark : GRADES.selLight,
    refract: 0,
    magnify: 0,
    dispersion: 0,
    blurCenter: 0,
    blurEdge: 0,
    blur: 4,
    saturation: 1,
    shadow: 0,
    rim: 0,
    fresnel: 0,
    inner: 0,
    reflection: 0,
    caustic: 0,
    pointerLight: false, // (as the bar: no press light)
  };
}

// The knob LIFTED (pressed / dragged / flying to a tab): Apple turns it into
// clear glass, taller than the bar, that bends what is under it. The bar's
// material (grade, gloss) without its dark outline — but NOT its rim: the
// user (2026-12-11) — Apple's lens does the OPPOSITE of the bar at its sides:
// it EXPANDS (magnifies outward) where the bar's Snell rim pinches/folds. So
// a Glisse bezel with a POSITIVE bend: a point near the rim shows what lies
// further in, stretching the picture out towards the edge. split = a little
// colour fringe along the bend (Apple's lens edges show a rainbow).
// First values, to tune against Apple. Cross-faded in by our lift (0 = the
// frosted knob above, 1 = this), so the knob at rest is the approved one.
// Tuning loop (tools/chrome-check.sh + pixel-compare.py): &lens={json}
// overrides the held lens's options for one page load, bezel merged key by
// key, e.g. &lens={"bezel":{"zoom":1.1}} — so values can be swept without
// editing this file. Not used by anything else.
// Items inside the lifted lens, x their size (see paintBar). Tuned with
// pixel-compare on Apple's held frame; &lens={"itemZoom":n} overrides.
// Auto-tuned 2026-12-12 on Apple's held frame: items x1.2, pulled 20% of
// the way toward the lens centre, the badge at x0.8 of its rest size.
const TAB_PITCH = 85; // bar px between neighbouring tab centres (about): the lens's item fade
const TAB_SPACING = 85.63; // default tab centre spacing (Apple's 4 tabs: 52.3 / 138 / 223.3 / 309.2)
// HELD BAR: Apple's bar gets LIGHTER while the knob is lifted (Schedule, which
// no lens covers: +7.8/255 held vs rest; ours went 3.2 darker). A white layer
// over the bar's glass, under the items, faded in by the lift. Tuned with
// &lens={"barWhite":n}. (User + pixel-compare, 2026-12-12.)
export function heldLens(dark) { // (exported for the glass tuner)
  return {
    ...barLens(dark),
    // zoom < 1 = minified: Apple's lens shows the bar a little SMALLER inside
    // it (user, 2026-12-11), with the sides still expanding outward (bend).
    // 0.85 shrank the icons too much (Apple's icon size stays about the same): 0.95.
    // 2026-12-12 auto-tuned (tools/autotune.py vs Apple's held frame 122;
    // lens-area mean difference 27.1 -> 21.7): depth 20 -> 12, bend 14 -> 22.
    // minify: the Switch knob's 1.5.3 minify (engine GP2 #6) — the user
    // (2026-12-12): Apple's tab lens minifies the same way as the switch knob.
    // pixel-compare on Apple's held frame 122: 0.25 scored worse every way
    // (plain 21.5 vs 15.9 % fail; edges 22.7 vs 19.6); 0.12 ~ 0 on edges
    // (18.9 vs 19.6), worse plain. The user picked 0.12 by eye against Apple,
    // then: a bit more minify (0.18) and more fringing on the top / bottom edges
    // (split 0.06 -> 0.15; the split follows the bend, which is strongest along
    // the long top and bottom rims). User's call, 2026-12-12.
    // Then (user): a little less minify so the icon sizes match -> 0.10, which
    // autotune also scored best of 0.10-0.18 (lens fail 19.1 -> 17.4 %).
    bezel: { depth: 12, bend: 22, zoom: 0.95, split: 0.15, shine: 0.5, minify: 0.1 },
    // (user) the refraction looked washed out. Measured with pixel-compare: the
    // icon was frosted white (63,174,255 vs Apple's 0,131,250) — fixed by the
    // frost under the items (paintBar); saturation then scores best at 1.
    saturation: 1,
    // NO grade: the lens used to inherit the bar's (black -> 150), which washed
    // the PAGE inside the lens white; Apple's lens shows the page clear and the
    // bar (its glass is drawn in by paintBar, already graded). User, 2026-12-12.
    grade: null,
    // Apple's lifted lens has a soft DARK band just inside its rim (user,
    // 2026-12-11): it reads as a drop of water sitting on the bar. The engine's
    // inner shading (a band inside the rim + a deeper ring), × their default.
    // 3 was too dark; the user: more transparent -> 1.5; less again -> 0.8.
    // Then (user): Apple's shade sits on the TOP half and leaves the centre
    // completely clear. innerDeep 0 (engine GP2) drops the shading's deep band
    // and ring, leaving only the thin band at the rim, weighted to the top
    // (top 1, left 0.6, right 0.3, bottom 0.15); that band alone is lighter, so
    // inner goes back up a little.
    inner: 1, // auto-tuned 2026-12-12 (was 1.2, then 0.6; 1 once the page shows clear)
    innerDeep: 0,
    // a light white frost: Apple's lens reads lighter than the bar picture
    // through it (auto-tuned 2026-12-12)
    // 0: the frost is painted in paintBar (frostUnder), under the items, so the
    // items keep Apple's exact colour (was tint 0.25 here, which washed them).
    tint: 0,
    // (user) Apple's lens has a faint thin black outline (autotune: 0.12 / 1 px
    // neutral, heavier worse). The top inner shadow is "inner" above.
    outline: { color: '#000', alpha: 0.12, width: 1 },
    shadow: 0.04,
    opacity: 0, // hidden until the knob lifts
  };
}

// The frosted knob's shape: Apple's .glass button shape (Button.jsx: the engine's squircle
// corner of power 2.34 reaching 1.28 x the end radius along the side), not a plain capsule
// (user 2026-12-24: "a continuous radius, like buttons").
const KNOB_SHAPE = { corners: 'squircle', cornerN: 2.34, cornerExtent: 1.28 };

/**
 * SVG path of that shape (for CSS clip-path: path()): the engine's glassSdSquircle outline,
 * each corner the superellipse |u|^n + |v|^n = 1 over R = min(r x ext, half side) per axis.
 */
function squircleRectPath(x, y, w, h, r, n = KNOB_SHAPE.cornerN, ext = KNOB_SHAPE.cornerExtent) {
  const rx = Math.max(0, Math.min(r * ext, w / 2));
  const ry = Math.max(0, Math.min(r * ext, h / 2));
  const f = (v) => v.toFixed(2);
  const STEPS = 10;
  const pts = [];
  // corner centres, clockwise from top-right, each with the angle its quarter starts at
  const corners = [[x + w - rx, y + ry, -Math.PI / 2], [x + w - rx, y + h - ry, 0], [x + rx, y + h - ry, Math.PI / 2], [x + rx, y + ry, Math.PI]];
  for (const [cx, cy, a0] of corners) {
    for (let k = 0; k <= STEPS; k++) {
      const a = a0 + (k / STEPS) * (Math.PI / 2);
      const c = Math.cos(a);
      const s = Math.sin(a);
      pts.push([cx + rx * Math.sign(c) * Math.abs(c) ** (2 / n), cy + ry * Math.sign(s) * Math.abs(s) ** (2 / n)]);
    }
  }
  return `M${pts.map(([px, py]) => `${f(px)} ${f(py)}`).join('L')}Z`;
}

/**
 * The knob's material made see-through by `t` (0–1) WITHOUT touching its blur (user 2026-12-24:
 * the blur vanished with transparency on, because transparency was the canvas's CSS opacity,
 * which cross-faded the blurred glass with the sharp page behind it). Instead its colour fades:
 * the tint mix x (1 - t), and its brightness curve (grade) bent towards no change, each point's
 * output towards its input, its chroma towards 1 and its ceiling towards 255. At t = 1 the knob
 * is its blur alone. (Grades are cached by name, so the faded curve gets its own.)
 */
function seeThrough(lens, t) {
  if (!(t > 0)) return lens;
  const k = 1 - t;
  const g = lens.grade;
  const grade = g?.points && {
    ...g,
    name: `${g.name ?? JSON.stringify(g.points)}~${k.toFixed(3)}`,
    points: g.points.map(([i, o]) => [i, i + (o - i) * k]),
    chroma: 1 + ((g.chroma ?? 1) - 1) * k,
    max: 255 + ((g.max ?? 255) - 255) * k,
  };
  return { ...lens, tint: (lens.tint ?? 0) * k, grade: grade || g };
}

/** CSS mask: opaque down to the middle, then fading to 1 - fade at the bottom edge. */
function fadeMask(fade) {
  const m = `linear-gradient(to bottom, #000 0%, #000 50%, rgba(0,0,0,${(1 - fade).toFixed(3)}) 100%)`;
  return { WebkitMaskImage: m, maskImage: m };
}

/** Apple's tab bar geometry (above), drawn by the new engine. */
export const GlassTabBar = forwardRef(function GlassTabBar(
  { tabs: tabsProp = [], value, defaultValue = 0, onChange, tint, accent, fixed = false, tune = {}, style, ...rest },
  ref
) {
  const dark = useGlassDark();
  // Tuning overrides (the lab's &lens= JSON): held-lens options and bezel,
  // plus itemZoom, itemPull, badgeZoom, barWhite, frostUnder, noBar.
  const LENS_TUNE = tune;
  const ITEM_ZOOM = LENS_TUNE.itemZoom ?? 1.2;
  const ITEM_PULL = LENS_TUNE.itemPull ?? 0.8; // see paintBar
  const BADGE_ZOOM = LENS_TUNE.badgeZoom ?? 0.8;
  // Controlled (value) or uncontrolled (defaultValue).
  const [own, setOwn] = useState(defaultValue);
  const tab = value ?? own;
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const setTab = (i) => {
    if (value === undefined) setOwn(i);
    if (i !== tabRef.current) onChange?.(i);
  };
  const bar = useRef(null);
  const sel = useRef(null);
  // Each glass of the bar has its OWN overrides (2026-12-23, the glass tuner;
  // the user: never combine their settings): tune.bar, tune.selection,
  // tune.held (the lifted lens; its older top-level keys still work too).
  // The bar is the same continuous-corner shape as buttons and the knob (user 2026-12-24):
  // corner power / reach are glass options (KNOB_SHAPE unless set), look.radius = its corner
  // radius in px (unset = half its height). The tuner's Bar "Bar shape" group.
  const { look: barLook = {}, ...barSaved } = withOver(savedLens('tabbar', 'bar', dark, barLens(dark)), tune.bar);
  const barNow = { ...KNOB_SHAPE, ...barSaved, corners: 'squircle' };
  const BAR_RADIUS = barLook.radius > 0 ? barLook.radius : null;
  // The bar WHILE THE KNOB IS LIFTED (the tuner's "Bar when lifted" group, user 2026-12-24: to
  // tune it against Apple's held frame), all eased in by the lift:
  //   heldOverlay / heldOverlayColor  a flat layer over the bar's glass, under the items (was a
  //                                   fixed white at 0.3, autotuned on light; &lens={"barWhite":n} still wins)
  //   heldBrightness / heldSaturation / heldContrast  x on the bar's glass (CSS filter on its
  //                                   canvas; 1 = unchanged). The lens draws the bar through the same filter.
  const BAR_HELD_WHITE = LENS_TUNE.barWhite ?? barLook.heldOverlay ?? 0.3;
  const BAR_HELD_COLOR = barLook.heldOverlayColor || '#fff';
  const BAR_HELD_FX = [barLook.heldBrightness ?? 1, barLook.heldSaturation ?? 1, barLook.heldContrast ?? 1];
  /** The bar glass's filter at this lift ('' when unchanged). */
  const barHeldFilter = (lift) => {
    const [b, s, c] = BAR_HELD_FX.map((v) => 1 + (v - 1) * lift);
    return b === 1 && s === 1 && c === 1 ? '' : `brightness(${b.toFixed(3)}) saturate(${s.toFixed(3)}) contrast(${c.toFixed(3)})`;
  };
  const barGlass = useGlassHost(bar, barNow, [dark]);
  // 1.5.3's textColor "auto" (useGlassText.js): the items outside the knob
  // light or dark by what is behind the bar, its frost mixed in (the accent
  // inside the knob stays the accent)
  useGlassText(bar, { light: '#fff', dark: '#000', tint: barNow.tintColor ?? (dark ? '#000' : '#fff'), tintOpacity: barNow.tint ?? 0 }, [dark]);
  // The frosted knob: its glass, plus its look (not glass; tune.selection.look, the tuner's
  // "Selection look" group, user 2026-12-24):
  //   fade          0–1: how far the knob's LOWER half fades away (0 = none, 1 = gone at the bottom)
  //   transparency  0–1: the knob's colour (tint + curve) see-through, its blur kept (0 = as drawn, 1 = blur only)
  //   iconColor     the items' colour inside the knob (unset = the accent, `tint`)
  const selSaved = withOver(savedLens('tabbar', 'selection', dark, selectionLens(dark)), tune.selection);
  const { look: _savedLook, ...selLens } = selSaved;
  const selLook = { ...savedLens('tabbar', 'selection', dark, {})?.look, ...tune.selection?.look };
  const SEL_FADE = Math.max(0, Math.min(1, selLook.fade ?? 0));
  const SEL_SEE = Math.max(0, Math.min(1, selLook.transparency ?? 0)); // (seeThrough: fades its colour, keeps its blur)
  // Its shape (the tuner's "Selection shape" group): corner power (cornerN) and reach
  // (cornerExtent) are glass options, KNOB_SHAPE unless set; look.radius = the corner radius in
  // px (unset = half the knob's height, the button shape). The colour wipe's clip follows it.
  const selShape = { ...KNOB_SHAPE, ...selLens, corners: 'squircle' };
  const SEL_RADIUS = selLook.radius > 0 ? selLook.radius : null;
  const knobOutline = (x, y, w, h) => squircleRectPath(x, y, w, h, Math.min(SEL_RADIUS ?? Infinity, w / 2, h / 2), selShape.cornerN, selShape.cornerExtent);
  // Bar strength (Selection look, look.barStrength 0–1, default 1): how much of the bar's glass
  // the knob shows under its frost (drawBarGlass; 0 = the page only, as before 2026-12-25).
  const SEL_BAR = Math.max(0, Math.min(1, selLook.barStrength ?? 1));
  const selUnder = (ctx, box) => drawBarGlass(ctx, box, SEL_BAR);
  // What it draws (engine GP2 change 18, a sliding backdrop): the bar's glass as last drawn, where it is against the pill.
  selUnder.key = () => barGlassKey(sel.current, SEL_BAR);
  const selGlass = useGlassHost(sel, { ...seeThrough(selShape, SEL_SEE), under: selUnder }, [dark]);
  // A second glass on the same knob: the clear lens, shown while lifted. It
  // refracts the BAR (its drawn glass, icons and labels — paintBar below),
  // not only the page: the page picture leaves glass out (user, 2026-12-11:
  // "it only refracts the background itself, no edge distortion").
  // Its own element, ABOVE the items (the frosted knob stays under them): the
  // items are then seen only through the lens, bent (it draws them itself).
  const lensEl = useRef(null);
  const insideEl = useRef(null); // the items' copy inside the lens (cross-fade)
  const barWhiteEl = useRef(null); // the held bar's white lift (BAR_HELD_WHITE)
  // Its shape is the knob's continuous corners too (user 2026-12-24; the tuner's "Lifted lens
  // shape" group): cornerN / cornerExtent glass options (KNOB_SHAPE unless set), look.radius =
  // its corner radius in px (unset = half its height), look.height = its HELD height in px
  // (unset = HELD_SY x the knob's height, Apple's measured ~77 px).
  const { look: _heldSavedLook, ...held } = withOver(savedLens('tabbar', 'held', dark, heldLens(dark)), tune.held);
  const heldLook = { ...savedLens('tabbar', 'held', dark, {})?.look, ...tune.held?.look };
  const { bar: _bar, selection: _sel, held: _held, ...heldTop } = LENS_TUNE; // (the other glasses' keys are not the lens's)
  const lensShape = { ...KNOB_SHAPE, ...held, ...heldTop, corners: 'squircle' };
  const LENS_RADIUS = heldLook.radius > 0 ? heldLook.radius : null;
  const lensOutline = (x, y, w, h) => squircleRectPath(x, y, w, h, Math.min(LENS_RADIUS ?? Infinity, w / 2, h / 2), lensShape.cornerN, lensShape.cornerExtent);
  const lensGlass = useGlassHost(lensEl, { ...lensShape, bezel: { ...held.bezel, ...heldTop.bezel }, under: (ctx, box) => paintBar(ctx, box) }, [dark]);
  // Apple's own items (Screens.swift TabBarScreen), placed where Apple draws
  // them (measured on captures/lab/apple/tabbar-white-light.png, pt from the
  // bar's top-left): icon centre x / box size; all icons centred 25 pt down,
  // labels 10 pt with their cap top 42.5 pt down. The icons are SF Symbols
  // rendered on the lab's Mac; in the library they come from `tabs`.
  // Tabs: { label, icon (image URL, drawn as a mask), w, h (icon ink, pt),
  // cx (centre along the bar, pt; default evenly spaced at Apple's pitch),
  // badge }. Apple's 4-tab layout is TAB_BAR_LAYOUT.
  const tabs = tabsProp.map((t, i) => ({ ...t, cx: t.cx ?? 181 + (i - (tabsProp.length - 1) / 2) * TAB_SPACING }));
  // The knob: 95.5 × 54 pt, centred on its tab's items (measured: Apple's
  // knob runs x 24.5–120 at the middle row, items centred at 72.3).
  const KNOB_W = 95.5;
  const knobLeft = (i) => tabs[i].cx - KNOB_W / 2;
  // Item inks: the normal one (outside the knob) and the accent (inside it;
  // see COLOUR WIPE in placeKnob).
  const BASE_INK = `var(--glass-text, ${dark ? '#fff' : '#000'})`; // (DOM only: the lens's canvas draws the accent)
  // .tint (1.5's name: accent): this prop, else the config (controls.tabView.tint,
  // then the app's tint), else Apple's measured blue
  const TINT = useGlassSettings('tabView', { tint: tint ?? accent }).tint ?? 'rgb(0,130,248)';
  // the knob's own icon colour (Selection look) wins over the accent
  const ACCENT = selLook.iconColor || TINT;
  const ink = () => BASE_INK;
  const KNOB_H = 54;
  const KNOB_TOP = 4.5;

  // --- Motion (OUR 1.5.3 tab-bar lens, widgets.js createLensBar) ------------
  // Ported line for line from 1.5.3 — the numbers are ours, NOT tuned to
  // Apple (the user: ours is better and must not be changed):
  //   p / v      the knob's centre along the bar (px) and its speed (px/s).
  //              Held: spring(…, 900, 0.9) after the finger; let go:
  //              spring(…, 260, 0.62) to the picked tab — a soft landing
  //              with a small wobble.
  //   lift 0…1   pressed = 1. Rises with a 0.05 s time constant, falls with
  //              0.09 s. Lifted, the knob grows × LENS_SCALE (1.3, 1.5.3's
  //              tab bar default) and stretches more with its speed.
  //   stretch    OUR stretchFor along the motion, amount
  //              |v| × 0.0009 × (0.4 + 0.6 × lift); thinner across it so the
  //              area stays about the same.
  // A tap is a press + release: the knob lifts where it is, then flies to
  // the tapped tab, landing and settling back down (as 1.5.3 does).
  // This step changes the knob's SIZE only; its look stays the flat frosted
  // knob (the clear lens while lifted is the next step).
  // The box is written to the DOM inside the engine's `drive`, so the glass
  // is drawn where the box is on that same frame.
  // Lifted size. 1.5.3's tab bar lens grows × 1.3; LAB KNOB ONLY (user,
  // 2026-12-11): Apple's lifted lens is only a little bigger than the knob
  // (measured ~1.1×, still about the bar's height), ours was taller than the bar.
  const LENS_SCALE = 1.1;
  // LAB KNOB ONLY (user's go-ahead, 2026-12-11; the library's stretch is
  // untouched): × our speed-stretch amount. At 1 (ours) a tap stretched the
  // knob to ~160–180 pt in flight; Apple's stays ~105–125 pt, its width
  // barely changing with speed. 0.1 was picked by simulating this exact loop
  // against Apple's measured widths (frames 2–4: ~103 / 113 / 120 pt).
  const SPEED_STRETCH_SCALE = 0.1;
  // HELD size, LAB KNOB ONLY (2026-12-12, measured on Apple's drag recording,
  // frame 122, lens resting under the finger on Jobs): while the finger stays
  // down Apple's lens grows past the tap size to ~112 x 77 pt = x1.17 wide,
  // x1.42 tall — taller than the bar, centred on it. On a quick tap the
  // finger is up before it gets there, so a tap stays ~LENS_SCALE. `hold`
  // (0..1) eases toward 1 while pressed (HOLD_RISE s) and back on release
  // (our lift fall, 0.09 s); the knob size blends LENS_SCALE -> HELD_* by it.
  const HELD_SX = 1.17;
  const HELD_SY = heldLook.height > 0 ? heldLook.height / KNOB_H : 1.42; // (Lifted lens shape: Held height px)
  const HOLD_RISE = 0.12;
  const DRAG_THRESHOLD = 3; // px before a press counts as a drag (1.5.3)
  const LAND_PX = 4; // the lens stays lifted until the knob is this close to its tab (lab)
  const motion = useRef({ p: null, v: 0, lift: 0, hold: 0, goal: null, press: null, stop: null });
  const placeKnob = (m) => {
    const el = sel.current;
    const le = lensEl.current;
    const host = bar.current;
    if (!el || !le || !host) return;
    const s = 1 + (LENS_SCALE - 1) * m.lift;
    const st = stretchFor(m.v, 0, Math.abs(m.v) * 0.0009 * (0.4 + 0.6 * m.lift) * SPEED_STRETCH_SCALE);
    // held growth on top of the lifted size (see HELD_SX / HELD_SY)
    const hx = 1 + (HELD_SX / LENS_SCALE - 1) * m.hold;
    const hy = 1 + (HELD_SY / LENS_SCALE - 1) * m.hold;
    const w = KNOB_W * s * hx * st.sx;
    const h = KNOB_H * s * hy * st.sy;
    const p0 = m.p - w / 2; // knob box left / top in bar px
    const t0 = KNOB_TOP + (KNOB_H - h) / 2;
    el.style.left = `${p0.toFixed(2)}px`;
    el.style.top = `${t0.toFixed(2)}px`;
    el.style.width = `${w.toFixed(2)}px`;
    el.style.height = `${h.toFixed(2)}px`;
    // The lens element: the same box.
    le.style.left = el.style.left;
    le.style.top = el.style.top;
    le.style.width = el.style.width;
    le.style.height = el.style.height;
    // COLOUR WIPE (1.5.3's accent wipe, user's go-ahead to continue,
    // 2026-12-11): the accent colour sits exactly where the knob / lens is,
    // never on "the selected tab" as such — Apple turns whatever the lens is
    // over blue while dragging, and the tab it left black. Each item's own
    // HTML is drawn in the normal ink and clipped to OUTSIDE the knob; an
    // accent-coloured copy of all items (insideEl) is clipped to INSIDE it.
    // At rest the knob sits on the selected tab, so that tab is blue.
    // While the lens shows (lift), the lens draws the items itself (bent,
    // accent) and the copy fades out under it (1 - lift): a cross-fade, so
    // each icon shows once and never vanishes.
    const lift = m.lift;
    // (the knob's own shape, or the lifted lens's once it is mostly shown)
    const outline = lift > 0.5 ? lensOutline : knobOutline;
    const knobPath = outline(p0, t0, w, h);
    host.querySelectorAll(':scope > [role="tab"]').forEach((b, i) => {
      const L = p0 - knobLeft(i); // the knob in the item's own px
      b.style.clipPath = `path(evenodd, 'M-400 -400H800V800H-400Z${outline(L, t0, w, h)}')`;
    });
    const ins = insideEl.current;
    if (ins) {
      ins.style.opacity = lift > 0.001 ? (1 - lift).toFixed(3) : '';
      ins.style.clipPath = `path('${knobPath}')`;
    }
    if (barWhiteEl.current) barWhiteEl.current.style.opacity = (BAR_HELD_WHITE * m.lift).toFixed(3);
    const barCanvas = host.querySelector(':scope > canvas');
    if (barCanvas) barCanvas.style.filter = barHeldFilter(m.lift);
    // Frosted knob <-> clear lens, by our lift.
    selGlass.current?.opacity(1 - m.lift); // (its transparency is in its material: seeThrough)
    lensGlass.current?.opacity(m.lift);
  };
  /** One frame of 1.5.3's lens loop; true while anything still moves. */
  const step = (dt) => {
    const m = motion.current;
    const target = m.press ? m.press.target : m.goal;
    // LAB KNOB ONLY (user, 2026-12-11): Apple's lens stays lifted (clear) the
    // whole way to the tab and only settles back into the frosted knob as it
    // lands. 1.5.3 dropped the lift on release (0.09 s), so on a tap the clear
    // lens showed for about one frame. Now it stays up until the knob is
    // within LAND_PX of its tab; the rise / fall time constants are ours.
    const flying = !m.press && Math.abs(m.p - target) > LAND_PX;
    const liftGoal = m.press || flying ? 1 : 0;
    [m.p, m.v] = spring(m.p, m.v, target, m.press ? 900 : 260, m.press ? 0.9 : 0.62, dt);
    m.lift += (liftGoal - m.lift) * (1 - Math.exp(-dt / (liftGoal ? 0.05 : 0.09)));
    const holdGoal = m.press ? 1 : 0;
    m.hold += (holdGoal - m.hold) * (1 - Math.exp(-dt / (holdGoal ? HOLD_RISE : 0.09)));
    const settled = !m.press && Math.abs(m.p - target) < 0.1 && Math.abs(m.v) < 3 && m.lift < 0.003 && m.hold < 0.003;
    if (settled) {
      m.p = target;
      m.v = 0;
      m.lift = 0;
      m.hold = 0;
    }
    placeKnob(m);
    selGlass.current?.touch();
    lensGlass.current?.touch();
    if (settled) m.stop = null;
    return !settled;
  };
  /** Start the loop on the engine's frames (if it isn't running). */
  const kick = () => {
    const m = motion.current;
    const h = selGlass.current;
    if (!h) {
      // (Engine not loaded yet: just jump there.)
      m.p = m.goal;
      m.lift = 0;
      m.hold = 0;
      m.v = 0;
      placeKnob(m);
      return;
    }
    if (!m.stop) m.stop = h.drive(step);
  };
  // First paint: at the selected tab, no motion.
  useLayoutEffect(() => {
    const m = motion.current;
    m.p = m.goal = tabs[tab].cx;
    placeKnob(m);
    return () => m.stop?.();
  }, []);
  useEffect(() => {
    motion.current.goal = tabs[tab].cx;
    kick();
  }, [tab]);

  // --- What the lifted lens sees: the bar as it is drawn --------------------
  // 1. the bar's own glass canvas (labGlass puts it first in the bar host),
  //    as the engine drew it this frame (the bar is drawn before the knob);
  // 2. the items, drawn the way the DOM draws them (same places, colours,
  //    font): SF Symbol masks tinted with the item's ink, labels, the badge.
  // `box` = the lens canvas's top-left in viewport px; ctx 1 unit = 1 CSS px.
  const iconCache = useRef(new Map()); // `${icon}|${colour}` -> tinted canvas (or 'loading')
  const tintedIcon = (icon, colour, w, h) => {
    const key = `${icon}|${colour}`;
    const hit = iconCache.current.get(key);
    if (hit && hit !== 'loading') return hit;
    if (hit) return null;
    iconCache.current.set(key, 'loading');
    const img = new Image();
    img.src = icon;
    img.decode().then(() => {
      const c = document.createElement('canvas');
      const k = 3; // drawn at 3x: sharp when the lens magnifies it
      c.width = Math.round(w * k);
      c.height = Math.round(h * k);
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0, c.width, c.height); // the mask (100% 100%, as the CSS mask)
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = colour;
      g.fillRect(0, 0, c.width, c.height);
      iconCache.current.set(key, c);
    }).catch(() => iconCache.current.delete(key));
    return null;
  };
  /**
   * The bar's glass (as it looks now: its Bar when lifted filter and overlay) drawn into a
   * glass's picture over the page, at `strength` (0–1). The page picture leaves glass out, so a
   * glass that should show the bar through it draws it in here: the lifted lens (paintBar) and
   * the frosted knob (user 2026-12-25: it showed only the page).
   */
  /** drawBarGlass's key for glass `over` (see selUnder.key): changes when the bar's glass is drawn again, moves against it or is lifted. */
  const barGlassKey = (over, strength) => {
    const host = bar.current;
    const glass = host?.querySelector(':scope > canvas');
    if (!glass || !over) return 'none';
    const gr = glass.getBoundingClientRect();
    const or = over.getBoundingClientRect();
    return `${glass.glassFrames ?? -1}:${Math.round((gr.left - or.left) * 4)},${Math.round((gr.top - or.top) * 4)},${glass.width},${glass.height}:${glass.style.filter}:${strength}:${motion.current.lift.toFixed(3)}:${LENS_TUNE.noBar ? 1 : 0}`;
  };
  const drawBarGlass = (ctx, box, strength) => {
    const host = bar.current;
    const glass = host?.querySelector(':scope > canvas');
    if (!glass || LENS_TUNE.noBar || !(strength > 0)) return; // (&lens={"noBar":true}: leave the bar's glass out, tuning)
    const br = host.getBoundingClientRect();
    const gr = glass.getBoundingClientRect();
    ctx.save();
    ctx.globalAlpha = strength;
    ctx.filter = glass.style.filter || 'none'; // (the bar as it looks lifted: Bar when lifted)
    ctx.drawImage(glass, gr.left - box.left, gr.top - box.top, gr.width, gr.height);
    ctx.restore();
    // ...and the bar's lifted OVERLAY over it (Bar when lifted: amount x lift, its colour, in
    // the bar's shape), as the bar outside shows it: the overlay is its own element (barWhiteEl),
    // not in the glass's canvas, so a copy of the bar would leave it out (user 2026-12-24).
    const ov = BAR_HELD_WHITE * motion.current.lift * strength;
    if (ov > 0.001) {
      const lw = host.offsetWidth || br.width;
      const lh = host.offsetHeight || br.height;
      ctx.save();
      ctx.translate(br.left - box.left, br.top - box.top);
      ctx.scale(br.width / lw, br.height / lh);
      ctx.globalAlpha = Math.min(1, ov);
      ctx.fillStyle = BAR_HELD_COLOR;
      ctx.fill(new Path2D(squircleRectPath(0, 0, lw, lh, Math.min(BAR_RADIUS ?? Infinity, lw / 2, lh / 2), barNow.cornerN, barNow.cornerExtent)));
      ctx.restore();
    }
  };
  const paintBar = (ctx, box) => {
    const host = bar.current;
    if (!host) return;
    const br = host.getBoundingClientRect();
    // Bar strength (the tuner's Lifted lens "Bar strength", look.barStrength, 0–1, default 1):
    // how much of the bar's glass the lens draws in over the page picture. 0 = the page clear,
    // as Apple's dark held lens shows it (user 2026-12-24, brightnesscheck on Apple's frame: its
    // lens is the page, a little brighter; ours carried the dark bar's tint, 8.6 L* darker).
    drawBarGlass(ctx, box, Math.max(0, Math.min(1, heldLook.barStrength ?? 1)));
    // The lens's FROST, done here instead of by the engine (tint 0 there), so
    // it lands on the page + the bar's glass but NOT on the items: pixel-compare
    // (2026-12-12) found Apple's icon inside the lens is exactly our accent,
    // (0,131,250), while the engine's 0.25 white frost made ours (63,174,255).
    // Its strength is the tuner's Lifted lens "White frost" (look.frost; &lens={"frostUnder":n}
    // still wins). It was a fixed 0.4 (autotuned), a white veil on the lens at all times: the
    // user (2026-12-24) asked for it gone and tunable, so it is 0 unless set.
    // (box carries only left / top: fill the whole canvas, whatever its transform)
    const frost = Math.max(0, Math.min(1, LENS_TUNE.frostUnder ?? heldLook.frost ?? 0));
    if (frost > 0) {
      ctx.fillStyle = `rgba(255,255,255,${frost})`;
      ctx.fillRect(-1e4, -1e4, 2e4, 2e4);
    }
    const ox = br.left - box.left;
    const oy = br.top - box.top;
    // The items below are laid out in the bar's OWN px, but while our squish
    // swells the bar (CSS scale) they sit further out on screen: draw them
    // through the same scale (bar's on-screen size / its layout size).
    // Without it Jobs was drawn ~8 px left of where it really is (2026-12-12,
    // found by pixel-compare: ink centroid 707 vs 727 device px).
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(br.width / (host.offsetWidth || br.width), br.height / (host.offsetHeight || br.height));
    tabs.forEach((t, i) => {
      const colour = ACCENT; // (inside the lens every item is in the accent: COLOUR WIPE)
      const icon = tintedIcon(t.icon, colour, t.w, t.h);
      // Apple's lens shows the ITEMS bigger but not the page behind them
      // (its grid keeps the same spacing): each item is drawn scaled about
      // its own centre by ITEM_ZOOM, measured on Apple's held frame.
      // ...and each item is PULLED toward the lens's centre (Apple: the item
      // under the finger sits nearer the lens middle than its tab does):
      // its centre moves to lens + (item - lens) x ITEM_PULL (1 = not at all).
      // Only the item UNDER the lens: the pull and zoom fade out over one
      // tab's width (else the next tab was dragged into the lens's rim and
      // showed there as a blue smear).
      const lensX = motion.current.p ?? t.cx;
      const near = Math.max(0, 1 - Math.abs(t.cx - lensX) / TAB_PITCH);
      const pull = 1 + (ITEM_PULL - 1) * near;
      const zoom = 1 + (ITEM_ZOOM - 1) * near;
      const at = lensX + (t.cx - lensX) * pull;
      ctx.save();
      ctx.translate(at, 27); // (27 = the items' ink centre in bar px, measured)
      ctx.scale(zoom, zoom);
      ctx.translate(-t.cx, -27);
      if (icon) ctx.drawImage(icon, t.cx - t.w / 2, 25 - t.h / 2, t.w, t.h);
      ctx.fillStyle = colour;
      ctx.font = '500 10px -apple-system, system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t.label, t.cx, 46); // (DOM: top 40, line-height 12)
      if (t.badge) {
        // The badge keeps about its own size (BADGE_ZOOM, absolute): undo the
        // item zoom about the badge's centre.
        ctx.save();
        ctx.translate((t.cx + 21), 16);
        const bz = (1 + (BADGE_ZOOM - 1) * near) / zoom;
        ctx.scale(bz, bz);
        ctx.translate(-(t.cx + 21), -16);
        ctx.fillStyle = 'rgb(255,56,60)';
        ctx.beginPath();
        ctx.arc((t.cx + 21), 16, 9.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = '400 13px -apple-system, system-ui';
        ctx.fillText(String(t.badge), (t.cx + 21), 16.5);
        ctx.restore();
      }
      ctx.restore();
    });
    ctx.restore();
  };

  // Tint the icons up front (both inks), so the first lift already has them.
  useEffect(() => {
    for (const t of tabs) tintedIcon(t.icon, ACCENT, t.w, t.h);
  }, []);

  // --- OUR bar squish (1.5.3 createLensBar, unchanged) ----------------------
  // A press swells the whole bar a little (squishGrow) and the release springs
  // it back with a wobble — createSquish from the library, with the "tabBar"
  // group's tuning and no pull (squishPull 0), exactly as 1.5.3's tab bar.
  // It scales the bar element with CSS; the bar's glass canvas lives inside
  // it, so the glass scales along (and the lens reads that canvas as drawn).
  const barSquish = useRef(null);
  useEffect(() => {
    const sq = createSquish(bar.current, () => {
      const c = resolveGlass('tabBar', {});
      return { squish: c.squish, squishGrow: c.squishGrow, squishPull: 0, squishBounce: c.squishBounce };
    });
    barSquish.current = sq;
    return () => sq.destroy();
  }, []);
  // While the squish moves, the bar's glass is drawn again every engine
  // frame (the squish runs on frames of its own, which the engine can't see).
  const squishDriver = useRef(null);
  const followSquish = () => {
    const h = barGlass.current;
    if (!h || squishDriver.current) return;
    squishDriver.current = h.drive(() => {
      h.repaint();
      selGlass.current?.repaint();
      const on = !!barSquish.current?.active;
      if (!on) squishDriver.current = null;
      return on;
    });
  };

  // --- Pointer (1.5.3: press lifts, move follows, release picks nearest) ---
  // In the bar's own px: a bar shrunk by a CSS scale on an ancestor (fitted
  // into a narrow phone column) has its tabs closer together on screen. The
  // scale is read from the bar's root (our squish scales the bar alone, and
  // the drag is tuned with the squish in screen px, so that stays as it was).
  const along = (e) => {
    const root = bar.current.parentElement;
    const k = root && root.offsetWidth ? root.getBoundingClientRect().width / root.offsetWidth : 1;
    return (e.clientX - bar.current.getBoundingClientRect().left) / (k > 0 ? k : 1);
  };
  /** Finger -> knob target, rubber-banded past the first / last tab (1.5.3). */
  const followTarget = (pos) => {
    const lo = tabs[0].cx;
    const hi = tabs[tabs.length - 1].cx;
    const band = (over) => 18 * Math.tanh(over / 40);
    if (pos < lo) return lo - band(lo - pos);
    if (pos > hi) return hi + band(pos - hi);
    return pos;
  };
  const nearest = (p) => {
    let best = 0;
    for (let i = 1; i < tabs.length; i++) if (Math.abs(tabs[i].cx - p) < Math.abs(tabs[best].cx - p)) best = i;
    return best;
  };
  const onDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    bar.current.setPointerCapture?.(e.pointerId);
    const pos = along(e);
    motion.current.press = { id: e.pointerId, start: pos, moved: false, target: followTarget(pos) };
    barSquish.current?.press(e.clientX, e.clientY);
    followSquish();
    kick();
  };
  const onMove = (e) => {
    const pr = motion.current.press;
    if (!pr || e.pointerId !== pr.id) return;
    const pos = along(e);
    if (!pr.moved && Math.abs(pos - pr.start) > DRAG_THRESHOLD) pr.moved = true;
    pr.target = followTarget(pos);
    kick();
  };
  const onUp = (e) => {
    const m = motion.current;
    if (!m.press || e.pointerId !== m.press.id) return;
    const pick = nearest(m.press.target);
    m.press = null;
    barSquish.current?.release();
    followSquish();
    m.goal = tabs[pick].cx;
    setTab(pick);
    kick();
  };
  const onCancel = (e) => {
    const m = motion.current;
    if (!m.press || e.pointerId !== m.press.id) return;
    m.press = null;
    barSquish.current?.release();
    followSquish();
    kick();
  };
  return (
    <div data-glass-control="" {...rest} ref={ref} style={{ position: fixed ? 'fixed' : 'absolute', left: 20, bottom: 21, width: 362, height: 63, ...style }}>
      {/* data-glass-host in the markup (labGlass.js also sets it, but only once
          its module has loaded): the shared page picture leaves glass hosts out,
          and a picture taken before that photographed the bar's own icons, which
          the rim then folded into streaks (seen 2026-12-11). */}
      <div ref={bar} data-glass-host="" role="tablist" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel} onLostPointerCapture={onCancel}
        style={{ position: 'relative', width: 362, height: 63, borderRadius: BAR_RADIUS ?? 999, touchAction: 'none' }}>
        {/* The selection: its own glass. Its box (left / top / width / height) is
            written by the motion above, never by React, so a re-render can't snap it. */}
        <span ref={barWhiteEl} style={{ position: 'absolute', inset: 0, background: BAR_HELD_COLOR, opacity: 0, pointerEvents: 'none',
          clipPath: `path('${squircleRectPath(0, 0, 362, 63, Math.min(BAR_RADIUS ?? Infinity, 31.5), barNow.cornerN, barNow.cornerExtent)}')` }} />
        {/* (Selection look fade: the knob's lower half fades to 1 - fade at its bottom edge,
            a mask on its host, so its glass canvas fades with it) */}
        <div ref={sel} data-glass-host="" style={{ position: 'absolute', borderRadius: SEL_RADIUS ?? 999, ...(SEL_FADE > 0 ? fadeMask(SEL_FADE) : {}) }} />
        {tabs.map((t, i) => (
          <button key={t.label} type="button" role="tab" aria-selected={tab === i} onClick={(e) => e.detail === 0 && setTab(i)}
            style={{ position: 'absolute', left: knobLeft(i), top: 0, width: KNOB_W, height: 63, border: 0, padding: 0, background: 'transparent', WebkitTapHighlightColor: 'transparent', outline: 'none' }}>
            <span style={{ position: 'absolute', left: t.cx - t.w / 2 - knobLeft(i), top: 25 - t.h / 2, width: t.w, height: t.h, background: ink(i),
              WebkitMask: `url(${t.icon}) center / 100% 100% no-repeat`, mask: `url(${t.icon}) center / 100% 100% no-repeat` }} />
            <span style={{ position: 'absolute', left: t.cx - 40 - knobLeft(i), width: 80, top: 40, textAlign: 'center', font: '500 10px/12px -apple-system, system-ui', color: ink(i), whiteSpace: 'nowrap' }}>{t.label}</span>
            {t.badge && (
              <span style={{ position: 'absolute', left: (t.cx + 21) - 9.15 - knobLeft(i), top: 16 - 9.15, width: 18.3, height: 18.3, borderRadius: 999, background: 'rgb(255,56,60)', color: '#fff', font: '400 13px/18.3px -apple-system, system-ui', textAlign: 'center' }}>{t.badge}</span>
            )}
          </button>
        ))}
        {/* The items once more, in bar px, clipped to INSIDE the lens and faded
            out as the lens fades in (opacity 1 - lift): a true cross-fade
            between the items and the lens's own bent copy of them. (Clipping
            the items out alone made them vanish while the lens was still
            mostly see-through.) Decoration only: hidden from assistive tech. */}
        <div ref={insideEl} aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, width: 362, height: 63, pointerEvents: 'none' }}>
          {tabs.map((t, i) => (
            <span key={t.label}>
              <span style={{ position: 'absolute', left: t.cx - t.w / 2, top: 25 - t.h / 2, width: t.w, height: t.h, background: ACCENT,
                WebkitMask: `url(${t.icon}) center / 100% 100% no-repeat`, mask: `url(${t.icon}) center / 100% 100% no-repeat` }} />
              <span style={{ position: 'absolute', left: t.cx - 40, width: 80, top: 40, textAlign: 'center', font: '500 10px/12px -apple-system, system-ui', color: ACCENT, whiteSpace: 'nowrap' }}>{t.label}</span>
              {t.badge && (
                <span style={{ position: 'absolute', left: (t.cx + 21) - 9.15, top: 16 - 9.15, width: 18.3, height: 18.3, borderRadius: 999, background: 'rgb(255,56,60)', color: '#fff', font: '400 13px/18.3px -apple-system, system-ui', textAlign: 'center' }}>{t.badge}</span>
              )}
            </span>
          ))}
        </div>
        {/* The clear lens (shown while lifted), above the items. No pointer
            events: presses go to the bar. */}
        <div ref={lensEl} data-glass-host="" style={{ position: 'absolute', borderRadius: LENS_RADIUS ?? 999, pointerEvents: 'none' }} />
      </div>
    </div>
  );
});
