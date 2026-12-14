import type { CanvasKit, Font } from "canvaskit-wasm"
import { measureText } from "../primitives/text"

/**
 * Measured advance width of `text`. Falls back to a per-character estimate
 * when measurement yields nothing (e.g. no typeface loaded yet).
 */
export function textWidth(
  ck: CanvasKit,
  text: string,
  font: Font,
  fallbackCharWidth: number
): number {
  const width = measureText(ck, text, font)
  return Number.isFinite(width) && width > 0 ? width : text.length * fallbackCharWidth
}
