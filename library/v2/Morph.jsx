/**
 * =============================================================================
 * v2/Morph.jsx — GlassMorph (Glassparency 2.0): SwiftUI's GlassEffectContainer
 * morph — a .glass circle button that buds more circles out of itself
 * =============================================================================
 * Ported from the private lab (reference/web/parity.jsx Morph2Screen), motion
 * and numbers unchanged. Apple's screen: a plus button opening three more
 * (camera, photo, doc) in an HStack(spacing 20) inside
 * GlassEffectContainer(spacing 20), withAnimation(.bouncy). Measured
 * (captures/lab/apple/morph-{0,1}-*.png + a 60 fps screen recording):
 *   closed: one 54 pt circle; open: the toggle and the items 74 pt apart
 *     (54 + 20), the row centred where the toggle was.
 *   opening: everything spreads out of the toggle on ONE spring (omega 13.9,
 *     zeta 0.7: ~5 pt overshoot on 111, peak ~0.32 s, settled ~0.55 s); the
 *     toggle stays 54 pt, the new circles grow from nothing (size ~ s^0.7)
 *     with their icons blurred (at most 2 px, slope 80) and faint (g^3), so
 *     while they are small the body thins into necks — one chain of glass
 *     that breaks apart. The plus cross-fades into the xmark.
 *   closing: the same spring back; the LAST item does not move: it shrinks
 *     away in place in ~0.1 s.
 * Built as bilalgursen/liquid-glass builds budding: ONE glass whose body is
 * the toggle and whose droplets (engine uDrops, four at most) are the other
 * circles, each melted into the shape before it with softness k 20 (smooth
 * union), driven on the engine's own frame and read live (o.live).
 *
 * Props: items ([{ icon: { src, w, h }, onPress? }], three at most: the
 * engine melts four circles), open, defaultOpen, onToggle(open), toggleIcons
 * ({ open: {src,w,h} (plus), close: {src,w,h} (xmark) }; default drawn),
 * tune ({ lens, omega, zeta, k, grow, docOut, blur, blurMax, fade, s, t,
 * dir }), style. The box is (items x 74 + 100) x 54 pt, the toggle at its
 * centre while closed.
 * =============================================================================
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useGlassDark } from './GlassProvider';
import { useGlassHost, mergeLens } from './useGlassHost';
import { buttonLens } from './materials';
import { savedLens } from './saved'; // the user's tuner defaults (Save as defaults)

const R = 27; // circle radius (54 pt)
const PITCH = 74; // 54 + HStack spacing 20

/** A damped spring, solved exactly over dt (bilalgursen's stepSpring): s = { x, v }. */
export function morphSpring(s, target, omega, zeta, dt) {
  const d = s.x - target;
  if (zeta > 0.9995) {
    const b = s.v + omega * d;
    const e = Math.exp(-omega * dt);
    s.x = target + (d + b * dt) * e;
    s.v = (s.v - omega * b * dt) * e;
  } else {
    const wd = omega * Math.sqrt(1 - zeta * zeta);
    const b = (s.v + zeta * omega * d) / wd;
    const e = Math.exp(-zeta * omega * dt);
    const c = Math.cos(wd * dt);
    const sn = Math.sin(wd * dt);
    s.x = target + (d * c + b * sn) * e;
    s.v = e * (-zeta * omega * (d * c + b * sn) + (-d * wd * sn + b * wd * c));
  }
  return Math.abs(s.x - target) > 1e-4 || Math.abs(s.v) > 1e-3;
}

// Drawn plus / xmark (SF Symbols' 13.67 / 13.33 pt ink) when no images are given
const PLUS = 'M6.83 1v11.67M1 6.83h11.67';
const XMARK = 'M1.5 1.5l10.33 10.33M11.83 1.5L1.5 11.83';

