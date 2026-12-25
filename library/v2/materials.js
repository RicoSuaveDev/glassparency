/**
 * =============================================================================
 * v2/materials.js — shared Apple materials for the 2.0 controls
 * =============================================================================
 * Numbers that more than one control starts from, measured / autotuned in the
 * private lab (reference/web/parity.jsx) against Apple's iOS 27 captures.
 * Moved here unchanged when the controls were ported (2026-12-13).
 * =============================================================================
 */

/**
 * Brightness curves measured under Apple's glass (engine/pagePicture.js
 * "Material grades"): out = curve(luma) + chroma * (colour - luma), sRGB.
 * Fitted to Apple's samples: bar 1.4/255 (light), 2.9/255 (dark) rms error.
 * The dark selection curve is an ESTIMATE (Apple's selection was only seen
 * over black).
 */
import { savedLens } from './saved'; // (the text field takes the search field's saved bezel)

export const GRADES = {
  barLight: { name: 'barLight', points: [[0, 150], [64, 164], [128, 195], [192, 225], [255, 250]], chroma: 0.9 },
  barDark: { name: 'barDark', points: [[0, 31], [64, 90], [128, 134], [192, 166], [255, 185]], chroma: 1.045 },
  selLight: { name: 'selLight', points: [[0, 99], [128, 167], [255, 231]], chroma: 1.075, max: 242 },
  selDark: { name: 'selDark', points: [[0, 10], [64, 63], [128, 94], [192, 116], [255, 130]], chroma: 1.3, max: 249 },
  // The glass button's dark grade: the bar's dark grade 6 levels lower (autotuned).
  btnDark: { name: 'btnDark', points: [[0, 25], [64, 84], [128, 128], [192, 160], [255, 179]], chroma: 1.045 },
};

/**
 * Apple's .glass button material (also the start of the toolbar, menu, picker
 * and effects lenses). Autotuned 2026-12-12 vs Apple's stills, then re-tuned
 * on the large glass buttons with edges scored: Apple's grid shows SHARP
 * inside (no blur), faded, with the rim bending it into curves at the ends —
 * blur 0, frost 0.45 (dark 0.15), a Snell rim 16 x 24 (depth 31.5), the bar's
 * soft detail, no shadow.
 */
export function buttonLens(dark) {
  return {
    tint: dark ? 0.15 : 0.45,
    grade: dark ? GRADES.btnDark : GRADES.barLight,
    blur: 0,
    bezel: { depth: 31.5, bend: 0, snell: { width: 16, height: 24, ior: 1.8, power: 4 }, detail: [0.4, 4, 1], split: 0, shine: 0.5 },
    saturation: 1,
    shadow: 0,
    outline: { color: '#000', alpha: dark ? 0 : 0.16, width: 1 },
    rim: dark ? 0.3 : 0.6,
    fresnel: 0.3,
    inner: 0,
    reflection: 0,
    caustic: 0,
    pointerLight: false,
  };
}

/**
 * .glassProminent glass (user 2026-12-23: "apply glass effects to the prominent button"): the
 * button glass covered in the button's fill colour (tint 1 = Apple's solid blue / pink / green;
 * lower it to let the page show through). Every other setting is the button glass's, so the
 * rim, edge light, outline and bend all show on top of the colour and can be tuned per type.
 * The colour itself is the type's Fill (Button.jsx sets tintColor from it).
 */
export function prominentLens(dark, fill) {
  return { ...buttonLens(dark), tint: 1, tintColor: fill };
}

/**
 * Toolbar / nav-bar item glass (top row, over the frosted scroll edge):
 * the button glass with blur 3; dark = a BLACK frost 0.3 (the default frost
 * is white on a white page, which made dark items far too light). Autotuned
 * 2026-12-12 vs captures/lab/apple/toolbar-finegrid-{light,dark}.png.
 */
export function toolbarLens(dark) {
  const b = buttonLens(dark);
  return { ...b, bezel: { ...b.bezel, snell: { ...b.bezel.snell } }, blur: 3, ...(dark ? { tint: 0.3, tintColor: '#000' } : {}) };
}

