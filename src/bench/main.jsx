/**
 * =============================================================================
 * Glassparency benchmark page (bench.html) — the same page, the same motion,
 * every run, so every engine change can be measured against the last.
 * =============================================================================
 * Uses this repo's library source (vite.config.js aliases "glassparency" to
 * library/v2), and the engine's frame-phase timers (glassPerf, from
 * "glassparency/devtools").
 *
 * N glasses (?n=, default 12; half clear lenses, half regular pills) sit
 * fixed over a tall page of gradients and text, plus 4 switches. Scenarios,
 * each warmed up for 0.5 s and then measured for ?ms= (default 5000):
 *   idle    nothing moves. The engine should draw (almost) nothing.
 *   scroll  the page scrolls under the glass at 1200 px/s, top to bottom and back
 *   move    every glass moves along its own path, every frame
 *   springs the switches flip one after another (springs, light, colour)
 *   churn   text under the glass changes every 100 ms (new page pictures)
 *
 * URL options: ?n=30 ?ms=8000 ?only=scroll,move ?auto=1 (runs on load; the
 * result is window.__glassBench and is logged as JSON) ?css=1 (CSS fallback,
 * for comparison).
 * Results stay in this browser (localStorage) so the next run shows the change;
 * "Set baseline" pins a run to compare against instead.
 * =============================================================================
 */
import { StrictMode, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { GLASS_VERSION, GlassProvider, GlassSwitch, glassEffectLens, setGlassGradeMode, setGlassLiveMode, setGlassPresentMode, useGlassHost } from 'glassparency';
import { glassPerf } from 'glassparency/devtools';

const PARAMS = new URLSearchParams(location.search);
const N = Math.max(1, Math.min(120, Number(PARAMS.get('n')) || 12));
const MS = Math.max(1000, Number(PARAMS.get('ms')) || 5000);
const AUTO = PARAMS.get('auto') === '1';
const CSS_ONLY = PARAMS.get('css') === '1';
const CAPTURE = 'walker'; // (the capture engine: the only backdrop)
// ?grade=cpu: material grades on the CPU (2.0's way) instead of the glass shader
const GRADE = PARAMS.get('grade') === 'cpu' ? 'cpu' : 'gpu';
if (GRADE === 'cpu') setGlassGradeMode('cpu');
// ?live=cpu: a video behind glass drawn into the 2D backdrop every frame instead of composited on the GPU
const LIVE = PARAMS.get('live') === 'cpu' ? 'cpu' : 'gpu';
if (LIVE === 'cpu') setGlassLiveMode('cpu');
// ?present=copy | bitmap: how frames reach each glass's canvas (auto = handed over on Firefox, copied elsewhere)
const PRESENT = ['copy', 'bitmap'].includes(PARAMS.get('present')) ? PARAMS.get('present') : 'auto';
if (PRESENT !== 'auto') setGlassPresentMode(PRESENT);

// The video behind the glass (scenario "video"): generated here from a canvas, so it is the same
// everywhere and needs no network or CORS. It plays only during that scenario.
const videoSrc = typeof document !== 'undefined' ? document.createElement('canvas') : null;
let videoTime = 0;
function drawVideoFrame() {
  const c = videoSrc.getContext('2d');
  videoTime += 1 / 30;
  const t = videoTime;
  const g = c.createLinearGradient(0, 0, 640, 360);
  g.addColorStop(0, `hsl(${(t * 50) % 360} 80% 45%)`);
  g.addColorStop(1, `hsl(${(t * 50 + 140) % 360} 80% 35%)`);
  c.fillStyle = g;
  c.fillRect(0, 0, 640, 360);
  for (let i = 0; i < 8; i++) {
    c.fillStyle = `hsl(${i * 45} 90% 60%)`;
    c.beginPath();
    c.arc(320 + Math.cos(t * 1.3 + i) * 240, 180 + Math.sin(t * 1.9 + i) * 120, 34, 0, Math.PI * 2);
    c.fill();
  }
}
if (videoSrc) {
  videoSrc.width = 640;
  videoSrc.height = 360;
  drawVideoFrame();
}
let videoTimer = 0;
const SCENARIOS = ['idle', 'scroll', 'move', 'springs', 'churn', 'video'];
const ONLY = PARAMS.get('only') ? PARAMS.get('only').split(',').filter((s) => SCENARIOS.includes(s)) : SCENARIOS;
const WARMUP = 500;
const SWITCHES = 4;
const STORE = 'glassparency-bench';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null);
const r2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null);

