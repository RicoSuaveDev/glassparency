# Glassparency

[![npm](https://img.shields.io/npm/v/glassparency?color=0a84ff&label=npm)](https://www.npmjs.com/package/glassparency)
[![License: MIT](https://img.shields.io/badge/license-MIT-0a84ff)](https://github.com/RicoSuaveDev/glassparency/blob/main/library/npm/LICENSE)
[![Live demo](https://img.shields.io/badge/demo-live-0a84ff)](https://ricosuavedev.github.io/glassparency/)
[![Source on GitHub](https://img.shields.io/badge/source-GitHub-0a84ff?logo=github)](https://github.com/RicoSuaveDev/glassparency/tree/main/library)

![A glass lens bending the headline “Glass that bends the page.”](https://cdn.jsdelivr.net/npm/glassparency@2.0.1/media/hero-light.webp)

**[See it live →](https://ricosuavedev.github.io/glassparency/)** Try every control in the playground.

Apple's iOS 27 **Liquid Glass** for the web. The glass really refracts the page behind it, and the controls are
measured copies of their SwiftUI twins:
- buttons, switches, sliders, steppers, segmented controls, text and search fields, tab bars, page controls,
  progress views and date pickers, sized and tuned like Apple's;
- menus, pickers, popovers, sheets with detents, alerts and confirmation dialogs that grow out of their button;
- `GlassEffect`, SwiftUI's `.glassEffect()`, for glass on anything, in any shape (an SVG path, an icon or text);
- a SwiftUI-style config (`colorScheme`, `tint`, `controlSize`…) and light and dark themes;
- an automatic CSS fallback wherever WebGL 2 can't run.

Under the hood: one **WebGL 2** engine (based on [bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass),
MIT) draws every glass inside its own element, refracting what is behind it, captured by Glassparency's own
selective DOM capture engine. No three.js and no other 3D library. ([snapDOM](https://github.com/zumerlab/snapdom)
is still bundled for the optional page-picture mode.)

Coming from 1.5? Change nothing: every 1.5.3 name still works. See [1.5.3 → 2.0](#153--20).

## Contents

- [What it looks like](#what-it-looks-like)
- [Install and set up](#install-and-set-up)
- [Controls](#controls) · [Menus, popovers, sheets, alerts](#menus-popovers-sheets-alerts)
- [Config](#config) · [Glass on anything](#glass-on-anything) · [Custom shapes and GlassText](#custom-shapes-and-glasstext)
- [Keyboard and screen readers](#keyboard-and-screen-readers)
- [Without React: script tag, `<glass-ui>`, Vue, Svelte, Tailwind](#without-react)
- [Next.js and server rendering](#nextjs-and-server-rendering)
- [How it works (and what your page needs)](#how-it-works-and-what-your-page-needs)
- [Status and devtools](#status-and-devtools) · [Requirements](#requirements) · [Troubleshooting](#troubleshooting)
- [1.5.3 → 2.0](#153--20)
- [Building from source & contributing](#building-from-source--contributing) · [Credits](#credits)

## What it looks like

![Glassparency 2.0 controls over photos: a tab bar, buttons, a switch, a slider, a segmented control and a menu](https://cdn.jsdelivr.net/npm/glassparency@2.0.1/media/grid-light.webp)

![The same controls in dark mode](https://cdn.jsdelivr.net/npm/glassparency@2.0.1/media/grid-dark.webp)

### The controls in motion

<!-- Animated WebPs live in the GitHub repo (library/npm/showcase, from client/src/glass/npm/showcase), not in the npm package, so installs stay small. -->

| <img src="https://cdn.jsdelivr.net/gh/RicoSuaveDev/glassparency@main/library/npm/showcase/switch.webp" alt="GlassSwitch: dragged on and off; the knob turns into clear glass and the green fades in with it" width="360"> | <img src="https://cdn.jsdelivr.net/gh/RicoSuaveDev/glassparency@main/library/npm/showcase/slider.webp" alt="GlassSlider: the knob turns into a glass lens while it is dragged along the track" width="360"> |
|---|---|
| [`GlassSwitch`](https://ricosuavedev.github.io/glassparency/#/playground/switch): the knob turns to glass while you drag it | [`GlassSlider`](https://ricosuavedev.github.io/glassparency/#/playground/slider): a glass knob over the fill |
| <img src="https://cdn.jsdelivr.net/gh/RicoSuaveDev/glassparency@main/library/npm/showcase/segmented.webp" alt="GlassSegmented: the lens is dragged across the segments and the selected style wipes along with it" width="360"> | <img src="https://cdn.jsdelivr.net/gh/RicoSuaveDev/glassparency@main/library/npm/showcase/tab-bar.webp" alt="GlassTabBar: the selection lifts into a clear lens and is dragged across the tabs" width="360"> |
| [`GlassSegmented`](https://ricosuavedev.github.io/glassparency/#/playground/segmented): one lens slides between the options | [`GlassTabBar`](https://ricosuavedev.github.io/glassparency/#/playground/tab-bar): press and drag, the selection becomes a lens |
| <img src="https://cdn.jsdelivr.net/gh/RicoSuaveDev/glassparency@main/library/npm/showcase/button.webp" alt="GlassButton: regular, prominent and icon buttons pressed" width="360"> | <img src="https://cdn.jsdelivr.net/gh/RicoSuaveDev/glassparency@main/library/npm/showcase/search-field.webp" alt="GlassSearchField: focused and typed into" width="360"> |
| [`GlassButton`](https://ricosuavedev.github.io/glassparency/#/playground/button): `.glass` and `.glassProminent`, with icons | [`GlassSearchField`](https://ricosuavedev.github.io/glassparency/#/playground/search-field): Apple’s searchable field |
| <img src="https://cdn.jsdelivr.net/gh/RicoSuaveDev/glassparency@main/library/npm/showcase/stepper.webp" alt="GlassStepper: plus and minus tapped; the icons pick a readable colour over the photo" width="360"> | <img src="https://cdn.jsdelivr.net/gh/RicoSuaveDev/glassparency@main/library/npm/showcase/menu.webp" alt="GlassMenu: the button grows into the menu and a row is picked" width="360"> |
| [`GlassStepper`](https://ricosuavedev.github.io/glassparency/#/playground/stepper): minus and plus in one piece of glass | [`GlassMenu`](https://ricosuavedev.github.io/glassparency/#/playground/menu): the button grows into the menu |
| <img src="https://cdn.jsdelivr.net/gh/RicoSuaveDev/glassparency@main/library/npm/showcase/picker.webp" alt="GlassPicker: a menu-style picker opened and a new option chosen" width="360"> | <img src="https://cdn.jsdelivr.net/gh/RicoSuaveDev/glassparency@main/library/npm/showcase/alert.webp" alt="GlassAlert: an alert over the dimmed page, then dismissed" width="360"> |
| [`GlassPicker`](https://ricosuavedev.github.io/glassparency/#/playground/picker): the choice on a button, options in glass | [`GlassAlert`](https://ricosuavedev.github.io/glassparency/#/playground/alert): a glass alert with its actions |

<img src="https://cdn.jsdelivr.net/gh/RicoSuaveDev/glassparency@main/library/npm/showcase/morph.webp" alt="GlassMorph: the toolbar button melts into a row of glass actions and back" width="728">

[`GlassMorph`](https://ricosuavedev.github.io/glassparency/#/playground/morph): the button melts into a row of glass actions and back into one

---

## Install and set up

```bash
npm install glassparency react react-dom
```

```jsx
import { GlassProvider, GlassButton, GlassSwitch, GlassSlider } from 'glassparency';

<GlassProvider root="#app">
  <div id="app">
    <GlassButton>Save</GlassButton>
    <GlassButton buttonStyle="glassProminent" tint="blue">Done</GlassButton>
    <GlassSwitch defaultChecked onChange={(on) => console.log(on)} />
    <GlassSlider defaultValue={0.4} onChange={(v) => console.log(v)} />
  </div>
</GlassProvider>
```

`<GlassProvider>` props:

| Prop | Meaning |
|---|---|
| `scheme` | `'light'` / `'dark'`. Default: the config's `colorScheme`, else the page's. |
| `config` | A [config](#config), layered over the global one, for everything inside. |
| `root` | What the glass refracts: a selector, an element or a ref. Default: the page. |
| `ready` | Called once the first page picture is ready. |
| `look`, `renderIcon`, `injectStyles`, `nonce` | 1.5.3's props, unchanged (`injectStyles` and `nonce`: see [Content-Security-Policy](#content-security-policy)). |

Hooks: `useGlassScheme()` returns `'light' | 'dark'`, `useGlassDark()` returns a boolean, and
`useGlassSettings(control, props)` returns a control's resolved settings.

- **TypeScript** types are included.
- **Server rendering** works: see [Next.js and server rendering](#nextjs-and-server-rendering).

## Controls

Every control also takes the HTML attributes of its root element. Most take `tune` (per-instance lens or metric
overrides) and `squish` (`true`, a preset name, `{ squish, squishGrow, squishPull, squishBounce }`, or `false`).

| Control | Props |
|---|---|
| `GlassButton` | `buttonStyle` `'glass' \| 'glassProminent'`, `controlSize` `'mini' \| 'small' \| 'regular' \| 'large' \| 'extraLarge'`, `tint`, `role` `'cancel' \| 'destructive'`, `action` / `onClick`, `label` / `children`, `icon` `{ src, w, h }`, `width`, `height`, `font`, `fill`, `color`, `disabled`, `lens`. An icon-only button, or one as wide as it is tall, is a circle. |
| `GlassSwitch` | `checked`, `defaultChecked`, `onChange(on)`, `disabled`, `tint` |
| `GlassSlider` | `value`, `defaultValue`, `min` (0), `max` (**1**, like SwiftUI's `0...1`), `step`, `onChange(v)`, `onChangeEnd(v)`, `disabled`, `tint`, `thumb`, `width` |
| `GlassStepper` | `value`, `defaultValue`, `min`, `max`, `step`, `wrap`, `onChange(v)`, `disabled` |
| `GlassSegmented` | `items` (strings, `{ label, icon }` or elements), `value`, `defaultValue`, `onChange(index)`, `width`, `disabled` |
| `GlassTextField` | `textFieldStyle` `'automatic' \| 'roundedBorder'`, `value`, `defaultValue`, `onChange(text)`, `placeholder`, `width`, `autoFocus` |
| `GlassSearchField` | `value`, `defaultValue`, `onChange(text)`, `placeholder`, `width`, `icon`, `autoFocus` |
| `GlassTabBar` | `tabs` `[{ label, icon, badge }]` (`icon`: an image URL, drawn as a mask), `value`, `defaultValue`, `onChange(i)`, `tint`, `accent`, `fixed` |
| `GlassPageControl` | `count`, `value`, `defaultValue`, `onChange(i)`, `width` |
| `GlassProgressBar`, `GlassSpinner`, `GlassGauge` | `value`, `tint`, `color`, `width`, `paused`, `label` |
| `GlassWheelPicker`, `GlassDateCompact`, `GlassCalendar` | `columns` (`DATE_WHEEL_COLUMNS`, `TIME_WHEEL_COLUMNS`), date and time props, `onChange` / `onSelect` |
| `GlassScrollEdge` | Apple's edge bar under a pinned toolbar: `height` |
| `GlassToolbarGroup`, `GlassIcon` | Toolbar glass (`placement` `'top' \| 'bottom'`) and a masked icon |
| `GlassCard`, `GlassMorph` | A glass card, and Apple's morphing menu (`items`, `open`, `onToggle`) |

```jsx
<GlassSegmented items={['Day', 'Week', 'Month']} defaultValue={1} onChange={setRange} />
<GlassStepper value={qty} min={0} max={20} onChange={setQty} />
<GlassSearchField placeholder="Search" onChange={setQuery} />
<GlassTabBar
  tabs={[{ label: 'Home', icon: '/icons/house.svg' }, { label: 'Library', icon: '/icons/books.svg', badge: 3 }]}
  value={tab}
  onChange={setTab}
  fixed
/>
```

These controls have no Apple twin. They are 1.5.3's, drawn by the 2.0 engine, and work exactly as in 1.5.3:
`GlassCheckbox`, `GlassRadio`, `GlassSidebar`, `GlassRangeSlider`, `GlassBlockSlider`, `GlassTooltip`,
`useGlassToaster`, `GlassProgress`, `GlassSelect`, `GlassGroup`.

The size and metric tables (`BUTTON_SIZES`, `SWITCH_METRICS`, `SLIDER_METRICS`, `STEPPER_METRICS`,
`TAB_BAR_LAYOUT`, `SEGMENTED_ICONS`) are exported for layout work.

## Menus, popovers, sheets, alerts

All of these share SwiftUI's binding: `isPresented`, `defaultPresented`, `onPresentedChange(open)` and
`onDismiss`. Each grows out of the button it opens from and shrinks back into it.

| Component | Props |
|---|---|
| `GlassMenu` | `label` (text, or your own element), `icon`, `children` (rows: buttons whose `onClick` runs; `GlassDivider`, `GlassSection`, a nested `GlassMenu` for a submenu) or `items`, `onSelect(row, index)`, `anchor`, `width`, `height` |
| `GlassPicker` | `selection`, `defaultSelection`, `onSelectionChange` / `onChange`, `options` `[{ value, label }]` or children with `tag`, `buttonStyle` `'plain' \| 'glass'`, `tint`, `trigger` |
| `GlassPopover` | `children` is the button it opens from and `content` is the popover. Also `width`, `height`, `tail`, `anchor`. |
| `GlassSheet` | `isPresented` / `onDismiss`, `presentationDetents`, `detent`, `onDetentChange`, `height` |
| `GlassAlert`, `GlassConfirmationDialog`, `GlassContextMenu` | `title`, `message`, `actions` `[{ label, role, action }]` or `GlassButton` children; `menuItems` / `items` |

```jsx
<GlassMenu label="Sort">
  <button onClick={() => sortBy('name')}>Name</button>
  <button onClick={() => sortBy('date')}>Date</button>
  <GlassDivider />
  <GlassMenu label="More">
    <button onClick={() => sortBy('size')}>Size</button>
  </GlassMenu>
</GlassMenu>

<GlassSheet isPresented={open} onDismiss={() => setOpen(false)} presentationDetents={['medium', 'large']}>
  …
</GlassSheet>

<GlassAlert
  isPresented={confirm}
  onDismiss={() => setConfirm(false)}
  title="Delete this photo?"
  actions={[{ label: 'Cancel', role: 'cancel' }, { label: 'Delete', role: 'destructive', action: remove }]}
/>
```

The panels alone, for placing yourself: `GlassMenuPanel`, `GlassPopoverPanel`, `GlassSheetPanel`,
`GlassAlertPanel`. `GlassSafeArea` keeps overlays clear of a fixed bar.

From plain JavaScript: `createMenu`, `createSelect`, `createPopover`, `createSheet`, `createAlert` and
`createConfirmationDialog` return `{ open, close, toggle, destroy, isOpen }`.

## Config

SwiftUI's modifiers, as data. Later layers win:

built-in → `configureGlass` → `addGlassPresets` / `applyGlassLook` → `<GlassProvider config>` → the control's own props.

```js
import { configureGlass } from 'glassparency';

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

A colour can be a CSS colour, an Apple name (`'blue'`, `'green'`…) or `{ light, dark }`. Each value is checked
against `GLASS_SCHEMA`. A bad value is skipped with one warning.

| Function | |
|---|---|
| `configureGlass(config, { replace? })` | Set the global config. |
| `addGlassPresets(config)` | Layer more on top. Returns a function that undoes it. |
| `applyGlassLook(name, { color? })` / `getGlassLook()` | 1.5.3's four looks: `clear`, `frosted`, `tinted`, `smoke` (`GLASS_LOOKS`). |
| `getGlassConfig()`, `checkGlassConfig(config)`, `subscribeGlassConfig(fn)` | Read, validate, watch. |
| `resolveGlass(control, props, { provider, dark })` | A control's resolved settings, outside React. |

The same config can also carry 1.5.3's blocks (`defaults`, `groups`, `themes`, `global`, `looks`). Those
configure the 1.5.3 controls, `<Glass group>`, `useGlass(ref, group)` and the script build
(see [1.5.3 → 2.0](#153--20)). Page-wide engine settings, such as `global.root` and `global.snapshot`, live in
`global` too.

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
| `shape` | `'capsule' \| 'circle' \| 'rect'`, or a [custom outline](#custom-shapes-and-glasstext) |
| `cornerRadius` | Corner radius for `'rect'` |
| `width`, `height`, `radius` | Size, and an explicit CSS radius |
| `large` | The heavier frost of big glass. Default: taller than 80 px. |
| `tune`, `squish` | As on the controls |

**`useGlass(ref, props?)`** puts the same glass on your own element. The element's size and border radius are the
glass's shape, unless `props.shape` is a custom outline.

```jsx
function Card() {
  const ref = useRef(null);
  useGlass(ref, { variant: 'regular' });
  return <section ref={ref} style={{ borderRadius: 24, padding: 24 }}>…</section>;
}
```

**`useGlassHost(ref, lens, deps?)`** is the low-level hook the controls use. It puts engine glass with any lens on
`ref.current` and returns a handle with `drive(step)`, `touch()`, `repaint()`, `opacity(a)` and `set(partial)`.
`mergeLens(base, over)` merges two lenses. The control lenses (`buttonLens`, `toolbarLens`, `menuPanelLens`,
`sheetLens`, `alertLens`, `textFieldLens`…, plus `GRADES`) are exported for building your own glass.

| Lens option | Meaning |
|---|---|
| `tint`, `tintColor` | Frost amount (0–1) and its colour |
| `blur`, `saturation`, `grade` | Backdrop blur (CSS px), how vivid it shows, a brightness curve |
| `bezel` `{ depth, bend, snell: { width, height, ior } }` | The edge bend |
| `rim`, `inner`, `fresnel`, `reflection`, `outline`, `shadow` | The light, edge and shadow |
| `corners: 'squircle'`, `cornerN`, `cornerExtent`, `inset` | Squircle corners (buttons use Apple's 2.34 / 1.28 / 0.25) |
| `supersample`, `edgeSoftness`, `shadeHeight` | Drawn at N× and shrunk; edge fade; one fixed shading scale |
| `whiteLayer`, `glow` | A white layer in the glass's shape; light let in at a point |
| `shape` | A custom outline (below) |

## Custom shapes and GlassText

Any glass can take the outline of an SVG path, an SVG icon or text. The rim, bend, light and shadow all follow
the outline.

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

- The outline fills the element's box. While the size is still changing, the last outline is stretched to fit,
  and a sharp one is made once the size holds (140 ms). Text outlines are made again when web fonts load.
- Without WebGL, the CSS glass is masked to the outline.
- `GlassText` props: `as` (tag, default `span`), `variant`, `tint`, `large`, `tune`, `style`, `children`. The
  letters are the glass. The DOM text stays selectable and readable by screen readers. Big, bold type works best:
  thin strokes are all rim.

## Keyboard and screen readers

The controls are real HTML: buttons are `<button>`s, fields are `<input>`s, and the glass is a canvas marked
`aria-hidden` behind them. Roles are written for you: `switch`, `slider`, `tablist` / `tab` (segmented control
and tab bar), a `group` of buttons (stepper), `menu` / `menuitem`, `alertdialog`. Sliders take ← → ↑ ↓ and
Home / End, and Escape closes menus, popovers and sheets. Like Apple's controls, glass controls draw **no focus
ring**. If your site needs one, add your own `:focus-visible` style.

---

## Without React

You don't need a React app. These entries all use **1.5.3's group API** (`data-glassparency="button"`,
`v-glass="'card'"`…), drawn by the 2.0 engine. They load React inside, so you don't install or write any.

### Any website: one `<script>`

```html
<script src="https://unpkg.com/glassparency/dist/glassparency.standalone.js"></script>

<button data-glassparency="button">Save</button>
<div data-glassparency="card" data-glassparency-props='{"tint":"#e0e7ff"}'>…</div>
<input type="checkbox" data-glassparency-switch aria-label="Wi-Fi">
<input type="range" min="0" max="100" data-glassparency-slider aria-label="Volume">
```

- **Attributes:** every element with `data-glassparency="<group>"` gets glass. That includes elements added later,
  and the glass follows changes to the attributes. Native inputs marked `data-glassparency-switch`, `-slider`,
  `-checkbox`, `-radio`, `-stepper`, `-select`… become glass controls and stay in the page, hidden and in sync,
  so forms and `change` listeners keep working.
- **Size:** one file with React, the engine and snapDOM inside (≈ 280 kB gzipped). It works on WordPress,
  Shopify, Webflow or plain HTML.
- **Settings:** set `window.GlassparencyConfig = { … }` *before* the script, or call `Glassparency.configure({ … })`.
- **Starting it yourself:** add `data-manual` to the `<script>` tag, then call `Glassparency.start()`.

```js
Glassparency.start({ config, auto: true, injectStyles: true, nonce });
const glass = Glassparency.attach(element, 'buttonPrimary', { pressScale: 1.05 });
glass.setProps({ tintOpacity: 0.9 });
glass.destroy();
Glassparency.stop();          // remove all glass
Glassparency.status();        // { state: 'loading' | 'on' | 'fallback', reason }
Glassparency.toast({ title: 'Saved', body: '…' });
```

From a bundler, `glassparency/vanilla` is the same API as a module, with no auto-start.

### Any framework: the `<glass-ui>` element

```html
<glass-ui group="card">
  <h3>Plain HTML inside</h3>
  <p>Styled by your own CSS.</p>
</glass-ui>

<glass-ui group="menu" props='{"tint":"#e0e7ff","tintOpacity":0.7}'>…</glass-ui>
```

A standard web component, so it works the same in plain HTML, React 19, Vue, Svelte, Angular, Astro or a CMS.
The element **is** the glass: `group` picks the look, `props` (JSON) changes it per element, and changing either
attribute updates the glass. Its content is ordinary HTML (no shadow DOM), so your CSS styles it.

- It is registered automatically wherever the glass runs (`<GlassProvider>` or the script build).
  `defineGlassElement('my-glass')` registers it under another name (custom element names need a hyphen).
- From JavaScript: `el.group = 'menu'`, `el.props = { style: 'crystal' }`.
- TypeScript: `<glass-ui>` is typed in JSX and in `document.querySelector('glass-ui')`.

### Vue

`glassparency/vue` (Vue 3.3+, Nuxt): a `v-glass` directive and components for every 1.5.3 control.

```js
import { createApp } from 'vue';
import { GlassparencyPlugin } from 'glassparency/vue';
createApp(App).use(GlassparencyPlugin, { look: 'frosted' }).mount('#app');   // registers v-glass + the components
```

```vue
<div v-glass="'card'">…</div>
<div v-glass:card.smoke>…</div>                       <!-- group as the argument, look as a modifier -->
<GlassSwitch v-model="wifi" aria-label="Wi-Fi" />
<GlassSlider v-model="volume" :min="0" :max="100" @change-end="save" />
<GlassSelect v-model="sort" :options="[{ value: 'a', label: 'Alpha' }]" />
<GlassSheet v-model:open="open" :detents="[0.45, 0.92]">…</GlassSheet>
```

Components: `Glass`, `GlassSwitch`, `GlassSlider`, `GlassCheckbox`, `GlassRadio`, `GlassTextField`, `GlassTabBar`,
`GlassSidebar`, `GlassProgress`, `GlassSegmented`, `GlassStepper`, `GlassRangeSlider`, `GlassBlockSlider`,
`GlassPopover`, `GlassMenu`, `GlassSelect`, `GlassTooltip`, `GlassSheet`. Events: `update:modelValue`, `change`,
and `change-end` / `clear` / `select` / `open-change` / `close` where the control has them. Without the plugin,
import `vGlass` and the components directly. Nothing touches the page until a component mounts in the browser.

### Svelte

`glassparency/svelte` (Svelte 5, runes): `use:glass`, an action for every 1.5.3 control, and components.

```svelte
<script>
  import { glass, startGlass, GlassSwitch, GlassSelect } from 'glassparency/svelte';
  startGlass({ look: 'clear' });          // optional: the glass starts by itself on first use
  let wifi = $state(true);
  let sort = $state('a');
</script>

<div use:glass={'card'}>…</div>
<GlassSwitch bind:checked={wifi} aria-label="Wi-Fi" />
<GlassSelect bind:value={sort} options={[{ value: 'a', label: 'Alpha' }]} />
```

The components (the same list as Vue's) ship as `.svelte` source, compiled by your app's Svelte. The actions
(`glass`, `glassSwitch`, `glassSlider`… `glassSelect`) are plain JavaScript: `glassparency/svelte/actions` imports
them without the components, and they fit any framework:
`const a = glassSwitch(el, { checked, onChange }); a.update({ checked }); a.destroy();`

### Tailwind CSS

`glassparency/tailwind` adds classes that mark elements for glass:

| Class | |
|---|---|
| `glass` | Glass (group `panel`) |
| `glass-clear`, `glass-frosted`, `glass-tinted`, `glass-smoke` | Glass with that look |
| `glass-group-card` | The glass group (`glass-group-[myGroup]` for your own) |
| `glass-tint-rose-500` | The tinted look's colour (any theme colour, or `glass-tint-[#ff2d55]`) |

```css
/* Tailwind v4 */
@import "tailwindcss";
@plugin "glassparency/tailwind";
```
```js
// Tailwind v3 — tailwind.config.js
plugins: [require('glassparency/tailwind')],
```
```html
<section class="glass-frosted glass-group-card rounded-3xl p-6">…</section>
```

The library attaches the glass to these classes: load the script build, or call `start()` from
`glassparency/vanilla` (in a React app that already renders `<GlassProvider>`: `start({ provider: false })`).
Until then each class shows a plain-CSS stand-in. `fallback: false` in the plugin options turns the stand-in off;
`start({ classes: false })` (or `data-no-classes` on the script tag) turns class detection off.

## Next.js and server rendering

Every entry that runs in the browser (`glassparency`, `/devtools`, `/vanilla`, `/vue`, `/svelte`) starts with
`"use client"`, and none touches `window` or `document` while loading. So they can be imported from App Router
server components (`<GlassProvider>` in `app/layout.js`), from Nuxt and from SvelteKit. The server renders your
HTML unchanged, and the glass starts in the browser after hydration. For the classes and attributes in a Next.js
app, start the auto-attach in a client component:

```jsx
'use client';
import { useEffect } from 'react';
import { start } from 'glassparency/vanilla';
export function GlassClasses() {
  useEffect(() => start({ provider: false }), []);
  return null;
}
```

---

## How it works (and what your page needs)

### One engine, glass inside each element
One shared WebGL 2 context draws every glass. Each result is copied into a small 2D `<canvas>` that sits
**inside the glass's own element**, behind its HTML (`aria-hidden`, no pointer events). The browser moves that
canvas with the element, so glass and text never drift apart, even mid-scroll on a phone. Glass inside glass
works: a button on a glass card refracts the card.

What this means for your page:
- An element with `position: static` gets `position: relative`, so the canvas stays inside it, behind its
  content.
- The glass replaces the element's background. Don't paint one of your own on glass elements.

### What the glass refracts: the capture engine
Each glass refracts what is behind it, captured by Glassparency's capture engine: one walk of the DOM for all glass,
keeping only what lies behind each glass. Only the glass a change touches is captured again. Videos and canvases
behind glass play live (composited on the GPU). Glass never sees itself.
`setGlassCaptureEngine('snapshot')` switches to 2.0's whole-page picture taken with
[snapDOM](https://github.com/zumerlab/snapdom); the engine also falls back to it by itself if the capture ever fails.
- **What is pictured:** the `root` (`<GlassProvider root>` or `global.root`, default: the page).
- **Left out:** glass elements, and anything you mark `data-glass-ignore` (heavy or private areas).
  Cross-origin images without CORS headers are left out too.
- **Glass that other glass should see:** mark it, or an ancestor, `data-glass-in-picture`. Then a nav bar refracts
  the controls scrolling under it, labels included.

### Photos and video behind the glass: `data-glass-backdrop`
Mark your page's backdrop `data-glass-backdrop`. The glass then draws it **live**, where it is right now, instead
of from the picture: an `<img>`, `<video>` or `<canvas>` (with its `object-fit`), or any element's background
colour and background image (`cover` / `contain` / `auto`, with its position). A playing video repaints the glass
every frame. Gradient backgrounds can't be redrawn this way and stay in the picture.

A **photo pinned to the window** while the page scrolls: make the backdrop a `position: fixed` layer inside a
parent with `clip-path`. The glass draws it only inside that parent. This works on iOS too, where
`background-attachment: fixed` is laid out against the whole page.

```jsx
<section style={{ position: 'relative', clipPath: 'inset(0 round 24px)' }}>
  <div data-glass-backdrop style={{ position: 'fixed', inset: 0, background: 'url(photo.jpg) center / cover' }} />
  <GlassButton>Continue</GlassButton>
</section>
```

### Phones and tablets
The glass runs on phones. Below `mobileQuery` (860 px wide) the picture covers the whole page, at most
4096 CSS px of it, so pinned bars never run out of picture while you scroll. It is taken at 1×
(`global.snapshot.mobileScale`; set it to 2 for a sharper, slower picture). A browser bar sliding in or out
doesn't retake it.

### Dark mode
`<GlassProvider scheme>` wins, then the config's `colorScheme` (`'auto' | 'light' | 'dark'`), then the page's own
scheme. Every control has its Apple light and dark look.

### Fallbacks (automatic, no layout change)
The CSS look (frosted, tinted, with the same shapes and motion) shows instead when:
- `global.enabled` is false;
- the OS **Reduce transparency** setting is on;
- the browser has no **hardware** WebGL 2 (software renderers and blocklisted GPUs count as none);
- there is no window (the server).

When the graphics card resets (a lost WebGL context), the CSS glass shows until the engine is rebuilt.
`getGlassStatus()` says which applies, and why.

### Performance
- **Idle cost:** nothing is drawn while nothing moves or changes.
- **Off screen:** glass that is off screen is skipped, and hidden tabs pause (no drawing, no pictures).
- **Lazy loading:** the engine and snapDOM are separate chunks, loaded when the first glass mounts.

### Content-Security-Policy
- The provider adds one `<style>`. Pass `nonce`, or set `injectStyles={false}` and import `glassparency/glass.css`
  yourself.
- Page pictures and custom shapes use `data:` images, so `img-src` must allow `data:`.

## Status and devtools

- `getGlassStatus()` / `subscribeGlassStatus(fn)`: `'loading' | 'fallback' | 'on'`.
- `requestGlassRender()`: redraw now, for example after moving an element with JS.
- `reserveSnapshotArea(key, rect)`: make the next picture cover an area (`null` when done).
- `getGlassGlobal`, `getGlassTheme`, `glassStats`, `getGlassInfo`, `GLASS_VERSION`.
- `glassparency/devtools` is 1.5.3's devtools entry, for the group config (`setGlassOverride`,
  `setGlassForcedState`, `rawGlassGroup`, `loseGlassContext`…).

## Requirements
- **React apps:** React and React DOM 19 (19.0–19.3). Nothing else to install.
- **Script build:** no requirements.
- **Vue / Svelte wrappers:** Vue 3.3+ / Svelte 5, plus React 19 (the glass renderer is React inside, whatever your
  framework).
- **Tailwind plugin:** Tailwind CSS v4 (`@plugin`) or v3.4 (`plugins: [...]`).
- **Browsers:** WebGL 2 on a hardware GPU: every current desktop and mobile browser. Everywhere else, the CSS look.

## Troubleshooting

| You see | Why, and the fix |
|---|---|
| The CSS look instead of glass | It fell back (see [Fallbacks](#fallbacks-automatic-no-layout-change)). `getGlassStatus()` says why: no hardware WebGL 2, Reduce transparency, `global.enabled`, or a lost GPU context |
| A photo or video behind the glass looks stale or blank | Mark it `data-glass-backdrop`, so the glass draws it live |
| A pinned photo slides inside the glass while scrolling | Use a `position: fixed` backdrop layer inside a `clip-path` parent (see [Photos and video](#photos-and-video-behind-the-glass-data-glass-backdrop)) |
| A nav bar doesn't show the controls scrolling under it | Glass is left out of the picture. Mark the controls, or their section, `data-glass-in-picture` |
| An image is missing from the refraction | It's cross-origin without CORS headers. Serve it with `Access-Control-Allow-Origin`, or mark it `data-glass-backdrop` |
| Glass lags behind an element you move with JS | Call `requestGlassRender()` after moving it |
| A slider jumps to its end | 2.0's `GlassSlider` runs 0–1, like SwiftUI. Pass `max={100}` for 0–100 |

---

## 1.5.3 → 2.0

**Change the import; your 1.5.3 code keeps working.** Every name 1.5.3 exported is still exported. Calls that use
only 2.0 props get the 2.0 control with its Apple look. Calls with 1.5.3-only props get 1.5.3's control, drawn by
the 2.0 engine. Each rule below decides, per call, which version you get.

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

`GlassSwitch15`, `GlassSlider15`, `GlassTextField15`, `GlassTabBar15`, `GlassSegmented15`, `GlassStepper15`,
`GlassPopover15`, `GlassMenu15`, `GlassSheet15`, `GlassScrollEdge15`, `Glass15`, `useGlass15` and `GlassText15`
are always 1.5.3's.

`resolveGlass` means different things in the two versions. You get 2.0's `resolveGlass(control, props, { provider, dark })`
when the third argument has `provider` or `dark`, or when the name is 2.0-only (`'glass'`, `toggle`, `slider`,
`tabView`, `progressView`). Every other call is 1.5.3's `resolveGlass(group, props, state)`. `resolveGlass15` is
always 1.5.3's.

### Props 2.0 renamed (old names still accepted)

- `GlassButton`: `prominent` → `buttonStyle="glassProminent"`; `size` → `controlSize`.
- `GlassTextField`: `variant="glass" | "rounded"` → `textFieldStyle="automatic" | "roundedBorder"`.
- `GlassSheet`: `open` / `onClose` → `isPresented` / `onDismiss`; `detents` → `presentationDetents`.
- `GlassMenu`, `GlassPopover`, `GlassPicker`: `onOpenChange` → `onPresentedChange`.

### What can't be kept

- **`GlassSlider`'s default `max`** is 1 (SwiftUI's `0...1`); 1.5.3's was 100. Pass `max` to keep a 0–100 range.
- **`GlassMenu`'s `onSelect`** receives `(row, index)`; 1.5.3's received `(index, element)`. 1.5.3 calls that use
  its trigger options or `arrow` get 1.5.3's menu, with 1.5.3's arguments.
- **`GlassStepper`** shows no value, like Apple's. Pass `showValue` or `format` for 1.5.3's stepper with its label.

### Dropped on purpose

- **three.js, react-three-fiber, drei and maath.** You can uninstall them if nothing else of yours uses them.
- **Glass layers** (`base` / `float` / `modal` / `top`) and their z-index checklist: every glass draws inside its
  own element. `GLASS_LAYERS` and `<GlassLayerHost>` stay, and do nothing.
- **Quality and power scaling:** the engine draws only while something moves or changes, skips glass that is off
  screen, and pauses in hidden tabs. `getGlassQuality`, `subscribeGlassQuality`, `getGlassPower` and
  `subscribeGlassPower` still exist for 1.5.3 code.

### 1.5.3's group API

Groups (`useGlass(ref, 'button')`, `<Glass group="card">`, `data-glassparency="card"`), looks (`clear`, `frosted`,
`tinted`, `smoke`), styles, squish & stretch, shape springs, `glassMorph`, `<GlassGroup>`, `textColor: "auto"`,
the built-in groups and their properties all still work. In Chromium, 1.5.3's floating group glass still uses
live SVG backdrop filters where its `sampler` allows. Their full reference is the
[1.5.3 README](https://github.com/RicoSuaveDev/glassparency/blob/4deda8b/library/npm/README.md). Ignore its
"Layers" and "Phones and tablets" sections: those are the parts 2.0 replaced.

---

## Building from source & contributing

The source lives on GitHub in [`library/`](https://github.com/RicoSuaveDev/glassparency/tree/main/library)
(the rest of that repository is the [live demo](https://ricosuavedev.github.io/glassparency/)).

```bash
git clone https://github.com/RicoSuaveDev/glassparency.git
cd glassparency/library
npm install
npm run build        # → build/: the package exactly as published (dist/, README, types…)
```

- The build compiles the ES module, the CommonJS build and the one-file script, checks the output, and smoke-tests
  it in Node (ESM, CommonJS and a server render), so a green build means the package loads.
- Try your build in another project with `npm install /path/to/glassparency/library/build`.
- Where things are: the 2.0 library is `library/v2/` (the engine in `v2/engine/`, 1.5.3's modules in
  `v2/legacy/`, the full API in [`v2/API.md`](https://github.com/RicoSuaveDev/glassparency/blob/main/library/v2/API.md));
  `npm/` holds the build script (`build.mjs`), the types, this README, the changelog and the license.
- Issues and pull requests are welcome. Keep changes small and focused, test in Chrome **and** Safari (iOS too, if
  you can), and say which browsers you tried.
- What changed in each version: [CHANGELOG](https://github.com/RicoSuaveDev/glassparency/blob/main/library/npm/CHANGELOG.md).

## Credits

- [bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass) by Bilal Abdullah Gürşen (MIT): the
  WebGL 2 engine 2.0 is built on.
- [snapDOM](https://github.com/zumerlab/snapdom): the page pictures the glass refracts.
- The look is modelled on Apple's Liquid Glass (iOS 27). Glassparency is not affiliated with Apple.

## License
MIT © RicoSuaveDev. The engine's own MIT licence ships as `LICENSE-liquid-glass`.