/**
 * Bottom-toolbar item glass (over the plain page, not the scroll edge):
 * light blur 0 + frost 0.3, dark blur 1.5 (autotuned: dark 21.4 -> 4.0 % fail).
 * Also the start of the search field's glass.
 */
export function toolbarBottomLens(dark) {
  const b = buttonLens(dark);
  return { ...b, bezel: { ...b.bezel, snell: { ...b.bezel.snell } }, blur: dark ? 1.5 : 0, ...(dark ? {} : { tint: 0.3 }) };
}

/**
 * The scroll edge: a flat frost under the bars — no refraction, no rim.
 * Autotuned 2026-12-12 (top crop 24 -> 3.3 % fail light): frost 0.6 (dark
 * 0.55, black), blur 4, 118 pt tall; ends sharply at its bottom, as Apple's.
 */
export function scrollEdgeLens(dark) {
  return {
    tint: dark ? 0.55 : 0.6,
    tintColor: dark ? '#000' : '#fff', // explicit: the default frost is white on a white page, even in dark
    grade: null,
    refract: 0,
    magnify: 0,
    dispersion: 0,
    blurCenter: 0,
    blurEdge: 0,
    blur: 4,
    saturation: 1,
    shadow: 0,
    rim: 0,
    fresnel: 0,
    inner: 0,
    reflection: 0,
    caustic: 0,
    pointerLight: false,
  };
}

/**
 * The menu-button glass tweak (on top of buttonLens): the menu's "Options"
 * button, the popover's "Info" button, the picker's glass button, the text
 * field. Autotuned 2026-12-12 on colour AND edges (user: clearer, sharper rim
 * reflections closer to the edge): blur 0, a narrower, shallower Snell rim
 * (12 x 16), light frost 0.4 + unsoftened detail, dark frost 0.12.
 */
export function menuButtonTweak(dark) {
  return {
    ...(dark ? { blur: 0, tint: 0.12 } : { tint: 0.4, blur: 0 }),
    bezel: { snell: { width: 12, height: 16, ior: 1.8, power: 4 }, detail: dark ? [0.3, 4, 0.5] : [0.4, 4, 0] },
  };
}

/** Merges a tweak into a lens (bezel and bezel.snell merged key by key). */
export function withTweak(base, over = {}) {
  return { ...base, ...over, bezel: { ...base.bezel, ...over.bezel, snell: { ...base.bezel?.snell, ...over.bezel?.snell } } };
}

/**
 * The glass text field: the menu-button glass; dark frost 0.15, no rim (5.8 -> 4.5 % fail).
 * Its REFRACTION is the search field's (user 2026-12-25: "the same kind of refraction that the
 * search field has, the one with the rings on the sides"): the search field's bezel as it is
 * drawn now (the user's saved search tuning, else searchFieldLens), per scheme, in place of the
 * menu button's narrower rim (12 x 16). Its frost, blur and rim light stay its own.
 */
export function textFieldLens(dark) {
  const own = withTweak(buttonLens(dark), { ...menuButtonTweak(dark), ...(dark ? { tint: 0.15, rim: 0 } : {}) });
  const search = savedLens('search', 'field', dark, searchFieldLens(dark));
  return { ...own, bezel: structuredClone(search.bezel ?? own.bezel) };
}

/** The search field: the bottom-toolbar glass; light rim 1, dark blur 0 (autotuned on the field). */
export function searchFieldLens(dark) {
  const b = toolbarBottomLens(dark);
  return { ...b, bezel: { ...b.bezel, snell: { ...b.bezel.snell } }, ...(dark ? { blur: 0 } : { rim: 1 }) };
}

/**
 * The pull-down menu panel: the button glass, heavily frosted. Autotuned on
 * the open-panel crop (2026-12-12): light frost 0.45, rim 0.3, saturation 1.9
 * (19.4 -> 3.5 % fail); dark a GREY frost (#8a858a) 0.3 + saturation 1.3
 * (86.7 -> 3.0 %: Apple's dark menu is a mid grey). Then (user: not enough
 * blur) an --edges autotune: blur 20 (30+ breaks the colour score). A thin
 * dark outline.
 */
