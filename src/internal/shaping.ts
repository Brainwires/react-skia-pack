import type { CanvasKit, Font, TextBlob, Typeface, TypefaceFontProvider } from "canvaskit-wasm"

/**
 * Kerned text via CanvasKit's paragraph shaper (HarfBuzz).
 *
 * `TextBlob.MakeFromText` and `Font.getGlyphWidths` place glyphs by their
 * (hinted, whole-pixel) advances with no kerning, which makes proportional
 * fonts look loose ("A V", "4 5 %"). Typefaces registered here, together with
 * the font file they were made from, are shaped instead: glyph IDs and kerned
 * fractional x positions are cached per (typeface, size, text) and turned into
 * positioned text blobs. Other typefaces fall back to the unshaped path.
 */

interface ShapingFont {
  typeface: Typeface
  provider: TypefaceFontProvider
  family: string
}

export interface ShapedText {
  glyphs: Uint16Array
  /** x offset of each glyph from the start of the text. */
  xs: Float32Array
  /** Advance width of the whole text. */
  width: number
}

interface ShapingState {
  registry: ShapingFont[]
  /** Registry index (or -1) per Font, so repeated lookups skip `getTypeface()`. */
  fontIndex: WeakMap<Font, number>
  cache: Map<string, ShapedText | null>
  /** Source text of each cached glyph array (lets the test harness read drawn text back). */
  sourceText: WeakMap<Uint16Array, string>
}

const MAX_CACHE_ENTRIES = 2000

// Shared through globalThis: the server-safe `./primitives` entry is bundled
// separately from the provider, and both copies must see the same fonts.
const STATE_KEY = Symbol.for("@brainwires/react-skia-pack/shaping")
const state: ShapingState = ((globalThis as Record<symbol, ShapingState | undefined>)[STATE_KEY] ??= {
  registry: [],
  fontIndex: new WeakMap(),
  cache: new Map(),
  sourceText: new WeakMap()
})
const { registry, cache, sourceText } = state

/**
 * Enables shaping for text drawn with `typeface`. `data` must be the font file
 * the typeface was created from.
 */
export function registerShapingFont(ck: CanvasKit, typeface: Typeface, data: ArrayBuffer): void {
  if (typeof ck.TypefaceFontProvider?.Make !== "function" || typeof ck.ParagraphBuilder?.MakeFromFontProvider !== "function") {
    return
  }
  if (registry.some((entry) => entry.typeface === typeface)) return
  const family = `react-skia-pack-${registry.length}`
  const provider = ck.TypefaceFontProvider.Make()
  provider.registerFont(data, family)
  registry.push({ typeface, provider, family })
  // Fonts looked up before this registration may now resolve to it
  state.fontIndex = new WeakMap()
}

function registryIndex(font: Font): number {
  const known = state.fontIndex.get(font)
  if (known !== undefined) return known
  let index = -1
  if (registry.length > 0) {
    const typeface = font.getTypeface()
    if (typeface) {
      index = registry.findIndex((entry) => entry.typeface.isAliasOf(typeface))
      typeface.delete()
    }
  }
  state.fontIndex.set(font, index)
  return index
}

function shape(ck: CanvasKit, entry: ShapingFont, text: string, size: number): ShapedText | null {
  const style = new ck.ParagraphStyle({ textStyle: { fontFamilies: [entry.family], fontSize: size } })
  const builder = ck.ParagraphBuilder.MakeFromFontProvider(style, entry.provider)
  try {
    builder.addText(text)
    const paragraph = builder.build()
    try {
      paragraph.layout(1e6)
      const lines = paragraph.getShapedLines()
      if (lines.length > 1) return null
      const glyphs: number[] = []
      const xs: number[] = []
      for (const line of lines) {
        for (const run of line.runs) {
          for (let i = 0; i < run.glyphs.length; i++) {
            glyphs.push(run.glyphs[i])
            xs.push(run.positions[i * 2])
          }
        }
      }
      return { glyphs: Uint16Array.from(glyphs), xs: Float32Array.from(xs), width: paragraph.getMaxIntrinsicWidth() }
    } finally {
      paragraph.delete()
    }
  } finally {
    builder.delete()
  }
}

/**
 * Shaped glyphs for single-line `text` in `font`, or null when the font's
 * typeface is not registered for shaping (or the text spans several lines).
 */
export function shapeText(ck: CanvasKit, text: string, font: Font): ShapedText | null {
  if (!text || /[\n\r\u2028\u2029]/.test(text)) return null
  const index = registryIndex(font)
  if (index < 0) return null
  const size = font.getSize()
  const key = `${index}|${size}|${text}`
  const cached = cache.get(key)
  if (cached !== undefined) {
    // Refresh recency
    cache.delete(key)
    cache.set(key, cached)
    return cached
  }
  let shaped: ShapedText | null = null
  try {
    shaped = shape(ck, registry[index], text, size)
    if (shaped) sourceText.set(shaped.glyphs, text)
  } catch {
    shaped = null
  }
  if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value as string)
  cache.set(key, shaped)
  return shaped
}

/**
 * Text blob for `text` in `font`: kerned when the typeface is registered for
 * shaping, otherwise `TextBlob.MakeFromText`. The caller deletes the blob.
 */
export function makeTextBlob(ck: CanvasKit, text: string, font: Font): TextBlob | null {
  const shaped = shapeText(ck, text, font)
  if (!shaped) return ck.TextBlob.MakeFromText(text, font)
  if (shaped.glyphs.length === 0) return null
  const xforms = new Float32Array(shaped.glyphs.length * 4)
  for (let i = 0; i < shaped.glyphs.length; i++) {
    xforms[i * 4] = 1
    xforms[i * 4 + 2] = shaped.xs[i]
  }
  return ck.TextBlob.MakeFromRSXformGlyphs(shaped.glyphs, xforms, font)
}

/** The text a glyph array returned by `shapeText` was shaped from. */
export function shapedSourceText(glyphs: Uint16Array): string | undefined {
  return sourceText.get(glyphs)
}

/** Test hook: forgets registered fonts and cached shapes. */
export function resetShaping(): void {
  registry.length = 0
  state.fontIndex = new WeakMap()
  cache.clear()
}