// --- The page under the glass: fixed content --------------------------------------------------
const HUES = [210, 340, 28, 150, 265, 190, 5, 95];
const WORDS =
  'glass bends the page behind it light folds at the rim the frost softens what it passes over every pixel under the lens is read again'.split(' ');
const text = (seed, n) => Array.from({ length: n }, (_, i) => WORDS[(seed * 7 + i * 3) % WORDS.length]).join(' ');

function Page({ tick }) {
  return (
    <div id="bench-root">
      {HUES.map((h, b) => (
        <section
          key={h}
          className="bench-block"
          style={{ background: `linear-gradient(${b * 40}deg, hsl(${h} 70% 92%), hsl(${(h + 60) % 360} 70% 80%))` }}
        >
          <h2>
            Block {b + 1}: {text(b, 4)}
          </h2>
          {b === 0 && <BenchVideo />}
          {b === 1 && <div className="bench-ticker">{String(tick).padStart(6, '0')}</div>}
          {Array.from({ length: 6 }, (_, i) => (
            <div
              key={i}
              className="bench-tile"
              style={{ background: `linear-gradient(135deg, hsl(${(h + i * 25) % 360} 75% 55%), hsl(${(h + i * 25 + 90) % 360} 75% 40%))` }}
            >
              {b * 6 + i + 1}
            </div>
          ))}
          {Array.from({ length: 3 }, (_, i) => (
            <p key={`p${i}`}>{text(b * 3 + i, 40)}</p>
          ))}
        </section>
      ))}
    </div>
  );
}

function BenchVideo() {
  const ref = useRef(null);
  useEffect(() => {
    const v = ref.current;
    if (!v || !videoSrc.captureStream) return;
    v.srcObject = videoSrc.captureStream(30);
    // (a captured canvas sends a frame only when it is drawn on after the capture starts)
    v.play().catch(() => {});
    const t = setInterval(drawVideoFrame, 1000 / 30);
    const stop = setTimeout(() => {
      clearInterval(t);
      v.pause();
    }, 400);
    return () => {
      clearInterval(t);
      clearTimeout(stop);
    };
  }, []);
  return <video ref={ref} id="bench-video" className="bench-video" muted playsInline />;
}

// --- The glass --------------------------------------------------------------------------------
/** Where glass i rests (fractions of the window), and its path in the "move" scenario. */
function homeOf(i) {
  const cols = Math.ceil(Math.sqrt(N * 1.6));
  const rows = Math.ceil(N / cols);
  const c = i % cols;
  const r = Math.floor(i / cols);
  return { fx: (c + 0.5) / cols, fy: 0.12 + (0.7 * (r + 0.5)) / rows };
}

/** One glass on the engine (useGlassHost: its handle's touch() tells the engine it moved). */
function BenchGlass({ i, handles }) {
  const ref = useRef(null);
  const clear = i % 2 === 0;
  const lens = useMemo(() => glassEffectLens(false, { variant: clear ? 'clear' : 'regular' }), [clear]);
  const handle = useGlassHost(ref, lens);
  useEffect(() => {
    handles.current[i] = { el: ref.current, handle };
    return () => {
      handles.current[i] = null;
    };
  }, [i, handles, handle]);
  const { fx, fy } = homeOf(i);
  const w = clear ? 96 : 180;
  const h = clear ? 96 : 56;
  return (
    <div
      ref={ref}
      className={clear ? 'bench-lens' : 'bench-pill'}
      style={{ left: `calc(${fx * 100}vw - ${w / 2}px)`, top: `calc(${fy * 100}vh - ${h / 2}px)`, borderRadius: clear ? '50%' : 28 }}
    />
  );
}

// --- Measuring --------------------------------------------------------------------------------
function quantile(values, q) {
  const s = [...values].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0;
}

