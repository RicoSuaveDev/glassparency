/**
 * =============================================================================
 * v2/Segmented.jsx — GlassSegmented (Glassparency 2.0): Apple's iOS 27
 * segmented picker
 * =============================================================================
 * Ported from the private lab (reference/web/parity.jsx LabSegmented, pushed
 * with its Apple scores) with no change to its look or motion. The lab renders
 * THIS component.
 *
 * Measured 2026-12-12 from captures/lab/apple/segmented-finegrid-{light,dark}.png:
 *   track 300 x 32 pt capsule, a layer the page shows through: light
 *   rgba(115,115,117,0.122) (white -> 238, black -> 14), dark
 *   rgba(117,117,122,0.24) (white -> 222, black -> 28);
 *   selected pill inset 2 (28 tall, segment width - 4), a capsule: light opaque
 *   white; dark rgba(245,245,250,0.28) (autotuned; the layer solve gave
 *   rgba(193,193,203,0.467) but scored worse); no shadow.
 *   Labels centred in their segment, the selected one heavier (600 vs 500),
 *   13.25 pt, letter-spacing -0.1 px (autotuned). Disabled: backgrounds at
 *   half opacity, labels at 30 %.
 * HELD (segmented-drag.mp4): pressing turns the white pill into a clear glass
 *   lens x1.257 wide, x1.6 tall, centred on the finger; it follows the finger
 *   and on release springs to the nearest segment and turns back into the
 *   pill. Its own lens (never shared with the switch / slider). Motion: the
 *   switch's 1.5.3 spring + lift (unchanged constants).
 *
 * Props: value, defaultValue, onChange(index) (1.5.3 names), disabled, ref,
 * any <div> attribute. CHANGED in 2.0: segments come from `items` instead of
 * children —
 *   items  array of: a string (text label) | { icon: name, src: image URL }
 *          (the image is used as a mask, drawn in the label colour; the SF
 *          Symbol names in SEGMENTED_ICONS get Apple's measured ink sizes) |
 *          { icon: <ReactElement> } (drawn as it is)
 *   width  whole control width, pt (Apple's 300)
 *   tune   advanced overrides (the lab's &sg= JSON)
 * =============================================================================
 */
