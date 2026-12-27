/**
 * =============================================================================
 * capture/paint.js — paints display-list items (walker.js) into a 2D canvas
 * =============================================================================
 * createPainter({ onAsset }) -> painter
 *   painter.paint(ctx, items, ox, oy, scale)
 *       draws the items with the viewport point (ox, oy) at the context's
 *       origin. `scale` = device px per CSS px of the context (canvas shadows
 *       ignore the transform, so they are scaled by hand).
 *   painter.drawable(item) -> the image / video / canvas to draw, or null
 *       (not loaded yet, or one that would taint the canvas).
 *
 * Nothing drawn here ever taints the canvas (it has to stay readable and
 * uploadable to WebGL): images from other origins are re-requested with CORS
 * and left out when their server refuses; cross-origin video without CORS is
 * left out and counted (stats.tainted).
 * Images and inline SVG load asynchronously: onAsset() is called when one
 * arrives, so the owner can capture again.
 * =============================================================================
 */
import { bgPlacement, boxPath, fitPlacement, gradientFill, insetRadii, parseLayer, shadowsOf, splitTop, transformText } from './css.js';

const sameOrigin = (url) => {
  if (!url) return false;
  if (url.startsWith('data:') || url.startsWith('blob:')) return true;
  try {
    return new URL(url, location.href).origin === location.origin;
  } catch {
    return false;
  }
};

// --- CSS filter fallback (Safari's canvas ignores ctx.filter) ---------------------------------
let filterWorks = null;
function canvasFilterWorks() {
  if (filterWorks !== null) return filterWorks;
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.filter = 'grayscale(1)';
    x.fillStyle = '#f00';
    x.fillRect(0, 0, 1, 1);
    const d = x.getImageData(0, 0, 1, 1).data;
    filterWorks = Math.abs(d[0] - d[1]) < 20;
  } catch {
    filterWorks = false;
  }
  return filterWorks;
}

/** A CSS filter's colour functions as one 4x5 colour matrix (null when there are none), and its blur radius. */
function filterMatrix(filter) {
  const I = () => [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];
  const mul = (a, b) => {
    // a after b (both 4x5, as 5x5 with an implicit last row 0 0 0 0 1)
    const out = new Array(20);
    for (let r = 0; r < 4; r++)
      for (let c = 0; c < 5; c++) {
        let v = c === 4 ? a[r * 5 + 4] : 0;
        for (let k = 0; k < 4; k++) v += a[r * 5 + k] * b[k * 5 + c];
        out[r * 5 + c] = v;
      }
    return out;
  };
  let m = null;
  let blur = 0;
  const amount = (v, pct) => (v === undefined || v === '' ? 1 : v.endsWith('%') ? parseFloat(v) / 100 : parseFloat(v) * (pct ? 1 : 1));
  for (const f of filter.matchAll(/([a-z-]+)\(([^)]*)\)/g)) {
    const [, name, arg] = f;
    let k = null;
    const a = amount(arg.trim());
    if (name === 'blur') {
      blur = parseFloat(arg) || 0;
      continue;
    }
    if (name === 'grayscale' || name === 'saturate') {
      const s = name === 'saturate' ? a : 1 - Math.min(1, a);
      k = [0.2126 + 0.7874 * s, 0.7152 - 0.7152 * s, 0.0722 - 0.0722 * s, 0, 0, 0.2126 - 0.2126 * s, 0.7152 + 0.2848 * s, 0.0722 - 0.0722 * s, 0, 0, 0.2126 - 0.2126 * s, 0.7152 - 0.7152 * s, 0.0722 + 0.9278 * s, 0, 0, 0, 0, 0, 1, 0];
    } else if (name === 'sepia') {
      const t = 1 - Math.min(1, a);
      k = [0.393 + 0.607 * t, 0.769 - 0.769 * t, 0.189 - 0.189 * t, 0, 0, 0.349 - 0.349 * t, 0.686 + 0.314 * t, 0.168 - 0.168 * t, 0, 0, 0.272 - 0.272 * t, 0.534 - 0.534 * t, 0.131 + 0.869 * t, 0, 0, 0, 0, 0, 1, 0];
    } else if (name === 'hue-rotate') {
      const deg = /turn/.test(arg) ? parseFloat(arg) * 360 : /rad/.test(arg) ? (parseFloat(arg) * 180) / Math.PI : parseFloat(arg) || 0;
      const r = (deg * Math.PI) / 180;
      const c = Math.cos(r);
      const sn = Math.sin(r);
      k = [0.213 + c * 0.787 - sn * 0.213, 0.715 - c * 0.715 - sn * 0.715, 0.072 - c * 0.072 + sn * 0.928, 0, 0, 0.213 - c * 0.213 + sn * 0.143, 0.715 + c * 0.285 + sn * 0.14, 0.072 - c * 0.072 - sn * 0.283, 0, 0, 0.213 - c * 0.213 - sn * 0.787, 0.715 - c * 0.715 + sn * 0.715, 0.072 + c * 0.928 + sn * 0.072, 0, 0, 0, 0, 0, 1, 0];
    } else if (name === 'brightness') k = [a, 0, 0, 0, 0, 0, a, 0, 0, 0, 0, 0, a, 0, 0, 0, 0, 0, 1, 0];
    else if (name === 'contrast') {
      const o = 0.5 - 0.5 * a;
      k = [a, 0, 0, 0, o, 0, a, 0, 0, o, 0, 0, a, 0, o, 0, 0, 0, 1, 0];
    } else if (name === 'invert') {
      const v = Math.min(1, a);
      k = [1 - 2 * v, 0, 0, 0, v, 0, 1 - 2 * v, 0, 0, v, 0, 0, 1 - 2 * v, 0, v, 0, 0, 0, 1, 0];
    } else if (name === 'opacity') k = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, Math.min(1, a), 0];
    if (k) m = mul(k, m || I());
  }
  return { m, blur };
}

