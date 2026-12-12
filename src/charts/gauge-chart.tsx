"use client"

import { useCallback, useMemo } from "react"
import type { CanvasKit, Canvas, Typeface } from "canvaskit-wasm"
import { SkiaCanvas } from "../skia-canvas"
import {
  createColor,
  getThemeColors,
  detectDarkMode,
  type ColorTuple
} from "../utils/colors"
import { drawArcRing, drawLine } from "../primitives/shapes"
import { drawText, createFont } from "../primitives/text"
import { useAnimation, easing } from "../utils/animation"
import { degreesToRadians } from "../utils/math"
import { polarToCartesian, lerp } from "../utils/geometry"

export interface GaugeChartProps {
  value: number
  min?: number
  max?: number
  width?: number
  height?: number
  className?: string
  startAngle?: number // In degrees (default: 135)
  endAngle?: number // In degrees (default: 405)
  showValue?: boolean
  showLabels?: boolean
  showTicks?: boolean
  tickCount?: number
  /**
   * Gradient colors interpolated from `min` to `max` (used when no `thresholds`
   * are given). An empty array falls back to the default green/yellow/red.
   */
  colors?: ColorTuple[]
  /**
   * Color bands. Each threshold's `value` is the START of its band: the band
   * runs from that value up to the next threshold's value, and the last band
   * extends to `max`. Values below the first threshold use the first
   * threshold's color. The needle takes the color of the band it points into.
   */
  thresholds?: { value: number; color: ColorTuple }[]
  label?: string
  formatValue?: (value: number) => string
  animate?: boolean
  animationDuration?: number
  /** Accessible label for the canvas. Defaults to `label`, else "Gauge chart". */
  "aria-label"?: string
}

const DEFAULT_GAUGE_COLORS: ColorTuple[] = [
  [0.2, 0.8, 0.4, 1.0], // Green
  [1.0, 0.8, 0.0, 1.0], // Yellow
  [1.0, 0.3, 0.3, 1.0]  // Red
]

const defaultFormatValue = (v: number) => v.toFixed(0)

