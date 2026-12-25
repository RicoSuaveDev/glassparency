/**
 * =============================================================================
 * glass/config.js — Reads glass.config.json and works out each element's look
 * =============================================================================
 * Order of precedence (later wins):
 *   defaults  →  themes[theme].defaults
 *   →  groups[group]  →  themes[theme].groups[group]
 *   →  props passed to useGlass()/<Glass>
 *   →  runtime overrides (a live tuning panel — setGlassOverride…)
 *   →  the hover / pressed / disabled block for the element's current state
 *
 * THEMES (light / dark mode): the top-level settings are the LIGHT look.
 * "themes": { "dark": { "defaults": {…}, "groups": { "card": {…} } } } lists
 * only what changes in dark mode (mostly tint / border / shadow / rim light).
 * The theme is worked out from the page (see readTheme: global.theme, then
 * <html data-theme="…"> — what most theme switchers set — then
 * a "dark" class, then the page's CSS color-scheme) and watched, so switching
 * theme re-resolves every glass element live. The library never imports the
 * app's theme code.
 *
 * WHERE THE CONFIG COMES FROM: glass.config.json is the built-in config
 * (the presets: every built-in group's tuning). configureGlass(config) — or <GlassProvider config={…}> —
 * deep-merges a site's own config on top of it, so a site only lists what
 * it changes.
 *
 * Every value is checked against SCHEMA: numbers are clamped to a safe range
 * and anything unusable falls back to the default with a console warning
 * (once per problem), so a typo in the JSON can never break the page.
 *
 * Saving glass.config.json while `npm run dev` is running hot-reloads it —
 * see the import.meta.hot block at the bottom.
 * =============================================================================
 */
import rawConfig from './glass.config.json';
import { isCustomShape, normalizeShape } from './sdfShape';

