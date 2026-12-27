/**
 * =============================================================================
 * v2/devtools.js — "glassparency/devtools" for Glassparency 2.0
 * =============================================================================
 * Tuning + debugging helpers, kept out of the main entry: per-group overrides
 * (setGlassOverride…), forced states, the raw config, the settings schema,
 * live / WebGL stats, getGlassInfo(el) and loseGlassContext(). The same names
 * 1.5.3's devtools entry had, on the 2.0 engine (./legacy/devtools.js, drawn
 * through ./legacy/bridge, which ./legacy/index.js loads).
 * =============================================================================
 */
import './legacy/index.js';

export * from './legacy/devtools.js';

// 2.1: frame-phase timers and the perf HUD (./perfHud.js)
export { glassPerf } from './perfHud.js';
