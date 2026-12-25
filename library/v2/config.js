/**
 * =============================================================================
 * v2/config.js — the Glassparency 2.0 config: SwiftUI's modifiers, as data
 * =============================================================================
 * Every 2.0 control is a measured copy of its iOS 27 SwiftUI twin, so its
 * settings are the MODIFIERS that twin has in SwiftUI, with the same names and
 * the same choices: `controls.toggle.tint` does what `.tint(...)` does on a
 * Toggle, `controls.button.buttonStyle: "glassProminent"` what
 * `.buttonStyle(.glassProminent)` does on a Button. Apple's measured
 * materials (grades, Snell bezel, frost, rim) are NOT config: they live in
 * materials.js, one set per control and scheme. A control's `tune` prop stays
 * as the advanced, per-instance escape hatch.
 *
 * The config (glass.config.json is the built-in one, = Apple's defaults):
 *   colorScheme   'auto' | 'light' | 'dark'   (.preferredColorScheme)
 *   tint          app-wide .tint (null = each control's own Apple colour)
 *   controlSize   app-wide .controlSize
 *   glass         defaults of .glassEffect(...) (<Glass> / useGlass):
 *                 variant 'regular' | 'clear', tint, shape 'capsule' |
 *                 'circle' | 'rect', cornerRadius (for 'rect')
 *   controls      per control: button { buttonStyle, controlSize, tint },
 *                 toggle / slider / tabView / progressView { tint },
 *                 textField { textFieldStyle }, sheet { presentationDetents }
 * A colour is one CSS colour, one of Apple's names ('blue', 'green', ...
 * where the control knows them), or { light, dark } (an asset-catalog colour
 * with Any / Dark appearances).
 *
 * Order of precedence (later wins), like the SwiftUI environment — config =
 * a modifier on a parent view, a prop = the modifier on that one view:
 *   built-in -> configureGlass -> addGlassPresets / applyGlassLook
 *   -> <GlassProvider config> -> the control's own props.
 * A value of null means "not set here": the control falls back to the
 * app-wide value (tint, controlSize), then to Apple's own default.
 *
 * Every value is checked against GLASS_SCHEMA: an unknown or unusable value
 * is skipped with ONE console warning, so a typo never breaks the page. A
 * 1.5.x config (defaults / groups / themes / global, renderer keys like
 * thickness or bevel) still loads: those keys are ignored, warned once each.
 * =============================================================================
 */
import { configureGlass as legacyConfigure, addGlassPresets as legacyPresets } from './legacy/config';
import BUILT_IN from './glass.config.json';

// --- The schema: every setting, its type and its SwiftUI modifier ------------
// type: 'enum' (values), 'color', 'detents'. `modifier` is the SwiftUI
// spelling it stands for (the Config builder shows it).
const TINT = { type: 'color', label: 'Tint', modifier: '.tint(_:)' };
const SIZE = { type: 'enum', values: ['mini', 'small', 'regular', 'large', 'extraLarge'], label: 'Control size', modifier: '.controlSize(_:)' };
export const GLASS_SCHEMA = {
  app: {
    colorScheme: { type: 'enum', values: ['auto', 'light', 'dark'], label: 'Color scheme', modifier: '.preferredColorScheme(_:)' },
    tint: TINT,
    controlSize: SIZE,
  },
  glass: {
    variant: { type: 'enum', values: ['regular', 'clear'], label: 'Glass', modifier: '.glassEffect(.regular / .clear)' },
    tint: { ...TINT, modifier: '.glassEffect(.regular.tint(_:))' },
    shape: { type: 'enum', values: ['capsule', 'circle', 'rect'], label: 'Shape', modifier: '.glassEffect(_:in:)' },
    cornerRadius: { type: 'number', min: 0, max: 200, label: 'Corner radius (rect)', modifier: '.rect(cornerRadius:)' },
  },
  controls: {
    button: {
      buttonStyle: { type: 'enum', values: ['glass', 'glassProminent'], label: 'Button style', modifier: '.buttonStyle(_:)' },
      controlSize: SIZE,
      tint: TINT,
    },
    toggle: { tint: TINT },
    slider: { tint: TINT },
    tabView: { tint: TINT },
    progressView: { tint: TINT },
    textField: { textFieldStyle: { type: 'enum', values: ['automatic', 'roundedBorder'], label: 'Text field style', modifier: '.textFieldStyle(_:)' } },
    sheet: { presentationDetents: { type: 'detents', values: ['small', 'medium', 'large'], label: 'Detents', modifier: '.presentationDetents(_:)' } },
  },
};
/** The control states a tool can force (SwiftUI's .disabled). */
export const GLASS_STATE_KEYS = ['disabled'];