// --- What each property may be --------------------------------------------------
// type: 'number' (with min/max), 'enum' (one of values), 'color' (#hex or
// {from, via?, to, angle}), 'size' ({x, y}), 'sides' ({top, right, bottom,
// left}), 'bool', 'string' (nullable), 'radius' (px number or "auto"),
// 'layer', 'tier'. A live tuning panel can build its controls from this table too.
export const SCHEMA = {
  enabled: { type: 'bool', label: 'Enabled', section: 'General' },
  layer: { type: 'layer', label: 'Layer', section: 'General' },
  tier: { type: 'tier', label: 'Tier', section: 'General' },
  // How floating glass sees the page: live (Chromium, real time) or WebGL
  // (+ page snapshots). See live.js.
  sampler: { type: 'enum', values: ['auto', 'webgl', 'live'], default: 'auto', label: 'Sampler (live = real-time, Chromium)', section: 'General' },
  // The look family (see STYLES below): default = Apple's (the group's own
  // values), crystal = clearer, thicker glass, frosted = milky, heavily
  // frosted glass in the group's own tint colour. A control's parts (a tab
  // bar's lens, a switch's knob, a checkbox's tick box…) follow its style.
  style: { type: 'enum', values: ['default', 'crystal', 'frosted'], default: 'default', label: 'Style', section: 'General' },

  shape: { type: 'enum', values: ['rectangle', 'roundedRectangle', 'circle', 'capsule'], default: 'roundedRectangle', label: 'Shape', section: 'Shape' },
  // auto = the element's CSS corner radius (16px if its corners are square).
  radius: { type: 'radius', min: 0, max: 200, step: 1, label: 'Corner radius (px, or auto)', section: 'Shape' },
  // The OUTLINE's corners (profile below only shapes the rim's lens curve):
  // round = quarter circles (CSS border-radius); squircle = Apple-style
  // continuous-curvature corners (a superellipse, n = 4, bending over 1.6 ×
  // the radius — rim.js). Rounded rectangles only; circles / capsules stay round.
  corners: { type: 'enum', values: ['round', 'squircle'], default: 'round', label: 'Corners', section: 'Shape' },
  scale: { type: 'size', min: 0.5, max: 1.5, step: 0.01, label: 'Scale X / Y', section: 'Shape' },
  // Hide the rim on some sides: the slab is extended past the element by this
  // many px and cut off at the element's edge (for full-width bars).
  bleed: { type: 'sides', min: 0, max: 200, step: 1, label: 'Hide rim (px past edge)', section: 'Shape' },
  // Space around the glass: the element — glass and content together — moves
  // in by this much (e.g. a header floating as a capsule with a gap round it).
  padding: { type: 'sides', min: 0, max: 200, step: 1, label: 'Padding (space around the glass, px)', section: 'Shape' },

  thickness: { type: 'number', min: 0, max: 120, step: 1, label: 'Thickness', section: 'Glass' },
  // Up to 120: big round lenses (e.g. a draggable glass orb) need a wide rim. shapes.js
  // clamps it to the shape's corner radius, so large values are safe.
  bevel: { type: 'number', min: 0, max: 120, step: 0.5, label: 'Edge bevel (px)', section: 'Glass' },
  bevelSegments: { type: 'number', min: 1, max: 16, step: 1, label: 'Bevel smoothness', section: 'Glass', integer: true },
  // Shape of the rim's curve. squircle = Apple-style lens: flat for most of
  // the rim, then curving away sharply at the very edge (wide, smooth bend).
  // classic = a plain quarter circle (the original look).
  profile: { type: 'enum', values: ['squircle', 'classic'], default: 'squircle', label: 'Rim curve', section: 'Glass' },
  ior: { type: 'number', min: 1, max: 2.5, step: 0.01, label: 'IOR (refraction)', section: 'Glass' },
  // Lens that SHRINKS what's behind it (Apple's switch knob: the track looks
  // smaller through the glass, with a clear band of page round it), or —
  // negative — MAGNIFIES it (Apple's tab-bar lens while dragged).
  // 0 = off, 0.2 = things look 20% smaller, −0.15 = 15% bigger.
  minify: { type: 'number', min: -0.5, max: 0.5, step: 0.01, label: 'Shrink (+) / magnify (−) what’s behind', section: 'Glass' },
  chromaticAberration: { type: 'number', min: 0, max: 1, step: 0.005, label: 'Chromatic aberration', section: 'Glass' },
  anisotropy: { type: 'number', min: 0, max: 1, step: 0.01, label: 'Anisotropy (smear)', section: 'Glass' },
  roughness: { type: 'number', min: 0, max: 1, step: 0.01, label: 'Roughness (grain)', section: 'Glass' },
  blur: { type: 'number', min: 0, max: 64, step: 1, label: 'Frost blur (px)', section: 'Glass' },
  distortion: { type: 'number', min: 0, max: 2, step: 0.01, label: 'Distortion', section: 'Glass' },
  distortionScale: { type: 'number', min: 0.01, max: 2, step: 0.01, label: 'Distortion scale', section: 'Glass' },
  temporalDistortion: { type: 'number', min: 0, max: 1, step: 0.01, label: 'Moving distortion', section: 'Glass' },
  samples: { type: 'number', min: 1, max: 16, step: 1, label: 'Samples (quality)', section: 'Glass', integer: true },
  reflection: { type: 'number', min: 0, max: 3, step: 0.05, label: 'Edge reflection', section: 'Glass' },
  saturation: { type: 'number', min: 0, max: 3, step: 0.05, label: 'Saturation of what’s behind', section: 'Glass' },
  brightness: { type: 'number', min: 0.5, max: 1.5, step: 0.01, label: 'Brightness of what’s behind', section: 'Glass' },

  // Specular rim: the bright hairline round the edge, lit from lightAngle.
  rimLight: { type: 'number', min: 0, max: 1, step: 0.01, label: 'Rim highlight', section: 'Light' },
  rimWidth: { type: 'number', min: 0.5, max: 8, step: 0.25, label: 'Rim highlight width (px)', section: 'Light' },
  lightAngle: { type: 'number', min: -180, max: 180, step: 1, label: 'Light direction (deg, −45 = top-left)', section: 'Light' },
  // Pointer / tilt highlight (lightFollow.js — OPT-IN): the rim light turns
  // towards the mouse pointer ("pointer") or follows how the phone is tilted
  // ("tilt" — iOS needs enableTiltHighlight() from a tap first); "auto" =
  // pointer on devices with a mouse, tilt on touch screens. Sprung, and off
  // with prefers-reduced-motion. lightFollowAmount: how far it turns (0–1).
  lightFollow: { type: 'enum', values: ['off', 'auto', 'pointer', 'tilt'], default: 'off', label: 'Light follows pointer / tilt', section: 'Light' },
  lightFollowAmount: { type: 'number', min: 0, max: 1, step: 0.01, label: 'Light follow amount', section: 'Light' },
  innerGlow: { type: 'number', min: 0, max: 1, step: 0.01, label: 'Inner glow', section: 'Light' },
  // Press: the control grows a little and lights up from where it's touched.
  pressScale: { type: 'number', min: 0.8, max: 1.2, step: 0.005, label: 'Grow when pressed', section: 'Light' },
  pressGlow: { type: 'number', min: 0, max: 1, step: 0.01, label: 'Glow when pressed', section: 'Light' },

  // Squish & stretch (squish.js): Apple's jelly-like glass. While pressed the
  // glass swells (squishGrow) and is pulled towards the pointer — stretching
  // along the pull and thinning across it — then wobbles back on release.
  // squish 0 = off (the plain pressScale grow is used instead).
  squish: { type: 'number', min: 0, max: 1, step: 0.01, label: 'Squish & stretch (0 = off)', section: 'Squish' },
  squishGrow: { type: 'number', min: 1, max: 1.6, step: 0.01, label: 'Swell when pressed', section: 'Squish' },
  squishPull: { type: 'number', min: 0, max: 60, step: 1, label: 'Pull towards the pointer (px)', section: 'Squish' },
  squishBounce: { type: 'number', min: 0, max: 1, step: 0.01, label: 'Wobble on release', section: 'Squish' },

  // Ripples (ripple.js): the pointer moving over the glass sends water rings
  // through it — a ring where it comes in, more as it moves. ripple 0 = off.
  ripple: { type: 'number', min: 0, max: 24, step: 0.5, label: 'Ripple strength (px, 0 = off)', section: 'Ripple' },
  rippleWavelength: { type: 'number', min: 4, max: 60, step: 1, label: 'Ripple ring width (px)', section: 'Ripple' },
  rippleSpeed: { type: 'number', min: 20, max: 600, step: 5, label: 'Ripple speed (px/s)', section: 'Ripple' },
  rippleDuration: { type: 'number', min: 200, max: 4000, step: 50, label: 'Ripple fades over (ms)', section: 'Ripple' },

  // Liquid morph: glass elements with the same morph name (and layer) melt
  // into each other when they come within morphRadius px — like Apple's
  // morphing buttons. "" = off.
  morph: { type: 'string', label: 'Morph group name', section: 'Morph' },
  morphRadius: { type: 'number', min: 0, max: 80, step: 1, label: 'Morph reach (px)', section: 'Morph' },

  tint: { type: 'color', label: 'Tint', section: 'Colour' },
  tintOpacity: { type: 'number', min: 0, max: 1, step: 0.01, label: 'Tint opacity', section: 'Colour' },

  // "auto" (the default) = textLight or textDark, whichever is more
  // readable over what's actually behind the glass (autoText.js samples it)
  // — set those two to change its colours. A colour here = always that
  // colour (no auto); null = the site's own CSS text colour.
  textColor: { type: 'string', label: 'Text colour (or auto)', section: 'Content', css: true },
  textLight: { type: 'string', label: 'Auto text: light colour', section: 'Content' },
  textDark: { type: 'string', label: 'Auto text: dark colour', section: 'Content' },
  font: { type: 'string', label: 'Font family', section: 'Content', css: true },
  fontWeight: { type: 'string', label: 'Font weight', section: 'Content', css: true },
  iconColor: { type: 'string', label: 'Icon colour', section: 'Content', css: true },
  iconSize: { type: 'number', min: 8, max: 64, step: 1, label: 'Icon size (px)', section: 'Content', nullable: true },

  // Border + drop shadow drawn BY THE GLASS, so they always follow its real
  // shape (capsule, padding, scale…). Colours: "#hex" or "var(--name)".
  borderWidth: { type: 'number', min: 0, max: 8, step: 0.25, label: 'Border width (px)', section: 'Edge' },
  borderColor: { type: 'string', label: 'Border colour', section: 'Edge' },
  borderOpacity: { type: 'number', min: 0, max: 1, step: 0.01, label: 'Border opacity', section: 'Edge' },
  shadowColor: { type: 'string', label: 'Shadow colour', section: 'Edge' },
  shadowOpacity: { type: 'number', min: 0, max: 1, step: 0.01, label: 'Shadow opacity', section: 'Edge' },
  shadowBlur: { type: 'number', min: 0, max: 80, step: 1, label: 'Shadow blur (px)', section: 'Edge' },
  shadowX: { type: 'number', min: -40, max: 40, step: 1, label: 'Shadow X (px)', section: 'Edge' },
  shadowY: { type: 'number', min: -40, max: 40, step: 1, label: 'Shadow Y (px)', section: 'Edge' },
  shadowSpread: { type: 'number', min: -20, max: 40, step: 1, label: 'Shadow spread (px)', section: 'Edge' },
  // Keep the element's own CSS border / box-shadow as well (off by default:
  // CSS can't follow a glass shape that differs from the element's box).
  keepBorder: { type: 'bool', label: 'Also keep the CSS border', section: 'Edge' },
  keepShadow: { type: 'bool', label: 'Also keep the CSS shadow', section: 'Edge' },
};

/** Layers, bottom to top. Each is its own transparent canvas in the page. */
// 'top' = in front of all page content, just under the floating UI (e.g. a
// draggable glass orb over the page, or a tab bar — its default layer); its
// canvas lives in the provider's own window-fixed host (global.zIndex.top,
// 48) unless the app mounts a <GlassLayerHost layer="top">.
export const LAYERS = ['base', 'float', 'modal', 'top'];
export const STATE_KEYS = ['hover', 'pressed', 'disabled'];
// Optional per-group fine-tuning for a style: "crystal": {…} / "frosted": {…}
// blocks, merged over that style's rules (like the hover block over normal).
export const STYLE_KEYS = ['crystal', 'frosted'];

