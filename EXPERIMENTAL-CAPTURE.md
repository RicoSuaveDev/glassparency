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

## 6. Experiments 2–4 (December 27, 2026)

### Capture engine: rendering gaps filled
New: `::before` / `::after`, CSS transforms (rotate / scale / skew and the individual `translate` / `rotate` / `scale` properties, painted exactly under the element's matrix), `clip-path` shapes, `mask-image`, `filter` (canvas filter, CPU fallback for Safari, whose canvas ignores `ctx.filter`), `mix-blend-mode`, `background-clip: text`, inset shadows, outlines, text decorations and same-origin iframes. Lab: **26 checks, 26/26 on Chrome, Firefox and iOS Safari.**

### Material grades on the GPU (engine GP2 change 15), on by default
The glass shader's `backdrop()` applies the grade (grey curve from a 256×1 texture, chroma gain, ceiling) to every read of the page picture. The result has the same pixels as the CPU grade: the mean colour of every graded glass is within 1/255. After a DOM change, the CPU does no `getImageData` calls, against 3 before. The tab bar's lifted lens keeps the CPU grade (it paints other glass under itself). `setGlassGradeMode('cpu')` restores 2.0's behaviour.

### Video and canvas straight to the GPU (engine GP2 change 16), on by default with the capture engine
A `<video>` / `<canvas>` behind glass, and the static capture layers above it, are handed to the engine as texture sources and composited over the static backdrop on the GPU. A video frame only re-composites: no 2D repaint and no backdrop re-upload. Results with 12 glasses over a playing video:

| | engine ms/frame (avg / p95) | fps | dropped frames |
|---|---|---|---|
| Chrome GPU | **1.49 / 2.4** | 60 | 0% |
| Chrome CPU | 2.11 / 3.7 | 60 | 0% |
| Firefox GPU | 25.8 / 28 | **70** | **2.5%** |
| Firefox CPU | 29.1 / 32 | 48.5 | 48% |

### Per-glass canvas copies (engine GP2 change 17)
The engine can render on an `OffscreenCanvas` sized to each glass and hand the frame over (`transferToImageBitmap` → `bitmaprenderer`) instead of `drawImage` into a 2D canvas. Glass is drawn grouped by size so the offscreen canvas resizes as little as possible. The handoff isn't a win everywhere:

| | copy | handoff |
|---|---|---|
| Firefox (headless), engine ms scroll / move / video | 23.1 / 23.7 / 23.9 | **17.5 / 18.7 / 19.5** (scroll 43 → 54 fps) |
| Chrome (headless), scroll / move / video | **0.8 / 2.8 / 1.8** | 7.3 / 8.5 / 8.9 |
| iOS Safari (simulator), scroll / move / video | **15.6 / 15.2 / 4.7** | 21.9 / 20.9 / 15.9 (and a dark artifact on some lenses) |

Chrome's and Safari's `drawImage` from a WebGL canvas is already a GPU blit, and the handoff makes them allocate a new drawing buffer for every glass. So the default (`'auto'`) hands frames over **only on Firefox**. `setGlassPresentMode('bitmap' | 'copy')` overrides it; the bench takes `?present=`.

**Firefox caveat:** headless Firefox composites in software ("SWGL"), and even with the handoff about 15 ms of every frame goes into presenting. That may be a headless artefact, but it's not yet measured in a windowed Firefox with hardware WebRender. Next options: one shared overlay canvas for all glass in Firefox (one present per frame instead of one per glass), or a measurement in a real Firefox window first.

## 7. The capture engine is the default backdrop (December 27, 2026)

`setGlassCaptureEngine` now defaults to `'walker'`; `'snapshot'` (snapDOM) is opt-in, and a capture-engine error switches the page to it by itself, with one warning. With the walker, snapDOM is never loaded and page pictures are never started. The auto text colour (`drawUnder`) samples through the engine, including the rendered glass, as 2.0's picture did, so labels keep their colours. `onPicture` fires when a region is walked again, and `invalidate()` re-walks. The demo site and bench take `?capture=snapshot` for comparison.

Checked: the demo home page, controls, Playground menu and alert (Chrome, iOS Safari), lab 26/26, and the package build with its smoke tests. Bench in Chrome (in-app browser, 12 glasses, engine ms/frame avg / p95):

| scenario | capture engine | snapDOM |
|---|---|---|
| scroll | 2.06 / 8.5 | 1.66 / 2.9 |
| move | 3.58 / 5.8 | 2.76 / 3.3, plus 3 pictures × 30 ms on the main thread |
| churn | 2.6 / 2.8 | 2.97 / 3.4, plus 6 pictures × 28 ms |
| video | 2.48, live | not live |

In headless Firefox (software rendering) the two are about level per frame (scroll 11.9 vs 11.7 ms, move 17.5 vs 16.3 ms), the capture engine never pauses for pictures (churn 0.65 vs 4.38 ms, 8 pictures × 27 ms), and video plays live. The scroll p95 in Chrome (8.5 ms) comes from re-walks when glass reaches the edge of its captured area; spreading those over frames is the next tuning step.

## 8. Sliding backdrops: iOS ran at a few frames a second (December 27, 2026)

On an iPhone 14 Pro the glass felt like 2 fps while it was smooth on desktop. The HUD showed why: every glass that moved, or that had the page scroll under it, painted its backdrop again and re-uploaded it as a texture **at the screen's density (3x)**, on every frame: 484 MB in a 3 s scroll on the simulator, about 16 ms of uploads per frame. A desktop at 1-2x with a fast GPU hides that; a phone does not. `requestGlassRender()` (the hero lens's drag) told every glass on the page to repaint, so all of them did, every frame.

