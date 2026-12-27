# Selective DOM capture (experimental)

A standalone engine that captures **only what lies behind a set of target elements**, sorted by kind of content, as layers you can draw every frame. It has no Glassparency imports and could be published as its own package.

```js
import { createCapture } from './capture/index.js';

const cap = createCapture({ root: document.body, pad: 48 });
const region = cap.add(glassEl);            // a target: what's behind it gets captured
cap.onChange((r) => redraw(r));             // a new capture, a video frame, a canvas frame

function redraw(r) {
  const box = r.el.getBoundingClientRect();
  r.draw(ctx, { left: box.left, top: box.top });   // ctx origin = that viewport point
  r.kinds;   // Set: 'html' | 'image' | 'video' | 'canvas' | 'iframe'
  r.direct;  // { kind, el } when one image / video / canvas covers the whole target
}
```

## How it works

1. **Registry.** Each target's box plus `pad` is its capture area. Targets never show up in captures, so glass never sees itself. `cap.add(el, { visible: true })` lets the *other* targets see it.
2. **One walk for every area** (`walker.js`). A standard `TreeWalker` (DOM Traversal, available in every browser) with a filter that rejects the targets, `[data-capture-ignore]`, `<script>`/`<style>`, … The walk skips elements outside every area without reading their style when they have no element children, and skips whole subtrees that clip their overflow. Text is measured only inside boxes that hit an area. The output is a display list in CSS paint order (stacking contexts, z-index, opacity, overflow clips), with each item tagged by kind. It walks open shadow roots and slots.
3. **Layers** (`index.js`). Each region's items are split at every live item (`<video>`, `<canvas>`). The runs in between are painted once into cached canvases, and the live items are drawn fresh on each `draw()`. So a video with HTML captions on top is three layers: static, live, static.
4. **Staying current without re-walking:**
   - **DOM changes:** a MutationObserver marks only the regions whose area the change touches.
   - **Window scroll:** the cached layers slide along. The area extends ahead in the scroll direction (speed × `scrollAhead` ms), so a fixed target over moving content re-walks every few hundred ms, not every few frames.
   - **Video and canvas:** new video frames (`requestVideoFrameCallback`) and live canvases trigger a redraw, never a re-walk.
   - **CSS animations:** a running animation (`document.getAnimations()`) under a target re-walks that region each frame.
5. **No tainting** (`paint.js`). Images from other origins are re-requested with CORS, and left out if the server refuses. Cross-origin video without CORS is left out and counted (`cap.stats.tainted`). Layers can always be read back and uploaded to WebGL.

## What it paints

- **Boxes:** backgrounds (colour; linear, radial and conic gradients; tiled gradients; `url()` images with size, position and repeat; `background-clip`), elliptical rounded corners, borders (solid, dashed, dotted, per-side colours), outer `box-shadow`.
- **Text:** found line by line through two binary searches over Range rects. Lines whose canvas width differs from the browser's (justified text) are drawn word by word. Handles `text-transform`, `letter-spacing` and the first `text-shadow`.
- **Form controls:** input, textarea and select values, and placeholders.
- **Replaced content:** `<img>`, `<video>` and `<canvas>` with `object-fit` / `object-position` and rounded clips, plus inline `<svg>` (serialised once and cached).
- **iframes and embeds:** marked `iframe`. They can't be read.

- **Also:** `::before` / `::after` (boxes, text, `url()` images; absolutely positioned ones are placed exactly, in-flow ones at the start / end of their element's content), CSS transforms (rotate, scale, skew, translate, and the individual `translate` / `rotate` / `scale` properties: painted in the element's untransformed box under its matrix), `clip-path` basic shapes, `mask-image` gradients and images, `filter` (the canvas filter, or a CPU colour-matrix and blur fallback where the canvas has none: Safari), `mix-blend-mode`, `background-clip: text`, inset shadows, outlines, text decorations, and same-origin iframes (walked in place).

**Not modelled (yet):** 3D transforms (flattened to 2D), `backdrop-filter` inside captures, `drop-shadow()` in the filter fallback, counters in `content`, `border-image`, and the content of cross-origin iframes (impossible).

## Why not WASM

The cost is DOM access: `getBoundingClientRect`, `getComputedStyle` and Range rects. WebAssembly can't touch the DOM. Every call goes through JS glue, so a WASM walker would be *slower*. The pixel work that WASM is good at is better done on the GPU.

## Tests

`capture.html` in the repository root runs the lab with draggable targets. Each target draws its capture back inside itself, so a correct capture is invisible. `?auto=1` runs 26 pixel and behaviour checks; `?report=1` also posts the results to the dev server. All 26 pass in Chrome, Firefox and iOS Safari.
