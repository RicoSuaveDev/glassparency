/**
 * =============================================================================
 * v2/PageControl.jsx — GlassPageControl (Glassparency 2.0): Apple's iOS 27
 * page dots, TabView(.page) with .page(backgroundDisplayMode: .always)
 * =============================================================================
 * Ported from the private lab (reference/web/parity.jsx PageControl2Screen),
 * numbers unchanged (captures/lab/apple/pagecontrol-{white,black,finegrid}-*):
 *   NOT lens glass (no rim, no bend): a frosted capsule — a 20 px backdrop
 *   blur under a translucent fill, light 0.60 of #eeeeee, dark 0.63 of
 *   #313131 (solved from white and black pages). 108.33 x 25.67 pt for five
 *   dots (edge profile, row by row). Dots 7.67 pt, 17.67 apart, nudged
 *   -0.17 / +0.33 (autotuned); the current one white, the others black (light)
 *   / white (dark) at 0.25. Apple's sits centred on the screen's bottom edge
 *   (centre 201.17, 861.17).
 *   Tap like UIPageControl: left of the current dot steps back a page, right
 *   of it forward (never jumps to the tapped dot).
 *
 * Props: count (5), value, defaultValue (0), onChange(page), width (default:
 * Apple's 108.33 for five, 17.67 per dot more or less), tune ({ h, blur, a, c,
 * dot, pitch, dotA, dotDx, dotDy }), style, any <div> attribute.
 * =============================================================================
 */
import { useRef, useState } from 'react';
import { useGlassDark } from './GlassProvider';
import { useGlassSquish, squishOf } from './useGlassSquish';


export function GlassPageControl({ count = 5, value, defaultValue = 0, onChange, width, tune = {}, squish = false, style, ...rest }) {
  const root = useRef(null);
  // OUR squish & stretch: off by default (1.5's group had none); the squish
  // prop turns it on (true = 1.5's button tuning, or { squish, squishGrow, … }).
  useGlassSquish(root, squishOf(squish === true ? 'button' : squish, false), () => []);
  const dark = useGlassDark();
  const [own, setOwn] = useState(defaultValue);
  const page = value ?? own;
  const pitch = tune.pitch ?? 17.67;
  const w = width ?? tune.w ?? 108.33 + (count - 5) * pitch;
  const h = tune.h ?? 25.67;
  const dot = tune.dot ?? 7.67;
  const a = tune.a ?? (dark ? 0.63 : 0.6);
  const c = tune.c ?? (dark ? 49 : 238);
  const dotA = tune.dotA ?? 0.25;
  const off = dark ? `rgba(255,255,255,${dotA})` : `rgba(0,0,0,${dotA})`;
  const go = (p) => {
    if (p === page) return;
    if (value === undefined) setOwn(p);
    onChange?.(p);
  };
  const onClick = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const cur = w / 2 + (page - (count - 1) / 2) * pitch;
    go(x < cur ? Math.max(0, page - 1) : Math.min(count - 1, page + 1));
  };
  return (
    <div
      data-glass-control="" {...rest}
      ref={root}
      role="tablist"
      onClick={onClick}
      style={{
        position: 'relative', width: w, height: h, borderRadius: h / 2, overflow: 'hidden', cursor: 'pointer',
        // the frost: blur what is behind, then the translucent fill on top
        backdropFilter: `blur(${tune.blur ?? 20}px)`,
        WebkitBackdropFilter: `blur(${tune.blur ?? 20}px)`,
        background: `rgba(${c},${c},${c},${a})`,
        ...style,
      }}
    >
      {/* SVG circles: fractional-size spans snap into ovals; circles stay round */}
      <svg width={w} height={h} style={{ position: 'absolute', left: 0, top: 0 }}>
        {Array.from({ length: count }, (_, i) => (
          <circle
            key={i}
            cx={w / 2 + (i - (count - 1) / 2) * pitch + (tune.dotDx ?? -0.17)}
            cy={h / 2 + (tune.dotDy ?? 0.33)}
            r={dot / 2}
            fill={i === page ? '#fff' : off}
            style={{ transition: 'fill 0.2s' }}
          />
        ))}
      </svg>
    </div>
  );
}
