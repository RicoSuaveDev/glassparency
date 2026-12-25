/**
 * =============================================================================
 * v2/Card.jsx — GlassCard (Glassparency 2.0): a plain glass panel
 * =============================================================================
 * Ported from the private lab (reference/web/parity.jsx LabCard, scroll2
 * screen), behaviour unchanged: a box of the 2.0 engine's own default glass
 * (no lens options at all), the glass that scrolls under the fixed tab bar
 * in the scroll test. It is NOT one of Apple's measured materials; for
 * SwiftUI's .glassEffect looks use GlassEffect instead.
 *
 * The engine reads the element's own size and border-radius, so the card is
 * whatever box you style it as (the lab's: 320 x 96, radius 24, children
 * centred in a grid).
 *
 * Props: tune (engine options passed straight to the glass, read when it is
 * attached; default none = the engine defaults), children, style, ref, any
 * other <div> attribute.
 * =============================================================================
 */
import { forwardRef, useRef } from 'react';
import { useGlassHost } from './useGlassHost';
import { useGlassSquish, squishOf } from './useGlassSquish';


export const GlassCard = forwardRef(function GlassCard({ tune, squish = false, style, children, ...rest }, outerRef) {
  const ref = useRef(null);
  // Same call the lab made (useLabGlass(ref) with no options): engine defaults.
  const glass = useGlassHost(ref, tune || {});
  // OUR squish & stretch: off by default (1.5's group had none); the squish
  // prop turns it on (true = 1.5's button tuning, or { squish, squishGrow, … }).
  useGlassSquish(ref, squishOf(squish === true ? 'button' : squish, false), () => [glass.current]);
  // Hand the box to the caller's ref too (function or object ref).
  const setRef = (el) => {
    ref.current = el;
    if (typeof outerRef === 'function') outerRef(el);
    else if (outerRef) outerRef.current = el;
  };
  return (
    <div ref={setRef} style={style} {...rest}>
      {children}
    </div>
  );
});
