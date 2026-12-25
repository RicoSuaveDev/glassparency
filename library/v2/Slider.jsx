/**
 * =============================================================================
 * v2/Slider.jsx — GlassSlider (Glassparency 2.0): Apple's iOS 27 slider
 * =============================================================================
 * Ported from the private lab (reference/web/parity.jsx LabSlider, pushed with
 * its Apple scores) with no change to its look or motion. The lab now renders
 * THIS component.
 *
 * Measured 2026-12-12 from captures/lab/apple/slider-finegrid-{light,dark}.png:
 *   track 298.67 x 6 pt, fully round; thumb 36.67 x 24 pt white capsule,
 *   centre = left + 18.33 + v x (track - thumb); the fill runs from the track
 *   start to the thumb (under it). No-thumb style: the fill is v x the track.
 *   Fill: blue (0,136,255) / (0,145,255), orange (255,141,40) / (255,146,48)
 *   (light / dark). The unfilled track is a 9.8 % black layer (light: Apple
 *   multiplies by #e6e6e6) or a 9.8 % white one (dark: screens rgb(25,25,25)).
 *   Disabled: 50 %.
 * PRESSED (slider-press.mp4): the thumb turns into a clear glass lens x1.5
 * that follows the finger and shows the fill through it. Its OWN lens (not the
 * switch's: as 1.5.3, where sliderKnobActive and switchKnobActive are separate
 * groups), autotuned against Apple's pressed frame. Motion: our 1.5.3 spring +
 * lift (unchanged constants).
 *
 * Props (1.5.3 names kept): value, defaultValue, min (0), max (1), step,
 * onChange(value), onChangeEnd(value), disabled, ref, any <div> attribute.
 * New in 2.0:
 *   tint   'blue' (default) | 'orange' | any CSS colour — the fill
 *   thumb  false = Apple's thumbless style (the fill is the value)
 *   width  track width, pt (default Apple's 298.67)
 *   tune   advanced overrides (the lab's &sl= JSON: shadow, lift, lens {...})
 * =============================================================================
 */
