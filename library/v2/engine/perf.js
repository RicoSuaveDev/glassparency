/**
 * =============================================================================
 * v2/engine/perf.js — frame-phase timers for the 2.0 engine (Glassparency 2.1)
 * =============================================================================
 * Off by default and close to free while off: every hook in engine.ts and
 * snapshot.js is one `if (perf.on)` check. Turned on by glassPerf.start()
 * ("glassparency/devtools"), the perf HUD or the benchmark page (bench.html).
 *
 * What is timed (CPU ms on the main thread, summed per engine frame):
 *   measure  v.lens(): the glass's own layout reads (getBoundingClientRect…)
 *   paint    refraction.paint(): "what is behind me" composed on a 2D canvas
 *            (drawBehind: the page picture's part + the backdrop pass)
 *   mirror   reflection.paint(): the walk of the page round the glass (rim)
 *   upload   canvas -> texture uploads (texSubImage2D + generateMipmap)
 *   draw     the GL draw calls (frost pass, glass, supersample resolve)
 *   copy     the shared GL canvas -> the glass's own 2D canvas (drawImage).
 *            GL is asynchronous: this copy waits for the GPU to finish, so
 *            GPU time that the draw calls queued tends to show up HERE.
 *   frame    the whole engine frame (all of the above + springs, lights…)
 * Per frame also: views drawn, views skipped (same frame as on the canvas),
 * uploads and the texels they sent.
 * gpu: when the browser has EXT_disjoint_timer_query_webgl2 (Chrome / Edge
 *   desktop; not Safari, not Firefox by default) the GPU time of each engine
 *   frame, a few frames late.
 * Snapshots (page pictures, snapshot.js): each one's duration, as events.
 * =============================================================================
 */

const RING = 1200;
const PHASES = ['measure', 'paint', 'mirror', 'upload', 'draw', 'copy'];

function blankFrame() {
  return { at: 0, frame: 0, measure: 0, paint: 0, mirror: 0, upload: 0, draw: 0, copy: 0, views: 0, skipped: 0, uploads: 0, texels: 0, gpu: -1 };
}

// One recorder per page, even when the main entry and "glassparency/devtools"
// were bundled apart (each with its own copy of this module).
const KEY = '__glassparencyPerf';
const root = typeof globalThis !== 'undefined' ? globalThis : {};
export const perf = (root[KEY] ??= {
  on: false,
  /** The frame being recorded (engine.ts adds to it between frameStart and frameEnd). */
  cur: blankFrame(),
  /** Finished engine frames, oldest first (at most RING). */
  frames: [],
  /** Page pictures: { at, ms }. */
  snapshots: [],
  /** Main-thread tasks over 50 ms seen while on: { at, ms } (Long Animation Frames / Long Tasks, where the browser has them). */
  long: [],
  /** GPU timer: set by the engine when the extension is there. */
  gpuTimer: false,
  /** Where the GL context came from: renderer string where the browser tells it. */
  renderer: '',
  phases: PHASES,
});

/** Adds the time since `t0` to a phase of the current frame. */
export function perfAdd(phase, t0) {
  perf.cur[phase] += performance.now() - t0;
}

export function perfFrameStart() {
  perf.cur = blankFrame();
  perf.cur.at = performance.now();
}

export function perfFrameEnd() {
  const f = perf.cur;
  f.frame = performance.now() - f.at;
  // A frame that drew nothing (everything was as on the canvas) still counts: it costs its JS.
  perf.frames.push(f);
  if (perf.frames.length > RING) perf.frames.splice(0, perf.frames.length - RING);
  return f;
}

export function perfSnapshot(ms) {
  if (!perf.on) return;
  perf.snapshots.push({ at: performance.now(), ms });
  if (perf.snapshots.length > 200) perf.snapshots.shift();
}

function observeLong() {
  if (perf.observing || typeof PerformanceObserver === 'undefined') return;
  const types = PerformanceObserver.supportedEntryTypes || [];
  const type = types.includes('long-animation-frame') ? 'long-animation-frame' : types.includes('longtask') ? 'longtask' : null;
  if (!type) return;
  const longObserver = new PerformanceObserver((list) => {
    if (!perf.on) return;
    for (const e of list.getEntries()) {
      perf.long.push({ at: e.startTime, ms: e.duration });
      if (perf.long.length > 200) perf.long.shift();
    }
  });
  try {
    longObserver.observe({ type, buffered: false });
    perf.observing = true; // (one observer per page, however many copies of this module)
  } catch {
    /* not observable here */
  }
}

/** Starts recording (and clears what was recorded). */
export function perfStart() {
  perfReset();
  perf.on = true;
  observeLong();
}

export function perfStop() {
  perf.on = false;
}

export function perfReset() {
  perf.frames.length = 0;
  perf.snapshots.length = 0;
  perf.long.length = 0;
  perf.cur = blankFrame();
}

const quantile = (sorted, q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : 0);
const stat = (values) => {
  const s = [...values].sort((a, b) => a - b);
  const sum = s.reduce((a, b) => a + b, 0);
  return { n: s.length, avg: s.length ? sum / s.length : 0, p50: quantile(s, 0.5), p95: quantile(s, 0.95), max: s.length ? s[s.length - 1] : 0, sum };
};

/**
 * What was recorded since `since` (performance.now() ms; 0 = all of it):
 * per phase avg / p50 / p95 / max ms per engine frame, the GPU time, the
 * counts, the snapshots and the long tasks.
 */
export function perfSummary(since = 0) {
  const fs = perf.frames.filter((f) => f.at >= since);
  const out = { frames: fs.length, phases: {}, gpu: null, views: 0, skipped: 0, uploads: 0, texels: 0, snapshots: null, long: null };
  for (const p of [...PHASES, 'frame']) out.phases[p] = stat(fs.map((f) => f[p]));
  const gpu = fs.map((f) => f.gpu).filter((g) => g >= 0);
  if (gpu.length) out.gpu = stat(gpu);
  for (const f of fs) {
    out.views += f.views;
    out.skipped += f.skipped;
    out.uploads += f.uploads;
    out.texels += f.texels;
  }
  const snaps = perf.snapshots.filter((s) => s.at >= since).map((s) => s.ms);
  out.snapshots = stat(snaps);
  const long = perf.long.filter((l) => l.at >= since).map((l) => l.ms);
  out.long = stat(long);
  return out;
}

// --- GPU timer (EXT_disjoint_timer_query_webgl2) ------------------------------
// One query per engine frame, read back a few frames later (results are never
// ready on the frame they were asked on). Disjoint results are dropped.
/** @param {WebGL2RenderingContext} gl */
export function perfGpuTimer(gl) {
  let ext = null;
  try {
    ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  } catch {
    ext = null;
  }
  try {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    perf.renderer = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  } catch {
    perf.renderer = '';
  }
  perf.gpuTimer = !!ext;
  if (!ext) return { begin() {}, end() {} };
  /** @type {{ q: WebGLQuery, frame: object }[]} */
  const pending = [];
  let open = null;
  const poll = () => {
    while (pending.length) {
      const { q, frame } = pending[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      pending.shift();
      const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
      const ns = gl.getQueryParameter(q, gl.QUERY_RESULT);
      if (!disjoint) frame.gpu = ns / 1e6;
      gl.deleteQuery(q);
    }
  };
  return {
    begin() {
      poll();
      if (open || pending.length > 8) return;
      const q = gl.createQuery();
      if (!q) return;
      gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
      open = q;
    },
    /** @param {object} frame the frame record the time belongs to */
    end(frame) {
      if (!open) return;
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      pending.push({ q: open, frame });
      open = null;
    },
  };
}
