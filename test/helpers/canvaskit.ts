// Loads the real CanvasKit (Node build from the canvaskit-wasm devDependency)
// once per worker, plus the bundled Inter typeface for deterministic metrics.
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import type { CanvasKit, Typeface } from "canvaskit-wasm"
import { registerShapingFont } from "../../src/internal/shaping"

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
 * The Inter Regular TTF shipped in the package (`public/wasm/canvaskit/`), the
 * same font `SkiaProvider` loads by default. Using it keeps text metrics
 * identical on CI, macOS and Windows. (The npm build's `Typeface.GetDefault()`
 * returns null under Node, so without a font text would measure 0 wide.)
 */
export const BUNDLED_FONT = fileURLToPath(new URL("../../public/wasm/canvaskit/Inter-Regular.ttf", import.meta.url))

export interface TestTypeface {
  typeface: Typeface | null
  source: string
}

/** Loads a font file and registers it for shaping, as SkiaProvider does. */
function typefaceFromFile(ck: CanvasKit, file: string): Typeface | null {
  const data = fs.readFileSync(file)
  const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
  const typeface = ck.Typeface.MakeTypefaceFromData(buffer)
  if (typeface) registerShapingFont(ck, typeface, buffer)
  return typeface
}

/** The bundled Inter typeface, regardless of TEST_FONT (for tests that check real text metrics). */
export function loadBundledTypeface(ck: CanvasKit): Typeface {
  const tf = typefaceFromFile(ck, BUNDLED_FONT)
  if (!tf) throw new Error(`CanvasKit could not load the bundled font ${BUNDLED_FONT}`)
  return tf
}

/**
 * The typeface the suites draw with: the bundled Inter by default.
 * Set TEST_FONT=/path/to/font.ttf to pick another font, or TEST_FONT=none to
 * run with a null typeface only (a supported mode too).
 */
export function loadTestTypeface(ck: CanvasKit): TestTypeface {
  const env = process.env.TEST_FONT
  if (env === "none") return { typeface: null, source: "null" }
  if (env) {
    const tf = typefaceFromFile(ck, env)
    if (!tf) throw new Error(`TEST_FONT=${env}: CanvasKit could not load this font`)
    return { typeface: tf, source: path.basename(env) }
  }
  return { typeface: loadBundledTypeface(ck), source: path.basename(BUNDLED_FONT) }
}

/** Typeface modes to run text-drawing suites under: always null, plus the real font unless TEST_FONT=none. */
export function typefaceModes(ck: CanvasKit): TestTypeface[] {
  const real = loadTestTypeface(ck)
  return real.typeface ? [{ typeface: null, source: "null" }, real] : [real]
}
