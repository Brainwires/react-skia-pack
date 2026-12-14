import type { CanvasKit, Font } from "canvaskit-wasm"
import { truncateText } from "../primitives/text"
import { textWidth } from "./text-width"

export interface PlacedAxisLabel {
  /** Index of the label in the input array. */
  index: number
  /** Text to draw (the full label unless it had to be ellipsized). */
  text: string
  /** Centre x of the label, kept inside [minX, maxX]. */
  x: number
}

export interface AxisLabelLayoutOptions {
  /** Leftmost x a label may touch. */
  minX: number
  /** Rightmost x a label may touch. */
  maxX: number
  /** Minimum horizontal gap between two drawn labels. @default 8 */
  gap?: number
  /** Per-character width estimate used when text cannot be measured. @default 6 */
  fallbackCharWidth?: number
}

/**
 * Chooses which category labels of an evenly spaced x axis to draw so that
 * the drawn ones do not overlap: every Nth label (N picked from the widest
 * measured label), always the first, and the last when it fits. Labels keep
 * their full text; they are ellipsized only as a last resort, when not even
 * two labels fit at full width (then the first and last share the axis).
 */
export function layoutAxisLabels(
  ck: CanvasKit,
  font: Font,
  labels: readonly string[],
  positions: readonly number[],
  { minX, maxX, gap = 8, fallbackCharWidth = 6 }: AxisLabelLayoutOptions
): PlacedAxisLabel[] {
  const n = Math.min(labels.length, positions.length)
  if (n === 0) return []
  const span = Math.max(0, maxX - minX)
  const widths = labels.slice(0, n).map((l) => textWidth(ck, l, font, fallbackCharWidth))
  const maxWidth = Math.max(...widths)

  // Distance between neighbouring label positions (assumed even)
  const spacing = n > 1 ? Math.abs(positions[n - 1] - positions[0]) / (n - 1) : span
  const maxStep = Math.max(1, n - 1)
  // Ellipsized width that lets the first and last sit side by side
  const lastResortLimit = n > 1 ? Math.max(0, (span - gap) / 2) : span
  const step = spacing > 0 ? Math.ceil((maxWidth + gap) / spacing) : Infinity

  if (step <= maxStep) {
    const placed = place(Math.max(1, step), span)
    // Full-width labels work unless only one of them survived
    if (n === 1 || placed.length > 1) return placed
  }
  return place(maxStep, lastResortLimit)

  function place(step: number, limit: number): PlacedAxisLabel[] {
    const measure = (i: number) => {
      const text = widths[i] > limit ? truncateText(ck, labels[i], font, limit) : labels[i]
      const w = text === labels[i] ? widths[i] : textWidth(ck, text, font, fallbackCharWidth)
      const x = Math.max(minX + w / 2, Math.min(maxX - w / 2, positions[i]))
      return { index: i, text, x, w }
    }

    const candidates: number[] = []
    for (let i = 0; i < n; i += step) candidates.push(i)
    if (candidates[candidates.length - 1] !== n - 1) candidates.push(n - 1)

    // Greedy left-to-right pass on the clamped positions; the last label wins
    // over the one before it (but never over the first).
    const placed: Array<PlacedAxisLabel & { w: number }> = []
    for (const i of candidates) {
      const label = measure(i)
      let prev = placed[placed.length - 1]
      const overlaps = (p: typeof prev) => !!p && label.x - label.w / 2 < p.x + p.w / 2 + gap
      if (overlaps(prev)) {
        if (i !== n - 1 || placed.length <= 1) continue
        placed.pop()
        prev = placed[placed.length - 1]
        if (overlaps(prev)) continue
      }
      placed.push(label)
    }
    return placed.map(({ index, text, x }) => ({ index, text, x }))
  }
}
