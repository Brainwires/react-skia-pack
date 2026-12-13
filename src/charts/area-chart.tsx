"use client"

import { useCallback, useMemo } from "react"
import type { CanvasKit, Canvas, Typeface } from "canvaskit-wasm"
import { SkiaCanvas } from "../skia-canvas"
import { textWidth } from "../internal/text-width"
import { layoutAxisLabels } from "../internal/axis-labels"
import { drawText } from "../primitives/text"
import {
  createLinearScale,
  scaleValue,
  calculateTicks,
  calculateDomain,
  formatAxisValue
} from "../utils/scales"
import {
  getSeriesColor,
  createColor,
  getThemeColors,
  detectDarkMode,
  withAlpha,
  type ColorTuple
} from "../utils/colors"
import { makeTextBlob } from "../internal/shaping"

export interface AreaChartDataPoint {
  x: number | string
  y: number
}

export interface AreaChartSeries {
  name: string
  data: AreaChartDataPoint[]
  color?: ColorTuple
}

export interface AreaChartProps {
  series: AreaChartSeries[]
  width?: number
  height?: number
  className?: string
  showGrid?: boolean
  showLegend?: boolean
  showPoints?: boolean
  stacked?: boolean
  gradient?: boolean
  xAxisLabels?: string[]
  formatXLabel?: (value: number | string) => string
  formatYLabel?: (value: number) => string
  /** Accessible label for the canvas. Defaults to "Area chart". */
  "aria-label"?: string
}

const PADDING = { top: 20, right: 20, bottom: 26, left: 50 }
/** Font size of the x / y tick labels. */
const TICK_FONT_SIZE = 10
/** Gap between the x axis line and the top of its tick labels. */
const X_TICK_GAP = 4
/** Height of the legend row below the x tick labels. */
const LEGEND_HEIGHT = 20

