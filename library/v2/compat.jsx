/**
 * =============================================================================
 * v2/compat.jsx — Glassparency 1.5.3's API on the 2.0 controls (API rework,
 * user 2026-12-23)
 * =============================================================================
 * The rule (user): the API follows the current 2.0 controls; every 1.5.3 name,
 * prop and config key that can be kept WITHOUT changing how a 2.0 control
 * looks or behaves is kept, and the new 2.0 ways stay.
 *
 * So each exported name below is the 2.0 control, unchanged (its own file is
 * not touched), with a thin wrapper in front of it that does one of two
 * things, and nothing else:
 *
 *   1. MAP  a 1.5.3 prop that means the same thing on the 2.0 control is
 *           passed to it under the 2.0 name (onOpenChange → onPresentedChange,
 *           1.5's segment children → items). Never a look or behaviour change:
 *           only props the caller gave are renamed.
 *   2. ROUTE a call that uses props only 1.5.3 had — its config groups
 *           (groups / glassProps / group / glass), trigger glass
 *           (triggerGroup…), or a different control shape (a tab bar built
 *           from children, a scroll edge that wraps a scroller) — renders
 *           1.5.3's own control (the *15 export, legacy/), exactly as 1.5.3
 *           drew it, on the 2.0 engine. 2.0 has no way to say those things,
 *           so 1.5.3 code keeps working unchanged and new code gets 2.0.
 *
 * A call with neither renders the 2.0 control exactly as it is imported from
 * its own file (same props object, same ref).
 *
 * What can't be kept (documented in docs/glassparency-2.0-api.md, "1.5.3 →
 * 2.0"): GlassSlider's default max (2.0: 1, SwiftUI's 0...1; 1.5.3: 100),
 * GlassMenu's onSelect arguments (2.0: (row, index); 1.5.3: (index, element)),
 * GlassStepper's value label (2.0 has none, as Apple's; give showValue /
 * format and it is 1.5.3's stepper).
 * =============================================================================
 */
import { Children, forwardRef, isValidElement } from 'react';
import { GlassSwitch as Switch2 } from './Switch';
import { GlassSlider as Slider2 } from './Slider';
import { GlassStepper as Stepper2 } from './Stepper';
import { GlassSegmented as Segmented2 } from './Segmented';
import { GlassTextField as TextField2 } from './TextField';
import { GlassTabBar as TabBar2 } from './TabBar';
import { GlassScrollEdge as ScrollEdge2 } from './Toolbar';
import { GlassEffect, useGlass as useGlass2 } from './Effect';
import { resolveGlass as resolveGlass2 } from './config';
import { resolveGlass as resolveGlass15 } from './legacy/config';
import { GlassMenu as Menu2, GlassPopover as Popover2, GlassPicker as Picker2, GlassSheet as Sheet2 } from './Present';
import {
  GlassSwitch15,
  GlassSlider15,
  GlassStepper15,
  GlassSegmented15,
  GlassTextField15,
  GlassTabBar15,
  GlassScrollEdge15,
  GlassPopover15,
  GlassMenu15,
  GlassSheet15,
  Glass15,
  useGlass15,
} from './legacy/index.js';

/** True when the caller gave any of `keys` (undefined counts as not given). */
const gave = (props, keys) => keys.some((k) => props[k] !== undefined);

/** The 1.5.3 config props every 1.5.3 control took. */
const CONFIG = ['groups', 'glassProps'];
/**
 * 1.5.3-only props written as `prop={cond ? x : undefined}` reach the wrapper as keys with
 * the value undefined (DBP's Segmented: glassProps={glassLayer ? … : undefined}). Not given,
 * so not routed — and taken off here, or the 2.0 control spreads them onto its DOM element.
 */
const LEGACY_KEYS = ['groups', 'glassProps', 'group', 'glass', 'lensScale', 'inset', 'showValue', 'format', 'clearable', 'onClear', 'triggerGroup', 'triggerGlass', 'triggerClassName', 'triggerStyle', 'triggerDisabled', 'placement', 'align', 'arrow', 'edges', 'effect', 'look', 'lookColor', 'onOpenChange'];
function withoutLegacyKeys(props) {
  let out = props;
  for (const k of LEGACY_KEYS) {
    if (k in props && props[k] === undefined) {
      if (out === props) out = { ...props };
      delete out[k];
    }
  }
  return out;
}

