# Glassparency performance research: closing the gap with Apple's native glass

*December 27, 2026. Based on the code on `main` (engine `library/v2/engine/`, page picture `library/v2/legacy/snapshot.js`) and web research. Nothing here is measured yet. Step 0 below is to measure.*

## 1. Why Apple's glass is cheap and ours is not

Apple's Liquid Glass is a `CABackdropLayer`. It runs **inside the window compositor**, which already holds every pixel behind the glass as a GPU texture. Nothing is copied to the CPU, and nothing is re-photographed when the content changes. Apple's own advice is to group glass in `GlassEffectContainer` so that many shapes share one backdrop sample and one pass, instead of one per element. Third-party write-ups count about three offscreen textures per backdrop layer, so the grouping matters even for Apple.

A web page can't reach the compositor's backdrop, except through `backdrop-filter`, which Safari limits to built-in filters. So Glassparency builds its own copy of the backdrop. Read from the code, these are the steps, roughly from most to least expensive:

| # | Step | Where | Cost driver |
|---|---|---|---|
| A | **Page picture** (removed: replaced by our own capture engine, `library/v2/capture/`): the DOM was cloned, serialised to SVG `foreignObject`, decoded and drawn into a canvas | `snapshot.js` (deleted) | Main-thread work of tens to hundreds of ms on big pages. It runs again after DOM changes, resizes and theme changes |
| B | **Per glass, per drawn frame: 2D compose of "what's behind me"** (`drawBehind` into a 2D `back` canvas) | `attachGlass.js:363`, `pagePicture.js` | CPU or 2D-canvas copy of a region of the picture, plus the backdrop pass |
| C | **Per glass, per frame: upload that canvas** (`texSubImage2D`) **and `generateMipmap`** | `engine.ts:3559-3573` (`upload`) | Canvas→texture upload. A WebKit report measured about 36 ms for a 2048² `texSubImage2D` on an iPad. Mip generation adds about 33% more bandwidth |
| D | **Shared GL canvas → each element's own 2D canvas** (`v.ctx.drawImage(glCanvas, …)`) | `engine.ts:3640-3666` | WebGL→2D copy. Firefox does this through a **CPU readback** (open bug 1163426). Safari's path has also been reported slow |
| E | Shader cost: SDF shape, refraction, mip-LOD blur, rim, ring, supersampling (`ss > 1`) | `FRAGMENT` | Mostly fine, except supersampling multiplies fill rate by ss² |

Apple pays only for E. We pay for A to D, and B to D are paid **again for every glass on every frame it moves**. That is where the gap is.

## 2. Recommendations, ranked by impact ÷ effort

### Step 0: Measure before changing anything (1–2 days)
- Add a perf HUD to `devtools.js`: per-frame JS time for each phase (B, C, D), snapshot duration (already in `stats.lastSnapshotMs`), and GPU time through `EXT_disjoint_timer_query_webgl2`, which Chrome desktop has but Safari doesn't.
- Write a fixed benchmark page: 10 / 30 / 60 glasses, a scroll test and a drag test. Run it on a reference device matrix: iPhone 12 and 15, a mid-range Android, an M1 Mac, a Windows iGPU laptop, and Linux with Mesa. The release check is a p95 frame time under 8 ms on desktop and under 16 ms on the iPhone 12.
- This tells us which of B, C or D dominates on each browser. The ranking below is a strong prior from reading the code, but it isn't measured.

### Tier 1: Eliminate per-frame CPU↔GPU copies (largest win; affects every platform)

