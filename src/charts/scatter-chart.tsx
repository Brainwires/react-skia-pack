"use client"

import { useCallback, useMemo } from "react"
import type { CanvasKit, Canvas, Typeface } from "canvaskit-wasm"
import { SkiaCanvas } from "../skia-canvas"
import { textWidth } from "../internal/text-width"
import { drawText, drawRotatedText, truncateText } from "../primitives/text"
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

export interface ScatterChartDataPoint {
  x: number
  y: number
  size?: number
  label?: string
  color?: ColorTuple
}

export interface ScatterChartSeries {
  name: string
  data: ScatterChartDataPoint[]
  color?: ColorTuple
  shape?: "circle" | "square" | "triangle" | "diamond"
}

export interface ScatterChartProps {
  series: ScatterChartSeries[]
  width?: number
  height?: number
  className?: string
  showGrid?: boolean
  showXAxis?: boolean
  showYAxis?: boolean
  showLegend?: boolean
  showTrendLine?: boolean
  xAxisLabel?: string
  yAxisLabel?: string
  minBubbleSize?: number
  maxBubbleSize?: number
  formatXLabel?: (value: number) => string
  formatYLabel?: (value: number) => string
  /** Accessible label for the canvas. Defaults to "Scatter chart". */
  "aria-label"?: string
}

const isFinitePoint = (p: ScatterChartDataPoint) => Number.isFinite(p.x) && Number.isFinite(p.y)

const BASE_PADDING = { top: 20, right: 20, bottom: 26, left: 55 }
/** Font size of the x / y tick labels. */
const TICK_FONT_SIZE = 10
/** Gap between the x axis line and the top of its tick labels. */
const X_TICK_GAP = 4
/** Extra room reserved for an axis title (`xAxisLabel` / `yAxisLabel`). */
const AXIS_TITLE_SPACE = 16

