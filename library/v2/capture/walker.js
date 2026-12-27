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
 * positive z-index children. Opacity multiplies down, overflow clips to the
 * padding box (rounded), position: fixed / sticky content is marked
 * (it moves with the window, not the page).
 *
 * Item kinds (item.kind): 'html' (boxes, text, form values, inline SVG),
 * 'image' (<img>, url() backgrounds), 'video', 'canvas', 'iframe' (can't be
 * read: cross-origin frames, embeds).
 *
 * Shadow DOM: an open shadow root is walked instead of the light children,
 * and a <slot> walks the nodes assigned to it.
 *
 * Not modelled (documented limits): ::before / ::after content, rotated or
 * skewed transforms (boxes are their screen bounding box), floats' exact
 * paint step, background-clip: text, CSS masks other than clip-path's
 * presence.
 * =============================================================================
 */
import { fontOf, isClear, px, radiiOf, shadowsOf, insetRadii } from './css.js';

const SKIP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'HEAD', 'NOSCRIPT', 'LINK', 'META', 'TITLE', 'SOURCE', 'TRACK', 'DATALIST', 'OPTION', 'OPTGROUP', 'PARAM', 'AREA', 'MAP', 'BASE']);
const OPAQUE = new Set(['IFRAME', 'EMBED', 'OBJECT', 'FRAME', 'PORTAL', 'FENCEDFRAME']);
const TEXT_INPUTS = new Set(['text', 'search', 'email', 'url', 'tel', 'number', 'password', '']);

const newContext = () => ({ self: [], flow: [], neg: [], zero: [], pos: [], order: 0 });

function flatten(sc, out) {
  for (const it of sc.self) out.push(it);
  sc.neg.sort((a, b) => a.z - b.z || a.order - b.order);
  for (const e of sc.neg) flatten(e.sc, out);
  for (const it of sc.flow) out.push(it);
  for (const e of sc.zero) flatten(e.sc, out);
  sc.pos.sort((a, b) => a.z - b.z || a.order - b.order);
  for (const e of sc.pos) flatten(e.sc, out);
}