/** Settings that fall back to the app-wide value when a control leaves them null. */
const INHERITED = ['tint', 'controlSize'];

// 1.5.x layout: defaults / groups / themes / global. 2.0's own controls don't
// read it, but 1.5's controls (v2/legacy, on the 2.0 engine) do: these blocks
// are handed to the legacy config (legacy/config.js) instead of being dropped.
const OLD_LAYOUT = ['defaults', 'groups', 'themes', 'global', 'looks'];
/** The 1.5-layout part of a config (null = none). */
export function legacyPart(config) {
  if (!config || typeof config !== 'object') return null;
  const out = {};
  for (const k of OLD_LAYOUT) if (config[k] !== undefined) out[k] = config[k];
  return Object.keys(out).length ? out : null;
}

// --- Warnings: once per problem ----------------------------------------------
const warned = new Set();
function warn(msg) {
  if (warned.has(msg)) return;
  warned.add(msg);
  console.warn(`glassparency 2.0: ${msg}`);
}

// --- Checking a config against the schema ------------------------------------
const isColour = (v) => typeof v === 'string' || (v && typeof v === 'object' && typeof v.light === 'string' && typeof v.dark === 'string');

/** One value against its schema entry: the value, or undefined (+ a warning). */
function checkValue(path, entry, v) {
  if (v === null || v === undefined) return v; // null = not set here
  const bad = () => warn(`${path}: ${JSON.stringify(v)} is not a valid value, skipped`);
  if (entry.type === 'enum') return entry.values.includes(v) ? v : bad();
  if (entry.type === 'color') return isColour(v) ? v : bad();
  if (entry.type === 'number') return typeof v === 'number' && Number.isFinite(v) ? Math.min(entry.max, Math.max(entry.min, v)) : bad();
  if (entry.type === 'detents') {
    const list = (Array.isArray(v) ? v : [v]).filter((d) => entry.values.includes(d));
    return list.length ? list : bad();
  }
  return v;
}

/** Copies the keys of `obj` that `schema` knows, checked; warns about the rest. */
function checkBlock(path, schema, obj) {
  const out = {};
  if (!obj || typeof obj !== 'object') return out;
  for (const [k, v] of Object.entries(obj)) {
    if (!schema[k]) {
      warn(`${path ? `${path}.` : ''}${k} is not a 2.0 setting (a 1.5.x renderer key?), ignored`);
      continue;
    }
    const c = checkValue(`${path ? `${path}.` : ''}${k}`, schema[k], v);
    if (c !== undefined) out[k] = c;
  }
  return out;
}

/** A whole config, checked: only what the schema knows survives. */
export function checkGlassConfig(config) {
  if (!config || typeof config !== 'object') return {};
  const out = {};
  const app = {};
  for (const [k, v] of Object.entries(config)) {
    if (k === 'glass') out.glass = checkBlock('glass', GLASS_SCHEMA.glass, v);
    else if (k === 'controls') {
      out.controls = {};
      for (const [name, block] of Object.entries(v || {})) {
        if (!GLASS_SCHEMA.controls[name]) warn(`controls.${name} is not a 2.0 control, ignored`);
        else out.controls[name] = checkBlock(`controls.${name}`, GLASS_SCHEMA.controls[name], block);
      }
    } else if (OLD_LAYOUT.includes(k)) {
      // 1.5 layout: configureGlass / addGlassPresets / GlassProvider hand it to
      // the 1.5 controls (legacyPart); 2.0's own controls don't read it
    }
    else app[k] = v;
  }
  Object.assign(out, checkBlock('', GLASS_SCHEMA.app, app));
  return out;
}

/** Deep merge of two checked configs (arrays and colour objects are values). */
function merge(a, b) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b || {})) {
    if (v === undefined) continue;
    const plainObj = v && typeof v === 'object' && !Array.isArray(v) && !isColourPair(v);
    out[k] = plainObj ? merge(a?.[k] || {}, v) : v;
  }
  return out;
}
const isColourPair = (v) => typeof v.light === 'string' && typeof v.dark === 'string';

// --- The live config: built-in + site + presets --------------------------------
const builtIn = checkGlassConfig(BUILT_IN);
let site = {};
let presets = []; // [{ id, config }] in the order added
let version = 0;
let cache = null;
const listeners = new Set();

function changed() {
  version++;
  cache = null;
  listeners.forEach((fn) => fn());
}