export function ScatterChart({
  series,
  width = 400,
  height = 300,
  className,
  showGrid = true,
  showXAxis = true,
  showYAxis = true,
  showLegend = true,
  showTrendLine = false,
  xAxisLabel,
  yAxisLabel,
  minBubbleSize = 4,
  maxBubbleSize = 20,
  formatXLabel = formatAxisValue,
  formatYLabel = formatAxisValue,
  "aria-label": ariaLabel
}: ScatterChartProps) {
  // Process series with colors
  const processedSeries = useMemo(() => {
    return series.map((s, i) => ({
      ...s,
      color: s.color || getSeriesColor(i)
    }))
  }, [series])

  // Calculate domains and size range
  const { xDomain, yDomain, sizeRange } = useMemo(() => {
    const allX: number[] = []
    const allY: number[] = []
    let minSize = Infinity
    let maxSize = -Infinity

    processedSeries.forEach((s) => {
      s.data.forEach((p) => {
        if (!isFinitePoint(p)) return
        allX.push(p.x)
        allY.push(p.y)
        if (p.size !== undefined && Number.isFinite(p.size)) {
          if (p.size < minSize) minSize = p.size
          if (p.size > maxSize) maxSize = p.size
        }
      })
    })

    return {
      xDomain: calculateDomain(allX, 0.1) as [number, number],
      yDomain: calculateDomain(allY, 0.1) as [number, number],
      sizeRange: minSize <= maxSize ? [minSize, maxSize] : [1, 1]
    }
  }, [processedSeries])

  // Calculate trend line if needed
  const trendLines = useMemo(() => {
    if (!showTrendLine) return []

    return processedSeries.map((s) => {
      const points = s.data.filter(isFinitePoint)
      if (points.length < 2) return null

      // Simple linear regression (mean-centred for numerical stability)
      const n = points.length
      let meanX = 0
      let meanY = 0
      let minX = Infinity
      let maxX = -Infinity
      for (const p of points) {
        meanX += p.x
        meanY += p.y
        if (p.x < minX) minX = p.x
        if (p.x > maxX) maxX = p.x
      }
      // All x equal → vertical line, slope undefined: skip the trend line
      if (minX === maxX) return null
      meanX /= n
      meanY /= n

      let sxy = 0
      let sxx = 0
      for (const p of points) {
        const dx = p.x - meanX
        sxy += dx * (p.y - meanY)
        sxx += dx * dx
      }
      if (!(sxx > 0)) return null

      const slope = sxy / sxx
      const intercept = meanY - slope * meanX
      if (!Number.isFinite(slope) || !Number.isFinite(intercept)) return null

      return { slope, intercept, color: s.color }
    })
  }, [processedSeries, showTrendLine])

  const draw = useCallback(
    (canvas: Canvas, ck: CanvasKit, w: number, h: number, typeface: Typeface | null) => {
      const isDark = detectDarkMode()
      const theme = getThemeColors(isDark)

      // Clear background
      canvas.clear(createColor(ck, theme.background))

      const legendHeight = showLegend ? 25 : 0
      const hasXTitle = showXAxis && !!xAxisLabel
      const hasYTitle = showYAxis && !!yAxisLabel
      const PADDING = {
        ...BASE_PADDING,
        bottom: BASE_PADDING.bottom + (hasXTitle ? AXIS_TITLE_SPACE : 0),
        left: BASE_PADDING.left + (hasYTitle ? AXIS_TITLE_SPACE : 0)
      }
      const chartWidth = w - PADDING.left - PADDING.right
      const chartHeight = h - PADDING.top - PADDING.bottom - legendHeight

      // Create scales
      const xScale = createLinearScale(xDomain, [PADDING.left, PADDING.left + chartWidth])
      const yScale = createLinearScale(yDomain, [PADDING.top + chartHeight, PADDING.top])

      // Size scale for bubble charts
      const sizeScale = (size: number | undefined) => {
        if (size === undefined || !Number.isFinite(size)) return minBubbleSize
        if (sizeRange[0] === sizeRange[1]) return (minBubbleSize + maxBubbleSize) / 2
        const t = (size - sizeRange[0]) / (sizeRange[1] - sizeRange[0])
        return minBubbleSize + t * (maxBubbleSize - minBubbleSize)
      }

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

        const xTicks = calculateTicks(xDomain[0], xDomain[1], 5)
        xTicks.forEach((tick) => {
          const x = scaleValue(xScale, tick)
          const pathBuilder = new ck.PathBuilder()
          pathBuilder.moveTo(x, PADDING.top)
          pathBuilder.lineTo(x, PADDING.top + chartHeight)
          const path = pathBuilder.detachAndDelete()
          canvas.drawPath(path, gridPaint)
          path.delete()
        })
      }

      // Draw axes
      if (showXAxis) {
        const axisPathBuilder = new ck.PathBuilder()
        axisPathBuilder.moveTo(PADDING.left, PADDING.top + chartHeight)
        axisPathBuilder.lineTo(PADDING.left + chartWidth, PADDING.top + chartHeight)
        const axisPath = axisPathBuilder.detachAndDelete()
        canvas.drawPath(axisPath, axisPaint)
        axisPath.delete()

        // X-axis labels: centred on their tick, just under the axis
        const font = new ck.Font(typeface, TICK_FONT_SIZE)
        const xLabelY = PADDING.top + chartHeight + X_TICK_GAP + TICK_FONT_SIZE
        const xTicks = calculateTicks(xDomain[0], xDomain[1], 5)
        xTicks.forEach((tick) => {
          const x = scaleValue(xScale, tick)
          drawText(canvas, ck, formatXLabel(tick), x, xLabelY, font, textPaint, "center")
        })

        // X-axis title, below the tick labels
        if (hasXTitle) {
          const titleFont = new ck.Font(typeface, 11)
          const title = truncateText(ck, xAxisLabel, titleFont, Math.max(0, chartWidth))
          drawText(canvas, ck, title, PADDING.left + chartWidth / 2, h - legendHeight - 6, titleFont, textPaint, "center")
          titleFont.delete()
        }

        font.delete()
      }

      if (showYAxis) {
        const axisPathBuilder = new ck.PathBuilder()
        axisPathBuilder.moveTo(PADDING.left, PADDING.top)
        axisPathBuilder.lineTo(PADDING.left, PADDING.top + chartHeight)
        const axisPath = axisPathBuilder.detachAndDelete()
        canvas.drawPath(axisPath, axisPaint)
        axisPath.delete()

        // Y-axis labels
        const font = new ck.Font(typeface, TICK_FONT_SIZE)
        const yLabelX = 5 + (hasYTitle ? AXIS_TITLE_SPACE : 0)
        const yTicks = calculateTicks(yDomain[0], yDomain[1], 5)
        yTicks.forEach((tick) => {
          const y = scaleValue(yScale, tick)
          const label = formatYLabel(tick)
          const blob = makeTextBlob(ck, label, font)
          if (blob) {
            canvas.drawTextBlob(blob, yLabelX, y + 3, textPaint)
            blob.delete()
          }
        })

        // Y-axis title, rotated to read bottom-to-top, centred on the plot area
        if (hasYTitle) {
          const titleFont = new ck.Font(typeface, 11)
          const title = truncateText(ck, yAxisLabel, titleFont, Math.max(0, chartHeight))
          drawRotatedText(canvas, ck, title, 12, PADDING.top + chartHeight / 2, -90, titleFont, textPaint, "center")
          titleFont.delete()
        }

        font.delete()
      }

      // Draw trend lines
      trendLines.forEach((trend) => {
        if (!trend) return

        const trendPaint = new ck.Paint()
        trendPaint.setColor(createColor(ck, withAlpha(trend.color, 0.5)))
        trendPaint.setStrokeWidth(2)
        trendPaint.setStyle(ck.PaintStyle.Stroke)
        trendPaint.setAntiAlias(true)

        const x1 = xDomain[0]
        const x2 = xDomain[1]
        const y1 = trend.slope * x1 + trend.intercept
        const y2 = trend.slope * x2 + trend.intercept

        const pathBuilder = new ck.PathBuilder()
        pathBuilder.moveTo(scaleValue(xScale, x1), scaleValue(yScale, y1))
        pathBuilder.lineTo(scaleValue(xScale, x2), scaleValue(yScale, y2))
        const path = pathBuilder.detachAndDelete()
        canvas.drawPath(path, trendPaint)
        path.delete()
        trendPaint.delete()
      })

      // Draw points
      processedSeries.forEach((s) => {
        const pointPaint = new ck.Paint()
        pointPaint.setAntiAlias(true)

        s.data.forEach((point) => {
          if (!isFinitePoint(point)) return
          const x = scaleValue(xScale, point.x)
          const y = scaleValue(yScale, point.y)
          const size = sizeScale(point.size)
          const pointColor = point.color || s.color

          pointPaint.setColor(createColor(ck, withAlpha(pointColor, 0.7)))

          switch (s.shape) {
            case "square":
              canvas.drawRect(
                ck.LTRBRect(x - size / 2, y - size / 2, x + size / 2, y + size / 2),
                pointPaint
              )
              break
            case "triangle": {
              const pathBuilder = new ck.PathBuilder()
              pathBuilder.moveTo(x, y - size)
              pathBuilder.lineTo(x + size * 0.866, y + size / 2)
              pathBuilder.lineTo(x - size * 0.866, y + size / 2)
              pathBuilder.close()
              const path = pathBuilder.detachAndDelete()
              canvas.drawPath(path, pointPaint)
              path.delete()
              break
            }
            case "diamond": {
              const pathBuilder = new ck.PathBuilder()
              pathBuilder.moveTo(x, y - size)
              pathBuilder.lineTo(x + size, y)
              pathBuilder.lineTo(x, y + size)
              pathBuilder.lineTo(x - size, y)
              pathBuilder.close()
              const path = pathBuilder.detachAndDelete()
              canvas.drawPath(path, pointPaint)
              path.delete()
              break
            }
            case "circle":
            default:
              canvas.drawCircle(x, y, size, pointPaint)
          }
        })

        pointPaint.delete()
      })

      // Draw legend
      if (showLegend && processedSeries.length > 1) {
        const legendY = h - 15
        let legendX = PADDING.left
        const font = new ck.Font(typeface, 11)

        processedSeries.forEach((s) => {
          const dotPaint = new ck.Paint()
          dotPaint.setColor(createColor(ck, s.color))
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

        font.delete()
      }

      // Cleanup
      gridPaint.delete()
      axisPaint.delete()
      textPaint.delete()
    },
    [
      processedSeries,
      xDomain,
      yDomain,
      sizeRange,
      trendLines,
      showGrid,
      showXAxis,
      showYAxis,
      showLegend,
      xAxisLabel,
      yAxisLabel,
      minBubbleSize,
      maxBubbleSize,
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
      aria-label={ariaLabel ?? "Scatter chart"}
    />
  )
}
