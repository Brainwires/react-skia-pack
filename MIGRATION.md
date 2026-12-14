# Migrating from 1.x to 2.0

2.0 upgrades the bundled CanvasKit runtime from `canvaskit-wasm` 0.40 to **0.42** and tightens a few
runtime behaviours. Most apps that only render the built-in charts and widgets need just two steps:

1. Re-copy the WASM files (`npx react-skia-pack copy-wasm`), since the runtime changed. This now
   also copies the default font, `Inter-Regular.ttf`, and its license `Inter-LICENSE.txt`.
2. Make sure every component is rendered inside a `<SkiaProvider>`.

Text is now drawn with the bundled Inter font instead of CanvasKit's monospace font, so text metrics
change and layouts that depend on text width may shift (see "Default font: Inter" below).

If you write custom `onDraw` callbacks, or use `@brainwires/react-skia-pack/primitives`, read the
CanvasKit 0.42 section too.
If you import `useAnimation`, `useSpring` or `useAnimationLoop` from `@brainwires/react-skia-pack/utils`,
import them from the package root instead (see "Animation hooks moved out of `./utils`").

Two widget changes can affect tests and integrations: `SkiaRangeSlider` now exposes two
`role="slider"` thumbs inside a group, and `SkiaAudioPlayer` no longer sets `crossOrigin` by default
(see the sections at the end).

## Requirements

- **Node.js >= 20** for installing and building (the `engines` field was `>=18` in 1.x).
- React >= 18 (unchanged).
- If you install `canvaskit-wasm` for TypeScript types, upgrade it to `^0.42.0`
  (`npm install --save-dev canvaskit-wasm@^0.42.0`). The optional peer range is now `^0.42.0`.
- If you load CanvasKit from a CDN, point `wasmPath` at the matching version:
  `https://unpkg.com/canvaskit-wasm@0.42.0/bin/full/`. Mixing a 0.40 `canvaskit.wasm` with 2.0 fails
  at runtime.

## CanvasKit 0.42: `Path` is immutable

Since canvaskit-wasm 0.41, `Path` objects can no longer be modified. All mutating methods (`moveTo`,
`lineTo`, `quadTo`, `cubicTo`, `arcToOval`, `arcToTangent`, `addRect`, `addCircle`, `addRRect`,
`close`, `transform`, `op`, `dash`, `stroke`, `trim`, `simplify`, `reset`, ...) moved to the new
`PathBuilder`. Build the geometry on a `PathBuilder`, then turn it into a `Path`:

- `builder.detachAndDelete()` returns the finished `Path` and frees the builder.
- `builder.snapshot()` returns a `Path` and leaves the builder usable; you must `delete()` the builder yourself.
- `new ck.PathBuilder(existingPath)` starts a builder from a copy of an existing `Path`.

The resulting `Path` still needs `delete()` when you are done with it.

Path operations that used to mutate in place now return a new `Path` (or `null` on failure), and you
must delete it:

| 0.40 (mutates, returns boolean)        | 0.42 (returns a new `Path \| null`)              |
| -------------------------------------- | ------------------------------------------------ |
| `path.op(other, op)`                   | `ck.Path.MakeFromOp(path, other, op)`            |
| `path.dash(on, off, phase)`            | `path.makeDashed(on, off, phase)`                |
| `path.stroke(opts)`                    | `path.makeStroked(opts)`                         |
| `path.trim(start, stop, complement)`   | `path.makeTrimmed(start, stop, complement)`      |
| `path.transform(m)`                    | `new ck.PathBuilder(path).transform(m)`, then `detachAndDelete()` |

The 0.42 type definitions also declare `path.makeCombined()` and `path.makeSimplified()`, but they
are not present in the published 0.42 builds (calling them throws `is not a function`). Use
`ck.Path.MakeFromOp()` for boolean operations; there is no runtime replacement for `simplify()`.

### Before (1.x)

```tsx
<SkiaCanvas
  width={200}
  height={200}
  onDraw={(canvas, ck) => {
    const paint = new ck.Paint()
    const path = new ck.Path()
    path.moveTo(20, 180)
    path.lineTo(100, 20)
    path.lineTo(180, 180)
    path.close()
    canvas.drawPath(path, paint)
    path.delete()
    paint.delete()
  }}
/>
```

### After (2.0)

