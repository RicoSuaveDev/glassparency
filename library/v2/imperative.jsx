/**
 * =============================================================================
 * v2/imperative.jsx — createMenu, createPopover, createSheet, createAlert,
 * createSelect, createConfirmationDialog: the SwiftUI-shaped overlays
 * (Present.jsx) for plain JavaScript, under 1.5's names and call shapes
 * =============================================================================
 * Each returns { open(), close(), toggle(), isOpen(), update(options),
 * destroy() } like 1.5. The options are the React component's props, with
 * rows / buttons as plain objects:
 *
 *   createMenu(button, { items: [{ label: 'Edit', action: edit },
 *     'separator', { label: 'Delete', role: 'destructive', action: del }] })
 *   createSelect(button, { options: [{ value, label }], value, onChange })
 *   createPopover(button, { content: element | string })
 *   createSheet({ content: element, presentationDetents: ['medium', 'large'] })
 *   createAlert({ title, message, buttons: [{ label, role, action }] })
 *   createConfirmationDialog(button, { title, message, buttons })
 *
 * 1.5's shapes still work:
 *   createMenu(anchor, menuElement, { onSelect(index, item) })   rows = its
 *     [role=menuitem*] / [role=option] / [data-gp-item] children (text =
 *     label, data-gp-destructive = red); picking one clicks it, so its own
 *     click handlers run. The element itself is hidden while in use.
 *   createSelect(anchor, listElement, { value, onChange(value, index) })
 *   createPopover(anchor, panelElement, opts)   the element is the content
 *   createSheet(sheetElement, { detents: [0.45, 0.92], onClose, onDetentChange })
 *     fractions -> Apple's nearest detents (small / medium / large).
 * An `anchor` button toggles its menu / popover on click (1.5 too).
 *
 * These render with React (createRoot) inside a GlassProvider; the colour
 * scheme comes from the config (colorScheme, default 'auto'). The glass
 * refracts the page picture the page's own GlassProvider root (or
 * startGlass) pointed at.
 * =============================================================================
 */
import { createRoot } from 'react-dom/client';
import { useLayoutEffect, useRef } from 'react';
import { GlassProvider } from './GlassProvider';
import { GlassMenu, GlassPicker, GlassPopover, GlassSheet, GlassAlert, GlassConfirmationDialog } from './Present';

const ITEM_SEL = '[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"], [data-gp-item]';
const isEl = (x) => typeof Element !== 'undefined' && x instanceof Element;

/** Shows a DOM element (1.5 content) inside a React tree, and puts it back after. */
function DomContent({ el }) {
  const box = useRef(null);
  useLayoutEffect(() => {
    const home = el.parentNode;
    const next = el.nextSibling;
    const hidden = el.hidden;
    el.hidden = false;
    box.current.appendChild(el);
    return () => {
      el.hidden = hidden;
      if (home) home.insertBefore(el, next);
      else el.remove();
    };
  }, [el]);
  return <div ref={box} style={{ display: 'contents' }} />;
}
const contentOf = (c) => (isEl(c) ? <DomContent el={c} /> : c);

/** A React root of its own, re-rendered on every state change. */
function mount(render) {
  const host = document.createElement('div');
  host.setAttribute('data-gp-imperative', '');
  document.body.appendChild(host);
  const root = createRoot(host);
  const state = { open: false, opts: {} };
  const paint = () =>
    root.render(<GlassProvider>{render(state, (v) => { state.open = v; paint(); })}</GlassProvider>);
  paint();
  return {
    open() { state.open = true; paint(); },
    close() { state.open = false; paint(); },
    toggle() { state.open = !state.open; paint(); },
    isOpen: () => state.open,
    update(o) { state.opts = { ...state.opts, ...o }; paint(); },
    destroy() { root.unmount(); host.remove(); },
    _state: state,
  };
}

/** Rows from a 1.5 menu element: its items, each clicking itself when picked. */
function rowsFromElement(menu, onSelect) {
  return [...menu.querySelectorAll(ITEM_SEL)].map((item, i) => ({
    label: (item.getAttribute('aria-label') || item.textContent || '').trim(),
    destructive: item.hasAttribute('data-gp-destructive'),
    onSelect: () => {
      onSelect?.(i, item);
      item.click();
    },
  }));
}
/** Hides a 1.5 element for as long as a create* uses it (restored on destroy). */
function hideWhileUsed(el, api) {
  const was = el.style.display;
  el.style.display = 'none';
  const destroy = api.destroy;
  api.destroy = () => {
    destroy();
    el.style.display = was;
  };
  return api;
}
/** The options of a create* call: (anchor, options) or 1.5's (anchor, element, options). */
const optsOf = (second, third) => (isEl(second) ? { ...third, element: second } : { ...second });
/** A row from a plain object: action / onSelect, role. */
const rowOf = (r) => (r === 'separator' || r?.separator ? 'separator' : { ...r, destructive: r.destructive || r.role === 'destructive', onSelect: r.action ?? r.onSelect });

