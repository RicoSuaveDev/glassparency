/**
 * =============================================================================
 * v2/useGlassHost.js — mounts 2.0 engine glass inside an element (React hook)
 * =============================================================================
 * The React side of engine/attachGlass.js (moved here from the lab's
 * useLabGlass, behaviour unchanged): the engine module is loaded on first use
 * (it is large and needs WebGL2), then the glass is attached to ref.current.
 *
 * Returns a ref to the glass's handle (attachGlass's dispose function with
 * drive / touch / set / opacity on it), null until the engine has loaded. A
 * control animates its glass through that handle (handle.current.drive(step)).
 *
 * `options` are read when the glass is attached. Pass `deps` (e.g. [dark]) to
 * push new options into the live glass when they change (handle.set).
 * =============================================================================
 */
import { useEffect, useRef } from 'react';

export function useGlassHost(ref, options = {}, deps = []) {
  const handle = useRef(null);
  const latest = useRef(options);
  latest.current = options;
  useEffect(() => {
    if (!ref.current) return undefined;
    let off = () => {};
    let gone = false;
    import('./engine/attachGlass.js').then(({ attachGlass }) => {
      if (gone || !ref.current) return;
      off = attachGlass(ref.current, latest.current);
      handle.current = off;
    });
    return () => {
      gone = true;
      handle.current = null;
      off();
    };
    // a different ref (a sheet turning solid passes an empty one): glass off
    // this element / onto the new one; callers with one ref attach once
  }, [ref]); // eslint-disable-line react-hooks/exhaustive-deps
  // Live option changes (scheme switch and the like). Skipped on mount: the
  // attach above already used the newest options.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    handle.current?.set?.(latest.current);
  }, deps);
  return handle;
}

/** Deep-ish merge of a lens with overrides: bezel and bezel.snell merge too. */
export function mergeLens(base, over = {}) {
  return {
    ...base,
    ...over,
    bezel: { ...base.bezel, ...over.bezel, snell: { ...base.bezel?.snell, ...over.bezel?.snell } },
  };
}