/**
 * A ref-forwarding name: 1.5.3's control when `use15(props)` says so, else the
 * 2.0 control with `map(props)` (default: the props as they are).
 */
function compat(name, Modern, Legacy, use15, map) {
  const C = forwardRef(function GlassCompat(props, ref) {
    if (use15(props)) return <Legacy ref={ref} {...props} />;
    const p = withoutLegacyKeys(props);
    return <Modern ref={ref} {...(map ? map(p) : p)} />;
  });
  C.displayName = name;
  return C;
}
/** The same for the presentation components (no refs: plain functions). */
function compatFn(name, Modern, Legacy, use15, map) {
  const C = function GlassCompat(props) {
    if (use15(props)) return <Legacy {...props} />;
    const p = withoutLegacyKeys(props);
    return <Modern {...(map ? map(p) : p)} />;
  };
  C.displayName = name;
  return C;
}
/** 1.5.3's onOpenChange(open) = 2.0's onPresentedChange(open) (given only if the caller gave it). */
function openChange(props) {
  if (props.onOpenChange === undefined) return props;
  const { onOpenChange, ...rest } = props;
  return { ...rest, onPresentedChange: rest.onPresentedChange ?? onOpenChange };
}

// --- Controls -------------------------------------------------------------------------
// Toggle: 1.5.3's checked / defaultChecked / onChange(checked) / disabled are 2.0's own names.
export const GlassSwitch = compat('GlassSwitch', Switch2, GlassSwitch15, (p) => gave(p, CONFIG));
// Slider: value / defaultValue / min / max / step / onChange / onChangeEnd / disabled are 2.0's
// names too (only the default max differs: see the header).
export const GlassSlider = compat('GlassSlider', Slider2, GlassSlider15, (p) => gave(p, CONFIG));
// Stepper: a value label (showValue / format) is 1.5.3's stepper; Apple's has none.
export const GlassStepper = compat('GlassStepper', Stepper2, GlassStepper15, (p) => gave(p, [...CONFIG, 'showValue', 'format']));
// Text field: 1.5.3's leading icon element and clear button are 1.5.3's field.
export const GlassTextField = compat('GlassTextField', TextField2, GlassTextField15, (p) => gave(p, [...CONFIG, 'icon', 'clearable', 'onClear']));
// Segmented: 1.5.3 built its segments from children (each one data-gp-item): those become
// 2.0's items (a segment's own content: its text, or the element). lensScale / inset tuned
// 1.5.3's lens: 1.5.3's control.
export const GlassSegmented = compat(
  'GlassSegmented',
  Segmented2,
  GlassSegmented15,
  (p) => gave(p, [...CONFIG, 'lensScale', 'inset']),
  (p) => {
    if ((p.items && p.items.length) || p.children == null) return p;
    const { children, ...rest } = p;
    const items = Children.toArray(children).map(segmentItem);
    return { ...rest, items };
  }
);
/**
 * One 1.5.3 segment (an element, usually <button data-gp-item>, or plain text) as a 2.0
 * item: its text alone as a string (2.0's text label), else its content as one element
 * (an icon + text, as DBP's Segmented draws them). Empty parts (`{o.icon && …}`) drop out.
 */
function segmentItem(c) {
  const kids = isValidElement(c) ? Children.toArray(c.props.children) : [c];
  if (kids.every((k) => typeof k === 'string' || typeof k === 'number')) return kids.join('');
  return <>{kids}</>;
}
// Tab bar: 1.5.3's is built from children (items with icons of any kind); 2.0's from `tabs`.
export const GlassTabBar = compat('GlassTabBar', TabBar2, GlassTabBar15, (p) => gave(p, [...CONFIG, 'lensScale', 'inset']) || (!(p.tabs && p.tabs.length) && p.children != null));
// Scroll edge: 1.5.3's wraps a scroll box (children, edges, effect…); 2.0's is Apple's edge bar.
export const GlassScrollEdge = compat('GlassScrollEdge', ScrollEdge2, GlassScrollEdge15, (p) => p.children != null || gave(p, ['as', 'edges', 'effect', 'size', 'inset', 'color']));

