/**
 * =============================================================================
 * capture/walker.js — one walk of the DOM for every capture area at once
 * =============================================================================
 * Walks the tree with a TreeWalker (standard DOM Traversal: every browser) and
 * returns a DISPLAY LIST: what paints inside the areas, in CSS paint order,
 * each item tagged with what kind of content it is.
 *
 * What makes it cheap and selective:
 *   - The TreeWalker's filter rejects whole subtrees before they are visited:
 *     the capture targets themselves (glass never sees itself), anything
 *     matching the ignore selector, <script>/<style>/<head>…
 *   - Area culling: an element whose box misses every area is skipped without
 *     reading its style when it has no element children, and its whole
 *     subtree is skipped when it clips its overflow. Text is measured (Range)
 *     only inside boxes that hit an area.
 *   - Only items that intersect an area are emitted.
 *
 * Paint order: stacking contexts as CSS 2.1 Appendix E, simplified: a
 * context's own box, its negative z-index children, its in-flow content (tree
 * order), its positioned z-index auto / 0 children (tree order), then its
 * positive z-index children.
 *
 * Coordinates. Every item has DRAW coordinates (x, y, w, h, and lines / box /
 * clips) and an optional matrix M that maps them to the screen:
 *   - plain content: draw coords = screen px, M = null;
 *   - inside a CSS transform (rotate / scale / skew / translate, and the
 *     individual translate / rotate / scale properties): draw coords are the
 *     element's UNtransformed box, M = the transform chain, so rotated and
 *     skewed content paints exactly (its screen bounding box is only used
 *     for culling: qx, qy, qw, qh);
 *   - inside a same-origin <iframe>: draw coords are the frame's own
 *     viewport px, M places the frame on the page.
 *
 * Groups ({ t: 'begin' } … { t: 'end' }): content that has to be painted
 * apart and then composited — mask-image, filter, mix-blend-mode and
 * background-clip: text.
 *
 * Also: ::before / ::after (boxes, text, url() images; absolutely positioned
 * ones exactly, in-flow ones at the start / end of their element's content),
 * clip-path basic shapes (inset / circle / ellipse / polygon / path), text
 * decorations, outlines, inset shadows (paint.js), open shadow roots and
 * slots.
 *
 * Item kinds (item.kind): 'html', 'image', 'video', 'canvas', 'iframe'
 * (a frame that can't be read: cross-origin, embeds).
 * =============================================================================
 */
import { fontOf, isClear, px, radiiOf, shadowsOf, insetRadii, splitTop } from './css.js';

const SKIP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'HEAD', 'NOSCRIPT', 'LINK', 'META', 'TITLE', 'SOURCE', 'TRACK', 'DATALIST', 'OPTION', 'OPTGROUP', 'PARAM', 'AREA', 'MAP', 'BASE']);
const OPAQUE = new Set(['IFRAME', 'EMBED', 'OBJECT', 'FRAME', 'PORTAL', 'FENCEDFRAME']);
const TEXT_INPUTS = new Set(['text', 'search', 'email', 'url', 'tel', 'number', 'password', '']);
const BLENDS = { normal: 'source-over', 'plus-lighter': 'lighter' };

const newContext = () => ({ self: [], flow: [], neg: [], zero: [], pos: [], after: [], order: 0 });

function flatten(sc, out) {
  for (const it of sc.self) out.push(it);
  sc.neg.sort((a, b) => a.z - b.z || a.order - b.order);
  for (const e of sc.neg) flatten(e.sc, out);
  for (const it of sc.flow) out.push(it);
  for (const e of sc.zero) flatten(e.sc, out);
  sc.pos.sort((a, b) => a.z - b.z || a.order - b.order);
  for (const e of sc.pos) flatten(e.sc, out);
  for (const it of sc.after) out.push(it);
}

const clipsOverflow = (cs) =>
  (cs.overflowX !== 'visible' && cs.overflowY !== 'visible') || /\b(paint|strict|content)\b/.test(cs.contain || '') || (cs.clipPath && cs.clipPath !== 'none');

const gcs = (el, pseudo) => (el.ownerDocument.defaultView || window).getComputedStyle(el, pseudo);

/** A rectangle's screen bounding box under M (or the rectangle itself). */
function bboxOf(M, x, y, w, h) {
  if (!M) return [x, y, w, h];
  const pts = [M.transformPoint({ x, y }), M.transformPoint({ x: x + w, y }), M.transformPoint({ x, y: y + h }), M.transformPoint({ x: x + w, y: y + h })];
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  return [x0, y0, Math.max(...xs) - x0, Math.max(...ys) - y0];
}