/**
 * The styles, as rules applied to a group's own (resolved) values, so they
 * work on ANY group without writing each one out. The colour is never
 * changed — frosted glass keeps the tint set in the config.
 *   "solid" parts (tintOpacity ≥ 0.98: switch knobs, a radio's dot) are left
 *   alone — they're paint, not glass. "Accent" parts (≥ 0.8: a checked box,
 *   a primary button) stay coloured but turn see-through in crystal.
 */
const SOLID = 0.98;
const ACCENT = 0.8;
const STYLES = {
  // Clearer, thicker glass that bends what's behind it more strongly.
  crystal(p) {
    const o = Number(p.tintOpacity);
    if (o >= SOLID) return p;
    return {
      ...p,
      tintOpacity: o >= ACCENT ? o * 0.65 : o * 0.3,
      blur: Math.min(Number(p.blur), 1),
      thickness: Number(p.thickness) * 1.35,
      rimLight: Math.max(Number(p.rimLight), 0.75),
      chromaticAberration: 0,
    };
  },
  // Milky, heavily frosted glass (Apple Music's sidebar), in the group's own tint.
  frosted(p, dark) {
    const o = Number(p.tintOpacity);
    if (o >= ACCENT) return p;
    return { ...p, tintOpacity: Math.max(o, dark ? 0.7 : 0.62), blur: Math.max(Number(p.blur), 24) };
  },
};

// --- Looks: ready-made themes for the WHOLE page (or one element) ----------------
/**
 * A LOOK is a ready-made theme — "clear", "frosted", "tinted", "smoke" (dark
 * smoke) — applied in one line:
 *   applyGlassLook('frosted')                 every glass on the page
 *   applyGlassLook('tinted', { color: '#ff2d55' })
 *   <GlassProvider look="frosted">            (React, the same store)
 *   <Glass group="card" look="smoke">          one element (any props: { look: 'smoke' })
 *   "global": { "look": "frosted" }           in a config (configureGlass / glass.config.json)
 *   data-glassparency-look="frosted"          script build: on an element, or on <html> / <body>
 *
 * How it works: like the styles above, a look is a set of RULES applied to a
 * group's own resolved values (so it works on every group — built-in, preset
 * packs, a site's own — without writing each one out). It runs after the
 * style and the hover / pressed / disabled blocks, so the controls' states
 * keep working under any look.
 *
 * Which look an element gets (first match wins):
 *   1. a "look" key in its own props, its group or "defaults" (config) —
 *      "none" / "default" = no look for that element, whatever the page uses;
 *   2. the page look set by applyGlassLook() / <GlassProvider look>;
 *   3. "global.look" in the config.
 *
 * A look leaves three kinds of parts alone (as the styles do):
 *   - "solid" parts (tintOpacity ≥ 0.98: switch knobs, a radio's dot) —
 *     paint, not glass;
 *   - "accent" parts (≥ 0.8: a checked box, a primary button) keep their
 *     colour (only clear / frosted soften or frost them a little);
 *   - mid-grey "track" parts (a slider's track, a tab bar's lens) keep their
 *     grey — only page SURFACES (white / near-black / unknown tints: cards,
 *     panels, bars, menus…) are recoloured by tinted / smoke.
 *
 * Custom looks (or fine-tuning a built-in one) go in the config's "looks"
 * block — same format as every other block, so preset packs
 * (addGlassPresets) can ship looks too:
 *   "looks": {
 *     "frosted": { "blur": 32 },                         ← fine-tune a built-in look
 *     "brand":   { "base": "tinted", "color": "#7c3aed",   ← a new look built on one
 *                  "rimLight": 0.8, "dark": { "tintOpacity": 0.4 } }
 *   }
 * The block's props are merged over the look's rules for every glass
 * (surface / track / accent) part — never solid ones; "dark" holds what
 * changes in dark mode; "base" names the built-in rules to start from (none
 * = only the props); "color" is the tinted look's colour.
 */
export const LOOK_NAMES = ['clear', 'frosted', 'tinted', 'smoke'];
/** The tinted look's colour when none is given (a calm periwinkle blue). */
export const DEFAULT_LOOK_COLOR = '#5b7cfa';
// "Dark smoke" is the look's full name; "dark-smoke" / "darkSmoke" are accepted too.
const LOOK_ALIASES = { 'dark-smoke': 'smoke', darkSmoke: 'smoke', darksmoke: 'smoke' };
const NO_LOOK = new Set(['none', 'default', 'off']);
/** A look name as written by a site → the name used here ('' = no look). */
const lookName = (v) => {
  if (typeof v !== 'string') return '';
  const s = v.trim();
  if (!s || NO_LOOK.has(s)) return '';
  return LOOK_ALIASES[s] || s;
};
// The page look set at runtime (applyGlassLook / <GlassProvider look>):
// { name, color } or null. REPLACED (never mutated), like the config — the
// resolve cache below watches it by identity.
let pageLook = null;

