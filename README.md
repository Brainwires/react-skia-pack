# @brainwires/react-skia-pack

> React components for Skia-based charts, widgets, and visualizations using CanvasKit WASM

A comprehensive library of high-performance, GPU-accelerated React components built on Google's Skia graphics engine via CanvasKit. Perfect for data visualization, interactive widgets, and custom graphics.

> **Upgrading from 1.x?** Version 2.0 moves to CanvasKit 0.42 (immutable `Path`, new `PathBuilder`)
> and changes a few behaviours. See [MIGRATION.md](./MIGRATION.md).

## Features

- 🎨 **12+ Chart Types** - Line, Bar, Area, Pie, Scatter, Radar, Gauge, Candlestick, Funnel, Heatmap, Treemap, Sparkline
- 🎛️ **Interactive Widgets** - Sliders, Knobs, Switches, Progress bars, Meters, Audio players
- ⚡ **GPU Accelerated** - Hardware-accelerated rendering via Skia/CanvasKit
- 🌳 **Tree-shakeable** - Import only what you need with multiple entry points
- 🎭 **Theme Support** - Built-in light/dark mode detection
- 📱 **Framework Agnostic** - Works with Next.js, Vite, Create React App, and more

## Installation

```bash
npm install @brainwires/react-skia-pack
# or
yarn add @brainwires/react-skia-pack
# or
pnpm add @brainwires/react-skia-pack
```

Requires React 18 or newer. This library renders to a DOM `<canvas>` and runs in the browser only
(it does not support React Native).

### Serving the CanvasKit WASM files

The package ships the CanvasKit runtime (`canvaskit.js` + `canvaskit.wasm`) and the default font
(`Inter-Regular.ttf`, with its license `Inter-LICENSE.txt`) in
`node_modules/@brainwires/react-skia-pack/public/wasm/canvaskit/`. `SkiaProvider` loads them at runtime
from `/wasm/canvaskit/` by default, so your app must serve those files. Pick one:

1. **Copy into your app's static directory** with the bundled CLI:

   ```bash
   npx react-skia-pack copy-wasm            # -> public/wasm/canvaskit/
   npx react-skia-pack copy-wasm static/ck  # custom destination
   ```

   To keep the files in sync on every install, add it to your app's own `package.json`:

   ```json
   {
     "scripts": {
       "postinstall": "react-skia-pack copy-wasm"
     }
   }
   ```

