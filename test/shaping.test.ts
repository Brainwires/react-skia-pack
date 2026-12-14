// Kerned text: typefaces registered with their font data are shaped (HarfBuzz
// via the paragraph API); other typefaces fall back to unshaped glyph advances.
import { describe, expect, it } from "vitest"
import { makeTextBlob, shapeText } from "../src/internal/shaping"
import { measureText } from "../src/primitives/text"
import { getCanvasKit, loadBundledTypeface } from "./helpers/canvaskit"

const ck = await getCanvasKit()
// Registered for shaping by the helper, as SkiaProvider does
const inter = loadBundledTypeface(ck)

/** Unshaped width: the sum of the (whole-pixel) glyph advances. */
function naiveWidth(text: string, font: InstanceType<typeof ck.Font>): number {
  return font.getGlyphWidths(font.getGlyphIDs(text)).reduce((a, b) => a + b, 0)
}

describe("text shaping", () => {
  it("applies kerning to registered typefaces", () => {
    const font = new ck.Font(inter, 12)
    const shaped = shapeText(ck, "AVAWAY 45%", font)!
    expect(shaped).not.toBeNull()
    expect(shaped.glyphs).toHaveLength(10)
    // Kerned pairs (AV, WA, AY) pull the text in
    expect(shaped.width).toBeLessThan(naiveWidth("AVAWAY 45%", font) - 1)
    expect(measureText(ck, "AVAWAY 45%", font)).toBe(shaped.width)
    // Positions increase monotonically from 0
    expect(shaped.xs[0]).toBe(0)
    for (let i = 1; i < shaped.xs.length; i++) expect(shaped.xs[i]).toBeGreaterThan(shaped.xs[i - 1])
    font.delete()
  })

  it("caches shapes per text and size", () => {
    const a = new ck.Font(inter, 12)
    const b = new ck.Font(inter, 12)
    const c = new ck.Font(inter, 14)
    expect(shapeText(ck, "Cached", a)).toBe(shapeText(ck, "Cached", b))
    expect(shapeText(ck, "Cached", c)).not.toBe(shapeText(ck, "Cached", a))
    expect(shapeText(ck, "Cached", c)!.width).toBeGreaterThan(shapeText(ck, "Cached", a)!.width)
    a.delete()
    b.delete()
    c.delete()
  })

  it("falls back to unshaped text for unregistered typefaces and multi-line text", () => {
    const nullFont = new ck.Font(null, 12)
    expect(shapeText(ck, "AV", nullFont)).toBeNull()
    const font = new ck.Font(inter, 12)
    expect(shapeText(ck, "two\nlines", font)).toBeNull()
    expect(shapeText(ck, "", font)).toBeNull()
    const blob = makeTextBlob(ck, "two\nlines", font)
    expect(blob).not.toBeNull()
    blob!.delete()
    nullFont.delete()
    font.delete()
  })

  it("draws shaped text that matches its measured width", () => {
    const font = new ck.Font(inter, 20)
    const text = "AVAWAY"
    const width = measureText(ck, text, font)
    const surface = ck.MakeSurface(200, 40)!
    const paint = new ck.Paint()
    paint.setColor(ck.BLACK)
    const blob = makeTextBlob(ck, text, font)!
    surface.getCanvas().drawTextBlob(blob, 10, 30, paint)
    surface.flush()
    const img = surface.makeImageSnapshot()
    const px = img.readPixels(0, 0, {
      width: 200, height: 40, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB
    })!
    let maxX = -1
    for (let i = 3; i < px.length; i += 4) if (px[i] > 0) maxX = Math.max(maxX, ((i - 3) / 4) % 200)
    // Ink ends within the measured advance (Y's right side bearing is ~0)
    expect(maxX).toBeGreaterThan(10 + width - 3)
    expect(maxX).toBeLessThanOrEqual(10 + width + 1)
    blob.delete()
    img.delete()
    paint.delete()
    font.delete()
    surface.dispose()
  })
})