const clipsOverflow = (cs) =>
  (cs.overflowX !== 'visible' && cs.overflowY !== 'visible') || /\b(paint|strict|content)\b/.test(cs.contain || '') || (cs.clipPath && cs.clipPath !== 'none');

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
  const stats = { visited: 0, styled: 0, pruned: 0, texts: 0, items: 0, ms: 0 };
  const scrollers = new Set();
  const media = new Set();
  const { targets, ignore } = opt;

  const hits = (l, t, r, b) => {
    for (const a of areas) if (r > a.x0 && l < a.x1 && b > a.y0 && t < a.y1) return true;
    return false;
  };
  const hitRect = (q) => hits(q.left, q.top, q.right, q.bottom);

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
    if (!w) walkers.set(r, (w = document.createTreeWalker(r, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, filter)));
    return w;
  };
  /** Calls fn on each child that paints: shadow tree first, slot assignments, else light children. */
  const eachChild = (el, fn) => {
    if (el.shadowRoot) {
      const w = walkerFor(el.shadowRoot);
      w.currentNode = el.shadowRoot;
      for (let c = w.firstChild(); c; ) {
        fn(c);
        w.currentNode = c;
        c = w.nextSibling();
      }
      return;
    }
    if (el.tagName === 'SLOT') {
      const assigned = el.assignedNodes({ flatten: true });
      if (assigned.length) {
        for (const n of assigned) if (filter.acceptNode(n) === 1) fn(n);
        return;
      }
    }
    const rn = el.getRootNode();
    const w = walkerFor(rn instanceof ShadowRoot ? rn : root);
    w.currentNode = el;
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
  const base = { clips: [], alpha: 1, fixed: false, animated: false, owners: null };

  if (opt.pageBackground) {
    const h = getComputedStyle(document.documentElement).backgroundColor;
    const b = document.body ? getComputedStyle(document.body).backgroundColor : 'transparent';
    const color = !isClear(h) ? h : !isClear(b) ? b : opt.pageColor || '#ffffff';
    top.self.push({ t: 'fill', kind: 'html', color, x: -1e5, y: -1e5, w: 2e5, h: 2e5, ...base, fixed: true });
  }

  const common = (st, el, x, y, w, h, kind) => ({ el, x, y, w, h, kind, clips: st.clips, alpha: st.alpha, fixed: st.fixed, animated: st.animated, owners: st.owners });

  function visitText(node, pcs, list, st) {
    if (pcs.visibility === 'hidden') return;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = range.getClientRects();
    const lines = [];
    for (const q of rects) if (q.width > 0 && q.height > 0 && hitRect(q)) lines.push({ x: q.left, y: q.top, w: q.width, h: q.height });
    if (!lines.length) return;
    stats.texts++;
    let color = pcs.color;
    const fill = pcs.webkitTextFillColor;
    if (fill && fill !== color) color = fill;
    if (isClear(color)) return;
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
    list.push({
      t: 'text',
      ...common(st, node.parentElement, x0, y0, x1 - x0, y1 - y0, 'html'),
      node,
      lines,
      lineCount: rects.length,
      font: fontOf(pcs),
      color,
      tt: pcs.textTransform,
      ls: pcs.letterSpacing,
      shadow: pcs.textShadow,
      ws: pcs.whiteSpace,
    });
  }

  function emitBox(el, cs, r, st, list) {
    const bg = cs.backgroundColor;
    const img = cs.backgroundImage;
    const bw = [px(cs.borderTopWidth), px(cs.borderRightWidth), px(cs.borderBottomWidth), px(cs.borderLeftWidth)];
    const bs = [cs.borderTopStyle, cs.borderRightStyle, cs.borderBottomStyle, cs.borderLeftStyle];
    const bc = [cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftColor];
    const border = bw.some((w, i) => w > 0 && bs[i] !== 'none' && bs[i] !== 'hidden' && !isClear(bc[i])) ? { w: bw, s: bs, c: bc } : null;
    const shadows = shadowsOf(cs.boxShadow);
    const hasImg = img && img !== 'none';
    if (isClear(bg) && !hasImg && !border && !shadows.length) return;
    list.push({
      t: 'box',
      ...common(st, el, r.left, r.top, r.width, r.height, hasImg && /url\(/.test(img) ? 'image' : 'html'),
      radii: radiiOf(cs, r.width, r.height),
      bg: isClear(bg) ? null : bg,
      bgClip: cs.backgroundClip,
      layers: hasImg ? { img, size: cs.backgroundSize, position: cs.backgroundPosition, repeat: cs.backgroundRepeat, origin: cs.backgroundOrigin } : null,
      bw,
      border,
      shadows,
    });
  }

  function contentBox(cs, r) {
    const l = px(cs.borderLeftWidth) + px(cs.paddingLeft);
    const t = px(cs.borderTopWidth) + px(cs.paddingTop);
    const rr = px(cs.borderRightWidth) + px(cs.paddingRight);
    const b = px(cs.borderBottomWidth) + px(cs.paddingBottom);
    return { x: r.left + l, y: r.top + t, w: Math.max(0, r.width - l - rr), h: Math.max(0, r.height - t - b) };
  }

  function visitEl(el, sc, st, pcs, intoList) {
    stats.visited++;
    const r = el.getBoundingClientRect();
    const hit = hitRect(r);
    if (!hit && !el.firstElementChild && !el.shadowRoot && r.width + r.height > 0) {
      stats.pruned++;
      return;
    }
    const cs = getComputedStyle(el);
    stats.styled++;
    const display = cs.display;
    if (display === 'none') return;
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
    const isContext =
      !contents &&
      el !== root &&
      ((positioned && !zAuto) ||
        (flexItem && !zAuto) ||
        pos === 'fixed' ||
        pos === 'sticky' ||
        opacity < 1 ||
        cs.transform !== 'none' ||
        cs.filter !== 'none' ||
        cs.isolation === 'isolate' ||
        cs.mixBlendMode !== 'normal' ||
        (cs.clipPath && cs.clipPath !== 'none'));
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

    const tag = el.tagName;
    if (hit && !contents && cs.visibility !== 'hidden') {
      emitBox(el, cs, r, cst, own);
      if (tag === 'IMG' || tag === 'VIDEO' || tag === 'CANVAS') {
        const kind = tag === 'IMG' ? 'image' : tag.toLowerCase();
        const cb = contentBox(cs, r);
        own.push({ t: 'media', ...common(cst, el, cb.x, cb.y, cb.w, cb.h, kind), live: kind !== 'image', fit: cs.objectFit, opos: cs.objectPosition, radii: radiiOf(cs, r.width, r.height), box: { x: r.left, y: r.top, w: r.width, h: r.height } });
        if (kind !== 'image') media.add(el);
        return;
      }
      if (el instanceof SVGSVGElement) {
        own.push({ t: 'svg', ...common(cst, el, r.left, r.top, r.width, r.height, 'html'), color: cs.color });
        return;
      }
      if (OPAQUE.has(tag)) {
        own.push({ t: 'opaque', ...common(cst, el, r.left, r.top, r.width, r.height, 'iframe') });
        return;
      }
      if ((tag === 'INPUT' && TEXT_INPUTS.has(el.type)) || tag === 'TEXTAREA' || tag === 'SELECT') {
        let text = tag === 'SELECT' ? el.selectedOptions?.[0]?.text || '' : el.value;
        let color = cs.color;
        if (!text && el.placeholder) {
          text = el.placeholder;
          color = getComputedStyle(el, '::placeholder').color || color;
        } else if (el.type === 'password') text = '•'.repeat(text.length);
        if (text) {
          const cb = contentBox(cs, r);
          own.push({ t: 'value', ...common(cst, el, cb.x, cb.y, cb.w, cb.h, 'html'), text, color, font: fontOf(cs), align: cs.textAlign, multiline: tag === 'TEXTAREA', lineHeight: px(cs.lineHeight) || px(cs.fontSize) * 1.2 });
        }
        return;
      }
    } else if (el instanceof SVGSVGElement || OPAQUE.has(tag) || tag === 'IMG' || tag === 'VIDEO' || tag === 'CANVAS') return;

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
        ...st.clips,
        {
          x: cx ? r.left + bl : -big,
          y: cy ? r.top + bt : -big,
          w: cx ? r.width - bl - br : 2 * big,
          h: cy ? r.height - bt - bb : 2 * big,
          r: cx && cy ? insetRadii(radiiOf(cs, r.width, r.height), bt, br, bb, bl) : null,
        },
      ];
      if (hit && (cs.overflowX === 'auto' || cs.overflowX === 'scroll' || cs.overflowY === 'auto' || cs.overflowY === 'scroll')) scrollers.add(el);
    }

    const list = inner === sc ? own : inner.flow;
    eachChild(el, (c) => {
      if (c.nodeType === 3) {
        if (hit || contents) visitText(c, cs, list, cst);
      } else visitEl(c, inner, cst, cs, inner === sc ? own : null);
    });
  }

  visitEl(root, top, base, root.parentElement ? getComputedStyle(root.parentElement) : null, null);

  const items = [];
  flatten(top, items);
  stats.items = items.length;
  stats.ms = performance.now() - t0;
  return { items, stats, scrollers, media };
}