/** The untransformed size of a box whose screen bounding box is W x H under the linear part of m. */
function solveSize(m, W, H) {
  const a = Math.abs(m.a);
  const b = Math.abs(m.b);
  const c = Math.abs(m.c);
  const d = Math.abs(m.d);
  const det = a * d - c * b;
  if (Math.abs(det) < 1e-3) return [W / Math.max(a + c, 1e-3), H / Math.max(b + d, 1e-3)];
  return [Math.max(0, (W * d - c * H) / det), Math.max(0, (a * H - b * W) / det)];
}

/** The element's own CSS transform as one 2D matrix: translate · rotate · scale · transform. */
function transformOf(cs, w, h) {
  const t = cs.transform;
  const tr = cs.translate;
  const ro = cs.rotate;
  const sc = cs.scale;
  const none = (v) => !v || v === 'none';
  if (none(t) && none(tr) && none(ro) && none(sc)) return null;
  let m = new DOMMatrix();
  if (!none(tr)) {
    const [a = '0px', b = '0px'] = tr.split(/\s+/);
    const len = (s, size) => (s.endsWith('%') ? (parseFloat(s) / 100) * size : px(s));
    m = m.translate(len(a, w), len(b, h));
  }
  if (!none(ro)) {
    const deg = /(-?[\d.]+)(deg|turn|rad|grad)/.exec(ro);
    if (deg) {
      const v = parseFloat(deg[1]);
      m = m.rotate(deg[2] === 'turn' ? v * 360 : deg[2] === 'rad' ? (v * 180) / Math.PI : deg[2] === 'grad' ? v * 0.9 : v);
    }
  }
  if (!none(sc)) {
    const [a, b = a] = sc.split(/\s+/).map(parseFloat);
    m = m.scale(a, b);
  }
  if (!none(t)) {
    try {
      m = m.multiply(new DOMMatrix(t));
    } catch {
      /* a transform DOMMatrix can't read */
    }
  }
  return m.isIdentity ? null : m;
}

