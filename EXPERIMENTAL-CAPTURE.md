# Live backdrops: options for refracting video and the live page

*Branch `experimental`, December 27, 2026. Research only: nothing here is built yet.*

The question has two parts:
1. Can we take over the browser's own renderer, so that whatever it paints (video included) becomes the glass's background?
2. Failing that, should we build our own capture engine that captures only what sits behind each glass, and uses the best source for each kind of content (HTML, image, video)?

## 1. Taking over the browser's renderer

No browser gives a page the composited pixels behind an element. That would let any page read cross-origin iframes, visited-link colours and DRM video, so every route below is limited, gated or tied to one engine.

| Route | What it gives | Where | Problem |
|---|---|---|---|
| **Element Capture** (`getDisplayMedia({preferCurrentTab})` + `RestrictionTarget.fromElement(content)` + `track.restrictTo()`) | A live video stream of an element subtree **exactly as the browser painted it**: video, CSS, iframes, everything. If the page content sits in one container and the glass sits outside it, the stream is a clean backdrop with no feedback loop | Chrome 132+ desktop only | **Asks the user for screen-share permission every session** and shows a "sharing this tab" banner. Adds 1–2 frames of latency. A library can't ship this as the default |
| **HTML-in-Canvas** (`<canvas content="drawable">`, `texElementSubImage2D`) | The browser rasterises live DOM straight into a GPU texture | Chrome / Edge 157+ | The content has to live *inside* the canvas, so it doesn't work on arbitrary host pages. Cross-origin content is kept out. Not in Safari or Firefox |
| **`backdrop-filter: url(#svg)`** (our old `live.js`) | Truly live refraction by the compositor, video included | Chromium only | Safari ignores it (WebKit bug 245510; patches posted, not landed). Limited to what SVG filters can do |
| **`-moz-element(#content)`** as the glass's background, with an SVG `filter` | A live, painted copy of any element, video included | **Firefox only** (since Firefox 4; never standardised) | Firefox only. We would rebuild the shading as SVG filters |

**Conclusion:** taking over the renderer is possible in Chromium (two ways, one needing permission) and in Firefox (`-moz-element`), but **there is no route at all in Safari**. Safari is the platform we're imitating, and on iOS every browser uses Safari's engine. So we need our own engine either way. The routes above are useful as per-browser fast paths and as a test reference, not as the foundation.

## 2. Our own capture engine: most of it already exists