Engine GP2 change 18, **a backdrop that slides** (`refraction.slide`):

- The painter says what the backdrop shows wherever the glass is (a key), what it is fixed to (the page, the window, both) and its density. The engine paints it with a margin round the canvas, wider on the side the glass is heading (16 px + 160 ms of travel, at most 320 px), and while the glass or the page moves within that margin it only changes where the shader reads in the texture (`uBackRect`). Nothing is painted or uploaded.
- **Split** backdrops: the page's content (it scrolls) and the background fixed to the window (`global.backgroundImage`, a theme, fixed `[data-glass-backdrop]` elements) are two textures, each sliding its own way, composited in `backdrop()` (`uBackWin`, unit 10). An **opaque** region (solid boxes cover the captured area, checked on an 8 px grid) needs no window texture at all.
- The texture is painted at the capture's density (2x at most, in half-pixel steps) instead of the screen's.
- Live video (GPU layers): the static base slides; the compositor cuts it to the canvas.
- Glass on glass (legacy bridge `under`): keyed by the parent glass's drawn-frame count (`GlassEngine.drawn`). A press's CSS scale is in the key in 0.25 % steps; the engine is told the canvas's unscaled origin.
- A capture region is walked again at once, wider, when a slide's margin reaches past what it captured (`region.need`).
- Repeated repaints that a margin can't help (a key that changes every frame, a scroll over mixed content) are painted without one.

iPhone simulator (bench.html, n=12, before → after): scroll 484 → 216 MB uploaded, 38 → 50 fps; move 376 → 40 MB, 58 → 60 fps; the showcase's lens drag 178 → 8 uploads, engine 8.7 → 2.2 ms per frame. Capture lab 26/26 in Chrome, Firefox and iOS Safari.

Left: a hitch when many glass come into view at once (each is walked and painted for the first time on the same frame); the scroll scenario still repaints about 1 frame in 10 per glass.

## 9. The glass froze on iOS while scrolling: scroll events (December 27, 2026)

After section 8 the user's iPhone recording still showed the tab bar's backdrop "1-2 frames behind". Measured from the recording (60 fps, the tab bar tracked frame by frame, the photo inside it compared with the unobstructed photo): the picture inside the glass **froze and rode along with the bar for 4-5 frames, then jumped**. Measured on the iPhone simulator during a flick: the page moved on 64 animation frames, **30 scroll events** came, **44 moving frames had none**. The engine redrew only when a scroll event woke it.

Audit of everything between a scroll and a pixel: the 1.5 quality governor (legacy/quality.js) is not used by the 2.0 engine; REPAINT_EVERY (120 ms) applies only when nothing but the pointer light moved; the rim-mirror timers (AROUND_EVERY 400 ms, AROUND_WAIT 2 s) never run (no glass sets GlassLens.reflection); the glass canvas is drawn at 2x at most (shownDpr); nothing else depends on the device.

- **GP2 change 19, scroll watch:** once a scroll is heard, the window's scroll position and every box heard scrolling are read on each frame; any that moved repaints the glass; the watch ends 8 still frames later.
- **GP2 change 20, image backdrops on the GPU:** when the background pass is images (global.backgroundImage, [data-glass-backdrop] <img> / <video> / <canvas> or CSS background pictures and colours), the window's half of a split backdrop is those images as layers: each uploaded once (a video per frame), placed and clipped on the GPU on every frame (`refraction.slide().winLayers`, composited into the window texture). The showcase tiles' photo is fixed to the window but clipped to a tile that scrolls: before, the window texture was painted and uploaded on every scroll frame (416 uploads in a 3 s flick); now none.
- The tab bar's selection pill (it paints the bar's glass under it) says what it draws (`under.key`, the bar canvas's `glassFrames`), so it repaints at the capture's density.

iPhone simulator, showcase flick (3 s): engine frames 65 → 151 (every frame the page moves), engine 11 → 3.8 ms per frame (median 1 ms), window uploads 416 → 0. bench.html scroll: 54 fps, 163 engine frames in 3 s (was 119). Capture lab 26/26 in Chrome, Firefox and iOS Safari.

Left: what iOS itself adds (the page scrolls on another thread; the glass is drawn from the scroll position the page last reported), and the hitch when many glass come into view at once.