import { forwardRef, isValidElement, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { spring } from '../widgets';
import { useGlassDark } from './GlassProvider';
import { useGlassHost, mergeLens } from './useGlassHost';
import { useGlassSquish, squishOf, SQUISH } from './useGlassSquish';
import { useGlassText } from './useGlassText';
import { savedLens } from './saved'; // the user's tuner defaults (Save as defaults)


/** Icon ink sizes (pt) and centre nudges, measured on Apple's icon row. */
export const SEGMENTED_ICONS = {
  'list.bullet': { w: 16, h: 12, dx: -0.67, dy: 0.83 },
  'square.grid.2x2': { w: 14.33, h: 15, dx: 0.5, dy: 0.33 },
  calendar: { w: 15.67, h: 15, dx: -0.5, dy: 0.33 },
  map: { w: 17.33, h: 15.33, dx: 0, dy: 0.17 },
};
const DEFAULT_ICON = { w: 16, h: 15, dx: 0, dy: 0 };

function looks(dark, t) {
  return {
    h: t.h ?? 32,
    inset: t.inset ?? 2,
    size: t.size ?? 13.25,
    weight: t.weight ?? 500,
    selWeight: t.selWeight ?? 600,
    dy: t.dy ?? 0, // label nudge, pt
    ls: t.ls ?? '-0.1px',
    track: t.track ?? (dark ? 'rgba(117,117,122,0.24)' : 'rgba(115,115,117,0.122)'),
    pill: t.pill ?? (dark ? 'rgba(245,245,250,0.28)' : '#fff'),
    color: t.color ?? (dark ? '#fff' : '#000'),
    offColor: t.offColor ?? (dark ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.3)'),
    liftX: t.liftX ?? 1.257,
    liftY: t.liftY ?? 1.6,
  };
}

/** The held lens: snell width 5, rim 0.3, inner 0.8 (autotuned vs Apple's held frame). */
export function segLens(dark) { // (exported for the glass tuner)
  return {
    tint: 0,
    grade: null,
    blur: 0,
    bezel: { depth: 19, bend: 0, snell: { width: 5, height: 10, ior: 1.8, power: 4 }, detail: [1, 0, 0], split: 0.02, shine: 0.5 },
    saturation: 1,
    shadow: 0.15,
    outline: { color: '#000', alpha: dark ? 0 : 0.12, width: 1 },
    rim: 0.3,
    fresnel: 0.3,
    inner: 0.8,
    reflection: 0,
    caustic: 0,
    pointerLight: false,
  };
}

export const GlassSegmented = forwardRef(function GlassSegmented(
  { items = [], value: valueProp, defaultValue = 0, onChange, width = 300, disabled = false, tune = {}, squish, style, ...rest },
  forwarded
) {
  const dark = useGlassDark();
  const S = looks(dark, tune);
  const [own, setOwn] = useState(defaultValue);
  const value = valueProp ?? own;
  const pick = (i) => {
    if (valueProp === undefined) setOwn(i);
    onChange?.(i);
  };
  const { h, inset } = S;
  const n = Math.max(1, items.length);
  const segW = width / n;
  const pillW = segW - 2 * inset;
  const pillH = h - 2 * inset;
  const root = useRef(null);
  const pill = useRef(null);
  const lens = useRef(null);
  const inside = useRef(null); // the labels in the selected style, clipped to the pill / lens
  // 1.5.3's textColor "auto" (useGlassText.js): labels on the track read light
  // or dark by what is behind it (Apple's dark- / light-theme ink), the track
  // mixed in as 1.5.3 mixed a glass's tint. A label on the light theme's
  // opaque white pill keeps its own ink (white text on it would vanish).
  const trackRgba = /rgba?\(([^)]*)\)/.exec(S.track)?.[1].split(',').map((v) => parseFloat(v));
  useGlassText(
    root,
    !disabled && {
      light: tune.color ?? '#fff',
      dark: tune.color ?? '#000',
      tint: trackRgba ? `rgb(${trackRgba[0]},${trackRgba[1]},${trackRgba[2]})` : null,
      tintOpacity: trackRgba?.[3] ?? 0,
    },
    [dark]
  );
  const valueRef = useRef(value);
  valueRef.current = value;
  const trackRef = useRef(S.track);
  trackRef.current = S.track;
  // The lens sees the track under it (the page itself comes from the picture).
  const paintTrack = (ctx, box) => {
    const el = root.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    ctx.save();
    ctx.fillStyle = trackRef.current;
    ctx.beginPath();
    ctx.roundRect(r.left - box.left, r.top - box.top, r.width, r.height, r.height / 2);
    ctx.fill();
    ctx.restore();
  };
  const lensGlass = useGlassHost(lens, { ...mergeLens(savedLens('segmented', 'lens', dark, segLens(dark)), tune.lens), opacity: 0, under: paintTrack }, [dark]);
  // OUR squish & stretch on the whole control (1.5's "segmented" group:
  // swells a touch, no pull; squish={false} = off). The lens keeps Apple's motion.
  useGlassSquish(root, disabled ? false : squishOf(squish, SQUISH.segmented), () => [lensGlass.current]);
  const centre = (i) => i * segW + segW / 2;
  const m = useRef({ x: centre(value), v: 0, lift: 0, press: null, running: false });
  const place = () => {
    const s = m.current;
    const k = pill.current;
    const l = lens.current;
    if (!k || !l) return;
    k.style.left = `${(s.x - pillW / 2).toFixed(2)}px`;
    k.style.opacity = ((disabled ? 0.5 : 1) * (1 - s.lift)).toFixed(3);
    const lw = pillW * (1 + (S.liftX - 1) * s.lift);
    const lh = pillH * (1 + (S.liftY - 1) * s.lift);
    l.style.left = `${(s.x - lw / 2).toFixed(2)}px`;
    l.style.top = `${(h / 2 - lh / 2).toFixed(2)}px`;
    l.style.width = `${lw.toFixed(2)}px`;
    l.style.height = `${lh.toFixed(2)}px`;
    l.style.borderRadius = `${(lh / 2).toFixed(2)}px`;
    // COLOUR WIPE (as the tab bar's, user 2026-12-25): the selected style sits exactly where
    // the pill / lens is, never on "the selected segment" as such — each label shows its
    // normal style outside that box and an overlay of selected-style labels shows inside it,
    // so the style wipes across the labels as the pill slides or the lens is dragged.
    const bx = s.x - lw / 2;
    const by = h / 2 - lh / 2;
    const ins = inside.current;
    if (ins) ins.style.clipPath = `inset(${by.toFixed(2)}px ${(width - bx - lw).toFixed(2)}px ${(h - by - lh).toFixed(2)}px ${bx.toFixed(2)}px round ${(lh / 2).toFixed(2)}px)`;
    root.current?.querySelectorAll(':scope > [role="tab"]').forEach((b, i) => {
      b.style.clipPath = `path(evenodd, 'M-2000 -2000H4000V4000H-2000Z${capsulePath(bx - i * segW, by, lw, lh)}')`;
    });
    lensGlass.current?.opacity(s.lift);
    lensGlass.current?.touch();
  };
  /** One frame: the switch's spring + lift (same 1.5.3 constants). */
  const step = (dt) => {
    const s = m.current;
    const target = s.press ? s.press.x : centre(valueRef.current);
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
      s.x = centre(valueRef.current);
      place();
      return;
    }
    if (!s.running) {
      s.running = true;
      hd.drive(step);
    }
  };
  useLayoutEffect(place, []);
  useEffect(kick, [value]);
  // The pointer in the control's OWN (unscaled) px. The squish swells the
  // whole control (transform scale), so its on-screen rect is wider than
  // `width`; without dividing that back out, the lens (placed in unscaled px)
  // ran ahead of the finger, more the further right (fixed 2026-12-23: ~8 pt
  // at 3/4 of the bar).
  const local = (e) => {
    const el = root.current;
    const r = el.getBoundingClientRect();
    const k = r.width > 0 ? el.offsetWidth / r.width : 1;
    return (e.clientX - r.left) * k;
  };
  const clampX = (x) => Math.min(width - segW / 2, Math.max(segW / 2, x));
  const onDown = (e) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    m.current.press = { id: e.pointerId, x: clampX(local(e)) };
    kick();
  };
  const onMove = (e) => {
    const p = m.current.press;
    if (!p || p.id !== e.pointerId) return;
    p.x = clampX(local(e));
  };
  const onUp = (e) => {
    const s = m.current;
    const p = s.press;
    if (!p || p.id !== e.pointerId) return;
    s.press = null;
    const next = Math.min(n - 1, Math.max(0, Math.floor(p.x / segW)));
    if (next !== valueRef.current) pick(next);
    kick();
  };
  const onCancel = () => {
    m.current.press = null;
    kick();
  };
  const setRefs = (el) => {
    root.current = el;
    if (typeof forwarded === 'function') forwarded(el);
    else if (forwarded) forwarded.current = el;
  };
  return (
    <div
      data-glass-control="" {...rest}
      ref={setRefs}
      role="tablist"
      data-glass-host=""
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onCancel}
      onLostPointerCapture={onCancel}
      style={{ position: 'relative', width, height: h, touchAction: 'none', ...style }}
    >
      <span style={{ position: 'absolute', inset: 0, borderRadius: h / 2, background: S.track, opacity: disabled ? 0.5 : 1 }} />
      <span
        ref={pill}
        style={{ position: 'absolute', top: inset, height: pillH, left: value * segW + inset, width: pillW, borderRadius: pillH / 2, background: S.pill, opacity: disabled ? 0.5 : 1 }}
      />
      <span ref={lens} data-glass-host="" style={{ position: 'absolute', borderRadius: 999, pointerEvents: 'none', zIndex: 1 }} />
      {items.map((it, i) => {
        const sel = i === value;
        // (outside the pill every label wears the normal style; the selected one is drawn by
        // the overlay below, inside the pill — see COLOUR WIPE in place)
        const colour = disabled ? S.offColor : `var(--glass-text, ${S.color})`;
        const isIcon = it && typeof it === 'object' && !isValidElement(it);
        return (
          <button
            key={i}
            type="button"
            role="tab"
            aria-selected={sel}
            aria-label={isIcon ? it.label ?? (typeof it.icon === 'string' ? it.icon : undefined) : undefined}
            disabled={disabled}
            // Keyboard clicks (detail 0); pointer picks are handled by onUp.
            onClick={(e) => e.detail === 0 && pick(i)}
            style={{
              position: 'absolute', zIndex: 2 /* labels sit on the lens, as Apple's */, left: i * segW, top: 0, width: segW, height: h,
              border: 0, padding: 0, background: 'transparent', outline: 'none', WebkitTapHighlightColor: 'transparent',
              font: `${S.weight} ${S.size}px/${h}px -apple-system, "SF Pro Text", system-ui, sans-serif`, color: colour, letterSpacing: S.ls,
            }}
          >
            {labelContent(it, colour, segW, h, S)}
          </button>
        );
      })}
      {/* the selected style, inside the pill / lens only (clipped in place) */}
      <div ref={inside} aria-hidden="true" style={{ position: 'absolute', inset: 0, zIndex: 3, pointerEvents: 'none' }}>
        {items.map((it, i) => {
          // a label on the light theme's opaque white pill keeps its own ink (white on it would vanish)
          const colour = disabled ? S.offColor : !dark ? S.color : `var(--glass-text, ${S.color})`;
          return (
            <span
              key={i}
              style={{
                position: 'absolute', left: i * segW, top: 0, width: segW, height: h, textAlign: 'center',
                font: `${S.selWeight} ${S.size}px/${h}px -apple-system, "SF Pro Text", system-ui, sans-serif`, color: colour, letterSpacing: S.ls,
              }}
            >
              {labelContent(it, colour, segW, h, S)}
            </span>
          );
        })}
      </div>
    </div>
  );
});

