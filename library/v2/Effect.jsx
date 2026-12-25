/**
 * =============================================================================
 * v2/Effect.jsx — GlassEffect (Glassparency 2.0): SwiftUI's .glassEffect on
 * any shape, Apple's iOS 27 materials
 * =============================================================================
 * Ported from the private lab (reference/web/parity.jsx FxTile + the FX_
 * lenses, effects2 screen), numbers unchanged. Measured 2026-12-13
 * (captures/lab/apple/effects2-{finegrid,white,black}-*.png) from the same
 * spot on a white and a black page; every lens starts from the glass buttons'
 * (buttonLens), autotuned per tile on finegrid crops:
 *   regular        light blur 2, frost 0.35 of #f2f2f2; dark no grade, 0.3 of
 *                  (80,80,80), blur 2. On LARGER shapes (taller than 80 pt:
 *                  Apple's circle, rect, card) Apple's regular frost is
 *                  heavier: light blur 16, 0.15 of #f2f2f2; dark blur 24,
 *                  0.2 of #444.
 *   clear          no grade, 0.28 white, rim 1.5, blur 1, a stronger Snell rim
 *                  (24 x 32, ior 2.4).
 *   regular + tint near-opaque tint (light 1, dark 0.85), no grade.
 *   clear + tint   the clear lens under the tint (opaque), rim 1 / 0.3.
 * (.interactive looks the same as its twin at rest.)
 *
 * Props (SwiftUI's .glassEffect(_:in:)): variant 'regular' | 'clear', tint
 * (CSS colour; .regular.tint(...)), shape 'capsule' | 'circle' | 'rect' — or
 * any outline (SwiftUI's .glassEffect(in: Path), engine change 13, 1.5.3's
 * shape objects): { path: 'M…', viewBox?, fillRule?, fit? }, { svg: '<svg…>' }
 * or { text: 'Hi' | true } — filling the box (width × height),
 * cornerRadius (for 'rect'), width, height, radius (explicit CSS radius, wins
 * over shape), large (default: height > 80), tune (lens overrides), children
 * (centred), ref, any <div> attribute. variant / tint / shape / cornerRadius
 * default to the config's `glass` block (config.js; applyGlassLook sets it).
 *
 * Exported as Glass too (1.5's main name), and useGlass(ref, props) puts the
 * same glass on an element of your own.
 * =============================================================================
 */
import { forwardRef, useRef } from 'react';
import { useGlassDark, useGlassSettings } from './GlassProvider';
import { useGlassHost, mergeLens } from './useGlassHost';
import { buttonLens } from './materials';
import { savedEffect, savedEffectTintSet } from './saved';
import { useGlassSquish, squishOf } from './useGlassSquish';


const SNELL_CLEAR = { bezel: { snell: { width: 24, height: 32, ior: 2.4 } } };
function tuned(dark) {
  return dark
    ? {
        regular: { grade: null, tint: 0.3, tintColor: '#505050', blur: 2 },
        clear: { tint: 0.28, rim: 1.5, blur: 1, ...SNELL_CLEAR },
        tint: { tint: 0.85 },
        clearTint: { tint: 1, rim: 0.3, ...SNELL_CLEAR },
        large: { blur: 24, tint: 0.2, tintColor: '#444' },
      }
    : {
        regular: { blur: 2, tint: 0.35, tintColor: '#f2f2f2' },
        clear: { tint: 0.28, rim: 1.5, blur: 1, ...SNELL_CLEAR },
        tint: { tint: 1 },
        clearTint: { tint: 1, rim: 1, ...SNELL_CLEAR },
        large: { blur: 16, tint: 0.15, tintColor: '#f2f2f2' },
      };
}


// The user's tuner defaults (v2/saved.js, tuner-defaults.json — rewritten on
// every "Save as defaults" in the glass tuner): the exact full lens the
// tuner's "After" drew for that kind and scheme, returned as is. A kind with
// no saved lens keeps the measured lens below. Tint colour: the saved one is
// used where it was set in the tuner; elsewhere the caller's `tint`.
function userLens(dark, kind, tint) {
  const out = savedEffect(dark, kind);
  if (!out) return null;
  if (tint && !savedEffectTintSet(dark, kind)) out.tintColor = tint;
  return out;
}

