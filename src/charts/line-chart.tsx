"use client"

import { useCallback, useMemo } from "react"
import type { CanvasKit, Canvas, Typeface } from "canvaskit-wasm"
import { SkiaCanvas } from "../skia-canvas"
import { textWidth } from "../internal/text-width"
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
  type ColorTuple
} from "../utils/colors"
import { drawText, drawRotatedText, truncateText } from "../primitives/text"

export interface LineChartDataPoint {
  x: number | string | Date
  y: number
}

export interface LineChartSeries {
  name: string
  data: LineChartDataPoint[]
  color?: ColorTuple
}

export interface LineChartProps {
  /** Can use 'data' or 'series' - both work */
  data?: LineChartSeries[]
  series?: LineChartSeries[]
  width?: number
  height?: number
  className?: string
  showGrid?: boolean
  showXAxis?: boolean
  showYAxis?: boolean
  showLegend?: boolean
  showPoints?: boolean
  xAxisLabel?: string
  yAxisLabel?: string
  xAxisLabels?: string[]
  formatXLabel?: (value: number) => string
  formatYLabel?: (value: number) => string
  /** Accessible label for the canvas. Defaults to "Line chart". */
  "aria-label"?: string
}

const EMPTY_SERIES: LineChartSeries[] = []

const BASE_PADDING = { top: 20, right: 20, bottom: 40, left: 50 }
/** Extra room reserved for an axis title (`xAxisLabel` / `yAxisLabel`). */
const AXIS_TITLE_SPACE = 16

