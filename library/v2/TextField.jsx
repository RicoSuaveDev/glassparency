/**
 * =============================================================================
 * v2/TextField.jsx — GlassTextField + GlassSearchField (Glassparency 2.0):
 * Apple's iOS 27 text fields and bottom search field
 * =============================================================================
 * Ported from the private lab (reference/web/parity.jsx TfRounded / TfGlass
 * and the search2 screen), numbers unchanged.
 *
 * Text field (captures/lab/apple/textfield{,-focused}-plain-*.png):
 *   rounded   300 x 33.67 pt, radius 5, a hairline border (black / white 0.15;
 *             autotuned from the measured 0.2: a hairline renders heavier),
 *             filled with the page colour; text 17 pt from 8.84 pt in.
 *   glass     332 x 48 capsule of regular glass (textFieldLens); text from
 *             18.67 pt in. Focused and empty: Apple's 2 x 22 pt caret
 *             (66,107,242) 16.67 pt in; typing hands it to the browser's.
 *   placeholder (60,60,67,0.3) / (235,235,245,0.3).
 * Search field (captures/lab/apple/search-finegrid-*.png): Apple's
 *   .searchable at the bottom — a 346 x 48 capsule (searchFieldLens), the
 *   magnifier's ink centre 22.17 pt in, 23.83 down (16.33 pt), the text 17 pt
 *   from 40 pt in; placeholder (60,60,67,0.65) / (235,235,245,0.9) (autotuned).
 *
 * Props (both): value, defaultValue, onChange(text), placeholder, width,
 * autoFocus, tune ({ lens, font, textDx, textDy, caret, ph, … }), ref (the
 * <input>), and any <input> attribute. GlassTextField: variant 'glass'
 * (default) | 'rounded'. GlassSearchField: icon { src, w, h } (default: a
 * drawn magnifier).
 * =============================================================================
 */
import { forwardRef, useEffect, useRef, useState } from 'react';
import { useGlassDark, useGlassSettings } from './GlassProvider';
import { useGlassHost, mergeLens } from './useGlassHost';
import { textFieldLens, searchFieldLens } from './materials';
import { savedLens } from './saved'; // the user's tuner defaults (Save as defaults)
import { useGlassSquish, squishOf, SQUISH } from './useGlassSquish';
import { useGlassText } from './useGlassText';

/** 1.5.3's textColor "auto" for a glass field (useGlassText.js): typed text
 *  light or dark by what is behind the glass (Apple's dark- / light-theme ink). */
const fieldText = (lens) => ({ light: '#fff', dark: '#000', tint: lens.tintColor ?? null, tintOpacity: lens.tint ?? 0 });


const SYS = '-apple-system, "SF Pro Text", system-ui, sans-serif';
const CARET = 'rgb(66,107,242)';

/** ::placeholder colours can only be set by a rule: one tiny rule per colour. */
function usePlaceholderClass(colour) {
  const cls = `gp2ph-${colour.replace(/[^a-z0-9]/gi, '')}`;
  useEffect(() => {
    if (document.getElementById(cls)) return;
    const el = document.createElement('style');
    el.id = cls;
    el.textContent = `.${cls}::placeholder { color: ${colour}; opacity: 1; }`;
    document.head.appendChild(el);
  }, [cls]);
  return cls;
}

function inputStyle(dark, padLeft, t) {
  return {
    position: 'absolute', zIndex: 1, inset: 0, width: '100%', height: '100%', boxSizing: 'border-box', margin: 0, border: 0, outline: 'none', background: 'transparent',
    padding: `0 0 0 ${padLeft}px`, color: `var(--glass-text, ${dark ? '#fff' : '#000'})`, caretColor: t.caret ?? CARET,
    font: `400 ${t.font ?? 17}px/1 ${SYS}`, transform: `translate(${t.textDx ?? 0}px, ${t.textDy ?? 0}px)`,
    WebkitTapHighlightColor: 'transparent',
  };
}

/** Controlled / uncontrolled text, as React inputs (onChange gets the text). */
function useText(value, defaultValue, onChange) {
  const [own, setOwn] = useState(defaultValue ?? '');
  const text = value ?? own;
  const set = (e) => {
    if (value === undefined) setOwn(e.currentTarget.value);
    onChange?.(e.currentTarget.value, e);
  };
  return [text, set];
}