/** Applies a CSS filter to a canvas in place, on the CPU (colour matrix on unpremultiplied pixels; blur by down / up scaling). */
function filterCanvas(canvas, filter, scale) {
  const { m, blur } = filterMatrix(filter);
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d');
  if (m) {
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3];
      if (!a) continue;
      const r = d[i] / 255;
      const g = d[i + 1] / 255;
      const b = d[i + 2] / 255;
      const A = a / 255;
      d[i] = 255 * (m[0] * r + m[1] * g + m[2] * b + m[3] * A + m[4]);
      d[i + 1] = 255 * (m[5] * r + m[6] * g + m[7] * b + m[8] * A + m[9]);
      d[i + 2] = 255 * (m[10] * r + m[11] * g + m[12] * b + m[13] * A + m[14]);
      d[i + 3] = 255 * (m[15] * r + m[16] * g + m[17] * b + m[18] * A + m[19]);
    }
    ctx.putImageData(img, 0, 0);
  }
  if (blur > 0) {
    const k = Math.max(1, blur * scale * 1.5);
    const t = document.createElement('canvas');
    t.width = Math.max(1, Math.round(w / k));
    t.height = Math.max(1, Math.round(h / k));
    const tc = t.getContext('2d');
    tc.imageSmoothingQuality = 'high';
    tc.drawImage(canvas, 0, 0, t.width, t.height);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(t, 0, 0, w, h);
    ctx.restore();
  }
}