/** "#rgb" / "#rrggbb" / a few colour words → [r, g, b] (0–255), or null (var(), rgb(), gradients…). */
const NAMED = { white: [255, 255, 255], black: [0, 0, 0], gray: [128, 128, 128], grey: [128, 128, 128], silver: [192, 192, 192] };
function hexRgb(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  if (NAMED[s]) return NAMED[s];
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(s);
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
/**
 * What kind of part a (merged, unvalidated) look is, for the look rules:
 *   'solid'   tintOpacity ≥ 0.98 (paint — never changed)
 *   'accent'  ≥ 0.8 (coloured on purpose — keeps its colour)
 *   'track'   a mid-grey tint (luma 0.3–0.7: slider tracks, lenses) — keeps its grey
 *   'colour'  a clearly coloured hex tint (a blue "liquid" chip…) — keeps its colour
 *   'surface' everything else: white / near-black / CSS-variable / gradient
 *             tints — the page's cards, panels, bars, menus. Looks recolour these.
 */
function partKind(p) {
  const o = Number(p.tintOpacity);
  if (o >= SOLID) return 'solid';
  if (o >= ACCENT) return 'accent';
  const t = p.tint;
  const rgb = hexRgb(typeof t === 'string' ? t : t && typeof t === 'object' && t.from === t.to ? t.from : null);
  if (!rgb) return 'surface'; // (var(), rgb(), a real gradient: can't tell — treat as a surface)
  const spread = Math.max(...rgb) - Math.min(...rgb);
  if (spread > 40) return 'colour';
  const luma = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
  return luma > 0.3 && luma < 0.7 ? 'track' : 'surface';
}

/**
 * The built-in looks, as rules on a group's resolved values:
 * (p = merged props, dark = dark theme?, color = the tinted look's colour).
 * Only keys the animated controls blend (controls.js BLEND_KEYS) and the tint
 * are changed, so a switch's knob or a tab bar's lens shows the look in
 * every frame of its animation too. Tuned by eye in Chrome over a photo and
 * over a flat page, light and dark.
 */
const LOOK_RULES = {
  // Clear: barely-there glass — almost no tint or frost, a strong lens and a
  // bright rim (iOS 26's "Clear" Liquid Glass). The page shows through.
  clear(p, dark, _c, kind) {
    const o = Number(p.tintOpacity);
    if (kind === 'accent') return { ...p, tintOpacity: o * 0.72, blur: Math.min(Number(p.blur), 2), rimLight: Math.max(Number(p.rimLight), 0.7) };
    if (kind === 'track') return { ...p, tintOpacity: o * 0.6, blur: Math.min(Number(p.blur), 1) };
    return {
      ...p,
      tintOpacity: Math.min(o * 0.3, dark ? 0.14 : 0.1),
      blur: Math.min(Number(p.blur), 1),
      thickness: Number(p.thickness) * 1.25,
      ior: Math.max(Number(p.ior), 1.38),
      // (a hint of colour fringe at the rim; more turned all text behind it into rainbows)
      chromaticAberration: clamp(Number(p.chromaticAberration), 0.015, 0.03),
      rimLight: Math.max(Number(p.rimLight), 0.85),
      saturation: Math.min(Number(p.saturation), 1.2),
      brightness: dark ? Number(p.brightness) : Math.max(Number(p.brightness), 1.05),
      innerGlow: Math.min(Number(p.innerGlow), 0.1),
      borderOpacity: Math.max(Number(p.borderOpacity), 0.55),
      shadowOpacity: Number(p.shadowOpacity) * 0.5,
    };
  },
  // Frosted: milky, heavily frosted glass in the group's own tint (Apple
  // Music's sidebar, macOS menus) — what's behind becomes soft colour only.
  frosted(p, dark, _c, kind) {
    if (kind === 'accent' || kind === 'colour') return { ...p, blur: Math.max(Number(p.blur), 16) };
    if (kind === 'track') return { ...p, blur: Math.max(Number(p.blur), 8) };
    return {
      ...p,
      tintOpacity: Math.max(Number(p.tintOpacity), dark ? 0.62 : 0.56),
      blur: Math.max(Number(p.blur), 28),
      saturation: Math.max(Number(p.saturation), 1.8),
      brightness: dark ? Math.min(Number(p.brightness), 1) : Math.max(Number(p.brightness), 1.06),
      thickness: Number(p.thickness) * 0.8,
      chromaticAberration: 0,
      innerGlow: Math.max(Number(p.innerGlow), 0.28),
      borderOpacity: Math.max(Number(p.borderOpacity), 0.5),
      shadowOpacity: Math.max(Number(p.shadowOpacity), 0.14),
    };
  },
  // Tinted: coloured glass — every surface takes one colour (applyGlassLook
  // 'tinted', { color }), lightly, with the page's colours boosted through it.
  tinted(p, dark, color, kind) {
    if (kind !== 'surface') return p;
    return {
      ...p,
      tint: color,
      tintOpacity: dark ? 0.38 : 0.26,
      blur: clamp(Number(p.blur), 8, 20),
      saturation: Math.max(Number(p.saturation), 1.9),
      rimLight: Math.max(Number(p.rimLight), 0.65),
      innerGlow: Math.max(Number(p.innerGlow), 0.22),
      borderOpacity: Math.max(Number(p.borderOpacity), 0.5),
      shadowOpacity: Math.max(Number(p.shadowOpacity), 0.16),
    };
  },
  // Dark smoke: smoked, near-black glass that darkens what's behind it (the
  // auto text colour turns light by itself: autoText.js mixes the tint in).
  smoke(p, dark, _c, kind) {
    if (kind !== 'surface') return p;
    return {
      ...p,
      tint: dark ? '#0c0c10' : '#1b1b21',
      tintOpacity: dark ? 0.6 : 0.56,
      blur: Math.max(Number(p.blur), 14),
      brightness: Math.min(Number(p.brightness), dark ? 0.78 : 0.82),
      saturation: clamp(Number(p.saturation), 1.1, 1.4),
      rimLight: Math.max(Number(p.rimLight), 0.45),
      innerGlow: Math.min(Number(p.innerGlow), 0.08),
      borderOpacity: Math.min(Number(p.borderOpacity), 0.28),
      shadowOpacity: Math.max(Number(p.shadowOpacity), 0.28),
    };
  },
};

/**
 * Set the look of every glass on the page (see "Looks" above).
 *   applyGlassLook('frosted');  applyGlassLook('tinted', { color: '#ff2d55' });  applyGlassLook(null)
 * null / "none" = back to the config's global.look (if any) — no look.
 * Elements (or groups) with their own "look" keep theirs.
 * @param {string|null} name   "clear" | "frosted" | "tinted" | "smoke" (or "dark-smoke"), or a "looks" name from the config
 * @param {{ color?: string }} [options]   color: the tinted look's colour (any CSS colour)
 * @param {{ silent?: boolean }} [internal] (GlassProvider: notify later, in an effect)
 * @returns {() => void} put the previous page look back
 */
export function applyGlassLook(name, options = {}, { silent = false } = {}) {
  const prev = pageLook;
  const n = lookName(name);
  const color = options && typeof options.color === 'string' && options.color.trim() ? options.color.trim() : null;
  const next = n ? { name: n, color } : null;
  if (n && !LOOK_RULES[n] && !fileConfig.looks?.[n]) warnOnce(`look:${n}`, `glass: unknown look "${n}" — the built-in looks are ${LOOK_NAMES.join(', ')} (or add it to the config's "looks")`);
  if (next?.name !== prev?.name || next?.color !== prev?.color) {
    pageLook = next;
    if (!silent) changed();
  }
  return () => applyGlassLook(prev?.name ?? null, { color: prev?.color ?? undefined });
}
/** The page look in use ({ name, color }) — applyGlassLook's, else the config's global.look — or null. */
export function getGlassLook() {
  if (pageLook) return { name: pageLook.name, color: pageLook.color || lookColorOf(pageLook.name, null) };
  const n = lookName(fileConfig.global?.look);
  return n ? { name: n, color: lookColorOf(n, null) } : null;
}
/** The tinted colour for look `name`: the element's own, the page look's, the config's, else the default. */
function lookColorOf(name, own) {
  if (typeof own === 'string' && own.trim()) return own.trim();
  if (pageLook?.name === name && pageLook.color) return pageLook.color;
  const def = fileConfig.looks?.[name];
  if (typeof def?.color === 'string' && def.color.trim()) return def.color.trim();
  const g = fileConfig.global?.lookColor;
  return typeof g === 'string' && g.trim() ? g.trim() : DEFAULT_LOOK_COLOR;
}
/** A merged (unvalidated) look with its look applied, if it has one (see "Looks"). */
function withLook(merged) {
  // The element's / group's own "look" wins (even "none"), then the page look.
  const own = merged.look;
  const name = own !== undefined && own !== null ? lookName(own) : pageLook ? pageLook.name : lookName(fileConfig.global?.look);
  if (!name) return merged;
  const def = isPlainObject(fileConfig.looks?.[name]) ? fileConfig.looks[name] : null;
  const rule = LOOK_RULES[def && typeof def.base === 'string' ? lookName(def.base) : name];
  if (!rule && !def) {
    warnOnce(`look:${name}`, `glass: unknown look "${name}" — using no look`);
    return merged;
  }
  const kind = partKind(merged);
  if (kind === 'solid') return merged; // (paint, not glass)
  const dark = theme === 'dark';
  let out = rule ? rule(merged, dark, lookColorOf(name, merged.lookColor), kind) : merged;
  if (def) {
    // The config's fine-tuning: its props (not base / color / dark) for every glass part.
    const { base: _b, color: _c, dark: darkBlock, ...tune } = def;
    out = mergeProps(out, tune);
    if (dark && isPlainObject(darkBlock)) out = mergeProps(out, darkBlock);
  }
  return out;
}

// --- Config store (the JSON + runtime overrides) --------------------------------
let builtInConfig = rawConfig; // glass.config.json (hot-reloaded in dev)
// Preset packs (addGlassPresets): merged over glass.config.json, UNDER the
// site config — e.g. an app's own groups, which then survive every
// configureGlass() call the way the built-in groups do.
const presetPacks = [];
const presetsConfig = () => presetPacks.reduce((acc, pack) => mergeConfig(acc, pack), builtInConfig);
let userConfig = null; // configureGlass() / <GlassProvider config>
let fileConfig = builtInConfig; // what everything reads: built-in + userConfig (mergeConfig)
let overrides = {}; // { [group]: {...props} } — set by a live tuning panel, never saved
let version = 0;
const listeners = new Set();

// --- Theme (light / dark) ----------------------------------------------------------
/**
 * The page's theme, 'light' or 'dark'. First match wins:
 *   1. global.theme "light" / "dark" in the config (forced);
 *   2. data-theme / data-bs-theme="dark|light" on <html> or <body>
 *      (Bootstrap 5.3 and most theme switchers);
 *   3. a "dark" / "light" class on <html> or <body> (Tailwind and co.);
 *   4. the page's CSS color-scheme: "dark" alone → dark; "light dark" → the
 *      OS setting (prefers-color-scheme), because the page follows it too;
 *   5. otherwise light. (A site that never mentions dark mode stays light
 *      even when the OS is dark — its CSS doesn't change either.)
 */
const THEME_ATTRS = ['data-theme', 'data-bs-theme'];
function readTheme() {
  if (typeof document === 'undefined') return 'light';
  const forced = fileConfig.global?.theme;
  if (forced === 'light' || forced === 'dark') return forced;
  const nodes = [document.documentElement, document.body].filter(Boolean);
  for (const n of nodes) {
    for (const a of THEME_ATTRS) {
      const v = n.getAttribute(a);
      if (v === 'dark' || v === 'light') return v;
    }
  }
  for (const n of nodes) {
    if (n.classList.contains('dark')) return 'dark';
    if (n.classList.contains('light')) return 'light';
  }
  try {
    const scheme = getComputedStyle(document.documentElement).colorScheme || '';
    const dark = /\bdark\b/.test(scheme);
    const light = /\blight\b/.test(scheme);
    if (dark && !light) return 'dark';
    if (dark && light) return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    // (no computed style yet — keep light)
  }
  return 'light';
}
let theme = readTheme();
/** 'light' | 'dark' — the theme the glass is currently drawn for. */
export const getGlassTheme = () => theme;
/** The "themes.<theme>" block of the config for the current theme (light = none). */
const themeBlock = () => (theme === 'light' ? null : fileConfig.themes?.[theme] || null);
/** Re-read the theme; re-resolve everything if it changed. */
function recheckTheme() {
  const next = readTheme();
  if (next === theme) return;
  theme = next;
  changed();
}
if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
  // Re-resolve every element (registry, live.js, useGlass and the canvases all
  // listen to config changes) when the page switches light ↔ dark.
  const themeObserver = new MutationObserver(recheckTheme);
  const watch = (n) => n && themeObserver.observe(n, { attributes: true, attributeFilter: [...THEME_ATTRS, 'class', 'style'] });
  watch(document.documentElement);
  // <body> may not exist yet (the library loaded from a script in <head>).
  if (document.body) watch(document.body);
  else document.addEventListener('DOMContentLoaded', () => {
    watch(document.body);
    recheckTheme();
  }, { once: true });
  // color-scheme "light dark" pages follow the OS setting live.
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', recheckTheme);
}