export const GlassTextField = forwardRef(function GlassTextField(
  { textFieldStyle, variant: variantProp, value, defaultValue, onChange, placeholder, width, autoFocus, tune = {}, squish, style, className, ...rest },
  ref
) {
  const dark = useGlassDark();
  // .textFieldStyle: 'automatic' = Apple's iOS 27 glass field, 'roundedBorder' =
  // the rounded grey one (old names: variant 'glass' | 'rounded'); prop, else config.
  const style0 = textFieldStyle ?? { glass: 'automatic', rounded: 'roundedBorder' }[variantProp];
  const variant = useGlassSettings('textField', { textFieldStyle: style0 }).textFieldStyle === 'roundedBorder' ? 'rounded' : 'glass';
  const [text, setText] = useText(value, defaultValue, onChange);
  const ph = usePlaceholderClass(tune.ph ?? (dark ? 'rgba(235,235,245,0.3)' : 'rgba(60,60,67,0.3)'));
  const host = useRef(null);
  const input = useRef(null);
  const [focused, setFocused] = useState(!!autoFocus);
  const fieldLens = mergeLens(savedLens('textfield', 'field', dark, textFieldLens(dark)), tune.lens);
  const glass = useGlassHost(variant === 'glass' ? host : { current: null }, fieldLens, [dark]);
  useGlassText(host, variant === 'glass' && fieldText(fieldLens), [dark]);
  // OUR squish & stretch (1.5's "textField" group; squish={false} = off)
  useGlassSquish(host, squishOf(squish, SQUISH.textField), () => [glass.current]);
  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus]);
  const setRefs = (el) => {
    input.current = el;
    if (typeof ref === 'function') ref(el);
    else if (ref) ref.current = el;
  };
  const common = { ...rest, ref: setRefs, value: text, onChange: setText, placeholder, className: [ph, className].filter(Boolean).join(' ') };
  if (variant === 'rounded') {
    return (
      <div
        style={{
          position: 'relative', width: width ?? 300, height: 33.67, boxSizing: 'border-box', borderRadius: tune.radius ?? 5,
          border: `${tune.borderW ?? 1 / 3}px solid ${tune.border ?? (dark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.15)')}`,
          background: dark ? '#000' : '#fff', ...style,
        }}
      >
        <input {...common} style={inputStyle(dark, 59.67 - 51 - 1 / 3 + (tune.roundDx ?? 0.5), tune)} />
      </div>
    );
  }
  const empty = !text;
  return (
    <div ref={host} data-glass-host="" style={{ position: 'relative', width: width ?? 332, height: 48, borderRadius: 24, ...style }}>
      <input
        {...common}
        onFocus={(e) => {
          setFocused(true);
          rest.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          rest.onBlur?.(e);
        }}
        style={{ ...inputStyle(dark, 53 - 34.33, tune), caretColor: empty ? 'transparent' : tune.caret ?? CARET }}
      />
      {/* Apple's caret while empty (the browser's sits elsewhere before any text) */}
      {focused && empty && (
        <span
          style={{ position: 'absolute', zIndex: 1, left: 51 - 34.33 + (tune.caretDx ?? 0), top: 24 - 11, width: 2, height: 22, borderRadius: 1, pointerEvents: 'none', background: tune.caret ?? CARET }}
        />
      )}
    </div>
  );
});

/** A drawn magnifier (SF Symbol magnifyingglass's shape), when no icon image is given. */
function Magnifier({ size, colour }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" style={{ display: 'block' }}>
      <circle cx="6.6" cy="6.6" r="5.1" fill="none" stroke={colour} strokeWidth="1.8" />
      <line x1="10.4" y1="10.4" x2="14.8" y2="14.8" stroke={colour} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export const GlassSearchField = forwardRef(function GlassSearchField(
  { value, defaultValue, onChange, placeholder = 'Search', width = 346, icon, autoFocus, tune = {}, squish, style, className, ...rest },
  ref
) {
  const dark = useGlassDark();
  const ink = dark ? '#fff' : '#000';
  const [text, setText] = useText(value, defaultValue, onChange);
  const ph = usePlaceholderClass(tune.text ?? (dark ? 'rgba(235,235,245,0.9)' : 'rgba(60,60,67,0.65)'));
  const host = useRef(null);
  const fieldLens = mergeLens(savedLens('search', 'field', dark, searchFieldLens(dark)), tune.lens);
  const glass = useGlassHost(host, fieldLens, [dark]);
  useGlassText(host, fieldText(fieldLens), [dark]);
  // OUR squish & stretch (1.5's "textField" group; squish={false} = off)
  useGlassSquish(host, squishOf(squish, SQUISH.textField), () => [glass.current]);
  const iw = icon?.w ?? 16.33;
  const ih = icon?.h ?? 16.33;
  const cx = 22.17 + (tune.iconDx ?? 0);
  const cy = 23.83 + (tune.iconDy ?? 0);
  return (
    <div ref={host} data-glass-host="" style={{ position: 'relative', width, height: 48, borderRadius: 24, ...style }}>
      <span style={{ position: 'absolute', left: cx - iw / 2, top: cy - ih / 2, width: iw, height: ih, pointerEvents: 'none' }}>
        {icon?.src ? (
          <span
            style={{
              display: 'block', width: iw, height: ih, background: ink,
              WebkitMask: `url(${icon.src}) center / 100% 100% no-repeat`, mask: `url(${icon.src}) center / 100% 100% no-repeat`,
            }}
          />
        ) : (
          <Magnifier size={iw} colour={ink} />
        )}
      </span>
      <input
        {...rest}
        ref={ref}
        value={text}
        onChange={setText}
        placeholder={placeholder}
        autoFocus={autoFocus}
        className={[ph, className].filter(Boolean).join(' ')}
        style={{ ...inputStyle(dark, (tune.textX ?? 68) - 28, { ...tune, textDy: tune.textDy ?? 0.5 }), font: `400 ${tune.size ?? 17}px/1 ${SYS}` }}
      />
    </div>
  );
});
