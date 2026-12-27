/**
 * =============================================================================
 * v2/index.js — Glassparency 2.0 (Apple iOS 27 parity controls)
 * =============================================================================
 * The 2.0 controls, ported one by one from the private lab
 * (reference/web/parity.jsx) once each matched Apple in the compare tools.
 * Each port is proven by re-running that element's lab scores: the lab
 * renders these components, and the numbers must not change.
 *
 * Lives next to the 1.5.x library (../index.js), whose plain-JS modules it
 * shares. Prop names follow 1.5.x wherever the control already existed.
 *
 * Renderer: ./engine (bilalgursen/liquid-glass engine, MIT — see
 * engine/LICENSE — with our marked GP2 changes) drawing into a canvas inside
 * each glass element, over one shared snapDOM picture of the page.
 * =============================================================================
 */
export { GlassProvider, useGlassScheme, useGlassDark, useGlassSettings } from './GlassProvider';
// The config (SwiftUI's modifiers as data) and its 1.5-named API.
export {
  GLASS_SCHEMA,
  GLASS_STATE_KEYS,
  LOOK_NAMES,
  DEFAULT_LOOK_COLOR,
  configureGlass,
  addGlassPresets,
  applyGlassLook,
  getGlassLook,
  getGlassConfig,
  checkGlassConfig,
  subscribeGlassConfig,
} from './config';
// resolveGlass: 2.0's or 1.5.3's by how it is called (compat.jsx); resolveGlass15 = 1.5.3's
export { resolveGlass, resolveGlass15 } from './compat';
export { useGlassHost, mergeLens } from './useGlassHost';
export { SWITCH_METRICS } from './Switch';
export { SLIDER_METRICS } from './Slider';
export { STEPPER_METRICS } from './Stepper';
export { SEGMENTED_ICONS } from './Segmented';
export { GRADES, buttonLens } from './materials';
export { GlassButton, BUTTON_SIZES } from './Button';
export { toolbarLens, toolbarBottomLens, scrollEdgeLens } from './materials';
export { GlassIcon, GlassToolbarGroup } from './Toolbar';
export { TAB_BAR_LAYOUT } from './TabBar';
export { menuButtonTweak, withTweak, textFieldLens, searchFieldLens } from './materials';
export { GlassSearchField } from './TextField';
export { menuPanelLens, contextMenuLens, popoverLens, POPOVER_TAIL } from './materials';
// The panels themselves (placed by you); GlassMenu / GlassPopover / GlassSheet /
// GlassAlert (Present.jsx) are the SwiftUI-shaped ones that open from a button.
export { GlassMenuPanel, GlassPopoverPanel } from './Menu';
export { pickerButtonTweak, pickerPanelLens, sheetLens, alertLens, dialogLens, DIALOG_TAIL } from './materials';
export { GlassSheetPanel, GlassAlertPanel } from './Sheet';
export { GlassWheelPicker, GlassDateCompact, GlassCalendar, DATE_WHEEL_COLUMNS, TIME_WHEEL_COLUMNS } from './DatePicker';
export { GlassProgressBar, GlassSpinner, GlassGauge } from './Progress';
export { GlassEffect, glassEffectLens } from './Effect';
export { GlassPageControl } from './PageControl';
export { GlassMorph, morphSpring } from './Morph';
export { GlassCard } from './Card';
// Text made of glass (engine change 13); custom outlines: GlassEffect / useGlass shape: { path | svg | text }
export { GlassText } from './Text';
export { customShapeOf } from './Effect';
// SwiftUI-shaped presentation: Menu, Picker(.menu), .popover, .sheet, .alert,
// .confirmationDialog, .contextMenu (Present.jsx); createMenu & co. are the
// same for plain JavaScript (and 1.5's call shapes).
export {
  GlassAlert,
  GlassConfirmationDialog,
  GlassContextMenu,
  GlassDivider,
  GlassSection,
  GlassSafeArea,
} from './Present';
// The 2.0 controls under the names 1.5.3 had, taking 1.5.3's props where they mean the same
// thing, and handing calls that use 1.5.3-only props to 1.5.3's own control (compat.jsx).
export {
  GlassSwitch,
  GlassSlider,
  GlassStepper,
  GlassSegmented,
  GlassTextField,
  GlassTabBar,
  GlassScrollEdge,
  GlassPopover,
  GlassMenu,
  GlassPicker,
  GlassSheet,
  Glass,
  useGlass,
} from './compat';
export { createMenu, createSelect, createPopover, createSheet, createAlert, createConfirmationDialog } from './imperative';

