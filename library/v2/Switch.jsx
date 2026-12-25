/**
 * =============================================================================
 * v2/Switch.jsx — GlassSwitch (Glassparency 2.0): Apple's iOS 27 switch
 * =============================================================================
 * Ported from the private lab (reference/web/parity.jsx LabSwitch, pushed with
 * its Apple scores) with no change to its look or motion: the numbers below
 * are the lab's measured / autotuned ones. The lab now renders THIS component.
 *
 * Measured 2026-12-12 from captures/lab/apple/toggle-finegrid-{light,dark}.png:
 *   track 62.8 x 28 pt, fully round; knob 36.5 x 24 pt white capsule, inset
 *   2.15 pt, no shadow at rest. At rest it is flat colour, no glass.
 *   Track colours (alpha exact, from pixels over white AND over black lines):
 *     light  off rgba(60,60,67,0.30)   on rgb(52,199,89)  blue rgb(0,136,255)
 *     dark   off rgba(235,235,245,0.30) on rgb(48,209,88) blue rgb(0,145,255)
 *   disabled: the whole switch at 50 %.
 * PRESSED (Apple's recording toggle-press.mp4): the knob turns into a clear
 * glass lens x1.6 its size that follows the finger; on release it shrinks back
 * and the track takes its new colour. The motion is OUR 1.5.3 lens spring +
 * lift time constants (unchanged); sizes / optics are Apple's (autotuned).
 *
 * Props (1.5.3 names kept): checked, defaultChecked, onChange(checked),
 * disabled, ref, and any <button> attribute (aria-label …). New in 2.0:
 *   tint   'green' (default) | 'blue' | any CSS colour — the "on" colour
 *   tune   advanced overrides of the pressed lens (the lab's &sw= JSON:
 *          lift, liftY, dx, dy, radius and any lens option / bezel / snell)
 * =============================================================================
 */