function resultOf(name, summary, intervals) {
  const median = quantile(intervals, 0.5) || 16.7;
  const dropped = intervals.filter((ms) => ms > median * 1.5).length;
  const sum = intervals.reduce((a, b) => a + b, 0);
  const ph = summary.phases;
  const perFrame = (p) => ({ avg: r2(ph[p].avg), p95: r2(ph[p].p95) });
  return {
    scenario: name,
    fps: r1(intervals.length ? (1000 * intervals.length) / sum : 0),
    frameP95: r1(quantile(intervals, 0.95)),
    frameMax: r1(intervals.length ? Math.max(...intervals) : 0),
    droppedPct: r1(intervals.length ? (100 * dropped) / intervals.length : 0),
    engineFrames: summary.frames,
    viewsPerFrame: r1(summary.frames ? summary.views / summary.frames : 0),
    phases: Object.fromEntries(['measure', 'paint', 'mirror', 'upload', 'draw', 'copy', 'frame'].map((p) => [p, perFrame(p)])),
    gpu: summary.gpu ? { avg: r2(summary.gpu.avg), p95: r2(summary.gpu.p95) } : null,
    uploadMB: r1((summary.texels * 4) / 1e6),
    snapshots: { n: summary.snapshots.n, avg: r1(summary.snapshots.avg), max: r1(summary.snapshots.max) },
    longTasks: { n: summary.long.n, max: r1(summary.long.max) },
  };
}

function envOf() {
  return {
    version: GLASS_VERSION,
    n: N,
    ms: MS,
    css: CSS_ONLY,
    capture: CAPTURE,
    grade: GRADE,
    live: LIVE,
    present: PRESENT,
    ua: navigator.userAgent,
    dpr: devicePixelRatio,
    viewport: `${innerWidth}x${innerHeight}`,
    renderer: glassPerf.data.renderer,
    gpuTimer: glassPerf.data.gpuTimer,
    at: new Date().toISOString(),
  };
}

const load = () => {
  try {
    return JSON.parse(localStorage.getItem(STORE) || '{}');
  } catch {
    return {};
  }
};
const save = (v) => {
  try {
    localStorage.setItem(STORE, JSON.stringify(v));
  } catch {
    /* private mode */
  }
};
/** Runs are compared only with runs of the same size and renderer. */
const keyOf = () => `n${N}${CSS_ONLY ? '-css' : ''}${GRADE === 'cpu' ? '-cpugrade' : ''}${LIVE === 'cpu' ? '-cpulive' : ''}${PRESENT !== 'auto' ? `-${PRESENT}` : ''}`;

