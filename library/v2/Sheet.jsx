/**
 * =============================================================================
 * v2/Sheet.jsx — GlassSheet + GlassAlert (Glassparency 2.0): Apple's iOS 27
 * sheet and alert / confirmation dialog
 * =============================================================================
 * Ported from the private lab (reference/web/parity.jsx SheetGlass /
 * SheetLarge / SheetBody's grabber, AlertBox, AlertDialog), numbers unchanged.
 *
 * GlassSheet (captures/lab/apple/sheet-{small,medium,large}-*.png). Placed
 *   absolutely in its container (Apple's: the 402 x 874 pt screen):
 *   small / medium  floating glass (sheetLens), 7.67 pt from the sides, its
 *                   bottom 9 pt up, 223.67 / 450 pt tall, radius 40.
 *   large           SOLID, full width from 62 pt down: (242,242,247) light,
 *                   (28,28,30) dark; runs 40 pt past the bottom.
 *   A grabber 57.33 x 4 at 5.67 pt (tap it: onGrab). Children: the content,
 *   clipped to the sheet. The page dim is the caller's (black 0.2 / 0.478).
 *   Props: detent ('small' | 'medium' | 'large'), height, onGrab, tune
 *   ({ lens, radius, bottom }), children.
 *
 * GlassAlert (captures/lab/apple/alert-{alert,dialog}-*.png):
 *   variant 'alert'   a 321.33 pt glass box (alertLens): title 17 semibold,
 *                     message 15 grey, two 140 x 48 pills side by side
 *                     (more than two stack).
 *   variant 'dialog'  the confirmation dialog: 241.33 pt (dialogLens), the
 *                     pills 208 x 48 stacked 56 apart, a tail down to its
 *                     button (DIALOG_TAIL; tail={...} / false).
 *   Text is left-aligned as Apple's iOS 27 alerts. Placing it, and the dim
 *   behind the alert, are the caller's.
 *   Props: title, message, actions ([{ label, destructive?, onPress? }]),
 *   variant, tail, tune ({ lens, radius, pill, msg, red, titleDy, msgDy, btnDy }).
 * =============================================================================
 */
import { forwardRef, Fragment, useRef } from 'react';
import { useGlassDark, useGlassSettings } from './GlassProvider';
import { useGlassHost, mergeLens } from './useGlassHost';
import { useGlassText } from './useGlassText';
import { sheetLens, alertLens, dialogLens, DIALOG_TAIL } from './materials';
import { savedLens } from './saved'; // the user's tuner defaults (Save as defaults)

const SYS = '-apple-system, "SF Pro Text", system-ui, sans-serif';
const NO_GLASS = { current: null };

function useRefs(host, ref) {
  return (el) => {
    host.current = el;
    if (typeof ref === 'function') ref(el);
    else if (ref) ref.current = el;
  };
}

// The two grabber colours (glass sheet / the large solid sheet), light & dark
const GRAB = { glass: ['rgb(147,142,149)', 'rgb(176,173,178)'], solid: ['rgb(183,183,191)', 'rgb(98,98,103)'] };

/**
 * `moving` (GlassSheet's motion; leave it out to place the sheet by its
 * detent): 'glass' or 'solid'. The sheet is then placed by the CSS vars
 * --gp-l / --gp-t / --gp-w / --gp-h (px) that GlassSheet sets every frame,
 * and the large sheet's solid fades in over the glass by --gp-solid (0..1);
 * 'solid' = fully solid, its glass taken off as the resting large sheet's.
 */
export const GlassSheetPanel = forwardRef(function GlassSheetPanel({ presentationDetents, detent: detentProp, height, onGrab, moving, tune = {}, style, children, ...rest }, ref) {
  const dark = useGlassDark();
  // .presentationDetents (old name: detent, one value): the sheet shows the
  // first; prop, else the config, else SwiftUI's default .large.
  const detents = useGlassSettings('sheet', { presentationDetents: presentationDetents ?? (detentProp ? [detentProp] : undefined) }).presentationDetents;
  const detent = detents?.[0] ?? 'large';
  const host = useRef(null);
  const large = detent === 'large';
  const solid = moving ? moving === 'solid' : large; // no glass: the large sheet is solid
  const sheetGlass = mergeLens(savedLens('sheet', 'sheet', dark, sheetLens(dark)), tune.lens);
  useGlassHost(solid ? NO_GLASS : host, sheetGlass, [dark, solid]);
  // 1.5.3's textColor "auto" (useGlassText.js) while it is glass; the solid
  // large sheet keeps the theme's ink. As 1.5.3's glass.css, the colour goes
  // on the panel itself: its content inherits it.
  useGlassText(host, !solid && { light: '#fff', dark: '#000', tint: sheetGlass.tintColor ?? (dark ? '#000' : '#fff'), tintOpacity: sheetGlass.tint ?? 0 }, [dark, solid]);
  const sheetInk = solid ? (dark ? '#fff' : '#000') : `var(--glass-text, ${dark ? '#fff' : '#000'})`;
  const grab = (large ? GRAB.solid : GRAB.glass)[dark ? 1 : 0];
  const solidColour = dark ? 'rgb(28,28,30)' : 'rgb(242,242,247)';
  const bottom = tune.bottom ?? 9; // pt from the container's bottom (Apple's 865 of 874)
  const h = height ?? (detent === 'small' ? 223.67 : 450);
  const box = moving
    ? { left: 'var(--gp-l)', top: 'var(--gp-t)', width: 'var(--gp-w)', height: 'var(--gp-h)' }
    : large
    ? { left: 0, top: 62, width: '100%', height: 'calc(100% - 22px)', background: solidColour }
    // placed by its top (calc), not bottom: a bottom anchor lands 1/64 px off Apple's top
    : { left: 7.67, top: `calc(100% - ${bottom + h}px)`, width: 'calc(100% - 15.33px)', height: h };
  return (
    <div {...rest} ref={useRefs(host, ref)} data-glass-host={solid ? undefined : ''} style={{ position: 'absolute', borderRadius: tune.radius ?? 40, color: sheetInk, ...box, ...style }}>
      {/* the contents, clipped to the sheet (a list may run on below its bottom) */}
      <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', borderRadius: 'inherit' }}>
        {/* moving: the large sheet's solid, fading in over the glass */}
        {moving && <div style={{ position: 'absolute', inset: 0, background: solidColour, opacity: 'var(--gp-solid, 0)' }} />}
        <span data-gp-grabber="" onClick={onGrab} style={{ position: 'absolute', left: 'calc(50% - 28.665px)', top: 5.67, width: 57.33, height: 4, borderRadius: 2, background: moving ? GRAB.glass[dark ? 1 : 0] : grab }} />
        {moving && (
          <span style={{ position: 'absolute', left: 'calc(50% - 28.665px)', top: 5.67, width: 57.33, height: 4, borderRadius: 2, background: GRAB.solid[dark ? 1 : 0], opacity: 'var(--gp-solid, 0)', pointerEvents: 'none' }} />
        )}
        {children}
      </div>
    </div>
  );
});

