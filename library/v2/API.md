# Glassparency 2.0 — API

Glassparency 2.0 draws Apple's iOS 27 Liquid Glass in the browser. One WebGL 2
engine draws each glass inside its own element, refracting a shared picture of
the page. The controls are measured copies of their SwiftUI twins. Their look
comes from the glass tuner's saved defaults (`tuner-defaults.json`).

Every name 1.5.3 exported is still exported. Where a 1.5.3 prop means the same
thing on a 2.0 control, 2.0 accepts it. Where it can't, the call is handed to
1.5.3's own control. See [1.5.3 → 2.0](#153--20) at the end.

- [Setup](#setup)
- [Config](#config)
- [Controls](#controls)
- [Menus, popovers, sheets, alerts](#menus-popovers-sheets-alerts)
- [Glass on anything](#glass-on-anything)
- [Custom shapes and GlassText](#custom-shapes-and-glasstext)
- [Plain JavaScript](#plain-javascript)
- [Status, devtools](#status-devtools)
- [1.5.3 → 2.0](#153--20)

---

## Setup

```jsx
import { GlassProvider, GlassButton, GlassSwitch } from 'glassparency';

<GlassProvider root="#app">
  <div id="app">
    <GlassButton>Save</GlassButton>
    <GlassSwitch defaultChecked />
  </div>
</GlassProvider>
```

`<GlassProvider>` props:

| Prop | Meaning |
|---|---|
| `scheme` | `'light'` / `'dark'`. Default: the config's `colorScheme`, else the page's. |
| `config` | A config (see below), layered over the global one. |
| `root` | What the glass refracts: a selector, an element or a ref. Default: the page. |
| `ready` | Called once the first page picture is ready. |
| `look`, `renderIcon`, `injectStyles`, `nonce` | 1.5.3's props, unchanged. |

Hooks: `useGlassScheme()` returns `'light' | 'dark'`, `useGlassDark()` returns a
boolean, and `useGlassSettings(control, props)` returns a control's resolved
settings.

The glass shows only while WebGL 2 runs on a real GPU, Reduce transparency is
off, and `global.enabled` is not false. Otherwise the CSS look shows. After a
lost WebGL context, CSS glass shows until the engine is rebuilt.

## Config

SwiftUI's modifiers, as data. Later layers win:

built-in → `configureGlass` → `addGlassPresets` / `applyGlassLook` →
`<GlassProvider config>` → the control's own props.

```js
configureGlass({
  colorScheme: 'auto',            // .preferredColorScheme: 'auto' | 'light' | 'dark'
  tint: 'blue',                   // app-wide .tint (null = each control's Apple colour)
  controlSize: 'regular',         // mini | small | regular | large | extraLarge
  glass: { variant: 'regular', tint: null, shape: 'capsule', cornerRadius: 16 },
  controls: {
    button: { buttonStyle: 'glass', controlSize: 'regular', tint: null },
    toggle: { tint: 'green' },
    slider: { tint: null },
    tabView: { tint: null },
    progressView: { tint: null },
    textField: { textFieldStyle: 'automatic' },   // automatic | roundedBorder
    sheet: { presentationDetents: ['medium', 'large'] },
  },
});
```

A colour can be a CSS colour, an Apple name (`'blue'`, `'green'`…) or
`{ light, dark }`. Each value is checked against `GLASS_SCHEMA`. A bad value is
skipped with one warning.

The same config can carry 1.5.3's blocks (`defaults`, `groups`, `themes`,
`global`, `looks`). Those configure the 1.5.3 controls and `<Glass group>` /
`useGlass(ref, group)`.

| Function | |
|---|---|
| `configureGlass(config, { replace? })` | Set the global config. |
| `addGlassPresets(config)` | Layer more on top. Returns a function that undoes it. |
| `applyGlassLook(name, { color? })` / `getGlassLook()` | 1.5.3's four looks: `clear`, `frosted`, `tinted`, `smoke` (`GLASS_LOOKS`). |
| `getGlassConfig()`, `checkGlassConfig(config)`, `subscribeGlassConfig(fn)` | Read, validate, watch. |
| `resolveGlass(name, props?, options?)` | See [resolveGlass](#resolveglass). |

## Controls

Every control also takes the HTML attributes of its root element. `tune`
(per-instance lens or metric overrides) and `squish` (our squish and stretch:
`true`, a preset name, `{ squish, squishGrow, squishPull, squishBounce }`, or
`false`) are on most controls.

| Control | Props |
|---|---|
| `GlassButton` | `buttonStyle` `'glass' \| 'glassProminent'` (1.5.3: `prominent`), `controlSize` (1.5.3: `size`), `tint`, `role` `'cancel' \| 'destructive'`, `action` / `onClick`, `label` / `children`, `icon` `{ src, w, h }`, `width`, `height`, `font`, `fill`, `color`, `disabled`, `lens`. An icon-only button, or one as wide as it is tall, is a circle. |
| `GlassSwitch` | `checked`, `defaultChecked`, `onChange(on)`, `disabled`, `tint` |
| `GlassSlider` | `value`, `defaultValue`, `min` (0), `max` (**1**), `step`, `onChange(v)`, `onChangeEnd(v)`, `disabled`, `tint`, `thumb`, `width` |
| `GlassStepper` | `value`, `defaultValue`, `min`, `max`, `step`, `wrap`, `onChange(v)`, `disabled` |
| `GlassSegmented` | `items` (strings, `{ label, icon }` or elements), or 1.5.3's children (one per segment); `value`, `defaultValue`, `onChange(index)`, `width`, `disabled` |
| `GlassTextField` | `textFieldStyle` `'automatic' \| 'roundedBorder'` (1.5.3: `variant` `'glass' \| 'rounded'`), `value`, `defaultValue`, `onChange(text)`, `placeholder`, `width`, `autoFocus` |
| `GlassSearchField` | `value`, `defaultValue`, `onChange(text)`, `placeholder`, `width`, `icon`, `autoFocus` |
| `GlassTabBar` | `tabs` `[{ label, icon, badge }]`, `value`, `defaultValue`, `onChange(i)`, `tint`, `accent`, `fixed` |
| `GlassPageControl` | `count`, `value`, `defaultValue`, `onChange(i)`, `width` |
| `GlassProgressBar`, `GlassSpinner`, `GlassGauge` | `value`, `tint`, `color`, `width`, `paused`, `label` |
| `GlassWheelPicker`, `GlassDateCompact`, `GlassCalendar` | `columns` (`DATE_WHEEL_COLUMNS`, `TIME_WHEEL_COLUMNS`), date and time props, `onChange` / `onSelect` |
| `GlassScrollEdge` | Apple's edge bar: `height`. (1.5.3's scroller wrapper: see 1.5.3 → 2.0.) |
| `GlassToolbarGroup`, `GlassIcon` | Toolbar glass (`placement` `'top' \| 'bottom'`) and a masked icon. |
| `GlassCard`, `GlassMorph` | A glass card, and Apple's morphing menu (`items`, `open`, `onToggle`). |

These 1.5.3 controls have no Apple twin and work exactly as in 1.5.3:
`GlassCheckbox`, `GlassRadio`, `GlassSidebar`, `GlassRangeSlider`,
`GlassBlockSlider`, `GlassTooltip`, `useGlassToaster`, `GlassProgress`,
`GlassSelect`, `GlassGroup`.

The size and metric tables (`BUTTON_SIZES`, `SWITCH_METRICS`,
`SLIDER_METRICS`, `STEPPER_METRICS`, `TAB_BAR_LAYOUT`, `SEGMENTED_ICONS`) are
exported for layout work.

## Menus, popovers, sheets, alerts

All of these share SwiftUI's binding: `isPresented`, `defaultPresented`,
`onPresentedChange(open)` (1.5.3: `onOpenChange`) and `onDismiss`.

| Component | Props |
|---|---|
| `GlassMenu` | `label` (text, or your own element), `icon`, `children` (rows: buttons whose `onClick` runs; `GlassDivider`, `GlassSection`, a nested `GlassMenu` for a submenu) or `items`, `onSelect(row, index)`, `anchor`, `width`, `height` |
| `GlassPicker` | `selection`, `defaultSelection`, `onSelectionChange` / `onChange`, `options` `[{ value, label }]` or children with `tag`, `buttonStyle` `'plain' \| 'glass'`, `tint`, `trigger` |
| `GlassPopover` | `children` is the button it opens from and `content` is the popover. Or 1.5.3's form: `label` makes the button and `children` is the popover. Also `width`, `height`, `tail`, `anchor`. |
| `GlassSheet` | `isPresented` / `onDismiss` (1.5.3: `open` / `onClose`), `presentationDetents` (1.5.3: `detents`), `detent`, `onDetentChange`, `height` |
| `GlassAlert`, `GlassConfirmationDialog`, `GlassContextMenu` | `title`, `message`, `actions` `[{ label, role, action }]` or `GlassButton` children; `menuItems` / `items` |

The panels alone, for placing yourself: `GlassMenuPanel`,
`GlassPopoverPanel`, `GlassSheetPanel`, `GlassAlertPanel`. `GlassSafeArea`
keeps overlays clear of a fixed bar.

## Glass on anything

```jsx
<GlassEffect variant="regular" width={200} height={60}>Hi</GlassEffect>
<Glass variant="clear" tint="#0a84ff" shape="rect" cornerRadius={20} width={240} height={120} />
```

`GlassEffect` (also exported as `Glass`) is SwiftUI's `.glassEffect(_:in:)`:

| Prop | Meaning |
|---|---|
| `variant` | `'regular' \| 'clear'` |
| `tint` | A CSS colour |
| `shape` | `'capsule' \| 'circle' \| 'rect'`, or a custom outline (below) |
| `cornerRadius` | Corner radius for `'rect'` |
| `width`, `height`, `radius` | Size, and an explicit CSS radius |
| `large` | The heavier frost of big glass. Default: taller than 80 px. |
| `tune`, `squish` | As on the controls |

The material is the user's tuned "Effect glasses" lens for that variant
(`glassEffectLens(dark, { variant, tint, large }, overrides)`).

**`useGlass(ref, props?)`** puts the same glass on your own element. Its size
and border radius are the glass's shape, unless `props.shape` is a custom
outline. `useGlass(ref, group, props?)`, 1.5.3's form, uses 1.5.3's group
system. There, `group` is a config group name, or `null` / `false` /
`undefined` for no glass.

**`useGlassHost(ref, lens, deps?)`** is the low-level hook the controls use.
It puts engine glass with any lens (see the options below) on `ref.current`.
It returns a handle with `drive(step)`, `touch()`, `repaint()`, `opacity(a)`
and `set(partial)`. `mergeLens(base, over)` merges two lenses. The control
lenses (`buttonLens`, `toolbarLens`, `menuPanelLens`, `sheetLens`, `alertLens`,
`textFieldLens`…, plus `GRADES`) are exported for building your own glass.

Engine lens options most used with `useGlassHost`:

| Option | Meaning |
|---|---|
| `tint`, `tintColor` | Frost amount (0–1) and its colour |
| `blur`, `saturation`, `grade` | Backdrop blur (CSS px), how vivid it shows, a brightness curve |
| `bezel` `{ depth, bend, snell: { width, height, ior } }` | The edge bend |
| `rim`, `inner`, `fresnel`, `reflection`, `outline`, `shadow` | The light, edge and shadow |
| `corners: 'squircle'`, `cornerN`, `cornerExtent`, `inset` | Squircle corners (buttons use Apple's traced 2.34 / 1.28 / 0.25) |
| `supersample`, `edgeSoftness`, `shadeHeight` | Drawn at N× and shrunk; edge fade; one fixed shading scale |
| `whiteLayer`, `glow` | A white layer in the glass's shape; light let in at a point |
| `shape` | A custom outline (below) |

Note: `attachGlass` exported from the main entry is **1.5.3's**
(`attachGlass(el, group, props)`). The engine's own function is the one the
hooks above wrap.

## Custom shapes and GlassText

Any glass can take the outline of an SVG path, an SVG icon, or text (engine
change 13, using 1.5.3's distance-field builder). The rim, bend, light and
shadow all follow the outline.

```jsx
<GlassEffect width={160} height={160} shape={{ path: 'M12 21s-7-4.5-9.5-9A5.5 5.5 0 0 1 12 6a5.5 5.5 0 0 1 9.5 6C19 16.5 12 21 12 21z', viewBox: '0 0 24 24' }} />
<GlassEffect width={160} height={160} shape={{ svg: '<svg viewBox="0 0 24 24" …>…</svg>' }} />

<GlassText as="h1" style={{ fontSize: 140, fontWeight: 900 }}>Glass</GlassText>
<GlassText variant="clear" tint="#0a84ff">Hi</GlassText>
```

| Shape | Meaning |
|---|---|
| `{ path, viewBox?, fillRule?: 'nonzero' \| 'evenodd', fit?: 'contain' \| 'fill' }` | An SVG path. Without `viewBox`, the path's own bounds. |
| `{ svg: '<svg…>', fit? }` | SVG markup. Stroked icons (Lucide, Feather…) work. |
| `{ text: 'Hi' \| true }` | Text in the element's own computed font. `true` uses the element's own text. |

The outline fills the element's box. While the size is still changing, the last
outline is stretched to fit, and a sharp one is made once the size holds
(140 ms). Text outlines are made again when web fonts finish loading. Without
WebGL, the CSS glass is masked to the outline.

`GlassText` props: `as` (tag, default `span`), `variant`, `tint`, `large`,
`tune`, `style`, `children`. The letters are the glass. The DOM text stays
selectable and readable by screen readers, and turns see-through while the
glass draws it. Big, bold type works best: thin strokes are all rim. With
1.5.3's `group` / `glass` props it is 1.5.3's `GlassText` (`GlassText15`).

1.5.3's own shapes (`glass={{ shape: { path | svg | text } }}`, `<Glass15>`,
`useGlass15`, `GlassText15`, the arrow popover of `GlassMenu arrow`) are drawn
with their real outline on the 2.0 engine too.

## Plain JavaScript

- `createMenu`, `createSelect`, `createPopover`, `createSheet`, `createAlert`
  and `createConfirmationDialog` take 1.5.3's call shapes and return
  `{ open, close, toggle, destroy, isOpen }`.
- 1.5.3's `create*` controls are unchanged: `createSwitch`, `createSlider`,
  `createCheckbox`, `createRadio`, `createTextField`, `createLensBar`,
  `createTabBar`, `createSidebar`, `createProgress`, `createSegmented`,
  `createStepper`, `createRangeSlider`, `createBlockSlider`, `createTooltip`,
  `createToaster`, `createScrollEdge`, `createSquish`, `createGlassGroup`.
- The `<glass-ui>` element (`defineGlassElement`, `GLASS_ELEMENT`) also works
  as in 1.5.3.

## Status, devtools

`getGlassStatus` / `subscribeGlassStatus` (`'loading' | 'fallback' | 'on'`),
`requestGlassRender`, `reserveSnapshotArea`, `getGlassGlobal`,
`getGlassTheme`, `glassStats`, `getGlassInfo`, `GLASS_VERSION`.

`getGlassQuality`, `subscribeGlassQuality`, `getGlassPower` and
`subscribeGlassPower` exist for 1.5.3 code. The 2.0 engine does not scale its
quality by them.

`glassparency/devtools` is 1.5.3's devtools entry for the 1.5.3 group config:
`setGlassOverride`, `clearGlassOverride`, `getGlassOverride`,
`setGlassStateOverride`, `setGlassForcedState`, `rawGlassGroup`,
`rawGlassThemeGroup`, `rawGlassDefaults`, `glassGroupNames`, `isGlassColor`,
`subscribeGlassConfig`, `GLASS_SCHEMA`, `GLASS_STATE_KEYS`, `glassStats`,
`glassLiveCount`, `getGlassInfo`, `loseGlassContext`. (The main entry's
`GLASS_SCHEMA` / `subscribeGlassConfig` are 2.0's config.)

---

## 1.5.3 → 2.0

**Change the import; your 1.5.3 code keeps working.** Calls that use only 2.0
props get the 2.0 control with its Apple look. A few names now mean the 2.0
control. Each rule below decides, per call, which version you get.

### Names that mean the 2.0 control, and when you get 1.5.3's

| Name | 1.5.3 props 2.0 takes as they are | You get 1.5.3's control (`…15`) when you pass |
|---|---|---|
| `GlassSwitch` | `checked`, `defaultChecked`, `onChange`, `disabled` | `groups`, `glassProps` |
| `GlassSlider` | `value`, `defaultValue`, `min`, `max`, `step`, `onChange`, `onChangeEnd`, `disabled` | `groups`, `glassProps` |
| `GlassStepper` | `value`, `defaultValue`, `min`, `max`, `step`, `wrap`, `onChange`, `disabled` | `groups`, `glassProps`, `showValue`, `format` |
| `GlassSegmented` | `value`, `defaultValue`, `onChange`; children become `items` | `groups`, `glassProps`, `lensScale`, `inset` |
| `GlassTextField` | `value`, `onChange`, `placeholder`, every `<input>` attribute; `variant` | `groups`, `glassProps`, `icon`, `clearable`, `onClear` |
| `GlassTabBar` | `value`, `defaultValue`, `onChange` | `groups`, `glassProps`, `lensScale`, `inset`, or children instead of `tabs` |
| `GlassScrollEdge` | — | `children`, `as`, `edges`, `effect`, `size`, `inset`, `color` |
| `GlassPopover` | `label` + `children`, `onOpenChange` | `group`, `glassProps`, `triggerGroup`, `triggerGlass`, `triggerClassName`, `className`, `placement`, `align` |
| `GlassMenu` | `label`, children (their `onClick` runs), `onOpenChange` | The popover's list, plus `triggerStyle`, `triggerDisabled`, `arrow` |
| `GlassSheet` | `open`, `onClose`, `detents`, `detent`, `onDetentChange` | `groups`, `glassProps`, `className` |
| `Glass` | — | `group`, `glass`, `as`, `look`, `lookColor`, `icon` |
| `useGlass` | — | A group name (or `null` / `false` / `undefined`) as the second argument |
| `GlassText` | `as`, `style`, children | `group`, `glass` |

`GlassSwitch15`, `GlassSlider15`, `GlassTextField15`, `GlassTabBar15`,
`GlassSegmented15`, `GlassStepper15`, `GlassPopover15`, `GlassMenu15`,
`GlassSheet15`, `GlassScrollEdge15`, `Glass15`, `useGlass15` and
`GlassText15` are always 1.5.3's.

### resolveGlass

`resolveGlass` means different things in the two versions, and three names
(`button`, `textField`, `sheet`) are both a 2.0 control and a 1.5.3 group. You
get 2.0's `resolveGlass(control, props, { provider, dark })` when the third
argument has `provider` or `dark`, or when the name is 2.0-only (`'glass'`,
`toggle`, `slider`, `tabView`, `progressView`). Every other call is 1.5.3's
`resolveGlass(group, props, state)`. `resolveGlass15` is always 1.5.3's.

### Props 2.0 renamed (old names still accepted)

- `GlassButton`: `prominent` → `buttonStyle="glassProminent"`; `size` → `controlSize`.
- `GlassTextField`: `variant="glass" | "rounded"` → `textFieldStyle="automatic" | "roundedBorder"`.
- `GlassSheet`: `open` / `onClose` → `isPresented` / `onDismiss`; `detents` → `presentationDetents`.
- `GlassMenu`, `GlassPopover`, `GlassPicker`: `onOpenChange` → `onPresentedChange`.

### What can't be kept

These would change how a 2.0 control behaves:

- **`GlassSlider`'s default `max`** is 1 (SwiftUI's `0...1`); 1.5.3's was 100.
  Pass `max` to keep a 0–100 range.
- **`GlassMenu`'s `onSelect`** receives `(row, index)`; 1.5.3's received
  `(index, element)`. 1.5.3 calls that use its trigger options or `arrow` get
  1.5.3's menu, with 1.5.3's arguments.
- **`GlassStepper`** shows no value, like Apple's. Pass `showValue` or `format`
  for 1.5.3's stepper with its label.

### Dropped on purpose

- **Glass layers** (`base` / `float` / `modal` / `top`): every glass draws
  inside its own element. `GLASS_LAYERS` and `<GlassLayerHost>` stay, and do
  nothing.
- **Quality and power scaling**: the WebGL 2 engine draws only while something
  moves or changes, skips glass that is off screen, and pauses in hidden tabs.