import { forwardRef, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { spring } from '../widgets';
import { useGlassDark, useGlassSettings } from './GlassProvider';
import { useGlassHost, mergeLens } from './useGlassHost';
import { useGlassSquish, squishOf } from './useGlassSquish';
import { savedLens } from './saved'; // the user's tuner defaults (Save as defaults)


/** Measured geometry, pt (dx: Apple draws it 1.1 pt right of the frame centre). */
export const SWITCH_METRICS = { w: 62.8, h: 28, knobW: 36.5, knobH: 24, inset: 2.15, dx: 1.1 };

const COLOURS = {
  light: { off: 'rgba(60,60,67,0.30)', green: 'rgb(52,199,89)', blue: 'rgb(0,136,255)' },
  dark: { off: 'rgba(235,235,245,0.30)', green: 'rgb(48,209,88)', blue: 'rgb(0,145,255)' },
};

/**
 * The pressed knob's lens (autotuned against Apple's held frame toggle-press
 * 0079): sharp picture, no engine blur, a Snell rim sized for this small lens,
 * the 1.5.3 knob minify (GP2 #6), faint inner shading from the top right.
 */
export function switchLens(dark) { // (exported for the glass tuner)
  return {
    tint: 0,
    grade: null,
    blur: 0,
    blurCenter: 0,
    blurEdge: 0,
    bezel: { depth: 19, bend: 0, minify: 0.25, snell: { width: 12, height: 10, ior: 1.8, power: 4 }, detail: [1, 0, 0], split: 0.02, shine: 0.5 },
    saturation: 1,
    shadow: 0.15,
    outline: { color: '#000', alpha: dark ? 0 : 0.12, width: 1 },
    rim: 0.95,
    fresnel: 0.3,
    inner: 0.5,
    reflection: 0,
    caustic: 0,
    pointerLight: false,
  };
}

/** A CSS colour as [r, g, b, a] (read back through a 2D canvas, which parses any CSS colour). */
let colourCtx = null;
const colourCache = new Map();
function rgbaOf(css) {
  if (colourCache.has(css)) return colourCache.get(css);
  let out = [0, 0, 0, 1];
  if (typeof document !== 'undefined') {
    colourCtx ||= document.createElement('canvas').getContext('2d');
    colourCtx.fillStyle = '#000';
    colourCtx.fillStyle = css;
    const v = colourCtx.fillStyle; // '#rrggbb' or 'rgba(r, g, b, a)'
    if (v[0] === '#') out = [parseInt(v.slice(1, 3), 16), parseInt(v.slice(3, 5), 16), parseInt(v.slice(5, 7), 16), 1];
    else {
      const n = v.match(/[\d.]+/g)?.map(Number) || [];
      out = [n[0] ?? 0, n[1] ?? 0, n[2] ?? 0, n[3] ?? 1];
    }
  }
  colourCache.set(css, out);
  return out;
}
/** from -> to at f (0–1), as an rgba() string. */
function mixColour(from, to, f) {
  if (f <= 0) return from;
  if (f >= 1) return to;
  const a = rgbaOf(from);
  const b = rgbaOf(to);
  const c = a.map((x, i) => x + (b[i] - x) * f);
  return `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${c[3].toFixed(3)})`;
}

export const GlassSwitch = forwardRef(function GlassSwitch(
  { checked: checkedProp, defaultChecked = false, onChange, disabled = false, tint: tintProp, tune = {}, squish = false, style, ...rest },
  forwarded
) {
  const dark = useGlassDark();
  const palette = COLOURS[dark ? 'dark' : 'light'];
  // .tint: this prop, else the config (controls.toggle.tint, then the app's tint), else Apple's green
  const tint = useGlassSettings('toggle', { tint: tintProp }).tint ?? 'green';
  // Controlled (checked) or uncontrolled (defaultChecked), as 1.5.3.
  const [own, setOwn] = useState(defaultChecked);
  const checked = checkedProp ?? own;
  const change = (next) => {
    if (checkedProp === undefined) setOwn(next);
    onChange?.(next);
  };

  const { w, h, knobW, knobH, inset } = SWITCH_METRICS;
  const lift = tune.lift ?? 1.6; // lens size / knob size while pressed
  const liftY = tune.liftY ?? lift; // lens HEIGHT / knob height while pressed
  const lensDx = tune.dx ?? 0; // lens centre offset from the knob's, pt
  const lensDy = tune.dy ?? 0;
  const radius = tune.radius ?? 0.5; // lens corner radius / lens height
  const btn = useRef(null);
  const knob = useRef(null);
  const lens = useRef(null);
  const checkedRef = useRef(checked);
  checkedRef.current = checked;
  const colourRef = useRef(null);
  const trackColour = (on) => (on ? palette[tint] || tint : palette.off);
  colourRef.current = trackColour;
  // The track's colour follows the KNOB (user 2026-12-25: dragging it on, the accent must fade
  // in as it slides, not snap at the end): off colour -> on colour by how far along the track
  // the knob is, every frame (place) — also while it springs home after a release or a tap.
  const mixRef = useRef(null);
  mixRef.current = (f) => mixColour(trackColour(false), trackColour(true), f);

  // The lens's backdrop: the page (which leaves this switch out: the button
  // is a glass host) plus the track drawn live in its current colour.
  const paintTrack = (ctx, box) => {
    const el = btn.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    ctx.save();
    ctx.globalAlpha = disabled ? 0.5 : 1;
    ctx.fillStyle = mixRef.current(fracRef.current(m.current.x));
    ctx.beginPath();
    ctx.roundRect(r.left - box.left, r.top - box.top, r.width, r.height, r.height / 2);
    ctx.fill();
    ctx.restore();
  };
  const lensGlass = useGlassHost(lens, { ...mergeLens(savedLens('switch', 'knob', dark, switchLens(dark)), tune), opacity: 0, under: paintTrack }, [dark]);
  // OUR squish & stretch: off by default (1.5's group had none); the squish
  // prop turns it on (true = 1.5's button tuning, or { squish, squishGrow, … }).
  useGlassSquish(btn, disabled ? false : squishOf(squish === true ? 'button' : squish, false), () => [lensGlass.current]);

  // Knob centre range along the track (button px).
  const LEFT = inset + knobW / 2;
  const RIGHT = w - inset - knobW / 2;
  const m = useRef({ x: checked ? RIGHT : LEFT, v: 0, lift: 0, press: null, running: false });
  // 0 = knob at the off end, 1 = at the on end
  const fracRef = useRef(null);
  fracRef.current = (x) => Math.min(1, Math.max(0, (x - LEFT) / (RIGHT - LEFT || 1)));
  const place = () => {
    const s = m.current;
    const k = knob.current;
    const l = lens.current;
    if (!k || !l) return;
    if (btn.current) btn.current.style.background = mixRef.current(fracRef.current(s.x));
    k.style.left = `${(s.x - knobW / 2).toFixed(2)}px`;
    k.style.opacity = (1 - s.lift).toFixed(3);
    // The lens minifies (bezel.minify): its height and place are set apart
    // from the knob's plain growth so the shrunk track's edges stay clear of
    // the rim. liftY = height growth, dx / dy = centre offset, faded in by lift.
    const z = 1 + (lift - 1) * s.lift;
    const zy = 1 + (liftY - 1) * s.lift;
    const lw = knobW * z;
    const lh = knobH * zy;
    l.style.left = `${(s.x + lensDx * s.lift - lw / 2).toFixed(2)}px`;
    l.style.top = `${(h / 2 + lensDy * s.lift - lh / 2).toFixed(2)}px`;
    l.style.width = `${lw.toFixed(2)}px`;
    l.style.height = `${lh.toFixed(2)}px`;
    l.style.borderRadius = `${(lh * radius).toFixed(2)}px`;
    lensGlass.current?.opacity(s.lift);
    lensGlass.current?.touch();
  };
  /** One frame: our 1.5.3 lens-bar spring + lift (unchanged constants). */
  const step = (dt) => {
    const s = m.current;
    const target = s.press ? s.press.x : checkedRef.current ? RIGHT : LEFT;
    [s.x, s.v] = spring(s.x, s.v, target, s.press ? 900 : 260, s.press ? 0.9 : 0.62, dt);
    const liftGoal = s.press ? 1 : 0;
    s.lift += (liftGoal - s.lift) * (1 - Math.exp(-dt / (liftGoal ? 0.05 : 0.09)));
    const done = !s.press && Math.abs(s.x - target) < 0.05 && Math.abs(s.v) < 2 && s.lift < 0.003;
    if (done) {
      s.x = target;
      s.v = 0;
      s.lift = 0;
    }
    place();
    if (done) s.running = false;
    return !done;
  };
  const kick = () => {
    const s = m.current;
    const hd = lensGlass.current;
    if (!hd) {
      // Engine not loaded yet (or no WebGL2): jump straight to the end.
      s.x = checkedRef.current ? RIGHT : LEFT;
      place();
      return;
    }
    if (!s.running) {
      s.running = true;
      hd.drive(step);
    }
  };
  useLayoutEffect(place, []);
  useEffect(kick, [checked]);
  const onDown = (e) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const s = m.current;
    s.press = { id: e.pointerId, start: e.clientX, from: s.x, x: s.x, moved: false };
    kick();
  };
  const onMove = (e) => {
    const p = m.current.press;
    if (!p || p.id !== e.pointerId) return;
    const dx = e.clientX - p.start;
    if (Math.abs(dx) > 3) p.moved = true; // DRAG_THRESHOLD, 1.5.3
    p.x = Math.min(RIGHT, Math.max(LEFT, p.from + dx));
  };
  const onUp = (e) => {
    const s = m.current;
    const p = s.press;
    if (!p || p.id !== e.pointerId) return;
    s.press = null;
    const next = p.moved ? p.x > (LEFT + RIGHT) / 2 : !checkedRef.current;
    if (next !== checkedRef.current) change(next);
    kick();
  };
  const onCancel = () => {
    m.current.press = null;
    kick();
  };
  const setRefs = (el) => {
    btn.current = el;
    if (typeof forwarded === 'function') forwarded(el);
    else if (forwarded) forwarded.current = el;
  };
  return (
    <button
      data-glass-control="" {...rest}
      ref={setRefs}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      data-glass-host=""
      // Keyboard (Space / Enter) clicks have detail 0; pointer clicks are
      // handled by onUp so a drag isn't also counted as a click.
      onClick={(e) => e.detail === 0 && change(!checked)}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onCancel}
      onLostPointerCapture={onCancel}
      style={{
        position: 'relative',
        width: w,
        height: h,
        padding: 0,
        border: 0,
        borderRadius: h / 2,
        // (the colour at the knob's current place, so a re-render never snaps it: see place)
        background: mixRef.current(fracRef.current(m.current.x)),
        opacity: disabled ? 0.5 : 1,
        outline: 'none', // no focus rings on glass controls
        WebkitTapHighlightColor: 'transparent',
        touchAction: 'none',
        cursor: disabled ? 'default' : 'pointer',
        ...style,
      }}
    >
      <span
        ref={knob}
        style={{ position: 'absolute', top: inset, left: (checked ? RIGHT : LEFT) - knobW / 2, width: knobW, height: knobH, borderRadius: knobH / 2, background: '#fff' }}
      />
      <span ref={lens} data-glass-host="" style={{ position: 'absolute', borderRadius: 999, pointerEvents: 'none' }} />
    </button>
  );
});