/** The lens of one .glassEffect: { variant, tint, large }, plus overrides. */
export function glassEffectLens(dark, { variant = 'regular', tint, large = false } = {}, over) {
  const kind = variant === 'clear' ? (tint ? 'clearTint' : 'clear') : tint ? 'tint' : large ? 'large' : 'regular';
  // the user's saved lens for this kind, exactly as saved
  const saved = userLens(dark, kind, tint);
  if (saved) return over ? mergeLens(saved, over) : saved;
  const T = tuned(dark);
  const btn = buttonLens(dark);
  const step = (k) => mergeLens(T[k], over);
  if (variant === 'clear') {
    // clear and tinted glass: NO grade (the bar's brightness curve washed them white)
    const clearBase = mergeLens(btn, { grade: null, tint: 0.125, tintColor: '#fff', outline: { color: '#000', alpha: 0, width: 1 } });
    if (tint) return mergeLens(mergeLens(clearBase, { tint: 0.76, tintColor: tint }), step('clearTint'));
    return mergeLens(clearBase, step('clear'));
  }
  if (tint) return mergeLens(mergeLens(btn, { grade: null, tint: 0.85, tintColor: tint }), step('tint'));
  return mergeLens(btn, step(large ? 'large' : 'regular'));
}

export const GlassEffect = forwardRef(function GlassEffect(
  { variant: variantProp, tint: tintProp, shape: shapeProp, cornerRadius: cornerProp, width, height, radius, large, tune, squish = false, style, children, ...rest },
  ref
) {
  const dark = useGlassDark();
  const host = useRef(null);
  // prop, else the config's glass block, else .regular in a capsule
  // (a custom outline object is not a config setting — the config reads { light, dark } objects
  // as colours — so it is taken from the prop itself, below)
  const custom = customShapeOf(shapeProp);
  const g = useGlassSettings('glass', { variant: variantProp, tint: tintProp, shape: custom ? undefined : shapeProp, cornerRadius: cornerProp });
  const variant = g.variant ?? 'regular';
  const tint = g.tint ?? undefined;
  const big = large ?? (height ?? 0) > 80;
  // A custom outline (an object; the named shapes stay strings): drawn by the engine (change
  // 13), the box keeps no rounded corners of its own. Always passed (undefined = none), so a
  // shape taken away again is cleared on the live glass (handle.set merges).
  const shapeKey = custom ? JSON.stringify(custom) : '';
  const glass = useGlassHost(host, { ...glassEffectLens(dark, { variant, tint, large: big }, tune), shape: custom }, [dark, variant, tint, big, shapeKey]);
  // OUR squish & stretch: off by default (1.5's group had none); the squish
  // prop turns it on (true = 1.5's button tuning, or { squish, squishGrow, … }).
  useGlassSquish(host, squishOf(squish === true ? 'button' : squish, false), () => [glass.current]);
  const setRefs = (el) => {
    host.current = el;
    if (typeof ref === 'function') ref(el);
    else if (ref) ref.current = el;
  };
  return (
    <div
      {...rest}
      ref={setRefs}
      data-glass-host=""
      style={{ position: 'relative', width, height, borderRadius: custom ? 0 : radius ?? shapeRadius(g.shape, g.cornerRadius, height), display: 'grid', placeItems: 'center', ...style }}
    >
      {children}
    </div>
  );
});

/** A custom outline ({ path } / { svg } / { text }), or undefined for the named shapes. */
export function customShapeOf(shape) {
  return shape && typeof shape === 'object' && (shape.path || shape.svg || shape.text !== undefined) ? shape : undefined;
}

/** The CSS radius of a .glassEffect shape: capsule = half the height, circle =
 *  fully round (on a square box), rect = its corner radius. */
function shapeRadius(shape, cornerRadius, height) {
  if (shape === 'rect') return cornerRadius ?? 16;
  if (shape === 'circle') return 9999;
  return height ? height / 2 : 999;
}

/** 1.5's main name for the glass element: <Glass> = .glassEffect on a box. */
export const Glass = GlassEffect;

/**
 * .glassEffect on an element of your own: useGlass(ref, props) with the
 * GlassEffect props (variant, tint, large, tune, shape: a custom outline
 * object); the element's own size and border-radius are the glass's shape
 * unless a custom outline is given. useGlass(ref, group, props) (1.5's
 * form) also works: 2.0 has no groups, the group is ignored.
 */
export function useGlass(ref, a, b) {
  const props = (typeof a === 'string' ? b : a) || {};
  const dark = useGlassDark();
  const g = useGlassSettings('glass', { variant: props.variant, tint: props.tint });
  const variant = g.variant ?? 'regular';
  const tint = g.tint ?? undefined;
  const big = !!props.large;
  const custom = customShapeOf(props.shape);
  const shapeKey = custom ? JSON.stringify(custom) : '';
  return useGlassHost(ref, { ...glassEffectLens(dark, { variant, tint, large: big }, props.tune), shape: custom }, [dark, variant, tint, big, shapeKey]);
}
