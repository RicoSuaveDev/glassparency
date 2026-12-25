/**
 * =============================================================================
 * src/docs/controls20.jsx — The Playground pages: Glassparency 2.0's controls
 * =============================================================================
 * One entry per 2.0 control (Apple iOS 27 Liquid Glass, measured against
 * SwiftUI), read by pages.js. An entry: id, title, section, blurb, knobs (the
 * props panel: range / color / bool / select / text), Demo({ v }) (the live
 * control) and code.react(v) (the snippet, rewritten on every knob change).
 * groups: [] — 2.0's controls take props, not 1.5's config groups.
 * Props that would hand a call to 1.5.3's control (compat: groups, glassProps,
 * className on menus / popovers, placement, align…) are never passed here.
 * =============================================================================
 */
import { useLayoutEffect, useRef, useState } from 'react';
import {
  GlassAlert,
  GlassButton,
  GlassCalendar,
  GlassCard,
  GlassConfirmationDialog,
  GlassContextMenu,
  GlassDateCompact,
  GlassEffect,
  GlassGauge,
  GlassMenu,
  GlassMorph,
  GlassPageControl,
  GlassPicker,
  GlassPopover,
  GlassProgressBar,
  GlassSearchField,
  GlassSegmented,
  GlassSlider,
  GlassSpinner,
  GlassStepper,
  GlassSwitch,
  GlassTabBar,
  GlassText,
  GlassTextField,
  GlassWheelPicker,
} from 'glassparency';
import { iconUrl } from '../lab/icons';
import { js, jsx } from './codegen';

/**
 * Shows a fixed-size control (Apple's 362 px tab bar) shrunk to fit a column
 * narrower than it, e.g. a phone's: a CSS scale, which the glass and the
 * bar's drag both allow for. At full width nothing is scaled.
 */
function FitWidth({ width, height, children }) {
  const box = useRef(null);
  const [k, setK] = useState(1);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const fit = () => setK(Math.min(1, el.clientWidth / width) || 1);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [width]);
  return (
    <div ref={box} style={{ width: '100%', maxWidth: width, height: height * k, margin: '0 auto' }}>
      <div style={{ width, transform: k < 1 ? `scale(${k})` : undefined, transformOrigin: '0 0' }}>{children}</div>
    </div>
  );
}

// --- Code helpers -----------------------------------------------------------------------
/** A handler placeholder in generated code. */
const code = (c) => ({ $code: c });
/** A complete React example: imports, an Example component, hooks and the JSX. */
function reactExample({ names, hooks = [], body, extraImports = [] }) {
  const lines = [];
  if (hooks.length) lines.push("import { useState } from 'react';");
  lines.push(`import { ${names.join(', ')} } from 'glassparency';`, ...extraImports, '', 'export function Example() {');
  for (const h of hooks) lines.push(`  ${h}`);
  if (hooks.length) lines.push('');
  const b = body.split('\n');
  if (b.length === 1) lines.push(`  return ${b[0]};`);
  else lines.push('  return (', ...b.map((l) => `    ${l}`), '  );');
  lines.push('}');
  return lines.join('\n');
}
/** Only the props that differ from their default (so snippets stay short). */
const only = (o) => Object.fromEntries(Object.entries(o).filter(([, x]) => x !== undefined && x !== null && x !== ''));

// --- Shared knobs -----------------------------------------------------------------------
const TINT_OPTIONS = { '': 'Default', blue: 'Blue', green: 'Green', orange: 'Orange', pink: 'Pink', purple: 'Purple', red: 'Red' };
const tintKnob = (value = '') => ({ key: 'tint', type: 'select', label: 'Tint', options: TINT_OPTIONS, value });
const DISABLED = { key: 'disabled', type: 'bool', label: 'Disabled', value: false };
const SIZE = { key: 'controlSize', type: 'select', label: 'Control size', options: { mini: 'Mini', small: 'Small', regular: 'Regular', large: 'Large', extraLarge: 'Extra large' }, value: 'regular' };
const VARIANT = { key: 'variant', type: 'select', label: 'Variant', options: { regular: 'Regular', clear: 'Clear' }, value: 'regular' };
const t = (v) => v.tint || undefined;

