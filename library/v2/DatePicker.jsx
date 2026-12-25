/**
 * =============================================================================
 * v2/DatePicker.jsx — Apple's iOS 27 date pickers (Glassparency 2.0):
 * GlassWheelPicker, GlassDateCompact, GlassCalendar
 * =============================================================================
 * Ported from the private lab (reference/web/parity.jsx DateWheel /
 * DateCompact / DateGraphical), numbers unchanged. Not glass: Apple's date
 * pickers are drawn flat. Each is a box 402 pt wide (Apple's screen; set
 * width / style to fit), its contents placed as Apple's.
 *
 * GlassWheelPicker (captures/lab/apple/datepicker-{wheel,time}-*.png): a drum
 *   of rows 20.8 deg apart on a radius 88 pt, seen straight on (row n at
 *   R sin(n a), squashed by cos(n a)), rows up to 75 deg shown. Selected row
 *   22.5 pt in the label colour, others 20.5 pt grey 0.3 fading 0.15 a row
 *   (autotuned). A flat band (system grey 0.08 / 0.18) 301.33 x 30.83 at
 *   x 50.33 behind the selection. The box is 220 tall, the band's centre
 *   110.5 down. columns: [{ items, selected, x (anchor, pt), align: 'left' |
 *   'right' }] (DATE_WHEEL_COLUMNS / TIME_WHEEL_COLUMNS: Apple's); tap a row:
 *   onChange(column, index).
 *
 * GlassDateCompact: two grey capsules 33.33 tall (rgba(118,118,128,0.12 /
 *   0.24)), text 16.5 pt (autotuned). Props date, time (strings), dateWidth,
 *   timeWidth, onDate / onTime (taps). The box: Apple's x; 33.33 tall.
 *
 * GlassCalendar: header "<Month> <year>" 17 semibold + a blue chevron, month
 *   arrows, weekdays 13 semibold grey, a 7 x n day grid (columns 50 pt apart
 *   from 54.2, rows 50 apart), the selected day in a 44 pt label-colour
 *   circle, today blue in a blue 0.12 circle. Props year, month (0-11),
 *   selected, today (day numbers), onSelect(day), onPrev, onNext, icons
 *   ({ chevron, prev, next }: { src } images; default drawn). The box starts
 *   230 pt above Apple's header row (y 230 on Apple's screen).
 *
 * tune: the lab's &dp= JSON (R, step, font, selFont, off, offFade, band, dy,
 * selDy, cols, capsule, textDx, textDy, compactFont, weekday, dayFont, …).
 * =============================================================================
 */
import { Fragment, useEffect, useRef, useState } from 'react';
import { useGlassDark } from './GlassProvider';
import { useGlassText } from './useGlassText';

const SYS = '-apple-system, "SF Pro Text", system-ui, sans-serif';

/** Apple's date-and-time wheel (Fri Dec 11, 9:41 AM). */
export const DATE_WHEEL_COLUMNS = [
  { items: ['Tue Dec 8', 'Wed Dec 9', 'Thu Dec 10', 'Fri Dec 11', 'Today', 'Sun Dec 13', 'Mon Dec 14'], selected: 3, x: 177.7, align: 'right' },
  { items: ['6', '7', '8', '9', '10', '11', '12'], selected: 3, x: 217.3, align: 'right' },
  { items: ['38', '39', '40', '41', '42', '43', '44'], selected: 3, x: 255.5 },
  { items: ['AM', 'PM'], selected: 0, x: 307 },
];
/** Apple's time wheel. */
export const TIME_WHEEL_COLUMNS = [
  { items: ['6', '7', '8', '9', '10', '11', '12'], selected: 3, x: 135.7, align: 'right' },
  { items: ['38', '39', '40', '41', '42', '43', '44'], selected: 3, x: 184 },
  { items: ['AM', 'PM'], selected: 0, x: 241.3 },
];

const WHEEL_H = 220;
const WHEEL_CY = 110; // the drum's centre in the box (Apple's y 400)