export const getConfigVersion = () => version;
export const subscribeConfig = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
function changed() {
  version += 1;
  listeners.forEach((fn) => fn(version));
}

// --- Canvas mode (global.backdrop "canvas") -------------------------------------
// A group may carry a "canvas": {…} block — fine-tuning merged over the
// group's resolved values ONLY while canvas mode runs (the live page canvas,
// pageCanvas.js). Used where canvas mode's WebGL glass can't match the live
// (SVG) look with the same numbers — e.g. the active switch / slider knob
// needs more bend there to catch the track's colour at its edge. Normal
// mode (Safari, Firefox, Chromium without canvas mode) never sees it.
export const CANVAS_KEY = 'canvas';
let canvasMode = false;
/** pageCanvas.js: canvas mode started / stopped (re-resolves every group). */
export function setCanvasMode(on) {
  if (canvasMode === Boolean(on)) return;
  canvasMode = Boolean(on);
  changed();
}

/** The phones / narrow-window layout that gets CSS glass only (no WebGL). */
export const DEFAULT_MOBILE_QUERY = '(max-width: 860px)';

/** Global switches (enabled, maxDpr, snapshot…), with safe defaults. */
// getGlobal() only reads fileConfig, which is REPLACED (never mutated) on
// every change — so its result is cached until fileConfig is a new object.
// (It was rebuilt on every call: several times per frame, once per glass
// element per frame.) Treat the returned object as read-only.
let globalCache = null;
let globalCacheFor = null;
export function getGlobal() {
  if (globalCacheFor !== fileConfig || !globalCache) {
    globalCache = buildGlobal();
    globalCacheFor = fileConfig;
  }
  return globalCache;
}
function buildGlobal() {
  const g = fileConfig.global || {};
  const s = g.snapshot || {};
  const z = g.zIndex || {};
  return {
    enabled: g.enabled !== false,
    maxDpr: clamp(num(g.maxDpr, 1.5), 0.5, 3),
    bufferScale: clamp(num(g.bufferScale, 1), 0.25, 1),
    // "auto" = full quality, throttled only while animation is too slow
    // (quality.js); "high" / "medium" / "low" = always that level.
    quality: ['auto', 'high', 'medium', 'low'].includes(g.quality) ? g.quality : 'auto',
    // Saving power (power.js): true (default) = draw nothing while the tab
    // is hidden, and animate like "Reduce motion" while the battery is low
    // and unplugged (Battery Status API, where the browser has it).
    // false = always draw / animate in full. (The system "Reduce motion"
    // setting is followed either way.)
    powerSaving: g.powerSaving !== false,
    // WebGL frost: "smooth" (default) — the buffer's mip levels are rebuilt
    // with a dual-Kawase downsample (soft, Gaussian-like, steady while the
    // page moves); "mip" — the GPU's own box-filtered mipmaps (the old look:
    // blockier, shimmers a little when scrolling). Same cost per pixel.
    blur: g.blur === 'mip' ? 'mip' : 'smooth',
    // How WebGL glass mixes colours: "srgb" (default — the look so far) or
    // "linear" (opt-in): rim light, border, tint (morph glass), saturation
    // and the frost are mixed in linear light — brighter rims over dark
    // tints, frost that keeps bright spots. The GPU's own blending (a slab's
    // tint over the refracted page) stays sRGB. See GlassCanvas GLSL_LINEAR.
    blend: g.blend === 'linear' ? 'linear' : 'srgb',
    debugOutlines: Boolean(g.debugOutlines),
    // CSS selector of the element whose changes move glass and whose picture
    // floating WebGL glass refracts ("body" = the whole page; a React app
    // might use "#root"). Missing on the page → <body>.
    root: typeof g.root === 'string' && g.root.trim() ? g.root.trim() : 'body',
    // What base glass refracts: "auto" = the page's own background colour
    // (read live), or { light: {base, glows}, dark: {…} } — see pageBackground.js.
    background: g.background && typeof g.background === 'object' ? g.background : 'auto',
    // A picture the page shows behind everything (CSS), as a URL — or null.
    // With background "auto", the WebGL background draws it (cover-fitted,
    // centred, fixed to the window, like CSS `background: center / cover`)
    // instead of the flat page colour, so WebGL glass (morph shapes,
    // floating glass over empty page) refracts the picture. Never painted on
    // screen. Needs CORS on the image (Access-Control-Allow-Origin); without
    // it the flat colour is used. See pageBackground.js.
    backgroundImage: typeof g.backgroundImage === 'string' && g.backgroundImage.trim() ? g.backgroundImage.trim() : null,
    // Media query of the layout that never starts WebGL (CSS glass only).
    // null / false / "" = always try WebGL.
    mobileQuery: g.mobileQuery === undefined ? DEFAULT_MOBILE_QUERY : typeof g.mobileQuery === 'string' && g.mobileQuery.trim() ? g.mobileQuery : null,
    // Exceptions to mobileQuery: layers whose glass still runs WebGL in the
    // mobile layout (everything else there stays CSS glass). Only the layers
    // listed get a canvas, and it draws only their own glass — so a single
    // piece of glass (e.g. a glass orb on layer "top") can be
    // real glass on phones without paying for the whole page.
    // Default ["top"]: tab bars (layer "top") are real glass on phones too,
    // like iOS. [] = everything CSS glass in the mobile layout.
    mobileLayers: Array.isArray(g.mobileLayers) ? g.mobileLayers.filter((l) => LAYERS.includes(l)) : ['top'],
    // Stacking of the page-wide canvases: base glass sits behind the page
    // content, floating glass under the site's floating UI (HTML that floating
    // glass belongs to needs a HIGHER z-index than "float").
    zIndex: {
      base: Math.round(clamp(num(z.base, -1), -2147483647, 2147483647)),
      float: Math.round(clamp(num(z.float, 49), -2147483647, 2147483647)),
      // "top" (tab bars): the provider's own window-fixed host for it. The
      // tab bar's HTML (icons, labels) must sit ABOVE it (glass.css gives
      // tab bars z-index 50).
      top: Math.round(clamp(num(z.top, 48), -2147483647, 2147483647)),
    },
    theme: g.theme === 'light' || g.theme === 'dark' ? g.theme : 'auto',
    // The library's own CSS Liquid Glass (cssGlass.js) wherever WebGL / live
    // glass isn't drawing an element: true (default: 2 backdrop layers per
    // element) | "full" (4 + caustic) | "lite" (1) | false (the site's own
    // CSS only, as before 1.3.6).
    cssGlass: g.cssGlass === false ? false : g.cssGlass === 'lite' || g.cssGlass === 'full' ? g.cssGlass : true,
    // Where the page-wide canvases (base, float, and the provider's own
    // "top" host) sit:
    //   "page" (default) — in the page itself, covering the visible part plus
    //     a margin, and moved on each redraw. Every browser scrolls on its own
    //     thread and only tells the page afterwards, so a window-fixed canvas
    //     draws its glass a frame behind the content (buttons and tab bars
    //     visibly trailed while scrolling); a canvas in the page scrolls WITH
    //     the content, so the glass stays glued to it — like live glass.
    //     Glass on fixed / sticky elements (a fixed header, an iOS-style tab
    //     bar) is drawn by a separate window-fixed "pinned" canvas for its
    //     layer, created only while such glass exists (registry.js).
    //   "viewport" — the old way: all canvases fixed to the window.
    anchor: g.anchor === 'viewport' ? 'viewport' : 'page',
    // What floating WebGL glass refracts:
    //   "snapshot" (default) — a picture of the page (snapshot.js), retaken
    //     a moment after the page changes. Every browser.
    //   "canvas" — the LIVE page: the page is rendered inside one canvas
    //     (HTML-in-Canvas, Chromium 157+) that draws it and all the glass
    //     every time anything changes (pageCanvas.js). Other browsers keep
    //     "snapshot". Read once when <GlassProvider> mounts (the page moves
    //     into / out of the canvas). Limits: other-origin images / iframes
    //     without CORS draw blank; the page scrolls in its own box.
    backdrop: g.backdrop === 'canvas' ? 'canvas' : 'snapshot',
    snapshot: {
      enabled: s.enabled !== false,
      debounceMs: clamp(num(s.debounceMs, 450), 50, 10000),
      minIntervalMs: clamp(num(s.minIntervalMs, 1200), 100, 60000),
      margin: clamp(num(s.margin, 480), 0, 4000),
      scale: clamp(num(s.scale, 1), 0.25, 2),
      // Picture the WHOLE page (up to a GPU-safe height) instead of just the
      // area round the floating glass: true / "mobile" (only in the
      // global.mobileQuery layout) / false. Glass pinned over a scrolling
      // page (a phone's header + tab bar) then only slides the picture and
      // never runs out of it mid-scroll (snapshot.js).
      // Default "mobile" (a phone's pinned tab bar never runs out of picture).
      fullPage: s.fullPage === true ? true : s.fullPage === false ? false : 'mobile',
      // Picture resolution in the mobile layout. Default: scale (1), as on
      // a computer. It was 2: a whole-page picture at 2x was four times the
      // capture and recolouring work on a phone, and the frosted glass shows
      // a soft picture either way (2026-12-25, the showcase lagged on an iPhone).
      mobileScale: clamp(num(s.mobileScale, num(s.scale, 1)), 0.25, 3),
    },
  };
}