export function LineChart({
  data,
  series,
  width = 400,
  height = 300,
  className,
  showGrid = true,
  showXAxis = true,
  showYAxis = true,
  showLegend = true,
  showPoints = true,
  xAxisLabel,
  yAxisLabel,
  xAxisLabels,
  formatXLabel = formatAxisValue,
  formatYLabel = formatAxisValue,
  "aria-label": ariaLabel
}: LineChartProps) {
  // Support both 'data' and 'series' props
  const chartData = data || series || EMPTY_SERIES
  // Process data to get numeric x values
  const processedData = useMemo(() => {
    return chartData.map((s, i) => ({
      ...s,
      color: s.color || getSeriesColor(i),
      points: s.data.map((point, j) => ({
        x: typeof point.x === "number" ? point.x : j,
        y: point.y,
        label:
          point.x instanceof Date
            ? point.x.toLocaleDateString()
            : String(point.x)
      }))
    }))
  }, [chartData])

  // Calculate domains
  const { xDomain, yDomain } = useMemo(() => {
    const allX: number[] = []
    const allY: number[] = []

    processedData.forEach((series) => {
      series.points.forEach((p) => {
        // calculateDomain ignores non-finite values
        allX.push(p.x)
        allY.push(p.y)
      })
    })

    return {
      xDomain: calculateDomain(allX, 0.05) as [number, number],
      yDomain: calculateDomain(allY, 0.1) as [number, number]
    }
  }, [processedData])

  const draw = useCallback(
    (canvas: Canvas, ck: CanvasKit, w: number, h: number, typeface: Typeface | null) => {
      const isDark = detectDarkMode()
      const theme = getThemeColors(isDark)

      // Clear background
      canvas.clear(createColor(ck, theme.background))

      const hasXTitle = showXAxis && !!xAxisLabel
      const hasYTitle = showYAxis && !!yAxisLabel
      const PADDING = {
        ...BASE_PADDING,
        bottom: BASE_PADDING.bottom + (hasXTitle ? AXIS_TITLE_SPACE : 0),
        left: BASE_PADDING.left + (hasYTitle ? AXIS_TITLE_SPACE : 0)
      }
      const chartWidth = w - PADDING.left - PADDING.right
      const chartHeight = h - PADDING.top - PADDING.bottom
      // Baseline of the x tick labels (just above the x axis title, if any)
      const xLabelY = h - 10 - (hasXTitle ? AXIS_TITLE_SPACE : 0)
      const yLabelX = 5 + (hasYTitle ? AXIS_TITLE_SPACE : 0)

      // Create scales
      const xScale = createLinearScale(xDomain, [
        PADDING.left,
        PADDING.left + chartWidth
      ])
      const yScale = createLinearScale(yDomain, [
        PADDING.top + chartHeight,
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

        // X axis labels
        const font = new ck.Font(typeface, 10)
        if (xAxisLabels && xAxisLabels.length > 0) {
          // Use custom labels - calculate how many we can fit
          const numLabels = xAxisLabels.length
          const avgLabelWidth = 50 // Approximate width per label in pixels
          const maxLabels = Math.max(2, Math.floor(chartWidth / avgLabelWidth))
          const step = Math.ceil(numLabels / maxLabels)
          // Each drawn label may use the horizontal space of the labels it
          // stands for, minus a small gap; longer ones are ellipsized by
          // their measured width.
          const slotWidth = chartWidth / Math.max(1, numLabels - 1)
          const maxLabelWidth = Math.max(0, Math.min(chartWidth, step * slotWidth) - 6)

          xAxisLabels.forEach((label, i) => {
            // Only draw every Nth label, always include first and last
            if (i % step !== 0 && i !== numLabels - 1) return

            const x = PADDING.left + (i / (numLabels - 1 || 1)) * chartWidth
            const displayLabel = truncateText(ck, String(label ?? ""), font, maxLabelWidth)
            // Centered under its position
            drawText(canvas, ck, displayLabel, x, xLabelY, font, textPaint, "center")
          })
        } else {
          // Use calculated ticks
          const xTicks = calculateTicks(xDomain[0], xDomain[1], 5)
          xTicks.forEach((tick) => {
            const x = scaleValue(xScale, tick)
            const label = formatXLabel(tick)
            const blob = ck.TextBlob.MakeFromText(label, font)
            if (blob) {
              canvas.drawTextBlob(blob, x - 10, xLabelY, textPaint)
              blob.delete()
            }
          })
        }
        if (hasXTitle) {
          const titleFont = new ck.Font(typeface, 11)
          const title = truncateText(ck, xAxisLabel, titleFont, Math.max(0, chartWidth))
          drawText(canvas, ck, title, PADDING.left + chartWidth / 2, h - 6, titleFont, textPaint, "center")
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

        // Y axis labels
        const yTicks = calculateTicks(yDomain[0], yDomain[1], 5)
        const font = new ck.Font(typeface, 10)
        yTicks.forEach((tick) => {
          const y = scaleValue(yScale, tick)
          const label = formatYLabel(tick)
          const blob = ck.TextBlob.MakeFromText(label, font)
          if (blob) {
            canvas.drawTextBlob(blob, yLabelX, y + 3, textPaint)
            blob.delete()
          }
        })
        font.delete()

        if (hasYTitle) {
          // Rotated to read bottom-to-top, centered on the plot area
          const titleFont = new ck.Font(typeface, 11)
          const title = truncateText(ck, yAxisLabel, titleFont, Math.max(0, chartHeight))
          drawRotatedText(canvas, ck, title, 12, PADDING.top + chartHeight / 2, -90, titleFont, textPaint, "center")
          titleFont.delete()
        }
      }

      // Draw lines
      processedData.forEach((series) => {
        // Points with non-finite coordinates are skipped and break the line
        const finitePoints = series.points.filter(
          (p) => Number.isFinite(p.x) && Number.isFinite(p.y)
        )
        if (finitePoints.length === 0) return

        if (finitePoints.length > 1) {
          const linePaint = new ck.Paint()
          linePaint.setColor(createColor(ck, series.color))
          linePaint.setStrokeWidth(2)
          linePaint.setStyle(ck.PaintStyle.Stroke)
          linePaint.setAntiAlias(true)

          const pathBuilder = new ck.PathBuilder()
          let penDown = false
          series.points.forEach((point) => {
            if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
              penDown = false
              return
            }
            const x = scaleValue(xScale, point.x)
            const y = scaleValue(yScale, point.y)
            if (!penDown) {
              pathBuilder.moveTo(x, y)
              penDown = true
            } else {
              pathBuilder.lineTo(x, y)
            }
          })
          const path = pathBuilder.detachAndDelete()
          canvas.drawPath(path, linePaint)
          path.delete()
          linePaint.delete()
        }

        // Draw points (a single-point series is always drawn as a dot, since it has no line)
        if (showPoints || finitePoints.length === 1) {
          const pointPaint = new ck.Paint()
          pointPaint.setColor(createColor(ck, series.color))
          pointPaint.setStyle(ck.PaintStyle.Fill)
          pointPaint.setAntiAlias(true)

          finitePoints.forEach((point) => {
            const x = scaleValue(xScale, point.x)
            const y = scaleValue(yScale, point.y)
            canvas.drawCircle(x, y, 3, pointPaint)
          })

          pointPaint.delete()
        }
      })

      // Draw legend
      if (showLegend && processedData.length > 1) {
        const legendY = 10
        let legendX = PADDING.left
        const font = new ck.Font(typeface, 11)

        processedData.forEach((series) => {
          const dotPaint = new ck.Paint()
          dotPaint.setColor(createColor(ck, series.color))
          dotPaint.setStyle(ck.PaintStyle.Fill)
          dotPaint.setAntiAlias(true)

          canvas.drawCircle(legendX + 5, legendY + 5, 4, dotPaint)

          const blob = ck.TextBlob.MakeFromText(series.name, font)
          if (blob) {
            canvas.drawTextBlob(blob, legendX + 15, legendY + 9, textPaint)
            blob.delete()
          }
          legendX += 15 + textWidth(ck, series.name, font, 6) + 15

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
      processedData,
      xDomain,
      yDomain,
      showGrid,
      showXAxis,
      showYAxis,
      showLegend,
      showPoints,
      xAxisLabel,
      yAxisLabel,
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
      aria-label={ariaLabel ?? "Line chart"}
    />
  )
}