export function menuPanelLens(dark) {
  const b = buttonLens(dark);
  return {
    ...b,
    bezel: { ...b.bezel, snell: { ...b.bezel.snell } },
    ...(dark ? { tint: 0.3, tintColor: '#8a858a', saturation: 1.3, blur: 10 } : { tint: 0.45, blur: 6, rim: 0.3, saturation: 1.9 }),
    blur: 20,
    outline: { color: '#000', alpha: 0.25, width: 1 },
  };
}

/**
 * The context menu panel (long press): much clearer than the pull-down's —
 * light frost 0.2 + saturation 1.3, no rim (11.4 -> 3.8 % fail); dark a grey
 * (#777) frost 0.25, no rim (7.1 -> 3.2 %); blur 30 from an --edges autotune.
 */
export function contextMenuLens(dark) {
  return {
    ...menuPanelLens(dark),
    ...(dark ? { tint: 0.25, tintColor: '#777', saturation: 1, blur: 3, rim: 0 } : { tint: 0.2, saturation: 1.3, blur: 3, rim: 0 }),
    blur: 30,
  };
}

/**
 * The popover panel: the pull-down glass, then (panel crop, 2026-12-12)
 * light saturation 0.8 (8.2 -> 5.3 %), dark blur 30, frost 0.4, saturation
 * 1.4 (10.4 -> 5.8 %).
 */
export function popoverLens(dark) {
  return { ...menuPanelLens(dark), ...(dark ? { blur: 30, tint: 0.4, saturation: 1.4 } : { saturation: 0.8 }) };
}

/**
 * The popover's tail (engine GP2 change 8: a wedge melted into the glass
 * body, so it refracts, rims and outlines with the panel). tipX / tipY: the
 * tip, pt from the panel's centre; width at the panel, inset, k (curve), r
 * (tip roundness). From a tail-crop grid (colour + edges, light and dark).
 */
export const POPOVER_TAIL = { tipX: 0.2, tipY: 63, width: 9, inset: 2, k: 8, r: 5 };

/** The picker's glass button: the menu-button tweak; light frost 0.2, blur 2 (5.6 -> 5.4 %). */
export function pickerButtonTweak(dark) {
  return { ...menuButtonTweak(dark), ...(dark ? {} : { tint: 0.2, blur: 2 }) };
}

/**
 * The picker menu panel: the pull-down glass, blur 30 (4.4 -> 3.8 %). Dark: a
 * NEUTRAL grey frost (#858585) 0.6, saturation 1 — the menu's slightly
 * magenta frost with saturation 1.3 showed blue / red patches Apple's flat
 * grey has not (picked on the tool's mean colour error: panel 6.0 -> 1.6).
 * The sheet and alerts start from this glass.
 */
export function pickerPanelLens(dark) {
  return { ...menuPanelLens(dark), blur: 30, ...(dark ? { tintColor: '#858585', saturation: 1, tint: 0.6 } : {}) };
}

/**
 * The floating sheet (small / medium detents): much less frost, no rim
 * (light 9.3 -> 2.3 %, dark 4.8 -> 1.9 % fail), then (the grid showed through
 * as a plaid Apple's has not) blur picked with --edges on plain glass:
 * light blur 30, frost 0, saturation 0.8; dark blur 20, frost 0.12.
 */
export function sheetLens(dark) {
  return { ...pickerPanelLens(dark), tint: 0.2, rim: 0, ...(dark ? { blur: 20, tint: 0.12 } : { saturation: 0.8, blur: 30, tint: 0 }) };
}

/** The alert box: frost 0.3, no rim (+ light saturation 0.8): light 5.2 -> 4.8 %, dark 4.0 -> 3.2 %. */
export function alertLens(dark) {
  return { ...pickerPanelLens(dark), tint: 0.3, rim: 0, ...(dark ? {} : { saturation: 0.8 }) };
}

/** The confirmation dialog: no rim (dark 4.7 -> 4.5 %). */
export function dialogLens(dark) {
  return { ...pickerPanelLens(dark), rim: 0 };
}

/** The confirmation dialog's tail, pt from the box centre (its tip on the button's top). */
export const DIALOG_TAIL = { tipX: 201 - (80 + 241.33 / 2), tipY: 583.67 - (361 + 207.67 / 2), width: 13.5, inset: 2, k: 8, r: 3 };
