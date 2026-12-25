/**
 * =============================================================================
 * v2/GlassProvider.jsx — the Glassparency 2.0 root: colour scheme + page picture
 * =============================================================================
 * Every 2.0 control reads two things from here:
 *
 *   scheme   'light' | 'dark' | 'auto' (default). Apple's colours, lenses and
 *            grades are measured per scheme (light AND dark captures of every
 *            element), so each control picks its numbers from this. 'auto'
 *            follows the system (prefers-color-scheme) live.
 *
 *   root     what the glass refracts: ONE shared snapDOM picture of this
 *            element (engine/pagePicture.js). A CSS selector, an element or a
 *            React ref. Optional: leave it out when something else already
 *            points the picture at the page (the private lab does that itself,
 *            after its backdrop PNG has decoded).
 *   ready    optional Promise: the picture is taken after it settles (e.g. an
 *            image the page shows must be decoded first, or the first picture
 *            comes out blank). document.fonts.ready is always waited for.
 *
 *   config   optional 2.0 config (config.js: SwiftUI's modifiers as data) for
 *            everything inside, over configureGlass / presets: like a modifier
 *            on a parent view in SwiftUI. Its colorScheme is used when no
 *            `scheme` prop is given.
 *
 * 1.5.3's provider (Plan Phase 1.2 — glass/GlassProvider.jsx, same props,
 * same rules; the 2.0 engine instead of three.js canvases):
 *   look        "clear" | "frosted" | "tinted" | "smoke" (or { name, color })
 *   renderIcon  (name, size) => element, for <Glass icon="name">
 *   injectStyles  false = don't add glass.css (import it yourself: strict CSP)
 *   nonce       CSP nonce for the <style> elements the glass adds
 * It decides whether the engine can draw here (engine/glassState.js:
 * global.enabled, "Reduce transparency", hardware WebGL 2 — phones allowed,
 * decided for 2.0), shows 1.5.3's CSS glass when it can't or while a lost
 * WebGL context is being recovered, sets <html data-glass="on"> only while
 * the engine draws, publishes the status (registry.js getStatus), and keeps
 * 1.5.3's redraw triggers: CSS transitions / animations (800 ms), DOM changes
 * in the root, resize, fonts. Only one provider runs the glass at a time.
 *
 * useGlassSettings(control, props) is how a control reads its settings: the
 * whole precedence chain (built-in, configureGlass, presets, this provider's
 * config, the control's props), colours picked for the scheme, re-read live
 * when any config changes.
 * =============================================================================
 */