const TABS = [
  { label: 'Home', icon: iconUrl('home'), w: 24, h: 24 },
  { label: 'Library', icon: iconUrl('library'), w: 24, h: 24 },
  { label: 'Radio', icon: iconUrl('radio'), w: 24, h: 24 },
  { label: 'Search', icon: iconUrl('search'), w: 24, h: 24 },
];
const SEGMENTS = ['Day', 'Week', 'Month', 'Year', 'All'];
const MENU_ITEMS = [{ label: 'New note' }, { label: 'Share…' }, { label: 'Duplicate' }, 'separator', { label: 'Delete', role: 'destructive' }];
const SORTS = [
  { value: 'date', label: 'Date' },
  { value: 'name', label: 'Name' },
  { value: 'size', label: 'Size' },
];

export const SECTIONS_20 = ['Glass', 'Controls', 'Progress & pickers', 'Overlays', 'Motion'];

export const CONTROLS_20 = [
  // ---- Glass ------------------------------------------------------------------------------
  {
    id: 'glass',
    title: 'Glass effect',
    section: 'Glass',
    blurb: 'SwiftUI’s .glassEffect(_:in:) on any element: Apple’s regular or clear material, a tint, and a capsule, circle or rounded-rectangle shape.',
    groups: [],
    knobs: [VARIANT, { key: 'tint', type: 'color', label: 'Tint', value: '' }, { key: 'shape', type: 'select', label: 'Shape', options: { capsule: 'Capsule', circle: 'Circle', rect: 'Rounded rect' }, value: 'capsule' }, { key: 'cornerRadius', type: 'range', label: 'Corner radius (rect)', min: 0, max: 60, step: 1, value: 24 }],
    Demo({ v }) {
      const circle = v.shape === 'circle';
      return <GlassEffect variant={v.variant} tint={v.tint || undefined} shape={v.shape} cornerRadius={v.cornerRadius} width={circle ? 140 : 240} height={circle ? 140 : 96} />;
    },
    code: {
      react: (v) =>
        reactExample({
          names: ['GlassEffect'],
          body: jsx('GlassEffect', only({ variant: v.variant !== 'regular' ? v.variant : undefined, tint: v.tint || undefined, shape: v.shape !== 'capsule' ? v.shape : undefined, cornerRadius: v.shape === 'rect' ? v.cornerRadius : undefined, width: 240, height: 96 })),
        }),
    },
  },
  {
    id: 'card',
    title: 'Card',
    section: 'Glass',
    blurb: 'A glass card for your own content. Any HTML inside; your CSS styles it.',
    groups: [],
    knobs: [{ key: 'title', type: 'text', label: 'Title', value: 'Morning run' }, { key: 'text', type: 'text', label: 'Text', value: '5.2 km · 28 min · 412 kcal' }],
    Demo({ v }) {
      return (
        <GlassCard style={{ width: 260, padding: '18px 20px', display: 'grid', gap: 4 }}>
          <strong style={{ fontSize: 17 }}>{v.title}</strong>
          <span style={{ opacity: 0.7, fontSize: 14 }}>{v.text}</span>
        </GlassCard>
      );
    },
    code: {
      react: (v) => reactExample({ names: ['GlassCard'], body: `<GlassCard style={{ width: 260, padding: '18px 20px' }}>\n  <strong>${v.title}</strong>\n  <span>${v.text}</span>\n</GlassCard>` }),
    },
  },
  {
    id: 'text',
    title: 'Glass text',
    section: 'Glass',
    blurb: 'Text made of glass: the letters bend the page behind them. The DOM text stays selectable and readable by screen readers. Big, bold type works best.',
    groups: [],
    knobs: [{ key: 'text', type: 'text', label: 'Text', value: 'Glass' }, VARIANT, { key: 'size', type: 'range', label: 'Font size', min: 60, max: 160, step: 2, value: 120 }],
    Demo({ v }) {
      return (
        <GlassText as="div" variant={v.variant} style={{ fontSize: v.size, fontWeight: 900, lineHeight: 1, letterSpacing: '-0.02em' }}>
          {v.text || 'Glass'}
        </GlassText>
      );
    },
    code: {
      react: (v) => reactExample({ names: ['GlassText'], body: `<GlassText as="h1"${v.variant !== 'regular' ? ` variant="${v.variant}"` : ''} style={{ fontSize: ${v.size}, fontWeight: 900 }}>\n  ${v.text || 'Glass'}\n</GlassText>` }),
    },
  },

  // ---- Controls -----------------------------------------------------------------------------
  {
    id: 'button',
    title: 'Button',
    section: 'Controls',
    blurb: 'Apple’s .glass and .glassProminent buttons, in the five control sizes: regular, prominent, and their icon-only (circle) versions.',
    groups: [],
    knobs: [{ key: 'label', type: 'text', label: 'Label', value: 'Continue' }, SIZE, tintKnob(), DISABLED],
    Demo({ v }) {
      const [n, setN] = useState(0);
      const tap = () => setN((x) => x + 1);
      const common = { controlSize: v.controlSize, tint: t(v), disabled: v.disabled, action: tap };
      const icon = { src: iconUrl('heart'), w: 22, h: 22 };
      // (the home tile shows the pair: set 'pair', Overview.jsx)
      const all = v.set !== 'pair';
      return (
        <div className="docDemoCol">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center', justifyContent: 'center' }}>
            <GlassButton {...common} buttonStyle="glass" label={v.label} />
            <GlassButton {...common} buttonStyle="glassProminent" label={v.label} />
            {all && <GlassButton {...common} buttonStyle="glass" icon={icon} aria-label="Like" />}
            {all && <GlassButton {...common} buttonStyle="glassProminent" icon={icon} aria-label="Like" />}
          </div>
          <span className="docNote">tapped {n}×</span>
        </div>
      );
    },
    code: {
      react: (v) => {
        const common = only({ controlSize: v.controlSize !== 'regular' ? v.controlSize : undefined, tint: t(v), disabled: v.disabled || undefined });
        const one = (extra) => jsx('GlassButton', { ...extra, ...common });
        return reactExample({
          names: ['GlassButton'],
          body: [
            '<>',
            `  ${one({ buttonStyle: 'glass', label: v.label, action: code('save') })}`,
            `  ${one({ buttonStyle: 'glassProminent', label: v.label, action: code('save') })}`,
            `  ${one({ buttonStyle: 'glass', icon: code("{ src: '/icons/heart.svg', w: 22, h: 22 }"), 'aria-label': 'Like', action: code('like') })}`,
            `  ${one({ buttonStyle: 'glassProminent', icon: code("{ src: '/icons/heart.svg', w: 22, h: 22 }"), 'aria-label': 'Like', action: code('like') })}`,
            '</>',
          ].join('\n'),
        });
      },
    },
  },
  {
    id: 'switch',
    title: 'Switch',
    section: 'Controls',
    blurb: 'Apple’s Toggle: the knob turns into clear glass while you press or drag it.',
    groups: [],
    knobs: [{ key: 'checked', type: 'bool', label: 'On', value: true }, tintKnob(), DISABLED],
    remount: (v) => String(v.checked),
    Demo({ v }) {
      const [on, setOn] = useState(v.checked);
      return (
        <div className="docDemoCol">
          <GlassSwitch checked={on} onChange={setOn} tint={t(v)} disabled={v.disabled} aria-label="Wi-Fi" />
          <span className="docNote">{on ? 'On' : 'Off'}</span>
        </div>
      );
    },
    code: {
      react: (v) => reactExample({ names: ['GlassSwitch'], hooks: [`const [on, setOn] = useState(${js(v.checked)});`], body: jsx('GlassSwitch', only({ checked: code('on'), onChange: code('setOn'), tint: t(v), disabled: v.disabled || undefined, 'aria-label': 'Wi-Fi' })) }),
    },
  },
  {
    id: 'slider',
    title: 'Slider',
    section: 'Controls',
    blurb: 'Drag the knob or tap the track. The knob turns to glass while held; the fill shows through it. Values run 0–1 by default, like SwiftUI.',
    groups: [],
    knobs: [{ key: 'value', type: 'range', label: 'Value', min: 0, max: 1, step: 0.01, value: 0.4 }, tintKnob(), DISABLED],
    remount: (v) => String(v.value),
    Demo({ v }) {
      const [x, setX] = useState(v.value);
      return (
        <div className="docDemoCol">
          <GlassSlider value={x} onChange={setX} tint={t(v)} disabled={v.disabled} width={280} aria-label="Volume" />
          <span className="docNote">{x.toFixed(2)}</span>
        </div>
      );
    },
    code: {
      react: (v) => reactExample({ names: ['GlassSlider'], hooks: [`const [volume, setVolume] = useState(${v.value});`], body: jsx('GlassSlider', only({ value: code('volume'), onChange: code('setVolume'), tint: t(v), disabled: v.disabled || undefined, 'aria-label': 'Volume' })) }),
    },
  },
  {
    id: 'stepper',
    title: 'Stepper',
    section: 'Controls',
    blurb: 'Apple’s Stepper: minus and plus in one piece of glass.',
    groups: [],
    knobs: [{ key: 'min', type: 'range', label: 'Min', min: 0, max: 10, step: 1, value: 0 }, { key: 'max', type: 'range', label: 'Max', min: 1, max: 50, step: 1, value: 10 }, { key: 'step', type: 'range', label: 'Step', min: 1, max: 5, step: 1, value: 1 }, { key: 'wrap', type: 'bool', label: 'Wrap around', value: false }, DISABLED],
    Demo({ v }) {
      const [n, setN] = useState(3);
      return (
        <div className="docDemoCol">
          <GlassStepper value={n} onChange={setN} min={v.min} max={v.max} step={v.step} wrap={v.wrap} disabled={v.disabled} aria-label="Quantity" />
          <span className="docNote">Quantity: {n}</span>
        </div>
      );
    },
    code: {
      react: (v) => reactExample({ names: ['GlassStepper'], hooks: ['const [quantity, setQuantity] = useState(3);'], body: jsx('GlassStepper', only({ value: code('quantity'), onChange: code('setQuantity'), min: v.min, max: v.max, step: v.step !== 1 ? v.step : undefined, wrap: v.wrap || undefined, disabled: v.disabled || undefined })) }),
    },
  },
  {
    id: 'segmented',
    title: 'Segmented control',
    section: 'Controls',
    dim: 0.28, // (the stage's photo darkened a little: the white lens and labels read better)
    blurb: 'Apple’s segmented Picker: a glass lens slides between the options.',
    groups: [],
    knobs: [{ key: 'count', type: 'range', label: 'Segments', min: 2, max: 5, step: 1, value: 3 }, DISABLED],
    remount: (v) => String(v.count),
    Demo({ v }) {
      const [i, setI] = useState(0);
      return (
        <div className="docDemoCol">
          <GlassSegmented items={SEGMENTS.slice(0, v.count)} value={Math.min(i, v.count - 1)} onChange={setI} disabled={v.disabled} />
          <span className="docNote">{SEGMENTS[Math.min(i, v.count - 1)]}</span>
        </div>
      );
    },
    code: {
      react: (v) => reactExample({ names: ['GlassSegmented'], hooks: ['const [range, setRange] = useState(0);'], body: jsx('GlassSegmented', only({ items: SEGMENTS.slice(0, v.count), value: code('range'), onChange: code('setRange'), disabled: v.disabled || undefined })) }),
    },
  },
  {
    id: 'text-field',
    title: 'Text field',
    section: 'Controls',
    blurb: 'A glass text field, or the rounded-border style.',
    groups: [],
    knobs: [{ key: 'textFieldStyle', type: 'select', label: 'Style', options: { automatic: 'Glass (automatic)', roundedBorder: 'Rounded border' }, value: 'automatic' }, { key: 'placeholder', type: 'text', label: 'Placeholder', value: 'Name' }],
    Demo({ v }) {
      const [text, setText] = useState('');
      return <GlassTextField textFieldStyle={v.textFieldStyle} placeholder={v.placeholder} value={text} onChange={setText} width={300} />;
    },
    code: {
      react: (v) => reactExample({ names: ['GlassTextField'], hooks: ["const [name, setName] = useState('');"], body: jsx('GlassTextField', only({ textFieldStyle: v.textFieldStyle !== 'automatic' ? v.textFieldStyle : undefined, placeholder: v.placeholder, value: code('name'), onChange: code('setName') })) }),
    },
  },
  {
    id: 'search-field',
    title: 'Search field',
    section: 'Controls',
    blurb: 'Apple’s .searchable field: a glass capsule with the magnifier.',
    groups: [],
    knobs: [{ key: 'placeholder', type: 'text', label: 'Placeholder', value: 'Search' }],
    Demo({ v }) {
      const [q, setQ] = useState('');
      return <GlassSearchField placeholder={v.placeholder} value={q} onChange={setQ} width={320} />;
    },
    code: {
      react: (v) => reactExample({ names: ['GlassSearchField'], hooks: ["const [query, setQuery] = useState('');"], body: jsx('GlassSearchField', only({ placeholder: v.placeholder, value: code('query'), onChange: code('setQuery') })) }),
    },
  },
  {
    id: 'tab-bar',
    title: 'Tab bar',
    section: 'Controls',
    blurb: 'Apple’s floating tab bar: press or drag the selection and it lifts into a clear lens that follows your finger.',
    groups: [],
    knobs: [tintKnob(), { key: 'badge', type: 'bool', label: 'Badge on Library', value: true }],
    Demo({ v }) {
      const [tab, setTab] = useState(0);
      const tabs = TABS.map((x, i) => (i === 1 && v.badge ? { ...x, badge: 3 } : x));
      // (the bar places itself like Apple's screen — absolute, 20 px from the left, 21 from the
      // bottom: in normal flow instead, so the stage centres it)
      return (
        <FitWidth width={362} height={63}>
          <GlassTabBar tabs={tabs} value={tab} onChange={setTab} tint={t(v)} style={{ position: 'relative', left: 'auto', bottom: 'auto' }} />
        </FitWidth>
      );
    },
    code: {
      react: (v) =>
        reactExample({
          names: ['GlassTabBar'],
          hooks: ['const [tab, setTab] = useState(0);'],
          body: jsx('GlassTabBar', only({ tabs: code(`[\n  { label: 'Home', icon: '/icons/home.svg' },\n  { label: 'Library', icon: '/icons/library.svg'${v.badge ? ', badge: 3' : ''} },\n  { label: 'Radio', icon: '/icons/radio.svg' },\n  { label: 'Search', icon: '/icons/search.svg' },\n]`), value: code('tab'), onChange: code('setTab'), tint: t(v) })),
        }),
    },
  },
  {
    id: 'page-control',
    title: 'Page control',
    section: 'Controls',
    blurb: 'The page dots, in a glass capsule.',
    groups: [],
    knobs: [{ key: 'count', type: 'range', label: 'Pages', min: 2, max: 8, step: 1, value: 5 }],
    remount: (v) => String(v.count),
    Demo({ v }) {
      const [p, setP] = useState(0);
      return <GlassPageControl count={v.count} value={p} onChange={setP} />;
    },
    code: {
      react: (v) => reactExample({ names: ['GlassPageControl'], hooks: ['const [page, setPage] = useState(0);'], body: jsx('GlassPageControl', { count: v.count, value: code('page'), onChange: code('setPage') }) }),
    },
  },

  // ---- Progress & pickers ---------------------------------------------------------------------
  {
    id: 'progress',
    title: 'Progress',
    section: 'Progress & pickers',
    blurb: 'Apple’s ProgressView: a bar, the spinner, and the gauge.',
    groups: [],
    knobs: [{ key: 'kind', type: 'select', label: 'Kind', options: { bar: 'Bar', spinner: 'Spinner', gauge: 'Gauge' }, value: 'bar' }, { key: 'value', type: 'range', label: 'Value', min: 0, max: 1, step: 0.01, value: 0.4 }, tintKnob()],
    Demo({ v }) {
      if (v.kind === 'spinner') return <GlassSpinner />;
      if (v.kind === 'gauge') return <GlassGauge value={v.value} label={`${Math.round(v.value * 100)}`} />;
      return <GlassProgressBar value={v.value} tint={t(v)} width={300} />;
    },
    code: {
      react: (v) =>
        reactExample({
          names: [v.kind === 'spinner' ? 'GlassSpinner' : v.kind === 'gauge' ? 'GlassGauge' : 'GlassProgressBar'],
          body: v.kind === 'spinner' ? '<GlassSpinner />' : v.kind === 'gauge' ? jsx('GlassGauge', { value: v.value, label: String(Math.round(v.value * 100)) }) : jsx('GlassProgressBar', only({ value: v.value, tint: t(v) })),
        }),
    },
  },
  {
    id: 'wheel-picker',
    title: 'Wheel picker',
    section: 'Progress & pickers',
    blurb: 'Apple’s wheel-style date picker: spin the columns.',
    groups: [],
    knobs: [],
    Demo() {
      return <GlassWheelPicker width={360} />;
    },
    code: { react: () => reactExample({ names: ['GlassWheelPicker', 'DATE_WHEEL_COLUMNS'], body: jsx('GlassWheelPicker', { columns: code('DATE_WHEEL_COLUMNS'), onChange: code('(column, index) => {}') }) }) },
  },
  {
    id: 'date-picker',
    title: 'Date picker',
    section: 'Progress & pickers',
    blurb: 'The compact date and time buttons, and the graphical calendar.',
    groups: [],
    knobs: [{ key: 'kind', type: 'select', label: 'Style', options: { compact: 'Compact', calendar: 'Calendar' }, value: 'compact' }],
    Demo({ v }) {
      const [day, setDay] = useState(11);
      return v.kind === 'calendar' ? <GlassCalendar selected={day} today={11} onSelect={setDay} width={360} /> : <GlassDateCompact />;
    },
    code: {
      react: (v) =>
        v.kind === 'calendar'
          ? reactExample({ names: ['GlassCalendar'], hooks: ['const [day, setDay] = useState(11);'], body: jsx('GlassCalendar', { year: 2026, month: 11, selected: code('day'), onSelect: code('setDay') }) })
          : reactExample({ names: ['GlassDateCompact'], body: jsx('GlassDateCompact', { date: 'Dec 11, 2026', time: '9:41 AM', onDate: code('() => {}'), onTime: code('() => {}') }) }),
    },
  },

  // ---- Overlays -------------------------------------------------------------------------------
  {
    id: 'menu',
    title: 'Menu',
    section: 'Overlays',
    blurb: 'SwiftUI’s Menu: the button grows into the menu as one piece of glass, and shrinks back into it.',
    groups: [],
    knobs: [{ key: 'label', type: 'text', label: 'Button', value: 'Options' }],
    Demo({ v }) {
      const [picked, setPicked] = useState(null);
      return (
        <div className="docDemoCol">
          <GlassMenu label={v.label} items={MENU_ITEMS} onSelect={(row) => setPicked(row.label)} />
          <span className="docNote">{picked ? `Picked: ${picked}` : 'Nothing picked yet'}</span>
        </div>
      );
    },
    code: {
      react: (v) =>
        reactExample({
          names: ['GlassMenu'],
          body: jsx('GlassMenu', { label: v.label, items: code("[\n  { label: 'New note', onSelect: newNote },\n  { label: 'Share…', onSelect: share },\n  'separator',\n  { label: 'Delete', role: 'destructive', onSelect: remove },\n]") }),
        }),
    },
  },
  {
    id: 'picker',
    title: 'Picker (menu)',
    section: 'Overlays',
    blurb: 'SwiftUI’s Picker in menu style: the current choice on a button, the options in a glass menu.',
    groups: [],
    knobs: [{ key: 'buttonStyle', type: 'select', label: 'Button style', options: { plain: 'Plain', glass: 'Glass' }, value: 'glass' }],
    Demo({ v }) {
      const [sort, setSort] = useState('date');
      return <GlassPicker label="Sort by" options={SORTS} selection={sort} onSelectionChange={setSort} buttonStyle={v.buttonStyle} />;
    },
    code: {
      react: (v) => reactExample({ names: ['GlassPicker'], hooks: ["const [sort, setSort] = useState('date');"], body: jsx('GlassPicker', only({ label: 'Sort by', options: code("[\n  { value: 'date', label: 'Date' },\n  { value: 'name', label: 'Name' },\n  { value: 'size', label: 'Size' },\n]"), selection: code('sort'), onSelectionChange: code('setSort'), buttonStyle: v.buttonStyle !== 'plain' ? v.buttonStyle : undefined })) }),
    },
  },
  {
    id: 'popover',
    title: 'Popover',
    section: 'Overlays',
    blurb: 'SwiftUI’s .popover: a glass panel with a tail, grown out of its button.',
    groups: [],
    knobs: [{ key: 'label', type: 'text', label: 'Button', value: 'Info' }, { key: 'text', type: 'text', label: 'Content', value: 'Glass bends the page behind it, like a real lens.' }],
    Demo({ v }) {
      return (
        <GlassPopover label={v.label}>
          <p style={{ margin: 0, padding: '14px 16px', maxWidth: 220 }}>{v.text}</p>
        </GlassPopover>
      );
    },
    code: { react: (v) => reactExample({ names: ['GlassPopover'], body: `<GlassPopover label=${js(v.label)}>\n  <p>${v.text}</p>\n</GlassPopover>` }) },
  },
  {
    id: 'alert',
    title: 'Alert',
    section: 'Overlays',
    blurb: 'SwiftUI’s .alert: a glass panel over a dimmed page, with its actions.',
    groups: [],
    knobs: [{ key: 'title', type: 'text', label: 'Title', value: 'Delete this note?' }, { key: 'message', type: 'text', label: 'Message', value: 'This can’t be undone.' }],
    Demo({ v }) {
      const [open, setOpen] = useState(false);
      const close = () => setOpen(false);
      return (
        <>
          <GlassButton label="Show alert" action={() => setOpen(true)} />
          <GlassAlert isPresented={open} onDismiss={close} title={v.title} message={v.message} actions={[{ label: 'Cancel', role: 'cancel', action: close }, { label: 'Delete', role: 'destructive', action: close }]} />
        </>
      );
    },
    code: {
      react: (v) =>
        reactExample({
          names: ['GlassAlert', 'GlassButton'],
          hooks: ['const [open, setOpen] = useState(false);'],
          body: `<>\n  <GlassButton label="Show alert" action={() => setOpen(true)} />\n  <GlassAlert\n    isPresented={open}\n    onDismiss={() => setOpen(false)}\n    title=${js(v.title)}\n    message=${js(v.message)}\n    actions={[\n      { label: 'Cancel', role: 'cancel' },\n      { label: 'Delete', role: 'destructive', action: remove },\n    ]}\n  />\n</>`,
        }),
    },
  },
  {
    id: 'confirmation-dialog',
    title: 'Confirmation dialog',
    section: 'Overlays',
    blurb: 'SwiftUI’s .confirmationDialog: the choices grow out of the button that asked.',
    groups: [],
    knobs: [{ key: 'title', type: 'text', label: 'Title', value: 'Leave without saving?' }],
    Demo({ v }) {
      const [open, setOpen] = useState(false);
      const close = () => setOpen(false);
      return (
        <GlassConfirmationDialog isPresented={open} onDismiss={close} title={v.title} actions={[{ label: 'Discard changes', role: 'destructive', action: close }, { label: 'Keep editing', role: 'cancel', action: close }]}>
          <GlassButton label="Close" action={() => setOpen(true)} />
        </GlassConfirmationDialog>
      );
    },
    code: {
      react: (v) =>
        reactExample({
          names: ['GlassButton', 'GlassConfirmationDialog'],
          hooks: ['const [open, setOpen] = useState(false);'],
          body: `<GlassConfirmationDialog\n  isPresented={open}\n  onDismiss={() => setOpen(false)}\n  title=${js(v.title)}\n  actions={[\n    { label: 'Discard changes', role: 'destructive', action: discard },\n    { label: 'Keep editing', role: 'cancel' },\n  ]}\n>\n  <GlassButton label="Close" action={() => setOpen(true)} />\n</GlassConfirmationDialog>`,
        }),
    },
  },
  {
    id: 'context-menu',
    title: 'Context menu',
    section: 'Overlays',
    blurb: 'SwiftUI’s .contextMenu: press and hold (or right-click) the card; it lifts and its menu opens.',
    groups: [],
    knobs: [],
    Demo() {
      const [picked, setPicked] = useState(null);
      return (
        <div className="docDemoCol">
          <GlassContextMenu items={MENU_ITEMS} onSelect={(row) => setPicked(row.label)}>
            <GlassCard style={{ width: 220, padding: '20px', textAlign: 'center' }}>Press and hold me</GlassCard>
          </GlassContextMenu>
          <span className="docNote">{picked ? `Picked: ${picked}` : 'Nothing picked yet'}</span>
        </div>
      );
    },
    code: {
      react: () =>
        reactExample({
          names: ['GlassCard', 'GlassContextMenu'],
          body: `<GlassContextMenu items={[\n  { label: 'Share…', onSelect: share },\n  { label: 'Delete', role: 'destructive', onSelect: remove },\n]}>\n  <GlassCard>Press and hold me</GlassCard>\n</GlassContextMenu>`,
        }),
    },
  },

  // ---- Motion ---------------------------------------------------------------------------------
  {
    id: 'morph',
    title: 'Morph',
    section: 'Motion',
    blurb: 'Apple’s morphing toolbar menu: the button melts into a row of glass actions and back.',
    groups: [],
    knobs: [],
    Demo() {
      const [open, setOpen] = useState(false);
      // (three items at most: Morph.jsx)
      const items = ['pen', 'share', 'heart'].map((name) => ({ icon: { src: iconUrl(name), w: 24, h: 24 } }));
      return <GlassMorph items={items} open={open} onToggle={() => setOpen((o) => !o)} />;
    },
    code: {
      react: () =>
        reactExample({
          names: ['GlassMorph'],
          hooks: ['const [open, setOpen] = useState(false);'],
          body: `<GlassMorph\n  open={open}\n  onToggle={() => setOpen((o) => !o)}\n  items={[\n    { icon: { src: '/icons/pen.svg', w: 24, h: 24 }, onPress: edit },\n    { icon: { src: '/icons/share.svg', w: 24, h: 24 }, onPress: share },\n  ]}\n/>`,
        }),
    },
  },
];
