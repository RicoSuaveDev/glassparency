/**
 * =============================================================================
 * v2/Menu.jsx — GlassMenu + GlassPopover (Glassparency 2.0): Apple's iOS 27
 * pull-down / context menu panels and popover
 * =============================================================================
 * Ported from the private lab (reference/web/parity.jsx MenuPanel,
 * MenuContextPanel, PopoverPanel) with their measured numbers.
 *
 * GlassMenu (captures/lab/apple/menu*-finegrid-*.png): a glass panel of rows,
 *   17 pt text, rows ~42 pt apart, 1 pt separators between groups. When any
 *   row has a checkmark, a leading column holds it (check ink centre 28.18 pt
 *   in, icons 55.73, text 79.83 with an icon / 43.83 without — the pull-down
 *   still); else icons sit 40.67 in and text 63.67 (the context still).
 *   A trailing chevron (submenu) 31 pt from the right (ink centre). Destructive rows red.
 *   variant 'menu' (default: the frosted pull-down glass) | 'context' (the
 *   clearer long-press glass) | 'picker' (a .menu Picker's options: its
 *   glass and check / text columns). The page dim, the lifted preview and where the
 *   panel opens are the caller's (Apple's numbers in the lab's menu2 screen).
 *
 *   items: an array of rows and 'separator' (or { separator: true, y }).
 *   A row: { label, icon?: { src, w, h }, checked?, submenu?, destructive?,
 *   onSelect?, y? (centre, pt from the panel's top — default laid out) }.
 *   Props: items, width (251.33), height (default: fits the rows), onSelect
 *   (item, index), tune ({ lens, rowDy, textDx, red, sep, radius }).
 *
 * GlassPopover (captures/lab/apple/popover*-finegrid-*.png): a glass panel
 *   (default 240.67 x 98.33, radius 34) with a curved tail that is part of the
 *   glass. Props: width, height, tail (POPOVER_TAIL overrides, or false),
 *   tune ({ lens, radius }), children (its content, laid out by the caller).
 * =============================================================================
 */
import { forwardRef, Fragment, useRef } from 'react';
import { useGlassDark } from './GlassProvider';
import { useGlassHost, mergeLens } from './useGlassHost';
import { useGlassText } from './useGlassText';
import { GlassIcon } from './Toolbar';
import { menuPanelLens, contextMenuLens, pickerPanelLens, popoverLens, POPOVER_TAIL } from './materials';
import { savedLens } from './saved'; // the user's tuner defaults (Save as defaults)

const SYS = '-apple-system, "SF Pro Text", system-ui, sans-serif';

// Row layouts, pt from the panel's left (measured, see the header)
const WITH_CHECKS = { check: 28.18, icon: 55.73, textIcon: 79.83, textPlain: 43.83 };
const NO_CHECKS = { check: 28.18, icon: 40.67, textIcon: 63.67, textPlain: 24 };
// The picker's menu (captures/lab/apple/picker-open*): check ink centre
// 28.83 pt in, text 44.33, cap centres 0.5 lower (autotuned on its crop).
// (the panel sits 1 pt left of the menu's: 74.67; first row 31 pt down)
const PICKER = { check: 98.33 + 10.33 / 2 - 74.67, icon: 55.73, textIcon: 79.83, textPlain: 119 - 74.67, rowDy: 0.5, first: 31 };
// Vertical rhythm (pt): first row centre, row pitch, separator below a row,
// next row below a separator; the panel ends this far below the last row.
const FIRST = 31.5;
const PITCH = 42;
const SEP_BELOW = 30.67;
const ROW_BELOW_SEP = 32;
const END_BELOW = 31.17;