// --- Wheel motion ---------------------------------------------------------------
// Measured on Apple's .wheel DatePicker (iPhone 17 recordings,
// captures/datepicker-finegrid-light-{wheeldrag,wheelflick}.mp4; the minutes
// column's offset per frame from the phase of its rows on the drum):
//   drag:    the drum turns 1:1 with the finger along its arc (a row per
//            R x step = 31.95 pt), once the finger has moved ~10 pt;
//   flick:   it coasts like UIKit's scroll view at its normal rate (0.998 per
//            ms: k 2.1 /s fitted, 1.5 % rms) and lands exactly on a row —
//            the target is the nearest row to where it would stop; the
//            release speed is the least-squares slope of the last 0.1 s;
//   release without speed: it snaps to the nearest row, omega 58, damping
//            1.4 (0.9 % rms).
// Rows inside the selection band are drawn in the selected style, clipped
// at the band's edges (as Apple's: a row crossing it is half black, half grey).
const WHEEL_MOTION = { slop: 10, decel: 2.0, snap: { omega: 58, zeta: 1.4 }, flickMin: 1, window: 0.1, rubber: 0.5 };
const STEP = 1 / 240;

/** One column's drum: pos (rows, fractional) and its motion. Pure (time in s). */
function wheelColumn(pos, count) {
  const c = { pos, v: 0, mode: 'idle', target: pos, samples: [], y0: 0, p0: pos, dragging: false, yStart: 0 };
  const clampRow = (x) => Math.max(0, Math.min(count - 1, x));
  const rubber = (x) => (x < 0 ? x * WHEEL_MOTION.rubber : x > count - 1 ? count - 1 + (x - count + 1) * WHEEL_MOTION.rubber : x);
  c.down = (y, t, pitch) => {
    Object.assign(c, { mode: 'held', y0: y, p0: c.pos, dragging: false, samples: [[t, y]], pitch });
  };
  c.move = (y, t) => {
    if (c.mode !== 'held') return;
    if (!c.dragging && Math.abs(y - c.y0) > WHEEL_MOTION.slop) {
      c.dragging = true;
      c.yStart = c.y0 + Math.sign(y - c.y0) * WHEEL_MOTION.slop;
      c.p0 = c.pos;
    }
    c.samples.push([t, y]);
    if (c.dragging) c.pos = rubber(c.p0 - (y - c.yStart) / c.pitch);
  };
  /** Finger up: 'tap' (it never dragged) or 'moving'. */
  c.up = (t) => {
    if (c.mode !== 'held') return 'idle';
    if (!c.dragging) {
      c.mode = 'idle';
      return 'tap';
    }
    // speed: the least-squares slope of the last 0.1 s of samples (rows / s;
    // finger up = rows grow) — on Apple's flick it reads 27.6 rows/s against
    // the 27.1 Apple's coast implies (two end samples read 29: a row too far)
    const recent = c.samples.filter(([st]) => st >= t - WHEEL_MOTION.window - 1e-9);
    let v = 0;
    if (recent.length > 1) {
      const mt = recent.reduce((s, [st]) => s + st, 0) / recent.length;
      const my = recent.reduce((s, [, sy]) => s + sy, 0) / recent.length;
      const den = recent.reduce((s, [st]) => s + (st - mt) ** 2, 0);
      if (den > 0) v = -recent.reduce((s, [st, sy]) => s + (st - mt) * (sy - my), 0) / den / c.pitch;
    }
    if (Math.abs(v) < WHEEL_MOTION.flickMin) c.go(Math.round(clampRow(c.pos)), 'snap');
    else c.go(Math.round(clampRow(c.pos + v / WHEEL_MOTION.decel)), 'decel');
    return 'moving';
  };
  /** Move to row i: 'snap' (spring) or 'decel' (the scroll view's coast). */
  c.go = (i, mode = 'snap') => {
    Object.assign(c, { target: clampRow(i), mode });
    if (mode === 'snap') c.v = 0;
  };
  c.step = (dt) => {
    for (let n = Math.max(1, Math.round(dt / STEP)), k = 0; k < n; k++) {
      const h = dt / n;
      if (c.mode === 'snap') {
        const { omega, zeta } = WHEEL_MOTION.snap;
        c.v += (-omega * omega * (c.pos - c.target) - 2 * zeta * omega * c.v) * h;
        c.pos += c.v * h;
      } else if (c.mode === 'decel') {
        c.pos += (c.target - c.pos) * (1 - Math.exp(-WHEEL_MOTION.decel * h));
      }
    }
    if ((c.mode === 'snap' || c.mode === 'decel') && Math.abs(c.pos - c.target) < 0.002 && Math.abs(c.v) < 0.05) {
      c.pos = c.target;
      c.v = 0;
      c.mode = 'idle';
      return true; // landed
    }
    return false;
  };
  return c;
}

