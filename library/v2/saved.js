/**
 * =============================================================================
 * v2/saved.js — the user's glass tuner defaults, read by the library itself
 * =============================================================================
 * tuner-defaults.json is written by the glass tuner's "Save as defaults"
 * (reference/tuner/save-plugin.js, dev server only) every time the user saves,
 * so the library follows the tuner at once (Vite reloads the JSON): the
 * tuner's "Before (library now)" becomes what was just saved.
 *
 * The file holds the FULL lens the tuner drew for each glass, copied as is:
 *   effects.<scheme>.<kind>              .glassEffect kinds (Effect.jsx)
 *   effectsTintSet.<scheme>.<kind>       true = the tint colour itself was set
 *                                        in the tuner (it wins over the
 *                                        caller's `tint`)
 *   controls.<control>.<scheme>.<glass>  each control's glasses, each on its
 *                                        own (never shared between glasses)
 * A glass with no entry keeps the library's measured lens.
 * =============================================================================
 */
import SAVED from './tuner-defaults.json';

const sc = (dark) => (dark ? 'dark' : 'light');
const copy = (v) => (v ? structuredClone(v) : null);

/** The saved lens of one .glassEffect kind, or null. */
export function savedEffect(dark, kind) {
  return copy(SAVED.effects?.[sc(dark)]?.[kind]);
}
/** Whether the tint colour of that kind was set in the tuner. */
export function savedEffectTintSet(dark, kind) {
  return !!SAVED.effectsTintSet?.[sc(dark)]?.[kind];
}
/** The saved lens of one glass of one control, or `fallback` when none was saved. */
export function savedLens(control, glass, dark, fallback) {
  return copy(SAVED.controls?.[control]?.[sc(dark)]?.[glass]) ?? fallback;
}