**1. Upload the page picture once and sample it in the shader (removes B and C from the frame loop).**
Each time a new page picture arrives, upload it **once** into one GPU texture, generate mipmaps once, and apply the material grades in a one-time GPU pass instead of on the CPU. Each glass then samples that shared texture with a uniform offset: `uv = (glassPos + scrollDelta − picture.origin) / picture.size`. The code already tracks the scroll offset of the picture for this purpose. A moving or animating glass then uploads **nothing** per frame and changes only uniforms. This is the same model as Apple's shared backdrop sample, and it's what `GlassEffectContainer` does natively.
- Pictures are capped at 8192 px. Tile them into 2 to 4 textures (2048–4096²) when the device's `MAX_TEXTURE_SIZE` or memory needs it.
- Frost blur over large radii: build the blur pyramid on the GPU, once per picture (see #6), not per glass.
- Keep `drawBehind` only for the backdrop pass (`global.backgroundImage`). Upload it as its own texture too.

**2. Stop copying the GL canvas into each element's 2D canvas (removes D).**
There are three options. Try them in this order and measure each:
1. **`OffscreenCanvas` + `bitmaprenderer`**: render each view, then `view.getContext('bitmaprenderer').transferFromImageBitmap(off.transferToImageBitmap())`. This is a zero-copy GPU handoff in Chromium and WebKit. Firefox still copies (bug 1788206), but the copy stays on the GPU, which is better than the readback we have now. It needs one OffscreenCanvas per size bucket, which the code already has in the `LAYER_SIZES` cache pattern.
2. **A few real WebGL canvases**: give the most expensive or most animated glasses (tab bar, sheet, dragged knob) their own WebGL context. Browsers cap active contexts at about 16, so the rest stay on the shared path. Contexts can share programs only by recompiling, so cache compiled program binaries and use `KHR_parallel_shader_compile` so a new context doesn't stall.
3. **One full-viewport overlay canvas** (`position: fixed; pointer-events: none`) that draws every glass in **one draw call**, as instanced quads with per-instance uniforms in a UBO. This is the fastest option and matches the batching inside a `GlassEffectContainer`. The catch is z-order: the overlay is either above or below all the page content, so it suits glass whose label is drawn by the engine or lifted above it, like nav bars, tab bars and docks. Offer it as an opt-in "overlay" mode for top-layer bars.

**3. Keep the overlay in sync with scrolling.**
A canvas positioned by JS lags the compositor's scroll by one frame, which shows up as a sliver gap on fast flings. Lusion's open-source technique ("WebGL-Scroll-Sync") avoids it: put the canvas in the scroll flow (`position: absolute`, translated by the scroll offset) so the compositor moves it, and apply only the remaining offset in the shader. For bars pinned to the viewport, `position: fixed` doesn't lag, because only the content under them moves, and #1 handles that through a uniform.

### Tier 2: Make the page picture cheap and rare

**4. Use native HTML-in-Canvas on Chromium (Chrome and Edge 157+, shipped November 3, 2026).**
`<canvas content="drawable">` with `drawable` children, then `texElementSubImage2D()` or `drawElementImageToTexture()` (WebGPU), lets the browser rasterise live DOM straight into a GPU texture. That replaces the page picture on Chromium, which covers most desktop and Android users. It's live, and it renders text, shadows, `::before`/`::after` and conic gradients properly. It also makes the 1.5.3-era `backdrop-filter: url(#svg)` "live" path (`live.js`) unnecessary for new work. Firefox and Safari don't have it yet, so feature-detect it and keep our capture engine as the fallback.
- Constraint: the content has to live inside the canvas subtree, so this works best for glass the library owns (sheets, menus, its own scroll views). For arbitrary host pages it can replace capture only where the page opts in. Prototype before committing to it.

**5. Make page captures smaller and move work off the main thread.** (Done differently: our capture engine captures only what is behind each glass.)
- **Dirty-rect captures**: let the MutationObserver record *which* subtree changed and capture only the union rect of that subtree's intersection with the glass areas. Patch it into the GPU texture with `texSubImage2D`. The engine already supports partial uploads (`part`).
- Decode with `createImageBitmap(blob)`, which decodes off-thread in all three engines, instead of `<img>` decode plus `drawImage`. Upload the ImageBitmap directly.
- Snapshot at **0.5–1× DPR**. The glass shows it refracted and mostly blurred. Only the sharp centre of a clear lens needs full resolution, and the rim never does. Nothing past 1× is needed on phones; 2.0.1 already does this.
- Keep "never mid-scroll". Use `requestIdleCallback` (Safari 18+ has it behind a flag, so use `setTimeout` as the fallback) and `scheduler.yield()` (Chromium) to break up the clone walk.

### Tier 3: GPU-side efficiency (matters on phones and integrated GPUs)

**6. Replace per-glass mip blur with a once-per-picture Dual-Kawase pyramid.**
Arm's SIGGRAPH 2015 work shows the downsample/upsample "dual filter" beating Gaussian blur by a wide margin on mobile GPUs at a fraction of the bandwidth. A 2026 study found plain mipmaps about 10% faster still on a Dimensity 8300. Either way, the win comes from computing the pyramid **once per page picture** (#1) and letting each glass pick its level per pixel, as `lod` already does. Stopping per-frame `generateMipmap` calls is the part that matters.

**7. Adapt the render scale on the fly, as AAA games do.**
- Cap the frost and blur passes at 0.5× resolution, since blurred content doesn't need more.
- Turn supersampling (`ss`) off on DPR ≥ 2 screens. The display already oversamples, and ss² fill rate is the largest shader cost.
- A dynamic resolution governor: keep an exponential moving average of frame time, step down `frameScale()` when p95 exceeds budget, and step back up slowly. The engine already has `frameScale()` and the old `quality.js`. Feed them measured frame times.

**8. Scissor and batch more.**
`shownOf` scissors already. Also sort glasses by program and textures to cut state changes, and pack uniforms into one UBO per view (`set(...)` currently makes many `uniform*` calls per view per frame).

**9. Shader hygiene for tile-based GPUs (Apple, Mali, Adreno).**
Use `mediump` wherever precision allows, especially colour maths on Apple GPUs. Avoid dependent texture reads in loops. Start each frame with `gl.clear` or `invalidateFramebuffer` on offscreen FBOs so tile GPUs don't reload old contents. Keep `antialias: false` (already set).

### Tier 4: Platform-specific correctness that users experience as speed

| Platform | Finding | Action |
|---|---|---|
| **iOS / iPadOS Safari** | rAF is capped at 60 fps, even on ProMotion, and **drops to 30 fps in Low Power Mode**, which is intentional (WebKit bug 173434). WKWebView apps never get 120 Hz | Make every spring **time-based** (dt), never per-frame. Accept 30 fps in Low Power Mode and degrade gracefully. Don't fight it |
| **iOS Safari** | Canvas→texture upload is the slow path, measured at about 36 ms for 2048² on an iPad 9 | Tier 1 #1 matters most here |
| **Safari (all)** | `backdrop-filter: url(#svg)` doesn't work (WebKit bug 245510). Patches were posted in 2026 but haven't landed | Keep WebGL as the Safari path. Detect support so `live.js` can switch on when it ships |
| **Firefox (all OS)** | WebGL→2D `drawImage` reads back on the CPU (bug 1163426). WebGPU on Linux is Nightly only | Tier 1 #2 is essential for Firefox. Firefox allows about 300 contexts, so option 2 (several contexts) is cheap there |
| **Linux** | Chrome is removing its SwiftShader software fallback. Firefox refuses `failIfMajorPerformanceCaveat` contexts without hardware compositing | Create the context with `failIfMajorPerformanceCaveat: true`. On failure, go straight to the CSS fallback instead of rendering glass on the CPU |
| **Windows** | ANGLE→D3D11 handles WebGL2 well; integrated GPUs are fill-rate bound | Tier 3 #7 (resolution governor) |
| **All** | `prefers-reduced-transparency` (Chromium; check support in Safari and Firefox), `prefers-reduced-motion`, Battery API, and the Compute Pressure API (Chromium only, CPU only) | Feed these into the quality governor. Reduced transparency should switch to the CSS fallback, as Apple does |

### Tier 5: WebGPU backend (strategic, later)
WebGPU now ships in Chrome and Edge, Safari 26 (iOS, iPadOS, macOS Tahoe, visionOS), and Firefox 141+ on Windows and 145+/147 on macOS. Firefox on Linux is still Nightly only. It's the API closest to Metal: compute shaders build the blur pyramid in one dispatch, there are bind groups instead of per-call uniform churn, and `drawElementImageToTexture` pairs with HTML-in-Canvas. It doesn't fix the backdrop problem on its own, though. Do Tier 1 in WebGL2 first, then port the shader behind the same `GlassEngine` interface, with WebGL2 as the fallback.

## 3. Suggested roadmap

1. **2.1.x**: Step 0 HUD and benchmark page. Tier 1 #1 (picture uploaded once, sampled with offsets). Time-based springs. `failIfMajorPerformanceCaveat`.
2. **2.2**: Tier 1 #2 (bitmaprenderer handoff, contexts for hot glass, opt-in overlay mode). Tier 3 #6 and #7.
3. **2.3**: HTML-in-Canvas path on Chromium. Dirty-rect captures (done: the capture engine re-walks only the regions a change touches).
4. **3.0**: WebGPU backend.

The goal "as fast as Apple's" is realistic for the *frame loop*, where only the shader remains, but not for *capture*. Apple never photographs the page. We have to, except where HTML-in-Canvas exists. The target, then, is **zero per-frame copies** and **rare, small, off-thread captures**.

## Sources
- [Adopting Liquid Glass: experiences and pitfalls](https://juniperphoton.substack.com/p/adopting-liquid-glass-experiences) · [GlassEffectContainer docs](https://developer.apple.com/documentation/swiftui/glasseffectcontainer.md) · [WWDC25 SwiftUI group lab summary](https://developer.apple.com/forums/thread/791081) · [WWDC25 session 323](https://developer.apple.com/videos/play/wwdc2025/323/)
- [HTML-in-Canvas in Chrome 157 (Chrome for Developers)](https://developer.chrome.com/blog/html-in-canvas) · [InfoQ coverage](https://www.infoq.com/news/2026/12/chrome-html-in-canvas/)
- [WebKit bug 245510: backdrop-filter url()](https://bugs.webkit.org/show_bug.cgi?id=245510) · [svgwg #1142: interoperable backdrop refraction](https://github.com/w3c/svgwg/issues/1142) · [Aave: Building Glass for the Web](https://aave.com/design/building-glass-for-the-web) · [Frontend Masters: Liquid Glass on the Web](https://frontendmasters.com/blog/liquid-glass-on-the-web/)
- [Firefox bug 1163426: WebGL→2D drawImage readback](https://bugzilla.mozilla.org/show_bug.cgi?id=1163426) · [Firefox bug 1788206: transferToImageBitmap copy](https://bugzilla.mozilla.org/show_bug.cgi?id=1788206) · [WebKit bug 177132: WebGL canvas drawImage slow](https://bugs.webkit.org/show_bug.cgi?id=177132) · [WebKit bug 260460: texSubImage2D cost on iPad](https://bugs.webkit.org/show_bug.cgi?id=260460) · [WebKit bug 294602: canvas→GPU upload slow in Safari 26](https://bugs.webkit.org/show_bug.cgi?id=294602)
- [WebKit bug 173434: 120 Hz rAF / Low Power Mode](https://bugs.webkit.org/show_bug.cgi?id=173434) · [Motion: when browsers throttle rAF](https://motion.dev/blog/when-browsers-throttle-requestanimationframe)
- [web.dev: OffscreenCanvas](https://web.dev/articles/offscreen-canvas) · [WebKit bug 183720: OffscreenCanvas WebGL](https://bugs.webkit.org/show_bug.cgi?id=183720)
- [Lusion WebGL-Scroll-Sync](https://github.com/lusionltd/WebGL-Scroll-Sync) · [three.js: multiple scenes](https://threejs.org/manual/en/multiple-scenes)
- [Arm SIGGRAPH 2015 dual filter notes](https://community.arm.com:443/cfs-file/__key/communityserver-blogs-components-weblogfiles/00-00-00-20-66/siggraph2015_2D00_mmg_2D00_marius_2D00_notes.pdf) · [Dual Kawase explained](https://blog.frost.kiwi/dual-kawase/) · [Intel: fast GPU blur algorithms](https://intel.com/content/www/us/en/developer/articles/technical/an-investigation-of-fast-real-time-gpu-based-image-blur-algorithms.html) · [2026 mobile bloom study](https://etasr.com/index.php/ETASR/article/download/19101/6940)
- [WebGPU implementation status](https://github.com/gpuweb/gpuweb/wiki/Implementation-Status) · [web.dev: WebGPU in major browsers](https://web.dev/blog/webgpu-supported-major-browsers)
- [Chromium: Intent to Remove SwiftShader fallback](https://groups.google.com/a/chromium.org/g/blink-dev/c/yhFguWS_3pM) · [Firefox bug 1678652](https://bugzilla.mozilla.org/show_bug.cgi?id=1678652)
- [MDN: Compute Pressure API](https://developer.mozilla.org/docs/Web/API/Compute_Pressure_API)