/** One segment's content: text, a masked icon image, or an element as it is. */
function labelContent(it, colour, segW, h, S) {
  const isIcon = it && typeof it === 'object' && !isValidElement(it);
  if (isIcon && isValidElement(it.icon)) return it.icon;
  if (isIcon) {
    const ic = SEGMENTED_ICONS[it.icon] || DEFAULT_ICON;
    const mask = `url(${it.src}) center / 100% 100% no-repeat`;
    return <span style={{ position: 'absolute', left: segW / 2 - ic.w / 2 + ic.dx, top: h / 2 - ic.h / 2 + ic.dy, width: ic.w, height: ic.h, background: colour, WebkitMask: mask, mask }} />;
  }
  return <span style={{ position: 'relative', top: S.dy }}>{it}</span>;
}

/** SVG path of a capsule (fully round ends) at x, y, w x h. */
function capsulePath(x, y, w, h) {
  const r = Math.min(h / 2, w / 2);
  const f = (v) => v.toFixed(2);
  return `M${f(x + r)} ${f(y)}H${f(x + w - r)}A${f(r)} ${f(r)} 0 0 1 ${f(x + w - r)} ${f(y + h)}H${f(x + r)}A${f(r)} ${f(r)} 0 0 1 ${f(x + r)} ${f(y)}Z`;
}