export function GaugeChart({
  value,
  min = 0,
  max = 100,
  width = 200,
  height = 160,
  className,
  startAngle = 135,
  endAngle = 405,
  showValue = true,
  showLabels = true,
  showTicks = true,
  tickCount = 5,
  colors,
  thresholds,
  label,
  formatValue = defaultFormatValue,
  animate = true,
  animationDuration = 500,
  "aria-label": ariaLabel
}: GaugeChartProps) {
  // Sanitize the range: non-finite bounds fall back to defaults, reversed bounds are swapped.
  let lo = Number.isFinite(min) ? min : 0
  let hi = Number.isFinite(max) ? max : 100
  if (lo > hi) [lo, hi] = [hi, lo]
  const span = hi - lo

  // Clamp value (non-finite values show as empty)
  const clampedValue = Number.isFinite(value) ? Math.max(lo, Math.min(hi, value)) : lo

  // Animate value
  const [animatedValue] = useAnimation(clampedValue, {
    duration: animate ? animationDuration : 0,
    easing: easing.easeOutCubic,
    immediate: !animate
  })

  // Gradient colors (empty array → defaults)
  const defaultColors: ColorTuple[] =
    colors && colors.length > 0 ? colors : DEFAULT_GAUGE_COLORS

  // Thresholds sorted ascending, non-finite values dropped
  const sortedThresholds = useMemo(
    () =>
      (thresholds ?? [])
        .filter((t) => Number.isFinite(t.value))
        .sort((a, b) => a.value - b.value),
    [thresholds]
  )

  // Fraction [0, 1] of the gauge covered by `val`. A degenerate range (min === max) is empty.
  const toFraction = useCallback(
    (val: number): number => {
      if (!(span > 0) || !Number.isFinite(val)) return 0
      return Math.max(0, Math.min(1, (val - lo) / span))
    },
    [lo, span]
  )

  // Get color at a specific value
  const getColorAtValue = useCallback(
    (val: number): ColorTuple => {
      if (sortedThresholds.length > 0) {
        // Thresholds are band start values; below the first band use its color
        for (let i = sortedThresholds.length - 1; i >= 0; i--) {
          if (val >= sortedThresholds[i].value) {
            return sortedThresholds[i].color
          }
        }
        return sortedThresholds[0].color
      }

      // Use gradient colors
      if (defaultColors.length === 1) return defaultColors[0]
      const colorIndex = toFraction(val) * (defaultColors.length - 1)
      const i = Math.floor(colorIndex)
      const t = colorIndex - i

      if (i >= defaultColors.length - 1) return defaultColors[defaultColors.length - 1]

      return [
        lerp(defaultColors[i][0], defaultColors[i + 1][0], t),
        lerp(defaultColors[i][1], defaultColors[i + 1][1], t),
        lerp(defaultColors[i][2], defaultColors[i + 1][2], t),
        1.0
      ]
    },
    [toFraction, defaultColors, sortedThresholds]
  )

  const draw = useCallback(
    (canvas: Canvas, ck: CanvasKit, w: number, h: number, typeface: Typeface | null) => {
      const isDark = detectDarkMode()
      const theme = getThemeColors(isDark)

      // Clear background
      canvas.clear(createColor(ck, theme.background))

      // Calculate dimensions
      const cx = w / 2
      const cy = h * 0.65
      const outerRadius = Math.min(w / 2, h * 0.6) - 10
      const arcWidth = outerRadius * 0.15
      const innerRadius = outerRadius - arcWidth

      // Draw track
      const trackPaint = new ck.Paint()
      trackPaint.setColor(createColor(ck, theme.grid))
      trackPaint.setAntiAlias(true)

      drawArcRing(
        canvas,
        ck,
        cx,
        cy,
        innerRadius,
        outerRadius,
        startAngle,
        endAngle - startAngle,
        trackPaint
      )
      trackPaint.delete()

      const sweep = endAngle - startAngle
      const angleAt = (val: number) => startAngle + toFraction(val) * sweep
      const valueAngle = angleAt(animatedValue)

      // Draw colored arc segments
      if (sortedThresholds.length > 0) {
        // Each threshold starts a band that ends at the next threshold (the last ends at max).
        // The region below the first threshold takes the first threshold's color.
        for (let i = 0; i < sortedThresholds.length; i++) {
          const bandStart = i === 0 ? lo : sortedThresholds[i].value
          const bandEnd = i + 1 < sortedThresholds.length ? sortedThresholds[i + 1].value : hi
          const segmentStart = angleAt(bandStart)
          const fillEnd = Math.min(angleAt(bandEnd), valueAngle)

          if (fillEnd > segmentStart) {
            const segmentPaint = new ck.Paint()
            segmentPaint.setColor(createColor(ck, sortedThresholds[i].color))
            segmentPaint.setAntiAlias(true)
            drawArcRing(
              canvas,
              ck,
              cx,
              cy,
              innerRadius,
              outerRadius,
              segmentStart,
              fillEnd - segmentStart,
              segmentPaint
            )
            segmentPaint.delete()
          }
        }
      } else {
        // Draw gradient fill
        const sweepAngle = valueAngle - startAngle

        if (sweepAngle > 0) {
          // Draw in small segments for gradient effect
          const segments = Math.ceil(sweepAngle / 5)
          for (let i = 0; i < segments; i++) {
            const segStart = startAngle + (i / segments) * sweepAngle
            const segEnd = startAngle + ((i + 1) / segments) * sweepAngle
            const segValue = lo + ((i + 0.5) / segments) * (animatedValue - lo)
            const segColor = getColorAtValue(segValue)

            const segPaint = new ck.Paint()
            segPaint.setColor(createColor(ck, segColor))
            segPaint.setAntiAlias(true)

            drawArcRing(
              canvas,
              ck,
              cx,
              cy,
              innerRadius,
              outerRadius,
              segStart,
              segEnd - segStart + 0.5, // Slight overlap to prevent gaps
              segPaint
            )
            segPaint.delete()
          }
        }
      }

      // Draw ticks
      if (showTicks) {
        const tickPaint = new ck.Paint()
        tickPaint.setColor(createColor(ck, theme.textMuted))
        tickPaint.setStrokeWidth(1)
        tickPaint.setAntiAlias(true)

        // tickCount < 1 (or non-finite) draws no ticks
        const ticks = Number.isFinite(tickCount) ? Math.floor(tickCount) : 0
        for (let i = 0; ticks >= 1 && i <= ticks; i++) {
          const tickAngle = startAngle + (i / ticks) * sweep
          const tickAngleRad = degreesToRadians(tickAngle)

          const isMajor = i === 0 || i === ticks || i === Math.floor(ticks / 2)
          const tickLength = isMajor ? 8 : 5

          const tickStart = polarToCartesian(cx, cy, outerRadius + 2, tickAngleRad)
          const tickEnd = polarToCartesian(cx, cy, outerRadius + 2 + tickLength, tickAngleRad)

          drawLine(canvas, ck, tickStart.x, tickStart.y, tickEnd.x, tickEnd.y, tickPaint)
        }

        tickPaint.delete()
      }

      // Draw labels at min/max
      if (showLabels) {
        const labelFont = createFont(ck, typeface, 10)
        const labelPaint = new ck.Paint()
        labelPaint.setColor(createColor(ck, theme.textMuted))
        labelPaint.setAntiAlias(true)

        // Min label
        const minAngleRad = degreesToRadians(startAngle)
        const minPos = polarToCartesian(cx, cy, outerRadius + 18, minAngleRad)
        drawText(canvas, ck, formatValue(lo), minPos.x, minPos.y + 4, labelFont, labelPaint, "center")

        // Max label
        const maxAngleRad = degreesToRadians(endAngle)
        const maxPos = polarToCartesian(cx, cy, outerRadius + 18, maxAngleRad)
        drawText(canvas, ck, formatValue(hi), maxPos.x, maxPos.y + 4, labelFont, labelPaint, "center")

        labelFont.delete()
        labelPaint.delete()
      }

      // Draw needle
      const needleAngleRad = degreesToRadians(valueAngle)
      const needleLength = innerRadius - 8

      const needlePaint = new ck.Paint()
      needlePaint.setColor(createColor(ck, getColorAtValue(animatedValue)))
      needlePaint.setStrokeWidth(3)
      needlePaint.setStrokeCap(ck.StrokeCap.Round)
      needlePaint.setAntiAlias(true)

      const needleEnd = polarToCartesian(cx, cy, needleLength, needleAngleRad)
      drawLine(canvas, ck, cx, cy, needleEnd.x, needleEnd.y, needlePaint)

      // Draw center dot
      canvas.drawCircle(cx, cy, 6, needlePaint)
      needlePaint.delete()

      // Draw center overlay
      const centerPaint = new ck.Paint()
      centerPaint.setColor(createColor(ck, theme.background))
      centerPaint.setAntiAlias(true)
      canvas.drawCircle(cx, cy, 4, centerPaint)
      centerPaint.delete()

      // Draw value
      if (showValue) {
        const valueFont = createFont(ck, typeface, 24)
        const valuePaint = new ck.Paint()
        valuePaint.setColor(createColor(ck, theme.text))
        valuePaint.setAntiAlias(true)

        drawText(
          canvas,
          ck,
          formatValue(animatedValue),
          cx,
          cy + innerRadius * 0.4,
          valueFont,
          valuePaint,
          "center"
        )

        valueFont.delete()
        valuePaint.delete()
      }

      // Draw label
      if (label) {
        const labelFont = createFont(ck, typeface, 12)
        const labelPaint = new ck.Paint()
        labelPaint.setColor(createColor(ck, theme.textMuted))
        labelPaint.setAntiAlias(true)

        drawText(
          canvas,
          ck,
          label,
          cx,
          h - 8,
          labelFont,
          labelPaint,
          "center"
        )

        labelFont.delete()
        labelPaint.delete()
      }
    },
    [
      animatedValue,
      lo,
      hi,
      toFraction,
      sortedThresholds,
      startAngle,
      endAngle,
      showValue,
      showLabels,
      showTicks,
      tickCount,
      label,
      formatValue,
      getColorAtValue
    ]
  )

  return (
    <SkiaCanvas
      width={width}
      height={height}
      className={className}
      onDraw={draw}
      aria-label={ariaLabel ?? label ?? "Gauge chart"}
    />
  )
}
