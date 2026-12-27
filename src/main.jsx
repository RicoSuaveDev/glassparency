/**
 * =============================================================================
 * Glassparency showcase page (https://ricosuavedev.github.io/glassparency/)
 * =============================================================================
 * Everything glass comes from the published npm package. The page is a nav,
 * the hero (with a lens you can drag), then "The controls" (src/home/): six
 * small tiles, each one live control from the Playground with a link to its
 * page — the Playground (#/playground) and the Config builder (#/builder)
 * replaced the old glass UI lab. (src/lab/ still holds the backdrops, icons,
 * squish presets and control CSS the docs pages share.)
 * The tiles' photo is global.backgroundImage (src/home/Overview.jsx): the base
 * canvas behind the page paints it, fixed to the window. Everything except
 * the tile windows has a solid background that covers that canvas.
 * The nav / hero glass sits over page CONTENT (not just the page colour), so
 * it is on the "float" layer and Safari / Firefox (WebGL + page pictures)
 * bend it too; its HTML has class "lift" (z-index above the float canvas).
 * =============================================================================
 */
import { StrictMode, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { GLASS_VERSION, GlassButton, GlassEffect, GlassProvider, requestGlassRender, setGlassPresentMode, useGlass } from 'glassparency';
// ?perf=1: the frame-phase HUD (glassPerf), top right — for checking frame rates on a phone
if (typeof window !== 'undefined' && new URLSearchParams(location.search).get('perf') === '1') import('glassparency/devtools').then((m) => m.glassPerf.showHud());
// ?bands=0 / ?bands=1: the capture engine's page bands off / on (default: on touch devices only)
if (typeof window !== 'undefined' && /^[01]$/.test(new URLSearchParams(location.search).get('bands') || '')) window.__glassBands = new URLSearchParams(location.search).get('bands') === '1';
// ?double=0 / ?double=1: double-buffered texture uploads off / on (default: on touch devices)
if (typeof window !== 'undefined' && /^[01]$/.test(new URLSearchParams(location.search).get('double') || '')) window.__glassDouble = new URLSearchParams(location.search).get('double') === '1';
// ?cpu=0 / ?cpu=1: the backdrop and band canvases in CPU memory off / on (default: on touch devices)
if (typeof window !== 'undefined' && /^[01]$/.test(new URLSearchParams(location.search).get('cpu') || '')) window.__glassCpuCanvas = new URLSearchParams(location.search).get('cpu') === '1';
// ?present=copy|bitmap|auto: how frames reach each glass's canvas (engine GP2 change 17), to compare
if (typeof window !== 'undefined' && new URLSearchParams(location.search).get('present')) setGlassPresentMode(new URLSearchParams(location.search).get('present'));
// ?undergpu=0 / 1: glass under glass on the GPU off / on (engine GP2 change 24; default: touch devices)
if (typeof window !== 'undefined' && /^[01]$/.test(new URLSearchParams(location.search).get('undergpu') || '')) window.__glassUnderGpu = new URLSearchParams(location.search).get('undergpu') === '1';
// ?scale=2: capture at 2x on touch devices (default 1x), to compare
if (typeof window !== 'undefined' && new URLSearchParams(location.search).get('scale')) window.__glassScale = Number(new URLSearchParams(location.search).get('scale')) || 1;
// ?autoscroll=1: scroll the page down and back for 6 s (1.2 px/ms) and log what it cost; with
// ?report=1 the result goes to the dev server (node_modules/.capture-reports), for phones and the simulator
// ?autoscroll=touch: no scrolling of its own, it only records the 6 s (scroll by hand / with real gestures)
const AUTOSCROLL = typeof window !== 'undefined' ? new URLSearchParams(location.search).get('autoscroll') : null;
if (AUTOSCROLL === '1' || AUTOSCROLL === 'touch') {
  import('glassparency/devtools').then(async ({ glassPerf }) => {
    await new Promise((r) => setTimeout(r, AUTOSCROLL === 'touch' ? 2500 : 3000));
    // ?at=Tab bar: start at the section with that heading (its card's top 150 px down the window)
    const at = new URLSearchParams(location.search).get('at');
    if (at) {
      const h = [...document.querySelectorAll('h2, h3, h4')].find((e) => e.textContent.trim() === at);
      const card = h?.closest('article') || h?.parentElement;
      if (card) window.scrollTo(0, card.getBoundingClientRect().top + scrollY - 150);
      await new Promise((r) => setTimeout(r, 600));
    }
    // touch: from the first scroll of the gesture
    if (AUTOSCROLL === 'touch') await new Promise((r) => addEventListener('scroll', r, { once: true, passive: true }));
    console.info('[autoscroll] recording 6 s');
    glassPerf.start();
    globalThis.__glassparencyPerf?.byView?.clear();
    const c0 = { ...window.__glassCapture?.stats };
    const triggers = { animationstart: 0, transitionrun: 0 };
    const countT = (e) => (triggers[e.type] += 1);
    document.addEventListener('animationstart', countT, true);
    document.addEventListener('transitionrun', countT, true);
    const intervals = [];
    const stamps = [];
    const capMs = []; // the capture engine's walk + paint ms between frames
    let capLast = 0;
    const capNow = () => {
      const st = window.__glassCapture?.stats;
      return st ? st.walkMs + st.paintMs : 0;
    };
    const t0 = performance.now();
    await new Promise((done) => {
      let last = 0;
      let dir = 1;
      const step = (now) => {
        const cn = capNow();
        if (last) {
          intervals.push(now - last);
          stamps.push(now);
          capMs.push(cn - capLast);
        }
        capLast = cn;
        const dt = last ? Math.min(50, now - last) : 16;
        last = now;
        const max = document.documentElement.scrollHeight - innerHeight;
        let y = scrollY + dir * 1.2 * dt;
        if (y >= max) [y, dir] = [max, -1];
        if (y <= 0) [y, dir] = [0, 1];
        if (AUTOSCROLL === '1') window.scrollTo(0, y);
        if (now - t0 < 6000) requestAnimationFrame(step);
        else done();
      };
      requestAnimationFrame(step);
    });
    const s = glassPerf.summary(t0);
    document.removeEventListener('animationstart', countT, true);
    document.removeEventListener('transitionrun', countT, true);
    const c1 = window.__glassCapture?.stats || {};
    const sorted = [...intervals].sort((a, b) => a - b);
    const q = (p) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] * 10) / 10;
    const out = {
      ua: `showcase-${AUTOSCROLL === 'touch' ? 'touch' : 'auto'}-bands${window.__glassBands ?? 'auto'}-x${window.__glassScale ?? 1}-dbl${window.__glassDouble ?? 'auto'}-cpu${window.__glassCpuCanvas ?? 'auto'}-p${new URLSearchParams(location.search).get('present') || 'auto'}-ug${window.__glassUnderGpu ?? 'auto'}-${navigator.userAgent}`,
      fps: Math.round((1000 * intervals.length) / intervals.reduce((a, b) => a + b, 0) * 10) / 10,
      frameP50: q(0.5),
      frameP95: q(0.95),
      frameMax: Math.round(Math.max(...intervals)),
      triggers,
      views: s.frames ? Math.round((s.views / s.frames) * 10) / 10 : 0,
      engineFrameAvg: Math.round(s.phases.frame.avg * 100) / 100,
      uploadAvg: Math.round(s.phases.upload.avg * 100) / 100,
      paintAvg: Math.round(s.phases.paint.avg * 100) / 100,
      uploadMB: Math.round((s.texels * 4) / 1e5) / 10,
      capture: { scans: c1.scans - c0.scans, walkMs: Math.round(c1.walkMs - c0.walkMs), paintMs: Math.round(c1.paintMs - c0.paintMs), paintMP: Math.round((c1.paintPx - c0.paintPx) / 1e5) / 10, why: c1.why },
      // the slowest frames, with what the engine did in them
      worst: intervals
        .map((ms, i) => ({ ms, at: stamps[i], cap: Math.round(capMs[i] * 10) / 10 }))
        .sort((a, b) => b.ms - a.ms)
        .slice(0, 8)
        .map(({ ms, at, cap }) => {
          const fs = (glassPerf.data?.frames || []).filter((f) => f.at > at - ms && f.at <= at);
          const sum = (k) => Math.round(fs.reduce((a, f) => a + f[k], 0) * 10) / 10;
          return { ms: Math.round(ms), capture: cap, engine: sum('frame'), paint: sum('paint'), upload: sum('upload'), uploads: sum('uploads'), MP: Math.round(sum('texels') / 1e4) / 100, draw: sum('draw'), copy: sum('copy') };
        }),
      // each glass's own cost in the recording (the costliest first)
      byView: [...(globalThis.__glassparencyPerf?.byView || [])]
        .map(([k, e]) => ({ glass: k, calls: e.calls, drawn: e.drawn, ms: Math.round(e.ms), paint: Math.round(e.paint), upload: Math.round(e.upload), uploads: e.uploads, MP: Math.round(e.texels / 1e4) / 100, copy: Math.round(e.copy) }))
        .sort((a, b) => b.ms - a.ms)
        .slice(0, 12),
      bands: [...(window.__glassCapture?.regions || [])].map((r) => `${r.banded ? 'B' : '-'}${r.bands?.size ?? 0}`).join(' '),
    };
    console.info('[autoscroll]', out);
    if (new URLSearchParams(location.search).get('report') === '1') fetch('/__report', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(out) }).catch(() => {});
  });
}
// The control sizes and styles the docs pages and the home tiles share.
import './lab/lab.css';
// "The controls" — the home page's short tour of the common controls.
import Overview from './home/Overview';
// The playground / docs pages and the config builder (#/playground…, #/builder): src/docs/.
import Docs from './docs/Docs';
import { useRoute } from './docs/route';