/** createMenu(anchor, options) / 1.5: createMenu(anchor, menuElement, opts). */
export function createMenu(anchor, second, third) {
  const o = optsOf(second, third);
  const api = mount((s, setOpen) => {
    const opts = { ...o, ...s.opts };
    const items = opts.element ? rowsFromElement(opts.element, opts.onSelect) : (opts.items || []).map(rowOf);
    return (
      <GlassMenu
        {...opts}
        anchor={anchor}
        items={items}
        onSelect={opts.element ? undefined : opts.onSelect}
        isPresented={s.open}
        onPresentedChange={(v) => { setOpen(v); opts.onOpenChange?.(v); }}
      />
    );
  });
  return o.element ? hideWhileUsed(o.element, api) : api;
}

/** createSelect(anchor, { options, value, onChange }) / 1.5: (anchor, listElement, opts). */
export function createSelect(anchor, second, third) {
  const o = optsOf(second, third);
  const fromList = (list) =>
    [...list.querySelectorAll(ITEM_SEL)].map((item) => ({ value: item.getAttribute('data-value') ?? item.getAttribute('value') ?? item.textContent.trim(), label: item.textContent.trim() }));
  const api = mount((s, setOpen) => {
    const opts = { ...o, ...s.opts };
    const options = opts.element ? fromList(opts.element) : opts.options || [];
    return (
      <GlassPicker
        anchor={anchor}
        options={options}
        selection={s.value ?? opts.value}
        onSelectionChange={(v) => {
          s.value = v;
          opts.onChange?.(v, options.findIndex((x) => x.value === v));
        }}
        width={opts.width}
        tune={opts.tune}
        isPresented={s.open}
        onPresentedChange={(v) => { setOpen(v); opts.onOpenChange?.(v); }}
      />
    );
  });
  return o.element ? hideWhileUsed(o.element, api) : api;
}

/** createPopover(anchor, { content }) / 1.5: createPopover(anchor, panelElement, opts). */
export function createPopover(anchor, second, third) {
  const o = optsOf(second, third);
  return mount((s, setOpen) => {
    const opts = { ...o, ...s.opts };
    return (
      <GlassPopover
        {...opts}
        anchor={anchor}
        content={contentOf(opts.element ?? opts.content)}
        isPresented={s.open}
        onPresentedChange={(v) => { setOpen(v); opts.onOpenChange?.(v); }}
      />
    );
  });
}

/** createSheet({ content, presentationDetents }) / 1.5: createSheet(sheetElement, { detents, onClose }). */
export function createSheet(first, second) {
  const o = isEl(first) ? { ...second, element: first } : { ...first };
  return mount((s, setOpen) => {
    const opts = { ...o, ...s.opts };
    return (
      <GlassSheet
        presentationDetents={opts.presentationDetents}
        detents={opts.detents}
        detent={opts.detent}
        onDetentChange={(name, i) => opts.onDetentChange?.(i, name)}
        tune={opts.tune}
        isPresented={s.open}
        onPresentedChange={setOpen}
        onDismiss={opts.onClose ?? opts.onDismiss}
      >
        {contentOf(opts.element ?? opts.content)}
      </GlassSheet>
    );
  });
}

/** createAlert({ title, message, buttons: [{ label, role, action }] }). */
export function createAlert(o = {}) {
  return mount((s, setOpen) => {
    const opts = { ...o, ...s.opts };
    return (
      <GlassAlert
        title={opts.title}
        message={opts.message}
        actions={(opts.buttons || opts.actions || []).map((b) => ({ ...b, run: b.action ?? b.onPress }))}
        tune={opts.tune}
        isPresented={s.open}
        onPresentedChange={setOpen}
        onDismiss={opts.onDismiss}
      />
    );
  });
}

/** createConfirmationDialog(anchor, { title, message, buttons }). */
export function createConfirmationDialog(anchor, o = {}) {
  return mount((s, setOpen) => {
    const opts = { ...o, ...s.opts };
    return (
      <GlassConfirmationDialog
        anchor={anchor}
        title={opts.title}
        message={opts.message}
        actions={(opts.buttons || opts.actions || []).map((b) => ({ ...b, run: b.action ?? b.onPress }))}
        tune={opts.tune}
        isPresented={s.open}
        onPresentedChange={setOpen}
        onDismiss={opts.onDismiss}
      />
    );
  });
}