/** The lab's frozen clock (globalThis.__GLASS_MOTION_AT__), as Present.jsx. */
const frozenAt = () => (typeof globalThis.__GLASS_MOTION_AT__ === 'number' ? globalThis.__GLASS_MOTION_AT__ : null);

/**
 * Apple's wheel date picker: drag a column (or flick it) and it turns like
 * Apple's, landing on a row; tap a row to turn to it. columns: [{ items,
 * selected, x, align }]; onChange(column, index) once it lands on a new row.
 * tune.script (the lab only): { col, path: [[ms, y pt], ...], up: ms } — a
 * finger path replayed under the frozen clock.
 */
export function GlassWheelPicker({ columns = DATE_WHEEL_COLUMNS, onChange, width = 402, tune = {}, style, ...rest }) {
  const dark = useGlassDark();
  // readable text (1.5.3's textColor "auto", user 2026-12-25): white or black by what is behind
  const ink = `var(--glass-text, ${dark ? '#fff' : '#000'})`;
  const R = tune.R ?? 88;
  const step = ((tune.step ?? 20.8) * Math.PI) / 180;
  const pitch = R * step; // pt of arc per row
  const font = tune.font ?? 20.5;
  const selFont = tune.selFont ?? 22.5;
  const off = tune.off ?? 0.3;
  const fade = tune.offFade ?? 0.15;
  const cy = WHEEL_CY + (tune.dy ?? 0.5);
  const maxA = ((tune.maxAngle ?? 75) * Math.PI) / 180;
  const band = { left: 50.33, top: 384.5 - 400 + WHEEL_CY, width: 301.33, height: 30.83 };

  // the drums (one per column), kept across renders; a changed `selected` moves them
  const drums = useRef([]);
  const sel = columns.map((c) => c.selected ?? 0).join(',');
  const [, redraw] = useState(0);
  if (drums.current.length !== columns.length) drums.current = columns.map((c) => wheelColumn(c.selected ?? 0, c.items.length));
  useEffect(() => {
    columns.forEach((c, i) => {
      const d = drums.current[i];
      if (d && d.mode === 'idle' && d.pos !== (c.selected ?? 0)) d.go(c.selected ?? 0);
    });
    run();
  }, [sel]); // eslint-disable-line react-hooks/exhaustive-deps

  const raf = useRef(0);
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  const landed = (ci) => {
    const d = drums.current[ci];
    if (d.pos !== (columns[ci].selected ?? 0)) changeRef.current?.(ci, d.pos);
  };
  /** Steps every moving drum each frame until all rest. */
  const run = () => {
    if (raf.current || frozenAt() != null) return;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      let moving = false;
      drums.current.forEach((d, ci) => {
        if (d.mode === 'snap' || d.mode === 'decel') {
          if (d.step(dt)) landed(ci);
          else moving = true;
        }
        if (d.mode === 'held') moving = true;
      });
      redraw((n) => n + 1);
      raf.current = moving ? requestAnimationFrame(tick) : 0;
    };
    raf.current = requestAnimationFrame(tick);
  };
  useEffect(
    () => () => {
      // (cleared too: StrictMode's mount / unmount / mount would leave a dead id)
      cancelAnimationFrame(raf.current);
      raf.current = 0;
    },
    []
  );

  // the lab: a finger path replayed up to the frozen time
  const script = tune.script;
  const at = frozenAt();
  if (script && at != null) {
    const d = wheelColumn(columns[script.col].selected ?? 0, columns[script.col].items.length);
    const path = script.path;
    let t = 0;
    let k = 0;
    let up = false;
    d.down(path[0][1], path[0][0] / 1000, pitch);
    while (t < at - 1e-9) {
      const h = Math.min(STEP, at - t);
      t += h;
      while (k + 1 < path.length && path[k + 1][0] / 1000 <= t) {
        k += 1;
        d.move(path[k][1], path[k][0] / 1000);
      }
      if (!up && t >= script.up / 1000) {
        up = true;
        d.up(script.up / 1000);
      }
      if (d.mode === 'snap' || d.mode === 'decel') d.step(h);
    }
    drums.current = columns.map((c, i) => (i === script.col ? d : wheelColumn(c.selected ?? 0, c.items.length)));
  }

  // pointer: the column under the finger turns
  const box = useRef(null);
  const active = useRef(-1);
  const colAt = (x) => {
    let best = 0;
    columns.forEach((c, i) => {
      const cx = (c.align === 'right' ? c.x - 15 : c.x + 15) + ((tune.cols || [])[i] ?? 0);
      const bx = (columns[best].align === 'right' ? columns[best].x - 15 : columns[best].x + 15) + ((tune.cols || [])[best] ?? 0);
      if (Math.abs(cx - x) < Math.abs(bx - x)) best = i;
    });
    return best;
  };
  const local = (e) => {
    const r = box.current.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const onPointerDown = (e) => {
    const [x, y] = local(e);
    const ci = colAt(x);
    active.current = ci;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drums.current[ci].down(y, performance.now() / 1000, pitch);
    run();
  };
  const onPointerMove = (e) => {
    if (active.current < 0) return;
    const [, y] = local(e);
    drums.current[active.current].move(y, performance.now() / 1000);
  };
  const onPointerUp = (e) => {
    const ci = active.current;
    if (ci < 0) return;
    active.current = -1;
    const d = drums.current[ci];
    if (d.up(performance.now() / 1000) === 'tap') {
      // a tap on a row turns the drum to it (the row under the finger)
      const [, y] = local(e);
      const a = Math.asin(Math.max(-1, Math.min(1, (y - cy) / R)));
      const i = Math.round(d.pos + a / step);
      if (i >= 0 && i < columns[ci].items.length && i !== Math.round(d.pos)) d.go(i, 'snap');
    }
    run();
  };

  /** A column's rows at the drum's pos: 'band' = the selected style (inside the band). */
  const rows = (layer) =>
    columns.map((c, ci) => {
      const pos = drums.current[ci]?.pos ?? c.selected ?? 0;
      return c.items.map((t, i) => {
        const n = i - pos;
        const a = n * step;
        if (Math.abs(a) > maxA) return null;
        const inBand = layer === 'band';
        const y = cy + R * Math.sin(a) + (inBand ? tune.selDy ?? -0.5 : 0);
        const x = c.x + ((tune.cols || [])[ci] ?? 0);
        const alpha = Math.max(0, off - fade * Math.max(0, Math.abs(n) - 1));
        if (!inBand && alpha <= 0) return null;
        const right = c.align === 'right';
        return (
          <span
            key={`${ci}-${t}`}
            style={{
              position: 'absolute', left: right ? undefined : x, right: right ? width - x : undefined, top: y,
              transform: `translateY(-50%) scaleY(${Math.cos(a).toFixed(4)})`, transformOrigin: 'center',
              color: inBand ? ink : `color-mix(in srgb, ${ink} ${(alpha * 100).toFixed(1)}%, transparent)`,
              font: `400 ${inBand ? selFont : font}px/1 ${SYS}`, whiteSpace: 'nowrap',
            }}
          >
            {t}
          </span>
        );
      });
    });
  const below = WHEEL_H - band.top - band.height;
  useGlassText(box, { light: '#fff', dark: '#000' }, [dark]);
  return (
    <div
      data-glass-control="" {...rest}
      ref={box}
      role="group"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      style={{ position: 'relative', width, height: WHEEL_H, touchAction: 'none', userSelect: 'none', ...style }}
    >
      <span
        style={{
          position: 'absolute', left: band.left, top: band.top, width: band.width, height: band.height, borderRadius: tune.bandRadius ?? 8,
          background: tune.band ?? (dark ? 'rgba(118,118,128,0.18)' : 'rgba(118,118,128,0.08)'),
        }}
      />
      {/* the grey rows above and below the band, the selected style inside it */}
      <div style={{ position: 'absolute', inset: 0, clipPath: `inset(0 0 ${WHEEL_H - band.top}px 0)` }}>{rows('grey')}</div>
      <div style={{ position: 'absolute', inset: 0, clipPath: `inset(${band.top + band.height}px 0 0 0)` }}>{rows('grey')}</div>
      <div style={{ position: 'absolute', inset: 0, clipPath: `inset(${band.top}px 0 ${below}px 0)` }}>{rows('band')}</div>
    </div>
  );
}