// Every device: the glass canvases are anchored to the page. Browsers scroll on
// their own thread (phones, and desktop trackpads / wheels too), so a
// window-fixed canvas draws its WebGL glass a frame behind the content — the
// hero lens and the drop / "Aa" tiles jumped up and down while scrolling.
// Anchor "page" scrolls the canvas WITH the content, so the glass stays glued.
// Phones and tablets (touch) also get WebGL glass at phone width (mobileQuery null).
// Testing: ?anchor=page also turns glass on at phone width on a desktop;
// ?anchor=viewport goes back to the old window-fixed canvas (to compare).
const FORCED = typeof window !== 'undefined' ? new URLSearchParams(location.search).get('anchor') : null;
const TOUCH = typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || FORCED === 'page');

// ?css=1 — the CSS glass that Safari / Firefox / phones show without WebGL,
// in every browser (it was the old lab's Renderer "CSS fallback" switch;
// kept as a URL option for checking the fallback).
const RENDERER = typeof window !== 'undefined' && new URLSearchParams(location.search).get('css') === '1' ? 'css' : 'webgl';
const PARAMS = typeof window !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
// ?blur=mip — the pre-1.5 frost (GPU box mipmaps), for side-by-side checks.
const BLUR = PARAMS.get('blur') === 'mip' ? { blur: 'mip' } : {};
// ?blend=linear — mix colours in linear light (opt-in look).
const BLEND = PARAMS.get('blend') === 'linear' ? { blend: 'linear' } : {};

