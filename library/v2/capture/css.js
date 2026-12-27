/**
 * =============================================================================
 * capture/css.js — reading computed CSS for the capture engine
 * =============================================================================
 * Small parsers over getComputedStyle() values: lengths, corner radii, the
 * canvas font string, background layers (url images, linear / radial / conic
 * gradients) and object-fit placement. Computed values are already resolved
 * by the browser (colours as rgb()/color(), lengths in px), which keeps these
 * parsers short. No dependencies; no DOM writes.
 * =============================================================================
 */

export const px = (v) => parseFloat(v) || 0;

/** Splits on `sep` outside parentheses and quotes: "a(b, c), d" -> ["a(b, c)", "d"]. */
export function splitTop(s, sep = ',') {
  const out = [];
  let depth = 0;
  let quote = '';
  let cur = '';
  for (const c of s) {
    if (quote) {
      cur += c;
      if (c === quote) quote = '';
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      cur += c;
      continue;
    }
    if (c === '(') depth++;
    else if (c === ')') depth--;
    if (depth === 0 && (sep === ' ' ? /\s/.test(c) : c === sep)) {
      out.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  out.push(cur.trim());
  return sep === ' ' ? out.filter(Boolean) : out;
}

/** A colour that paints nothing. */
export function isClear(c) {
  if (!c || c === 'transparent') return true;
  // rgb(r g b / 0), color(srgb r g b / 0): the alpha after the slash
  const slash = /\/\s*([\d.]+)(%?)\s*\)$/.exec(c);
  if (slash) return parseFloat(slash[1]) === 0;
  // rgba(r, g, b, 0): the fourth comma-separated value
  const m = /^rgba?\(([^)]*)\)$/.exec(c);
  if (m) {
    const parts = m[1].split(',');
    return parts.length === 4 && parseFloat(parts[3]) === 0;
  }
  return false;
}

/**
 * Corner radii of a box as [[x, y] x4] (top-left, top-right, bottom-right, bottom-left),
 * scaled down like CSS when they overlap. null when every corner is square.
 */
export function radiiOf(cs, w, h) {
  const corner = (v) => {
    const [a, b = a] = v.split(' ');
    const rx = a.endsWith('%') ? (parseFloat(a) / 100) * w : px(a);
    const ry = b.endsWith('%') ? (parseFloat(b) / 100) * h : px(b);
    return [rx, ry];
  };
  const r = [corner(cs.borderTopLeftRadius), corner(cs.borderTopRightRadius), corner(cs.borderBottomRightRadius), corner(cs.borderBottomLeftRadius)];
  if (r.every(([x, y]) => x <= 0 || y <= 0)) return null;
  // CSS: scale all radii down by one factor until no two neighbours overlap.
  const f = Math.min(1, w / (r[0][0] + r[1][0] || 1), w / (r[3][0] + r[2][0] || 1), h / (r[0][1] + r[3][1] || 1), h / (r[1][1] + r[2][1] || 1));
  return f < 1 ? r.map(([x, y]) => [x * f, y * f]) : r;
}

/** Radii shrunk by an inset (border widths) — the padding box's corners. */
export function insetRadii(r, t, rt, b, l) {
  if (!r) return null;
  return [
    [Math.max(0, r[0][0] - l), Math.max(0, r[0][1] - t)],
    [Math.max(0, r[1][0] - rt), Math.max(0, r[1][1] - t)],
    [Math.max(0, r[2][0] - rt), Math.max(0, r[2][1] - b)],
    [Math.max(0, r[3][0] - l), Math.max(0, r[3][1] - b)],
  ];
}

/** Adds a (rounded) rectangle to the current path. */
export function boxPath(ctx, x, y, w, h, r) {
  if (!r) {
    ctx.rect(x, y, w, h);
    return;
  }
  // Elliptical corners, drawn with ellipse() (roundRect() only takes circles in older engines).
  const [tl, tr, br, bl] = r;
  ctx.moveTo(x + tl[0], y);
  ctx.lineTo(x + w - tr[0], y);
  if (tr[0] > 0 && tr[1] > 0) ctx.ellipse(x + w - tr[0], y + tr[1], tr[0], tr[1], 0, -Math.PI / 2, 0);
  else ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - br[1]);
  if (br[0] > 0 && br[1] > 0) ctx.ellipse(x + w - br[0], y + h - br[1], br[0], br[1], 0, 0, Math.PI / 2);
  else ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + bl[0], y + h);
  if (bl[0] > 0 && bl[1] > 0) ctx.ellipse(x + bl[0], y + h - bl[1], bl[0], bl[1], 0, Math.PI / 2, Math.PI);
  else ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + tl[1]);
  if (tl[0] > 0 && tl[1] > 0) ctx.ellipse(x + tl[0], y + tl[1], tl[0], tl[1], 0, Math.PI, Math.PI * 1.5);
  else ctx.lineTo(x, y);
  ctx.closePath();
}

