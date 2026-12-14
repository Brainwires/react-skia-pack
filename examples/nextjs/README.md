# Next.js Example

This example demonstrates how to use `@brainwires/react-skia-pack` in a Next.js application.

## Features

- ✅ App Router (Next.js 16+)
- ✅ Server Components + Client Components
- ✅ Multiple chart and widget demos
- ✅ Interactive controls
- ✅ TypeScript
- ✅ Tailwind CSS

## Installation

```bash
npm install
```

## Development

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000)

## Project Structure

```
app/
├── page.tsx              # Home page with demo links
├── layout.tsx            # Root layout with SkiaProvider
├── charts/
│   ├── bar/page.tsx     # Bar chart demo
│   ├── line/page.tsx    # Line chart demo
│   ├── pie/page.tsx     # Pie chart demo
│   └── server/page.tsx  # Server Component page (no "use client")
└── widgets/
    ├── slider/page.tsx  # Slider widget demo
    └── knob/page.tsx    # Knob widget demo
```

## Key Concepts

### 1. Setup SkiaProvider

The `SkiaProvider` wraps your app to load CanvasKit WASM:

```tsx
// app/layout.tsx
import { SkiaProvider } from "@brainwires/react-skia-pack"

export default function RootLayout({ children }) {
  return (
    <html>
      <body>
        <SkiaProvider>{children}</SkiaProvider>
      </body>
    </html>
  )
}
```

### 2. Server and Client Components

The chart and widget components are client components: the package marks them
`"use client"`, so a Server Component can render them directly, as long as every
prop is serializable (data, sizes, flags; no callbacks such as `formatValue`):

```tsx
// app/charts/server/page.tsx (a Server Component)
import { BarChart } from "@brainwires/react-skia-pack/charts"
import { formatPercent } from "@brainwires/react-skia-pack/utils"

export default function Page() {
  return <BarChart data={[{ label: "North", value: 42 }]} width={350} height={300} />
}
```

Pages that hold state or pass callbacks (`onChange`, formatters) add `"use client"`
themselves, like the other demos here.

`@brainwires/react-skia-pack/utils` and `/primitives` have no React dependency and
no `"use client"` marker, so Server Components can call their functions (scales,
formatting, colors) while rendering. The animation hooks (`useAnimation`,
`useSpring`, `useAnimationLoop`) are exported from the package root.

### 3. WASM File Serving

The `postinstall` script copies the CanvasKit WASM files and the default font (Inter) into
`public/wasm/canvaskit/`:

```bash
npx react-skia-pack copy-wasm
```

`SkiaProvider` loads them from `/wasm/canvaskit/` by default. To serve them elsewhere, copy to another
directory (`npx react-skia-pack copy-wasm public/static/canvaskit`) and set a matching path:

```tsx
<SkiaProvider wasmPath="/static/canvaskit/">
```

## Learn More

- [Next.js Documentation](https://nextjs.org/docs)
- [@brainwires/react-skia-pack](https://github.com/brainwires/react-skia-pack)