/** The page's glass config (quality: the lab's Quality choice). */
function makeConfig(quality) {
  return {
    global: {
      root: '#root',
      background: 'auto',
      quality,
      anchor: 'page', // (all devices — see the note above makeConfig)
      ...(TOUCH && FORCED !== 'viewport' ? { mobileQuery: null } : {}),
      ...(FORCED === 'viewport' ? { mobileQuery: null, anchor: 'viewport' } : {}),
      // ?css=1 (RENDERER above): the CSS glass that
      // Safari / Firefox / phones show without WebGL, in every browser — the
      // whole window counts as the CSS-only "mobile" layout.
      ...(RENDERER === 'css' ? { mobileQuery: 'all', mobileLayers: [] } : {}),
      ...BLUR,
      ...BLEND,
    },
    // (no 1.5 groups / themes: the glass here is 2.0's — GlassEffect / useGlass / GlassButton —
    // drawn with the tuned 2.0 defaults: library/v2/tuner-defaults.json)
  };
}

/**
 * 2.0 glass on one of the page's own elements (useGlass(ref, props): the tuned 2.0 effect
 * glass, `variant` regular / clear; its shape is the element's own size and border radius).
 */
function Surface({ as: Tag = 'div', glass, className, ...rest }) {
  const ref = useRef(null);
  useGlass(ref, glass || {});
  return <Tag ref={ref} className={className} {...rest} />;
}

