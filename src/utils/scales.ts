// Linear scale - maps data values to pixel coordinates
export interface LinearScale {
  domain: [number, number] // Data range [min, max]
  range: [number, number] // Pixel range [start, end]
}

export function createLinearScale(
  domain: [number, number],
  range: [number, number]
): LinearScale {
  return { domain, range }
}

export function scaleValue(scale: LinearScale, value: number): number {
  const [dMin, dMax] = scale.domain
  const [rMin, rMax] = scale.range
  const ratio = (value - dMin) / (dMax - dMin || 1)
  return rMin + ratio * (rMax - rMin)
}

export function invertScale(scale: LinearScale, pixel: number): number {
  const [dMin, dMax] = scale.domain
  const [rMin, rMax] = scale.range
  const ratio = (pixel - rMin) / (rMax - rMin || 1)
  return dMin + ratio * (dMax - dMin)
}

/** Hard cap on generated ticks, so pathological domains can never loop forever. */
const MAX_TICKS = 1000

// Calculate nice axis ticks
/**
 * Returns "nice" tick values between `min` and `max` (inclusive).
 *
 * Degenerate input never throws or loops:
 * - non-finite `min`/`max` → `[]` (or the single finite bound)
 * - `min === max` → `[min]`
 * - `min > max` → bounds are swapped
 * - `targetCount <= 0` / non-finite → treated as 1
 * - the result never exceeds 1000 ticks, even when the step is below the
 *   floating-point resolution of `min` (e.g. values near 1e16).
 */
export function calculateTicks(
  min: number,
  max: number,
  targetCount: number = 5
): number[] {
  const minOk = Number.isFinite(min)
  const maxOk = Number.isFinite(max)
  if (!minOk && !maxOk) return []
  if (!minOk) return [max]
  if (!maxOk) return [min]
  if (min > max) [min, max] = [max, min]

  const range = max - min
  if (range === 0) return [min]
  if (!Number.isFinite(range)) return [min, max]

  const count = Number.isFinite(targetCount) && targetCount >= 1 ? targetCount : 1

  // Calculate step size
  const roughStep = range / count
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)))
  const normalized = roughStep / magnitude

  let step: number
  if (normalized <= 1.5) step = magnitude
  else if (normalized <= 3) step = 2 * magnitude
  else if (normalized <= 7) step = 5 * magnitude
  else step = 10 * magnitude

  if (!(step > 0) || !Number.isFinite(step)) return [min, max]

  // Generate ticks by index (not by accumulation) so a step smaller than the
  // float resolution of `min` cannot stall the loop.
  const ticks: number[] = []
  const startIndex = Math.ceil(min / step)
  for (let i = 0; i < MAX_TICKS; i++) {
    const tick = (startIndex + i) * step
    if (tick > max) break
    if (ticks.length > 0 && tick <= ticks[ticks.length - 1]) break
    ticks.push(tick)
  }

  return ticks
}

// Calculate domain from data with padding
/**
 * Computes a padded `[min, max]` domain for `values`.
 * Non-finite values are ignored; if no finite values remain the domain is `[0, 1]`.
 * A degenerate (all-equal) domain is expanded around the value.
 */
export function calculateDomain(
  values: number[],
  padding: number = 0.1
): [number, number] {
  let min = Infinity
  let max = -Infinity
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (!Number.isFinite(v)) continue
    if (v < min) min = v
    if (v > max) max = v
  }

  if (min > max) return [0, 1]

  // Handle case where all values are the same
  if (min === max) {
    const offset = min === 0 ? 1 : Math.abs(min) * 0.1
    return [min - offset, max + offset]
  }

  const range = max - min
  const pad = Number.isFinite(padding) ? range * padding : 0

  // For positive-only data, don't go below 0
  if (min >= 0) {
    return [Math.max(0, min - pad), max + pad]
  }

  return [min - pad, max + pad]
}

// Format number for axis labels
export function formatAxisValue(value: number): string {
  const absValue = Math.abs(value)

  if (absValue >= 1_000_000) {
    return (value / 1_000_000).toFixed(1) + "M"
  }
  if (absValue >= 1_000) {
    return (value / 1_000).toFixed(1) + "K"
  }
  if (absValue < 1 && absValue > 0) {
    return value.toFixed(2)
  }
  if (Number.isInteger(value)) {
    return value.toString()
  }
  return value.toFixed(1)
}

// Format percentage
export function formatPercent(value: number, decimals: number = 0): string {
  return (value * 100).toFixed(decimals) + "%"
}

// Format duration in ms
export function formatDuration(ms: number): string {
  if (ms < 1) return "<1ms"
  if (ms < 1000) return Math.round(ms) + "ms"
  return (ms / 1000).toFixed(2) + "s"
}