export function GlassMorph({ items = [], open, defaultOpen = false, onToggle, toggleIcons = {}, tune = {}, style, ...rest }) {
  const dark = useGlassDark();
  const ink = dark ? '#fff' : '#000';
  const n = items.length;
  const W = n * PITCH + 100;
  const C = W / 2; // the toggle's centre while closed
  const host = useRef(null);
  const icons = useRef([]); // [plus, xmark, ...items] spans, moved each frame
  const omega = tune.omega ?? 13.9;
  const zeta = tune.zeta ?? 0.7;
  const K = tune.k ?? 20;
  const grow = tune.grow ?? 0.7;
  // The motion's state, read by the glass every frame (o.live) and by the icons
  const m = useRef(null);
  if (!m.current) {
    const o = tune.s ?? ((open ?? defaultOpen) ? 1 : 0);
    m.current = { s: { x: o, v: 0 }, target: o, docOut: 0, closing: false };
    // tune.t / tune.dir: the motion frozen t s after the tap, stepped the way
    // the live one is (to score frames against Apple's recording)
    if (tune.t !== undefined) {
      const close = tune.dir === 'close';
      const st = m.current;
      st.s.x = close ? 1 : 0;
      st.target = close ? 0 : 1;
      st.closing = close;
      for (let t = 0; t < tune.t - 1e-9; t += 1 / 600) {
        morphSpring(st.s, st.target, omega, zeta, 1 / 600);
        if (close) st.docOut = Math.min(1, st.docOut + 1 / 600 / (tune.docOut ?? 0.1));
      }
    }
  }
  // open positions: the toggle and items PITCH apart, centred on C
  const openX = (i) => C + (i - n / 2) * PITCH;
  const layout = () => {
    const st = m.current;
    const s = st.s.x;
    const toggle = C + (openX(0) - C) * s;
    const its = items.map((_, i) => {
      const last = i === n - 1 && st.closing;
      const x = last ? openX(i + 1) : C + (openX(i + 1) - C) * s;
      // the last shrinks away in place while closing; the rest grow with the spring
      const g = last ? Math.max(0, 1 - st.docOut) : Math.min(1.08, Math.max(0, s)) ** grow;
      return { x, g };
    });
    return { toggle, items: its };
  };
  const glass = useGlassHost(
    host,
    {
      ...mergeLens(savedLens('morph', 'lens', dark, buttonLens(dark)), tune.lens),
      live: () => {
        const { toggle, items: its } = layout();
        return {
          bodyX: toggle - C,
          hx: R,
          hy: R,
          droplets: its.filter((it) => it.g * R > 0.5).map((it) => ({ x: it.x - C, y: 0, r: R * it.g, k: K })),
        };
      },
    },
    [dark]
  );
  // Icons follow the same layout
  const place = () => {
    const { toggle, items: its } = layout();
    const s = Math.min(1, Math.max(0, m.current.s.x));
    const [plus, xmark, ...more] = icons.current;
    if (plus) {
      plus.style.left = `${toggle}px`;
      plus.style.opacity = String(1 - s);
    }
    if (xmark) {
      xmark.style.left = `${toggle}px`;
      xmark.style.opacity = String(s);
    }
    more.forEach((el, i) => {
      if (!el || !its[i]) return;
      const g = Math.min(1, its[i].g);
      el.style.left = `${its[i].x}px`;
      // budding icons stay faint and blurred until the circle is nearly full
      // size (fitted on Apple's frames: blur cap 2 px, slope 80, opacity g^3)
      const b = Math.min(tune.blurMax ?? 2, (1 - g) * (tune.blur ?? 80));
      el.style.opacity = String(g ** (tune.fade ?? 3));
      el.style.transform = `translate(-50%, -50%) scale(${g.toFixed(4)})`;
      el.style.filter = b > 0.01 ? `blur(${b.toFixed(2)}px)` : '';
    });
  };
  useLayoutEffect(place, []);
  const animateTo = (target) => {
    const st = m.current;
    st.target = target;
    st.closing = target === 0;
    st.docOut = 0;
    const go = () => {
      const h = glass.current;
      if (!h) return void setTimeout(go, 50);
      h.drive((dt) => {
        const a = morphSpring(st.s, st.target, omega, zeta, Math.min(dt, 1 / 30));
        if (st.closing) st.docOut = Math.min(1, st.docOut + dt / (tune.docOut ?? 0.1));
        place();
        h.touch();
        return a || (st.closing && st.docOut < 1);
      });
    };
    go();
  };
  // controlled: follow `open`; uncontrolled: a tap toggles
  const [own, setOwn] = useState(open ?? defaultOpen);
  const isOpen = open ?? own;
  // (compared with the last value, not a first-run flag: StrictMode runs effects twice)
  const shown = useRef(isOpen);
  useEffect(() => {
    if (shown.current === isOpen) return;
    shown.current = isOpen;
    animateTo(isOpen ? 1 : 0);
  }, [isOpen]);
  const onClick = (e) => {
    // open: a tap on an item's circle presses it; anywhere else toggles
    if (isOpen) {
      const r = e.currentTarget.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * W;
      const hit = items.findIndex((_, i) => Math.abs(x - openX(i + 1)) < R);
      if (hit >= 0) return void items[hit].onPress?.(e);
    }
    if (open === undefined) setOwn(!isOpen);
    onToggle?.(!isOpen);
  };
  // The moving span carries the blur; the icon is a masked child (CSS applies
  // filter BEFORE mask, so a blur on the masked span itself is cut back sharp)
  const icon = (i, img, x, drawn) => (
    <span
      key={i}
      ref={(el) => {
        icons.current[i] = el;
      }}
      style={{ position: 'absolute', zIndex: 1, left: x, top: R, width: img?.w ?? 13.67, height: img?.h ?? 13.67, pointerEvents: 'none', transform: 'translate(-50%, -50%)' }}
    >
      {img?.src ? (
        <span
          style={{ position: 'absolute', inset: 0, background: ink, WebkitMask: `url(${img.src}) center / 100% 100% no-repeat`, mask: `url(${img.src}) center / 100% 100% no-repeat` }}
        />
      ) : (
        <svg width="13.67" height="13.67" viewBox="0 0 13.67 13.67" style={{ position: 'absolute', inset: 0 }}>
          <path d={drawn} stroke={ink} strokeWidth="2" strokeLinecap="round" fill="none" />
        </svg>
      )}
    </span>
  );
  return (
    <div data-glass-control="" {...rest} style={{ position: 'relative', width: W, height: 2 * R, ...style }}>
      <div ref={host} data-glass-host="" role="button" aria-expanded={isOpen} onClick={onClick} style={{ position: 'absolute', left: 0, top: 0, width: W, height: 2 * R, borderRadius: R, cursor: 'pointer' }} />
      {icon(0, toggleIcons.open, C, PLUS)}
      {icon(1, toggleIcons.close, C, XMARK)}
      {items.map((it, i) => icon(i + 2, it.icon, openX(i + 1)))}
    </div>
  );
}