```tsx
<SkiaCanvas
  width={200}
  height={200}
  onDraw={(canvas, ck) => {
    const paint = new ck.Paint()
    const builder = new ck.PathBuilder()
    builder.moveTo(20, 180)
    builder.lineTo(100, 20)
    builder.lineTo(180, 180)
    builder.close()
    const path = builder.detachAndDelete() // frees the builder
    canvas.drawPath(path, paint)
    path.delete()
    paint.delete()
  }}
/>
```

Note: in the 0.42 type definitions `PathBuilder.close()` is declared as returning `Path`, but at
runtime it returns the builder. Do not chain other calls after `close()`, and never `delete()` its
return value; call `close()` as a statement as shown above.

Other 0.41/0.42 changes that rarely matter: `Canvas.drawImageCubic` and `Canvas.drawImageOptions`
now use the "fast" source-rect constraint by default, `FontMetrics` gained underline and strikeout
fields, and the `CanvasKitInit` options `locateFile` is now optional with a new `instantiateWasm`
hook.

## Changed primitive signatures (`@brainwires/react-skia-pack/primitives`)

All shape drawing functions (`drawRoundedRectComplex`, `drawPolygon`, `drawArcRing`, `drawRing`,
`drawCross`, ...) and all path generators (`pathFromPoints`, `smoothPathFromPoints`,
`roundedPolygonPath`, `wavePath`, `zigzagPath`, `spiralPath`, `heartPath`, `arrowPath`,
`roundedRectPath`, `createRoundedRectPath`, `createCirclePath`, `createPolygonPath`,
`combinePaths`) keep their signatures. The generators still return a `Path` that you must `delete()`;
it is now immutable.

The path-building helpers, which by design mutate their argument, now work on a `PathBuilder`:

| Function     | 1.x                                         | 2.0                                                         |
| ------------ | ------------------------------------------- | ----------------------------------------------------------- |
| `createPath` | `createPath(ck): Path`                      | `createPath(ck): PathBuilder`                               |
| `moveTo`     | `moveTo(path: Path, x, y): Path`            | `moveTo(builder: PathBuilder, x, y): PathBuilder`           |
| `lineTo`     | `lineTo(path: Path, x, y): Path`            | `lineTo(builder: PathBuilder, x, y): PathBuilder`           |
| `quadTo`     | `quadTo(path: Path, cpx, cpy, x, y): Path`  | `quadTo(builder: PathBuilder, cpx, cpy, x, y): PathBuilder` |
| `cubicTo`    | `cubicTo(path: Path, ...): Path`            | `cubicTo(builder: PathBuilder, ...): PathBuilder`           |
| `closePath`  | `closePath(path: Path): Path`               | `closePath(builder: PathBuilder): PathBuilder`              |
| `transformPath` | `transformPath(path, matrix): Path`      | `transformPath(ck, path, matrix): Path` (new first argument) |

```ts
// 1.x
const path = createPath(ck)
moveTo(path, 0, 0)
lineTo(path, 10, 10)
canvas.drawPath(path, paint)
path.delete()

// 2.0
const builder = createPath(ck)
moveTo(builder, 0, 0)
lineTo(builder, 10, 10)
const path = builder.detachAndDelete()
canvas.drawPath(path, paint)
path.delete()
```

`dashPath(ck, path, intervals, phase)` keeps its signature but now actually applies the dash pattern
(in 1.x it returned an undashed copy). The result contains only the "on" segments, so it is usually
drawn with a stroke paint. It returns an unmodified copy when `intervals` is empty, has an odd length,
contains negative values, or sums to zero.

`combinePaths` now uses `ck.Path.MakeFromOp()` instead of the removed in-place `op()`; it still
returns a new `Path` and leaves its inputs untouched.

## No more `postinstall` script

1.x ran a `postinstall` script that tried to copy the WASM files into your project. That is gone:
installs no longer write into your app. Copy the files explicitly, and again after each upgrade:

```bash
npx react-skia-pack copy-wasm            # -> public/wasm/canvaskit/
npx react-skia-pack copy-wasm static/ck  # custom destination
```

To keep them in sync automatically, add it to your own `package.json`:

```json
{
  "scripts": {
    "postinstall": "react-skia-pack copy-wasm"
  }
}
```

## Default font: Inter

1.x drew all canvas text with CanvasKit's embedded monospace font (`Typeface.GetDefault()`). 2.0 loads
the bundled Inter Regular (SIL OFL 1.1) from `${wasmPath}Inter-Regular.ttf`, so:

- **Serve the font.** `npx react-skia-pack copy-wasm` copies `Inter-Regular.ttf` and
  `Inter-LICENSE.txt` next to `canvaskit.js` / `canvaskit.wasm`. If you copy the WASM files some other
  way, copy these two as well.