export const groupNames = () => Object.keys(fileConfig.groups || {});
/**
 * The group exactly as written in the JSON (plus any lab overrides). In dark
 * mode that is the light group with its "themes.dark" changes on top.
 */
export const rawGroup = (group) => ({
  ...(fileConfig.groups?.[group] || {}),
  ...(themeBlock()?.groups?.[group] || {}),
  ...(overrides[group] || {}),
});
export const rawDefaults = () => ({ ...(fileConfig.defaults || {}), ...(themeBlock()?.defaults || {}) });
/** The current theme's own block for a group (what dark mode changes), plus lab overrides. */
export const rawThemeGroup = (group) => ({ ...(themeBlock()?.groups?.[group] || {}), ...(overrides[group] || {}) });

/** Live tuning: change a group's props live (not saved to the file). */
export function setOverride(group, props) {
  overrides = { ...overrides, [group]: { ...(overrides[group] || {}), ...props } };
  changed();
}
export function clearOverride(group) {
  const { [group]: _drop, ...rest } = overrides;
  overrides = rest;
  changed();
}
export const getOverride = (group) => overrides[group] || {};

/**
 * Live tuning: change a group's hover / pressed / disabled block live. Starts
 * from the block in the JSON, so Copy JSON gives the complete block back.
 */
export function setStateOverride(group, stateKey, props) {
  const fileBlock = { ...(fileConfig.groups?.[group]?.[stateKey] || {}), ...(themeBlock()?.groups?.[group]?.[stateKey] || {}) };
  const current = overrides[group]?.[stateKey] || fileBlock;
  setOverride(group, { [stateKey]: { ...current, ...props } });
}

