"use client"

import { useCallback, useMemo } from "react"
import type { CanvasKit, Canvas, Typeface } from "canvaskit-wasm"
import { SkiaCanvas } from "../skia-canvas"
import {
  createLinearScale,
  scaleValue,
  calculateDomain
} from "../utils/scales"
import {
  createColor,
  withAlpha,
  type ColorTuple
} from "../utils/colors"

export interface SparklineChartProps {
  data: number[]
  width?: number
  height?: number
  className?: string
  type?: "line" | "bar" | "area"
  color?: ColorTuple
  showMinMax?: boolean
  showLast?: boolean
  fill?: boolean
  strokeWidth?: number
  curveType?: "linear" | "smooth"
  /** Accessible label for the canvas. Defaults to "Sparkline". */
  "aria-label"?: string
}

const DEFAULT_SPARK_COLOR: ColorTuple = [0.2, 0.6, 1.0, 1.0]
const MIN_COLOR: ColorTuple = [1, 0.3, 0.3, 1]
const MAX_COLOR: ColorTuple = [0.2, 0.8, 0.4, 1]

export function SparklineChart({
  data,
  width = 120,
  height = 32,
  className,
  type = "line",
  color,
  showMinMax = false,
  showLast = false,
  fill = false,
  strokeWidth = 1.5,
  curveType = "linear",
  "aria-label": ariaLabel
}: SparklineChartProps) {
  // Calculate domain (non-finite values are ignored and drawn as gaps)
  const { yDomain, minIndex, maxIndex, lastIndex } = useMemo(() => {
    let minIdx = -1
    let maxIdx = -1
    let lastIdx = -1

    for (let i = 0; i < data.length; i++) {
      const v = data[i]
      if (!Number.isFinite(v)) continue
      lastIdx = i
      if (minIdx === -1 || v < data[minIdx]) minIdx = i
      if (maxIdx === -1 || v > data[maxIdx]) maxIdx = i
    }

    if (minIdx === -1) {
      return { yDomain: [0, 1] as [number, number], minIndex: -1, maxIndex: -1, lastIndex: -1 }
    }

    return {
      yDomain: calculateDomain([data[minIdx], data[maxIdx]], 0.05) as [number, number],
      minIndex: minIdx,
      maxIndex: maxIdx,
      lastIndex: lastIdx
    }
  }, [data])

  const draw = useCallback(
    (canvas: Canvas, ck: CanvasKit, w: number, h: number, _typeface: Typeface | null) => {
      // Clear background
      canvas.clear(createColor(ck, [0, 0, 0, 0]))

      // Nothing finite to draw
      if (lastIndex === -1) return

      const sparkColor = color || DEFAULT_SPARK_COLOR
      const padding = showMinMax || showLast ? 4 : 2
      const n = data.length

      const yScale = createLinearScale(yDomain, [h - padding, padding])
      const isValid = (i: number) => Number.isFinite(data[i])

      if (type === "bar") {
        // Each value gets an equal slot; bars are centred in their slot so the
        // first/last (or a single) bar is never clipped by the canvas edge.
        const slot = (w - padding * 2) / n
        const barWidth = Math.max(1, slot - 1)
        const barPaint = new ck.Paint()
        barPaint.setAntiAlias(true)
        // Bars grow from zero: up for positive values, down for negative ones.
        // When zero lies outside the domain (all-positive / all-negative
        // data) the nearest domain edge is the baseline.
        const baseline = scaleValue(yScale, Math.min(Math.max(0, yDomain[0]), yDomain[1]))

        data.forEach((value, i) => {
          if (!isValid(i)) return
          const x = padding + slot * (i + 0.5) - barWidth / 2
          const y = scaleValue(yScale, value)

          // Color based on position
          if (showMinMax && i === minIndex) {
            barPaint.setColor(createColor(ck, MIN_COLOR))
          } else if (showMinMax && i === maxIndex) {
            barPaint.setColor(createColor(ck, MAX_COLOR))
          } else {
            barPaint.setColor(createColor(ck, sparkColor))
          }

          canvas.drawRect(ck.LTRBRect(x, Math.min(y, baseline), x + barWidth, Math.max(y, baseline)), barPaint)
        })

        barPaint.delete()
        return
      }

      // Line / area. A single point sits in the horizontal centre.
      const xScale = createLinearScale([0, Math.max(1, n - 1)], [padding, w - padding])
      const xAt = (i: number) => (n === 1 ? w / 2 : scaleValue(xScale, i))
      const yAt = (i: number) => scaleValue(yScale, data[i])

      let finiteCount = 0
      for (let i = 0; i < n; i++) if (isValid(i)) finiteCount++

      if (finiteCount === 1) {
        // No segment to stroke: draw the lone value as a dot
        const dotPaint = new ck.Paint()
        dotPaint.setColor(createColor(ck, sparkColor))
        dotPaint.setAntiAlias(true)
        canvas.drawCircle(xAt(lastIndex), yAt(lastIndex), Math.max(2, strokeWidth * 1.5), dotPaint)
        dotPaint.delete()
      } else {
        // Build line path; non-finite values break the line
        const pathBuilder = new ck.PathBuilder()
        let prev = -1
        for (let i = 0; i < n; i++) {
          if (!isValid(i)) {
            prev = -1
            continue
          }
          const x = xAt(i)
          const y = yAt(i)
          if (prev === -1) {
            pathBuilder.moveTo(x, y)
          } else if (curveType === "smooth") {
            // Smooth curve using quadratic bezier
            const prevX = xAt(prev)
            const prevY = yAt(prev)
            const cpX = (prevX + x) / 2
            pathBuilder.quadTo(cpX, prevY, cpX, (prevY + y) / 2)
            pathBuilder.quadTo(cpX, y, x, y)
          } else {
            pathBuilder.lineTo(x, y)
          }
          prev = i
        }
        const path = pathBuilder.detachAndDelete()

        // Draw fill if enabled or type is area (spans gaps between finite values)
        if (fill || type === "area") {
          const fillBuilder = new ck.PathBuilder()
          let first = -1
          for (let i = 0; i < n; i++) {
            if (!isValid(i)) continue
            if (first === -1) {
              first = i
              fillBuilder.moveTo(xAt(i), h - padding)
            }
            fillBuilder.lineTo(xAt(i), yAt(i))
          }
          fillBuilder.lineTo(xAt(lastIndex), h - padding)
          fillBuilder.close()
          const fillPath = fillBuilder.detachAndDelete()

          const fillPaint = new ck.Paint()
          fillPaint.setColor(createColor(ck, withAlpha(sparkColor, 0.2)))
          fillPaint.setAntiAlias(true)

          canvas.drawPath(fillPath, fillPaint)
          fillPath.delete()
          fillPaint.delete()
        }

        // Draw line
        const linePaint = new ck.Paint()
        linePaint.setColor(createColor(ck, sparkColor))
        linePaint.setStrokeWidth(strokeWidth)
        linePaint.setStyle(ck.PaintStyle.Stroke)
        linePaint.setAntiAlias(true)
        linePaint.setStrokeCap(ck.StrokeCap.Round)
        linePaint.setStrokeJoin(ck.StrokeJoin.Round)

        canvas.drawPath(path, linePaint)
        path.delete()
        linePaint.delete()
      }

      // Draw min/max points
      if (showMinMax) {
        const pointPaint = new ck.Paint()
        pointPaint.setAntiAlias(true)

        pointPaint.setColor(createColor(ck, MIN_COLOR))
        canvas.drawCircle(xAt(minIndex), yAt(minIndex), 3, pointPaint)

        pointPaint.setColor(createColor(ck, MAX_COLOR))
        canvas.drawCircle(xAt(maxIndex), yAt(maxIndex), 3, pointPaint)

        pointPaint.delete()
      }

      // Draw last point
      if (showLast) {
        const pointPaint = new ck.Paint()
        pointPaint.setColor(createColor(ck, sparkColor))
        pointPaint.setAntiAlias(true)
        canvas.drawCircle(xAt(lastIndex), yAt(lastIndex), 3, pointPaint)
        pointPaint.delete()
      }
    },
    [data, yDomain, minIndex, maxIndex, lastIndex, type, color, showMinMax, showLast, fill, strokeWidth, curveType]
  )

  return (
    <SkiaCanvas
      width={width}
      height={height}
      className={className}
      onDraw={draw}
      aria-label={ariaLabel ?? "Sparkline"}
    />
  )
}