export function GlassDateCompact({ date = 'Dec 11, 2026', time = '9:41 AM', dateWidth = 122, timeWidth = 86.33, onDate, onTime, tune = {}, style, ...rest }) {
  const dark = useGlassDark();
  // readable text (1.5.3's textColor "auto", user 2026-12-25): white or black by what is behind
  const ink = `var(--glass-text, ${dark ? '#fff' : '#000'})`;
  const fill = tune.capsule ?? (dark ? 'rgba(118,118,128,0.24)' : 'rgba(118,118,128,0.12)');
  const autoText = useRef(null);
  useGlassText(autoText, { light: '#fff', dark: '#000' }, [dark]);
  const cy = 300.33 - 283.33 + (tune.textDy ?? 0.5);
  // Apple's: date capsule x 94.33, text 13.34 in; time capsule 5.34 after it, text 12.33 in
  const parts = [
    [0, dateWidth, 107.67 - 94.33, date, onDate],
    [221.67 - 94.33 - 122 + dateWidth, timeWidth, 234 - 221.67, time, onTime],
  ];
  return (
    <div data-glass-control="" {...rest} ref={autoText} style={{ position: 'relative', width: parts[1][0] + timeWidth, height: 33.33, ...style }}>
      {parts.map(([x, w, tx, t, on], k) =>
        t ? (
          <Fragment key={k}>
            <span role="button" onClick={on} style={{ position: 'absolute', left: x, top: 0, width: w, height: 33.33, borderRadius: 16.67, background: fill }} />
            <span
              style={{
                position: 'absolute', left: x + tx + (tune.textDx ?? -0.5), top: cy, transform: 'translateY(-50%)', color: ink,
                font: `400 ${tune.compactFont ?? 16.5}px/1 ${SYS}`, whiteSpace: 'nowrap', pointerEvents: 'none',
              }}
            >
              {t}
            </span>
          </Fragment>
        ) : null
      )}
    </div>
  );
}