/** Built-in + configureGlass + presets, merged (not the provider's config). */
export function getGlassConfig() {
  if (!cache) cache = presets.reduce((acc, p) => merge(acc, p.config), merge(builtIn, site));
  return cache;
}

/**
 * Merges a site's config over the built-in one (deep: list only what you
 * change). Call it again to change more; { replace: true } starts over from
 * the built-in config.
 */
export function configureGlass(config, { replace = false } = {}) {
  // 1.5 layout (defaults / groups / themes / global) -> the 1.5 controls
  const old = legacyPart(config);
  if (old || replace) legacyConfigure(old, { silent: false });
  const checked = checkGlassConfig(config);
  site = replace ? checked : merge(site, checked);
  changed();
}

/** A removable config layer (over configureGlass). Returns its remover. */
export function addGlassPresets(config) {
  const entry = { id: Symbol('preset'), config: checkGlassConfig(config) };
  presets = [...presets, entry];
  // 1.5 layout -> a preset pack of the 1.5 controls' config, removed with this one
  const old = legacyPart(config);
  const offOld = old ? legacyPresets(old) : () => {};
  changed();
  return () => {
    presets = presets.filter((p) => p !== entry);
    offOld();
    changed();
  };
}

// --- Looks: 1.5's names, Apple's materials --------------------------------------
// clear = .clear, frosted = .regular, tinted = .regular.tint(color),
// smoke = .regular tinted Apple's dark grey (systemGray5, dark).
export const LOOK_NAMES = ['clear', 'frosted', 'tinted', 'smoke'];
export const DEFAULT_LOOK_COLOR = '#0088ff';
const SMOKE = 'rgb(44,44,46)';
let look = null; // { name, color, remove }

/** Sets the default glass material for every <Glass> / useGlass (1.5's looks). */
export function applyGlassLook(name, { color = DEFAULT_LOOK_COLOR } = {}) {
  look?.remove();
  look = null;
  if (!name) return;
  if (!LOOK_NAMES.includes(name)) {
    warn(`applyGlassLook: unknown look "${name}" (${LOOK_NAMES.join(', ')})`);
    return;
  }
  const glass =
    name === 'clear' ? { variant: 'clear', tint: null } : name === 'tinted' ? { variant: 'regular', tint: color } : name === 'smoke' ? { variant: 'regular', tint: SMOKE } : { variant: 'regular', tint: null };
  look = { name, color, remove: addGlassPresets({ glass }) };
}
/** The look applyGlassLook set: { name, color } or null. */
export const getGlassLook = () => (look ? { name: look.name, color: look.color } : null);

/** Calls fn after every config change. Returns the unsubscribe. */
export function subscribeGlassConfig(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export const getGlassConfigVersion = () => version;

// --- Resolving one control's settings ----------------------------------------
/** A colour for the scheme: { light, dark } picks one, a plain value stays. */
export function schemeColour(v, dark) {
  return v && typeof v === 'object' && !Array.isArray(v) ? (dark ? v.dark : v.light) : v;
}

/**
 * The settings one control uses: `control` is a key of GLASS_SCHEMA.controls,
 * or 'glass' (.glassEffect). `props` are the control's own props in SwiftUI
 * names (undefined = not given). `provider` is a <GlassProvider config> (already
 * checked), `dark` picks { light, dark } colours. A setting left null
 * everywhere stays null: the control then uses Apple's own default.
 */
export function resolveGlass(control, props = {}, { provider, dark = false } = {}) {
  const schema = control === 'glass' ? GLASS_SCHEMA.glass : GLASS_SCHEMA.controls[control];
  if (!schema) {
    warn(`resolveGlass: unknown control "${control}"`);
    return {};
  }
  const layers = provider ? [getGlassConfig(), provider] : [getGlassConfig()];
  const block = (cfg) => (control === 'glass' ? cfg.glass : cfg.controls?.[control]);
  const pick = (get) => {
    let v = null;
    for (const cfg of layers) {
      const x = get(cfg);
      if (x !== undefined && x !== null) v = x;
    }
    return v;
  };
  const out = {};
  for (const key of Object.keys(schema)) {
    let v = props[key] !== undefined && props[key] !== null ? props[key] : pick((cfg) => block(cfg)?.[key]);
    if ((v === null || v === undefined) && INHERITED.includes(key) && control !== 'glass') v = pick((cfg) => cfg[key]);
    out[key] = schemeColour(v ?? null, dark);
  }
  return out;
}

/** The app-wide colour scheme setting ('auto' | 'light' | 'dark'). */
export function configScheme(provider) {
  return provider?.colorScheme || getGlassConfig().colorScheme || 'auto';
}
