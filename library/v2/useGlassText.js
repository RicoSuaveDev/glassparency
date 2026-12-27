/**
 * =============================================================================
 * v2/useGlassText.js — Glassparency 1.5.3's textColor "auto" for 2.0 controls
 * =============================================================================
 *   const ref = useRef(null);
 *   useGlassText(ref, { light: '#fff', dark: '#000', tint, tintOpacity });
 *   <div ref={ref} style={{ color: 'var(--glass-text, #000)' }}>…</div>
 *
 * 1.5.3 (glass/autoText.js) gave every glass element readable text: whichever
 * of its two text colours (textLight / textDark) contrasts more with what is
 * actually behind it — WCAG contrast, with hysteresis so it doesn't flicker,
 * faded in over 350 ms, written to the element's --glass-text. Its renderer
 * read the colour back from the very buffer the glass refracted, at most once
 * a second, never while scrolling (and SCROLL_QUIET_MS after).
 *
 * Here the same choice, made by 1.5.3's own code (legacy/autoText.js
 * applyAutoText: contrast, hysteresis, fade — unchanged), from the same
 * picture the 2.0 glass refracts: engine/pagePicture.js drawUnder = the
 * backdrop pass + 1.5.3's page snapshot, read under the middle of the
 * element (inner 60 % x 60 %, as 1.5.3's averageUnder), over the page's own
 * background colour. Same schedule as 1.5.3's sampler: at most once per
 * INTERVAL_MS, not while scrolling, a trailing sample after; again when a new
 * picture is taken, the backdrop changes, or the window resizes.
 *
 * `light` / `dark` = the control's own Apple inks for a dark / a light
 * backdrop (its dark-theme and light-theme text colours), so over a backdrop
 * that matches the theme the colour is exactly the measured Apple one.
 * `tint` + `tintOpacity` = the glass's own frost over the backdrop (1.5.3
 * mixed the tint in the same way: autoText.js composite).
 * =============================================================================
 */
import { useEffect, useRef } from 'react';
import { applyAutoText, dropAutoText, toRgb } from './legacy/autoText';

const INTERVAL_MS = 1000; // (1.5.3 autoText.js INTERVAL_MS)
const SCROLL_QUIET_MS = 200; // (1.5.3 autoText.js SCROLL_QUIET_MS)
const SAMPLE_W = 24; // px the inner box is read at (an average: small is enough)
const SAMPLE_H = 12;

/** el → { p, light, dark } */
const els = new Map();
let pp = null; // engine/pagePicture.js, once loaded
let lastAt = 0;
let lastScrollAt = 0;
let timer = 0;
let started = false;
let canvas = null;
let ctx = null;

function start() {
  if (started) return;
  started = true;
  addEventListener(
    'scroll',
    () => {
      lastScrollAt = performance.now();
      schedule();
    },
    { capture: true, passive: true }
  );
  addEventListener('resize', () => schedule(), { passive: true });
  import('./engine/pagePicture.js').then((m) => {
    pp = m;
    m.onPicture(() => schedule());
    m.onBackdrop(() => schedule());
    schedule();
  });
}

/** One sample of every element, as soon as 1.5.3's rules allow. */
function schedule() {
  if (timer) return;
  const now = performance.now();
  const wait = Math.max(0, lastAt + INTERVAL_MS - now, lastScrollAt + SCROLL_QUIET_MS - now);
  timer = setTimeout(() => {
    timer = 0;
    // scrolled again meanwhile: wait for it to settle
    if (performance.now() - lastScrollAt < SCROLL_QUIET_MS) return schedule();
    requestAnimationFrame(sampleAll);
  }, wait + 5);
}

/** The page's own colour under everything (1.5.3's base canvas painted it). */
function pageColour() {
  for (const n of [document.body, document.documentElement]) {
    const c = n && getComputedStyle(n).backgroundColor;
    if (c && !/rgba\([^)]*,\s*0\)$/.test(c) && c !== 'transparent') return c;
  }
  return document.documentElement.dataset.theme === 'dark' ? '#000' : '#fff';
}

function sampleAll() {
  lastAt = performance.now();
  if (!pp || !els.size) return;
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.width = SAMPLE_W;
    canvas.height = SAMPLE_H;
    ctx = canvas.getContext('2d', { willReadFrequently: true });
  }
  const bg = pageColour();
  for (const [el, e] of els) {
    if (!el.isConnected) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
    // keep this control's area in the page picture (a new picture only if
    // the current one misses it: then onPicture samples again). Without it,
    // a page where no glass is drawing had no picture to read (2026-12-23).
    pp.reserveArea?.(e.key, r);
    // the inner 60 % x 60 % (where the text is: 1.5.3 averageUnder)
    const iw = r.width * 0.6;
    const ih = r.height * 0.6;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, SAMPLE_W, SAMPLE_H);
    ctx.setTransform(SAMPLE_W / iw, 0, 0, SAMPLE_H / ih, 0, 0);
    if (!pp.drawUnder(ctx, { left: r.left + r.width * 0.2, top: r.top + r.height * 0.2, width: iw, height: ih })) return;
    const d = ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H).data;
    let R = 0;
    let G = 0;
    let B = 0;
    for (let i = 0; i < d.length; i += 4) {
      R += d[i];
      G += d[i + 1];
      B += d[i + 2];
    }
    const n = d.length / 4;
    applyAutoText(el, e.p, [R / n, G / n, B / n]);
  }
}

/**
 * Auto text on ref.current (see the header). `opts` = { light, dark, tint,
 * tintOpacity }; pass `false` to turn it off (a fixed colour). Re-read when
 * `deps` change (the theme: a new pair of inks).
 */
export function useGlassText(ref, opts, deps = []) {
  const latest = useRef(opts);
  latest.current = opts;
  useEffect(() => {
    const el = ref.current;
    const o = latest.current;
    if (!el || !o) return undefined;
    const rgb = o.tint ? toRgb(o.tint, el) : null;
    const tint = rgb ? `rgb(${rgb[0]},${rgb[1]},${rgb[2]})` : null;
    const key = { autoText: el }; // this element's picture reservation
    els.set(el, { key, p: { textLight: o.light, textDark: o.dark, ...(tint ? { tint: { from: tint }, tintOpacity: o.tintOpacity ?? 0 } : {}) } });
    start();
    // a new pair of inks: choose again now, not on the next picture
    lastAt = 0;
    schedule();
    return () => {
      pp?.releaseArea?.(key);
      els.delete(el);
      dropAutoText(el);
      el.style.removeProperty('--glass-text');
      delete el.dataset.glassText;
    };
  }, [ref, !!opts, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
}
