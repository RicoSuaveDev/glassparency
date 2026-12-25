/**
 * =============================================================================
 * v2/Text.jsx — GlassText (Glassparency 2.0): text made of glass
 * =============================================================================
 * The letters themselves are the glass (engine change 13): the text is drawn
 * in the element's own computed font into a distance field (1.5.3's
 * legacy/sdfShape.js, unchanged) and the engine bends the page through every
 * glyph, with the rim, light and shadow following each letter. The DOM text
 * stays (selectable, read by screen readers) and turns see-through while the
 * glass draws it; with no glass it stays ordinary text.
 *
 *   <GlassText as="h1" style={{ fontSize: 120, fontWeight: 800 }}>Glass</GlassText>
 *   <GlassText variant="clear" tint="#0a84ff">Hi</GlassText>
 *
 * Props: as (tag, default 'span'), variant 'regular' | 'clear', tint (CSS
 * colour), large (the heavier frost of big glass; default: off), tune (lens
 * overrides), style, children, ref, any attribute. The material is the
 * .glassEffect one (Effect.jsx glassEffectLens: the user's tuned "Effect
 * glasses" lenses), so text glass matches the other glass on the page.
 *
 * 1.5.3's form keeps working: give `group` (a 1.5 config group, e.g. 'panel')
 * and/or `glass` (1.5 glass props) and it is 1.5.3's own <GlassText>
 * (legacy/GlassGroup.jsx; GlassText15) with that group's look, drawn by the
 * same engine.
 *
 * Big, bold type works best: thin strokes are all rim. The element is
 * inline-block + white-space: pre (one box the size of the text; "\n" starts
 * a new line), as in 1.5.3.
 * =============================================================================
 */
import { forwardRef, useRef } from 'react';
import { useGlassDark, useGlassSettings } from './GlassProvider';
import { useGlassHost } from './useGlassHost';
import { glassEffectLens } from './Effect';
import { GlassText as GlassText15 } from './legacy/GlassGroup';

const TEXT_STYLE = { display: 'inline-block', whiteSpace: 'pre' };

export const GlassText = forwardRef(function GlassText(props, ref) {
  // 1.5.3's props (a config group or 1.5 glass props): 1.5.3's own component
  if (props.group !== undefined || props.glass !== undefined) return <GlassText15 ref={ref} {...props} />;
  return <GlassText2 ref={ref} {...props} />;
});

const GlassText2 = forwardRef(function GlassText2({ as: Tag = 'span', variant: variantProp, tint: tintProp, large = false, tune, style, children, ...rest }, ref) {
  const dark = useGlassDark();
  const host = useRef(null);
  // prop, else the config's glass block (variant / tint), as GlassEffect
  const g = useGlassSettings('glass', { variant: variantProp, tint: tintProp });
  const variant = g.variant ?? 'regular';
  const tint = g.tint ?? undefined;
  // A plain string is the outline itself (a change re-draws it at once); anything else
  // (elements, fragments) = the element's own text, read from the DOM.
  const text = typeof children === 'string' || typeof children === 'number' ? String(children) : true;
  useGlassHost(host, { ...glassEffectLens(dark, { variant, tint, large }, tune), shape: { text } }, [dark, variant, tint, large, text]);
  const setRefs = (el) => {
    host.current = el;
    if (typeof ref === 'function') ref(el);
    else if (ref) ref.current = el;
  };
  return (
    <Tag {...rest} ref={setRefs} data-glass-host="" style={style ? { ...TEXT_STYLE, ...style } : TEXT_STYLE}>
      {children}
    </Tag>
  );
});
