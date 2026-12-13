# Changelog

All notable changes to `@brainwires/react-skia-pack` are documented here. The project follows
[Semantic Versioning](https://semver.org/).

## 2.0.0

A production-readiness release: correct packaging for every module system and for React Server
Components, CanvasKit 0.42, a rendering core that survives many canvases and lost GPU contexts, a
large set of leak and edge-case crash fixes, accessible widgets, and an automated test suite.

**Upgrading from 1.x:** see [MIGRATION.md](./MIGRATION.md). In short: re-copy the WASM files with
`npx react-skia-pack copy-wasm`, render everything inside `<SkiaProvider>`, and move custom path code
to `PathBuilder`.

### Breaking changes

- **CanvasKit 0.42.** The bundled runtime (`public/wasm/canvaskit/`) and the optional
  `canvaskit-wasm` peer range move from 0.40 to `^0.42.0`. `Path` is immutable in 0.42; path
  construction now goes through `PathBuilder`.
- **Primitives:** `createPath`, `moveTo`, `lineTo`, `quadTo`, `cubicTo` and `closePath` now take and
  return a `PathBuilder`; `transformPath` takes `ck` as its first argument. The other generators keep
  their signatures and still return a `Path` the caller must `delete()`.
- **No `postinstall` script.** Installing the package no longer writes into your project. Copy the
  WASM files explicitly with the new `react-skia-pack copy-wasm [destDir]` CLI.
- **`<SkiaProvider>` is required.** `useSkia()`, `useCanvasKit()`, `useTypeface()` and every
  canvas, chart and widget throw a clear error outside a provider instead of silently drawing
  nothing.
- **`SkiaCanvas` renders `role="img"`** by default (pass an `aria-label`, or override the role).
- **`SkiaInteractiveCanvas` `ref.redraw()` is coalesced** to the next animation frame instead of
  drawing synchronously.
- **Node.js >= 20** is required to install and build (was >= 18).
- **Default font is now Inter.** Canvas text used CanvasKit's embedded monospace font; it is now
  drawn with the bundled Inter Regular (SIL OFL 1.1), served from `${wasmPath}Inter-Regular.ttf`
  and copied there by `react-skia-pack copy-wasm`. Text metrics change, so layouts may shift.
- **Animation hooks moved to the package root.** `useAnimation`, `useSpring` and
  `useAnimationLoop` are no longer exported from `./utils` (which is now React-free).
- **`SkiaAudioPlayer` no longer sets `crossOrigin="anonymous"`** on its `<audio>` element. Sources
  without CORS headers now play instead of failing to load; for a cross-origin source served with
  CORS, pass `crossOrigin="anonymous"` to keep the waveform / spectrum visualization.
- **`SkiaRangeSlider` markup:** the outer element is a `role="group"` containing two
  `role="slider"` thumbs (`aria-label` "Minimum" / "Maximum" by default), instead of a single
  `role="slider"` element for both values. Update tests and selectors that relied on the old role.

### Packaging

- Correct dual CJS / ESM exports with separate type declarations for each (`.d.ts` / `.d.mts`) for
  every entry point (`.`, `./charts`, `./widgets`, `./primitives`, `./utils`); passes `publint
  --strict` and are-the-types-wrong (`node16` profile). Added `"type": "commonjs"` and
  `./package.json` to `exports`.
- `"use client"` is now the very first statement of every client entry's built file (CJS code
  splitting used to push it out of the directive prologue), so the components work from Next.js App
  Router server components.
- `./utils` and `./primitives` are built without `"use client"` and without React, so Server
  Components can call them. `useAnimation`, `useSpring` and `useAnimationLoop` moved out of `./utils`
  to the package root (breaking for `./utils` imports of those hooks).
- The published file list is declared through `files` (the `.npmignore` is gone); the package ships
  `dist`, the CanvasKit runtime, the default font, the `copy-wasm` CLI and the docs only.

### Fonts

- Bundled [Inter](https://rsms.me/inter/) 4.1 Regular (`public/wasm/canvaskit/Inter-Regular.ttf`,
  with `Inter-LICENSE.txt`) as the default typeface for all canvas text; `copy-wasm` copies both.
