/**
 * =============================================================================
 * v2/Button.jsx — GlassButton (Glassparency 2.0): Apple's iOS 27 .glass and
 * .glassProminent buttons
 * =============================================================================
 * Ported from the private lab (reference/web/parity.jsx LabButton, pushed with
 * its Apple scores) with no change to its look or motion. The lab renders THIS
 * component (its buttons screen, and the buttons inside its toolbar, menus,
 * picker, sheet and alert screens).
 *
 * Measured 2026-12-12 from captures/lab/apple/buttons-finegrid-{light,dark}.png:
 *   capsules; "Button" w x h: mini / small 66.5 x 28.5 (15 pt type),
 *   regular 75.5 x 35, large / extraLarge 91.5 x 51 (16.5 pt, autotuned from
 *   17); circles 48.
 *   .glassProminent = an opaque fill: blue (0,129,243) / (25,153,250), pink
 *   (245,37,74) / (252,82,116), green (49,191,84) / (68,210,103), disabled
 *   (212,210,212) / (164,159,164) (light / dark); white labels. (Tried as
 *   tinted glass and with a drop shadow: both scored worse.)
 *   .glass = the button glass material (materials.js buttonLens).
 * HELD (buttons-press.mp4): the whole button, label too, grows x1.19 with a
 *   small overshoot; on release it shrinks back, undershooting. Held .glass:
 *   the label goes grey and a white lift (0.55) covers the glass. Held
 *   prominent: a glow centred on the finger (blue: Apple's lighter blues
 *   measured at the finger and the rim; other fills: white 38 % -> 19 %).
 *
 * Props:
 *   prominent  .glassProminent (an opaque fill) instead of .glass
 *   size       'mini' | 'small' | 'regular' (default) | 'large' | 'extraLarge'
 *              (Apple's control sizes: height and type size)
 *   width, height   override the size (pt); without width the button fits
 *              its content (Apple's measured side padding per size)
 *   font       type size override, pt
 *   fill       prominent fill: 'blue' | 'pink' | 'green' | any CSS colour
 *   color      label colour: CSS colour, or 'orange' (Apple's, per scheme)
 *   icon       { src, w, h } image URL drawn as a mask in the label colour,
 *              or a React element (drawn as it is)
 *   label      text after the icon (also the aria-label); or children
 *   action     SwiftUI's Button(action:): called on a click (onClick too)
 *   role       'destructive' | 'cancel' (SwiftUI's ButtonRole, used by
 *              GlassMenu / GlassAlert rows), or an HTML role
 *   disabled, ref, any <button> attribute
 *   lens       the glass lens to start from (default: buttonLens)
 *   tune       advanced overrides (the lab's &bt= JSON: lens {...}, heldScale,
 *              heldText, heldWhite, glowIn, glowOut, glowR, blueIn, blueOut,
 *              text, orange, offText, offPromText, gap, weight)
 * =============================================================================
 */
import { forwardRef, isValidElement, useRef, useState } from 'react';
import { useGlassDark, useGlassSettings } from './GlassProvider';
import { useGlassHost, mergeLens } from './useGlassHost';
import { useGlassSquish, squishOf, SQUISH } from './useGlassSquish';
import { buttonLens, prominentLens } from './materials';
import { savedLens } from './saved'; // the user's tuner defaults (Save as defaults)
import { useGlassText } from './useGlassText';

/** Apple's control sizes: height, type size, side padding (from "Button"'s measured ink). */
export const BUTTON_SIZES = {
  mini: { h: 28.5, font: 15, padX: 11.6 },
  small: { h: 28.5, font: 15, padX: 11.6 },
  regular: { h: 35, font: 16.5, padX: 13.6 },
  large: { h: 51, font: 16.5, padX: 21.6 },
  extraLarge: { h: 51, font: 16.5, padX: 21.6 },
};

const FILLS = {
  light: { blue: 'rgb(0,129,243)', pink: 'rgb(245,37,74)', green: 'rgb(49,191,84)', off: 'rgb(212,210,212)' },
  dark: { blue: 'rgb(25,153,250)', pink: 'rgb(252,82,116)', green: 'rgb(68,210,103)', off: 'rgb(164,159,164)' },
};

function textColours(dark, t) {
  return {
    glass: t.text ?? (dark ? '#fff' : '#000'),
    orange: t.orange ?? (dark ? 'rgb(255,159,10)' : 'rgb(247,134,34)'),
    off: t.offText ?? (dark ? 'rgba(255,255,255,0.35)' : 'rgb(142,137,142)'),
    offProm: t.offPromText ?? (dark ? 'rgb(125,122,125)' : 'rgb(122,119,122)'),
  };
}

