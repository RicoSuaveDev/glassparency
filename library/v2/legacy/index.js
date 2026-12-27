/**
 * =============================================================================
 * v2/legacy/index.js — Glassparency 1.5's API on the 2.0 engine
 * =============================================================================
 * Everything 1.5 had that 2.0's Apple-parity controls don't replace one to
 * one: the 1.5 modules in this folder, unchanged, drawn by the 2.0 engine
 * through bridge.js (imported here, so it runs as soon as any of this is used).
 * ../index.js re-exports these under 1.5's names.
 * =============================================================================
 */
import './bridge';

export { lensOf as legacyLensOf } from './bridge';

// --- 1.5 controls 2.0 has no Apple twin for (drawn by the 2.0 engine) ----------
export { GlassCheckbox, GlassRadio, GlassSidebar, GlassRangeSlider, GlassBlockSlider, GlassTooltip, useGlassToaster, GlassProgress } from './GlassControls';
// 1.5's own versions of controls 2.0 rebuilt (the React names stay 2.0's; these
// keep 1.5's exact props for code that needs them)
export {
  GlassSwitch as GlassSwitch15,
  GlassSlider as GlassSlider15,
  GlassTextField as GlassTextField15,
  GlassTabBar as GlassTabBar15,
  GlassSegmented as GlassSegmented15,
  GlassStepper as GlassStepper15,
  GlassPopover as GlassPopover15,
  GlassMenu as GlassMenu15,
  GlassSelect,
  GlassSheet as GlassSheet15,
} from './GlassControls';
export { default as Glass15 } from './Glass';
export { GlassGroup, GlassText } from './GlassGroup';
export { createGlassGroup } from './blendGroup';
export { useGlass as useGlass15, attachGlass, setGlassProps, getGlassProps, mergeGlassProps } from './useGlass';
export { createShapeSpring, glassMorph } from './motion';
export { useShapeSpring, useGlassMorph } from './useMotion';
export { defineGlassElement, GLASS_ELEMENT } from './element';
export { createSwitch, createSlider } from './controls';
export { createCheckbox, createRadio, createTextField, createLensBar, createTabBar, createSidebar, createProgress } from './widgets';
export { createSegmented, createStepper, createRangeSlider, createBlockSlider } from './pickers';
export { createTooltip, createToaster, getGlassOverlay } from './overlays';
export { createSquish, stretchFor } from './squish';
// (kept for callers: the capture engine captures behind each glass when it is drawn, so there is
// no page picture to reserve an area of; does nothing)
export const reserveSnapshotArea = () => {};
export { GlassScrollEdge as GlassScrollEdge15 } from './GlassScrollEdge';
export { createScrollEdge } from './scrollEdge';
export { enableTiltHighlight } from './lightFollow';
export { requestRender as requestGlassRender, getStatus as getGlassStatus, subscribeStatus as subscribeGlassStatus } from './registry';
export { getGlassQuality, subscribeGlassQuality, QUALITY_LEVELS as GLASS_QUALITY_LEVELS } from './quality';
export { getGlassPower, subscribeGlassPower } from './power';
export { LIVE_SUPPORTED as GLASS_LIVE_SUPPORTED } from './live';
export { CANVAS_BACKDROP_SUPPORTED as GLASS_CANVAS_BACKDROP_SUPPORTED } from './pageCanvas';
export { LAYERS as GLASS_LAYERS, getGlobal as getGlassGlobal, getGlassTheme } from './config';

// --- 1.5 names 2.0 keeps for old code ---------------------------------------------
// 1.5's look names (2.0's LOOK_NAMES, the same four)
export { LOOK_NAMES as GLASS_LOOKS } from '../config';
/* global __LIQUID_GLASS_VERSION__ */
/** The package version ('dev' in this repo; the release build fills it in). */
export const GLASS_VERSION = typeof __LIQUID_GLASS_VERSION__ !== 'undefined' ? __LIQUID_GLASS_VERSION__ : 'dev';
export { GlassLayerHost } from './LayerHost';
// 1.5's devtools names (1.5 still exported them from the main entry, deprecated)
export {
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
} from './devtools';
