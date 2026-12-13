/**
 * Internal helpers shared by the widgets. Not part of the public API
 * (not re-exported from the widgets index).
 */

import { useCallback, useState, type CSSProperties, type FocusEvent } from "react"
import type { CanvasKit, Canvas } from "canvaskit-wasm"
import { createColor, type ColorTuple } from "../utils/colors"
import { roundToStep } from "../utils/math"

/** Default value formatter for integer-ish widgets (module constant: stable identity). */
export const formatInteger = (v: number): string => v.toFixed(0)

/** Default accent used by the interactive widgets. */
export const DEFAULT_ACCENT: ColorTuple = [0.2, 0.6, 1.0, 1.0]

/**
 * Fraction of `value` within [min, max], clamped to [0, 1].
 * Returns 0 when the range is empty (min === max) or any input is non-finite.
 */
export function valueToRatio(value: number, min: number, max: number): number {
  const range = max - min
  if (!(range > 0) && !(range < 0)) return 0
  const r = (value - min) / range
  if (!Number.isFinite(r)) return 0
  return r < 0 ? 0 : r > 1 ? 1 : r
}

/**
 * Snaps `value` to the `step` grid counted from the lower bound (so min = 1,
 * step = 2 gives 1, 3, 5, ...) and clamps it into [min, max]. Float error is
 * rounded away (see `roundToStep`).
 */
export function snapToStep(value: number, step: number, min: number, max: number): number {
  const lo = Math.min(min, max)
  const hi = Math.max(min, max)
  const snapped = roundToStep(value, step, lo)
  return snapped < lo ? lo : snapped > hi ? hi : snapped
}

/**
 * Map a pointer offset from the knob center to a knob angle.
 *
 * Angles use Skia's convention (degrees, 0 = right / 3 o'clock, increasing
 * clockwise because y points down), exactly as the knob draws its arc and
 * indicator. The result lies in [startAngle, endAngle] (or the reverse range
 * for a negative sweep): pointer directions inside the sweep map to the angle
 * the indicator would point at; directions in the dead zone snap to the
 * nearer end of the sweep.
 */
export function pointerToKnobAngle(
  dx: number,
  dy: number,
  startAngle: number,
  endAngle: number
): number {
  const sweep = endAngle - startAngle
  if (sweep === 0 || !Number.isFinite(sweep)) return startAngle
  if (dx === 0 && dy === 0) return startAngle

  const pointer = (Math.atan2(dy, dx) * 180) / Math.PI // (-180, 180]
  const dir = sweep > 0 ? 1 : -1
  const absSweep = Math.abs(sweep)

  // Angular distance travelled from startAngle in the sweep direction, [0, 360)
  let rel = ((pointer - startAngle) * dir) % 360
  if (rel < 0) rel += 360

  if (rel <= absSweep) return startAngle + dir * rel

  // Dead zone: snap to whichever end is angularly closer
  const pastEnd = rel - absSweep
  const beforeStart = 360 - rel
  return pastEnd <= beforeStart ? endAngle : startAngle
}

/** Raw pointer angle in Skia degrees (-180, 180], for delta-based dragging. */
export function pointerAngle(dx: number, dy: number): number {
  return (Math.atan2(dy, dx) * 180) / Math.PI
}

/** Draw a keyboard focus ring (circle) on a canvas. */
export function drawFocusRingCircle(
  canvas: Canvas,
  ck: CanvasKit,
  cx: number,
  cy: number,
  radius: number,
  color: ColorTuple
): void {
  const paint = new ck.Paint()
  paint.setColor(createColor(ck, [color[0], color[1], color[2], 1]))
  paint.setStyle(ck.PaintStyle.Stroke)
  paint.setStrokeWidth(2)
  paint.setAntiAlias(true)
  canvas.drawCircle(cx, cy, Math.max(0, radius), paint)
  paint.delete()
}

/** Draw a keyboard focus ring (rounded rect) on a canvas. */
export function drawFocusRingRect(
  canvas: Canvas,
  ck: CanvasKit,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  color: ColorTuple
): void {
  const paint = new ck.Paint()
  paint.setColor(createColor(ck, [color[0], color[1], color[2], 1]))
  paint.setStyle(ck.PaintStyle.Stroke)
  paint.setStrokeWidth(2)
  paint.setAntiAlias(true)
  canvas.drawRRect(ck.RRectXY(ck.XYWHRect(x, y, Math.max(0, w), Math.max(0, h)), radius, radius), paint)
  paint.delete()
}

function isFocusVisible(el: Element): boolean {
  try {
    return el.matches(":focus-visible")
  } catch {
    return true
  }
}

/**
 * Tracks whether an element has *keyboard-visible* focus (`:focus-visible`),
 * so widgets can draw a focus ring in the canvas without showing it on every
 * mouse click.
 */
export function useFocusVisible(): {
  focused: boolean
  onFocus: (e: FocusEvent<Element>) => void
  onBlur: () => void
} {
  const [focused, setFocused] = useState(false)
  const onFocus = useCallback((e: FocusEvent<Element>) => {
    setFocused(isFocusVisible(e.currentTarget))
  }, [])
  const onBlur = useCallback(() => setFocused(false), [])
  return { focused, onFocus, onBlur }
}

/** Visually hidden (but accessible and focusable) element style. */
export const visuallyHiddenStyle: CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  border: 0,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap"
}

/**
 * Style for a transparent native control laid over a canvas hit region. It is
 * focusable and exposed to assistive tech, while pointer input falls through
 * to the canvas underneath.
 */
export function overlayStyle(x: number, y: number, w: number, h: number): CSSProperties {
  return {
    position: "absolute",
    left: x,
    top: y,
    width: Math.max(1, w),
    height: Math.max(1, h),
    margin: 0,
    padding: 0,
    border: 0,
    opacity: 0,
    pointerEvents: "none",
    appearance: "none",
    background: "transparent"
  }
}

/**
 * Places two labels centred near `a` and `b` (a <= b) along one axis so they
 * do not overlap and stay inside [lo, hi]. `aHalf` / `bHalf` are the labels'
 * half extents along that axis. When they are too close they are pushed apart
 * around their midpoint; returns null when both cannot fit with `gap` between
 * them, in which case the caller should draw a single combined label.
 */
export function separateLabels(
  a: number,
  aHalf: number,
  b: number,
  bHalf: number,
  gap: number,
  lo: number,
  hi: number
): [number, number] | null {
  if (2 * (aHalf + bHalf) + gap > hi - lo) return null
  let ca = Math.max(lo + aHalf, Math.min(hi - aHalf, a))
  let cb = Math.max(lo + bHalf, Math.min(hi - bHalf, b))
  const minDistance = aHalf + gap + bHalf
  if (cb - ca < minDistance) {
    const mid = (ca + cb) / 2
    ca = mid - minDistance / 2
    cb = mid + minDistance / 2
    // Shift the pair back inside the bounds
    if (ca - aHalf < lo) {
      cb += lo - (ca - aHalf)
      ca = lo + aHalf
    }
    if (cb + bHalf > hi) {
      ca -= cb + bHalf - hi
      cb = hi - bHalf
    }
  }
  return [ca, cb]
}

/**
 * `aria-label` for a widget: the caller's label, or `fallback` when the
 * widget has neither `aria-label` nor `aria-labelledby` (ARIA requires these
 * roles to have an accessible name). Pass a descriptive label in real UIs.
 */
export function widgetLabel(
  ariaLabel: string | undefined,
  ariaLabelledBy: string | undefined,
  fallback: string
): string | undefined {
  return ariaLabel ?? (ariaLabelledBy ? undefined : fallback)
}