function heldLook(dark, t) {
  return {
    scale: t.heldScale ?? 1.19, // measured 1.21; autotune picked 1.19 (rim included)
    text: t.heldText ?? (dark ? 'rgba(255,255,255,0.6)' : 'rgb(95,93,95)'),
    glowIn: t.glowIn ?? 0.38,
    glowOut: t.glowOut ?? 0.19,
    glowR: t.glowR ?? 0.5, // glow radius, x the button width
    white: t.heldWhite ?? 0.55,
    blueIn: t.blueIn ?? 'rgb(97,187,254)',
    blueOut: t.blueOut ?? 'rgb(49,166,252)',
  };
}


/**
 * Which button TYPE this is, for the user's tuner defaults: every type keeps
 * its own saved glass + look per scheme (glass tuner "Buttons", 2026-12-23 —
 * never shared between types). Apple's buttons screen has one of each.
 *   .glass          text | icon (icon only) | share (own label colour) | glassOff
 *   .glassProminent prom | promIcon | pink | green | promOff
 */
export function buttonType({ prominent, disabled, iconOnly, fill, color }) {
  if (prominent) return disabled ? 'promOff' : fill === 'pink' ? 'pink' : fill === 'green' ? 'green' : iconOnly ? 'promIcon' : 'prom';
  return disabled ? 'glassOff' : iconOnly ? 'icon' : color ? 'share' : 'text';
}
/**
 * The type's saved look (not glass): its label colour goes to the key that
 * type's label reads; fill / offFill = the prominent fill (enabled / disabled).
 */
function lookTune(type, look = {}) {
  const { label, fill, offFill, ...rest } = look;
  if (label === undefined) return rest;
  const key = { text: 'text', icon: 'text', share: 'orange', glassOff: 'offText', promOff: 'offPromText' }[type];
  return key ? { ...rest, [key]: label } : rest; // prominent types: see promLabel
}