import { createContext, useContext, useEffect, useInsertionEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { checkGlassConfig, configScheme, getGlassConfigVersion, legacyPart, resolveGlass, subscribeGlassConfig } from './config';
import { addGlassPresets as legacyPresets, applyGlassLook, glassRoot, notifyConfigChanged, subscribeConfig } from './legacy/config';
import { setIconRenderer } from './legacy/registry';
import { setSnapshotNonce } from './legacy/snapshot';
import { defineGlassElement } from './legacy/element';
import { providerOwnsCss } from './legacy/bridge';
import glassCss from './legacy/glass.css?inline';
import { check as checkGlass, glassMode, onGlassMode } from './engine/glassState.js';

// --- 1.5.3's provider pieces (glass/GlassProvider.jsx) -----------------------
// Only one provider runs the glass (it is page-wide).
let owner = null;
// glass.css on the page once, however many providers mount (counted).
let styleEl = null;
let styleUsers = 0;
/**
 * glass.css on the page NOW, before React runs the provider's insertion effect (1.5.3's
 * ensureGlassStyles, for the plain-JS API: v2/standalone.js builds switches / sliders straight
 * away and they must be measured with the CSS applied). The provider then finds it and adds no
 * second copy; it is removed with the last provider, as the provider's own.
 */
export function ensureGlassStyles(nonce) {
  if (styleEl || typeof document === 'undefined' || document.querySelector('style[data-glassparency-legacy]')) return;
  providerOwnsCss();
  styleEl = document.createElement('style');
  styleEl.setAttribute('data-glassparency-legacy', '');
  if (nonce) styleEl.nonce = nonce;
  styleEl.textContent = glassCss;
  document.head.appendChild(styleEl);
}
/** engine/attachGlass.js repaintAll, loaded with the engine (not in the main chunk). */
let repaintMod = null;
const repaintAll = (ms) => {
  if (repaintMod) return repaintMod.repaintAll(ms);
  import('./engine/attachGlass.js').then((m) => {
    repaintMod = m;
    m.repaintAll(ms);
  });
  return undefined;
};
/**
 * (1.5.3) CSS properties whose transition only repaints the element itself:
 * it can't move, resize or reveal anything else — no 800 ms redraw for it.
 */
const PAINT_ONLY = new Set(['color', 'background-color', 'background', 'background-image', 'background-position', 'border-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'outline', 'outline-color', 'outline-offset', 'box-shadow', 'text-shadow', 'text-decoration-color', 'caret-color', 'fill', 'stroke', 'opacity', 'filter']);
/** (1.5.3) Could this node affect glass? The window, glass, inside glass, or holding glass. */
function touchesGlass(n) {
  if (!n || n.nodeType !== 1) return true;
  if (n.closest('[data-glass-id], [data-glass-host]')) return true;
  return Boolean(n.querySelector('[data-glass-id], [data-glass-host]'));
}
/** (1.5.3) Part of the glass itself (its canvases, the live filters)? */
function ownNode(n) {
  const el = n?.nodeType === 1 ? n : n?.parentElement;
  return Boolean(el?.closest?.('canvas[aria-hidden], [data-glass-live-filters], svg[data-glass-filters]'));
}
/** A stable key for a prop object (often a new object each render). */
function stableKey(v) {
  try {
    return JSON.stringify(v);
  } catch {
    return v;
  }
}

const SchemeContext = createContext('light');
// The nearest provider's config, checked (null = none).
const ConfigContext = createContext(null);

/** True when the system asks for dark (and follows it live). */
function useSystemDark(enabled) {
  const query = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const [dark, setDark] = useState(() => !!query?.matches);
  useEffect(() => {
    if (!enabled || !query) return undefined;
    const on = () => setDark(query.matches);
    on();
    query.addEventListener('change', on);
    return () => query.removeEventListener('change', on);
  }, [enabled]);
  return dark;
}

/** Resolves the `root` prop to an element (selector, element or ref). */
function resolveRoot(root) {
  if (!root) return null;
  if (typeof root === 'string') return document.querySelector(root);
  if (root instanceof Element) return root;
  return root.current || null;
}

export function GlassProvider({ scheme: schemeProp, config, root, ready, look, renderIcon, injectStyles = true, nonce, children }) {
  // --- (1.5.3) look / renderIcon / nonce: applied while rendering, so
  // children rendering in this same pass already see them ---
  const lookKey = useRef(undefined);
  const announce = useRef(false);
  const nextLook = look === undefined ? undefined : look === null || typeof look === 'string' ? look || null : stableKey(look);
  if (nextLook !== lookKey.current) {
    lookKey.current = nextLook;
    if (look !== undefined) {
      const l = look && typeof look === 'object' ? look : { name: look };
      applyGlassLook(l.name ?? null, { color: l.color }, { silent: true });
      announce.current = true;
    }
  }
  if (renderIcon !== undefined) setIconRenderer(renderIcon);
  if (nonce !== undefined) setSnapshotNonce(nonce);
  useLayoutEffect(() => {
    if (!announce.current) return;
    announce.current = false;
    notifyConfigChanged();
  });
  // <glass-ui> works wherever the glass runs (client only; once per page)
  useLayoutEffect(() => {
    defineGlassElement();
  }, []);

  // --- (1.5.3) One provider at a time ---
  const token = useRef(null);
  if (!token.current) token.current = {};
  const [duplicate, setDuplicate] = useState(false);
  useEffect(() => {
    if (owner && owner !== token.current) {
      console.warn('glass: another <GlassProvider> is already running — this one only renders its children');
      setDuplicate(true);
      return undefined;
    }
    owner = token.current;
    return () => {
      if (owner === token.current) owner = null;
    };
  }, []);

  // --- (1.5.3) glass.css ---
  useInsertionEffect(() => {
    if (typeof document === 'undefined' || duplicate) return undefined;
    providerOwnsCss(); // (the bridge no longer adds its own copy)
    if (!injectStyles) return undefined;
    styleUsers += 1;
    if (!styleEl && !document.querySelector('style[data-glassparency-legacy]')) {
      styleEl = document.createElement('style');
      styleEl.setAttribute('data-glassparency-legacy', '');
      if (nonce) styleEl.nonce = nonce;
      styleEl.textContent = glassCss;
      document.head.appendChild(styleEl);
    }
    return () => {
      styleUsers -= 1;
      if (styleUsers <= 0) {
        styleUsers = 0;
        styleEl?.remove();
        styleEl = null;
      }
    };
  }, [injectStyles, duplicate, nonce]);

  // --- (1.5.3) Can the engine draw here? Decided now, again when the config
  // or the "Reduce transparency" setting changes (glassState.js) ---
  const [mode, setMode] = useState(() => (typeof window === 'undefined' ? 'starting' : glassMode()));
  useEffect(() => {
    if (duplicate) return undefined;
    checkGlass();
    setMode(glassMode());
    const offMode = onGlassMode((s) => setMode(s.mode));
    const offConfig = subscribeConfig(() => checkGlass());
    let mq = null;
    try {
      mq = window.matchMedia?.('(prefers-reduced-transparency: reduce)');
    } catch {
      mq = null;
    }
    const recheck = () => checkGlass();
    mq?.addEventListener?.('change', recheck);
    return () => {
      offMode();
      offConfig();
      mq?.removeEventListener?.('change', recheck);
    };
  }, [duplicate]);

  // --- (1.5.3) Redraw triggers, while the engine draws ---
  useEffect(() => {
    if (duplicate || mode !== 'on') return undefined;
    let raf = 0;
    const soon = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        repaintAll(0);
      });
    };
    // keep drawing while CSS animates — not for a transition that can't
    // move or restyle any glass (1.5.3 PAINT_ONLY / touchesGlass)
    const onTransition = (ev) => {
      if (PAINT_ONLY.has(ev.propertyName) && !touchesGlass(ev.target)) return;
      repaintAll(800);
    };
    const onAnim = () => repaintAll(800);
    // DOM changes can move glass (text rewritten with the same value —
    // snapDOM does that while capturing — moves nothing; nor do the glass's
    // own canvases and filters)
    const mo = new MutationObserver((records) => {
      if (records.some((r) => !ownNode(r.target) && (r.type !== 'characterData' || r.oldValue !== r.target.data) && !(r.type === 'attributes' && r.attributeName?.startsWith('data-glass')))) soon();
    });
    const rootEl = glassRoot();
    if (rootEl) mo.observe(rootEl, { subtree: true, childList: true, attributes: true, characterData: true, characterDataOldValue: true });
    window.addEventListener('resize', soon, { passive: true });
    document.addEventListener('transitionrun', onTransition, true);
    document.addEventListener('animationstart', onAnim, true);
    document.fonts?.ready?.then(soon);
    return () => {
      cancelAnimationFrame(raf);
      mo.disconnect();
      window.removeEventListener('resize', soon);
      document.removeEventListener('transitionrun', onTransition, true);
      document.removeEventListener('animationstart', onAnim, true);
    };
  }, [mode, duplicate]);

  // The config is checked once per new object (a warning per bad key, once).
  const checked = useMemo(() => (config ? checkGlassConfig(config) : null), [config]);
  // 1.5 layout in the provider's config (1.5's <GlassProvider config>): it
  // reaches the 1.5 controls as a preset pack for as long as this provider is mounted
  useEffect(() => {
    const old = legacyPart(config);
    return old ? legacyPresets(old) : undefined;
  }, [config]);
  useConfigVersion(); // re-render when configureGlass changes colorScheme
  const scheme = schemeProp ?? configScheme(checked);
  const systemDark = useSystemDark(scheme === 'auto');
  const resolved = scheme === 'auto' ? (systemDark ? 'dark' : 'light') : scheme;

  // Point the shared page picture at `root` once it (and its fonts) are ready.
  useEffect(() => {
    if (!root) return undefined;
    let gone = false;
    Promise.all([import('./engine/pagePicture.js'), Promise.resolve(ready).catch(() => {}), document.fonts?.ready]).then(([{ setPictureRoot }]) => {
      const el = resolveRoot(root);
      if (!gone && el) setPictureRoot(el);
    });
    return () => {
      gone = true;
    };
  }, [root, ready]);

  return (
    <SchemeContext.Provider value={resolved}>
      <ConfigContext.Provider value={checked}>{children}</ConfigContext.Provider>
    </SchemeContext.Provider>
  );
}

/** Re-renders the caller after any configureGlass / preset change. */
function useConfigVersion() {
  return useSyncExternalStore(subscribeGlassConfig, getGlassConfigVersion, getGlassConfigVersion);
}

/**
 * One control's settings (config.js resolveGlass): `control` is a key of
 * GLASS_SCHEMA.controls or 'glass'; `props` its own props in SwiftUI names
 * (undefined = not given). null = left to Apple's own default.
 */
export function useGlassSettings(control, props) {
  const provider = useContext(ConfigContext);
  const dark = useContext(SchemeContext) === 'dark';
  useConfigVersion();
  return resolveGlass(control, props, { provider, dark });
}

/** 'light' | 'dark' — the scheme the nearest GlassProvider resolved. */
export function useGlassScheme() {
  return useContext(SchemeContext);
}

/** True in the dark scheme (what the controls branch their numbers on). */
export function useGlassDark() {
  return useContext(SchemeContext) === 'dark';
}