// --- Glassparency 1.5's API, on the 2.0 engine (legacy/) -----------------------------
// Every name 1.5 exported keeps working. Names 2.0 has its own version of stay
// 2.0's (GlassSwitch, Glass, useGlass, GlassMenu…); 1.5's are there with a 15
// suffix (GlassSwitch15, Glass15, useGlass15…). 1.5-layout configs (defaults /
// groups / themes / global) given to configureGlass / addGlassPresets /
// GlassProvider reach these controls. See docs/glassparency-2.0-migration.md.
export {
  // 1.5 controls with no Apple twin
  GlassCheckbox,
  GlassRadio,
  GlassSidebar,
  GlassRangeSlider,
  GlassBlockSlider,
  GlassTooltip,
  useGlassToaster,
  GlassProgress,
  GlassSelect,
  // 1.5's own versions of the controls 2.0 rebuilt
  GlassSwitch15,
  GlassSlider15,
  GlassTextField15,
  GlassTabBar15,
  GlassSegmented15,
  GlassStepper15,
  GlassPopover15,
  GlassMenu15,
  GlassSheet15,
  GlassScrollEdge15,
  Glass15,
  useGlass15,
  // groups, text, props, motion
  GlassGroup,
  GlassText as GlassText15, // (GlassText = 2.0's, ./Text.jsx; it still takes 1.5's group / glass props)
  createGlassGroup,
  attachGlass,
  setGlassProps,
  getGlassProps,
  mergeGlassProps,
  createShapeSpring,
  glassMorph,
  useShapeSpring,
  useGlassMorph,
  defineGlassElement,
  GLASS_ELEMENT,
  // plain-JavaScript controls
  createSwitch,
  createSlider,
  createCheckbox,
  createRadio,
  createTextField,
  createLensBar,
  createTabBar,
  createSidebar,
  createProgress,
  createSegmented,
  createStepper,
  createRangeSlider,
  createBlockSlider,
  createTooltip,
  createToaster,
  getGlassOverlay,
  createSquish,
  stretchFor,
  reserveSnapshotArea,
  createScrollEdge,
  // status, quality, power, light
  enableTiltHighlight,
  requestGlassRender,
  getGlassStatus,
  subscribeGlassStatus,
  getGlassQuality,
  subscribeGlassQuality,
  GLASS_QUALITY_LEVELS,
  getGlassPower,
  subscribeGlassPower,
  GLASS_LIVE_SUPPORTED,
  GLASS_CANVAS_BACKDROP_SUPPORTED,
  GLASS_LAYERS,
  getGlassGlobal,
  getGlassTheme,
  GLASS_LOOKS,
  GLASS_VERSION,
  GlassLayerHost,
  setGlassOverride,
  clearGlassOverride,
  getGlassOverride,
  setGlassStateOverride,
  setGlassForcedState,
  rawGlassGroup,
  rawGlassThemeGroup,
  rawGlassDefaults,
  glassGroupNames,
  isGlassColor,
  glassLiveCount,
  glassStats,
  getGlassInfo,
  loseGlassContext,
  legacyLensOf,
} from './legacy/index.js';

// EXPERIMENTAL (branch experimental): the selective DOM capture engine as the glass's backdrop.
// setGlassCaptureEngine('walker') | ('snapshot', the default). Async-safe: the engine loads on first use.
export function setGlassCaptureEngine(kind) {
  return import('./engine/pagePicture.js').then((m) => m.setGlassCaptureEngine(kind));
}
// 2.1: where material grades run: 'gpu' (default, in the glass shader) or 'cpu' (2.0's way).
export function setGlassGradeMode(mode) {
  return import('./engine/pagePicture.js').then((m) => m.setGlassGradeMode(mode));
}
// 2.1: live layers (a <video> / <canvas> behind glass, with the capture engine): 'gpu' (default,
// composited as textures) or 'cpu' (drawn into the 2D backdrop every frame).
export function setGlassLiveMode(mode) {
  return import('./engine/pagePicture.js').then((m) => m.setGlassLiveMode(mode));
}
// 2.1: how the engine puts frames on each glass's canvas: 'auto' (default: handed over as an
// ImageBitmap where the browser can, no copy) or 'copy' (drawImage into a 2D canvas, 2.0's way).
// Call it before the first glass is drawn.
export function setGlassPresentMode(mode) {
  return import('./engine/engine.ts').then((m) => m.setGlassPresentMode(mode));
}