// Drawn chevrons (when no icon images are given)
function Chevron({ x, y, w, h, color, left, weight }) {
  const d = left ? `M${w - 1} 1 L1 ${h / 2} L${w - 1} ${h - 1}` : `M1 1 L${w - 1} ${h / 2} L1 ${h - 1}`;
  return (
    <svg aria-hidden="true" width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', left: x, top: y }}>
      <path d={d} fill="none" stroke={color} strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const TOP = 230; // the box's top on Apple's screen
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function GlassCalendar({ year = 2026, month = 11, selected, today, onSelect, onPrev, onNext, icons = {}, width = 402, tune = {}, style, ...rest }) {
  const dark = useGlassDark();
  // readable text (1.5.3's textColor "auto", user 2026-12-25): white or black by what is behind
  const ink = `var(--glass-text, ${dark ? '#fff' : '#000'})`;
  const blue = dark ? 'rgb(0,145,255)' : 'rgb(0,136,255)';
  const autoText = useRef(null);
  useGlassText(autoText, { light: '#fff', dark: '#000' }, [dark]);
  const grey = tune.weekday ?? (dark ? 'rgb(141,141,147)' : 'rgb(138,138,142)');
  const dayFont = tune.dayFont ?? 20;
  const first = new Date(year, month, 1).getDay(); // 0 = Sunday
  const days = new Date(year, month + 1, 0).getDate();
  const rows = Math.ceil((first + days) / 7);
  const icon = (img, x, y, w, h, left, weight, onClick) =>
    img?.src ? (
      <span
        onClick={onClick}
        style={{ position: 'absolute', left: x, top: y, width: w, height: h, background: blue, WebkitMask: `url(${img.src}) center / 100% 100% no-repeat`, mask: `url(${img.src}) center / 100% 100% no-repeat` }}
      />
    ) : (
      <span onClick={onClick}>
        <Chevron x={x} y={y} w={w} h={h} color={blue} left={left} weight={weight} />
      </span>
    );
  const cells = [];
  for (let d = 1; d <= days; d++) {
    const i = d + first - 1;
    const c = i % 7;
    const r = Math.floor(i / 7);
    const x = 54.2 + 50 * c + (tune.gridDx ?? 0);
    const y = 338 - TOP + 50 * r + (tune.gridDy ?? 0);
    const sel = d === selected;
    const now = d === today;
    if (sel || now) {
      cells.push(
        <span
          key={`c${d}`}
          style={{ position: 'absolute', left: x - 22, top: y - 22, width: 44, height: 44, borderRadius: 22, background: sel ? (dark ? '#fff' : '#000') : dark ? 'rgba(0,145,255,0.12)' : 'rgba(0,136,255,0.12)' }}
        />
      );
    }
    cells.push(
      <span
        key={d}
        role="button"
        onClick={() => onSelect?.(d)}
        style={{
          position: 'absolute', left: x, top: y + (tune.dayDy ?? 0), transform: 'translate(-50%, -50%)',
          color: sel ? (dark ? '#000' : '#fff') : now ? blue : ink,
          font: `${sel ? 600 : 400} ${sel ? tune.selDayFont ?? dayFont : dayFont}px/1 ${SYS}`, whiteSpace: 'nowrap',
        }}
      >
        {d}
      </span>
    );
  }
  return (
    <div data-glass-control="" {...rest} ref={autoText} style={{ position: 'relative', width, height: 338 - TOP + 50 * (rows - 1) + 25, ...style }}>
      <span
        style={{
          position: 'absolute', left: 42.33, top: 261.5 - TOP + (tune.headDy ?? 0), transform: 'translateY(-50%)', color: ink,
          font: `600 ${tune.headFont ?? 17}px/1 ${SYS}`, whiteSpace: 'nowrap',
        }}
      >
        {MONTHS[month]} {year}
      </span>
      {icon(icons.chevron, 176.67, 255.33 - TOP, 7, 12.33, false, 1.6)}
      {icon(icons.prev, 315.67, 252.67 - TOP, 10.33, 17.67, true, 2.2, onPrev)}
      {icon(icons.next, 361.33, 252.67 - TOP, 10.33, 17.67, false, 2.2, onNext)}
      {['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'].map((t, c) => (
        <span
          key={t}
          style={{
            position: 'absolute', left: 54.2 + 50 * c, top: 304.17 - TOP + (tune.wkDy ?? 0), transform: 'translate(-50%, -50%)', color: grey,
            font: `600 ${tune.wkFont ?? 13}px/1 ${SYS}`, whiteSpace: 'nowrap',
          }}
        >
          {t}
        </span>
      ))}
      {cells}
    </div>
  );
}
