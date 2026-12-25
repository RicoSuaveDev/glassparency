/**
 * =============================================================================
 * v2/Toolbar.jsx — Apple's iOS 27 bars: scroll edge, toolbar item groups, icons
 * =============================================================================
 * Ported from the private lab (reference/web/parity.jsx TbEdge, TbIcon and the
 * toolbar items, pushed with their Apple scores) with no change to the look.
 *
 * Measured 2026-12-12 from captures/lab/apple/toolbar-finegrid-{light,dark}.png:
 *   SCROLL EDGE: the page under the bars (y 0..~116) is frosted (the grid
 *   blurs out to ~232-240 light / 85-95 dark) and ends SHARPLY at its bottom.
 *   Nav row 44 tall: a back circle 44, a glass capsule of icons 102 x 44, a
 *   prominent "Done" 72 x 44 (black label on blue in dark). Bottom row 48
 *   tall: a capsule 110 x 48 of two icons, a circle 48.
 *
 * GlassScrollEdge     the frosted band; put it first, at the top of the page.
 * GlassToolbarGroup   one glass capsule / circle of items (a GlassButton with
 *                     the toolbar glass): placement 'top' (over the scroll edge)
 *                     or 'bottom' (over the page) picks the measured lens.
 * GlassIcon           an icon image drawn as a mask in a colour (SF Symbol
 *                     PNGs, any monochrome image), placed by its ink box.
 * =============================================================================
 */
import { forwardRef, useRef } from 'react';
import { useGlassDark } from './GlassProvider';
import { useGlassHost } from './useGlassHost';
import { GlassButton } from './Button';
import { scrollEdgeLens, toolbarLens, toolbarBottomLens } from './materials';
import { savedLens } from './saved'; // the user's tuner defaults (Save as defaults)

/** The frosted scroll edge under the bars (height pt; tune = lens overrides). */
export function GlassScrollEdge({ height = 118, tune, style, ...rest }) {
  const dark = useGlassDark();
  const ref = useRef(null);
  useGlassHost(ref, { ...savedLens('toolbar', 'edge', dark, scrollEdgeLens(dark)), ...tune }, [dark]);
  return <div {...rest} ref={ref} data-glass-host="" style={{ position: 'absolute', left: 0, top: 0, width: '100%', height, ...style }} />;
}

/**
 * An icon image as a mask in `color` (default: the label colour of the
 * scheme), w x h pt. With cx / cy it is placed absolutely by its ink centre
 * (pt, in its parent); without, it sits inline.
 */
export function GlassIcon({ src, w, h, cx, cy, color, style }) {
  const dark = useGlassDark();
  const mask = `url(${src}) center / 100% 100% no-repeat`;
  const placed = cx !== undefined ? { position: 'absolute', left: cx - w / 2, top: cy - h / 2 } : { display: 'inline-block', flex: 'none' };
  return (
    <span
      aria-hidden="true"
      style={{ ...placed, width: w, height: h, background: color ?? `var(--glass-text, ${dark ? '#fff' : '#000'})`, /* (inside auto-text glass: its colour — useGlassText.js) */ pointerEvents: 'none', WebkitMask: mask, mask, ...style }}
    />
  );
}

/** A glass group of toolbar items; children are its icons (GlassIcon) / content. */
export const GlassToolbarGroup = forwardRef(function GlassToolbarGroup({ placement = 'top', lens, tune, ...props }, ref) {
  const dark = useGlassDark();
  const base = lens || (placement === 'bottom' ? savedLens('toolbar', 'bottom', dark, toolbarBottomLens(dark)) : savedLens('toolbar', 'top', dark, toolbarLens(dark)));
  // GlassButton merges tune.lens over this lens itself.
  return <GlassButton {...props} ref={ref} lens={base} tune={tune} />;
});