- **Text metrics change.** Inter is proportional and narrower than the monospace font, so label
  widths, truncation points and anything you lay out around measured text may shift. Re-check
  screenshots and custom `onDraw` code that positions text.
- **CDN `wasmPath`.** A CDN copy of `canvaskit-wasm` (for example unpkg) does not contain the font.
  Pass `fontUrl` pointing at a copy you serve, or the provider warns once and falls back to the
  monospace font.
- **Keep the old look** with `<SkiaProvider fontUrl={null}>`, which skips the download and uses
  CanvasKit's built-in monospace font as in 1.x. Any other TTF / OTF / WOFF / WOFF2 works via
  `fontUrl="/fonts/YourFont.ttf"`.

## Animation hooks moved out of `./utils`

`@brainwires/react-skia-pack/utils` (and `/primitives`) no longer import React or carry
`"use client"`, so Server Components can call them. The React hooks moved to the package root:

```tsx
// 1.x
import { useAnimation, useSpring, useAnimationLoop, easing } from "@brainwires/react-skia-pack/utils"
// 2.0
import { useAnimation, useSpring, useAnimationLoop } from "@brainwires/react-skia-pack"
import { easing } from "@brainwires/react-skia-pack/utils"
```

Imports from the package root are unchanged.

## Components and hooks now require `<SkiaProvider>`

In 1.x the context had a default value, so components rendered outside a provider silently drew
nothing. In 2.0 `useSkia()`, `useCanvasKit()`, `useTypeface()` and every canvas, chart and widget
throw `useSkia must be used within a <SkiaProvider>` when no provider is above them. Wrap your app (or
the subtree that uses Skia) in `<SkiaProvider>`.

## New `SkiaProvider` props: `renderer` and `maxWebGLContexts`

Browsers drop WebGL contexts once roughly 16 are alive, which used to blank out pages with many charts.
2.0 manages this for you:

```tsx
<SkiaProvider renderer="auto" maxWebGLContexts={8}>
```

- `renderer` (`"auto" | "webgl" | "software"`, default `"auto"`): in `"auto"`, canvases use WebGL while
  fewer than `maxWebGLContexts` WebGL surfaces exist, then fall back to the software rasterizer.
  `"webgl"` always tries WebGL (software only if the browser refuses a context); `"software"` always
  uses the CPU.
- `maxWebGLContexts` (default `8`): the WebGL budget for `"auto"` mode.

No change is needed unless you want different behaviour. `useSkia()` now also exposes `renderer` and
`maxWebGLContexts`.

## `SkiaCanvas` has `role="img"` by default

The `<canvas>` rendered by `SkiaCanvas` now has `role="img"`. Pass an `aria-label` describing what it
shows, or override the role (for example `role="presentation"` for purely decorative canvases).
If your tests query the canvas by role, update them accordingly.

## `ref.redraw()` is coalesced to the next frame

`SkiaInteractiveCanvas`'s `ref.redraw()` used to draw synchronously. It now schedules a redraw on the
next animation frame, and multiple calls within one frame produce a single draw. If you read pixels
right after calling `redraw()` (for example for a screenshot), wait for the next frame first:

```ts
ref.current?.redraw()
await new Promise(requestAnimationFrame)
```

## `SkiaAudioPlayer` does not set `crossOrigin` by default

1.x always rendered `<audio crossorigin="anonymous">`. A cross-origin source without CORS headers
then failed to load at all. 2.0 leaves `crossOrigin` unset by default, so such sources play; the
Web Audio visualization is only attached to same-origin sources (including `blob:` / `data:`) or
when you opt in. If your audio comes from another origin that sends CORS headers and you want the
visualization, pass the attribute explicitly:

```tsx
<SkiaAudioPlayer src="https://cdn.example.com/track.mp3" crossOrigin="anonymous" />
```

## `SkiaRangeSlider` exposes two slider thumbs

The range slider follows the WAI-ARIA multi-thumb pattern: the outer element is a `role="group"`
(labelled by `aria-label` / `aria-labelledby`), and each thumb is its own focusable
`role="slider"` with its own value, labelled "Minimum" and "Maximum" by default (`thumbLabels`
changes them). Tab moves between the thumbs. Tests that did `getByRole("slider")` on a range slider
now find two elements; query by name instead:

```ts
screen.getByRole("slider", { name: "Minimum" })
```