export const GlassButton = forwardRef(function GlassButton(
  { buttonStyle, controlSize, tint, action, role, prominent: prominentProp, size: sizeProp, width, height, font, fill: fillProp, color: colorProp, icon, label, disabled = false, lens, tune = {}, squish: squishProp, style, children, ...rest },
  forwarded
) {
  const dark = useGlassDark();
  // SwiftUI names first, 1.5 names as aliases: .buttonStyle (prominent),
  // .controlSize (size), .tint = the prominent fill / the .glass label colour
  // (fill / color still win). Prop, else the config, else Apple's default.
  const s = useGlassSettings('button', {
    buttonStyle: buttonStyle ?? (prominentProp === undefined ? undefined : prominentProp ? 'glassProminent' : 'glass'),
    controlSize: controlSize ?? sizeProp,
    tint,
  });
  const prominent = s.buttonStyle === 'glassProminent';
  const size = s.controlSize ?? 'regular';
  const fill = fillProp ?? (prominent ? s.tint : null) ?? 'blue';
  const color = colorProp ?? (prominent ? undefined : s.tint ?? undefined);
  const z = BUTTON_SIZES[size] || BUTTON_SIZES.regular;
  const h = height ?? z.h;
  const fontSize = font ?? z.font;
  // the user's saved defaults for this button type (its own glass + look);
  // the caller's tune still wins over them
  const iconOnlyType = !label && !children && !!icon;
  const type = buttonType({ prominent, disabled, iconOnly: iconOnlyType, fill, color: colorProp ?? (prominent ? undefined : s.tint) });
  const savedType = lens ? null : savedLens('buttons', type, dark, null);
  const { look: savedLookOnly = {}, ...savedGlass } = savedType || {};
  const savedLook = { ...savedLookOnly, ...tune.look }; // tune.look = the tuner's live edits of this type's look
  const typeLens = savedType && Object.keys(savedGlass).length ? savedGlass : null;
  const { look: _look, ...tuneRest } = tune;
  const tuneAll = { ...lookTune(type, savedLook), ...tuneRest };
  const T = textColours(dark, tuneAll);
  const H = heldLook(dark, tuneAll);
  const fills = { ...FILLS[dark ? 'dark' : 'light'], ...(savedLook.fill ? { [fill]: savedLook.fill } : {}), ...(savedLook.offFill ? { off: savedLook.offFill } : {}) };
  const promLabel = prominent && !disabled ? savedLook.label : undefined; // a prominent type's saved label colour
  const host = useRef(null);
  const [held, setHeld] = useState(null); // {x, y} of the finger in the button, or null
  // A held .glass button's white layer, drawn by its glass in the glass's own shape (whiteLayer)
  const heldWhite = !prominent && held && H.white > 0 ? H.white : 0;
  const press = disabled
    ? {}
    : {
        onPointerDown: (e) => {
          e.currentTarget.setPointerCapture?.(e.pointerId);
          const r = e.currentTarget.getBoundingClientRect();
          // finger position in unscaled button px (not offsetWidth: it rounds
          // 75.5 to 76 and moves the glow's centre)
          const w = width ?? r.width;
          setHeld({ x: (e.clientX - r.left) / (r.width / w), y: (e.clientY - r.top) / (r.height / h) });
        },
        onPointerUp: () => setHeld(null),
        onPointerCancel: () => setHeld(null),
        onLostPointerCapture: () => setHeld(null),
      };
  // Every button has glass now (user 2026-12-23: "apply glass effects to the prominent button"):
  // a prominent one is the button glass covered in its fill colour (materials prominentLens:
  // tint 1, tintColor = the type's Fill), with its own settings per type in the tuner.
  const fillCss = prominent ? (disabled ? fills.off : fills[fill] || fill) : null;
  // A held prominent button's glow, drawn by its glass in its own shape (it was a CSS span with
  // plain rounded corners): light let in under the finger, Held: glow centre = how strong,
  // Held: glow radius = its reach (x the button's width).
  const bw = width ?? host.current?.offsetWidth ?? 0;
  const promGlow = prominent && held && H.glowIn > 0 ? { x: held.x - bw / 2, y: held.y - h / 2, r: Math.max(1, bw * H.glowR), amount: H.glowIn } : undefined;
  // Every .glass button is shaded at ONE scale, the regular button's (35 px: the size its
  // glass was tuned at), so a large / disabled / icon button is drawn at its own size instead
  // of the design glass scaled to its height (engine attachGlass `shadeHeight`; user
  // 2026-12-23: big buttons were jagged). A lens may still set its own shadeHeight.
  // supersample 3: the glass is drawn at 3x its on-screen pixels and each canvas pixel is the
  // exact average of its 3x3 block (true supersampling anti-aliasing, engine RESOLVE), so the
  // rim shine / edge light / bend along the edge come out smooth (user 2026-12-23: "We need
  // true anti-aliasing on 3x"; engine GlassLens.supersample).
  // Apple's .glass button shape (user 2026-12-23: "create an SVG of apples button shape that
  // matches exactly and then replicate that in geometry"). Traced to a sub-pixel from Apple's
  // capture minus the same backdrop (captures/lab/apple/buttons-stripes-light.png minus
  // GlassReference/Backdrops/stripes@3x.png; SVG of the traced outlines:
  // docs/screenshots/2026-12-23-button-glass-scale/apple-glass-button-shapes.svg). One shape fits
  // all five sizes (mini, regular, large, Share, Disabled) to 0.146 pt rms: the engine's squircle
  // corner of power 2.34 reaching 1.28 x the end radius along the side, the glass 0.25 pt inside
  // the button's box. (A plain capsule was 0.40 pt off, a whole-width superellipse 0.8-1.3 pt.)
  // (prominent buttons too: the same traced shape, user 2026-12-23)
  // A circular button keeps a true circle (user 2026-12-23: "Circular buttons like the ones in the
  // toolbar top need to be circular"): an icon-only button, or any button as wide as it is tall
  // (toolbar circles pass their icons as children, so icon-only alone missed them).
  const circle = (!label && !children && !!icon) || (width != null && Math.abs(width - h) < 0.5);
  const glass = useGlassHost(host, { shadeHeight: BUTTON_SIZES.regular.h, supersample: 3, ...(circle ? {} : { corners: 'squircle', cornerN: 2.34, cornerExtent: 1.28, inset: 0.25 }) /* circular buttons stay circles */, whiteLayer: heldWhite, glow: promGlow, ...mergeLens(lens || typeLens || (prominent ? prominentLens(dark, fillCss) : buttonLens(dark)), tune.lens), ...(prominent ? { tintColor: fillCss } : {}) }, [dark, heldWhite, held, fillCss]);
  // OUR squish & stretch (1.5's "button" / "iconButton" groups; squish={false}
  // = off). It owns the button's transform: Apple's held grow is skipped
  // while it is on, as 1.5's squish replaced pressScale.
  const iconOnly = !label && !children && !!icon;
  // Its grow is Apple's measured held scale (H.scale, 1.19), so a held
  // button stays exactly Apple's size; the squish adds the pull, stretch and
  // release wobble on top.
  const sq = squishOf(squishProp, { ...(iconOnly ? SQUISH.iconButton : SQUISH.button), squishGrow: H.scale });
  const squishing = !disabled && sq.squish > 0;
  useGlassSquish(host, squishing ? sq : false, () => [glass.current]);
  const named = color === 'orange' ? T.orange : color;
  // 1.5.3's textColor "auto" (useGlassText.js): a .glass label with no colour
  // of its own reads light or dark by what is behind the glass — Apple's
  // dark-theme ink over a dark backdrop, its light-theme ink over a light one.
  // (A prominent button sits on its own opaque fill: its label stays white.)
  const lensNow = mergeLens(lens || typeLens || buttonLens(dark), tune.lens);
  const autoText = !prominent && !named && !disabled;
  useGlassText(
    host,
    autoText && { light: textColours(true, tuneAll).glass, dark: textColours(false, tuneAll).glass, tint: lensNow.tintColor ?? (dark ? '#000' : '#fff'), tintOpacity: lensNow.tint ?? 0 },
    [dark]
  );
  const colour = disabled ? (prominent ? T.offProm : T.off) : prominent ? named || promLabel || '#fff' : held && !named ? H.text : named || `var(--glass-text, ${T.glass})`;
  const setRefs = (el) => {
    host.current = el;
    if (typeof forwarded === 'function') forwarded(el);
    else if (forwarded) forwarded.current = el;
  };
  const iconEl = icon
    ? isValidElement(icon)
      ? icon
      : (
          <span
            style={{
              display: 'inline-block', width: icon.w, height: icon.h, background: colour, flex: 'none',
              WebkitMask: `url(${icon.src}) center / 100% 100% no-repeat`, mask: `url(${icon.src}) center / 100% 100% no-repeat`,
            }}
          />
        )
    : null;
  return (
    <button
      aria-label={label}
      data-glass-control="" {...rest}
      // SwiftUI's Button(action:) (onClick still works); role "destructive" /
      // "cancel" is SwiftUI's ButtonRole (read by menus and alerts), any other
      // role is the HTML one
      onClick={action || rest.onClick ? (e) => { rest.onClick?.(e); action?.(e); } : undefined}
      role={role === 'destructive' || role === 'cancel' ? undefined : role}
      ref={setRefs}
      type="button"
      disabled={disabled}
      data-glass-host=""
      {...press}
      style={{
        position: 'relative',
        width: width ?? (!label && !children && icon ? h : undefined),
        height: h,
        boxSizing: 'border-box',
        touchAction: 'none',
        // Apple's held grow — only without our squish (which moves the
        // button itself): quick with a small overshoot; release a little
        // slower, undershooting
        ...(squishing
          ? {}
          : {
              transform: `scale(${held ? H.scale : 1})`,
              transition: held ? 'transform 0.14s cubic-bezier(0.3, 1.3, 0.6, 1)' : 'transform 0.3s cubic-bezier(0.3, 1.5, 0.5, 1)',
            }),
        padding: width === undefined && (label || children) ? `0 ${z.padX}px` : 0,
        border: 0,
        borderRadius: h / 2,
        outline: 'none', // no focus rings on glass controls
        WebkitTapHighlightColor: 'transparent',
        background: 'transparent', // (prominent: its colour is the glass's tint now)
        // (prominent: its own stacking context, so the held glow at z -1
        // sits over the fill and under the label — see the glow below)
        ...(prominent ? { isolation: 'isolate' } : {}),
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: tuneAll.gap ?? 6,
        color: colour,
        font: `${tuneAll.weight ?? 400} ${fontSize}px/1 -apple-system, "SF Pro Text", system-ui, sans-serif`,
        ...style,
      }}
    >
      {/* (A held prominent button's glow is drawn by its glass now, in its own shape: promGlow
          above. It was a span with plain rounded corners and a radial gradient here.) */}
      {/* (The held white layer is drawn by the glass itself now, in its own shape: whiteLayer
          above. It was a span with plain rounded corners here, which showed behind the glass
          once the squish stretched it — user 2026-12-23.) */}
      {children}
      {iconEl}
      {label && <span style={{ position: 'relative', zIndex: 1 }}>{label}</span>}
    </button>
  );
});
