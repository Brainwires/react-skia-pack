// Loads the real CanvasKit (Node build from the canvaskit-wasm devDependency)
// once per worker, plus a deterministic test typeface.
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import type { CanvasKit, Typeface } from "canvaskit-wasm"

const require = createRequire(import.meta.url)

type CanvasKitInitFn = (opts: { locateFile: (file: string) => string }) => Promise<CanvasKit>

const GLOBAL_KEY = "__REACT_SKIA_PACK_TEST_CK__"

/** Real CanvasKit, initialised once per worker (cached on globalThis). */
export function getCanvasKit(): Promise<CanvasKit> {
  const g = globalThis as unknown as Record<string, Promise<CanvasKit> | undefined>
  if (!g[GLOBAL_KEY]) {
    const binDir = path.join(path.dirname(require.resolve("canvaskit-wasm/package.json")), "bin")
    const init = require(path.join(binDir, "canvaskit.js")) as CanvasKitInitFn
    g[GLOBAL_KEY] = init({ locateFile: (file) => path.join(binDir, file) })
  }
  return g[GLOBAL_KEY]!
}

/**
 * Font files tried, in order. The npm build's `Typeface.GetDefault()` returns
 * null under Node, so text would measure 0 wide; a system TTF gives real
 * metrics. Common Linux (CI), macOS and Windows locations; when none exists
 * the suites run with a null typeface only, which is a supported mode too.
 * Set TEST_FONT=/path/to/font.ttf to pick one, or TEST_FONT=none to disable.
 */
const FONT_CANDIDATES = [
  "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  "/usr/share/fonts/dejavu/DejaVuSans.ttf",
  "/usr/share/fonts/TTF/DejaVuSans.ttf",
  "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
  "/System/Library/Fonts/Supplemental/Arial.ttf",
  "/Library/Fonts/Arial.ttf",
  "C:\\Windows\\Fonts\\arial.ttf"
]

export interface TestTypeface {
  typeface: Typeface | null
  source: string
}

/** Returns a real typeface when a font file is available, else null. */
export function loadTestTypeface(ck: CanvasKit): TestTypeface {
  const env = process.env.TEST_FONT
  if (env === "none") return { typeface: null, source: "null" }
  const def = ck.Typeface?.GetDefault?.() ?? null
  if (def) return { typeface: def, source: "GetDefault()" }
  for (const file of env ? [env] : FONT_CANDIDATES) {
    try {
      if (!fs.existsSync(file)) continue
      const data = fs.readFileSync(file)
      const tf = ck.Typeface.MakeTypefaceFromData(
        data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
      )
      if (tf) return { typeface: tf, source: path.basename(file) }
    } catch {
      // try the next candidate
    }
  }
  return { typeface: null, source: "null" }
}

/** Typeface modes to run text-drawing suites under: always null, plus a real font if found. */
export function typefaceModes(ck: CanvasKit): TestTypeface[] {
  const real = loadTestTypeface(ck)
  return real.typeface ? [{ typeface: null, source: "null" }, real] : [real]
}
