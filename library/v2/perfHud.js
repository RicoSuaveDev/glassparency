/**
 * =============================================================================
 * v2/perfHud.js — glassPerf: the engine's frame-phase timers + an on-page HUD
 * =============================================================================
 * From "glassparency/devtools":
 *
 *   import { glassPerf } from 'glassparency/devtools';
 *   glassPerf.showHud();          // start recording + a small panel, top right
 *   glassPerf.summary(sinceMs);   // the numbers (see engine/perf.js perfSummary)
 *   glassPerf.hideHud(); glassPerf.stop();
 *
 * The HUD shows, over the last 2 s: the display's frame rate and its slowest
 * frame (its own requestAnimationFrame loop, so it counts frames the browser
 * dropped for any reason), engine frames, each phase's avg / p95 ms per engine
 * frame, GPU ms (where the browser has a GPU timer), uploads, the last page
 * picture and long main-thread tasks. Plain HTML, not glass: it never
 * shows up in the page picture ([data-glass-ignore]) and costs nothing to draw.
 * =============================================================================
 */
import { perf, perfReset, perfStart, perfStop, perfSummary } from './engine/perf.js';

const WINDOW_MS = 2000;
let hud = null;

/** The display's frame intervals (ms), from a rAF loop of our own, while the HUD or a meter runs. */
function frameMeter() {
  const intervals = [];
  let raf = 0;
  let last = 0;
  const tick = (now) => {
    if (last) {
      intervals.push({ at: now, ms: now - last });
      if (intervals.length > 2000) intervals.splice(0, intervals.length - 2000);
    }
    last = now;
    raf = requestAnimationFrame(tick);
  };
  return {
    start() {
      if (!raf) raf = requestAnimationFrame(tick);
    },
    stop() {
      cancelAnimationFrame(raf);
      raf = 0;
      last = 0;
    },
    reset() {
      intervals.length = 0;
    },
    since(t) {
      return intervals.filter((i) => i.at >= t).map((i) => i.ms);
    },
  };
}

const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '–');

function render(el, meter) {
  const since = performance.now() - WINDOW_MS;
  const s = perfSummary(since);
  const iv = meter.since(since);
  const fps = iv.length ? (1000 * iv.length) / iv.reduce((a, b) => a + b, 0) : 0;
  const worst = iv.length ? Math.max(...iv) : 0;
  const rows = perf.phases
    .concat('frame')
    .map((p) => {
      const st = s.phases[p];
      return `<tr${p === 'frame' ? ' style="font-weight:600"' : ''}><td>${p}</td><td>${fmt(st.avg, 2)}</td><td>${fmt(st.p95, 2)}</td><td>${fmt(st.max, 1)}</td></tr>`;
    })
    .join('');
  const lastSnap = perf.snapshots[perf.snapshots.length - 1];
  const mb = (s.texels * 4) / 1e6 / (WINDOW_MS / 1000);
  el.innerHTML = `
    <div style="display:flex;justify-content:space-between;gap:8px"><b>glass perf</b><span>${fmt(fps, 0)} fps · worst ${fmt(worst, 0)} ms</span></div>
    <div style="opacity:.7">${s.frames} engine frames / 2 s · ${s.views} drawn · ${s.skipped} skipped</div>
    <table style="border-collapse:collapse;width:100%;margin:4px 0">
      <tr style="opacity:.6"><td>ms / frame</td><td>avg</td><td>p95</td><td>max</td></tr>${rows}
    </table>
    <div>gpu ${s.gpu ? `${fmt(s.gpu.avg, 2)} avg · ${fmt(s.gpu.p95, 2)} p95` : perf.gpuTimer ? '(waiting)' : 'n/a (no timer query)'}</div>
    <div>uploads ${s.uploads} · ${fmt(mb, 1)} MB/s</div>
    <div>picture ${lastSnap ? `${fmt(lastSnap.ms, 0)} ms last` : 'none yet'} · ${perf.snapshots.length} total</div>
    <div>long tasks ${s.long.n} / 2 s${s.long.n ? ` · worst ${fmt(s.long.max, 0)} ms` : ''}</div>
    <div style="opacity:.6;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${perf.renderer}">${perf.renderer || ''} · dpr ${devicePixelRatio}</div>`;
}

export const glassPerf = {
  /** Records the engine's frame phases from now on (clears what was recorded). */
  start: perfStart,
  stop: perfStop,
  reset: perfReset,
  /** @param {number} [since] performance.now() ms; 0 = everything recorded */
  summary: perfSummary,
  /** The raw records: { frames, snapshots, long, renderer, gpuTimer }. */
  get data() {
    return { frames: perf.frames, snapshots: perf.snapshots, long: perf.long, renderer: perf.renderer, gpuTimer: perf.gpuTimer };
  },
  get recording() {
    return perf.on;
  },
  /** A meter of the display's own frame intervals (see frameMeter). */
  frameMeter,
  /** Starts recording and shows the HUD (top right, or `corner`). */
  showHud({ corner = 'top-right' } = {}) {
    if (typeof document === 'undefined' || hud) return;
    if (!perf.on) perfStart();
    const el = document.createElement('div');
    el.setAttribute('data-glass-ignore', '');
    el.setAttribute('aria-hidden', 'true');
    const [v, h] = corner.split('-');
    Object.assign(el.style, {
      position: 'fixed',
      [v]: '8px',
      [h]: '8px',
      zIndex: '2147483647',
      font: '11px/1.35 ui-monospace, SFMono-Regular, Menlo, monospace',
      color: '#e8e8e8',
      background: 'rgba(16,16,18,.86)',
      padding: '8px 10px',
      borderRadius: '8px',
      pointerEvents: 'none',
      minWidth: '230px',
      whiteSpace: 'nowrap',
    });
    document.body.appendChild(el);
    const meter = frameMeter();
    meter.start();
    const timer = setInterval(() => render(el, meter), 250);
    hud = { el, meter, timer };
  },
  hideHud() {
    if (!hud) return;
    clearInterval(hud.timer);
    hud.meter.stop();
    hud.el.remove();
    hud = null;
  },
};