export function createPainter({ onAsset = () => {} } = {}) {
  const images = new Map(); // url -> { img, state }
  const svgs = new Map(); // markup -> { img, state, used }
  const metrics = new Map(); // font -> [ascent, descent]
  const stats = { tainted: 0, pending: 0 };
  let range = null;

  function image(url) {
    let e = images.get(url);
    if (!e) {
      const img = new Image();
      e = { img, state: 'loading' };
      images.set(url, e);
      if (!sameOrigin(url)) img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.onload = () => {
        e.state = 'ok';
        onAsset(url);
      };
      img.onerror = () => {
        e.state = 'fail';
      };
      img.src = url;
    }
    if (e.state === 'loading') stats.pending++;
    return e.state === 'ok' ? e.img : null;
  }

  /** What to draw for a media item (null = nothing yet / not allowed). */
  function drawable(it) {
    const el = it.el;
    if (it.kind === 'image') {
      const src = el.currentSrc || el.src;
      if (!src) return null;
      if (el.complete && el.naturalWidth && (sameOrigin(src) || el.crossOrigin !== null)) return el;
      return image(src); // a CORS copy (left out if its server refuses)
    }
    if (it.kind === 'video') {
      if (el.readyState < 2 || !el.videoWidth) return null;
      if (el.srcObject || sameOrigin(el.currentSrc || el.src) || el.crossOrigin !== null) return el;
      stats.tainted++;
      return null;
    }
    if (it.kind === 'canvas') return el.width && el.height ? el : null;
    return null;
  }

  function svgImage(it) {
    // The SVG as a picture of itself: serialized with its colour, cached by its markup.
    const el = it.el;
    const clone = el.cloneNode(true);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(it.w));
    clone.setAttribute('height', String(it.h));
    clone.style.color = it.color;
    const markup = new XMLSerializer().serializeToString(clone);
    let e = svgs.get(markup);
    if (!e) {
      const img = new Image();
      e = { img, state: 'loading' };
      svgs.set(markup, e);
      img.onload = () => {
        e.state = 'ok';
        onAsset('svg');
      };
      img.onerror = () => {
        e.state = 'fail';
      };
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
      if (svgs.size > 300) svgs.delete(svgs.keys().next().value);
    }
    return e.state === 'ok' ? e.img : null;
  }

  function metricsOf(ctx, font) {
    let m = metrics.get(font);
    if (!m) {
      const t = ctx.measureText('Hgy');
      const asc = t.fontBoundingBoxAscent ?? t.actualBoundingBoxAscent ?? parseFloat(font.match(/([\d.]+)px/)?.[1] || 16) * 0.8;
      const desc = t.fontBoundingBoxDescent ?? t.actualBoundingBoxDescent ?? parseFloat(font.match(/([\d.]+)px/)?.[1] || 16) * 0.2;
      metrics.set(font, (m = [asc, desc]));
    }
    return m;
  }

  // --- Items --------------------------------------------------------------------------------

  function paintBox(ctx, it, ox, oy, scale) {
    const x = it.x - ox;
    const y = it.y - oy;
    const { w, h, radii } = it;
    for (let i = it.shadows.length - 1; i >= 0; i--) {
      const s = it.shadows[i];
      if (s.inset) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(-1e5, -1e5, 2e5, 2e5);
      boxPath(ctx, x, y, w, h, radii);
      ctx.clip('evenodd');
      ctx.shadowColor = s.color;
      ctx.shadowBlur = s.blur * scale;
      ctx.shadowOffsetX = s.x * scale;
      ctx.shadowOffsetY = s.y * scale;
      ctx.fillStyle = '#000';
      ctx.beginPath();
      boxPath(ctx, x - s.spread, y - s.spread, w + 2 * s.spread, h + 2 * s.spread, radii);
      ctx.fill();
      ctx.restore();
    }
    const [bt, br, bb, bl] = it.bw;
    if ((it.bg || it.layers) && !it.noBg) {
      ctx.save();
      // background-clip
      const pad = it.bgClip === 'padding-box' || it.bgClip === 'content-box';
      ctx.beginPath();
      if (pad) boxPath(ctx, x + bl, y + bt, w - bl - br, h - bt - bb, insetRadii(radii, bt, br, bb, bl));
      else boxPath(ctx, x, y, w, h, radii);
      ctx.clip();
      if (it.bg) {
        ctx.fillStyle = it.bg;
        ctx.fillRect(x, y, w, h);
      }
      if (it.layers) paintLayers(ctx, it, x, y, w, h);
      ctx.restore();
    }
    // Inset shadows: inside the padding box, a frame around it casts its shadow inwards.
    for (let i = it.shadows.length - 1; i >= 0; i--) {
      const s = it.shadows[i];
      if (!s.inset) continue;
      const px0 = x + bl;
      const py0 = y + bt;
      const pw = w - bl - br;
      const ph = h - bt - bb;
      const pr = insetRadii(radii, bt, br, bb, bl);
      ctx.save();
      ctx.beginPath();
      boxPath(ctx, px0, py0, pw, ph, pr);
      ctx.clip();
      // The frame itself is drawn far off to the side; only its shadow, moved back, lands in the box.
      const OFF = 1e4;
      const T = ctx.getTransform();
      ctx.shadowColor = s.color;
      ctx.shadowBlur = s.blur * scale;
      ctx.shadowOffsetX = s.x * scale + T.a * OFF;
      ctx.shadowOffsetY = s.y * scale + T.b * OFF;
      ctx.translate(-OFF, 0);
      ctx.fillStyle = '#000';
      ctx.beginPath();
      const big = Math.max(pw, ph) + s.blur * 2 + Math.abs(s.x) + Math.abs(s.y) + 50;
      ctx.rect(px0 - big, py0 - big, pw + 2 * big, ph + 2 * big);
      const sr = pr ? pr.map(([a, b]) => [Math.max(0, a - s.spread), Math.max(0, b - s.spread)]) : null;
      boxPath(ctx, px0 + s.spread, py0 + s.spread, Math.max(0, pw - 2 * s.spread), Math.max(0, ph - 2 * s.spread), sr);
      ctx.fill('evenodd');
      ctx.restore();
    }
    if (it.border) paintBorder(ctx, it, x, y, w, h);
    if (it.outline) {
      const o = it.outline;
      const g = o.off + o.w / 2;
      ctx.save();
      ctx.lineWidth = o.w;
      ctx.strokeStyle = o.c;
      if (o.s === 'dashed') ctx.setLineDash([o.w * 3, o.w * 2]);
      else if (o.s === 'dotted') ctx.setLineDash([o.w, o.w]);
      ctx.beginPath();
      boxPath(ctx, x - g, y - g, w + 2 * g, h + 2 * g, radii ? radii.map(([a, b]) => [a + g, b + g]) : null);
      ctx.stroke();
      ctx.restore();
    }
  }

  function paintLayers(ctx, it, x, y, w, h) {
    const L = it.layers;
    const list = splitTop(L.img);
    const sizes = splitTop(L.size);
    const positions = splitTop(L.position);
    const repeats = splitTop(L.repeat);
    const [bt, br, bb, bl] = it.bw;
    // background-origin (padding-box by default)
    const border = L.origin === 'border-box';
    const ax = border ? x : x + bl;
    const ay = border ? y : y + bt;
    const aw = border ? w : w - bl - br;
    const ah = border ? h : h - bt - bb;
    for (let i = list.length - 1; i >= 0; i--) {
      const layer = parseLayer(list[i]);
      if (!layer) continue;
      const size = sizes[i % sizes.length] || 'auto';
      const position = positions[i % positions.length] || '0% 0%';
      let repeat = repeats[i % repeats.length] || 'repeat';
      repeat = repeat.replace(/\b(space|round)\b/g, 'repeat');
      if (repeat === 'repeat repeat') repeat = 'repeat';
      if (repeat === 'no-repeat no-repeat') repeat = 'no-repeat';
      if (repeat === 'repeat no-repeat') repeat = 'repeat-x';
      if (repeat === 'no-repeat repeat') repeat = 'repeat-y';
      if (layer.kind === 'url') {
        const img = image(new URL(layer.url, location.href).href);
        if (!img) continue;
        const iw = img.naturalWidth || img.width;
        const ih = img.naturalHeight || img.height;
        if (!iw || !ih) continue;
        const [px0, py0, dw, dh] = bgPlacement(size, position, iw, ih, aw, ah);
        if (repeat === 'no-repeat') ctx.drawImage(img, ax + px0, ay + py0, dw, dh);
        else fillPattern(ctx, img, repeat, ax + px0, ay + py0, dw / iw, dh / ih, x, y, w, h);
        continue;
      }
      const tiled = size !== 'auto' && size !== 'auto auto';
      if (!tiled) {
        const g = gradientFill(ctx, layer, ax, ay, aw, ah);
        if (!g?.fill) continue;
        ctx.save();
        ctx.fillStyle = g.fill;
        if (g.matrix) {
          ctx.transform(...g.matrix);
          ctx.fillRect(x, y / g.matrix[3], w, h / g.matrix[3]);
        } else ctx.fillRect(x, y, w, h);
        ctx.restore();
        continue;
      }
      // A gradient tile (background-size): drawn once into its own canvas, then repeated.
      const [px0, py0, tw, th] = bgPlacement(size, position, aw, ah, aw, ah);
      if (tw < 0.5 || th < 0.5) continue;
      const k = 2; // tile resolution: 2 px per CSS px
      const tile = document.createElement('canvas');
      tile.width = Math.max(1, Math.ceil(tw * k));
      tile.height = Math.max(1, Math.ceil(th * k));
      const tc = tile.getContext('2d');
      tc.scale(k, k);
      const g = gradientFill(tc, layer, 0, 0, tw, th);
      if (!g?.fill) continue;
      tc.fillStyle = g.fill;
      if (g.matrix) {
        tc.transform(...g.matrix);
        tc.fillRect(0, 0, tw, th / g.matrix[3]);
      } else tc.fillRect(0, 0, tw, th);
      if (repeat === 'no-repeat') ctx.drawImage(tile, ax + px0, ay + py0, tw, th);
      else fillPattern(ctx, tile, repeat, ax + px0, ay + py0, tw / tile.width, th / tile.height, x, y, w, h);
    }
  }

  function fillPattern(ctx, src, repeat, tx, ty, sx, sy, x, y, w, h) {
    const p = ctx.createPattern(src, repeat);
    if (!p) return;
    if (p.setTransform) p.setTransform(new DOMMatrix([sx, 0, 0, sy, tx, ty]));
    ctx.fillStyle = p;
    ctx.fillRect(x, y, w, h);
  }

  function paintBorder(ctx, it, x, y, w, h) {
    const { w: bw, c, s } = it.border;
    const [bt, br, bb, bl] = bw;
    const visible = (i) => bw[i] > 0 && s[i] !== 'none' && s[i] !== 'hidden';
    const uniform = bt === br && bt === bb && bt === bl && c.every((v) => v === c[0]) && s.every((v) => v === s[0]);
    ctx.save();
    if (uniform && (s[0] === 'dashed' || s[0] === 'dotted')) {
      ctx.lineWidth = bt;
      ctx.strokeStyle = c[0];
      ctx.setLineDash(s[0] === 'dotted' ? [bt, bt] : [bt * 3, bt * 2]);
      ctx.beginPath();
      const r = it.radii ? it.radii.map(([a, b]) => [Math.max(0, a - bt / 2), Math.max(0, b - bt / 2)]) : null;
      boxPath(ctx, x + bt / 2, y + bt / 2, w - bt, h - bt, r);
      ctx.stroke();
      ctx.restore();
      return;
    }
    // The ring between the border box and the padding box.
    ctx.beginPath();
    boxPath(ctx, x, y, w, h, it.radii);
    boxPath(ctx, x + bl, y + bt, w - bl - br, h - bt - bb, insetRadii(it.radii, bt, br, bb, bl));
    ctx.clip('evenodd');
    if (c.every((v) => v === c[0]) && [0, 1, 2, 3].every((i) => visible(i) || bw[i] === 0)) {
      ctx.fillStyle = c[0];
      ctx.fillRect(x, y, w, h);
    } else {
      // A trapezoid per side, each in its own colour.
      const cx = x + w / 2;
      const cy = y + h / 2;
      const sides = [
        [x, y, x + w, y, cx, cy],
        [x + w, y, x + w, y + h, cx, cy],
        [x + w, y + h, x, y + h, cx, cy],
        [x, y + h, x, y, cx, cy],
      ];
      sides.forEach((p, i) => {
        if (!visible(i)) return;
        ctx.fillStyle = c[i];
        ctx.beginPath();
        ctx.moveTo(p[0], p[1]);
        ctx.lineTo(p[2], p[3]);
        ctx.lineTo(p[4], p[5]);
        ctx.closePath();
        ctx.fill();
      });
    }
    ctx.restore();
  }

  function setTextShadow(ctx, v, scale) {
    const s = shadowsOf(v)[0];
    if (!s) return;
    ctx.shadowColor = s.color;
    ctx.shadowBlur = s.blur * scale;
    ctx.shadowOffsetX = s.x * scale;
    ctx.shadowOffsetY = s.y * scale;
  }

  /** Text: each word drawn where the browser laid it out (Range rects), only on the lines in view. */
  function paintText(ctx, it, ox, oy, scale, area) {
    ctx.font = it.font;
    ctx.fillStyle = it.color;
    ctx.textBaseline = 'alphabetic';
    if ('letterSpacing' in ctx) ctx.letterSpacing = it.ls === 'normal' ? '0px' : it.ls;
    if (it.shadow && it.shadow !== 'none') setTextShadow(ctx, it.shadow, scale);
    const [asc, desc] = metricsOf(ctx, it.font);
    const baseline = (top, height) => top + (height - (asc + desc)) / 2 + asc - oy;
    // Range rects are in the document's px; through a CSS transform they are bounding boxes, so
    // a rect is taken back to draw coords by its centre (and its untransformed height).
    const inv = it.inv;
    const loc = (q) => {
      if (!inv) return q;
      const c = inv.transformPoint({ x: q.left + q.width / 2, y: q.top + q.height / 2 });
      const h = it.lines[0]?.h ?? q.height;
      return { left: c.x - q.width / 2, top: c.y - h / 2, width: q.width, height: h, right: c.x + q.width / 2, bottom: c.y + h / 2 };
    };
    const deco = it.deco;
    const decorate = (x, top, height, width) => {
      if (!deco) return;
      const t = deco.thick && deco.thick !== 'auto' && deco.thick !== 'from-font' ? parseFloat(deco.thick) || 1 : Math.max(1, (it.size || 16) / 14);
      const b = baseline(top, height);
      ctx.save();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = deco.color;
      if (deco.line.includes('underline')) ctx.fillRect(x, b + Math.max(1, desc * 0.35), width, t);
      if (deco.line.includes('line-through')) ctx.fillRect(x, b - asc * 0.32, width, t);
      if (deco.line.includes('overline')) ctx.fillRect(x, b - asc, width, t);
      ctx.restore();
    };
    const node = it.node;
    const data = node.data;
    const pre = /^pre/.test(it.ws) || it.ws === 'break-spaces';
    if (!range || range.startContainer.ownerDocument !== node.ownerDocument) range = node.ownerDocument.createRange();
    // Lines of this item that fall in the area painted.
    const lines = area && !it.M ? it.lines.filter((l) => l.x + l.w > area.x0 && l.x < area.x1 && l.y + l.h > area.y0 && l.y < area.y1) : it.lines;
    if (!lines.length) return;
    if (it.lineCount === 1 && !pre) {
      // One line: the text without its outer spaces, at the box of exactly that text.
      const a = data.search(/\S/);
      const b = data.length - (data.length - data.trimEnd().length);
      range.setStart(node, a);
      range.setEnd(node, b);
      const q = inv ? { ...it.lines[0], left: it.lines[0].x, top: it.lines[0].y, width: it.lines[0].w, height: it.lines[0].h } : range.getBoundingClientRect();
      ctx.fillText(transformText(data.slice(a, b).replace(/\s+/g, ' '), it.tt), q.left - ox, baseline(q.top, q.height));
      decorate(q.left - ox, q.top, q.height, q.width);
      return;
    }
    // Several lines: each line in view is found by two binary searches over character offsets
    // (where it starts, where the next one starts) and drawn as one string at its line box.
    // A line whose canvas width is off from the browser's (justified text, word-spacing) is
    // drawn word by word instead.
    const charTop = (i) => {
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const q = range.getClientRects();
      return q.length ? loc(q[q.length - 1]).top : -Infinity;
    };
    /** First offset in [lo, n) whose character sits at or below y (n when none). */
    const firstAt = (lo, y) => {
      let hi = data.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (charTop(mid) >= y) hi = mid;
        else lo = mid + 1;
      }
      return lo;
    };
    const sorted = [...lines].sort((p, q) => p.y - q.y);
    let from = 0;
    for (const l of sorted) {
      const start = firstAt(from, l.y - l.h * 0.25);
      const end = firstAt(start, l.y + l.h * 0.75);
      from = end;
      let text = data.slice(start, end);
      if (!pre) text = text.replace(/\s+/g, ' ').trim();
      if (!text) continue;
      text = transformText(text, it.tt);
      const y = baseline(l.y, l.h);
      const w = ctx.measureText(text).width;
      if (Math.abs(w - l.w) <= Math.max(2, l.w * 0.015)) {
        ctx.fillText(text, l.x - ox, y);
        decorate(l.x - ox, l.y, l.h, l.w);
        continue;
      }
      // Word by word for this line.
      const re = /\S+/g;
      const chunk = data.slice(start, end);
      for (let m; (m = re.exec(chunk)); ) {
        range.setStart(node, start + m.index);
        range.setEnd(node, start + m.index + m[0].length);
        const q = loc(range.getBoundingClientRect());
        if (area && !inv && (q.right < area.x0 || q.left > area.x1)) continue;
        ctx.fillText(transformText(m[0], it.tt), q.left - ox, baseline(q.top, q.height));
        decorate(q.left - ox, q.top, q.height, q.width);
      }
    }
  }

  function paintValue(ctx, it, ox, oy) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(it.x - ox, it.y - oy, it.w, it.h);
    ctx.clip();
    ctx.font = it.font;
    ctx.fillStyle = it.color;
    const [asc, desc] = metricsOf(ctx, it.font);
    const right = it.align === 'right' || it.align === 'end';
    const center = it.align === 'center';
    ctx.textAlign = right ? 'right' : center ? 'center' : 'left';
    const x = (right ? it.x + it.w : center ? it.x + it.w / 2 : it.x) - ox;
    if (it.multiline) {
      it.text.split('\n').forEach((line, i) => ctx.fillText(line, x, it.y - oy + i * it.lineHeight + (it.lineHeight - (asc + desc)) / 2 + asc));
    } else ctx.fillText(it.text, x, it.y - oy + (it.h - (asc + desc)) / 2 + asc);
    ctx.restore();
  }

  function paintMedia(ctx, it, ox, oy) {
    const d = drawable(it);
    if (!d) return;
    const iw = d.videoWidth || d.naturalWidth || d.width;
    const ih = d.videoHeight || d.naturalHeight || d.height;
    if (!iw || !ih || it.w < 1 || it.h < 1) return;
    const [fx, fy, dw, dh] = fitPlacement(it.fit, it.opos, iw, ih, it.w, it.h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(it.x - ox, it.y - oy, it.w, it.h);
    ctx.clip();
    if (it.radii) {
      ctx.beginPath();
      boxPath(ctx, it.box.x - ox, it.box.y - oy, it.box.w, it.box.h, it.radii);
      ctx.clip();
    }
    ctx.drawImage(d, it.x - ox + fx, it.y - oy + fy, dw, dh);
    ctx.restore();
  }

  /** Applies one clip (in its own draw space: matrix M, or plain screen px). */
  function applyClip(ctx, c, ox, oy) {
    const T = ctx.getTransform();
    ctx.beginPath();
    if (c.M) {
      ctx.translate(-ox, -oy);
      ctx.transform(c.M.a, c.M.b, c.M.c, c.M.d, c.M.e, c.M.f);
      if (c.shape) {
        ctx.translate(c.x, c.y);
        ctx.clip(c.shape, c.rule || 'nonzero');
      } else {
        boxPath(ctx, c.x, c.y, c.w, c.h, c.r);
        ctx.clip();
      }
    } else if (c.shape) {
      ctx.translate(c.x - ox, c.y - oy);
      ctx.clip(c.shape, c.rule || 'nonzero');
    } else {
      boxPath(ctx, c.x - ox, c.y - oy, c.w, c.h, c.r);
      ctx.clip();
    }
    ctx.setTransform(T);
  }

  // Group canvases (mask, filter, blend, background-clip: text), reused between paints.
  const pool = [];
  const takeCanvas = (w, h) => {
    const c = pool.pop() || document.createElement('canvas');
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    } else c.getContext('2d').clearRect(0, 0, w, h);
    return c;
  };

  function paintOne(ctx, it, ox, oy, scale, area) {
    switch (it.t) {
      case 'fill':
        ctx.fillStyle = it.color;
        if (it.w >= 1e5 && area) ctx.fillRect(area.x0 - ox, area.y0 - oy, area.x1 - area.x0, area.y1 - area.y0);
        else ctx.fillRect(it.x - ox, it.y - oy, it.w, it.h);
        break;
      case 'box':
        paintBox(ctx, it, ox, oy, scale);
        break;
      case 'text':
        paintText(ctx, it, ox, oy, scale, area);
        break;
      case 'value':
        paintValue(ctx, it, ox, oy);
        break;
      case 'media':
        paintMedia(ctx, it, ox, oy);
        break;
      case 'svg': {
        const img = svgImage(it);
        if (img) ctx.drawImage(img, it.x - ox, it.y - oy, it.w, it.h);
        break;
      }
      case 'pseudoimg': {
        const img = image(it.url);
        if (img) ctx.drawImage(img, it.x - ox, it.y - oy, it.w, it.h);
        break;
      }
      default:
        break; // 'opaque': nothing can be read from it
    }
  }

  /** What a group does when it closes: mask it, recolour it (background-clip: text). Runs on the group's canvas. */
  function closeGroup(gctx, end, ox, oy, scale) {
    if (end.bgText) {
      gctx.save();
      gctx.globalCompositeOperation = 'source-in';
      withItem(gctx, end.bgText, ox, oy, (c, x0, y0) => paintBox(c, { ...end.bgText, shadows: [], border: null, outline: null }, x0, y0, scale));
      gctx.restore();
    }
    if (end.mask) {
      gctx.save();
      gctx.globalCompositeOperation = 'destination-in';
      withItem(gctx, end, ox, oy, (c, x0, y0) => paintLayers(c, { layers: end.mask, bw: [0, 0, 0, 0] }, end.x - x0, end.y - y0, end.w, end.h));
      gctx.restore();
    }
  }

  /** Runs fn(ctx, ox, oy) with the item's clips, opacity and transform applied. */
  function withItem(ctx, it, ox, oy, fn) {
    ctx.save();
    if (it.alpha < 1) ctx.globalAlpha *= it.alpha;
    for (const c of it.clips) applyClip(ctx, c, ox, oy);
    if (it.M) {
      ctx.translate(-ox, -oy);
      ctx.transform(it.M.a, it.M.b, it.M.c, it.M.d, it.M.e, it.M.f);
      fn(ctx, 0, 0);
    } else fn(ctx, ox, oy);
    ctx.restore();
  }

  /**
   * Paints `items` with viewport point (ox, oy) at the context's origin.
   * `area` (viewport px {x0, y0, x1, y1}) limits text work to what shows there.
   */
  function paint(ctx, items, ox, oy, scale = 1, area = null) {
    stats.pending = 0;
    const stack = [];
    let cur = ctx;
    for (const it of items) {
      if (it.t === 'begin') {
        const c = takeCanvas(cur.canvas.width, cur.canvas.height);
        const g = c.getContext('2d');
        g.setTransform(cur.getTransform());
        stack.push({ ctx: cur, canvas: c });
        cur = g;
        continue;
      }
      if (it.t === 'end') {
        const top = stack.pop();
        if (!top) continue;
        closeGroup(cur, it, ox, oy, scale);
        const parent = top.ctx;
        parent.save();
        parent.setTransform(1, 0, 0, 1, 0, 0);
        if (it.filter) {
          if (canvasFilterWorks()) parent.filter = it.filter.replace(/(-?[\d.]+)px/g, (m, n) => `${parseFloat(n) * scale}px`);
          else filterCanvas(top.canvas, it.filter, scale);
        }
        if (it.blend) parent.globalCompositeOperation = it.blend;
        if (it.alpha < 1) parent.globalAlpha = 1; // (each item inside already carried its opacity)
        parent.drawImage(top.canvas, 0, 0);
        parent.restore();
        pool.push(top.canvas);
        cur = parent;
        continue;
      }
      withItem(cur, it, ox, oy, (c, x0, y0) => paintOne(c, it, x0, y0, scale, it.M ? null : area));
    }
    // (a group left open by a cut display list is flattened onto its parent)
    while (stack.length) {
      const top = stack.pop();
      top.ctx.save();
      top.ctx.setTransform(1, 0, 0, 1, 0, 0);
      top.ctx.drawImage(top.canvas, 0, 0);
      top.ctx.restore();
      pool.push(top.canvas);
    }
  }

  return { paint, paintMedia, drawable, stats };
}
