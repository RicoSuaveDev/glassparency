# Glassparency

[![npm](https://img.shields.io/npm/v/glassparency?color=0a84ff&label=npm)](https://www.npmjs.com/package/glassparency)
[![License: MIT](https://img.shields.io/badge/license-MIT-0a84ff)](LICENSE)
[![Live demo](https://img.shields.io/badge/demo-live-0a84ff)](https://ricosuavedev.github.io/glassparency/)

Apple's iOS 27 **Liquid Glass** for the web: a WebGL 2 engine that really refracts the page, controls measured
from their SwiftUI twins (buttons, switches, sliders, tab bars, menus, sheets, alerts…), light and dark themes and an
automatic CSS fallback. React components, plus a one-file script for any site, a `<glass-ui>` element, Vue, Svelte
and Tailwind.

**[See it live →](https://ricosuavedev.github.io/glassparency/)**

| <img src="library/npm/showcase/switch.webp" alt="GlassSwitch: dragged on and off; the knob turns into clear glass and the green fades in with it" width="360"> | <img src="library/npm/showcase/slider.webp" alt="GlassSlider: the knob turns into a glass lens while it is dragged along the track" width="360"> |
|---|---|
| [`GlassSwitch`](https://ricosuavedev.github.io/glassparency/#/playground/switch): the knob turns to glass while you drag it | [`GlassSlider`](https://ricosuavedev.github.io/glassparency/#/playground/slider): a glass knob over the fill |
| <img src="library/npm/showcase/segmented.webp" alt="GlassSegmented: the lens is dragged across the segments and the selected style wipes along with it" width="360"> | <img src="library/npm/showcase/tab-bar.webp" alt="GlassTabBar: the selection lifts into a clear lens and is dragged across the tabs" width="360"> |
| [`GlassSegmented`](https://ricosuavedev.github.io/glassparency/#/playground/segmented): one lens slides between the options | [`GlassTabBar`](https://ricosuavedev.github.io/glassparency/#/playground/tab-bar): press and drag, the selection becomes a lens |
| <img src="library/npm/showcase/button.webp" alt="GlassButton: regular, prominent and icon buttons pressed" width="360"> | <img src="library/npm/showcase/search-field.webp" alt="GlassSearchField: focused and typed into" width="360"> |
| [`GlassButton`](https://ricosuavedev.github.io/glassparency/#/playground/button): `.glass` and `.glassProminent`, with icons | [`GlassSearchField`](https://ricosuavedev.github.io/glassparency/#/playground/search-field): Apple’s searchable field |
| <img src="library/npm/showcase/stepper.webp" alt="GlassStepper: plus and minus tapped; the icons pick a readable colour over the photo" width="360"> | <img src="library/npm/showcase/menu.webp" alt="GlassMenu: the button grows into the menu and a row is picked" width="360"> |
| [`GlassStepper`](https://ricosuavedev.github.io/glassparency/#/playground/stepper): minus and plus in one piece of glass | [`GlassMenu`](https://ricosuavedev.github.io/glassparency/#/playground/menu): the button grows into the menu |
| <img src="library/npm/showcase/picker.webp" alt="GlassPicker: a menu-style picker opened and a new option chosen" width="360"> | <img src="library/npm/showcase/alert.webp" alt="GlassAlert: an alert over the dimmed page, then dismissed" width="360"> |
| [`GlassPicker`](https://ricosuavedev.github.io/glassparency/#/playground/picker): the choice on a button, options in glass | [`GlassAlert`](https://ricosuavedev.github.io/glassparency/#/playground/alert): a glass alert with its actions |

<img src="library/npm/showcase/morph.webp" alt="GlassMorph: the toolbar button melts into a row of glass actions and back" width="728">

[`GlassMorph`](https://ricosuavedev.github.io/glassparency/#/playground/morph): the button melts into a row of glass actions and back into one

## Get the library

**npm** (React 19 apps, or any bundler):

```bash
npm install glassparency react react-dom
```

```jsx
import { GlassProvider, GlassButton, GlassSwitch } from 'glassparency';

<GlassProvider>
  <GlassButton buttonStyle="glassProminent">Save</GlassButton>
  <GlassSwitch defaultChecked />
</GlassProvider>
```

**One `<script>` tag** (plain HTML, WordPress, Shopify, Webflow… — no React needed):

```html
<script src="https://unpkg.com/glassparency/dist/glassparency.standalone.js"></script>

<glass-ui group="card">Any HTML inside</glass-ui>
<button data-glassparency="button">Save</button>
```

**Documentation:** the full guide — every component, the config, how it works — is the
[library README](library/README.md) (the same page as on [npm](https://www.npmjs.com/package/glassparency)).

## What's in this repository

| Folder | What |
|---|---|
| [`library/`](library) | **The source of the npm package.** `npm install && npm run build` there builds it ([how](library/README.md#building-from-source--contributing)) |
| `src/`, `index.html`, `public/` | The [live demo page](https://ricosuavedev.github.io/glassparency/). It installs the published npm package like any other site would; its own looks are the config in `src/main.jsx` |

## Run the demo page

```bash
npm install
npm run dev        # http://localhost:5300
```

Every push to `main` builds the page and publishes it to GitHub Pages (`.github/workflows/deploy.yml`). To show a
newer release of the library: `npm install glassparency@latest`, commit, push.

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Every pull request that touches
`library/` is built and smoke-tested automatically (`.github/workflows/library.yml`).
Found a security problem? Please report it privately: [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © RicoSuaveDev. The look is modelled on Apple's Liquid Glass; Glassparency is not affiliated with Apple.