// Live tuning: show every element of a group in a state (e.g. "hover") without
// having to hover it, while that state is being edited.
let forcedStates = {}; // { [group]: 'hover' | 'pressed' | 'disabled' }
export function setForcedState(group, stateKey) {
  const { [group]: _drop, ...rest } = forcedStates;
  forcedStates = stateKey ? { ...rest, [group]: stateKey } : rest;
  changed();
}

// --- A site's own config (configureGlass / <GlassProvider config>) ----------------
/**
 * Deep-merge a site's config on top of the built-in one (glass.config.json):
 * a site lists only what it changes, e.g.
 *   configureGlass({ groups: { button: { tint: '#ff3b30' } }, global: { root: '#app' } })
 * Objects merge key by key; "tint" and "background" are replaced as a whole
 * (a gradient's stops belong together); null removes nothing (it's a value).
 * Pass null to go back to the built-in config.
 * @param {object|null} config
 * @param {{silent?: boolean}} [opts] silent: don't notify yet (GlassProvider
 *   applies its config prop while rendering and notifies in an effect).
 */
export function configureGlass(config, { silent = false } = {}) {
  userConfig = config && typeof config === 'object' ? config : null;
  fileConfig = mergeConfig(presetsConfig(), userConfig);
  warned.clear();
  theme = readTheme(); // global.theme may have changed
  if (!silent) changed();
}
/**
 * Add a preset pack: extra groups (and defaults / themes / global settings),
 * same format as glass.config.json, merged OVER the built-in presets and
 * UNDER the site config. configureGlass() replaces the site config each time
 * it's called; preset packs stay — so an app registers its own groups once at
 * startup and later configureGlass() calls (a background-image setting…)
 * never drop them.
 *   const remove = addGlassPresets({ groups: { promoCard: { tint: '#fde68a' } } });
 * @param {object} pack
 * @returns {() => void} remove the pack again (e.g. before hot-reloading it)
 */
export function addGlassPresets(pack) {
  if (!pack || typeof pack !== 'object') return () => {};
  presetPacks.push(pack);
  const apply = () => {
    fileConfig = mergeConfig(presetsConfig(), userConfig);
    warned.clear();
    theme = readTheme(); // a pack may set global.theme
    changed();
  };
  apply();
  return () => {
    const i = presetPacks.indexOf(pack);
    if (i < 0) return;
    presetPacks.splice(i, 1);
    apply();
  };
}
/** Tell everything that the config changed (after a silent configureGlass). */
export const notifyConfigChanged = () => changed();
/** The config in use: built-in + configureGlass() (a copy; for tools like a live tuning panel). */
export const getGlassConfig = () => JSON.parse(JSON.stringify(fileConfig));

const REPLACE_WHOLE = new Set(['tint', 'background']);
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
function mergeConfig(base, extra) {
  if (!isPlainObject(extra)) return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(extra)) {
    out[k] = isPlainObject(v) && isPlainObject(base?.[k]) && !REPLACE_WHOLE.has(k) ? mergeConfig(base[k], v) : v;
  }
  return out;
}

// --- Resolving an element's final props --------------------------------------------
/**
 * @param {string} group   config group name ("button", "card"…)
 * @param {object} props   per-element props from useGlass()/<Glass>
 * @param {object} state   { hover, pressed, disabled } booleans
 * @returns validated, flattened props (no hover/pressed/disabled blocks)
 */
// --- Resolve cache ----------------------------------------------------------------
// resolveGlass merges 6 config layers and validates every SCHEMA key — it was
// run again and again with the same inputs (each glass element on every
// re-render, the animated controls every frame). The result only depends on:
// group, the per-element props (by value), the hover / pressed / disabled
// booleans, and the config "world" — fileConfig, overrides, forcedStates and
// the theme (and the page look), which are all REPLACED (never mutated) when they change. So
// results are cached by (group, state, props-as-JSON) and the whole cache is
// dropped the moment any part of the world is a new object. Callers must
// treat the result as read-only (none of them write to it).
const RESOLVE_CACHE_MAX = 2000;
const resolveCache = new Map();
let resolveWorld = { fileConfig: null, overrides: null, forcedStates: null, theme: null };
function resolveCacheKey(group, props, state) {
  let propsKey;
  try {
    propsKey = JSON.stringify(props || {});
  } catch {
    return null; // (not JSON-able, e.g. circular: don't cache)
  }
  const bits = `${state?.hover ? 1 : 0}${state?.pressed ? 1 : 0}${state?.disabled ? 1 : 0}`;
  return `${group}\u0001${bits}\u0001${propsKey}`;
}
export function resolveGlass(group, props = {}, state = {}) {
  const w = resolveWorld;
  if (w.fileConfig !== fileConfig || w.overrides !== overrides || w.forcedStates !== forcedStates || w.theme !== theme || w.canvasMode !== canvasMode || w.pageLook !== pageLook) {
    resolveCache.clear();
    resolveWorld = { fileConfig, overrides, forcedStates, theme, canvasMode, pageLook };
  }
  const key = resolveCacheKey(group, props, state);
  if (key !== null) {
    const hit = resolveCache.get(key);
    if (hit) return hit;
  }
  const out = resolveGlassUncached(group, props, state);
  if (key !== null) {
    if (resolveCache.size >= RESOLVE_CACHE_MAX) resolveCache.clear();
    resolveCache.set(key, out);
  }
  return out;
}

function resolveGlassUncached(group, props = {}, state = {}) {
  if (forcedStates[group]) state = { ...state, [forcedStates[group]]: true };
  const defaults = fileConfig.defaults || {};
  if (group && !fileConfig.groups?.[group]) warnOnce(`group:${group}`, `glass: unknown group "${group}" — using defaults`);
  const t = themeBlock(); // dark mode: "themes.dark" (null in light mode)
  const layers = [defaults, t?.defaults || {}, fileConfig.groups?.[group] || {}, t?.groups?.[group] || {}, props, overrides[group] || {}];

  let merged = {};
  for (const l of layers) merged = mergeProps(merged, l);
  // State blocks, in the same precedence order (defaults' hover, group's hover…).
  for (const key of STATE_KEYS) {
    if (!state[key]) continue;
    for (const l of layers) if (l[key]) merged = mergeProps(merged, l[key]);
  }
  // Style (crystal / frosted): its rules on the result, then any
  // "crystal" / "frosted" fine-tuning blocks the layers have for it.
  const style = merged.style;
  if (STYLES[style]) {
    merged = STYLES[style](merged, theme === 'dark');
    for (const l of layers) if (l[style]) merged = mergeProps(merged, l[style]);
  }
  // Look (clear / frosted / tinted / smoke — see "Looks" above): after the
  // style, so a look is the last word on a part's glass (canvas mode aside).
  merged = withLook(merged);
  // Canvas mode only: each layer's "canvas" block, last (see setCanvasMode).
  if (canvasMode) for (const l of layers) if (l[CANVAS_KEY]) merged = mergeProps(merged, l[CANVAS_KEY]);
  return validate(merged, group);
}

/**
 * The keys a group sets ITSELF (group, its dark-mode block, the element's own
 * props and Glass-lab overrides — plus their hover/pressed/disabled blocks
 * while that state is on), i.e. NOT inherited from "defaults".
 * Used for glass that is switched off ("enabled": false): useGlass then
 * applies only these as plain CSS (background, text, border, shadow…), so a
 * disabled group with no colours of its own looks exactly like no glass.
 * @returns {Set<string>}
 */
