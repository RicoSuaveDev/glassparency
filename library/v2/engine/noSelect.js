/**
 * =============================================================================
 * glass/v2/engine/noSelect.js — Controls never select their text
 * =============================================================================
 * A press-and-drag on a glass control (a button, a switch, a slider's knob, a
 * tab bar, a wheel …) must never highlight its label, show the text-selection
 * loupe or the iOS callout: those are controls, not text. Only real text
 * entry stays selectable — <input>, <textarea> and contenteditable inside a
 * control (a search field inside a toolbar, say).
 *
 * Content glass is NOT covered: a GlassCard, GlassEffect, a sheet's or a
 * popover's body hold the page's own text, which stays selectable.
 *
 * Which elements are controls:
 *   [data-glass-control]   — 2.0 controls set it on their root element
 *                            (GlassButton, GlassSegmented, GlassSwitch, …);
 *   1.5 controls (v2/legacy) by their own root attributes: switch, slider,
 *   stepper, range, block slider, lens bar (tab bar + sidebar), segmented,
 *   checkbox, radio, select, menu, tooltip, toasts.
 *
 * :where() keeps every rule at zero specificity: a site's own user-select
 * rule still wins, wherever it is.
 *
 * Injected once, the first time any glass is attached (engine/attachGlass.js);
 * the nonce of a strict CSP is the page picture's (setPictureNonce).
 * =============================================================================
 */

const CONTROLS = [
  '[data-glass-control]',
  '[data-gp-switch]',
  '[data-gp-slider]',
  '[data-gp-stepper]',
  '[data-gp-range]',
  '[data-gp-block]',
  '[data-gp-lensbar]',
  '[data-gp-segmented]',
  '[data-gp-check]',
  '[data-gp-radio]',
  '[data-gp-radiogroup]',
  '[data-gp-select]',
  '[data-gp-menu]',
  '[data-gp-tooltip]',
  '[data-gp-toasts]',
].join(', ');

/** Text entry: stays selectable even inside a control. */
const TEXT_ENTRY = 'input, textarea, [contenteditable]:not([contenteditable="false"])';

const CSS = `
:where(${CONTROLS}),
:where(${CONTROLS}) * {
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}
:where(${CONTROLS}) :where(${TEXT_ENTRY}) {
  -webkit-user-select: text;
  user-select: text;
  -webkit-touch-callout: default;
}
`;

let injected = false;

/** Adds the stylesheet once (no-op on the server and after the first call). */
export function ensureNoSelect(nonce) {
  if (injected || typeof document === 'undefined') return;
  injected = true;
  const style = document.createElement('style');
  style.setAttribute('data-glassparency-noselect', '');
  if (nonce) style.nonce = nonce;
  style.textContent = CSS;
  // first in <head>: any site rule after it wins on equal (zero) specificity
  document.head.prepend(style);
}