// --- The page ---------------------------------------------------------------------------------
function Bench() {
  const handles = useRef([]);
  const [tick, setTick] = useState(0);
  const [switches, setSwitches] = useState(() => Array(SWITCHES).fill(false));
  const [running, setRunning] = useState('');
  const [results, setResults] = useState(null);
  const [collapsed, setCollapsed] = useState(PARAMS.get('panel') === '0'); // (?panel=0: start folded, for recordings)
  const [store, setStore] = useState(load);
  const [hud, setHud] = useState(false);
  const stopRef = useRef(null);

  const prior = store[keyOf()]?.baseline || store[keyOf()]?.last || null;

  /** The motion of one scenario: starts it, returns its stop. */
  const drive = (name) => {
    let raf = 0;
    let timer = 0;
    if (name === 'scroll') {
      const max = () => document.documentElement.scrollHeight - innerHeight;
      let dir = 1;
      let last = 0;
      const step = (now) => {
        const dt = last ? Math.min(50, now - last) : 16;
        last = now;
        let y = scrollY + dir * 1.2 * dt;
        if (y >= max()) [y, dir] = [max(), -1];
        if (y <= 0) [y, dir] = [0, 1];
        window.scrollTo(0, y);
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    } else if (name === 'move') {
      const t0 = performance.now();
      const step = (now) => {
        const t = (now - t0) / 1000;
        handles.current.forEach((g, i) => {
          if (!g?.el) return;
          const a = 30 + (i % 5) * 12;
          g.el.style.translate = `${Math.sin(t * (1.1 + i * 0.07) + i) * a}px ${Math.cos(t * (0.9 + i * 0.05) + i) * a * 0.6}px`;
          g.handle.current?.touch?.();
        });
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    } else if (name === 'springs') {
      let k = 0;
      timer = setInterval(() => {
        const i = k++ % SWITCHES;
        setSwitches((s) => s.map((v, j) => (j === i ? !v : v)));
      }, 300);
    } else if (name === 'churn') {
      timer = setInterval(() => setTick((t) => t + 1), 100);
    } else if (name === 'video') {
      const v = document.getElementById('bench-video');
      v?.play().catch(() => {});
      videoTimer = setInterval(drawVideoFrame, 1000 / 30);
    }
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(timer);
      if (name === 'video') {
        clearInterval(videoTimer);
        document.getElementById('bench-video')?.pause();
      }
      if (name === 'move') handles.current.forEach((g) => {
        if (!g?.el) return;
        g.el.style.translate = '';
        g.handle.current?.touch?.();
      });
    };
  };

  const runAll = async () => {
    const out = [];
    const meter = glassPerf.frameMeter();
    glassPerf.start();
    meter.start();
    let cancelled = false;
    stopRef.current = () => (cancelled = true);
    for (const name of ONLY) {
      if (cancelled) break;
      setRunning(name);
      window.scrollTo(0, 0);
      await sleep(400);
      const stop = drive(name);
      await sleep(WARMUP);
      glassPerf.reset();
      meter.reset();
      const t0 = performance.now();
      const c0 = window.__glassCapture?.stats;
      if (c0) c0.why = { ...c0.why };
      await sleep(MS);
      const r = resultOf(name, glassPerf.summary(t0), meter.since(t0));
      // the capture engine's own work in this scenario (walks, paints, pixels painted)
      const c1 = window.__glassCapture?.stats;
      if (c0 && c1) r.capture = { scans: c1.scans - c0.scans, regions: c1.regionsWalked - c0.regionsWalked, walkMs: r1(c1.walkMs - c0.walkMs), paintMs: r1(c1.paintMs - c0.paintMs), paintMP: r1((c1.paintPx - c0.paintPx) / 1e6), flushMaxMs: r1(c1.flushMaxMs), why: Object.fromEntries(Object.entries(c1.why).map(([k, v]) => [k, v - (c0.why[k] || 0)])) };
      stop();
      out.push(r);
      setResults({ env: envOf(), runs: [...out] });
      await sleep(300);
    }
    meter.stop();
    if (!hud) glassPerf.stop();
    window.scrollTo(0, 0);
    setRunning('');
    stopRef.current = null;
    const done = { env: envOf(), runs: out };
    setResults(done);
    const next = { ...load() };
    next[keyOf()] = { ...next[keyOf()], last: done };
    save(next);
    // (the comparison shown stays the run before this one until the page reloads)
    window.__glassBench = done;
    console.log('[glassparency bench]', JSON.stringify(done));
    // ?report=1: hand the result to the dev server (headless browsers, the iOS simulator)
    if (PARAMS.get('report') === '1') fetch('/__report', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ua: `bench-${CAPTURE}-${GRADE}-${LIVE}-${PRESENT}-${navigator.userAgent}`, ...done }) }).catch(() => {});
    return done;
  };

  useEffect(() => {
    window.__glassBenchRun = runAll;
    if (AUTO) {
      const t = setTimeout(runAll, 1500); // (the engine loads and takes its first page picture)
      return () => clearTimeout(t);
    }
    return undefined;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const setBaseline = () => {
    if (!results) return;
    const next = { ...load() };
    next[keyOf()] = { ...next[keyOf()], baseline: results };
    save(next);
    setStore(next);
  };
  const clearSaved = () => {
    const next = { ...load() };
    delete next[keyOf()];
    save(next);
    setStore(next);
  };
  const toggleHud = () => {
    if (hud) glassPerf.hideHud();
    else glassPerf.showHud({ corner: 'top-right' });
    setHud(!hud);
  };

  const config = useMemo(
    () => ({
      global: {
        root: '#bench-root',
        background: 'auto',
        // WebGL glass at every width (phones too), unless ?css=1 asks for the CSS fallback
        ...(CSS_ONLY ? { mobileQuery: 'all', mobileLayers: [] } : { mobileQuery: null }),
      },
    }),
    [],
  );

  return (
    <GlassProvider config={config} scheme="light" root="#bench-root">
      <Page tick={tick} />
      <div className="bench-glass-layer">
        {Array.from({ length: N }, (_, i) => (
          <BenchGlass key={i} i={i} handles={handles} />
        ))}
      </div>
      <div className="bench-switches">
        {switches.map((on, i) => (
          <GlassSwitch key={i} checked={on} onChange={(v) => setSwitches((s) => s.map((x, j) => (j === i ? v : x)))} />
        ))}
      </div>
      <Panel
        {...{ running, results, prior, collapsed, setCollapsed, hud, toggleHud, setBaseline, clearSaved }}
        baselineSet={!!store[keyOf()]?.baseline}
        run={runAll}
        stop={() => stopRef.current?.()}
      />
    </GlassProvider>
  );
}

function Delta({ now, was, lowerIsBetter = true, unit = '' }) {
  if (now == null) return <td className="muted">–</td>;
  if (was == null) return <td>{now}{unit}</td>;
  const d = now - was;
  const rel = was ? Math.abs(d) / Math.abs(was) : Math.abs(d) > 0 ? 1 : 0;
  // (under 5 % or a tenth of a ms: noise)
  const cls = rel < 0.05 || Math.abs(d) < 0.1 ? '' : (d < 0) === lowerIsBetter ? 'better' : 'worse';
  return (
    <td className={cls} title={`was ${was}${unit}`}>
      {now}
      {unit}
      {cls && <span className="muted"> {d > 0 ? '+' : ''}{r1(d)}</span>}
    </td>
  );
}

function Panel({ running, results, prior, collapsed, setCollapsed, hud, toggleHud, setBaseline, clearSaved, baselineSet, run, stop }) {
  const was = (name) => prior?.runs?.find((r) => r.scenario === name);
  const copy = () => navigator.clipboard?.writeText(JSON.stringify(results, null, 2)).catch(() => {});
  return (
    <div className={`bench-panel${collapsed ? ' collapsed' : ''}`} data-glass-ignore="">
      <div>
        <b>Glassparency bench</b> <span className="muted">v{GLASS_VERSION} · n={N} · {MS} ms{CSS_ONLY ? ' · css' : ''}</span>{' '}
        <button onClick={() => setCollapsed(!collapsed)}>{collapsed ? 'show' : 'hide'}</button>
      </div>
      <div className="bench-body">
        <div>
          <button disabled={!!running} onClick={run}>Run {ONLY.length === SCENARIOS.length ? 'all' : ONLY.join(', ')}</button>
          {running && <button onClick={stop}>Stop</button>}
          <button onClick={toggleHud}>{hud ? 'Hide' : 'Show'} HUD</button>
          <button disabled={!results || !!running} onClick={setBaseline}>Set baseline</button>
          <button disabled={!results} onClick={copy}>Copy JSON</button>
          <button onClick={clearSaved}>Forget saved</button>
        </div>
        <div className="muted">
          {running ? `running: ${running}…` : results ? 'done' : 'ready'} · compared with {prior ? (baselineSet ? 'baseline' : 'last run') : 'nothing yet'}
          {prior ? ` (${prior.env.at.slice(0, 16).replace('T', ' ')})` : ''}
        </div>
        {results && (
          <table>
            <thead>
              <tr>
                <th>scenario</th>
                <th>fps</th>
                <th>p95 ms</th>
                <th>drop %</th>
                <th>eng fr</th>
                <th>frame avg</th>
                <th>frame p95</th>
                <th>paint</th>
                <th>upload</th>
                <th>copy</th>
                <th>gpu</th>
                <th>pics</th>
                <th>long</th>
              </tr>
            </thead>
            <tbody>
              {results.runs.map((r) => {
                const w = was(r.scenario);
                return (
                  <tr key={r.scenario}>
                    <td>{r.scenario}</td>
                    <Delta now={r.fps} was={w?.fps} lowerIsBetter={false} />
                    <Delta now={r.frameP95} was={w?.frameP95} />
                    <Delta now={r.droppedPct} was={w?.droppedPct} />
                    <td>{r.engineFrames}</td>
                    <Delta now={r.phases.frame.avg} was={w?.phases.frame.avg} />
                    <Delta now={r.phases.frame.p95} was={w?.phases.frame.p95} />
                    <Delta now={r.phases.paint.avg} was={w?.phases.paint.avg} />
                    <Delta now={r.phases.upload.avg} was={w?.phases.upload.avg} />
                    <Delta now={r.phases.copy.avg} was={w?.phases.copy.avg} />
                    <Delta now={r.gpu?.avg ?? null} was={w?.gpu?.avg} />
                    <td>{r.snapshots.n ? `${r.snapshots.n}·${r.snapshots.avg}` : 0}</td>
                    <td>{r.longTasks.n}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <div className="muted" style={{ marginTop: 6, whiteSpace: 'normal' }}>
          fps / p95 / drop: the display's own frames. frame…copy: CPU ms per engine frame (avg). gpu: GPU ms per engine frame (Chrome / Edge desktop
          only). pics: page pictures taken · avg ms. long: main-thread tasks over 50 ms. Green / red: 5 % better / worse than the comparison.
        </div>
      </div>
    </div>
  );
}

createRoot(document.getElementById('bench-app')).render(
  <StrictMode>
    <Bench />
  </StrictMode>,
);