/** The canvas `font` for a computed style (canvas fonts take no line-height). */
export function fontOf(cs) {
  const variant = cs.fontVariantCaps === 'small-caps' || cs.fontVariant === 'small-caps' ? 'small-caps ' : '';
  return `${cs.fontStyle} ${variant}${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
}

export function transformText(s, tt) {
  if (tt === 'uppercase') return s.toUpperCase();
  if (tt === 'lowercase') return s.toLowerCase();
  if (tt === 'capitalize') return s.replace(/(^|\s)(\S)/g, (m, a, b) => a + b.toUpperCase());
  return s;
}

/** box-shadow / text-shadow -> [{ x, y, blur, spread, color, inset }] (inset ones only when asked for). */
export function shadowsOf(v, withInset = false) {
  if (!v || v === 'none') return [];
  const out = [];
  for (const part of splitTop(v)) {
    const inset = /\binset\b/.test(part);
    if (inset && !withInset) continue;
    const rest = part.replace(/\binset\b/, '');
    const color = (rest.match(/(?:rgba?|hsla?|color|oklch|oklab|lab|lch)\([^)]*\)|#[0-9a-f]+|\b[a-z]+\b/i) || ['rgba(0,0,0,.5)'])[0];
    const nums = rest.replace(color, '').trim().split(/\s+/).filter(Boolean).map(px);
    const [x = 0, y = 0, blur = 0, spread = 0] = nums;
    if (!isClear(color)) out.push({ x, y, blur, spread, color, inset });
  }
  return out;
}

// --- Background layers -----------------------------------------------------------------------

/** One background-image layer: { kind: 'url', url } | { kind: 'linear'|'radial'|'conic', args } | null. */
export function parseLayer(v) {
  v = v.trim();
  if (v === 'none') return null;
  let m = /^url\((['"]?)(.*?)\1\)$/.exec(v);
  if (m) return { kind: 'url', url: m[2] };
  m = /^(repeating-)?(linear|radial|conic)-gradient\((.*)\)$/s.exec(v);
  if (m) return { kind: m[2], repeating: !!m[1], args: splitTop(m[3]) };
  return null;
}

/** Colour stops of a gradient: [{ color, at }] with `at` as a 0–1 fraction (lengths / `len`). */
function stopsOf(args, len, unit = '%') {
  const raw = [];
  for (const a of args) {
    const parts = splitTop(a, ' ');
    if (!parts.length) continue;
    // A colour hint (a lone length) is skipped.
    if (parts.length === 1 && /^-?[\d.]+(px|%|deg|turn|rad)?$/.test(parts[0])) continue;
    const color = parts[0];
    const pos = parts.slice(1).map((p) => toFrac(p, len, unit));
    if (!pos.length) raw.push({ color, at: null });
    else for (const p of pos) raw.push({ color, at: p });
  }
  if (!raw.length) return [];
  if (raw[0].at == null) raw[0].at = 0;
  if (raw[raw.length - 1].at == null) raw[raw.length - 1].at = 1;
  // Positions never go back; missing ones are spread evenly between their neighbours.
  for (let i = 1; i < raw.length; i++) if (raw[i].at != null && raw[i].at < raw[i - 1].at) raw[i].at = raw[i - 1].at;
  for (let i = 1; i < raw.length; i++) {
    if (raw[i].at != null) continue;
    let j = i;
    while (raw[j].at == null) j++;
    const a = raw[i - 1].at;
    const b = raw[j].at;
    for (let k = i; k < j; k++) raw[k].at = a + ((b - a) * (k - i + 1)) / (j - i + 1);
  }
  return raw;
}

function toFrac(p, len, unit) {
  if (p.endsWith('%')) return parseFloat(p) / 100;
  if (p.endsWith('deg')) return parseFloat(p) / 360;
  if (p.endsWith('turn')) return parseFloat(p);
  if (p.endsWith('rad')) return parseFloat(p) / (2 * Math.PI);
  return len ? px(p) / len : 0;
}

function addStops(g, stops) {
  for (const s of stops) {
    try {
      g.addColorStop(Math.max(0, Math.min(1, s.at)), s.color);
    } catch {
      /* a colour this canvas does not take: left out */
    }
  }
  return g;
}

/** Two-value position ("50% 50%", "10px 20px", "left top") inside w x h. */
function posOf(v, w, h) {
  const words = { left: '0%', center: '50%', right: '100%', top: '0%', bottom: '100%' };
  let [a = '50%', b = '50%'] = v.trim().split(/\s+/);
  if (a === 'top' || a === 'bottom') [a, b] = [b, a];
  a = words[a] || a;
  b = words[b] || b;
  const f = (s, size) => (s.endsWith('%') ? (parseFloat(s) / 100) * size : px(s));
  return [f(a, w), f(b, h)];
}

/**
 * A canvas fill for a gradient layer over the box (x, y, w, h), or null.
 * Ellipses come back with a transform to apply: { fill, matrix? }.
 */
export function gradientFill(ctx, layer, x, y, w, h) {
  const args = [...layer.args];
  if (layer.kind === 'linear') {
    let dx = 0;
    let dy = 1; // to bottom (CSS default)
    const first = args[0];
    if (/^-?[\d.]+(deg|turn|rad|grad)$/.test(first)) {
      const a = first.endsWith('turn') ? parseFloat(first) * 2 * Math.PI : first.endsWith('rad') ? parseFloat(first) : first.endsWith('grad') ? (parseFloat(first) * Math.PI) / 200 : (parseFloat(first) * Math.PI) / 180;
      dx = Math.sin(a);
      dy = -Math.cos(a);
      args.shift();
    } else if (first.startsWith('to ')) {
      const sx = first.includes('right') ? 1 : first.includes('left') ? -1 : 0;
      const sy = first.includes('bottom') ? 1 : first.includes('top') ? -1 : 0;
      // Corners: the line is perpendicular to the box's other diagonal.
      if (sx && sy) {
        const n = Math.hypot(h, w);
        dx = (sx * h) / n;
        dy = (sy * w) / n;
      } else {
        dx = sx;
        dy = sy;
      }
      args.shift();
    }
    if (args[0]?.startsWith('in ')) args.shift(); // interpolation space: not modelled
    const len = Math.abs(w * dx) + Math.abs(h * dy);
    const cx = x + w / 2;
    const cy = y + h / 2;
    const g = ctx.createLinearGradient(cx - (dx * len) / 2, cy - (dy * len) / 2, cx + (dx * len) / 2, cy + (dy * len) / 2);
    return { fill: addStops(g, stopsOf(args, len)) };
  }
  if (layer.kind === 'radial') {
    let shape = 'ellipse';
    let size = 'farthest-corner';
    let at = '50% 50%';
    const head = args[0];
    if (!/^(rgb|rgba|hsl|hsla|color|oklch|oklab|lab|lch|#|transparent|currentcolor)/i.test(head)) {
      args.shift();
      const [before, after] = head.split(/\bat\b/);
      if (after) at = after.trim();
      const words = before.trim().split(/\s+/).filter(Boolean);
      const sizes = [];
      for (const w0 of words) {
        if (w0 === 'circle' || w0 === 'ellipse') shape = w0;
        else if (/^(closest|farthest)-(side|corner)$/.test(w0)) size = w0;
        else sizes.push(w0);
      }
      if (sizes.length === 1 && !sizes[0].endsWith('%')) shape = words.includes('ellipse') ? 'ellipse' : 'circle';
      if (sizes.length) size = sizes;
    }
    const [px0, py0] = posOf(at, w, h);
    const left = px0;
    const right = w - px0;
    const top = py0;
    const bottom = h - py0;
    let rx;
    let ry;
    if (Array.isArray(size)) {
      rx = size[0].endsWith('%') ? (parseFloat(size[0]) / 100) * w : px(size[0]);
      ry = size[1] ? (size[1].endsWith('%') ? (parseFloat(size[1]) / 100) * h : px(size[1])) : rx;
    } else {
      const sideX = size.startsWith('closest') ? Math.min(left, right) : Math.max(left, right);
      const sideY = size.startsWith('closest') ? Math.min(top, bottom) : Math.max(top, bottom);
      if (shape === 'circle') {
        rx = ry = size.endsWith('side') ? (size.startsWith('closest') ? Math.min(sideX, sideY) : Math.max(sideX, sideY)) : Math.hypot(sideX, sideY);
      } else if (size.endsWith('side')) {
        rx = sideX;
        ry = sideY;
      } else {
        rx = sideX * Math.SQRT2;
        ry = sideY * Math.SQRT2;
      }
    }
    rx = Math.max(rx, 0.01);
    ry = Math.max(ry, 0.01);
    // A circle gradient of radius rx, squashed to ry vertically.
    const k = ry / rx;
    const cx = x + px0;
    const cy = y + py0;
    const g = ctx.createRadialGradient(cx, cy / k, 0, cx, cy / k, rx);
    return { fill: addStops(g, stopsOf(args, rx)), matrix: k !== 1 ? [1, 0, 0, k, 0, 0] : null };
  }
  if (layer.kind === 'conic' && ctx.createConicGradient) {
    let from = 0;
    let at = '50% 50%';
    const head = args[0];
    if (/^(from|at)\b/.test(head)) {
      args.shift();
      const fm = /from\s+(-?[\d.]+)(deg|turn|rad)/.exec(head);
      if (fm) from = fm[2] === 'turn' ? parseFloat(fm[1]) * 2 * Math.PI : fm[2] === 'rad' ? parseFloat(fm[1]) : (parseFloat(fm[1]) * Math.PI) / 180;
      const am = /at\s+(.*)$/.exec(head);
      if (am) at = am[1];
    }
    const [cx, cy] = posOf(at, w, h);
    // CSS starts at 12 o'clock, canvas at 3 o'clock.
    const g = ctx.createConicGradient(from - Math.PI / 2, x + cx, y + cy);
    return { fill: addStops(g, stopsOf(args, 0, 'deg')) };
  }
  return null;
}

/** Where a background image of natural size iw x ih lands in a box of w x h: [x, y, dw, dh]. */
export function bgPlacement(size, position, iw, ih, w, h) {
  let dw = iw;
  let dh = ih;
  if (size === 'cover' || size === 'contain') {
    const s = size === 'cover' ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih);
    dw = iw * s;
    dh = ih * s;
  } else if (size && size !== 'auto' && size !== 'auto auto') {
    const [a, b = 'auto'] = size.split(/\s+/);
    const len = (s, total) => (s.endsWith('%') ? (parseFloat(s) / 100) * total : px(s));
    if (a !== 'auto') dw = len(a, w);
    if (b !== 'auto') dh = len(b, h);
    if (a === 'auto' && b !== 'auto') dw = (iw * dh) / ih;
    if (b === 'auto' && a !== 'auto') dh = (ih * dw) / iw;
  }
  // background-position: a % places the image's same point on the box's same point.
  const words = { left: '0%', center: '50%', right: '100%', top: '0%', bottom: '100%' };
  let [a = '0%', b = '0%'] = position.trim().split(/\s+/);
  a = words[a] || a;
  b = words[b] || b;
  const off = (s, free) => (s.endsWith('%') ? (parseFloat(s) / 100) * free : px(s));
  return [off(a, w - dw), off(b, h - dh), dw, dh];
}

/** object-fit / object-position: where content of iw x ih lands in a box of w x h: [x, y, dw, dh]. */
export function fitPlacement(fit, position, iw, ih, w, h) {
  let dw = w;
  let dh = h;
  if (fit === 'contain' || fit === 'cover' || fit === 'scale-down' || fit === 'none') {
    let s = fit === 'cover' ? Math.max(w / iw, h / ih) : fit === 'none' ? 1 : Math.min(w / iw, h / ih);
    if (fit === 'scale-down') s = Math.min(1, s);
    dw = iw * s;
    dh = ih * s;
  }
  const [ox, oy] = (() => {
    const words = { left: '0%', center: '50%', right: '100%', top: '0%', bottom: '100%' };
    let [a = '50%', b = '50%'] = (position || '50% 50%').trim().split(/\s+/);
    a = words[a] || a;
    b = words[b] || b;
    const off = (s, free) => (s.endsWith('%') ? (parseFloat(s) / 100) * free : px(s));
    return [off(a, w - dw), off(b, h - dh)];
  })();
  return [ox, oy, dw, dh];
}
