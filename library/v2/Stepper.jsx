/**
 * =============================================================================
 * v2/Stepper.jsx — GlassStepper (Glassparency 2.0): Apple's iOS 27 stepper
 * =============================================================================
 * Ported from the private lab (reference/web/parity.jsx LabStepper, pushed with
 * its Apple scores) with no change to its look. The lab renders THIS component.
 *
 * Measured 2026-12-12 from captures/lab/apple/stepper-finegrid-{light,dark}.png:
 *   capsule 91 x 32 pt; NOT a colour on top but a thin layer the page shows
 *   through: light rgba(58,58,60,0.086) (white -> 238, black ~5), dark
 *   rgba(230,230,230,0.078) (white -> 253, black -> 18).
 *   minus / plus: 12 pt wide, 1.85 pt round strokes, centred 24.0 pt left /
 *   22.9 pt right of the capsule centre; black (light) / white (dark).
 *   divider 1 x 23 pt (0.33 pt left of centre): light rgba(59,59,59,0.3),
 *   dark rgba(236,236,236,0.3). At a limit that half's sign takes the
 *   divider's colour. A disabled stepper draws exactly like an active one.
 * PRESSED (stepper-press{,-dark}.mp4): while a half is held its fill is
 *   REPLACED by a darker one — light 14.3 % black, dark 8.3 % black — from the
 *   divider to the end, full height, on and off in one frame (no fade).
 *
 * Props (1.5.3 names kept): value, defaultValue, min, max, step (1), wrap,
 * onChange(value), disabled, ref, any <div> attribute (aria-label …).
 * Not in 2.0: showValue / format — Apple's stepper shows no number (put the
 * value in your own label beside it). New: tune (the lab's &st= JSON).
 * =============================================================================
 */
import { forwardRef, useRef, useState } from 'react';
import { useGlassDark } from './GlassProvider';
import { useGlassSquish, squishOf, SQUISH } from './useGlassSquish';
import { useGlassText } from './useGlassText';


/** Measured geometry, pt (dx: Apple draws it 0.33 pt right of the frame centre). */
export const STEPPER_METRICS = { w: 91, h: 32, minusX: -24.0, plusX: 22.9, size: 12, stroke: 1.85, divH: 23, divX: -0.33, dx: 0.33 };

const COLOURS = {
  light: { fill: 'rgba(58,58,60,0.086)', icon: '#000', faint: 'rgba(59,59,59,0.3)', press: 'rgba(0,0,0,0.143)' },
  dark: { fill: 'rgba(230,230,230,0.078)', icon: '#fff', faint: 'rgba(236,236,236,0.3)', press: 'rgba(0,0,0,0.083)' },
};

export const GlassStepper = forwardRef(function GlassStepper(
  { value: valueProp, defaultValue = 0, min = -Infinity, max = Infinity, step = 1, wrap = false, onChange, disabled = false, tune = {}, squish, style, ...rest },
  ref
) {
  const dark = useGlassDark();
  const c = COLOURS[dark ? 'dark' : 'light'];
  const T = { ...STEPPER_METRICS, ...tune };
  const { w, h, minusX, plusX, size, stroke, divH } = T;
  const press = tune.press ?? c.press;
  // OUR squish & stretch (1.5's "stepper" group: leans towards the half
  // pressed; squish={false} = off). Apple's stepper has no glass to repaint.
  const root = useRef(null);
  useGlassSquish(root, disabled ? false : squishOf(squish, SQUISH.stepper), () => []);
  // Readable icons (1.5.3's textColor "auto", user 2026-12-25: black icons vanished over dark
  // photos): white or black, whichever reads better over what is behind the stepper, its own
  // faint fill mixed in; Apple's measured ink until the first reading.
  useGlassText(root, { light: '#fff', dark: '#000', tint: dark ? '#e6e6e6' : '#3a3a3c', tintOpacity: 0.08 }, [dark]);
  const setRefs = (el) => {
    root.current = el;
    if (typeof ref === 'function') ref(el);
    else if (ref) ref.current = el;
  };
  // Controlled (value) or uncontrolled (defaultValue), as 1.5.3.
  const [own, setOwn] = useState(defaultValue);
  const value = valueProp ?? own;
  const set = (next) => {
    if (wrap && Number.isFinite(min) && Number.isFinite(max)) {
      if (next > max) next = min;
      else if (next < min) next = max;
    }
    next = Math.min(max, Math.max(min, next));
    if (valueProp === undefined) setOwn(next);
    onChange?.(next);
  };
  const atMin = !wrap && value <= min;
  const atMax = !wrap && value >= max;
  const [held, setHeld] = useState(null); // 'minus' | 'plus' | null
  const icon = (plus, off) => (
    <svg
      width={size + stroke}
      height={size + stroke}
      viewBox={`${-(size + stroke) / 2} ${-(size + stroke) / 2} ${size + stroke} ${size + stroke}`}
      style={{ position: 'absolute', left: w / 2 + (plus ? plusX : minusX) - (size + stroke) / 2, top: h / 2 - (size + stroke) / 2, overflow: 'visible', pointerEvents: 'none' }}
    >
      <g style={{ stroke: `var(--glass-text, ${c.icon})`, opacity: off ? 0.3 : 1 }} strokeWidth={stroke} strokeLinecap="round">
        <line x1={-size / 2 + stroke / 2} y1={0} x2={size / 2 - stroke / 2} y2={0} />
        {plus && <line x1={0} y1={-size / 2 + stroke / 2} x2={0} y2={size / 2 - stroke / 2} />}
      </g>
    </svg>
  );
  // A half shows held while the pointer is down on it (and it can act).
  const pressOf = (which, off) => ({
    onPointerDown: (e) => {
      if (disabled || off) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setHeld(which);
    },
    onPointerUp: () => setHeld(null),
    onPointerCancel: () => setHeld(null),
    onLostPointerCapture: () => setHeld(null),
  });
  const half = (plus) => ({
    position: 'absolute', top: 0, height: h, left: plus ? w / 2 : 0, width: w / 2,
    border: 0, padding: 0, background: 'transparent', outline: 'none', WebkitTapHighlightColor: 'transparent',
  });
  return (
    <div data-glass-control="" {...rest} ref={setRefs} role="group" style={{ position: 'relative', width: w, height: h, ...style }}>
      {/* the fill, as two halves: a held half swaps its fill for the press colour */}
      {['minus', 'plus'].map((k) => (
        <span
          key={k}
          style={{
            position: 'absolute', top: 0, height: h, left: k === 'plus' ? w / 2 : 0, width: w / 2,
            background: held === k ? press : c.fill,
            borderRadius: k === 'plus' ? `0 ${h / 2}px ${h / 2}px 0` : `${h / 2}px 0 0 ${h / 2}px`,
          }}
        />
      ))}
      <span style={{ position: 'absolute', left: w / 2 - 0.5 + T.divX, top: (h - divH) / 2, width: 1, height: divH, background: c.faint }} />
      {icon(false, atMin)}
      {icon(true, atMax)}
      <button type="button" aria-label="Decrement" disabled={disabled || atMin} onClick={() => set(value - step)} style={half(false)} {...pressOf('minus', atMin)} />
      <button type="button" aria-label="Increment" disabled={disabled || atMax} onClick={() => set(value + step)} style={half(true)} {...pressOf('plus', atMax)} />
    </div>
  );
});