/** The big lens over the headline: drag it around. */
function Lens({ heroRef }) {
  const [pos, setPos] = useState(null);
  const drag = useRef(null);
  // Start over the second line of the headline.
  useEffect(() => {
    const place = () => {
      const h = heroRef.current;
      if (!h) return;
      const w = h.clientWidth;
      // (phones: a smaller lens, over "bends")
      setPos((p) => p || (w < 600 ? { x: w * 0.42, y: 150 } : { x: Math.min(w - 260, w * 0.3), y: 200 }));
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [heroRef]);
  const down = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { sx: e.clientX, sy: e.clientY, x: pos.x, y: pos.y };
  };
  const move = (e) => {
    const d = drag.current;
    if (!d) return;
    // Keep at least a third of the lens inside the hero (a finger can't lose it).
    const h = heroRef.current;
    const size = e.currentTarget.offsetWidth;
    const maxX = (h?.clientWidth ?? 1000) - size / 3;
    const maxY = (h?.clientHeight ?? 800) - size / 3;
    setPos({
      x: Math.min(maxX, Math.max(-size * 2 / 3, d.x + e.clientX - d.sx)),
      y: Math.min(maxY, Math.max(-size * 2 / 3, d.y + e.clientY - d.sy)),
    });
    requestGlassRender();
  };
  const up = () => {
    drag.current = null;
  };
  if (!pos) return null;
  return (
    <>
      <GlassEffect
        variant="clear"
        shape="circle"
        large={false}
        className="lens lift"
        style={{ position: 'absolute', left: pos.x, top: pos.y }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        aria-label="Glass lens: drag me"
      />
    </>
  );
}

function App() {
  const [theme, setTheme] = useState('light');
  // (The old lab's Quality picker set this; the page now always uses "auto".)
  const [quality] = useState('auto');
  const [copied, setCopied] = useState(false);
  const heroRef = useRef(null);
  // A docs route (#/playground…, #/builder) shows the docs instead of the home page.
  const route = useRoute();
  const config = useMemo(() => makeConfig(quality), [quality]);
  const dark = theme === 'dark';

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const copy = () => {
    navigator.clipboard?.writeText('npm i glassparency').catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    // root: what the glass refracts — 2.0's provider starts the page picture from this prop
    // (config.global.root alone, 1.5's way, never starts it: no picture, empty glass)
    <GlassProvider config={config} scheme={theme} root="#root">
      <Surface as="nav" className="nav">
        <a className="brand" href="#top">glassparency</a>
        <div className="links">
          <a href="https://www.npmjs.com/package/glassparency">Docs</a>
          <a href="#controls">Controls</a>
          <a href="#/playground">Playground</a>
          <a href="#principles">How it works</a>
        </div>
        <span className="ver mono">v{GLASS_VERSION}</span>
        <GlassButton label={dark ? 'Light' : 'Dark'} action={() => setTheme(dark ? 'light' : 'dark')} />
        <GlassButton buttonStyle="glassProminent" label="Get it on npm" action={() => window.open('https://www.npmjs.com/package/glassparency', '_blank', 'noopener')} />
      </Surface>

      {route ? <Docs route={route} theme={theme} setTheme={setTheme} /> : <>
      <header className="hero" id="top" ref={heroRef}>
        <div className="wrap">
          <p className="kicker">Liquid glass for the web</p>
          <h1 className="display">
            Glass that
            <br />
            bends the page.
          </h1>
          <div className="hero-foot">
            <p className="lede">
              Real refraction, specular rims and liquid morphing, drawn behind your HTML.{' '}
              <b>Text, focus and clicks stay exactly where they are.</b>
            </p>
            {/* data-glass-in-picture: the pill (glass) stays in the page picture, so the lens refracts it */}
            <Surface className="install lift mono" data-glass-in-picture="">
              npm i glassparency
              <GlassButton buttonStyle="glassProminent" label={copied ? 'Copied' : 'Copy'} action={copy} data-glass-in-picture="" />
            </Surface>
          </div>
        </div>
        <Lens heroRef={heroRef} />
      </header>

      <main>
        {/* The controls: six live tiles + links to the Playground (src/home/) */}
        <Overview />

        <div className="after">
        <div className="wrap">

        <section className="principles" id="principles">
          <div>
            <span className="n mono">01</span>
            <h3>Refraction, not blur.</h3>
            <p>Light bends across a squircle rim, like real glass. Chromium refracts the live page every frame; other browsers use WebGL.</p>
          </div>
          <div>
            <span className="n mono">02</span>
            <h3>Your HTML stays HTML.</h3>
            <p>The glass is drawn behind your elements. Layout, text, focus and screen readers are untouched.</p>
          </div>
          <div>
            <span className="n mono">03</span>
            <h3>Falls back on its own.</h3>
            <p>No WebGL, reduced transparency or a slow GPU: your own CSS takes over, with no layout shift.</p>
          </div>
        </section>
        <footer>
          <span>MIT license</span>
          <span>React 19, or one script tag</span>
        </footer>
        </div>
        </div>
      </main>
      </>}
    </GlassProvider>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);
