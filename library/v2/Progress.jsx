/**
 * =============================================================================
 * v2/Progress.jsx — Apple's iOS 27 progress views (Glassparency 2.0):
 * GlassProgressBar, GlassSpinner, GlassGauge
 * =============================================================================
 * Ported from the private lab (reference/web/parity.jsx PgBar / PgSpinner /
 * PgGauge), numbers unchanged. Not glass: Apple draws these flat.
 * (captures/lab/apple/progress-{plain,finegrid}-*.png + a screen recording)
 *
 * GlassProgressBar  4 pt tall, round ends; track system grey (120,120,128)
 *                   0.2 / 0.36; fill system blue by default (color). Props
 *                   value (0-1), color, width (300), tune ({ barH, trackBar }).
 * GlassSpinner      the large activity indicator: 8 spokes r 5 .. 17.67, 4 pt
 *                   wide (autotuned), secondary label colour; the head and
 *                   three behind it at 0.47 / 0.38 / 0.29 / 0.21 (dark 0.51 /
 *                   0.42 / 0.34 / 0.25), the rest 0.163; the head steps
 *                   CLOCKWISE a spoke every 0.1 s, no fade. A 35.34 pt box.
 *                   Props paused, tune ({ head, step, alphas, rest, spokeW,
 *                   spokeIn, spokeOut, freeze }).
 * GlassGauge        accessoryCircularCapacity: a ring r 26.42, 5.33 wide,
 *                   round ends, filled clockwise from the top in the label
 *                   colour over a 0.35 track, a soft shadow off the fill's
 *                   leading end; a 13 pt label in the middle. A 70 pt box.
 *                   Props value (Apple's 0.6 draws at 0.602), label, tune.
 * =============================================================================
 */
import { useEffect, useId, useState } from 'react';
import { useGlassDark, useGlassSettings } from './GlassProvider';

const SYS = '-apple-system, "SF Pro Text", system-ui, sans-serif';

export function GlassProgressBar({ value = 0.4, tint, color, width = 300, tune = {}, style, ...rest }) {
  const dark = useGlassDark();
  const h = tune.barH ?? 4;
  // .tint (old name: color): this prop, else the config (controls.progressView.tint,
  // then the app's tint), else Apple's system blue
  const fill = useGlassSettings('progressView', { tint: tint ?? color }).tint ?? (dark ? 'rgb(0,145,255)' : 'rgb(0,136,255)');
  return (
    <div
      {...rest}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={1}
      aria-valuenow={value}
      style={{
        position: 'relative', width, height: h, borderRadius: h / 2, overflow: 'hidden',
        background: tune.trackBar ?? (dark ? 'rgba(120,120,128,0.36)' : 'rgba(120,120,128,0.2)'), ...style,
      }}
    >
      <div style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, height: '100%', borderRadius: h / 2, background: fill }} />
    </div>
  );
}

export function GlassSpinner({ paused, tune = {}, style, ...rest }) {
  const dark = useGlassDark();
  const [head, setHead] = useState(tune.head ?? 6); // Apple's still: the head at 270 deg
  useEffect(() => {
    if (paused || tune.freeze) return undefined;
    const t = setInterval(() => setHead((h) => (h + 1) % 8), (tune.step ?? 0.1) * 1000);
    return () => clearInterval(t);
  }, [paused, tune.freeze, tune.step]);
  const base = dark ? '235,235,245' : '60,60,67';
  const alphas = tune.alphas ?? (dark ? [0.51, 0.42, 0.34, 0.25] : [0.47, 0.38, 0.29, 0.21]);
  const restA = tune.rest ?? 0.163;
  const r0 = tune.spokeIn ?? 5;
  const r1 = tune.spokeOut ?? 17.67;
  const w = tune.spokeW ?? 4;
  return (
    // data-glass-animating: it steps forever (10 times a second); those steps
    // must not each ask for a new page picture (engine/pagePicture.js)
    <div {...rest} role="progressbar" data-glass-animating="" style={{ position: 'relative', width: 2 * r1, height: 2 * r1, ...style }}>
      {/* the hub at the box's centre */}
      <div style={{ position: 'absolute', left: r1, top: r1, width: 0, height: 0 }}>
        {Array.from({ length: 8 }, (_, k) => {
          const behind = (head - k + 8) % 8; // 0 = the head, 1 = just behind it, ...
          const a = behind < alphas.length ? alphas[behind] : restA;
          return (
            <span
              key={k}
              style={{
                position: 'absolute', left: -w / 2, top: -r1, width: w, height: r1 - r0, borderRadius: w / 2,
                transformOrigin: `${w / 2}px ${r1}px`, transform: `rotate(${k * 45}deg)`, background: `rgba(${base},${a})`,
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

export function GlassGauge({ value = 0.602, label = '', tune = {}, style, ...rest }) {
  const dark = useGlassDark();
  const id = useId().replace(/:/g, '');
  const ink = dark ? '255,255,255' : '0,0,0';
  const R = tune.ringR ?? 26.42;
  const sw = tune.ringW ?? 5.33;
  const C = 2 * Math.PI * R;
  const v = tune.gauge ?? value;
  const ro = R + sw / 2;
  const ri = R - sw / 2;
  return (
    <div {...rest} role="meter" aria-valuenow={value} style={{ position: 'relative', width: 70, height: 70, ...style }}>
      <svg width={70} height={70} viewBox="-35 -35 70 70" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
        <circle r={R} fill="none" stroke={`rgba(${ink},${tune.track ?? 0.35})`} strokeWidth={sw} />
        {/* Apple's fill casts a short soft shadow from its leading end onto the track
            (~30 % darker at the cap, gone in ~2 pt, inside the ring): a blurred black
            disc on the end cap, clipped to the track annulus, under the fill
            (autotuned: black 0.7, blur 1 pt). */}
        <defs>
          <clipPath id={`${id}r`}>
            <path
              clipRule="evenodd"
              fillRule="evenodd"
              d={`M ${-ro} 0 a ${ro} ${ro} 0 1 0 ${2 * ro} 0 a ${ro} ${ro} 0 1 0 ${-2 * ro} 0 Z
                M ${-ri} 0 a ${ri} ${ri} 0 1 0 ${2 * ri} 0 a ${ri} ${ri} 0 1 0 ${-2 * ri} 0 Z`}
            />
          </clipPath>
          <filter id={`${id}s`} x="-2" y="-2" width="5" height="5">
            <feGaussianBlur stdDeviation={tune.shadowBlur ?? 1} />
          </filter>
        </defs>
        <g clipPath={`url(#${id}r)`}>
          <circle
            cx={R * Math.sin(2 * Math.PI * v)}
            cy={-R * Math.cos(2 * Math.PI * v)}
            r={(sw / 2) * (tune.shadowR ?? 1)}
            fill={`rgba(0,0,0,${tune.shadowA ?? 0.7})`}
            filter={`url(#${id}s)`}
          />
        </g>
        <circle r={R} fill="none" stroke={`rgb(${ink})`} strokeWidth={sw} strokeDasharray={`${C * v} ${C}`} strokeLinecap={tune.cap ?? 'round'} transform="rotate(-90)" />
      </svg>
      <span
        style={{
          position: 'absolute', left: 35 + (tune.gaugeDx ?? 0), top: 35.8 + (tune.gaugeDy ?? -0.67), transform: 'translate(-50%, -50%)',
          color: `rgb(${ink})`, font: `400 ${tune.gaugeFont ?? 13}px/1 ${SYS}`, whiteSpace: 'nowrap',
        }}
      >
        {label}
      </span>
    </div>
  );
}
