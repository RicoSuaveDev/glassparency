/**
 * =============================================================================
 * v2/legacy/devtools.js — 1.5's "glassparency/devtools" on the 2.0 engine
 * =============================================================================
 * The same tuning / debugging API as 1.5's devtools.js (copied), for the 1.5
 * controls in this folder: live overrides of a group's settings, forced
 * hover / pressed states, the raw config blocks, the render counters.
 *
 * Two things differ, because 2.0 has a different renderer:
 *   - getGlassInfo(el).renderer is "webgl" (the 2.0 engine draws it) or
 *     "css" (1.5's CSS fallback shows) — 2.0 has no live (SVG) glass;
 *   - loseGlassContext() can't reach the 2.0 engine's one shared WebGL
 *     context (it is not on the page): it resolves 0 and warns once. The
 *     engine restores itself after a real context loss.
 * =============================================================================
 */
export {
  setOverride as setGlassOverride,
  clearOverride as clearGlassOverride,
  getOverride as getGlassOverride,
  setStateOverride as setGlassStateOverride,
  setForcedState as setGlassForcedState,
  rawGroup as rawGlassGroup,
  rawThemeGroup as rawGlassThemeGroup,
  rawDefaults as rawGlassDefaults,
  groupNames as glassGroupNames,
  isColor as isGlassColor,
  // (API rework 2026-12-23: 1.5.3's devtools entry had these too — DBP's Glass lab reads
  // them; here they are 1.5.3's group config, the main entry's GLASS_SCHEMA is 2.0's)
  subscribeConfig as subscribeGlassConfig,
  SCHEMA as GLASS_SCHEMA,
  STATE_KEYS as GLASS_STATE_KEYS,
} from './config';
export { stats as glassStats } from './registry';
export { liveCount as glassLiveCount } from './live';

import { getEntry } from './registry';

/**
 * What the library knows about one 1.5 glass element (the showcase's
 * Inspector uses it): its group, how it is drawn, a copy of its props.
 * @returns {{ group: string, renderer: 'webgl'|'css', props: object } | null}
 */
export function getGlassInfo(el) {
  const id = Number(el?.dataset?.glassId);
  const e = id ? getEntry(id) : null;
  if (!e) return null;
  const renderer = e.el.hasAttribute('data-glass-drawn') ? 'webgl' : 'css';
  return { group: e.group, renderer, props: { ...(e.props || {}) } };
}

let lostWarned = false;
/**
 * 1.5's context-loss test. The 2.0 engine's single WebGL context is not on
 * the page, so there is nothing to lose from here: resolves 0 (warns once).
 * @returns {Promise<number>}
 */
export function loseGlassContext() {
  if (!lostWarned) {
    lostWarned = true;
    console.warn('glassparency 2.0: loseGlassContext() has no effect on the 2.0 engine (its one WebGL context is not on the page).');
  }
  return Promise.resolve(0);
}