import { forwardRef, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { spring } from '../widgets';
import { useGlassDark, useGlassSettings } from './GlassProvider';
import { useGlassHost, mergeLens } from './useGlassHost';
import { useGlassSquish, squishOf } from './useGlassSquish';
import { savedLens } from './saved'; // the user's tuner defaults (Save as defaults)


/** Measured geometry, pt. */
export const SLIDER_METRICS = { trackW: 298.67, trackH: 6, thumbW: 36.67, thumbH: 24 };

const COLOURS = {
  light: { blue: 'rgb(0,136,255)', orange: 'rgb(255,141,40)', rest: 'rgba(0,0,0,0.098)' },
  dark: { blue: 'rgb(0,145,255)', orange: 'rgb(255,146,48)', rest: 'rgba(255,255,255,0.098)' },
};

/**
 * The pressed thumb's lens. Autotuned (edge score vs Apple's pressed frame
 * 0079): snell 7 / 9 / 2.0, rim 0.3, inner 0.3, no minify (every minify
 * scored worse), lift 1.5.
 * Retuned 2026-12-23 (autotune, edges, same frame): lift 1.58 (Apple's held
 * thumb measures ~58 x 37 pt, ours was 55 x 36), a wider, harder-bending
 * rim (snell width 7 -> 15, ior 2.0 -> 3.0: autotune's best, nothing past it
 * scored better), no light rim (0.3 -> 0), outline 1 -> 1.5 px.
 * Outline alpha 0.12 -> 0.2: the user's call ("a little darker"); autotune
 * itself scored 0.12 best.
 */
export function sliderLens(dark) { // (exported for the glass tuner)
  return {
    tint: 0,
    grade: null,
    blur: 0,
    blurCenter: 0,
    blurEdge: 0,
    bezel: { depth: 19, bend: 0, snell: { width: 15, height: 9, ior: 3.0, power: 4 }, detail: [1, 0, 0], split: 0.02, shine: 0.5 },
    saturation: 1,
    shadow: 0.15,
    outline: { color: '#000', alpha: dark ? 0 : 0.2, width: 1.5 },
    rim: 0,
    fresnel: 0.3,
    inner: 0.3,
    reflection: 0,
    caustic: 0,
    pointerLight: false,
  };
}

export const GlassSlider = forwardRef(function GlassSlider(
  {
    value: valueProp,
    defaultValue,
    min = 0,
    max = 1,
    step: stepSize,
    onChange,
    onChangeEnd,
    disabled = false,
    tint: tintProp,
    thumb = true,
    width,
    tune = {},
    squish = false,
    style,
    ...rest
  },
  forwarded
) {
  const dark = useGlassDark();
  const palette = COLOURS[dark ? 'dark' : 'light'];
  // .tint: this prop, else the config (controls.slider.tint, then the app's tint), else Apple's blue
  const tint = useGlassSettings('slider', { tint: tintProp }).tint ?? 'blue';
  // Controlled (value) or uncontrolled (defaultValue), as 1.5.3.
  const [own, setOwn] = useState(defaultValue ?? min);
  const raw = valueProp ?? own;
  const span = max - min || 1;
  const v = Math.min(1, Math.max(0, (raw - min) / span)); // 0..1 along the track
  /** 0..1 -> the value the caller sees (min / max / step applied). */
  const toUser = (t) => {
    let out = min + t * span;
    if (stepSize) out = Math.round((out - min) / stepSize) * stepSize + min;
    return Math.min(max, Math.max(min, out));
  };
  const emit = (t) => {
    const out = toUser(t);
    if (valueProp === undefined) setOwn(out);
    onChange?.(out);
    return out;
  };

  const { trackH, thumbW, thumbH } = SLIDER_METRICS;
  const trackW = width ?? SLIDER_METRICS.trackW;
  const h = thumbH; // the control is as tall as the thumb
  const thumbShadow = tune.shadow ?? '0 1px 4px rgba(0,0,0,0.12)'; // tuned at rest
  const lift = tune.lift ?? 1.58; // pressed lens size / thumb size (Apple ~58 x 37 held)
  const centreOf = (val) => thumbW / 2 + val * (trackW - thumbW); // thumb centre, control px
  const ref = useRef(null);
  const knob = useRef(null);
  const fill = useRef(null);
  const lens = useRef(null);
  const valueRef = useRef(v);
  valueRef.current = v;
  const fillColour = palette[tint] || tint;
  const paintRef = useRef(null);
  paintRef.current = { rest: palette.rest, fill: fillColour };
  const lastEmitted = useRef(raw);

  // The lens's backdrop: the page (the slider is a glass host, left out of
  // the picture) plus the track and fill drawn live where they are now.
  const paintTrack = (ctx, box) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x0 = r.left - box.left;
    const y0 = r.top - box.top + (h - trackH) / 2;
    ctx.save();
    ctx.globalAlpha = disabled ? 0.5 : 1;
    ctx.fillStyle = paintRef.current.rest;
    ctx.beginPath();
    ctx.roundRect(x0, y0, trackW, trackH, trackH / 2);
    ctx.fill();
    ctx.fillStyle = paintRef.current.fill;
    ctx.beginPath();
    ctx.roundRect(x0, y0, Math.max(trackH, m.current.x), trackH, trackH / 2);
    ctx.fill();
    ctx.restore();
  };
  const lensGlass = useGlassHost(lens, { ...mergeLens(savedLens('slider', 'thumb', dark, sliderLens(dark)), tune.lens), opacity: 0, under: paintTrack }, [dark]);
  // OUR squish & stretch: off by default (1.5's group had none); the squish
  // prop turns it on (true = 1.5's button tuning, or { squish, squishGrow, … }).
  useGlassSquish(ref, disabled ? false : squishOf(squish === true ? 'button' : squish, false), () => [lensGlass.current]);
  const m = useRef({ x: centreOf(v), v: 0, lift: 0, press: null, running: false });
  const place = () => {
    const s = m.current;
    const k = knob.current;
    const l = lens.current;
    const f = fill.current;
    if (f) f.style.width = `${(thumb ? s.x : valueRef.current * trackW).toFixed(2)}px`;
    if (!k || !l) return;
    k.style.left = `${(s.x - thumbW / 2).toFixed(2)}px`;
    k.style.opacity = (1 - s.lift).toFixed(3);
    const z = 1 + (lift - 1) * s.lift;
    const lw = thumbW * z;
    const lh = thumbH * z;
    l.style.left = `${(s.x - lw / 2).toFixed(2)}px`;
    l.style.top = `${(h / 2 - lh / 2).toFixed(2)}px`;
    l.style.width = `${lw.toFixed(2)}px`;
    l.style.height = `${lh.toFixed(2)}px`;
    lensGlass.current?.opacity(s.lift);
    lensGlass.current?.touch();
  };
  const step = (dt) => {
    const s = m.current;
    const target = s.press ? s.press.x : centreOf(valueRef.current);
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
    if (!hd || !thumb) {
      s.x = centreOf(valueRef.current);
      place();
      return;
    }
    if (!s.running) {
      s.running = true;
      hd.drive(step);
    }
  };
  useLayoutEffect(place, []);
  useEffect(kick, [v]);
  const toT = (x) => Math.min(1, Math.max(0, thumb ? (x - thumbW / 2) / (trackW - thumbW) : x / trackW));
  const onDown = (e) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const r = ref.current.getBoundingClientRect();
    const s = m.current;
    // Grab the thumb where it is (a press on it doesn't jump); off the thumb,
    // the thumb comes to the finger (as Apple).
    const x = e.clientX - r.left;
    const onThumb = thumb && Math.abs(x - s.x) <= thumbW / 2;
    s.press = { id: e.pointerId, start: e.clientX, from: onThumb ? s.x : x, x: onThumb ? s.x : x };
    if (!thumb) lastEmitted.current = emit(toT(x));
    kick();
  };
  const onMove = (e) => {
    const p = m.current.press;
    if (!p || p.id !== e.pointerId) return;
    const lo = thumb ? thumbW / 2 : 0;
    const hi = thumb ? trackW - thumbW / 2 : trackW;
    p.x = Math.min(hi, Math.max(lo, p.from + e.clientX - p.start));
    lastEmitted.current = emit(toT(p.x));
  };
  const onUp = (e) => {
    const p = m.current.press;
    if (!p || p.id !== e.pointerId) return;
    m.current.press = null;
    onChangeEnd?.(lastEmitted.current);
    kick();
  };
  // Keyboard, as 1.5.3: arrows step (or 1 %), Home / End jump to the ends.
  const onKeyDown = (e) => {
    if (disabled) return;
    const by = stepSize ? stepSize / span : 0.01;
    const t = { ArrowRight: v + by, ArrowUp: v + by, ArrowLeft: v - by, ArrowDown: v - by, Home: 0, End: 1 }[e.key];
    if (t === undefined) return;
    e.preventDefault();
    onChangeEnd?.(emit(Math.min(1, Math.max(0, t))));
  };
  const setRefs = (el) => {
    ref.current = el;
    if (typeof forwarded === 'function') forwarded(el);
    else if (forwarded) forwarded.current = el;
  };
  return (
    <div
      tabIndex={disabled ? -1 : 0}
      data-glass-control="" {...rest}
      ref={setRefs}
      role="slider"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={raw}
      aria-disabled={disabled || undefined}
      data-glass-host=""
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onKeyDown={onKeyDown}
      style={{ position: 'relative', width: trackW, height: h, opacity: disabled ? 0.5 : 1, touchAction: 'none', outline: 'none', ...style }}
    >
      {/* unfilled track: a translucent layer, not a colour on top (see above) */}
      <span style={{ position: 'absolute', left: 0, top: (h - trackH) / 2, width: trackW, height: trackH, borderRadius: trackH / 2, background: palette.rest }} />
      <span
        ref={fill}
        style={{ position: 'absolute', left: 0, top: (h - trackH) / 2, width: thumb ? centreOf(v) : v * trackW, height: trackH, borderRadius: trackH / 2, background: fillColour }}
      />
      {thumb && (
        <span
          ref={knob}
          style={{ position: 'absolute', left: centreOf(v) - thumbW / 2, top: 0, width: thumbW, height: thumbH, borderRadius: thumbH / 2, background: '#fff', boxShadow: thumbShadow }}
        />
      )}
      {thumb && <span ref={lens} data-glass-host="" style={{ position: 'absolute', borderRadius: 999, pointerEvents: 'none' }} />}
    </div>
  );
});