export function AreaChart({
  series,
  width = 400,
  height = 300,
  className,
  showGrid = true,
  showLegend = true,
  showPoints = false,
  stacked = false,
  gradient = true,
  xAxisLabels,
  formatXLabel = String,
  formatYLabel = formatAxisValue,
  "aria-label": ariaLabel
}: AreaChartProps) {
  // Process series with colors
  const processedSeries = useMemo(() => {
    return series.map((s, i) => ({
      ...s,
      color: s.color || getSeriesColor(i)
    }))
  }, [series])

  // Calculate domains
  const { xDomain, yDomain, stackedData } = useMemo(() => {
    if (processedSeries.length === 0) {
      return {
        xDomain: [0, 1] as [number, number],
        yDomain: [0, 1] as [number, number],
        stackedData: []
      }
    }

    // Get all x values (numeric, finite only; string x values are positioned by index)
    let minX = Infinity
    let maxX = -Infinity
    for (const s of processedSeries) {
      for (const d of s.data) {
        const x = typeof d.x === "number" ? d.x : 0
        if (!Number.isFinite(x)) continue
        if (x < minX) minX = x
        if (x > maxX) maxX = x
      }
    }
    if (minX > maxX) {
      // No usable x values (all series empty)
      minX = 0
      maxX = 1
    }

    // Calculate stacked data (cumulative sums per point index)
    const numPoints = processedSeries[0]?.data.length || 0
    const cumulativeRows: number[][] = []

    for (let i = 0; i < numPoints; i++) {
      const values: number[] = []
      let cumulative = 0
      for (const s of processedSeries) {
        const value = s.data[i]?.y
        cumulative += Number.isFinite(value) ? (value as number) : 0
        values.push(cumulative)
      }
      cumulativeRows.push(values)
    }

    let allY: number[]
    if (stacked && cumulativeRows.length > 0) {
      // For stacked, use cumulative values
      allY = cumulativeRows.flatMap((row) => row)
    } else {
      allY = processedSeries.flatMap((s) => s.data.map((d) => d.y))
    }

    const [yMin, yMax] = calculateDomain(allY, 0.1)

    return {
      xDomain: [minX, maxX] as [number, number],
      yDomain: [Math.min(0, yMin), yMax] as [number, number],
      stackedData: cumulativeRows
    }
  }, [processedSeries, stacked])

  const draw = useCallback(
    (canvas: Canvas, ck: CanvasKit, w: number, h: number, typeface: Typeface | null) => {
      const isDark = detectDarkMode()
      const theme = getThemeColors(isDark)

      // Clear background
      canvas.clear(createColor(ck, theme.background))

      const chartWidth = w - PADDING.left - PADDING.right
      const chartHeight = h - PADDING.top - PADDING.bottom
      const legendHeight = showLegend ? LEGEND_HEIGHT : 0

      const hasData = processedSeries.some((s) => s.data.length > 0)

      // Create scales
      const xScale = createLinearScale(xDomain, [
        PADDING.left,
        PADDING.left + chartWidth
      ])
      const yScale = createLinearScale(yDomain, [
        PADDING.top + chartHeight - legendHeight,
        PADDING.top
      ])

      // Create paints
      const gridPaint = new ck.Paint()
      gridPaint.setColor(createColor(ck, theme.grid))
      gridPaint.setStrokeWidth(1)
      gridPaint.setStyle(ck.PaintStyle.Stroke)
      gridPaint.setAntiAlias(true)

      const axisPaint = new ck.Paint()
      axisPaint.setColor(createColor(ck, theme.border))
      axisPaint.setStrokeWidth(1)
      axisPaint.setStyle(ck.PaintStyle.Stroke)
      axisPaint.setAntiAlias(true)

      const textPaint = new ck.Paint()
      textPaint.setColor(createColor(ck, theme.textMuted))
      textPaint.setAntiAlias(true)

      // Draw grid
      if (showGrid) {
        const yTicks = calculateTicks(yDomain[0], yDomain[1], 5)
        yTicks.forEach((tick) => {
          const y = scaleValue(yScale, tick)
          const pathBuilder = new ck.PathBuilder()
          pathBuilder.moveTo(PADDING.left, y)
          pathBuilder.lineTo(PADDING.left + chartWidth, y)
          const path = pathBuilder.detachAndDelete()
          canvas.drawPath(path, gridPaint)
          path.delete()
        })
      }

      // Draw axes
      const axisPathBuilder = new ck.PathBuilder()
      axisPathBuilder.moveTo(PADDING.left, PADDING.top)
      axisPathBuilder.lineTo(PADDING.left, PADDING.top + chartHeight - legendHeight)
      axisPathBuilder.lineTo(
        PADDING.left + chartWidth,
        PADDING.top + chartHeight - legendHeight
      )
      const axisPath = axisPathBuilder.detachAndDelete()
      canvas.drawPath(axisPath, axisPaint)
      axisPath.delete()

      // Draw axis labels
      const font = new ck.Font(typeface, TICK_FONT_SIZE)

      // Y-axis labels
      const yTicks = calculateTicks(yDomain[0], yDomain[1], 5)
      yTicks.forEach((tick) => {
        const y = scaleValue(yScale, tick)
        const label = formatYLabel(tick)
        const blob = makeTextBlob(ck, label, font)
        if (blob) {
          canvas.drawTextBlob(blob, 5, y + 3, textPaint)
          blob.delete()
        }
      })

      // X-axis labels
      const numPoints = processedSeries[0]?.data.length || 0
      const pointX = (dataPoint: AreaChartDataPoint, i: number, count: number) =>
        typeof dataPoint.x === "number" && Number.isFinite(dataPoint.x)
          ? scaleValue(xScale, dataPoint.x)
          : PADDING.left + (count > 1 ? i / (count - 1) : 0.5) * chartWidth
      // Every Nth label at full width, centred on its point, just under the axis
      if (numPoints > 0) {
        const xLabelY = PADDING.top + chartHeight - legendHeight + X_TICK_GAP + TICK_FONT_SIZE
        const firstSeries = processedSeries[0].data
        const labels = firstSeries.map((d, i) => xAxisLabels?.[i] || formatXLabel(d.x))
        const positions = firstSeries.map((d, i) => pointX(d, i, numPoints))
        for (const { text, x } of layoutAxisLabels(ck, font, labels, positions, { minX: 0, maxX: w })) {
          drawText(canvas, ck, text, x, xLabelY, font, textPaint, "center")
        }
      }

      // Draw areas (in reverse order so first series is on top)
      const baselineY = scaleValue(yScale, 0)

      for (let seriesIdx = hasData ? processedSeries.length - 1 : -1; seriesIdx >= 0; seriesIdx--) {
        const s = processedSeries[seriesIdx]
        // Get points
        const points: { x: number; y: number }[] = []
        for (let i = 0; i < s.data.length; i++) {
          const dataPoint = s.data[i]
          const x = pointX(dataPoint, i, s.data.length)

          let y: number
          if (stacked && stackedData.length > 0) {
            const stackValue = stackedData[i]?.[seriesIdx] || 0
            y = scaleValue(yScale, stackValue)
          } else {
            // Non-finite values are drawn at the baseline rather than poisoning the path
            y = scaleValue(yScale, Number.isFinite(dataPoint.y) ? dataPoint.y : 0)
          }

          points.push({ x, y })
        }

        if (points.length === 0) continue

        // Calculate baseline for stacked areas
        const baselinePoints: { x: number; y: number }[] = []
        if (stacked && seriesIdx > 0) {
          for (let i = 0; i < s.data.length; i++) {
            const dataPoint = s.data[i]
            const x = pointX(dataPoint, i, s.data.length)

            const prevStackValue = stackedData[i]?.[seriesIdx - 1] || 0
            const y = scaleValue(yScale, prevStackValue)
            baselinePoints.push({ x, y })
          }
        }

        // Build area path
        const areaPathBuilder = new ck.PathBuilder()
        areaPathBuilder.moveTo(points[0].x, stacked && seriesIdx > 0 ? baselinePoints[0].y : baselineY)

        // Draw top line
        for (const point of points) {
          areaPathBuilder.lineTo(point.x, point.y)
        }

        // Draw bottom line (reverse direction)
        if (stacked && seriesIdx > 0) {
          for (let i = baselinePoints.length - 1; i >= 0; i--) {
            areaPathBuilder.lineTo(baselinePoints[i].x, baselinePoints[i].y)
          }
        } else {
          areaPathBuilder.lineTo(points[points.length - 1].x, baselineY)
          areaPathBuilder.lineTo(points[0].x, baselineY)
        }

        areaPathBuilder.close()
        const areaPath = areaPathBuilder.detachAndDelete()

        // Draw area with gradient or solid fill
        if (gradient) {
          let topY = Infinity
          for (const p of points) if (p.y < topY) topY = p.y
          let bottomY = baselineY
          if (stacked && seriesIdx > 0) {
            bottomY = -Infinity
            for (const p of baselinePoints) if (p.y > bottomY) bottomY = p.y
          }
          // A zero-height gradient is degenerate (CanvasKit may return null)
          if (!(bottomY - topY >= 1)) bottomY = topY + 1

          const shader = ck.Shader.MakeLinearGradient(
            [PADDING.left, topY],
            [PADDING.left, bottomY],
            [createColor(ck, withAlpha(s.color, 0.6)), createColor(ck, withAlpha(s.color, 0.1))],
            null,
            ck.TileMode.Clamp
          )

          const gradientPaint = new ck.Paint()
          if (shader) gradientPaint.setShader(shader)
          else gradientPaint.setColor(createColor(ck, withAlpha(s.color, 0.4)))
          gradientPaint.setStyle(ck.PaintStyle.Fill)
          gradientPaint.setAntiAlias(true)

          canvas.drawPath(areaPath, gradientPaint)

          gradientPaint.delete()
          shader?.delete()
        } else {
          const areaPaint = new ck.Paint()
          areaPaint.setColor(createColor(ck, withAlpha(s.color, 0.4)))
          areaPaint.setStyle(ck.PaintStyle.Fill)
          areaPaint.setAntiAlias(true)

          canvas.drawPath(areaPath, areaPaint)
          areaPaint.delete()
        }

        areaPath.delete()

        // Draw line on top of area
        const linePaint = new ck.Paint()
        linePaint.setColor(createColor(ck, s.color))
        linePaint.setStrokeWidth(2)
        linePaint.setStyle(ck.PaintStyle.Stroke)
        linePaint.setAntiAlias(true)

        const linePathBuilder = new ck.PathBuilder()
        linePathBuilder.moveTo(points[0].x, points[0].y)
        for (let i = 1; i < points.length; i++) {
          linePathBuilder.lineTo(points[i].x, points[i].y)
        }
        const linePath = linePathBuilder.detachAndDelete()
        canvas.drawPath(linePath, linePaint)
        linePath.delete()
        linePaint.delete()

        // Draw points
        if (showPoints) {
          const pointPaint = new ck.Paint()
          pointPaint.setColor(createColor(ck, s.color))
          pointPaint.setStyle(ck.PaintStyle.Fill)
          pointPaint.setAntiAlias(true)

          for (const point of points) {
            canvas.drawCircle(point.x, point.y, 3, pointPaint)
          }

          pointPaint.delete()
        }
      }

      // Draw legend
      if (showLegend) {
        const legendY = h - LEGEND_HEIGHT / 2
        let legendX = PADDING.left

        processedSeries.forEach((s) => {
          const dotPaint = new ck.Paint()
          dotPaint.setColor(createColor(ck, s.color))
          dotPaint.setStyle(ck.PaintStyle.Fill)
          dotPaint.setAntiAlias(true)

          canvas.drawCircle(legendX + 5, legendY, 4, dotPaint)

          const blob = makeTextBlob(ck, s.name, font)
          if (blob) {
            canvas.drawTextBlob(blob, legendX + 12, legendY + 4, textPaint)
            blob.delete()
          }
          legendX += 20 + textWidth(ck, s.name, font, 6)

          dotPaint.delete()
        })
      }

      // Cleanup
      gridPaint.delete()
      axisPaint.delete()
      textPaint.delete()
      font.delete()
    },
    [
      processedSeries,
      xDomain,
      yDomain,
      stackedData,
      showGrid,
      showLegend,
      showPoints,
      stacked,
      gradient,
      xAxisLabels,
      formatXLabel,
      formatYLabel
    ]
  )

  return (
    <SkiaCanvas
      width={width}
      height={height}
      className={className}
      onDraw={draw}
      aria-label={ariaLabel ?? "Area chart"}
    />
  )
}