export function explicitKeys(group, props = {}, state = {}) {
  if (forcedStates[group]) state = { ...state, [forcedStates[group]]: true };
  const t = themeBlock();
  const layers = [fileConfig.groups?.[group] || {}, t?.groups?.[group] || {}, props, overrides[group] || {}];
  const keys = new Set();
  const add = (o) => Object.keys(o || {}).forEach((k) => !STATE_KEYS.includes(k) && !STYLE_KEYS.includes(k) && k !== CANVAS_KEY && !k.startsWith('$') && keys.add(k));
  layers.forEach(add);
  for (const key of STATE_KEYS) if (state[key]) for (const l of layers) add(l[key]);
  return keys;
}

function mergeProps(a, b) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b || {})) {
    if (STATE_KEYS.includes(k) || STYLE_KEYS.includes(k) || k === CANVAS_KEY || k.startsWith('$')) continue;
    out[k] = (k === 'scale' || k === 'bleed' || k === 'padding') && v && typeof v === 'object' ? { ...(a[k] || {}), ...v } : v;
  }
  return out;
}

const DEFAULT_TINT = { from: '#ffffff', via: null, to: '#ffffff', angle: 180 };

function validate(p, group) {
  const out = {};
  for (const [key, rule] of Object.entries(SCHEMA)) {
    const v = p[key];
    const bad = (why) => warnOnce(`${group}.${key}`, `glass: ${group}.${key} ${why} — using a default`);
    switch (rule.type) {
      case 'bool':
        out[key] = v === undefined ? true : Boolean(v);
        break;
      case 'number': {
        if (v == null && rule.nullable) {
          out[key] = null;
          break;
        }
        let n = Number(v);
        if (!Number.isFinite(n)) {
          if (v !== undefined) bad(`should be a number (got ${JSON.stringify(v)})`);
          n = rule.min;
        }
        n = clamp(n, rule.min, rule.max);
        out[key] = rule.integer ? Math.round(n) : n;
        break;
      }
      case 'enum':
        // Custom shapes (sdfShape.js): shape: { path } / { svg } / { text }
        // → shape "custom" + the shape itself as customShape (below).
        if (key === 'shape' && isCustomShape(v)) out[key] = 'custom';
        else if (rule.values.includes(v)) out[key] = v;
        else {
          if (v !== undefined) bad(`should be one of ${rule.values.join(', ')}`);
          out[key] = rule.default ?? rule.values[0];
        }
        break;
      case 'radius':
        if (v === 'auto' || v === undefined) out[key] = 'auto';
        else if (Number.isFinite(Number(v))) out[key] = clamp(Number(v), rule.min, rule.max);
        else {
          bad('should be a number or "auto"');
          out[key] = 'auto';
        }
        break;
      case 'size': {
        const x = Number(v?.x ?? 1);
        const y = Number(v?.y ?? 1);
        out[key] = {
          x: Number.isFinite(x) ? clamp(x, rule.min, rule.max) : 1,
          y: Number.isFinite(y) ? clamp(y, rule.min, rule.max) : 1,
        };
        break;
      }
      case 'sides': {
        const side = (k) => {
          const n = Number(v?.[k] ?? 0);
          return Number.isFinite(n) ? clamp(n, rule.min, rule.max) : 0;
        };
        out[key] = { top: side('top'), right: side('right'), bottom: side('bottom'), left: side('left') };
        break;
      }
      case 'color':
        out[key] = parseTint(v, () => bad('should be a CSS colour ("#rrggbb", "var(--name)", "rgb(…)"…) or { "from", "to", "angle" }'));
        break;
      case 'string':
        out[key] = v == null || v === '' ? null : String(v);
        break;
      case 'layer':
        out[key] = v === 'auto' || v === undefined ? 'auto' : LAYERS.includes(v) ? v : (bad(`should be auto, ${LAYERS.join(', ')}`), 'auto');
        break;
      case 'tier':
        out[key] = v === 'auto' || v === undefined ? 'auto' : Number.isInteger(v) && v >= 0 && v <= 5 ? v : (bad('should be auto or 0–5'), 'auto');
        break;
      default:
        out[key] = v;
    }
  }
  // Not a SCHEMA setting of its own: the custom outline behind shape "custom"
  // (null for the named shapes) — GlassCanvas draws it from a distance field.
  out.customShape = out.shape === 'custom' ? normalizeShape(p.shape) : null;
  return out;
}

/**
 * Is this a colour the glass can use? "#rgb" / "#rrggbb" (the original
 * forms), "var(--name)" / "var(--name, fallback)" = read that CSS variable
 * from the element (e.g. a status colour set per card), or any
 * other CSS colour the browser understands (rgb(), hsl(), oklch(), "white"…).
 * A colour's own alpha is ignored: tintOpacity / borderOpacity /
 * shadowOpacity set how strong it is.
 */
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const VAR = /^var\(\s*--[\w-]+\s*(,.*)?\)$/i;
export function isColor(v) {
  if (typeof v !== 'string') return false;
  const s = v.trim();
  if (!s) return false;
  if (HEX.test(s) || VAR.test(s)) return true;
  if (typeof CSS !== 'undefined' && CSS.supports) return CSS.supports('color', s);
  return /^[a-z-]+(\(.*\))?$/i.test(s); // (no browser: accept colour-looking words)
}
/** "#hex" or {from, via?, to, angle} → {from, via|null, to, angle} (always a gradient). */
function parseTint(v, onBad) {
  if (v === undefined || v === null) return DEFAULT_TINT;
  if (typeof v === 'string') {
    if (isColor(v)) return { from: v.trim(), via: null, to: v.trim(), angle: 180 };
    onBad();
    return DEFAULT_TINT;
  }
  if (typeof v === 'object' && isColor(v.from) && isColor(v.to)) {
    return {
      from: v.from.trim(),
      via: isColor(v.via) ? v.via.trim() : null,
      to: v.to,
      angle: Number.isFinite(Number(v.angle)) ? Number(v.angle) : 180,
    };
  }
  onBad();
  return DEFAULT_TINT;
}

// --- Small helpers -------------------------------------------------------------------
function num(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
export function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n));
}

/**
 * The page element the glass watches and photographs (global.root), or
 * <body> when the selector is missing / matches nothing / is invalid.
 * @returns {HTMLElement|null} (null only before <body> exists)
 */
export function glassRoot() {
  if (typeof document === 'undefined') return null;
  const sel = getGlobal().root;
  let el = null;
  if (sel !== 'body') {
    try {
      el = document.querySelector(sel);
    } catch {
      warnOnce(`root:${sel}`, `glass: global.root "${sel}" is not a valid CSS selector — using <body>`);
    }
  }
  return el || document.body;
}
const warned = new Set();
function warnOnce(key, msg) {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(msg);
}

// --- Hot reload of glass.config.json (dev only) -------------------------------------
if (import.meta.hot) {
  import.meta.hot.accept('./glass.config.json', (mod) => {
    if (!mod) return;
    builtInConfig = mod.default;
    fileConfig = mergeConfig(presetsConfig(), userConfig);
    warned.clear();
    changed();
  });
}