/** clip-path basic shape -> { path: Path2D in box coords } (box = the border box, w x h), or null. */
function clipPathOf(v, w, h) {
  if (!v || v === 'none' || typeof Path2D === 'undefined') return null;
  const len = (s, size) => (s && s.endsWith('%') ? (parseFloat(s) / 100) * size : px(s));
  let m = /^(inset|circle|ellipse|polygon|path)\((.*)\)/s.exec(v.trim());
  if (!m) return null;
  const [, kind, body] = m;
  const p = new Path2D();
  const at = (s) => {
    const words = { left: '0%', center: '50%', right: '100%', top: '0%', bottom: '100%' };
    let [a = '50%', b = '50%'] = (s || '50% 50%').trim().split(/\s+/);
    a = words[a] || a;
    b = words[b] || b;
    return [len(a, w), len(b, h)];
  };
  if (kind === 'inset') {
    const [box, round] = body.split(/\bround\b/);
    const n = box.trim().split(/\s+/);
    const t = len(n[0], h);
    const r = len(n[1] ?? n[0], w);
    const b = len(n[2] ?? n[0], h);
    const l = len(n[3] ?? n[1] ?? n[0], w);
    const rad = round ? Math.min(len(round.trim().split(/\s+/)[0], Math.min(w, h)), (w - l - r) / 2, (h - t - b) / 2) : 0;
    if (p.roundRect && rad > 0) p.roundRect(l, t, w - l - r, h - t - b, rad);
    else p.rect(l, t, w - l - r, h - t - b);
    return { path: p };
  }
  if (kind === 'circle' || kind === 'ellipse') {
    const [size, pos] = body.split(/\bat\b/);
    const [cx, cy] = at(pos);
    const s = size.trim().split(/\s+/).filter(Boolean);
    const side = (k, a, b) => (k === 'farthest-side' ? Math.max(a, b) : Math.min(a, b));
    const rOf = (k, a, b, size2) => (!k || k === 'closest-side' || k === 'farthest-side' ? side(k || 'closest-side', a, b) : len(k, size2));
    if (kind === 'circle') {
      const ref = Math.hypot(w, h) / Math.SQRT2;
      const r = s[0] && !/side/.test(s[0]) ? len(s[0], ref) : s[0] === 'farthest-side' ? Math.max(cx, w - cx, cy, h - cy) : Math.min(cx, w - cx, cy, h - cy);
      p.arc(cx, cy, Math.max(0, r), 0, Math.PI * 2);
    } else {
      const rx = rOf(s[0], cx, w - cx, w);
      const ry = rOf(s[1], cy, h - cy, h);
      p.ellipse(cx, cy, Math.max(0, rx), Math.max(0, ry), 0, 0, Math.PI * 2);
    }
    return { path: p };
  }
  if (kind === 'polygon') {
    const pts = splitTop(body.replace(/^\s*(nonzero|evenodd)\s*,/, ''));
    pts.forEach((pt, i) => {
      const [a, b] = pt.trim().split(/\s+/);
      if (i) p.lineTo(len(a, w), len(b, h));
      else p.moveTo(len(a, w), len(b, h));
    });
    p.closePath();
    return { path: p };
  }
  m = /^\s*(?:(nonzero|evenodd)\s*,\s*)?["'](.*)["']\s*$/s.exec(body);
  if (m) return { path: new Path2D(m[2]), rule: m[1] || 'nonzero' };
  return null;
}

/** ::before / ::after `content` -> { text } | { url } | null. */
function contentOf(c, el) {
  if (!c || c === 'none' || c === 'normal') return null;
  const url = /^url\((['"]?)(.*?)\1\)/.exec(c);
  if (url) return { url: url[2] };
  let text = '';
  const re = /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|attr\(\s*([\w-]+)\s*\)|(open-quote|close-quote)/g;
  for (let m; (m = re.exec(c)); ) {
    if (m[1] != null || m[2] != null) text += (m[1] ?? m[2]).replace(/\\([0-9a-f]{1,6})\s?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/\\(.)/g, '$1');
    else if (m[3]) text += el.getAttribute(m[3]) || '';
    else if (m[4]) text += m[4] === 'open-quote' ? '\u201C' : '\u201D';
  }
  return { text };
}

/**
 * @param {Element} root
 * @param {{x0:number,y0:number,x1:number,y1:number}[]} areas  viewport px
 * @param {object} opt
 * @param {Map<Element,{visible:boolean}>} opt.targets  capture targets (left out, or kept for others when visible)
 * @param {string|null} opt.ignore  selector of subtrees never captured
 * @param {boolean} opt.pageBackground  paint the page (canvas) background first
 * @param {boolean} opt.fast  prune non-clipping subtrees that miss every area (their positioned descendants may be missed)
 */
export function scan(root, areas, opt) {
  const t0 = performance.now();
  const stats = { visited: 0, styled: 0, pruned: 0, texts: 0, items: 0, frames: 0, ms: 0 };
  const scrollers = new Set();
  const media = new Set();
  const { targets, ignore } = opt;

  const hits = (l, t, r, b) => {
    for (const a of areas) if (r > a.x0 && l < a.x1 && b > a.y0 && t < a.y1) return true;
    return false;
  };
  /** Does a rect in the current document's viewport px hit an area (after the frame offset dm)? */
  const hitDoc = (q, st) => {
    if (!st.dm) return hits(q.left, q.top, q.right, q.bottom);
    const [x, y, w, h] = bboxOf(st.dm, q.left, q.top, q.width, q.height);
    return hits(x, y, x + w, y + h);
  };

  const filter = {
    acceptNode(n) {
      if (n.nodeType === 3) return /\S/.test(n.data) ? 1 : 2; // FILTER_ACCEPT : FILTER_REJECT
      if (SKIP.has(n.tagName)) return 2;
      const tg = targets.get(n);
      if (tg && !tg.visible) return 2;
      if (ignore && n.matches(ignore)) return 2;
      return 1;
    },
  };
  const walkers = new Map();
  const walkerFor = (r) => {
    let w = walkers.get(r);
    const doc = r.ownerDocument || r;
    if (!w) walkers.set(r, (w = doc.createTreeWalker(r, 5 /* SHOW_ELEMENT | SHOW_TEXT */, filter)));
    return w;
  };
  /** Calls fn on each child that paints: shadow tree first, slot assignments, else light children. */
  const eachChild = (el, fn) => {
    let from = el;
    let w;
    if (el.shadowRoot) {
      from = el.shadowRoot;
      w = walkerFor(el.shadowRoot);
    } else {
      if (el.tagName === 'SLOT') {
        const assigned = el.assignedNodes({ flatten: true });
        if (assigned.length) {
          for (const n of assigned) if (filter.acceptNode(n) === 1) fn(n);
          return;
        }
      }
      w = walkerFor(el.getRootNode());
    }
    w.currentNode = from;
    for (let c = w.firstChild(); c; ) {
      fn(c);
      w.currentNode = c;
      c = w.nextSibling();
    }
  };

  // Elements with running animations / transitions: what they paint can change without a DOM mutation.
  const animated = new Set();
  try {
    for (const a of document.getAnimations()) if (a.playState === 'running' && a.effect?.target) animated.add(a.effect.target);
  } catch {
    /* no getAnimations */
  }

  const top = newContext();
  const base = { clips: [], alpha: 1, fixed: false, animated: false, owners: null, m: null, inv: null, dm: null, cb: null, deco: null, bgText: false };

  if (opt.pageBackground) {
    const h = getComputedStyle(document.documentElement).backgroundColor;
    const b = document.body ? getComputedStyle(document.body).backgroundColor : 'transparent';
    const color = !isClear(h) ? h : !isClear(b) ? b : opt.pageColor || '#ffffff';
    top.self.push(finish({ t: 'fill', kind: 'html', color, x: -1e5, y: -1e5, w: 2e5, h: 2e5, ...base, M: null, fixed: true }));
  }

  /** The matrix that maps this state's draw coords to the screen. */
  const drawM = (st) => (st.dm && st.m ? st.dm.multiply(st.m) : st.dm || st.m || null);
  function finish(it) {
    const [qx, qy, qw, qh] = it.M ? bboxOf(it.M, it.x, it.y, it.w, it.h) : [it.x, it.y, it.w, it.h];
    it.qx = qx;
    it.qy = qy;
    it.qw = qw;
    it.qh = qh;
    return it;
  }
  const common = (st, el, x, y, w, h, kind) => ({ el, x, y, w, h, kind, M: drawM(st), clips: st.clips, alpha: st.alpha, fixed: st.fixed, animated: st.animated, owners: st.owners });

  /** Draw coords of a rect read in document px (getBoundingClientRect / Range): through the transform chain when there is one. */
  function local(st, q, w0, h0) {
    if (!st.m) return [q.left, q.top, q.width, q.height];
    const c = st.inv.transformPoint({ x: q.left + q.width / 2, y: q.top + q.height / 2 });
    const [w, h] = w0 > 0 && h0 > 0 ? [w0, h0] : solveSize(st.m, q.width, q.height);
    return [c.x - w / 2, c.y - h / 2, w, h];
  }

  /** The element's untransformed border-box size from its computed style (0 when it has none: inline boxes). */
  function sizeOf(cs) {
    let w = px(cs.width);
    let h = px(cs.height);
    if (!w || !h || cs.display === 'inline') return [0, 0];
    if (cs.boxSizing !== 'border-box') {
      w += px(cs.paddingLeft) + px(cs.paddingRight) + px(cs.borderLeftWidth) + px(cs.borderRightWidth);
      h += px(cs.paddingTop) + px(cs.paddingBottom) + px(cs.borderTopWidth) + px(cs.borderBottomWidth);
    }
    return [w, h];
  }

  function textItem(node, pcs, st, lines, lineCount) {
    let color = pcs.color;
    const fill = pcs.webkitTextFillColor;
    if (fill && fill !== color) color = fill;
    if (st.bgText) color = '#000'; // (a mask for background-clip: text)
    else if (isClear(color)) return null;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const l of lines) {
      x0 = Math.min(x0, l.x);
      y0 = Math.min(y0, l.y);
      x1 = Math.max(x1, l.x + l.w);
      y1 = Math.max(y1, l.y + l.h);
    }
    return finish({
      t: 'text',
      ...common(st, node.parentElement, x0, y0, x1 - x0, y1 - y0, 'html'),
      node,
      inv: st.inv,
      lines,
      lineCount,
      font: fontOf(pcs),
      size: px(pcs.fontSize),
      color,
      tt: pcs.textTransform,
      ls: pcs.letterSpacing,
      shadow: pcs.textShadow,
      ws: pcs.whiteSpace,
      deco: st.deco,
    });
  }

  function visitText(node, pcs, list, st) {
    if (pcs.visibility === 'hidden') return;
    const range = node.ownerDocument.createRange();
    range.selectNodeContents(node);
    const rects = range.getClientRects();
    const lines = [];
    for (const q of rects) {
      if (q.width <= 0 || q.height <= 0 || !hitDoc(q, st)) continue;
      const [x, y, w, h] = local(st, q);
      lines.push({ x, y, w, h });
    }
    if (!lines.length) return;
    stats.texts++;
    const it = textItem(node, pcs, st, lines, rects.length);
    if (it) list.push(it);
  }

  function boxItem(el, cs, x, y, w, h, st, extra = {}) {
    const bg = cs.backgroundColor;
    const img = cs.backgroundImage;
    const bw = [px(cs.borderTopWidth), px(cs.borderRightWidth), px(cs.borderBottomWidth), px(cs.borderLeftWidth)];
    const bs = [cs.borderTopStyle, cs.borderRightStyle, cs.borderBottomStyle, cs.borderLeftStyle];
    const bc = [cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftColor];
    const border = bw.some((v, i) => v > 0 && bs[i] !== 'none' && bs[i] !== 'hidden' && !isClear(bc[i])) ? { w: bw, s: bs, c: bc } : null;
    const shadows = shadowsOf(cs.boxShadow, true);
    const hasImg = img && img !== 'none';
    const ow = px(cs.outlineWidth);
    const outline = ow > 0 && cs.outlineStyle !== 'none' && !isClear(cs.outlineColor) ? { w: ow, c: cs.outlineColor, s: cs.outlineStyle, off: px(cs.outlineOffset) } : null;
    if (isClear(bg) && !hasImg && !border && !shadows.length && !outline) return null;
    return finish({
      t: 'box',
      ...common(st, el, x, y, w, h, hasImg && /url\(/.test(img) ? 'image' : 'html'),
      radii: radiiOf(cs, w, h),
      bg: isClear(bg) ? null : bg,
      bgClip: cs.backgroundClip || cs.webkitBackgroundClip,
      layers: hasImg ? { img, size: cs.backgroundSize, position: cs.backgroundPosition, repeat: cs.backgroundRepeat, origin: cs.backgroundOrigin } : null,
      bw,
      border,
      shadows,
      outline,
      ...extra,
    });
  }

  function contentBox(cs, x, y, w, h) {
    const l = px(cs.borderLeftWidth) + px(cs.paddingLeft);
    const t = px(cs.borderTopWidth) + px(cs.paddingTop);
    const rr = px(cs.borderRightWidth) + px(cs.paddingRight);
    const b = px(cs.borderBottomWidth) + px(cs.paddingBottom);
    return { x: x + l, y: y + t, w: Math.max(0, w - l - rr), h: Math.max(0, h - t - b) };
  }
  const paddingBox = (cs, x, y, w, h) => {
    const l = px(cs.borderLeftWidth);
    const t = px(cs.borderTopWidth);
    return { x: x + l, y: y + t, w: w - l - px(cs.borderRightWidth), h: h - t - px(cs.borderBottomWidth) };
  };

  /** ::before / ::after of `el` (its border box in draw coords: x, y, w, h). Returns its items, or null. */
  function pseudo(el, which, cs, bx, st, positioned) {
    let ps;
    try {
      ps = gcs(el, which);
    } catch {
      return null;
    }
    const content = contentOf(ps.content, el);
    if (!content || ps.display === 'none' || ps.visibility === 'hidden') return null;
    const pos = ps.position;
    let w = px(ps.width);
    let h = px(ps.height);
    if (ps.boxSizing !== 'border-box') {
      w += w ? px(ps.paddingLeft) + px(ps.paddingRight) + px(ps.borderLeftWidth) + px(ps.borderRightWidth) : 0;
      h += h ? px(ps.paddingTop) + px(ps.paddingBottom) + px(ps.borderTopWidth) + px(ps.borderBottomWidth) : 0;
    }
    const font = fontOf(ps);
    const lineH = px(ps.lineHeight) || px(ps.fontSize) * 1.2;
    let x;
    let y;
    if (pos === 'absolute' || pos === 'fixed') {
      // The containing block: the element itself when it is positioned, else the nearest positioned ancestor.
      const cb = pos === 'fixed' && !st.m ? { x: 0, y: 0, w: innerWidth, h: innerHeight } : positioned ? paddingBox(cs, bx.x, bx.y, bx.w, bx.h) : st.cb || { x: 0, y: 0, w: innerWidth, h: innerHeight };
      if (!w && ps.left !== 'auto' && ps.right !== 'auto') w = cb.w - px(ps.left) - px(ps.right);
      if (!h && ps.top !== 'auto' && ps.bottom !== 'auto') h = cb.h - px(ps.top) - px(ps.bottom);
      x = ps.left !== 'auto' ? cb.x + px(ps.left) + px(ps.marginLeft) : cb.x + cb.w - px(ps.right) - px(ps.marginRight) - w;
      y = ps.top !== 'auto' ? cb.y + px(ps.top) + px(ps.marginTop) : cb.y + cb.h - px(ps.bottom) - px(ps.marginBottom) - h;
    } else {
      const c = contentBox(cs, bx.x, bx.y, bx.w, bx.h);
      if (!w && content.text) w = measure(font, content.text) + px(ps.paddingLeft) + px(ps.paddingRight);
      if (!h) h = lineH + px(ps.paddingTop) + px(ps.paddingBottom);
      if (which === '::before') {
        x = c.x + px(ps.marginLeft);
        y = c.y + px(ps.marginTop);
      } else if (/^(block|flex|grid|table|list-item)/.test(ps.display)) {
        x = c.x + px(ps.marginLeft);
        y = c.y + c.h - h - px(ps.marginBottom);
      } else {
        // after the element's last line of content
        const range = el.ownerDocument.createRange();
        range.selectNodeContents(el);
        const rs = range.getClientRects();
        const last = rs[rs.length - 1];
        if (last && !st.m) {
          x = last.right + px(ps.marginLeft);
          y = last.top + (last.height - h) / 2;
        } else {
          x = c.x + c.w - w;
          y = c.y;
        }
      }
    }
    if (!(w > 0 && h > 0)) return null;
    const out = [];
    const b = boxItem(el, ps, x, y, w, h, st);
    if (b) out.push(b);
    const cb2 = contentBox(ps, x, y, w, h);
    if (content.url) {
      out.push(finish({ t: 'pseudoimg', ...common(st, el, cb2.x, cb2.y, cb2.w, cb2.h, 'image'), url: new URL(content.url, el.ownerDocument.baseURI).href }));
    } else if (content.text && !isClear(ps.color)) {
      out.push(finish({ t: 'value', ...common(st, el, cb2.x, cb2.y, cb2.w, cb2.h, 'html'), text: content.text, color: ps.color, font, align: ps.textAlign === 'center' ? 'center' : ps.textAlign === 'right' || ps.textAlign === 'end' ? 'right' : 'left', multiline: false, lineHeight: lineH }));
    }
    const z = ps.zIndex === 'auto' ? 0 : parseInt(ps.zIndex, 10) || 0;
    return { items: out, positioned: pos !== 'static', z };
  }

  let measureCtx = null;
  function measure(font, text) {
    measureCtx ??= document.createElement('canvas').getContext('2d');
    measureCtx.font = font;
    return measureCtx.measureText(text).width;
  }

  function visitEl(el, sc, st, pcs, intoList) {
    stats.visited++;
    const r = el.getBoundingClientRect();
    const hit = hitDoc(r, st);
    if (!hit && !el.firstElementChild && !el.shadowRoot && r.width + r.height > 0) {
      stats.pruned++;
      return;
    }
    const cs = gcs(el);
    stats.styled++;
    const display = cs.display;
    if (display === 'none') return;
    // opacity 0 paints nothing, its shadows and children included (a control's resting knob faded
    // out while its lens is held: its box-shadow stayed in the capture as a ring inside the lens)
    if (parseFloat(cs.opacity) <= 0.002) return;
    const contents = display === 'contents';
    if (!hit && !contents && (opt.fast || clipsOverflow(cs)) && r.width + r.height > 0) {
      stats.pruned++;
      return;
    }

    // Stacking: does this element paint as its own group?
    const pos = cs.position;
    const positioned = pos !== 'static';
    const zAuto = cs.zIndex === 'auto';
    const z = zAuto ? 0 : parseInt(cs.zIndex, 10) || 0;
    const opacity = parseFloat(cs.opacity);
    const flexItem = pcs && /flex|grid/.test(pcs.display);
    const mask = cs.maskImage || cs.webkitMaskImage || 'none';
    const filterV = cs.filter && cs.filter !== 'none' ? cs.filter : null;
    const blend = cs.mixBlendMode && cs.mixBlendMode !== 'normal' ? cs.mixBlendMode : null;
    const bgText = /\btext\b/.test(cs.backgroundClip || '') || /\btext\b/.test(cs.webkitBackgroundClip || '');
    const xf = contents ? null : transformOf(cs, r.width, r.height);
    const isContext =
      !contents &&
      el !== root &&
      ((positioned && !zAuto) || (flexItem && !zAuto) || pos === 'fixed' || pos === 'sticky' || opacity < 1 || xf || filterV || cs.isolation === 'isolate' || blend || mask !== 'none' || (cs.clipPath && cs.clipPath !== 'none'));
    let inner = sc;
    let own = intoList || sc.flow;
    if (isContext || (positioned && !contents)) {
      inner = newContext();
      const entry = { z: isContext ? z : 0, order: sc.order++, sc: inner };
      if (isContext && z < 0) sc.neg.push(entry);
      else if (isContext && z > 0) sc.pos.push(entry);
      else sc.zero.push(entry);
      own = inner.self;
    }

    const cst = { ...st };
    if (opacity < 1) cst.alpha = st.alpha * opacity;
    if (pos === 'fixed' || pos === 'sticky') cst.fixed = true;
    if (animated.has(el)) cst.animated = true;
    const tg = targets.get(el);
    if (tg) cst.owners = st.owners ? [...st.owners, el] : [el];

    // The element's box in draw coords, and its own transform (which applies to it and everything inside).
    const [sw, sh] = st.m || xf ? sizeOf(cs) : [0, 0];
    let bx;
    if (xf) {
      const w0 = sw || solveSize(st.m ? st.m.multiply(xf) : xf, r.width, r.height)[0];
      const h0 = sh || solveSize(st.m ? st.m.multiply(xf) : xf, r.width, r.height)[1];
      const S = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      const Sp = st.m ? st.inv.transformPoint(S) : S;
      const [ox, oy] = (cs.transformOrigin || '50% 50%').split(/\s+/).map((v, i) => (v.endsWith('%') ? (parseFloat(v) / 100) * (i ? h0 : w0) : px(v)));
      const vx = w0 / 2 - ox;
      const vy = h0 / 2 - oy;
      const P = { x: Sp.x - ox - (xf.a * vx + xf.c * vy) - xf.e, y: Sp.y - oy - (xf.b * vx + xf.d * vy) - xf.f };
      const Ml = new DOMMatrix().translate(P.x + ox, P.y + oy).multiply(xf).translate(-(P.x + ox), -(P.y + oy));
      cst.m = st.m ? st.m.multiply(Ml) : Ml;
      cst.inv = cst.m.inverse();
      bx = { x: P.x, y: P.y, w: w0, h: h0 };
    } else {
      const [x, y, w, h] = local(st, r, sw, sh);
      bx = { x, y, w, h };
    }
    if (positioned && !contents) cst.cb = paddingBox(cs, bx.x, bx.y, bx.w, bx.h);
    const deco = cs.textDecorationLine;
    if (deco && deco !== 'none') cst.deco = { line: deco, color: cs.textDecorationColor || cs.color, style: cs.textDecorationStyle, thick: cs.textDecorationThickness };

    // clip-path: everything the element paints, itself included, is clipped to the shape.
    const shape = clipPathOf(cs.clipPath, bx.w, bx.h);
    if (shape) cst.clips = [...st.clips, { shape: shape.path, rule: shape.rule, x: bx.x, y: bx.y, M: drawM(cst) }];

    // Groups: composited apart (mask, filter, blend, background-clip: text).
    const group = !contents && (mask !== 'none' || filterV || blend || bgText);
    let groupEnd = null;
    if (group) {
      const begin = finish({ t: 'begin', ...common(cst, el, bx.x, bx.y, bx.w, bx.h, 'html') });
      groupEnd = finish({
        t: 'end',
        ...common(cst, el, bx.x, bx.y, bx.w, bx.h, 'html'),
        filter: filterV,
        blend: blend ? BLENDS[blend] || blend : null,
        mask: mask !== 'none' ? { img: mask, size: cs.maskSize || cs.webkitMaskSize || 'auto', position: cs.maskPosition || cs.webkitMaskPosition || '0% 0%', repeat: cs.maskRepeat || cs.webkitMaskRepeat || 'repeat', origin: 'border-box' } : null,
        bgText: bgText ? boxItem(el, cs, bx.x, bx.y, bx.w, bx.h, { ...cst, clips: [] }) : null,
      });
      own.push(begin);
      if (bgText) cst.bgText = true;
    }

    const tag = el.tagName;
    const M = drawM(cst);
    if (hit && !contents && cs.visibility !== 'hidden') {
      const b = boxItem(el, cs, bx.x, bx.y, bx.w, bx.h, cst, bgText ? { noBg: true } : {});
      if (b) own.push(b);
      if (tag === 'IMG' || tag === 'VIDEO' || tag === 'CANVAS') {
        const kind = tag === 'IMG' ? 'image' : tag.toLowerCase();
        const cb = contentBox(cs, bx.x, bx.y, bx.w, bx.h);
        own.push(finish({ t: 'media', ...common(cst, el, cb.x, cb.y, cb.w, cb.h, kind), live: kind !== 'image', fit: cs.objectFit, opos: cs.objectPosition, radii: radiiOf(cs, bx.w, bx.h), box: bx }));
        if (kind !== 'image') media.add(el);
        if (groupEnd) (inner === sc ? own : inner.after).push(groupEnd);
        return;
      }
      if (el instanceof SVGSVGElement) {
        own.push(finish({ t: 'svg', ...common(cst, el, bx.x, bx.y, bx.w, bx.h, 'html'), color: cs.color }));
        if (groupEnd) (inner === sc ? own : inner.after).push(groupEnd);
        return;
      }
      if (OPAQUE.has(tag)) {
        if (!frame(el, cs, bx, cst, own)) own.push(finish({ t: 'opaque', ...common(cst, el, bx.x, bx.y, bx.w, bx.h, 'iframe') }));
        if (groupEnd) (inner === sc ? own : inner.after).push(groupEnd);
        return;
      }
      if ((tag === 'INPUT' && TEXT_INPUTS.has(el.type)) || tag === 'TEXTAREA' || tag === 'SELECT') {
        let text = tag === 'SELECT' ? el.selectedOptions?.[0]?.text || '' : el.value;
        let color = cs.color;
        if (!text && el.placeholder) {
          text = el.placeholder;
          color = gcs(el, '::placeholder').color || color;
        } else if (el.type === 'password') text = '•'.repeat(text.length);
        if (text) {
          const cb = contentBox(cs, bx.x, bx.y, bx.w, bx.h);
          own.push(finish({ t: 'value', ...common(cst, el, cb.x, cb.y, cb.w, cb.h, 'html'), text, color, font: fontOf(cs), align: cs.textAlign, multiline: tag === 'TEXTAREA', lineHeight: px(cs.lineHeight) || px(cs.fontSize) * 1.2 }));
        }
        if (groupEnd) (inner === sc ? own : inner.after).push(groupEnd);
        return;
      }
    } else if (el instanceof SVGSVGElement || OPAQUE.has(tag) || tag === 'IMG' || tag === 'VIDEO' || tag === 'CANVAS' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      if (groupEnd) (inner === sc ? own : inner.after).push(groupEnd);
      return;
    }
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    // Overflow: descendants are clipped to the padding box.
    if (!contents && (cs.overflowX !== 'visible' || cs.overflowY !== 'visible')) {
      const bt = px(cs.borderTopWidth);
      const br = px(cs.borderRightWidth);
      const bb = px(cs.borderBottomWidth);
      const bl = px(cs.borderLeftWidth);
      const big = 1e5;
      const cx = cs.overflowX !== 'visible';
      const cy = cs.overflowY !== 'visible';
      cst.clips = [
        ...cst.clips,
        {
          x: cx ? bx.x + bl : -big,
          y: cy ? bx.y + bt : -big,
          w: cx ? bx.w - bl - br : 2 * big,
          h: cy ? bx.h - bt - bb : 2 * big,
          r: cx && cy ? insetRadii(radiiOf(cs, bx.w, bx.h), bt, br, bb, bl) : null,
          M,
        },
      ];
      if (hit && (cs.overflowX === 'auto' || cs.overflowX === 'scroll' || cs.overflowY === 'auto' || cs.overflowY === 'scroll')) scrollers.add(el);
    }

    const list = inner === sc ? own : inner.flow;
    // ::before / ::after: positioned ones join the stacking order, in-flow ones open / close the content.
    const pseudoInto = (p) => {
      if (!p) return;
      if (p.positioned) {
        const ctx = newContext();
        ctx.self.push(...p.items);
        const entry = { z: p.z, order: inner.order++, sc: ctx };
        if (p.z < 0) inner.neg.push(entry);
        else if (p.z > 0) inner.pos.push(entry);
        else inner.zero.push(entry);
      } else list.push(...p.items);
    };
    if (hit && !contents) pseudoInto(pseudo(el, '::before', cs, bx, cst, positioned));
    eachChild(el, (c) => {
      if (c.nodeType === 3) {
        if (hit || contents) visitText(c, cs, list, cst);
      } else visitEl(c, inner, cst, cs, inner === sc ? own : null);
    });
    if (hit && !contents) pseudoInto(pseudo(el, '::after', cs, bx, cst, positioned));
    if (groupEnd) (inner === sc ? list : inner.after).push(groupEnd);
  }

  /** A same-origin <iframe>: its document is walked in place (its viewport px, placed by M). */
  function frame(el, cs, bx, st, list) {
    let doc = null;
    try {
      doc = el.contentDocument;
    } catch {
      doc = null;
    }
    if (!doc || !doc.documentElement) return false;
    stats.frames++;
    const cb = contentBox(cs, bx.x, bx.y, bx.w, bx.h);
    const M = drawM(st);
    const dm = (M ? M.translate(cb.x, cb.y) : new DOMMatrix().translate(cb.x, cb.y));
    const fst = { ...st, dm, m: null, inv: null, cb: null, deco: null, clips: [...st.clips, { x: cb.x, y: cb.y, w: cb.w, h: cb.h, r: null, M }] };
    const sc = newContext();
    // The frame's own page colour.
    const hbg = gcs(doc.documentElement).backgroundColor;
    const bbg = doc.body ? gcs(doc.body).backgroundColor : 'transparent';
    const color = !isClear(hbg) ? hbg : !isClear(bbg) ? bbg : doc.defaultView?.matchMedia?.('(prefers-color-scheme: dark)').matches && gcs(doc.documentElement).colorScheme?.includes('dark') ? '#121212' : '#ffffff';
    sc.self.push(finish({ t: 'fill', kind: 'html', color, x: 0, y: 0, w: cb.w, h: cb.h, ...common(fst, el, 0, 0, cb.w, cb.h, 'html') }));
    visitEl(doc.documentElement, sc, fst, null, null);
    const out = [];
    flatten(sc, out);
    list.push(...out);
    return true;
  }

  visitEl(root, top, base, root.parentElement ? getComputedStyle(root.parentElement) : null, null);

  const items = [];
  flatten(top, items);
  stats.items = items.length;
  stats.ms = performance.now() - t0;
  return { items, stats, scrollers, media };
}
