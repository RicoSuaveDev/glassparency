/**
 * =============================================================================
 * v2/useGlassSquish.js — OUR squish & stretch on any 2.0 control
 * =============================================================================
 * 1.5's squish (../squish.js createSquish, UNCHANGED — never re-tuned): a
 * press swells the glass (squishGrow), dragging pulls it towards the finger
 * (squishPull), and the release springs it back with a wobble (squishBounce).
 * It scales the control's element with CSS; the control's glass canvas lives
 * inside the element, so the glass swells along. While it moves, the glass
 * is drawn again on every engine frame (the squish runs on frames of its own,
 * which the engine can't see) — exactly as the 2.0 tab bar does.
 *
 *   useGlassSquish(ref, squish, glassHandles)
 *     ref           the element to squish (the control's outer glass)
 *     squish        false / 0 = off, or { squish, squishGrow, squishPull,
 *                   squishBounce } (1.5's keys), or a preset name below
 *     glassHandles  () => [handle, …]: every glass inside the element
 *                   (useGlassHost refs' .current), repainted while it moves
 *   returns { active } — true while a press squishes (a control that has a
 *   press grow of its own, like Apple's held button scale, skips it then:
 *   squish replaces it, as it replaced pressScale in 1.5).
 *
 * Defaults per control = 1.5's glass.config.json groups (SQUISH below).
 * =============================================================================
 */
import { useEffect, useRef } from 'react';
import { createSquish } from './legacy/squish';

/** 1.5's per-group squish settings (glass.config.json), by 2.0 control. */
export const SQUISH = {
  button: { squish: 0.8, squishGrow: 1.1, squishPull: 10, squishBounce: 0.55 },
  iconButton: { squish: 0.8, squishGrow: 1.18, squishPull: 12, squishBounce: 0.55 },
  checkbox: { squish: 0.8, squishGrow: 1.18, squishPull: 10, squishBounce: 0.55 },
  textField: { squish: 0.6, squishGrow: 1.03, squishPull: 0, squishBounce: 0.5 },
  clearButton: { squish: 1, squishGrow: 1.35, squishPull: 8, squishBounce: 0.6 },
  tabBar: { squish: 0.7, squishGrow: 1.035, squishPull: 0, squishBounce: 0.45 },
  segmented: { squish: 0.6, squishGrow: 1.03, squishPull: 0, squishBounce: 0.45 },
  stepper: { squish: 0.8, squishGrow: 1.06, squishPull: 8, squishBounce: 0.5 },
  off: { squish: 0 },
};

/** The squish settings of a prop: false/0 = off, a preset name, an object (over the default). */
export function squishOf(prop, fallback) {
  if (prop === false || prop === 0 || prop === null) return SQUISH.off;
  if (typeof prop === 'string') return SQUISH[prop] ?? fallback;
  if (prop && typeof prop === 'object') return { ...fallback, ...prop };
  return fallback;
}

export function useGlassSquish(ref, squish, glassHandles) {
  const cfg = useRef(squish);
  cfg.current = squish;
  const handles = useRef(glassHandles);
  handles.current = glassHandles;
  const state = useRef({ active: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const sq = createSquish(el, () => cfg.current || SQUISH.off);
    let driving = null;
    /** Repaint the glass inside on every engine frame while the squish moves. */
    const follow = () => {
      const hs = (handles.current?.() || []).filter(Boolean);
      const h = hs[0];
      if (!h?.drive || driving) return;
      driving = h.drive(() => {
        for (const g of (handles.current?.() || []).filter(Boolean)) g.repaint?.();
        const on = !!sq.active;
        if (!on) driving = null;
        return on;
      });
    };
    const move = (e) => sq.drag(e.clientX, e.clientY);
    const up = () => {
      removeEventListener('pointermove', move, true);
      removeEventListener('pointerup', up, true);
      removeEventListener('pointercancel', up, true);
      sq.release();
      state.current.active = false;
      follow();
    };
    const down = (e) => {
      if (!(cfg.current?.squish > 0)) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (el.matches(':disabled, [aria-disabled="true"]')) return;
      state.current.active = true;
      sq.press(e.clientX, e.clientY);
      addEventListener('pointermove', move, true);
      addEventListener('pointerup', up, true);
      addEventListener('pointercancel', up, true);
      follow();
    };
    el.addEventListener('pointerdown', down);
    return () => {
      el.removeEventListener('pointerdown', down);
      removeEventListener('pointermove', move, true);
      removeEventListener('pointerup', up, true);
      removeEventListener('pointercancel', up, true);
      driving?.();
      sq.destroy();
    };
  }, [ref]);
  return state.current;
}