The idea (find what's behind each glass, capture only that region, and use the best source for each kind of content) is the right one, and a lot of it is already in the codebase:

| Piece of the idea | Already in the code |
|---|---|
| A DOM walker that paints a subtree into a canvas | `engine/dom-snapshot.ts` `drawDom()`: backgrounds, borders, text, SVG, images, **video with object-fit**, canvases, backdrop blur, masks, CSS paint order |
| Capturing **only a region** | `drawDom(..., { region })`. `drawAround()` already uses it for each rim's surroundings |
| Video / image / canvas drawn live behind the glass | `[data-glass-backdrop]` in `pagePicture.js`: drawn from the live element every frame while a video plays |
| Exact x, y, width and height of each glass | Each `GlassLens` (measured every frame it moves) |

What's missing is what would make it automatic and fast:

1. **Automatic source detection** (replacing the opt-in `data-glass-backdrop`). For each glass, list the elements that paint under its rect, in paint order, and classify each one: `video`, `img`/CSS image, `canvas`, or HTML. Keep the list current with IntersectionObserver and MutationObserver, so the walk happens when the page changes, not every frame.
2. **Sources, not captures.** Each distinct thing behind any glass becomes **one GPU texture with a page-space transform**, shared by every glass:
   - **Video:** `texImage2D(video)` **once per decoded video frame** (`requestVideoFrameCallback`: Safari 15.4+, Firefox 132+, Chrome), whatever the number of glasses. On WebGPU, `importExternalTexture` can avoid the copy (Chrome; iOS 26 reports bugs).
   - **Image:** uploaded once. Each glass samples it through the element's object-fit/position transform, so moving or scrolling costs nothing.
   - **Canvas:** uploaded when it changes.
   - **HTML:** a `drawDom` region capture, cached, and re-captured only when that subtree changes.
3. **Layer the sources on the GPU.** A glass over a video with captions on top samples video (bottom), then captured HTML with transparency (captions), back to front, in the shader. Nothing passes through a 2D canvas. This also delivers Tier 1 #1 of PERFORMANCE-RESEARCH.md: no per-frame CPU copies.

**"Thousands of captures":** video and images don't need capturing. They're GPU sources, so video refraction becomes cheap, at one upload per video frame. HTML capture can't run thousands of times a second. Each walk reads computed styles and needs a clean layout. The fix is to make it rare and small: region-only, cached, re-captured only on a real DOM change. Timed captures that change nothing can go.

### Hard limits (any approach except the browser's own)
- **Cross-origin video or images without CORS** can't be read by WebGL (SecurityError). They need `crossorigin` plus the server's CORS header. Otherwise we fall back.
- **Cross-origin iframes** (YouTube and Vimeo embeds, maps, ads) **can't be read by any script**. Only Element Capture (with permission) or Chromium's `backdrop-filter` sees them. For these, the glass falls back to CSS `backdrop-filter: blur()`, which every browser composites live, video included. It frosts but doesn't bend.
- **DRM video** (EME: Netflix-style streams) is protected from reads. Assume it can't be refracted and use the same CSS frost fallback (to verify).

## 3. Options

| | Option | Safari / iOS | Video | Effort | Verdict |
|---|---|---|---|---|---|
| **A** | **Source-aware backdrops** (section 2): automatic detection, shared GPU textures per source, region HTML captures | ✅ | ✅ live (same-origin or CORS) | Medium–large, built on existing code | **Recommended core** |
| B | Per-browser live fast paths: Chromium `backdrop-filter: url()` / HTML-in-Canvas, Firefox `-moz-element` | ❌ | ✅ live, including iframes (Chromium) | Medium; three code paths | Add later, per browser, where it measures faster than A |
| C | Element Capture "renderer hijack" | ❌ | ✅ everything | Small | **Dev tool only**: a pixel-exact reference to test A against, and an opt-in kiosk/demo mode |
| D | Whole-page snapDOM (today) | ✅ | only with `data-glass-backdrop` | — | What A replaces |

## 4. Proposed experiments (each one measured with bench.html)

1. **E1: video scenario in the bench.** Add a `<video>` fed by `canvas.captureStream()`, so the clip is generated locally, needs no CORS and is the same on every device. This gives the baseline of today's `data-glass-backdrop` path.
2. **E2: shared video source.** One video texture updated per `requestVideoFrameCallback`, sampled by all glasses, in place of a per-glass 2D-canvas repaint. Target: video cost that doesn't grow with the number of glasses.
3. **E3: automatic source detection.** Classify what's under each glass and turn video, image and canvas into sources without the attribute.
4. **E4: region HTML captures.** `drawDom` per glass region (cached) against snapDOM's whole-area picture: time, fidelity and memory.
5. **E5: Element Capture reference** (Chrome): a dev page that compares our backdrop with the real painted pixels (pixel diff), so fidelity is measured, not eyeballed.
6. **E6: Firefox `-moz-element` probe.** Find out whether it's fast enough to be Firefox's live path.

## Sources
- [Chrome: Element Capture](https://developer.chrome.com/docs/web-platform/element-capture) · [MDN: Element and Region Capture](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Capture_API/Element_Region_Capture) · [MDN: restrictTo()](https://developer.mozilla.org/en-US/docs/Web/API/BrowserCaptureMediaStreamTrack/restrictTo)
- [HTML-in-Canvas in Chrome 157](https://developer.chrome.com/blog/html-in-canvas)
- [WebKit bug 245510: backdrop-filter url()](https://bugs.webkit.org/show_bug.cgi?id=245510)
- [caniuse: CSS element()](https://caniuse.com/css-element-function) · [MDN: element()](https://developer.mozilla.org/en/CSS/element) · [Firefox bug 707106](https://bugzilla.mozilla.org/show_bug.cgi?id=707106)
- [web-features: requestVideoFrameCallback](https://web-platform-dx.github.io/web-features-explorer/features/request-video-frame-callback) · [caniuse: importExternalTexture](https://caniuse.com/mdn-api_gpudevice_importexternaltexture) · [tfjs #8733: iOS 26 importExternalTexture issue](https://github.com/tensorflow/tfjs/issues/8733)
- [Chromium: cross-domain images in WebGL](https://blog.chromium.org/2011/07/using-cross-domain-images-in-webgl-and.html) · [WebKit bug 135379: cross-origin video in WebGL](https://bugs.webkit.org/show_bug.cgi?id=135379)

## 5. Experiment 1 results: selective DOM capture (December 27, 2026)

Built: `library/v2/capture/` (standalone; see its README), the test lab `capture.html`, and an opt-in switch in Glassparency: `setGlassCaptureEngine('walker')` (bench: `?capture=walker`).

**Correctness:** 13/13 lab checks on Chrome 156 (headless and in-app), Firefox 158 (headless) and iOS 27.3 Safari (simulator). The checks cover:
- solid colour, z-index order, opacity and shadow DOM
- gradients and text
- an `<img>` (detected as `direct image`)
- a live `<video>` with HTML captions on top (three layers; frames keep arriving)
- a live `<canvas>`
- scrolling, and a CSS animation (matches the live computed colour)

**Selectivity:** a 120×70 area walks 22 styled elements into 2 display items. The whole window is 34–37 styled into 24–28 items.

**Speed: bench.html, 12 glasses, engine ms per frame (avg / p95).** M5 Mac; Chrome headless at 60 Hz, Firefox headless at 72 Hz.

| scenario | Chrome snapDOM | Chrome walker | Firefox snapDOM | Firefox walker |
|---|---|---|---|---|
| churn (DOM changes under glass) | 3.90 / 21.0 (8 pictures × 15 ms) | **0.97 / 1.2** | 8.58 / 38 (8 × 23 ms) | **0.88 / 2.0** |
| scroll | **0.74 / 1.0** | 1.46 / 16.7 | **21.8 / 26** | 27.5 / 39 |
| move | **1.64 / 2.8** | 2.39 / 4.9 | **27.8 / 32** | 28.5 / 37 |
| springs / idle | same | same | same | same |

**Findings**
- **DOM changes:** the walker is 4–10× cheaper on average and 17–19× better at p95. It never stalls a frame on a page picture.
- **Scrolling:** worse, because of the **material grade**. Graded glass (the tab-bar colour curve) is recoloured on the CPU with `getImageData` after every re-walk, about 2 ms per glass. Ungraded glass paints in about 0.1 ms. Next fix: apply the grade in the glass shader, on the GPU, for both engines.
- **Firefox:** both engines spend about 22–28 ms per frame when glass moves or the page scrolls. That's the WebGL→2D canvas copy Firefox does through the CPU (bug 1163426), not capture. It confirms Tier 1 #2 of PERFORMANCE-RESEARCH.md: remove the per-element canvas copy.
- **Scroll re-walks:** walking ahead in the scroll direction cut re-walks from 40 to 16 per 120 scrolled frames. Each walk for all 12 glasses takes about 1 ms.

**Next:** grade on the GPU; spread re-walks over several frames when many glasses run out of captured area at once; `::before` / `::after`; same-origin iframes; then hand video and image sources straight to the GPU (region.direct) instead of through the 2D layers.