- New `fontUrl` prop on `SkiaProvider` (default `${wasmPath}Inter-Regular.ttf`, `null` for
  CanvasKit's built-in monospace font). The font is fetched in parallel with CanvasKit, cached per
  URL, and a failed download or undecodable file falls back to the built-in font with one warning
  instead of blocking rendering.
- Text in the loaded font is shaped (HarfBuzz via CanvasKit's paragraph API): kerned, with
  fractional advances, instead of whole-pixel per-glyph advances. Shaped runs are cached per size
  and string; `measureText` returns the shaped width.

### Rendering core

- New `renderer` (`"auto" | "webgl" | "software"`) and `maxWebGLContexts` (default 8) props on
  `SkiaProvider`. In `"auto"` mode canvases use WebGL until a page-wide budget is reached, then the
  software rasterizer, so dashboards with many charts no longer lose WebGL contexts.
- WebGL context loss is handled: the affected canvas releases its GPU resources and remounts in
  software mode. WebGL surface creation failures fall back to software as well.
- Surfaces are created and destroyed only when the canvas size, device pixel ratio or renderer
  changes, no longer on every draw-callback, theme or interaction-state change. Redraws are
  coalesced to one per animation frame, and the GL context, `GrDirectContext` and surface are each
  freed exactly once (unmount, resize, StrictMode, context loss).
- Device pixel ratio changes (browser zoom, moving between displays) re-render at the new resolution.
- A throwing `onDraw` no longer leaves the canvas matrix / clip stack dirty or kills the animation
  loop; the error is logged once per canvas.
- One shared `MutationObserver` tracks the dark theme for all canvases (was one per canvas).
- CanvasKit loading retries after a failed attempt, and a neutral, configurable placeholder
  (`loadingFallback` / `errorFallback`) is shown while loading or after a failure.

### Fixes

- **Memory leaks:** CanvasKit objects (paints, paths, path builders, fonts, text blobs, shaders,
  image / mask / color filters) are released on every code path in charts, widgets and primitives;
  effects helpers return exactly one caller-owned object; `loadImage` deduplicates concurrent loads
  of the same URL; the audio player closes its `AudioContext` on unmount.
- **Edge cases that crashed or drew garbage:** empty data, single points, all-equal values,
  negative values, `NaN` / `Infinity`, `min === max`, reversed ranges, zero / negative segment or
  tick counts, empty color arrays, very large inputs (150k-point series; `min` / `max` over 300k
  values no longer overflow the call stack) and values near the float resolution limit (`1e16`)
  no longer throw, hang or pass non-finite numbers to CanvasKit.
- `dashPath` now actually applies the dash pattern; `combinePaths` uses `Path.MakeFromOp`.
- `arrowPath` now honors `headWidth` (the head was a fixed ±30° wedge); with the defaults (10/6) the head is narrower than before.
- Chart legends (line, area, scatter, radar, pie) are spaced by measured text width instead of a per-character estimate.
- `SkiaAudioPlayer` keeps (suspends) its Web Audio graph while hidden in `<Activity>` instead of closing it, so audio is not silent when shown again; it is closed only on real unmount.
- `drawTiledImage` no longer loops forever on a zero-size image.
- Heatmap cell keys no longer collide for labels containing `-`; pie and treemap ignore
  non-positive values consistently; gauge thresholds define bands as documented; bar charts and
  sparkline bars grow from a zero baseline (negative values hang below it).
- `LineChart`: `xAxisLabel` / `yAxisLabel` are now drawn as axis titles, and custom `xAxisLabels`
  are ellipsized by measured width instead of being cut to 5 characters.
- `GaugeChart`: the needle is now visible (it was never drawn), and the arc, ticks and labels are
  sized to fit inside the canvas.
- Layout fixes: bar chart axes and category / value labels (upright short labels just under the
  axis, horizontal value ticks spread along the axis); pie legend wraps into rows below the pie;
  pie / donut in-slice percentages are centred and hidden when the slice is too small (the legend
  keeps the value); line, area and scatter x labels sit just under the axis, centred on their
  tick; line, area and candlestick category / date labels are thinned to every Nth label at full
  width (ellipsized only as a last resort); scatter axis titles no longer collide with tick labels; slider and range
  slider value labels no longer overlap their thumbs; range slider labels of close thumbs are pushed
  apart (or combined into one "a – b" label when both do not fit), horizontally and vertically.
- Slider, range slider and knob snap to the step grid counted from `min` (min = 1, step = 2 gives
  1, 3, 5, ...) without floating-point error; `roundToStep` gained an optional `min` argument.
- Knob pointer mapping matches where the indicator is drawn for any start / end angle.
- `useAnimation` retargets from the current animated value and resets `isAnimating` when cancelled.
- `SkiaMeter` peak hold drops to the current level after `peakHoldTime`.
- `SkiaAudioPlayer`: playback state follows the media element (including blocked autoplay), the
  Web Audio graph is built lazily and only for same-origin or CORS-enabled sources (cross-origin
  audio no longer plays silence), StrictMode remounts reuse the graph, and the `showTimeline` /
  `showVolume` props are now implemented.

### Accessibility

- Sliders, range slider (a group of two thumbs), knob, switch, progress and meter expose the
  proper ARIA roles and values (`aria-valuenow` / `min` / `max` / `valuetext`, `aria-checked`,
  `aria-orientation`), accept `aria-label` / `aria-labelledby`, and support the standard keys
  (arrows, PageUp / PageDown, Home / End).
- Keyboard focus is drawn as an in-canvas focus ring (`:focus-visible` only).
- The audio player backs its drawn controls with transparent native controls (play / pause, seek,
  volume, mute), so they are reachable with Tab and announced by screen readers.
- Charts accept an `aria-label` and default to a descriptive one.
- Widgets always have an accessible name, as ARIA requires for their roles: without `aria-label`
  or `aria-labelledby` they fall back to "Slider", "Knob", "Switch", "Range", "Progress" or
  "Level". Pass a descriptive label in real UIs.
- Widget canvases are `role="presentation"`, so screen readers announce the labelled control (or
  the range slider's group / audio player's region) rather than an unlabelled canvas.
- The loading / error placeholder keeps the 1.x `text-muted-foreground text-sm` classes on its
  text, so Tailwind / shadcn themes (including shadcn v3's bare-HSL variables) still apply.
- Verified with axe-core (no violations on the example dashboard and the widget stress page) and
  by keyboard in Chrome: Tab order, arrow / Home / End keys, play / pause, seek and volume.

### Tooling

- Vitest test suite: smoke tests that render every chart and widget across edge-case fixtures and
  run their draw callbacks on a real CanvasKit 0.42 raster surface (checking for exceptions,
  non-finite arguments and leaked native objects), unit tests for primitives and utilities, and
  jsdom tests for hooks, the audio player and the surface / WebGL-budget lifecycle.
- ESLint 9 flat config (typescript-eslint, React Hooks rules).
- CI runs typecheck, lint, build, package lint (publint + are-the-types-wrong) and tests on Node 20,
  22 and 24; publishing runs the same checks first.