// Layouts, pt from the box's top-left (measured)
const ALERT = { w: 321.33, textX: 31.34, msgX: 31.34, title: 31.83, msg: 59, pillTop: 88.33, pillW: 140, pillX: [16.67, 164.67], btnDy: 0.5, end: 16 };
const DIALOG = { w: 241.33, textX: 32.33, msgX: 31.33, title: 32.5, msg: 59, pillTop: 89, pillW: 208, pillX: [16.67], pitch: 56, btnDy: 0, end: 14.67, btnCx: 121 }; // labels on Apple's screen centre (0.33 right of the pills')

export const GlassAlertPanel = forwardRef(function GlassAlertPanel(
  { title, message, actions = [], variant = 'alert', tail, tune = {}, style, ...rest },
  ref
) {
  const dark = useGlassDark();
  const host = useRef(null);
  const dialog = variant === 'dialog';
  const L = dialog ? DIALOG : ALERT;
  const t = dialog && tail !== false ? { ...DIALOG_TAIL, ...tail } : undefined;
  const alertGlass = mergeLens(dialog ? savedLens('alert', 'dialog', dark, dialogLens(dark)) : savedLens('alert', 'alert', dark, alertLens(dark)), tune.lens);
  useGlassHost(host, { ...alertGlass, ...(t ? { tail: t } : {}) }, [dark, variant, JSON.stringify(t)]);
  // 1.5.3's textColor "auto" (useGlassText.js): the title light or dark by
  // what is behind the panel, its frost mixed in
  useGlassText(host, { light: '#fff', dark: '#000', tint: alertGlass.tintColor ?? (dark ? '#000' : '#fff'), tintOpacity: alertGlass.tint ?? 0 }, [dark, variant]);
  const ink = `var(--glass-text, ${dark ? '#fff' : '#000'})`;
  const msgC = tune.msg ?? (dark ? 'rgba(235,235,245,0.6)' : 'rgba(60,60,67,0.6)');
  const pill = tune.pill ?? (dialog ? (dark ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.13)') : dark ? 'rgba(255,255,255,0.19)' : 'rgba(0,0,0,0.14)');
  const red = tune.red ?? (dark ? 'rgb(235,150,155)' : 'rgb(232,39,43)');
  const side = !dialog && actions.length <= 2; // Apple's alert: two side by side
  const pills = actions.map((a, i) => ({
    ...a,
    x: side ? L.pillX[i] : 16.67,
    w: side || dialog ? L.pillW : L.w - 33.34,
    top: side ? L.pillTop : L.pillTop + i * 56,
  }));
  const lastTop = pills.length ? pills[pills.length - 1].top : L.pillTop - 48;
  const h = lastTop + 48 + L.end;
  const bdy = tune.btnDy ?? L.btnDy;
  const text = (x, cy, size, weight, colour, centre, children) => (
    <span
      style={{
        position: 'absolute', left: x, top: cy, transform: centre ? 'translate(-50%, -50%)' : 'translateY(-50%)', color: colour,
        font: `${weight} ${size}px/1 ${SYS}`, whiteSpace: 'nowrap', pointerEvents: 'none',
      }}
    >
      {children}
    </span>
  );
  return (
    <div {...rest} ref={useRefs(host, ref)} role="alertdialog" data-glass-host="" style={{ position: 'relative', width: L.w, height: h, borderRadius: tune.radius ?? 34, ...style }}>
      {title && text(L.textX, L.title + (tune.titleDy ?? 0), 17, 600, ink, false, title)}
      {message && text(L.msgX, L.msg + (tune.msgDy ?? 0), 15, 400, msgC, false, message)}
      {pills.map((p, i) => (
        <Fragment key={`${p.label}${i}`}>
          <span role="button" onClick={p.onPress} style={{ position: 'absolute', left: p.x, top: p.top, width: p.w, height: 48, borderRadius: 24, background: pill }} />
          {text(L.btnCx ?? p.x + p.w / 2, p.top + 24 + bdy, 17, 400, p.destructive ? red : ink, true, p.label)}
        </Fragment>
      ))}
    </div>
  );
});
