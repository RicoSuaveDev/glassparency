/**
 * =============================================================================
 * v2/engine/glassState.js — can the 2.0 engine draw here? (1.5.3's provider rules)
 * =============================================================================
 * Glassparency 1.5.3's GlassProvider decided, page-wide, whether WebGL glass
 * runs, showed the CSS glass when it couldn't, and recovered from a lost
 * graphics context. This is that decision for the 2.0 engine, in one place
 * every glass reads (engine/attachGlass.js, legacy/bridge.js, GlassProvider):
 *
 *   mode   'on'          the engine draws
 *          'fallback'    it can't run here (why: `reason`): CSS glass
 *          'recovering'  the WebGL context was lost: CSS glass until it is
 *                        back, then every glass is attached to a new engine
 *
 * blocker() is 1.5.3's (GlassProvider.jsx) without the mobile-layout check —
 * 2.0 draws its glass on phones too (decided 2026-12-14):
 *   global.enabled false · "Reduce transparency" · no hardware WebGL 2
 *   (failIfMajorPerformanceCaveat: a software / blocklisted GPU counts as none).
 *
 * Context loss (1.5.3's numbers): CSS glass shows while it is lost; every
 * RESTORE_WAIT_MS a fresh WebGL 2 context is tried (blocker()), at most
 * RESTORE_TRIES times; lost MAX_LOSSES times within LOSS_WINDOW_MS = a broken
 * GPU / driver: CSS glass for the rest of the session.
 *
 * Without a GlassProvider the first glass decides (blocker(), once): glass
 * still works on a page that never mounts one, as 2.0 did before.
 * =============================================================================
 */
import { getGlobal } from '../legacy/config';
import { setStatus } from '../legacy/registry';

const RESTORE_WAIT_MS = 3000; // (1.5.3) no restore this long → try a fresh context
const RESTORE_TRIES = 10; // (1.5.3) …this many times (≈ 30 s), then CSS glass for the session
const MAX_LOSSES = 3; // (1.5.3) lost this many times…
const LOSS_WINDOW_MS = 60000; // (1.5.3) …within this long = a broken GPU / driver

let state = { mode: 'starting', reason: 'starting' };
let lostForGood = null; // why the session stays on CSS glass (null = it doesn't)
const subs = new Set();
const lossTimes = [];
let retryTimer = 0;

/** matchMedia that never throws (1.5.3 safeMatch). */
function safeMatch(query) {
  try {
    return Boolean(window.matchMedia?.(query).matches);
  } catch {
    return false;
  }
}

/** Why the engine can't draw here (null = it can). 1.5.3's checks, phones allowed. */
export function blocker() {
  const g = getGlobal?.() || {};
  if (g.enabled === false) return 'switched off in the glass config (global.enabled)';
  if (typeof window === 'undefined' || typeof document === 'undefined') return 'no window';
  if (safeMatch('(prefers-reduced-transparency: reduce)')) return 'the system "Reduce transparency" setting is on';
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2', { failIfMajorPerformanceCaveat: true });
    if (!gl) return 'this browser has no (hardware) WebGL 2';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    return 'WebGL could not start';
  }
  return null;
}

function set(mode, reason = '') {
  if (state.mode === mode && state.reason === reason) return;
  state = { mode, reason };
  // 1.5.3's status (a tuning panel / devtools read it: registry.js getStatus)
  setStatus(mode === 'on' ? 'on' : mode === 'fallback' ? 'fallback' : 'loading', reason);
  for (const fn of [...subs]) fn(state);
}

/** 'on' | 'fallback' | 'recovering' (decided on first ask when no provider has). */
export function glassMode() {
  if (state.mode === 'starting') check();
  return state.mode;
}
export const glassState = () => (glassMode(), state);

/** Listen for mode changes; returns unsubscribe. */
export function onGlassMode(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

/**
 * Decide again (the provider calls this on mount, on a config change, when
 * "Reduce transparency" changes). A context being recovered is left to the
 * recovery below; a session that lost it for good stays on CSS glass.
 */
export function check() {
  if (lostForGood) return set('fallback', lostForGood);
  if (state.mode === 'recovering') return undefined;
  const why = blocker();
  return why ? set('fallback', why) : set('on', '');
}

/**
 * The engine's WebGL context was lost (engine.ts webglcontextlost: every
 * view's lost()). Called once per view: counted once per loss.
 */
export function contextLost(why = 'the WebGL context was lost') {
  if (state.mode === 'recovering' || lostForGood) return;
  const now = performance.now();
  while (lossTimes.length && now - lossTimes[0] >= LOSS_WINDOW_MS) lossTimes.shift();
  lossTimes.push(now);
  if (lossTimes.length >= MAX_LOSSES) {
    lostForGood = `${why}, ${MAX_LOSSES} times in a minute — CSS glass for this session`;
    set('fallback', lostForGood);
    return;
  }
  console.info(`glass: ${why} — showing CSS glass until it's back`);
  set('recovering', `${why} — waiting for the graphics card to come back`);
  // 1.5.3: some losses are never "restored" — the browser expects a new
  // context. Try a fresh one every RESTORE_WAIT_MS.
  let tries = 0;
  const retry = () => {
    if (state.mode !== 'recovering') return;
    tries += 1;
    if (blocker() === null) {
      console.info('glass: WebGL is back — rebuilding the glass');
      set('on', '');
    } else if (tries < RESTORE_TRIES) retryTimer = setTimeout(retry, RESTORE_WAIT_MS);
    else {
      lostForGood = `${why} and never came back`;
      set('fallback', lostForGood);
    }
  };
  clearTimeout(retryTimer);
  retryTimer = setTimeout(retry, RESTORE_WAIT_MS);
}