// --- Presentation ---------------------------------------------------------------------
const TRIGGER = ['group', 'glassProps', 'triggerGroup', 'triggerGlass', 'triggerClassName', 'className', 'placement', 'align'];
// Popover: 1.5.3's label + children (the panel) is also 2.0's form; onOpenChange is mapped.
export const GlassPopover = compatFn('GlassPopover', Popover2, GlassPopover15, (p) => gave(p, TRIGGER), openChange);
// Menu: 1.5.3's label + children (buttons, their onClick runs) is 2.0's form too; 1.5.3's
// trigger options and its arrow popover are 1.5.3's menu.
export const GlassMenu = compatFn('GlassMenu', Menu2, GlassMenu15, (p) => gave(p, [...TRIGGER, 'triggerStyle', 'triggerDisabled', 'arrow']), openChange);
// Picker (2.0 only): onOpenChange mapped, like the menu it opens from.
export const GlassPicker = compatFn('GlassPicker', Picker2, Picker2, () => false, openChange);
// Sheet: open / onClose / detents / detent / onDetentChange are taken by 2.0's sheet itself.
export const GlassSheet = compatFn('GlassSheet', Sheet2, GlassSheet15, (p) => gave(p, [...CONFIG, 'className']));

// --- resolveGlass --------------------------------------------------------------------
/**
 * resolveGlass is a name both versions have, meaning different things:
 *   1.5.3  resolveGlass(group, props?, state?)       a config group's resolved glass props
 *   2.0    resolveGlass(control, props?, { provider, dark })  a 2.0 control's settings
 * Three names are both a 2.0 control and a 1.5.3 group (button, textField, sheet). So:
 * 2.0's when the call passes 2.0's options ({ provider } / { dark }) or names something only
 * 2.0 has ('glass', toggle, slider, tabView, progressView); otherwise 1.5.3's (1.5.3 code,
 * e.g. DBP's Glass lab: resolveGlass(group)). The 2.0 controls call config.js directly.
 * resolveGlass15 is always 1.5.3's.
 */
const ONLY_2 = ['glass', 'toggle', 'slider', 'tabView', 'progressView'];
export function resolveGlass(name, props, opts) {
  const v2opts = opts && typeof opts === 'object' && ('provider' in opts || 'dark' in opts);
  if (v2opts || ONLY_2.includes(name)) return resolveGlass2(name, props, opts);
  return resolveGlass15(name, props, opts);
}
export { resolveGlass15 };

// --- Glass / useGlass -----------------------------------------------------------------
// <Glass>: 2.0's .glassEffect; 1.5.3's group system (group / glass / as / look / icon) is 1.5.3's.
export const Glass = compat('Glass', GlassEffect, Glass15, (p) => gave(p, ['group', 'glass', 'as', 'look', 'lookColor', 'icon']));
/**
 * useGlass(ref) / useGlass(ref, props) = 2.0's .glassEffect on your element.
 * useGlass(ref, group, props?) = 1.5.3's group system: `group` is a config group name, or
 * null / false / undefined for no glass (1.5.3 code switches glass off that way, e.g.
 * useGlass(ref, open ? 'menu' : null)). Told apart by the arguments: an object (or nothing at
 * all) is 2.0's form, anything else 1.5.3's. Both hooks run on every render, the one not
 * asked for on nothing (no group / no element), so a call site that flips between a group
 * and null keeps the same hooks in the same order.
 */
const NO_ELEMENT = { current: null };
export function useGlass(ref, a, b) {
  // (arguments.length: useGlass(ref, undefined) is 1.5.3's "no glass", useGlass(ref) 2.0's glass)
  const modern = arguments.length < 2 || (a !== null && typeof a === 'object');
  const legacy = useGlass15(ref, modern ? null : a, modern ? undefined : b);
  const glass = useGlass2(modern ? ref : NO_ELEMENT, modern ? a : undefined);
  return modern ? glass : legacy;
}