2. **Load from a CDN** by pointing `wasmPath` at it (the version must match the bundled CanvasKit):

   ```tsx
   <SkiaProvider
     wasmPath="https://unpkg.com/canvaskit-wasm@0.42.0/bin/full/"
     fontUrl="/fonts/Inter-Regular.ttf"
   >
   ```

   The `canvaskit-wasm` package on a CDN does not contain the Inter font, so serve it yourself and
   pass `fontUrl` (or `fontUrl={null}` to use CanvasKit's built-in monospace font). Otherwise the
   font request fails and the provider falls back to the monospace font with a console warning.

### TypeScript types for custom drawing

If you write custom `onDraw` callbacks against the CanvasKit API, install `canvaskit-wasm` as a
dev dependency for its types (it is an optional peer dependency; it is not needed at runtime):

```bash
npm install --save-dev canvaskit-wasm@^0.42.0
```

### Next.js (App Router)

The root entry, `./charts` and `./widgets` are client components: their built files start with
`"use client"`, so you can render them directly from Server Components such as `app/layout.tsx`, as long
as every prop is serializable. Anything that passes callbacks (e.g. `onDraw`, `onChange`, `formatValue`)
must itself live in a `"use client"` file.

`./utils` and `./primitives` have no React dependency and no `"use client"` marker, so Server Components
can call them while rendering (scales, number formatting, colors). The React animation hooks
(`useAnimation`, `useSpring`, `useAnimationLoop`) are exported from the package root.

## Quick Start

### Basic Usage

```tsx
import { SkiaProvider, BarChart } from "@brainwires/react-skia-pack"

function App() {
  const data = [
    { label: "Jan", value: 65 },
    { label: "Feb", value: 78 },
    { label: "Mar", value: 90 },
    { label: "Apr", value: 81 }
  ]

  return (
    <SkiaProvider>
      <BarChart
        data={data}
        width={600}
        height={400}
        aria-label="Monthly sales"
      />
    </SkiaProvider>
  )
}
```

### Tree-shaking with Specific Imports

Import only the components you need for smaller bundle sizes:

```tsx
// Import only charts
import { BarChart, LineChart } from "@brainwires/react-skia-pack/charts"

// Import only widgets
import { SkiaSlider, SkiaKnob } from "@brainwires/react-skia-pack/widgets"

// Import only primitives
import { drawCircle, drawRoundedRect } from "@brainwires/react-skia-pack/primitives"

// Import only utilities
import { getThemeColors, easing } from "@brainwires/react-skia-pack/utils"
```

### Custom WASM Path

If you need to serve WASM files from a custom location:

```tsx
import { SkiaProvider } from "@brainwires/react-skia-pack"

function App() {
  return (
    <SkiaProvider wasmPath="/static/canvaskit/">
      {/* Your components */}
    </SkiaProvider>
  )
}
```

### With Loading Fallback

```tsx
<SkiaProvider fallback={<div>Loading Skia...</div>}>
  <YourCharts />
</SkiaProvider>
```

## Components

### Charts

All charts follow the light/dark theme (a `dark` class on `<html>`) and never throw on edge-case
data: empty arrays, a single point, all-equal values, negatives, zeros and `NaN`/`Infinity` values
render an empty state or skip the unusable values instead of crashing.

```tsx
import {
  LineChart,      // Time-series and trend data
  BarChart,       // Categorical comparisons
  AreaChart,      // Volume over time
  PieChart,       // Part-to-whole relationships
  ScatterChart,   // Correlation analysis
  RadarChart,     // Multi-variate comparison
  GaugeChart,     // Single-value metrics
  CandlestickChart, // Financial OHLC data
  FunnelChart,    // Conversion analysis
  HeatmapChart,   // Matrix data visualization
  TreemapChart,   // Hierarchical data
  SparklineChart  // Compact trend indicators
} from "@brainwires/react-skia-pack/charts"
```

**Example: Line Chart**

```tsx
<LineChart
  series={[
    {
      name: "Revenue",
      data: [
        { x: 0, y: 10 },
        { x: 1, y: 25 },
        { x: 2, y: 15 },
        { x: 3, y: 30 }
      ]
    }
  ]}
  width={800}
  height={400}
  showPoints={true}
  showGrid={true}
  xAxisLabels={["Jan", "Feb", "Mar", "Apr"]}
  aria-label="Revenue trend, January to April"
/>
```

**Accessibility**

Every chart renders a `<canvas role="img">` and accepts an optional `aria-label` prop. When it is
omitted a generic label is used (e.g. `"Bar chart"`; `GaugeChart` uses its `label` prop if set).
Because the canvas content is not readable by assistive technology, pass a label that states what the
chart shows, and consider rendering the underlying numbers in an accessible table nearby.

```tsx
<PieChart data={shares} aria-label="Market share: A 50%, B 30%, C 20%" />
```

### Widgets

Interactive UI controls with smooth animations and haptic feedback.

```tsx
import {
  SkiaSlider,      // Single-value slider
  SkiaRangeSlider, // Min/max range selector
  SkiaKnob,        // Rotary control
  SkiaSwitch,      // Toggle switch
  SkiaProgress,    // Progress indicator
  SkiaMeter,       // VU meter display
  SkiaAudioPlayer  // Audio waveform player
} from "@brainwires/react-skia-pack/widgets"
```

**Example: Slider Widget**

```tsx
const [volume, setVolume] = useState(50)

<SkiaSlider
  value={volume}
  onChange={setVolume}
  min={0}
  max={100}
  width={300}
  height={60}
  showValue={true}
  label="Volume"
/>
```

### Primitives

Low-level drawing utilities for custom graphics.

```tsx
import {
  // Shapes
  drawCircle,
  drawRoundedRect,     // radius: number | [topLeft, topRight, bottomRight, bottomLeft]
  drawArcRing,
  drawPolygon,
  drawLine,
  // Text
  drawText,
  createFont,
  measureText,
  truncateText,
  // Paths (CanvasKit 0.42 paths are immutable; these build them for you)
  pathFromPoints,
  smoothPathFromPoints,
  // Images
  loadImage,
  drawImage,
  // Gradients & effects
  createLinearGradient,
  createRadialGradient,
  createBlurFilter,
  createDropShadow
} from "@brainwires/react-skia-pack/primitives"
```

See `src/primitives/index.ts` for the full list.

**Example: Custom Canvas**

`SkiaCanvas` calls `onDraw(canvas, ck, width, height, typeface)` whenever it needs to repaint.
Wrap the callback in `useCallback` so it only redraws when its inputs change. CanvasKit objects you
create (`Paint`, `Font`, `Path`, ...) must be `delete()`d, and paths are built with
`ck.PathBuilder` (`Path` is immutable in CanvasKit 0.42):

```tsx
import { useCallback } from "react"
import { SkiaCanvas } from "@brainwires/react-skia-pack"
import { drawCircle, drawText, createFont } from "@brainwires/react-skia-pack/primitives"
import type { Canvas, CanvasKit, Typeface } from "canvaskit-wasm"

function Badge() {
  const onDraw = useCallback(
    (canvas: Canvas, ck: CanvasKit, width: number, height: number, typeface: Typeface | null) => {
      canvas.clear(ck.TRANSPARENT)

      const paint = new ck.Paint()
      paint.setAntiAlias(true)
      paint.setColor(ck.Color(255, 80, 80, 1.0))
      drawCircle(canvas, ck, width / 2, height / 2, 50, paint)

      // Triangle via PathBuilder
      const builder = new ck.PathBuilder()
      builder.moveTo(width / 2, height / 2 - 30)
      builder.lineTo(width / 2 + 26, height / 2 + 15)
      builder.lineTo(width / 2 - 26, height / 2 + 15)
      builder.close()
      const triangle = builder.detachAndDelete()
      paint.setColor(ck.WHITE)
      canvas.drawPath(triangle, paint)
      triangle.delete()

      const font = createFont(ck, typeface, 16)
      drawText(canvas, ck, "Hello Skia!", width / 2, height - 20, font, paint, "center")

      font.delete()
      paint.delete()
    },
    []
  )

  return <SkiaCanvas width={400} height={400} onDraw={onDraw} aria-label="Red badge with a triangle" />
}
```

Pass `animate` to `SkiaCanvas` to redraw every animation frame (e.g. when the scene is driven by refs).

### Utilities

Helper functions for colors, animations, math, and more.

```tsx
import {
  // Colors
  getThemeColors,
  getSeriesColor,
  createColor,
  withAlpha,

  // Animation (the React hooks useAnimation / useSpring / useAnimationLoop
  // are exported from the package root)
  easing,
  createAnimation,

  // Math
  mapRange,
  smoothStep,
  roundToStep,

  // Geometry
  clamp,
  lerp,
  distance,
  pointInPolygon,
  polarToCartesian,

  // Scales
  createLinearScale,
  scaleValue,
  calculateTicks,
  calculateDomain,
  formatAxisValue
} from "@brainwires/react-skia-pack/utils"
```

## Configuration

### SkiaProvider Props

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `children` | `ReactNode` | - | Your app components |
| `fallback` | `ReactNode` | `undefined` | Content shown while loading |
| `wasmPath` | `string` | `"/wasm/canvaskit/"` | Path to WASM files. Only one CanvasKit instance exists per page; the first provider to load decides the path |
| `renderer` | `"auto" \| "webgl" \| "software"` | `"auto"` | Rasterizer for every canvas under this provider. `"auto"` uses WebGL until `maxWebGLContexts` canvases exist, then falls back to software |
| `maxWebGLContexts` | `number` | `8` | In `"auto"` mode, how many WebGL-backed canvases may exist before new ones render in software. Browsers drop contexts at roughly 16, so leave headroom for the rest of the app |
| `fontUrl` | `string \| null` | `` `${wasmPath}Inter-Regular.ttf` `` | Font (TTF / OTF / WOFF / WOFF2) used for all canvas text. Fetched in parallel with CanvasKit; `null` uses CanvasKit's built-in monospace font. On a failed download or an undecodable file the provider warns once and falls back to the built-in font |

Pages with many charts (dashboards) can stay well under the browser's WebGL context limit by lowering
`maxWebGLContexts` or using `renderer="software"`.

### Fonts

Chart and widget text is drawn with [Inter](https://rsms.me/inter/) Regular (v4.1, about 400 KB), which
ships with the package and is copied next to the WASM files by `react-skia-pack copy-wasm`. Inter is
licensed under the SIL Open Font License 1.1; the license text is copied alongside it as
`Inter-LICENSE.txt`. Keep that file with the font when you redistribute it.

To use another font, pass its URL; to skip the download entirely, pass `null`:

```tsx
<SkiaProvider fontUrl="/fonts/MyBrandFont.ttf">   {/* your own font */}
<SkiaProvider fontUrl={null}>                      {/* CanvasKit's built-in monospace font */}
```

The typeface is loaded once per URL and shared by every provider on the page. If it cannot be fetched
or decoded, text still renders with the built-in monospace font and one `console.warn` explains why.

Text in a font loaded through `fontUrl` is shaped with HarfBuzz (CanvasKit's paragraph shaper), so it
is kerned and positioned at fractional advances; `measureText` and the `drawText` family use the shaped
widths. Shaped runs are cached per font size and string. Typefaces you create yourself and pass to
`createFont` are drawn unshaped.

### Serving WASM Files

By default `SkiaProvider` requests `/wasm/canvaskit/canvaskit.js`, `/wasm/canvaskit/canvaskit.wasm` and
`/wasm/canvaskit/Inter-Regular.ttf`. Run `npx react-skia-pack copy-wasm` to place them (plus
`Inter-LICENSE.txt`) in `public/wasm/canvaskit/`, which Next.js, Vite and Create React App all serve from
the site root. If you copy them elsewhere, set `wasmPath` to the matching
URL (with a trailing `/`):

```bash
npx react-skia-pack copy-wasm public/static/canvaskit
```

```tsx
<SkiaProvider wasmPath="/static/canvaskit/">
```

## Performance Tips

1. **Use Tree-shaking**: Import specific components instead of entire library
2. **Lazy Load**: Wrap charts in `React.lazy()` for code splitting
3. **Memoize Data**: Use `useMemo` for chart data to avoid re-renders
4. **Canvas Recycling**: Reuse SkiaCanvas instances when possible
5. **Limit Animations**: Reduce animation complexity on low-end devices

## Bundle Sizes

JavaScript per entry point, measured on v2.0.0 by bundling the published ESM build with `react`,
`react-dom` and `canvaskit-wasm` external (shared chunks included):

| Entry Point | Unminified | Minified + gzip |
|------------|-----------:|----------------:|
| Main (`@brainwires/react-skia-pack`) | ~282 KB | ~40 KB |
| Charts only (`/charts`) | ~129 KB | ~18 KB |
| Widgets only (`/widgets`) | ~115 KB | ~16 KB |
| Primitives only (`/primitives`) | ~44 KB | ~7 KB |
| Utils only (`/utils`) | ~31 KB | ~6 KB |

The CanvasKit runtime is loaded separately at runtime and dominates the download: `canvaskit.wasm` is
~8.2 MB (~3.3 MB gzipped) plus ~124 KB for `canvaskit.js`. Serve it with compression and long-lived
cache headers.

## TypeScript

Full TypeScript support with exported types:

```tsx
import type {
  SkiaCanvasProps,
  SkiaInteractiveCanvasProps,
  PointerEventData,
  LineChartDataPoint,
  BarChartProps,
  LineChartProps
} from "@brainwires/react-skia-pack"
```

## Browser Support

- Chrome/Edge 90+
- Firefox 88+
- Safari 14+
- Any browser with WebAssembly and WebGL support

## Examples

See the [examples directory](./examples) for complete working demos:

- [Next.js Integration](./examples/nextjs)
- [Vite + React](./examples/vite)
- [Dashboard Demo](./examples/dashboard)
- [Custom Charts](./examples/custom-charts)

## API Reference

Full API documentation available at [https://brainwires.github.io/react-skia-pack](https://brainwires.github.io/react-skia-pack)

## Contributing

Contributions welcome! Please open an issue or pull request on
[GitHub](https://github.com/brainwires/react-skia-pack).

## License

MIT © Brainwires

The bundled Inter font (`public/wasm/canvaskit/Inter-Regular.ttf`) is © The Inter Project Authors and
licensed under the [SIL Open Font License 1.1](./public/wasm/canvaskit/Inter-LICENSE.txt).

## Acknowledgments

- Built on [CanvasKit](https://github.com/google/skia/tree/main/modules/canvaskit) by Google
- Inspired by [react-native-skia](https://github.com/Shopify/react-native-skia) by Shopify
- Chart designs influenced by [D3.js](https://d3js.org/) and [Chart.js](https://www.chartjs.org/)