// Inline checkmark / chevron (SF Symbols checkmark 10.33 x 12, chevron.right 6 x 11)
function Check({ cx, cy, color }) {
  return (
    <svg aria-hidden="true" width="10.33" height="12" viewBox="0 0 10.33 12" style={{ position: 'absolute', left: cx - 5.17, top: cy - 6, pointerEvents: 'none', color }}>
      <path d="M1 6.6 L4 10.6 L9.3 1.4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function Chevron({ cx, cy, color }) {
  return (
    <svg aria-hidden="true" width="6" height="11" viewBox="0 0 6 11" style={{ position: 'absolute', left: cx - 3, top: cy - 5.5, pointerEvents: 'none', color }}>
      <path d="M1 1 L5 5.5 L1 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Rows and separators with their y (explicit, else laid out). */
function layout(items, first = FIRST) {
  const out = [];
  let y = first;
  let prev = null; // 'row' | 'sep'
  for (const it of items) {
    const sep = it === 'separator' || it?.separator;
    if (sep) {
      const sy = it?.y ?? (prev === 'row' ? y - PITCH + SEP_BELOW : y);
      out.push({ sep: true, y: sy });
      y = sy + ROW_BELOW_SEP;
      prev = 'sep';
    } else {
      const ry = it.y ?? y;
      out.push({ ...it, y: ry });
      y = ry + PITCH;
      prev = 'row';
    }
  }
  return out;
}

/**
 * The panel's content, clipped to the panel. While the panel grows out of its
 * button (Present.jsx, Grow) the content stays where it will be when open
 * (--gp-cx / --gp-cy undo the panel's offset) and fades in near the end
 * (--gp-content). At rest all three are unset: the content is exactly as it
 * was without this wrapper.
 */
export function GrowContent({ width, height, children }) {
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', borderRadius: 'inherit' }}>
      <div style={{ position: 'absolute', left: 'var(--gp-cx, 0px)', top: 'var(--gp-cy, 0px)', width, height, opacity: 'var(--gp-content, 1)', filter: 'blur(var(--gp-blur, 0px))' }}>
        {children}
      </div>
    </div>
  );
}

export const GlassMenuPanel = forwardRef(function GlassMenuPanel(
  { items = [], variant = 'menu', width = 251.33, height, onSelect, checkIcon, chevronIcon, tune = {}, style, ...rest },
  ref
) {
  const dark = useGlassDark();
  const host = useRef(null);
  const base = variant === 'context' ? savedLens('menu', 'context', dark, contextMenuLens(dark)) : variant === 'picker' ? savedLens('picker', 'panel', dark, pickerPanelLens(dark)) : savedLens('menu', 'panel', dark, menuPanelLens(dark));
  const panelLens = mergeLens(base, tune.lens);
  useGlassHost(host, panelLens, [dark, variant]);
  // 1.5.3's textColor "auto" (useGlassText.js): rows light or dark by what is
  // behind the panel, its frost mixed in (Apple's dark- / light-theme ink)
  useGlassText(host, { light: '#fff', dark: '#000', tint: panelLens.tintColor ?? (dark ? '#000' : '#fff'), tintOpacity: panelLens.tint ?? 0 }, [dark, variant]);
  const ink = `var(--glass-text, ${dark ? '#fff' : '#000'})`;
  const red = tune.red ?? (dark ? 'rgb(255,105,110)' : 'rgb(236,50,57)');
  const sepFill = tune.sep ?? (dark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.07)');
  const rows = layout(items, variant === 'picker' ? PICKER.first : FIRST);
  const L = variant === 'picker' ? PICKER : rows.some((r) => r.checked !== undefined && !r.sep) ? WITH_CHECKS : NO_CHECKS;
  const last = rows.filter((r) => !r.sep).pop();
  const h = height ?? (last ? last.y + END_BELOW : 0);
  const dy = tune.rowDy ?? L.rowDy ?? 0;
  const setRefs = (el) => {
    host.current = el;
    if (typeof ref === 'function') ref(el);
    else if (ref) ref.current = el;
  };
  return (
    <div data-glass-control="" {...rest} ref={setRefs} role="menu" data-glass-host="" style={{ position: 'relative', width, height: h, borderRadius: tune.radius ?? 34, ...style }}>
      <GrowContent width={width} height={h}>
      {rows.filter((r) => r.sep).map((r) => (
        <span key={`s${r.y}`} style={{ position: 'absolute', left: 24.73, top: r.y, width: width - 49.53, height: 1, background: sepFill }} />
      ))}
      {rows.map((r, i) => {
        if (r.sep) return null;
        const c = r.destructive ? red : ink;
        const x = (r.icon ? L.textIcon : L.textPlain) + (tune.textDx ?? 0);
        return (
          <Fragment key={`${r.label}${i}`}>
            {r.icon && <GlassIcon {...r.icon} cx={L.icon} cy={r.y} color={c} />}
            {r.checked &&
              (checkIcon ? <GlassIcon {...checkIcon} cx={L.check} cy={r.y} color={c} /> : <Check cx={L.check} cy={r.y} color={c} />)}
            {r.submenu &&
              (chevronIcon ? <GlassIcon {...chevronIcon} cx={width - 31} cy={r.y} color={c} /> : <Chevron cx={width - 31} cy={r.y} color={c} />)}
            <span style={{ position: 'absolute', left: x, top: r.y + dy, transform: 'translateY(-50%)', color: c, font: `400 17px/1 ${SYS}`, whiteSpace: 'nowrap', pointerEvents: 'none' }}>
              {r.label}
            </span>
            {/* the row's hit area (transparent) */}
            <div
              role="menuitem"
              onClick={(e) => {
                r.onSelect?.(e);
                onSelect?.(r, i, e);
              }}
              style={{ position: 'absolute', left: 0, right: 0, top: r.y - PITCH / 2, height: PITCH, cursor: 'default' }}
            />
          </Fragment>
        );
      })}
      </GrowContent>
    </div>
  );
});

export const GlassPopoverPanel = forwardRef(function GlassPopoverPanel(
  { width = 240.67, height = 98.33, tail, tune = {}, style, children, ...rest },
  ref
) {
  const dark = useGlassDark();
  const host = useRef(null);
  const t = tail === false ? undefined : { ...POPOVER_TAIL, ...tail };
  useGlassHost(host, { ...mergeLens(savedLens('popover', 'panel', dark, popoverLens(dark)), tune.lens), tail: t }, [dark, JSON.stringify(t)]);
  const setRefs = (el) => {
    host.current = el;
    if (typeof ref === 'function') ref(el);
    else if (ref) ref.current = el;
  };
  return (
    <div {...rest} ref={setRefs} data-glass-host="" style={{ position: 'relative', width, height, borderRadius: tune.radius ?? 34, ...style }}>
      {children}
    </div>
  );
});
